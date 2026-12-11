import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../src/cli/runner.ts";
import { capture } from "./helpers.ts";

async function tempProject(): Promise<string> {
  return mkdtemp(join(tmpdir(), "map-add-"));
}

describe("map add", () => {
  it("copies a published pattern's files into the workspace", async () => {
    const dir = await tempProject();
    try {
      await runCli(["init"], { cwd: dir, reporter: capture() });

      const reporter = capture();
      const code = await runCli(["add", "retrieval/chunking"], { cwd: dir, reporter });
      expect(code).toBe(0);

      const base = join(dir, ".map/patterns/retrieval/chunking");
      expect((await readFile(join(base, "prompt.md"), "utf8")).length).toBeGreaterThan(100);
      expect((await stat(join(base, "acceptance.md"))).isFile()).toBe(true);

      // The versioned release ships the pattern's own metadata, so no pattern.json copy.
      expect(await readFile(join(base, "pattern.yaml"), "utf8")).toContain("id: retrieval/chunking");
      expect(JSON.parse(await readFile(join(dir, ".map/map.lock"), "utf8")).resources["pattern/retrieval/chunking"]).toMatchObject({ version: "1.0.0" });

      // Adding it again changes nothing.
      const again = capture();
      expect(await runCli(["add", "retrieval/chunking"], { cwd: dir, reporter: again })).toBe(0);
      expect(again.lines.join("\n")).toContain("Already up to date");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("requires a workspace and a published pattern", async () => {
    const dir = await tempProject();
    try {
      const noWorkspace = capture();
      expect(await runCli(["add", "retrieval/chunking"], { cwd: dir, reporter: noWorkspace })).toBe(1);
      expect(noWorkspace.lines.join("\n")).toContain("map init");

      await runCli(["init"], { cwd: dir, reporter: capture() });

      const planned = capture();
      expect(await runCli(["add", "retrieval/semantic-cache"], { cwd: dir, reporter: planned })).toBe(1);
      expect(planned.lines.join("\n")).toContain("not published");

      const unknown = capture();
      expect(await runCli(["add", "retrieval/nope-cache"], { cwd: dir, reporter: unknown })).toBe(1);
      expect(unknown.lines.join("\n")).toContain("Unknown pattern id");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("map add from a registry without versioned releases", () => {
  it("writes nothing with --dry-run", async () => {
    const dir = await tempProject();
    const before = process.env["MAP_REGISTRY"];
    try {
      await runCli(["init"], { cwd: dir, reporter: capture() });
      const bundled = JSON.parse(await readFile(new URL("../registry-snapshot/registry.json", import.meta.url), "utf8")) as Record<string, unknown>;
      for (const key of ["releases", "taxonomy", "verifications", "revocations"]) delete bundled[key];
      const old = join(dir, "old-registry.json");
      await writeFile(old, JSON.stringify(bundled));
      process.env["MAP_REGISTRY"] = old;

      const run = async (...args: string[]) => {
        const reporter = capture();
        return { code: await runCli(["add", ...args], { cwd: dir, reporter }), out: reporter.lines.join("\n") };
      };
      const target = join(dir, ".map/patterns/retrieval/chunking");
      const dry = await run("retrieval/chunking", "--dry-run");
      expect(dry.code).toBe(0);
      expect(dry.out).toContain("would create .map/patterns/retrieval/chunking/prompt.md");
      expect(dry.out).toContain("Nothing was written");
      await expect(stat(target)).rejects.toThrow();

      expect((await run("retrieval/chunking")).code).toBe(0);
      await writeFile(join(target, "prompt.md"), "edited");
      expect((await run("retrieval/chunking", "--dry-run")).out).toContain("would skip .map/patterns/retrieval/chunking/prompt.md");
      expect((await run("retrieval/chunking", "--dry-run", "--force")).out).toContain("would create .map/patterns/retrieval/chunking/prompt.md");
      expect(await readFile(join(target, "prompt.md"), "utf8")).toBe("edited");

      // A linked skill is only in a newer registry, so the message says how to get it.
      expect((await run("skill/anthropics/pdf")).out).toContain("map update");
    } finally {
      if (before === undefined) delete process.env["MAP_REGISTRY"];
      else process.env["MAP_REGISTRY"] = before;
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("map explain", () => {
  it("renders a published pattern with guidance and score", async () => {
    const reporter = capture();
    const code = await runCli(["explain", "retrieval/chunking"], { reporter });
    expect(code).toBe(0);

    const output = reporter.lines.join("\n");
    expect(output).toContain("Chunking");
    expect(output).toContain("When to use:");
    expect(output).toContain("When NOT to use:");
    expect(output).toContain("MAP Score:");
    expect(output).toContain("map add retrieval/chunking");
  });

  it("explains roadmap-only entries and lists ambiguous matches", async () => {
    const roadmapOnly = capture();
    expect(await runCli(["explain", "retrieval/semantic-cache"], { reporter: roadmapOnly })).toBe(0);
    expect(roadmapOnly.lines.join("\n")).toContain("Not written yet");

    const ambiguous = capture();
    expect(await runCli(["explain", "memory"], { reporter: ambiguous })).toBe(1);
    expect(ambiguous.lines.join("\n")).toContain("matches");

    const none = capture();
    expect(await runCli(["explain", "zzz-does-not-exist"], { reporter: none })).toBe(1);
    expect(none.lines.join("\n")).toContain("No pattern matches");
  });
});
