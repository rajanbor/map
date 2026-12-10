/**
 * Verification records (ADR-0011): signed statements about one immutable version.
 *
 * A record is only as good as the key that signed it. `evaluateTrust` reports "verified"
 * when the signature is valid under a key the *user* configured, the record names this
 * exact reference, version, and digest, and the version is not revoked. Everything else,
 * including missing data, is "unverified", "invalid", or "revoked".
 */

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import type { KeyObject } from "node:crypto";
import recordSchema from "../../../library/schemas/verification-record.schema.json" with { type: "json" };
import type { CheckResult } from "./checks.ts";
import { validateJson } from "./json-schema.ts";

export interface VerificationRecord {
  readonly schemaVersion: 1;
  readonly kind: "map.verification-record";
  readonly ref: string;
  readonly version: string;
  readonly integrity: string;
  readonly policyVersion: string;
  readonly checks: readonly CheckResult[];
  readonly decision: "approved";
  readonly reviewedAt: string;
  readonly reviewer: string;
  readonly registry: string;
  /** The public key itself: `ed25519:<base64url>`. */
  readonly keyId: string;
  readonly signature: string;
}

export interface Revocation {
  readonly ref: string;
  readonly version: string;
  readonly reason: string;
  readonly revokedAt: string;
}

export type TrustStatus = "verified" | "unverified" | "invalid" | "revoked";

export interface Trust {
  readonly status: TrustStatus;
  readonly reason: string;
}

const KEY_PREFIX = "ed25519:";

/** JSON with sorted keys, so signer and verifier hash the same bytes. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function generateSigningKey(): { readonly privateKeyPem: string; readonly keyId: string } {
  const { privateKey } = generateKeyPairSync("ed25519");
  return { privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), keyId: keyIdOf(privateKey) };
}

export function keyIdOf(key: KeyObject | string): string {
  const jwk = createPublicKey(typeof key === "string" ? createPrivateKey(key) : key).export({ format: "jwk" });
  if (jwk.crv !== "Ed25519" || jwk.x === undefined) throw new Error("the signing key must be an Ed25519 key");
  return `${KEY_PREFIX}${jwk.x}`;
}

export function isKeyId(value: string): boolean {
  return /^ed25519:[A-Za-z0-9_-]{43}$/.test(value);
}

export function signRecord(record: Omit<VerificationRecord, "keyId" | "signature">, privateKeyPem: string): VerificationRecord {
  const payload = { ...record, keyId: keyIdOf(privateKeyPem) };
  return { ...payload, signature: sign(null, Buffer.from(canonicalJson(payload)), createPrivateKey(privateKeyPem)).toString("base64url") };
}

/** True when the signature matches the key named in the record. Says nothing about trust. */
export function hasValidSignature(record: VerificationRecord): boolean {
  try {
    const { signature, ...payload } = record;
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: record.keyId.slice(KEY_PREFIX.length) }, format: "jwk" });
    return verify(null, Buffer.from(canonicalJson(payload)), key, Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
}

export interface TrustInput {
  readonly ref: string;
  readonly version: string;
  readonly integrity: string;
  readonly records: readonly unknown[];
  readonly revocations: readonly Revocation[];
  readonly trustedKeys: readonly string[];
}

export function evaluateTrust(input: TrustInput): Trust {
  const revoked = input.revocations.find((entry) => entry.ref === input.ref && entry.version === input.version);
  if (revoked !== undefined) return { status: "revoked", reason: `revoked ${revoked.revokedAt.slice(0, 10)}: ${revoked.reason}` };

  const candidates = input.records.filter((record) => {
    const { ref, version } = (record ?? {}) as Partial<VerificationRecord>;
    return ref === input.ref && version === input.version;
  });
  if (candidates.length === 0) return { status: "unverified", reason: "no verification record exists for this version" };

  let problem = "";
  let untrusted = false;
  for (const candidate of candidates) {
    const errors = validateJson(candidate, recordSchema);
    const record = candidate as VerificationRecord;
    if (errors.length > 0) problem = `malformed verification record (${errors[0]})`;
    else if (record.integrity !== input.integrity) problem = "the verification record is for different content";
    else if (!hasValidSignature(record)) problem = "the verification record has an invalid signature";
    else if (!input.trustedKeys.includes(record.keyId)) untrusted = true;
    else return { status: "verified", reason: `reviewed ${record.reviewedAt.slice(0, 10)} under policy ${record.policyVersion}` };
  }
  if (problem !== "") return { status: "invalid", reason: problem };
  return untrusted
    ? { status: "unverified", reason: "a record exists, but its signing key is not in registry.trustedKeys" }
    : { status: "unverified", reason: "no usable verification record" };
}
