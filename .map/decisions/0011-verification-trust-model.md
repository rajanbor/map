---
kind: decision
id: adr-0011-verification-trust-model
title: Verification trust model
status: proposed
date: 2026-12-09
owners: [rajanbor]
tags: [security, verification, registry]
priority: high
targets: [agents, claude, gemini, cursor, copilot]
---

# ADR-0011: Verification trust model

## Context

Users need to know what was checked about a resource. A badge that authors can set, or that
follows a resource across versions, would be misleading.

## Problem

Trust metadata has to survive offline use and distribution through mirrors without becoming
something a manifest can claim.

## Alternatives

- **A boolean in the registry document.** Anyone who controls the download controls it.
- **Sigstore or another transparency log.** Stronger provenance, but needs network access
  and infrastructure the project does not run. Compatible as a later addition.
- **Records signed with an Ed25519 registry key.** Chosen.

## Decision

Publication and verification are separate. Moderators may publish a resource without
verifying it. A verification record names one reference, version, and digest, the policy
version, each check with its result, the decision, date, reviewer, and registry. The server
signs it. Verification requires that no automated check failed, that a human confirmed the
functional and security review, and that the reviewer is not the submitter.

Clients report a resource as verified only when the signature matches a key the user
configured in `registry.trustedKeys` or `MAP_TRUSTED_KEYS`, the digest matches, and the
version is not revoked. Any missing part gives "not verified". A key contained in the
registry document is never trusted on its own.

Checks that did not run are recorded as `not-run`. Votes never affect verification.

## Consequences

- New versions start unverified.
- Resources curated through Git are shown as unverified until someone reviews them.
- Revocation reaches offline clients only after `map update`.

## Security implications

Losing the signing key allows forged records, so it must be stored as a secret and rotated
by publishing a new key. Verification lowers risk and does not prove that content is safe.

## Migration

None.

## Verification

- Tests cover forged, altered, transferred, unsigned, and revoked records.
