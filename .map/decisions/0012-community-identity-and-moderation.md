---
kind: decision
id: adr-0012-community-identity-and-moderation
title: Community identity and moderation
status: proposed
date: 2026-12-09
owners: [rajanbor]
tags: [community, security, privacy]
priority: normal
targets: [agents, claude, gemini, cursor, copilot]
---

# ADR-0012: Community identity and moderation

## Context

The registry accepts contributions and votes. Contributors may want to stay anonymous, and
open forms attract abuse.

## Problem

Attribution must not let someone pose as another person. Vote counts must resist
manipulation without collecting more personal data than needed.

## Alternatives

- **Accounts for everything.** Simple, but excludes anonymous contributors.
- **Cookie or address based votes.** No sign-in, but trivial to inflate.
- **Sign-in for votes, optional for submissions.** Chosen.

## Decision

Votes require a GitHub sign-in and are unique per account and resource. Submissions can be
anonymous, use a display name, or use a GitHub identity. GitHub attribution is taken from
the signed-in session, never from a form field or manifest. Display names that imitate the
project or a GitHub handle are rejected.

Every submission enters one queue, whichever interface sent it. Moderators are listed by
account id in server configuration. The server stores the GitHub id and login, no email and
no access token. Network addresses are used for rate limits only as a keyed hash that
changes daily.

A development sign-in exists for local testing. It is refused in production mode and for
any listener that is not on a loopback address.

## Consequences

- People without GitHub accounts can contribute but not vote.
- Reviewing the queue is manual work.

## Security implications

State-changing requests require a same-origin `Origin` header when a session is present.
Anonymous submitters get a random token to follow their submission; only its hash is stored.

## Migration

None.

## Verification

- Tests cover duplicate votes, impersonation, rate limits, cross-site requests, and
  attempts to reach unapproved content.
