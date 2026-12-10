#!/usr/bin/env node
/** Usage: map-mcp [project]. Speaks MCP over standard input and output. */

import { resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createDefaultServices } from "@missing-ai-patterns/cli";
import { createMcpServer } from "./server.ts";
import manifest from "../package.json" with { type: "json" };

await createMcpServer(resolve(process.argv[2] ?? "."), createDefaultServices(), manifest.version).connect(new StdioServerTransport());
