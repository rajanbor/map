# MAP registry server

The website and API. Resources come from this repository's `.map/`, and stars and votes
come from GitHub. An optional mode adds submissions and moderation with a local database.

Setup, configuration, and backups are described in
[Running the website](../../docs/registry/hosting.md).

| Path | Contents |
|---|---|
| `src/app.ts` | Routes |
| `src/repository.ts`, `scripts/vote-threads.ts` | Stars and votes on GitHub |
| `src/registry.ts`, `src/releases.ts` | Immutable releases and the search index |
| `src/submissions.ts` | Submission, review, verification, revocation |
| `src/auth.ts`, `src/limits.ts`, `src/http.ts` | Sign-in, rate limits, request safety |
| `src/pages/`, `src/markdown.ts` | Server-rendered pages. Every value is escaped. |
| `src/vercel.ts`, `scripts/build-vercel.ts` | Build for Vercel |
| `public/` | Styles and browser scripts. Pages can be read and searched without JavaScript. |

```bash
pnpm --filter @missing-ai-patterns/registry-server test
```
