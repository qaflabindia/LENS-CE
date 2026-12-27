# MCP Server Examples

## Example 1: stdio Server (Node.js)

A minimal MCP server that exposes a `search_docs` tool.

**File:** `servers/docs-search/index.js`

```javascript
#!/usr/bin/env node
'use strict';

const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, terminal: false });

const tools = [
  {
    name: 'search_docs',
    description: 'Search internal documentation by keyword',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query' },
        maxResults: { type: 'number', description: 'Max results (default 5)' }
      },
      required: ['query']
    }
  }
];

function searchDocs(query, maxResults = 5) {
  // Replace with real search logic
  return [{ title: 'Getting Started', url: '/docs/start', snippet: `Found: ${query}` }];
}

function respond(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

rl.on('line', (line) => {
  let req;
  try { req = JSON.parse(line); } catch { return; }

  if (req.method === 'initialize') {
    respond(req.id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'docs-search', version: '1.0.0' }
    });
  } else if (req.method === 'tools/list') {
    respond(req.id, { tools });
  } else if (req.method === 'tools/call') {
    const { name, arguments: args } = req.params;
    if (name === 'search_docs') {
      const results = searchDocs(args.query, args.maxResults);
      respond(req.id, {
        content: [{ type: 'text', text: JSON.stringify(results, null, 2) }]
      });
    } else {
      respond(req.id, { error: { code: -32601, message: `Unknown tool: ${name}` } });
    }
  } else if (req.method === 'notifications/initialized') {
    // No response needed for notifications
  }
});
```

**plugin.json:**
```json
{
  "mcp_servers": {
    "docs-search": {
      "type": "stdio",
      "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/servers/docs-search/index.js"]
    }
  }
}
```

---

## Example 2: SSE Server (Python + FastAPI)

**File:** `servers/remote-api/server.py`

```python
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
import json, asyncio

app = FastAPI()

TOOLS = [
    {
        "name": "get_weather",
        "description": "Get current weather for a city",
        "inputSchema": {
            "type": "object",
            "properties": {
                "city": {"type": "string", "description": "City name"}
            },
            "required": ["city"]
        }
    }
]

@app.post("/mcp")
async def mcp_endpoint(request: dict):
    method = request.get("method")
    req_id = request.get("id")

    if method == "initialize":
        return {
            "jsonrpc": "2.0", "id": req_id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "remote-api", "version": "1.0.0"}
            }
        }
    elif method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}}
    elif method == "tools/call":
        name = request["params"]["name"]
        args = request["params"]["arguments"]
        if name == "get_weather":
            result = f"Weather in {args['city']}: Sunny, 22°C"
            return {
                "jsonrpc": "2.0", "id": req_id,
                "result": {"content": [{"type": "text", "text": result}]}
            }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=3100)
```

**plugin.json:**
```json
{
  "mcp_servers": {
    "remote-api": {
      "type": "http",
      "url": "http://localhost:3100/mcp"
    }
  }
}
```

---

## Example 3: Multi-tool stdio Server (TypeScript)

**File:** `servers/devtools/index.ts`

```typescript
import * as readline from 'readline';
import { execSync } from 'child_process';

const rl = readline.createInterface({ input: process.stdin, terminal: false });

const tools = [
  {
    name: 'run_tests',
    description: 'Run the project test suite',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Test file pattern (optional)' }
      },
      required: []
    }
  },
  {
    name: 'lint',
    description: 'Run linter on a file or directory',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to lint' }
      },
      required: ['path']
    }
  }
];

function respond(id: number | string, result: unknown): void {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

rl.on('line', (line: string) => {
  let req: { jsonrpc: string; id: number; method: string; params?: { name?: string; arguments?: Record<string, string> } };
  try { req = JSON.parse(line); } catch { return; }

  if (req.method === 'initialize') {
    respond(req.id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'devtools', version: '1.0.0' }
    });
  } else if (req.method === 'tools/list') {
    respond(req.id, { tools });
  } else if (req.method === 'tools/call' && req.params) {
    const { name, arguments: args = {} } = req.params;
    try {
      let output = '';
      if (name === 'run_tests') {
        output = execSync(`npx jest ${args.pattern ?? ''}`, { encoding: 'utf8' });
      } else if (name === 'lint') {
        output = execSync(`npx eslint ${args.path}`, { encoding: 'utf8' });
      }
      respond(req.id, { content: [{ type: 'text', text: output }] });
    } catch (err: unknown) {
      const error = err as { stdout?: string; stderr?: string; message?: string };
      respond(req.id, {
        content: [{ type: 'text', text: error.stdout ?? error.stderr ?? error.message ?? String(err) }],
        isError: true
      });
    }
  }
});
```
