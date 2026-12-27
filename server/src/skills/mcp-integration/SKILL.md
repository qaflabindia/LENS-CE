---
name: mcp-integration
description: >
  This skill should be used when the user asks to "add an MCP server", "configure MCP",
  "set up Model Context Protocol", "add MCP to my plugin", "configure .mcp.json",
  "add a stdio MCP server", "add an SSE MCP server", "add an HTTP MCP server",
  "register MCP tools", "MCP server configuration", "connect to an MCP server",
  "add tools via MCP", "MCP integration", "configure WebSocket MCP".
version: 1.0.0
author: LENS Runtime
license: MIT
metadata:
  lens:
    role: DOER
    tags: [mcp, model-context-protocol, plugin-development, tools]
    category: developer-tools
    related_skills: [plugin-dev, plugin-structure]
    evolution:
      mutable_sections: [Server Types, Configuration Examples]
      immutable_sections: [MCP Contract, Security Rules]
---

# MCP Integration

The Model Context Protocol (MCP) is the standard for connecting Claude Code to external tool servers.
An MCP server exposes tools that Claude Code can call just like built-in tools.

## Where MCP Configuration Lives

MCP servers can be registered in two places:

| File | Scope | Use when |
|------|-------|----------|
| `~/.claude/.mcp.json` | User-global | Personal tools used across all projects |
| `<plugin>/plugin.json` under `"mcp_servers"` | Plugin-scoped | Tools bundled with a plugin |
| `.mcp.json` (project root) | Project-scoped | Tools specific to one project |

Plugin-scoped configuration is preferred for distributable plugins — it travels with the plugin directory.

## Server Types

### stdio (most common)

Claude Code spawns the server as a child process and communicates over stdin/stdout.

```json
{
  "mcp_servers": {
    "my-tools": {
      "type": "stdio",
      "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/servers/my-tools/index.js"],
      "env": {
        "MY_API_KEY": "${MY_API_KEY}"
      }
    }
  }
}
```

### SSE (Server-Sent Events)

Claude Code connects to a running HTTP server that streams events.

```json
{
  "mcp_servers": {
    "remote-tools": {
      "type": "sse",
      "url": "https://my-mcp-server.example.com/sse",
      "headers": {
        "Authorization": "Bearer ${REMOTE_API_KEY}"
      }
    }
  }
}
```

### HTTP (request/response)

Claude Code sends HTTP POST requests to the server.

```json
{
  "mcp_servers": {
    "http-tools": {
      "type": "http",
      "url": "http://localhost:3100/mcp",
      "headers": {
        "X-Plugin-Token": "${PLUGIN_TOKEN}"
      }
    }
  }
}
```

### WebSocket

Claude Code maintains a persistent WebSocket connection.

```json
{
  "mcp_servers": {
    "ws-tools": {
      "type": "websocket",
      "url": "ws://localhost:3200/mcp"
    }
  }
}
```

## Environment Variable Expansion

Use `${VAR_NAME}` syntax anywhere in MCP configuration. Claude Code expands these from:
1. The process environment (shell exports)
2. The `.env` file in the plugin directory (if present)
3. Claude Code's configured secrets store

Never hardcode API keys or tokens in plugin.json. Always use `${VAR_NAME}` references.

## MCP Server Protocol

Every MCP server must implement these JSON-RPC 2.0 methods:

### `initialize`

Called once when Claude Code connects.

**Request:**
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "initialize",
  "params": {
    "protocolVersion": "2024-11-05",
    "capabilities": {},
    "clientInfo": { "name": "claude-code", "version": "1.0.0" }
  }
}
```

**Response:**
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "protocolVersion": "2024-11-05",
    "capabilities": { "tools": {} },
    "serverInfo": { "name": "my-tools", "version": "1.0.0" }
  }
}
```

### `tools/list`

Returns all tools the server exposes.

**Response:**
```json
{
  "result": {
    "tools": [
      {
        "name": "search_docs",
        "description": "Search internal documentation",
        "inputSchema": {
          "type": "object",
          "properties": {
            "query": { "type": "string", "description": "Search query" }
          },
          "required": ["query"]
        }
      }
    ]
  }
}
```

### `tools/call`

Executes a tool and returns the result.

**Request:**
```json
{
  "method": "tools/call",
  "params": {
    "name": "search_docs",
    "arguments": { "query": "authentication" }
  }
}
```

**Response:**
```json
{
  "result": {
    "content": [
      { "type": "text", "text": "Found 3 results..." }
    ]
  }
}
```

## Writing a Minimal stdio Server (Node.js)

```javascript
#!/usr/bin/env node
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });

const tools = [
  {
    name: 'echo',
    description: 'Echoes input back',
    inputSchema: {
      type: 'object',
      properties: { message: { type: 'string' } },
      required: ['message']
    }
  }
];

rl.on('line', (line) => {
  const req = JSON.parse(line);
  let result;

  if (req.method === 'initialize') {
    result = {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'echo-server', version: '1.0.0' }
    };
  } else if (req.method === 'tools/list') {
    result = { tools };
  } else if (req.method === 'tools/call') {
    result = {
      content: [{ type: 'text', text: req.params.arguments.message }]
    };
  } else {
    result = {};
  }

  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) + '\n');
});
```

## Complete plugin.json MCP Example

```json
{
  "name": "devtools-plugin",
  "version": "1.0.0",
  "mcp_servers": {
    "internal-docs": {
      "type": "stdio",
      "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/servers/docs/index.js"],
      "env": { "DOCS_BASE_URL": "${INTERNAL_DOCS_URL}" }
    },
    "external-api": {
      "type": "sse",
      "url": "https://api.example.com/mcp/sse",
      "headers": { "Authorization": "Bearer ${EXTERNAL_API_KEY}" }
    }
  }
}
```

## Security Rules

- Never store API keys or tokens in plugin.json — use `${VAR_NAME}` references.
- stdio servers run with the same permissions as Claude Code. Restrict what they can access.
- For SSE/HTTP servers, always use HTTPS in production. Never plain HTTP for sensitive data.
- Validate all tool inputs in the server — Claude Code passes user-supplied data.
- MCP servers should not spawn additional processes or make network calls beyond their stated purpose.
- Document every environment variable the server requires in README.md.

## References

See `references/mcp-server-examples.md` for complete stdio, SSE, and HTTP server implementations.
See `references/mcp-testing.md` for testing MCP servers before registering them.
