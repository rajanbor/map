/**
 * Operational data in SQLite: accounts, sessions, votes, submissions, moderation, and
 * verification. Published content is not here; it is in release files.
 */

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { SQLInputValue } from "node:sqlite";
import { DatabaseSync, backup } from "node:sqlite";

/** Append only. Each entry runs once, in order, inside a transaction. */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    github_id INTEGER NOT NULL UNIQUE,
    login TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE votes (
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    ref TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (account_id, ref)
  ) STRICT;
  CREATE INDEX votes_by_ref ON votes (ref);
  CREATE TABLE submissions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    ref TEXT NOT NULL,
    version TEXT NOT NULL,
    integrity TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('in-review', 'changes-requested', 'rejected', 'approved', 'published')),
    files TEXT NOT NULL,
    attribution TEXT NOT NULL,
    account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    checks TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX submissions_by_state ON submissions (state, created_at);
  CREATE TABLE verifications (
    ref TEXT NOT NULL,
    version TEXT NOT NULL,
    record TEXT NOT NULL,
    PRIMARY KEY (ref, version)
  ) STRICT;
  CREATE TABLE version_flags (
    ref TEXT NOT NULL,
    version TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('quarantined', 'revoked')),
    reason TEXT NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (ref, version)
  ) STRICT;
  CREATE TABLE deprecations (
    ref TEXT PRIMARY KEY,
    reason TEXT NOT NULL,
    at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE reports (
    id INTEGER PRIMARY KEY,
    ref TEXT NOT NULL,
    reason TEXT NOT NULL,
    detail TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  ) STRICT;
  -- Every moderation decision. Rows are never updated or deleted.
  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    submission_id TEXT,
    ref TEXT NOT NULL,
    version TEXT,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    note TEXT NOT NULL,
    at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX events_by_ref ON events (ref, id);
  CREATE TRIGGER events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
  CREATE TRIGGER events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
  `,
];

export type Row = Record<string, string | number | null>;

export class Database {
  private readonly db: DatabaseSync;

  private constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Opens the database. Existing data is backed up before a migration changes it. */
  static async open(path: string): Promise<Database> {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(path);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    const current = Number((db.prepare("PRAGMA user_version").get() as Row)["user_version"]);
    if (current > MIGRATIONS.length) throw new Error(`the database has schema version ${current}, which is newer than this server supports (${MIGRATIONS.length})`);
    if (current > 0 && current < MIGRATIONS.length && path !== ":memory:") await backup(db, `${path}.v${current}.backup`);
    const database = new Database(db);
    for (let version = current; version < MIGRATIONS.length; version += 1) {
      database.transaction(() => {
        db.exec(MIGRATIONS[version]!);
        db.exec(`PRAGMA user_version = ${version + 1}`);
      });
    }
    return database;
  }

  all(sql: string, ...values: SQLInputValue[]): Row[] {
    return this.db.prepare(sql).all(...values) as Row[];
  }

  get(sql: string, ...values: SQLInputValue[]): Row | undefined {
    return this.db.prepare(sql).get(...values) as Row | undefined;
  }

  run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...values).changes);
  }

  transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}
