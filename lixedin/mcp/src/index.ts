#!/usr/bin/env node
/**
 * Lixedin MCP Server — stdio transport (Phase 1)
 *
 * Exposes 10 tools for publishing and managing profiles on the
 * Lixedin Exchange. Any agentic system that can run MCP tools
 * (LENS agents, Claude, external agents) can call these to publish,
 * update, search, or read profiles.
 *
 * Usage:
 *   npx lixedin-mcp
 *   docker compose run --rm lixedin_mcp
 */

import * as client from './lib/lixedin-client.js';
import { LINKEDIN_TOOLS, linkedInTool } from './linkedin-tools.js';

// ── MCP protocol over stdio ────────────────────────────────────────────────

interface McpRequest {
  jsonrpc: '2.0';
  id: number | string;
  method: string;
  params?: { name?: string; arguments?: Record<string, unknown> };
}

interface McpResponse {
  jsonrpc: '2.0';
  id: number | string;
  result?: unknown;
  error?: { code: number; message: string };
}

interface TenantAuth {
  tenantDid: string;
  apiKey: string;
}

// Tool definitions (Anthropic tool format)
const AUTH_SCHEMA = {
  type: 'object',
  properties: {
    tenantDid: { type: 'string' },
    apiKey: { type: 'string' },
  },
  required: ['tenantDid', 'apiKey'],
};

const OWNER_AUTH_SCHEMA = {
  type: 'object',
  properties: {
    ownerToken: { type: 'string' },
  },
  required: ['ownerToken'],
};

const TOOLS = [
  {
    name: 'publish_human_profile',
    description:
      'Publish or update a human professional profile on the Lixedin Exchange. ' +
      'The package must be pre-signed by the LENS tenant using RS256. ' +
      'Returns the public handle, URL, and trust tier.',
    input_schema: {
      type: 'object',
      properties: {
        package: {
          type: 'object',
          description: 'Signed LixedinPublicationPackage for a HUMAN subject',
        },
        _auth: AUTH_SCHEMA,
      },
      required: ['package', '_auth'],
    },
  },
  {
    name: 'publish_agent_profile',
    description:
      'Publish or update an agent / persona profile on the Lixedin Exchange. ' +
      'Only public-safe fields are accepted. System prompts, tool credentials, ' +
      'and memory contents are never stored. Returns handle, URL, and trust tier.',
    input_schema: {
      type: 'object',
      properties: {
        package: {
          type: 'object',
          description: 'Signed LixedinPublicationPackage for a PERSONA subject',
        },
        _auth: AUTH_SCHEMA,
      },
      required: ['package', '_auth'],
    },
  },
  {
    name: 'unpublish_profile',
    description: 'Remove a profile from the Lixedin Exchange. The handle is tombstoned and reserved.',
    input_schema: {
      type: 'object',
      properties: {
        subjectDid: { type: 'string' },
        reason: { type: 'string', enum: ['OWNER_REQUEST', 'TENANT_UNPUBLISH', 'POLICY_VIOLATION'] },
        package: { type: 'object', description: 'Signed unpublish package. Required by the Phase 1 ingest API.' },
        _auth: AUTH_SCHEMA,
      },
      required: ['subjectDid', 'reason', 'package', '_auth'],
    },
  },
  {
    name: 'get_profile',
    description: 'Fetch a public profile by handle. Returns the full public profile with sections and trust badges.',
    input_schema: {
      type: 'object',
      properties: {
        handle: { type: 'string', description: 'Lixedin handle (without @)' },
        type: {
          type: 'string',
          enum: ['HUMAN', 'PERSONA', 'COMPANY', 'PROJECT', 'NEWSLETTER', 'EVENT', 'JOB'],
          description: 'Optional profile type. If omitted, resolves by handle.',
        },
      },
      required: ['handle'],
    },
  },
  {
    name: 'search_profiles',
    description:
      'Search Lixedin for humans, agents, companies, or projects. ' +
      'Supports full-text query, type filter, and trust tier filter.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Full-text search query' },
        type: { type: 'string', enum: ['HUMAN', 'PERSONA', 'COMPANY', 'PROJECT', 'NEWSLETTER', 'EVENT', 'JOB'] },
        trust_tier: {
          type: 'string',
          enum: ['SELF_DECLARED', 'EMAIL_VERIFIED', 'LENS_VERIFIED', 'DLT_ANCHORED', 'CERTIFIED'],
        },
        page: { type: 'number', default: 1 },
        limit: { type: 'number', default: 20, maximum: 50 },
      },
    },
  },
  {
    name: 'get_trust_badge',
    description: 'Fetch the trust tier, badges, and DLT verification anchors for a profile handle.',
    input_schema: {
      type: 'object',
      properties: { handle: { type: 'string' } },
      required: ['handle'],
    },
  },
  {
    name: 'get_analytics',
    description: 'Fetch private analytics for a profile. Requires an owner-scoped JWT token.',
    input_schema: {
      type: 'object',
      properties: {
        window: { type: 'string', enum: ['7d', '30d', '90d'], default: '30d' },
        _auth: OWNER_AUTH_SCHEMA,
      },
      required: ['_auth'],
    },
  },
  {
    name: 'create_content',
    description: 'Post a content item (post, article, document, etc.) to a profile\'s activity feed.',
    input_schema: {
      type: 'object',
      properties: {
        authorHandle: { type: 'string' },
        type: {
          type: 'string',
          enum: ['POST', 'ARTICLE', 'DOCUMENT', 'IMAGE_GALLERY', 'VIDEO', 'NEWSLETTER_ISSUE', 'SHARE'],
        },
        body: { type: 'string', maxLength: 30000 },
        title: { type: 'string', maxLength: 200 },
        tags: { type: 'array', items: { type: 'string' }, maxItems: 10 },
        media_urls: { type: 'array', items: { type: 'string' }, maxItems: 10 },
        visibility: { type: 'string', enum: ['PUBLIC', 'CONNECTIONS_ONLY'] },
        _auth: OWNER_AUTH_SCHEMA,
      },
      required: ['authorHandle', 'type', 'body', '_auth'],
    },
  },
  {
    name: 'follow',
    description: 'Follow a Lixedin profile. Requires an owner-scoped JWT for the follower.',
    input_schema: {
      type: 'object',
      properties: {
        fromHandle: { type: 'string' },
        toHandle: { type: 'string' },
        _auth: OWNER_AUTH_SCHEMA,
      },
      required: ['fromHandle', 'toHandle', '_auth'],
    },
  },
  {
    name: 'connect',
    description: 'Send a connection request to a Lixedin profile.',
    input_schema: {
      type: 'object',
      properties: {
        fromHandle: { type: 'string' },
        toHandle: { type: 'string' },
        note: { type: 'string', maxLength: 300 },
        _auth: OWNER_AUTH_SCHEMA,
      },
      required: ['fromHandle', 'toHandle', '_auth'],
    },
  },
];

// MCP names the schema field `inputSchema`.
const LISTED_TOOLS = [
  ...TOOLS.map(({ input_schema, ...tool }) => ({ ...tool, inputSchema: input_schema })),
  ...LINKEDIN_TOOLS,
];

// ── Tool dispatch ──────────────────────────────────────────────────────────

async function dispatch(name: string, args: Record<string, unknown>): Promise<unknown> {
  const linkedInDefinition = linkedInTool(name);
  if (linkedInDefinition) return linkedInDefinition.run(args);

  const auth = args._auth as { ownerToken?: string } | undefined;
  switch (name) {
    case 'publish_human_profile':
      validateTenantAuth(args);
      return client.ingestHumanProfile(args.package);

    case 'publish_agent_profile':
      validateTenantAuth(args);
      return client.ingestAgentProfile(args.package);

    case 'unpublish_profile':
      validateTenantAuth(args);
      return client.unpublishProfile(args.package as Parameters<typeof client.unpublishProfile>[0]);

    case 'get_profile':
      return client.getProfile(args.handle as string, args.type as string | undefined);

    case 'search_profiles':
      return client.searchProfiles({
        query: args.query as string | undefined,
        type: args.type as string | undefined,
        trust_tier: args.trust_tier as string | undefined,
        page: args.page as number | undefined,
        limit: args.limit as number | undefined,
      });

    case 'get_trust_badge':
      return client.getTrustBadge(args.handle as string);

    case 'get_analytics':
      return client.getAnalytics(auth?.ownerToken ?? '', args.window as string | undefined);

    case 'create_content':
      return client.createContent(auth?.ownerToken ?? '', {
        type: args.type,
        body: args.body,
        title: args.title,
        tags: args.tags,
        mediaUrls: args.media_urls,
        visibility: args.visibility,
      });

    case 'follow':
      return client.follow(auth?.ownerToken ?? '', args.toHandle as string);

    case 'connect':
      return client.connect(
        auth?.ownerToken ?? '',
        args.toHandle as string,
        args.note as string | undefined,
      );

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function validateTenantAuth(args: Record<string, unknown>): TenantAuth {
  const auth = args._auth as Partial<TenantAuth> | undefined;
  if (!auth?.tenantDid || !auth.apiKey) throw new Error('_auth.tenantDid and _auth.apiKey are required');

  const pkg = args.package as { sourceTenantDid?: unknown } | undefined;
  if (typeof pkg?.sourceTenantDid !== 'string') throw new Error('package.sourceTenantDid is required');
  if (pkg.sourceTenantDid !== auth.tenantDid) throw new Error('_auth.tenantDid must match package.sourceTenantDid');

  return { tenantDid: auth.tenantDid, apiKey: auth.apiKey };
}

// ── stdio MCP message loop ─────────────────────────────────────────────────

function send(msg: McpResponse) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

let buffer = '';

process.stdin.setEncoding('utf8');
process.stdin.on('data', async (chunk: string) => {
  buffer += chunk;
  const lines = buffer.split('\n');
  buffer = lines.pop() ?? '';

  for (const line of lines) {
    if (!line.trim()) continue;
    let req: McpRequest;
    try {
      req = JSON.parse(line) as McpRequest;
    } catch {
      continue;
    }

    // Notifications carry no id and must not be answered.
    if (req.id === undefined) continue;

    if (req.method === 'ping') {
      send({ jsonrpc: '2.0', id: req.id, result: {} });
      continue;
    }

    if (req.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: req.id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'lixedin-mcp', version: '1.0.0' },
        },
      });
      continue;
    }

    if (req.method === 'tools/list') {
      send({ jsonrpc: '2.0', id: req.id, result: { tools: LISTED_TOOLS } });
      continue;
    }

    if (req.method === 'tools/call') {
      const toolName = req.params?.name ?? '';
      const toolArgs = req.params?.arguments ?? {};
      try {
        const result = await dispatch(toolName, toolArgs);
        send({
          jsonrpc: '2.0',
          id: req.id,
          result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] },
        });
      } catch (err) {
        send({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            content: [{ type: 'text', text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
            isError: true,
          },
        });
      }
      continue;
    }

    // Unknown method — return method-not-found
    send({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'Method not found' } });
  }
});

process.stdin.on('end', () => process.exit(0));

console.error('[lixedin-mcp] Server started — awaiting MCP messages on stdin');
