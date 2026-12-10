# Running the website

The website is built from this repository. Resources come from [`.map/`](../../.map/), and
stars and votes come from GitHub, so it needs no database and runs on free plans.

## Local

From the repository root:

```bash
pnpm install && pnpm build
```

```bash
pnpm registry
```

Open `http://localhost:4321`. Restart the server after you change `.map/`.

With `MAP_DEV_LOGIN=1` in `apps/registry/.env` and no GitHub App, you can try the hearts.
These votes stay in a file on your computer, and never reach GitHub.

## Vercel

1. In Vercel, choose **Add New > Project** and import the GitHub repository.
2. Keep the root directory and the settings from `vercel.json`, and deploy.

Every merge to `main` then updates the site, and every pull request gets a preview. Vercel
asks for your permission before it builds a pull request from a fork. Invalid content
stops the build, and the previous version stays online.

Everything works without variables, except voting on the website itself: until sign-in is
set up, the vote button opens the resource's thread on GitHub.

| Variable | Purpose |
|---|---|
| `MAP_BASE_URL` | Your own domain, for example `https://map.example`. For the Production environment only. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Sign-in for voting, from the GitHub App below. For the Production environment only. |
| `GITHUB_TOKEN` | Recommended. A fine-grained token with public read access and no other permission. Without it, GitHub allows 60 requests an hour for an address, which other Vercel projects share, so stars and votes can be missing at times. |

Deploy again after you change a variable.

## Votes

Each resource has one closed issue with the label `votes`, and a vote is a 👍 reaction on
it. The [vote threads workflow](../../.github/workflows/vote-threads.yml) creates the
issues after a merge. Do not lock them, because GitHub then refuses reactions. The website
refreshes stars and votes about every five minutes.

To let people vote on the website, create a GitHub App:

1. On GitHub, open **Settings > Developer settings > GitHub Apps > New GitHub App**.
2. Set the homepage to the website, and the callback URL to
   `https://<your domain>/auth/github/callback`. Turn the webhook off.
3. Under **Repository permissions**, set **Issues** to **Read and write**. Add nothing else.
4. Under **Where can this GitHub App be installed**, choose **Any account**. Otherwise only
   you can sign in.
5. Create the app, generate a client secret, and set both variables in Vercel.
6. Choose **Install App**, and install it on this repository only.

The app acts only where it is installed, so a visitor's session can do nothing outside this
repository. The session is an encrypted cookie that lasts at most eight hours.

## Build the Vercel output locally

```bash
pnpm --filter @missing-ai-patterns/registry-server build:vercel
```

## A server with its own submissions

With `MAP_SUBMISSIONS=1` the server also accepts submissions and votes without GitHub, and
has moderation and signed verification. It then keeps its own database and needs a machine
with a durable disk. Copy `apps/registry/.env.example` to `apps/registry/.env` and set the
variable to try it. The example has a local sign-in that works only on your computer.

In production, set `NODE_ENV=production` and run it behind a reverse proxy that provides
HTTPS.

| Variable | Purpose |
|---|---|
| `MAP_BASE_URL` | Public `https` address. Required. |
| `MAP_DATA_DIR` | Releases and database |
| `MAP_SUBMISSIONS` | `1` turns this mode on |
| `HOST`, `PORT` | Listen address. The default is `127.0.0.1:4321`. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | OAuth app. The callback is `<MAP_BASE_URL>/auth/github/callback`. No scopes are used. |
| `MAP_MODERATORS` | Numeric GitHub account ids, separated by commas |
| `MAP_SIGNING_KEY_FILE` | Key that signs verification records |
| `MAP_TRUSTED_KEYS` | Public keys of earlier signing keys |
| `MAP_TRUST_PROXY` | `1` if the proxy sets `X-Forwarded-For` |
| `GITHUB_TOKEN` | Optional token without scopes, for a higher import rate limit |

Create the signing key on the server, keep it out of Git, and publish the public key:

```bash
node apps/registry/src/keygen.ts > signing-key.pem
```

Run one process per data directory. Rate limits are kept in memory.

## Data

| Path in `MAP_DATA_DIR` | Contents | Can be rebuilt |
|---|---|---|
| `releases/` | One immutable file per published version | Curated ones, from `.map/` |
| `registry.db` | Accounts, votes, submissions, decisions, verification records | No |

At startup the server publishes new curated versions from `.map/` and builds the search
index. Starting it again changes nothing. A release file whose content does not match its
digest is ignored, and `/healthz` then returns 503.

## Backup and recovery

Back up the whole data directory. With the server running, copy the database like this,
and then copy `releases/`:

```bash
sqlite3 data/registry.db ".backup 'backup/registry.db'"
```

Before a schema migration the server writes `registry.db.v<N>.backup`. To go back, stop
the server, replace `registry.db` with that file, remove `registry.db-wal` and
`registry.db-shm`, and start the earlier server version.

## Use it from the CLI

Download the index, and then use any command:

```bash
MAP_REGISTRY=http://localhost:4321/registry.json map update
```

```bash
MAP_REGISTRY_API=http://localhost:4321 map add pattern/retrieval/chunking
```

In a project, set `registry.api` and `registry.trustedKeys` in `map.config.json`. The index
is cached for the user in `MAP_HOME`, so this replaces the default registry until the next
`map update`.
