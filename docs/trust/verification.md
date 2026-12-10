# Verification

**Verified** means that a person reviewed one exact version under a published policy, and
that the registry signed the result. It is not a guarantee that a resource is safe.

## What is checked

| Check | Method |
|---|---|
| Schema, metadata, license, and category | Automated |
| Version is new, and dependencies exist | Automated |
| Files are safe to write, with no links or unsafe paths | Automated |
| Scan for secrets, hidden text, instruction overrides, and risky scripts | Automated |
| Duplicate content and ownership of the name | Automated |
| Functional evaluation | Person |
| Security review of every file | Person |

A failed automated check stops publication. A result that needs review must be explained
by the reviewer. Both human checks need written notes, which are part of the public
record. A reviewer cannot verify a resource that they submitted.

The scan finds known problems. It can miss new ones, and it can report harmless text, for
example in a guide about prompt injection.

## Publication and verification are separate

A moderator can publish a resource without verifying it. It is then shown as "Not
verified", and the CLI says the same. An author, a vote count, or a field in a file can
never make a resource verified.

## The record

A verification record contains the resource, version, content digest, policy version, all
check results, the reviewer, the date, and an Ed25519 signature.
[Format](../../library/docs/schemas/verification-record.md)

Clients check it themselves. A resource is shown as verified only if:

1. the record is for this version and this exact content,
2. the signature is valid,
3. the key is one that you trust, and
4. the version is not revoked.

If any of these is uncertain, the resource is not verified. Any content change needs a new
version, and a new version starts without verification.

## In the CLI

The CLI trusts no signing key by default. Add the key of your registry:

```json
{ "registry": { "trustedKeys": ["ed25519:…"] } }
```

```bash
map verify --require-verified
```

## Revocation

A revoked version cannot be installed. `map verify` and `map update` report installed
copies after the registry is refreshed. A revocation is permanent and has a public reason.

## Current status

No curated resource has a verification record yet. They are shown as "Not verified" until
a maintainer completes a review.
