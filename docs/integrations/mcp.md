# MCP server

`@missing-ai-patterns/mcp` gives an AI client read access to resources through the
[Model Context Protocol](https://modelcontextprotocol.io). It is experimental and not on
npm yet, so build it from this repository:

```bash
pnpm install && pnpm build
```

Then add it to your client. The argument is the project it may read.

```json
{
  "mcpServers": {
    "map": { "command": "node", "args": ["/path/to/map/packages/mcp/dist/map-mcp.js", "/path/to/project"] }
  }
}
```

| Tool | Purpose |
|---|---|
| `search_resources` | Search by text, type, category, or verification |
| `get_resource` | Metadata, versions, and trust status |
| `read_resource` | One file of a resource |
| `get_verification` | Trust status and the signed record |
| `list_installed` | Resources in the project's `map.lock` |
| `recommend_patterns` | Patterns that fit the detected project |
| `validate_workspace` | Problems in the project's `.map/` |

Every tool is read-only. There is no tool to install, publish, vote, or change files. Use
the CLI for those, so that a person stays in control.

Resource content is returned with a notice that it is untrusted reference material.

The server uses the registry that the CLI has cached. Run `map update` to refresh it.
`MAP_REGISTRY`, `MAP_REGISTRY_API`, `MAP_TRUSTED_KEYS`, and `MAP_OFFLINE` work as they do
in the CLI.
