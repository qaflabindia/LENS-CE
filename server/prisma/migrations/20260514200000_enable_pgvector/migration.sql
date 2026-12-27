-- Enable pgvector extension for semantic vector similarity search.
-- LlamaIndex's PGVectorStore manages its own table (agent_memory_vectors)
-- using this extension — no additional Prisma schema changes are needed.
CREATE EXTENSION IF NOT EXISTS vector;
