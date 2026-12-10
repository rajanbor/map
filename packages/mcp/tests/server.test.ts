/** Every tool through a real MCP client, and proof that the project is not changed. */

import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { createDefaultServices } from "@missing-ai-patterns/cli";
import { createMcpServer } from "../src/server.ts";

let root: string;
let client: Client;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "map-mcp-"));
  await mkdir(join(root, ".map/knowledge"), { recursive: true });
  await writeFile(join(root, ".map/knowledge/terms.md"), "---\ntype: knowledge\ndescription: Words\n---\nText\n");
  await writeFile(join(root, ".map/knowledge/bad.md"), "---\ntype: knowledge\nverified: true\n---\nText\n");
  await writeFile(join(root, "requirements.txt"), "openai\nchromadb\n");
  process.env["MAP_HOME"] = join(root, "home");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(root, createDefaultServices(), "0.0.0").connect(serverSide);
  client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

async function call(name: string, args: Record<string, unknown> = {}): Promise<{ error: boolean; texts: string[]; json: () => Json }> {
  const result = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
  const texts = result.content.map((entry) => entry.text);
  return { error: result.isError === true, texts, json: () => JSON.parse(texts[0]!) };
}

describe("MCP server", () => {
  it("offers only read-only tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["get_resource", "get_verification", "list_installed", "read_resource", "recommend_patterns", "search_resources", "validate_workspace"]);
    expect(tools.every((tool) => tool.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("searches and reads the registry", async () => {
    expect((await call("search_resources", { query: "chukning", type: "patterns" })).json().resources[0]).toMatchObject({ ref: "pattern/retrieval/chunking", trust: "unverified" });
    expect((await call("search_resources", { query: "", category: "ai/retrieval", sort: "newest", limit: 1 })).json().resources).toHaveLength(1);
    expect((await call("read_resource", { ref: "retrieval/chunking", path: "acceptance.md" })).error).toBe(false);
    expect((await call("search_resources", { verified: true })).json().total).toBe(0);
    expect((await call("get_resource", { ref: "retrieval/chunking@^1.0.0" })).json()).toMatchObject({ version: "1.0.0", files: expect.arrayContaining(["README.md"]) });
    expect((await call("get_verification", { ref: "pattern/retrieval/chunking" })).json()).toMatchObject({ record: null });
    const read = await call("read_resource", { ref: "pattern/retrieval/chunking" });
    expect(read.texts[0]).toContain("untrusted third-party content");
    expect(read.texts[1]).toContain("# Chunking");
  });

  it("does not return a revoked version", async () => {
    const document = JSON.parse(await readFile(new URL("../../cli/registry-snapshot/registry.json", import.meta.url), "utf8"));
    const path = join(root, "registry.json");
    await writeFile(path, JSON.stringify({ ...document, revocations: [{ ref: "pattern/retrieval/chunking", version: "1.0.0", reason: "Test", revokedAt: "2026-12-09T00:00:00.000Z" }] }));
    process.env["MAP_REGISTRY"] = path;
    try {
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await createMcpServer(root, createDefaultServices(), "0.0.0").connect(serverSide);
      client = new Client({ name: "test", version: "0.0.0" });
      await client.connect(clientSide);
      expect((await call("read_resource", { ref: "pattern/retrieval/chunking" })).texts[0]).toContain("revoked");
      expect((await call("search_resources", { query: "chunking", type: "pattern" })).json().resources).toEqual([]);
    } finally {
      delete process.env["MAP_REGISTRY"];
    }
  });

  it("explains mistakes instead of failing", async () => {
    expect((await call("get_resource", { ref: "skill/none" })).error).toBe(true);
    expect((await call("get_resource", { ref: "retrieval/chunking@9.0.0" })).texts[0]).toContain("has no version 9.0.0");
    expect((await call("read_resource", { ref: "retrieval/chunking", path: "../../../etc/passwd" })).texts[0]).toContain("has no file");
    expect((await call("search_resources", { type: "robot" })).texts[0]).toContain("Unknown type");
  });

  it("reads the project without changing it", async () => {
    const before = await readdir(root, { recursive: true });
    expect((await call("list_installed")).json()).toEqual({ resources: [] });
    expect((await call("recommend_patterns")).json().recommendations.length).toBeGreaterThan(0);
    const report = (await call("validate_workspace")).json();
    expect(report.valid).toBe(false);
    expect(report.resources.map((entry: { ref: string; errors: string[] }) => [entry.ref, entry.errors.length > 0])).toEqual([["knowledge/bad", true], ["knowledge/terms", false]]);
    expect(await readdir(root, { recursive: true })).toEqual(before);
    expect(await readFile(join(root, "requirements.txt"), "utf8")).toBe("openai\nchromadb\n");
  });
});
