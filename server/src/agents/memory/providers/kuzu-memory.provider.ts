/**
 * KuzuMemoryProvider
 *
 * Cross-session graph memory backed by Kuzu — an embedded property-graph
 * database (think: SQLite, but for graphs with a Cypher query language).
 *
 * Tenant isolation: each org gets its own Kuzu database directory under
 * `<dataDir>/<orgId>/`. Physical file separation means zero cross-tenant
 * leakage is structurally impossible.
 *
 * ── Graph Schema ──────────────────────────────────────────────────────────
 *
 * NODE TABLES
 *   Memory      id (PK), orgId, content, type, confidence,
 *               embedding DOUBLE[<dims>], agentRole, sourceSession,
 *               createdAt, accessCount
 *
 *   Entity      id (PK), orgId, name, label, description
 *
 *   Community   id (PK), orgId, level, title, summary, weight, rank,
 *               memberCount, createdAt
 *
 *   Session     id (PK), orgId, agentRole, startedAt, endedAt
 *
 * REL TABLES
 *   REMEMBERED_IN    Memory → Session    (created in this session)
 *   HAS_ENTITY       Memory → Entity     (memory mentions this entity)
 *   SIMILAR          Memory → Memory     (cosine score above threshold)
 *   IN_COMMUNITY     Memory → Community  (level-0 cluster membership)
 *   PARENT_COMMUNITY Community → Community (hierarchy)
 *   NEXT_MEMORY      Memory → Memory     (temporal chain within session)
 *
 * ── Indexes ────────────────────────────────────────────────────────────────
 *   FTS on Memory.content            — keyword recall
 *   FTS on Entity.name + description — entity lookup
 *   Vector similarity via array_cosine_similarity(DOUBLE[],DOUBLE[]) in Cypher
 *
 *   Note: DOUBLE[N] is used instead of FLOAT[N] because Kuzu's prepared-
 *   statement parameter binding maps JavaScript number[] to DOUBLE[] correctly.
 *   FLOAT[N] parameters silently reinterpret float64 bits as float32, producing
 *   garbage values.
 *
 * ── Build plan (incremental steps) ────────────────────────────────────────
 *   Step 1: full schema DDL + FTS index bootstrap                    ✓
 *   Step 2: batch embeddings + entity extraction                      ✓
 *   Step 3: rebuildCommunities — SIMILAR scan → union-find            ✓
 *           → Community upsert → LLM summarize
 *   Step 4: 3-tier prefetch — vector → graph expand → community inject ✓
 *
 * ── Config keys ────────────────────────────────────────────────────────────
 *   dataDir             — path prefix for DB dirs (default: "./data/kuzu")
 *   topK                — max memories per prefetch (default: 10)
 *   openaiApiKey        — OpenAI key for embeddings + entity extraction
 *                         If absent, embeddings and entities are skipped
 *   embeddingModel      — default: "text-embedding-ada-002"
 *   embeddingDims       — must match model output (default: 1536)
 *   entityModel         — model for entity extraction (default: "gpt-4o-mini")
 *   similarityThreshold — SIMILAR edge min score (default: 0.85)
 *   communityThreshold  — community grouping min score (default: 0.85)
 *                         raise above similarityThreshold for tighter clusters
 *
 * ── Development visualiser ────────────────────────────────────────────────
 *   KUZU_ORG_ID=<orgId> docker compose -f docker-compose.kuzu.yml up
 *   → Kuzu Explorer at http://localhost:8000
 */

import { createHash } from 'crypto';
import { mkdirSync } from 'fs';
import { join } from 'path';
import type { MemoryProvider, MemoryContext, MemoryEntry } from '../types.js';
import { buildSessionDigest, extractMemoriesFromDigest } from '../extraction.service.js';

const DEFAULT_DATA_DIR          = './data/kuzu';
const DEFAULT_TOP_K             = 10;
const DEFAULT_EMBED_MODEL       = 'text-embedding-ada-002';
const DEFAULT_EMBED_DIMS        = 1536;
const DEFAULT_ENTITY_MODEL      = 'gpt-4o-mini';
const DEFAULT_SIM_THRESHOLD     = 0.85;
const DEFAULT_COMM_THRESHOLD    = 0.85;
const MIN_COMMUNITY_SIZE        = 2;

// ── DbHandle ─────────────────────────────────────────────────────────────────

interface DbHandle {
    db:           any;
    conn:         any;
    stmts:        Map<string, any>;   // query string → PreparedStatement (cached)
    ftsAvailable: boolean;
}

const dbCache      = new Map<string, DbHandle>();
const initLocks    = new Map<string, Promise<DbHandle>>();
const rebuildLocks = new Map<string, Promise<void>>();   // one rebuild per org at a time

/**
 * Create kuzu DB files for an org without loading the FTS extension.
 * Safe to call from the seed process or any context where kuzu is not yet open.
 * The full schema (with FTS) is applied lazily on first agent use via getHandle().
 */
export async function seedKuzuDb(orgId: string, dataDir = DEFAULT_DATA_DIR): Promise<void> {
    const { Database, Connection } = (await import('kuzu')) as any;
    mkdirSync(join(dataDir, orgId), { recursive: true });
    const db   = new Database(join(dataDir, orgId));
    const conn = new Connection(db);
    for (const ddl of buildNodeTables(DEFAULT_EMBED_DIMS)) await conn.query(ddl);
    for (const ddl of REL_TABLES) await conn.query(ddl);
    db.close?.();
}


// ── Schema DDL ───────────────────────────────────────────────────────────────

function buildNodeTables(dims: number): string[] {
    return [
        `CREATE NODE TABLE IF NOT EXISTS Memory (
            id            STRING,
            orgId         STRING,
            content       STRING,
            type          STRING,
            confidence    DOUBLE,
            embedding     DOUBLE[${dims}],
            agentRole     STRING,
            sourceSession STRING,
            createdAt     STRING,
            accessCount   INT64,
            PRIMARY KEY (id)
        )`,
        `CREATE NODE TABLE IF NOT EXISTS Entity (
            id          STRING,
            orgId       STRING,
            name        STRING,
            label       STRING,
            description STRING,
            PRIMARY KEY (id)
        )`,
        `CREATE NODE TABLE IF NOT EXISTS Community (
            id          STRING,
            orgId       STRING,
            level       INT64,
            title       STRING,
            summary     STRING,
            weight      DOUBLE,
            rank        INT64,
            memberCount INT64,
            createdAt   STRING,
            PRIMARY KEY (id)
        )`,
        `CREATE NODE TABLE IF NOT EXISTS Session (
            id        STRING,
            orgId     STRING,
            agentRole STRING,
            startedAt STRING,
            endedAt   STRING,
            PRIMARY KEY (id)
        )`,
    ];
}

const REL_TABLES: string[] = [
    `CREATE REL TABLE IF NOT EXISTS REMEMBERED_IN    (FROM Memory TO Session)`,
    `CREATE REL TABLE IF NOT EXISTS HAS_ENTITY       (FROM Memory TO Entity)`,
    `CREATE REL TABLE IF NOT EXISTS SIMILAR          (FROM Memory TO Memory, score DOUBLE)`,
    `CREATE REL TABLE IF NOT EXISTS IN_COMMUNITY     (FROM Memory TO Community)`,
    `CREATE REL TABLE IF NOT EXISTS PARENT_COMMUNITY (FROM Community TO Community)`,
    `CREATE REL TABLE IF NOT EXISTS NEXT_MEMORY      (FROM Memory TO Memory)`,
];

const FTS_INDEXES = [
    { table: 'Memory', name: 'memory_fts', cols: ['content'] },
    { table: 'Entity', name: 'entity_fts', cols: ['name', 'description'] },
];

async function bootstrapSchema(conn: any, dims: number): Promise<boolean> {
    let ftsAvailable = false;
    try {
        await conn.query(`INSTALL fts`);
        await conn.query(`LOAD fts`);
        ftsAvailable = true;
    } catch {
        console.warn('[Memory:Kuzu] FTS extension unavailable — keyword search disabled');
    }

    for (const ddl of buildNodeTables(dims)) await conn.query(ddl);
    for (const ddl of REL_TABLES)              await conn.query(ddl);

    if (ftsAvailable) {
        for (const { table, name, cols } of FTS_INDEXES) {
            const colList = cols.map((c) => `'${c}'`).join(', ');
            try {
                await conn.query(`CALL CREATE_FTS_INDEX('${table}', '${name}', [${colList}])`);
            } catch (err: any) {
                if (!err?.message?.includes('already exists')) throw err;
            }
        }
    }

    return ftsAvailable;
}

// ── Entity types ─────────────────────────────────────────────────────────────

interface EntityDef {
    name:        string;
    label:       string;
    description: string;
}

// ── Provider class ────────────────────────────────────────────────────────────

export class KuzuMemoryProvider implements MemoryProvider {
    private readonly dataDir:             string;
    private readonly topK:                number;
    private readonly embeddingDims:       number;
    private readonly openaiApiKey:        string;
    private readonly embedModel:          string;
    private readonly entityModel:         string;
    private readonly similarityThreshold: number;
    private readonly communityThreshold:  number;

    constructor(config: Record<string, string>) {
        this.dataDir             = config.dataDir             ?? DEFAULT_DATA_DIR;
        this.topK                = config.topK                ? Number(config.topK)                : DEFAULT_TOP_K;
        this.embeddingDims       = config.embeddingDims       ? Number(config.embeddingDims)       : DEFAULT_EMBED_DIMS;
        this.openaiApiKey        = config.openaiApiKey        ?? '';
        this.embedModel          = config.embeddingModel      ?? DEFAULT_EMBED_MODEL;
        this.entityModel         = config.entityModel         ?? DEFAULT_ENTITY_MODEL;
        this.similarityThreshold = config.similarityThreshold ? Number(config.similarityThreshold) : DEFAULT_SIM_THRESHOLD;
        this.communityThreshold  = config.communityThreshold  ? Number(config.communityThreshold)  : DEFAULT_COMM_THRESHOLD;
    }

    // ── Handle management ─────────────────────────────────────────────────────

    private async getHandle(orgId: string): Promise<DbHandle> {
        const key = `${this.dataDir}:${orgId}`;

        const cached = dbCache.get(key);
        if (cached) return cached;

        const inflight = initLocks.get(key);
        if (inflight) return inflight;

        const init = (async (): Promise<DbHandle> => {
            const { Database, Connection } = (await import('kuzu')) as any;
            mkdirSync(this.dataDir, { recursive: true });

            const db   = new Database(join(this.dataDir, orgId));
            const conn = new Connection(db);
            const ftsAvailable = await bootstrapSchema(conn, this.embeddingDims);

            const handle: DbHandle = { db, conn, stmts: new Map(), ftsAvailable };
            dbCache.set(key, handle);
            initLocks.delete(key);
            return handle;
        })();

        initLocks.set(key, init);
        return init;
    }

    private async stmt(handle: DbHandle, sql: string): Promise<any> {
        let ps = handle.stmts.get(sql);
        if (!ps) {
            ps = await handle.conn.prepare(sql);
            handle.stmts.set(sql, ps);
        }
        return ps;
    }

    // ── Embeddings ─────────────────────────────────────────────────────────────
    // Returns one vector per input text, or an empty array if API key is absent.

    private async embedBatch(texts: string[]): Promise<number[][]> {
        if (!this.openaiApiKey || texts.length === 0) return [];

        try {
            const { default: OpenAI } = await import('openai');
            const client = new OpenAI({ apiKey: this.openaiApiKey });

            const res = await client.embeddings.create({
                model: this.embedModel,
                input: texts,
            });

            // OpenAI returns embeddings in the same order as input
            return res.data
                .sort((a, b) => a.index - b.index)
                .map((d) => d.embedding);
        } catch (err) {
            console.warn('[Memory:Kuzu] Embedding batch failed:', err);
            return [];
        }
    }

    // ── Entity extraction ──────────────────────────────────────────────────────
    // One LLM call per session — all memories batched together.
    // Returns a map of memId → EntityDef[].  Empty map on failure.

    private async extractEntitiesBatch(
        memories: Array<{ id: string; content: string }>,
    ): Promise<Map<string, EntityDef[]>> {
        if (!this.openaiApiKey || memories.length === 0) return new Map();

        const prompt = `Extract named entities from each memory entry below.
For every entry return a JSON array of entities with fields: name, label, description.
Labels: PERSON | ORG | TECH | CONCEPT | PROCESS | TOOL | LOCATION | EVENT
Keep descriptions to one short sentence. Return ONLY valid JSON — no prose.

Format:
[
  { "memId": "<id>", "entities": [{ "name": "...", "label": "...", "description": "..." }] }
]

Memories:
${memories.map((m) => `{"memId":"${m.id}","content":${JSON.stringify(m.content)}}`).join('\n')}`;

        try {
            const { default: OpenAI } = await import('openai');
            const client = new OpenAI({ apiKey: this.openaiApiKey });

            const res = await client.chat.completions.create({
                model:       this.entityModel,
                temperature: 0,
                messages:    [{ role: 'user', content: prompt }],
                response_format: { type: 'json_object' },
            });

            const raw  = res.choices[0]?.message?.content ?? '[]';
            const parsed: Array<{ memId: string; entities: EntityDef[] }> =
                JSON.parse(raw.startsWith('[') ? raw : `{"items":${raw}}`).items
                ?? JSON.parse(raw);

            const map = new Map<string, EntityDef[]>();
            for (const entry of parsed) {
                if (Array.isArray(entry.entities)) {
                    map.set(entry.memId, entry.entities.filter(
                        (e) => e.name && e.label && e.description,
                    ));
                }
            }
            return map;
        } catch (err) {
            console.warn('[Memory:Kuzu] Entity extraction failed (non-fatal):', err);
            return new Map();
        }
    }

    // ── Embed a single query text ─────────────────────────────────────────────

    private async _embedQuery(text: string): Promise<number[] | null> {
        const vecs = await this.embedBatch([text]);
        return vecs.length > 0 ? vecs[0] : null;
    }

    // ── Flat fallback prefetch (confidence + accessCount rank) ────────────────
    // Used when no API key is configured or the query embedding fails.

    private async _flatPrefetch(handle: DbHandle, orgId: string): Promise<MemoryEntry[]> {
        const { conn } = handle;

        const fetchPs = await this.stmt(handle, `
            MATCH (m:Memory)
            WHERE m.orgId = $orgId
            RETURN m.id AS id, m.content AS content, m.type AS type,
                   m.confidence AS confidence, m.accessCount AS accessCount
            ORDER BY m.confidence DESC, m.accessCount DESC
            LIMIT $topK
        `);
        const rows: Record<string, any>[] =
            await (await conn.execute(fetchPs, { orgId, topK: this.topK })).getAll();

        if (rows.length === 0) return [];

        const bumpPs = await this.stmt(handle, `
            MATCH (m:Memory {id: $id}) SET m.accessCount = m.accessCount + 1
        `);
        for (const row of rows) {
            conn.execute(bumpPs, { id: row.id as string }).catch(() => {});
        }

        return rows.map((row) => ({
            id:         row.id         as string,
            type:       mapType(row.type as string),
            content:    row.content    as string,
            confidence: Math.min(1, Math.max(0, Number(row.confidence) || 0.8)),
        }));
    }

    // ── prefetch — 3-tier retrieval ───────────────────────────────────────────
    //
    //   T1  Vector similarity   — top-ceil(K/2) by cosine distance to task embedding
    //   T2  Graph expand        — undirected SIMILAR neighbors + entity-bridge hops
    //                            from T1 seeds, filling remaining K slots
    //   T3  Community inject    — up to 3 community summaries whose members include
    //                            at least one T1 seed (appended after T1+T2)
    //
    //   Falls back to _flatPrefetch when:
    //     • no OpenAI key (embeddings unavailable), or
    //     • task description is empty, or
    //     • the embed call fails, or
    //     • T1 returns no results (no embeddings stored yet)

    async prefetch(context: MemoryContext): Promise<MemoryEntry[]> {
        try {
            const handle = await this.getHandle(context.orgId);

            // Attempt to embed the task description for semantic retrieval
            const queryText = context.taskDescription ?? '';
            const queryVec  = queryText && this.openaiApiKey
                ? await this._embedQuery(queryText)
                : null;

            if (!queryVec) {
                return this._flatPrefetch(handle, context.orgId);
            }

            // ── T1: vector similarity ─────────────────────────────────────────
            const t1Limit = Math.ceil(this.topK / 2);
            const t1Ps    = await this.stmt(handle, `
                MATCH (m:Memory)
                WHERE m.orgId = $orgId AND m.embedding IS NOT NULL
                WITH m, array_cosine_similarity(m.embedding, $queryVec) AS score
                WHERE score > 0.0
                RETURN m.id AS id, m.content AS content, m.type AS type,
                       m.confidence AS confidence, m.accessCount AS accessCount, score
                ORDER BY score DESC
                LIMIT $topK
            `);
            const t1Rows: Record<string, any>[] =
                await (await handle.conn.execute(t1Ps, {
                    orgId: context.orgId, queryVec, topK: t1Limit,
                })).getAll();

            if (t1Rows.length === 0) {
                return this._flatPrefetch(handle, context.orgId);
            }

            const t1Ids = t1Rows.map((r) => r.id as string);
            const seen  = new Set<string>(t1Ids);

            // ── T2: graph expand ──────────────────────────────────────────────
            const t2Max  = this.topK - t1Rows.length;
            const t2Rows: Record<string, any>[] = [];

            if (t2Max > 0) {
                // 2a: undirected SIMILAR edge neighbors
                const simPs = await this.stmt(handle, `
                    MATCH (seed:Memory)-[:SIMILAR]-(neighbor:Memory)
                    WHERE seed.id IN $seedIds AND neighbor.orgId = $orgId
                      AND NOT neighbor.id IN $seedIds
                    RETURN DISTINCT neighbor.id AS id, neighbor.content AS content,
                           neighbor.type AS type, neighbor.confidence AS confidence,
                           neighbor.accessCount AS accessCount
                `);
                for (const row of await (await handle.conn.execute(simPs, {
                    seedIds: t1Ids, orgId: context.orgId,
                })).getAll()) {
                    if (!seen.has(row.id as string) && t2Rows.length < t2Max) {
                        seen.add(row.id as string);
                        t2Rows.push(row);
                    }
                }

                // 2b: entity-bridge neighbors (seed → Entity ← neighbor)
                if (t2Rows.length < t2Max) {
                    const entPs = await this.stmt(handle, `
                        MATCH (seed:Memory)-[:HAS_ENTITY]->(e:Entity)<-[:HAS_ENTITY]-(neighbor:Memory)
                        WHERE seed.id IN $seedIds AND neighbor.orgId = $orgId
                          AND NOT neighbor.id IN $seedIds
                        RETURN DISTINCT neighbor.id AS id, neighbor.content AS content,
                               neighbor.type AS type, neighbor.confidence AS confidence,
                               neighbor.accessCount AS accessCount
                    `);
                    for (const row of await (await handle.conn.execute(entPs, {
                        seedIds: t1Ids, orgId: context.orgId,
                    })).getAll()) {
                        if (!seen.has(row.id as string) && t2Rows.length < t2Max) {
                            seen.add(row.id as string);
                            t2Rows.push(row);
                        }
                    }
                }
            }

            // ── T3: community inject ──────────────────────────────────────────
            // Up to 3 community summaries whose member set overlaps T1 seeds.
            const communityEntries: MemoryEntry[] = [];
            const commPs = await this.stmt(handle, `
                MATCH (seed:Memory)-[:IN_COMMUNITY]->(c:Community)
                WHERE seed.id IN $seedIds AND c.orgId = $orgId AND c.summary <> ''
                WITH DISTINCT c
                RETURN c.id AS id, c.title AS title, c.summary AS summary,
                       c.weight AS weight
                ORDER BY c.weight DESC
                LIMIT $limit
            `);
            for (const row of await (await handle.conn.execute(commPs, {
                seedIds: t1Ids, orgId: context.orgId, limit: 3,
            })).getAll()) {
                communityEntries.push({
                    id:         row.id as string,
                    type:       'SEMANTIC',
                    content:    `[Community: ${row.title}] ${row.summary}`,
                    confidence: Math.min(1, Math.max(0, Number(row.weight) || 0.7)),
                });
            }

            // ── Bump access counts for T1 + T2 (fire-and-forget) ─────────────
            const bumpPs = await this.stmt(handle, `
                MATCH (m:Memory {id: $id}) SET m.accessCount = m.accessCount + 1
            `);
            for (const id of [...t1Ids, ...t2Rows.map((r) => r.id as string)]) {
                handle.conn.execute(bumpPs, { id }).catch(() => {});
            }

            // ── Assemble: T1 → T2 → T3 ───────────────────────────────────────
            const toEntry = (row: Record<string, any>): MemoryEntry => ({
                id:         row.id         as string,
                type:       mapType(row.type as string),
                content:    row.content    as string,
                confidence: Math.min(1, Math.max(0, Number(row.confidence) || 0.8)),
            });

            return [
                ...t1Rows.map(toEntry),
                ...t2Rows.map(toEntry),
                ...communityEntries,
            ];
        } catch (err) {
            console.warn('[Memory:Kuzu] prefetch failed:', err);
            return [];
        }
    }

    // ── onSessionEnd (Step 2) ─────────────────────────────────────────────────

    async onSessionEnd(sessionId: string, context: MemoryContext): Promise<void> {
        try {
            const digest = await buildSessionDigest(sessionId);
            if (!digest) return;

            const extracted = await extractMemoriesFromDigest(context.orgId, digest);
            if (!extracted.length) return;

            // ── Compute memory IDs up front (needed by entity extraction)
            const mems = extracted.map((m) => {
                const key = createHash('sha256')
                    .update(m.content.trim().toLowerCase())
                    .digest('hex')
                    .slice(0, 16);
                return { ...m, id: `${context.orgId}-${key}` };
            });

            // ── Parallel: batch embeddings + entity extraction
            const [embeddings, entitiesMap] = await Promise.all([
                this.embedBatch(mems.map((m) => m.content)),
                this.extractEntitiesBatch(mems.map((m) => ({ id: m.id, content: m.content }))),
            ]);

            const handle = await this.getHandle(context.orgId);
            const { conn } = handle;
            const now = new Date().toISOString();

            // ── Session upsert
            const sessionPs = await this.stmt(handle, `
                MERGE (s:Session {id: $id})
                ON CREATE SET
                    s.orgId     = $orgId,
                    s.agentRole = $agentRole,
                    s.startedAt = $now,
                    s.endedAt   = $now
                ON MATCH SET
                    s.endedAt = $now
            `);
            await conn.execute(sessionPs, {
                id: sessionId, orgId: context.orgId,
                agentRole: context.agentRole ?? '', now,
            });

            // ── Prepared statements (retrieved from cache or prepared once)
            const mergePs = await this.stmt(handle, `
                MERGE (m:Memory {id: $id})
                ON CREATE SET
                    m.orgId         = $orgId,
                    m.content       = $content,
                    m.type          = $type,
                    m.confidence    = $confidence,
                    m.agentRole     = $agentRole,
                    m.sourceSession = $sourceSession,
                    m.createdAt     = $createdAt,
                    m.accessCount   = 0
                ON MATCH SET
                    m.confidence    = $confidence,
                    m.sourceSession = $sourceSession
            `);

            // Separate UPDATE for embedding — only executed when vector is available,
            // preventing zeros from overwriting a previously valid embedding.
            const embedPs = await this.stmt(handle, `
                MATCH (m:Memory {id: $id}) SET m.embedding = $embedding
            `);

            const relPs = await this.stmt(handle, `
                MATCH (m:Memory {id: $memId}), (s:Session {id: $sessId})
                WHERE NOT (m)-[:REMEMBERED_IN]->(s)
                CREATE (m)-[:REMEMBERED_IN]->(s)
            `);

            const chainPs = await this.stmt(handle, `
                MATCH (a:Memory {id: $aId}), (b:Memory {id: $bId})
                WHERE NOT (a)-[:NEXT_MEMORY]->(b)
                CREATE (a)-[:NEXT_MEMORY]->(b)
            `);

            const entityMergePs = await this.stmt(handle, `
                MERGE (e:Entity {id: $id})
                ON CREATE SET
                    e.orgId       = $orgId,
                    e.name        = $name,
                    e.label       = $label,
                    e.description = $description
                ON MATCH SET
                    e.description = $description
            `);

            const hasEntityPs = await this.stmt(handle, `
                MATCH (m:Memory {id: $memId}), (e:Entity {id: $entId})
                WHERE NOT (m)-[:HAS_ENTITY]->(e)
                CREATE (m)-[:HAS_ENTITY]->(e)
            `);

            let prevId: string | null = null;

            for (let i = 0; i < mems.length; i++) {
                const m         = mems[i];
                const embedding = embeddings[i];          // undefined if API unavailable

                // ── Memory node
                await conn.execute(mergePs, {
                    id:            m.id,
                    orgId:         context.orgId,
                    content:       m.content,
                    type:          m.type,
                    confidence:    m.confidence,
                    agentRole:     context.agentRole ?? '',
                    sourceSession: sessionId,
                    createdAt:     now,
                });

                // ── Embedding (only when the API returned a vector for this index)
                if (embedding) {
                    await conn.execute(embedPs, { id: m.id, embedding });
                }

                // ── Session provenance + temporal chain
                await conn.execute(relPs, { memId: m.id, sessId: sessionId });
                if (prevId) await conn.execute(chainPs, { aId: prevId, bId: m.id });
                prevId = m.id;

                // ── Entity nodes + HAS_ENTITY rels
                const entities = entitiesMap.get(m.id) ?? [];
                for (const ent of entities) {
                    const entId = `${context.orgId}-${
                        createHash('sha256')
                            .update(ent.name.trim().toLowerCase())
                            .digest('hex')
                            .slice(0, 16)
                    }`;

                    await conn.execute(entityMergePs, {
                        id:          entId,
                        orgId:       context.orgId,
                        name:        ent.name,
                        label:       ent.label,
                        description: ent.description,
                    });

                    await conn.execute(hasEntityPs, { memId: m.id, entId });
                }
            }

            console.log(
                `[Memory:Kuzu] Stored ${mems.length} memories` +
                (embeddings.length ? ` with embeddings` : '') +
                (entitiesMap.size  ? ` + entities for ${entitiesMap.size} nodes` : '') +
                ` — org ${context.orgId}`,
            );

            // Rebuild SIMILAR edges + communities after every session that produced embeddings.
            // Fire-and-forget — failure is non-fatal and logged inside rebuildCommunities.
            if (embeddings.length > 0) {
                this.rebuildCommunities(context.orgId).catch(() => {});
            }
        } catch (err) {
            console.warn('[Memory:Kuzu] onSessionEnd failed:', err);
        }
    }

    // ── rebuildCommunities (Step 3) ───────────────────────────────────────────
    // Public so it can also be triggered by a scheduled job or admin endpoint.
    // Concurrent calls for the same org are coalesced — the second caller awaits
    // the in-flight rebuild rather than starting a duplicate.

    async rebuildCommunities(orgId: string): Promise<void> {
        const lockKey = `${this.dataDir}:${orgId}:rebuild`;
        const inflight = rebuildLocks.get(lockKey);
        if (inflight) return inflight;

        const run = (async () => {
            try {
                await this._doRebuildCommunities(orgId);
            } finally {
                rebuildLocks.delete(lockKey);
            }
        })();

        rebuildLocks.set(lockKey, run);
        return run;
    }

    private async _doRebuildCommunities(orgId: string): Promise<void> {
        const handle     = await this.getHandle(orgId);
        const { conn }   = handle;

        // ── Phase 1: Fetch all memory metadata ────────────────────────────────
        // Kuzu returns NULL for unset DOUBLE[N] — those nodes are naturally
        // excluded by the pair scan's IS NOT NULL semantics.
        const memPs = await this.stmt(handle, `
            MATCH (m:Memory)
            WHERE m.orgId = $orgId
            RETURN m.id AS id, m.content AS content, m.type AS type,
                   m.confidence AS confidence, m.sourceSession AS sourceSession
        `);
        const memRows: Record<string, any>[] =
            await (await conn.execute(memPs, { orgId })).getAll();

        if (memRows.length < MIN_COMMUNITY_SIZE) return;

        const memById = new Map(memRows.map((r) => [r.id as string, r]));

        // ── Phase 2: Cosine pair scan inside Kuzu (NULLs auto-excluded) ───────
        // Fetch at the lower of the two thresholds so a single query covers
        // both SIMILAR edge creation and community union-find.
        const scanThreshold = Math.min(this.similarityThreshold, this.communityThreshold);
        const pairPs = await this.stmt(handle, `
            MATCH (a:Memory), (b:Memory)
            WHERE a.orgId = $orgId AND b.orgId = $orgId AND a.id < b.id
            WITH a, b, array_cosine_similarity(a.embedding, b.embedding) AS score
            WHERE score >= $threshold
            RETURN a.id AS aId, b.id AS bId, score
        `);
        const pairRows: Record<string, any>[] =
            await (await conn.execute(pairPs, {
                orgId,
                threshold: scanThreshold,
            })).getAll();

        // ── Phase 3: Rebuild SIMILAR edges ────────────────────────────────────
        // Only pairs above similarityThreshold get a SIMILAR edge.
        const simPairs  = pairRows.filter((r) => (r.score as number) >= this.similarityThreshold);
        const delSimPs  = await this.stmt(handle, `
            MATCH (a:Memory)-[r:SIMILAR]->(b:Memory)
            WHERE a.orgId = $orgId
            DELETE r
        `);
        await conn.execute(delSimPs, { orgId });

        if (simPairs.length > 0) {
            const createSimPs = await this.stmt(handle, `
                MATCH (a:Memory {id: $aId}), (b:Memory {id: $bId})
                CREATE (a)-[:SIMILAR {score: $score}]->(b)
            `);
            for (const { aId, bId, score } of simPairs) {
                await conn.execute(createSimPs, { aId, bId, score });
            }
        }

        // ── Phase 4: Union-find → connected components ────────────────────────
        // Only pairs above communityThreshold are merged into communities.
        const commPairs = pairRows.filter((r) => (r.score as number) >= this.communityThreshold);
        if (commPairs.length === 0) return;

        const edges = commPairs.map((r) => ({ aId: r.aId as string, bId: r.bId as string }));
        const components = buildCommunityComponents(edges);

        // Keep only communities with at least MIN_COMMUNITY_SIZE members
        const significant = [...components.values()].filter(
            (members) => members.length >= MIN_COMMUNITY_SIZE,
        );
        if (significant.length === 0) return;

        // ── Phase 5: Replace Community nodes (full rebuild) ───────────────────
        const detachCommPs = await this.stmt(handle, `
            MATCH (c:Community) WHERE c.orgId = $orgId DETACH DELETE c
        `);
        await conn.execute(detachCommPs, { orgId });

        const commMergePs = await this.stmt(handle, `
            MERGE (c:Community {id: $id})
            ON CREATE SET
                c.orgId       = $orgId,
                c.level       = 0,
                c.title       = '',
                c.summary     = '',
                c.weight      = $weight,
                c.rank        = $rank,
                c.memberCount = $memberCount,
                c.createdAt   = $createdAt
            ON MATCH SET
                c.weight      = $weight,
                c.rank        = $rank,
                c.memberCount = $memberCount
        `);
        const inCommPs = await this.stmt(handle, `
            MATCH (m:Memory {id: $memId}), (c:Community {id: $commId})
            CREATE (m)-[:IN_COMMUNITY]->(c)
        `);

        const now      = new Date().toISOString();
        const commDefs: Array<{ id: string; members: string[] }> = [];

        for (const members of significant) {
            const commId = `${orgId}-comm-${
                createHash('sha256')
                    .update([...members].sort().join(','))
                    .digest('hex')
                    .slice(0, 16)
            }`;

            // weight = average confidence of members
            const weight = members.reduce((sum, mid) => {
                return sum + (Number(memById.get(mid)?.confidence) || 0.8);
            }, 0) / members.length;

            await conn.execute(commMergePs, {
                id:          commId,
                orgId,
                weight,
                rank:        members.length,
                memberCount: members.length,
                createdAt:   now,
            });

            for (const memId of members) {
                await conn.execute(inCommPs, { memId, commId });
            }

            commDefs.push({ id: commId, members });
        }

        console.log(
            `[Memory:Kuzu] Rebuilt ${significant.length} communities` +
            ` (${simPairs.length} SIMILAR edges, ${commPairs.length} community pairs) — org ${orgId}`,
        );

        // ── Phase 6: LLM batch summarize ──────────────────────────────────────
        if (this.openaiApiKey) {
            await this._summarizeCommunities(handle, orgId, commDefs, memById);
        }
    }

    private async _summarizeCommunities(
        handle:  DbHandle,
        orgId:   string,
        commDefs: Array<{ id: string; members: string[] }>,
        memById: Map<string, Record<string, any>>,
    ): Promise<void> {
        try {
            const { default: OpenAI } = await import('openai');
            const client = new OpenAI({ apiKey: this.openaiApiKey });

            // Build the batch prompt — all communities in one call
            const clusters = commDefs.map(({ id, members }) => ({
                id,
                memories: members.map((mid) => {
                    const m = memById.get(mid);
                    return `[${m?.type ?? 'SEMANTIC'}] ${m?.content ?? ''}`;
                }),
            }));

            const prompt =
                `You are summarising clusters of memory entries from an AI agent.\n` +
                `For each cluster produce a short title (5-8 words) and a summary (max 120 words).\n` +
                `Return ONLY a JSON array — no prose, no markdown fences.\n\n` +
                `Clusters:\n${JSON.stringify(clusters, null, 2)}\n\n` +
                `Required output format:\n` +
                `[{"id":"<cluster id>","title":"...","summary":"..."}]`;

            const res = await client.chat.completions.create({
                model:           this.entityModel,
                temperature:     0,
                messages:        [{ role: 'user', content: prompt }],
                response_format: { type: 'json_object' },
            });

            const raw = res.choices[0]?.message?.content ?? '[]';

            // Model may wrap in an object key — handle both array and {results:[...]}
            let summaries: Array<{ id: string; title: string; summary: string }>;
            const parsed = JSON.parse(raw);
            summaries = Array.isArray(parsed)
                ? parsed
                : (parsed.results ?? parsed.communities ?? parsed.clusters ?? Object.values(parsed)[0] ?? []);

            const updatePs = await this.stmt(handle, `
                MATCH (c:Community {id: $id})
                SET c.title = $title, c.summary = $summary
            `);

            for (const { id, title, summary } of summaries) {
                if (id && title && summary) {
                    await handle.conn.execute(updatePs, { id, title, summary });
                }
            }

            console.log(`[Memory:Kuzu] Summarised ${summaries.length} communities — org ${orgId}`);
        } catch (err) {
            console.warn('[Memory:Kuzu] Community summarization failed (non-fatal):', err);
        }
    }
}

// ── Union-find (connected components) ────────────────────────────────────────
// Builds community groups from SIMILAR edges. Edges only — isolated nodes are
// not included and will be filtered out by the MIN_COMMUNITY_SIZE guard.

function buildCommunityComponents(
    edges: Array<{ aId: string; bId: string }>,
): Map<string, string[]> {
    const parent = new Map<string, string>();

    const find = (id: string): string => {
        if (!parent.has(id)) parent.set(id, id);
        if (parent.get(id) !== id) parent.set(id, find(parent.get(id)!));
        return parent.get(id)!;
    };

    for (const { aId, bId } of edges) {
        if (!parent.has(aId)) parent.set(aId, aId);
        if (!parent.has(bId)) parent.set(bId, bId);
        const ra = find(aId), rb = find(bId);
        if (ra !== rb) parent.set(ra, rb);
    }

    const groups = new Map<string, string[]>();
    for (const id of parent.keys()) {
        const root = find(id);
        const g = groups.get(root) ?? [];
        g.push(id);
        groups.set(root, g);
    }
    return groups;
}

function mapType(raw: string): MemoryEntry['type'] {
    const t = (raw ?? '').toUpperCase();
    if (t === 'PROCEDURAL') return 'PROCEDURAL';
    if (t === 'EPISODIC')   return 'EPISODIC';
    return 'SEMANTIC';
}
