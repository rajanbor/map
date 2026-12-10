# API

The API is served under `/v1` by the [registry server](hosting.md). Reading needs no
account. Responses are JSON.

A successful response has `data`. A failed one has `error`:

```json
{ "error": { "code": "invalid_submission", "message": "…", "details": ["…"] } }
```

Use `code` in programs. Messages can change. Within `v1`, new fields can be added, and
existing fields keep their meaning.

## Search and list

`GET /v1/search` and `GET /v1/resources` take the same parameters.

| Parameter | Values |
|---|---|
| `q` | Search text, up to 200 characters |
| `type` | `skill`, `pattern`, `workflow`, `knowledge`, `tool`, `policy`, `evaluation`, `specification`, `reference` |
| `category`, `tag` | Category id or alias, or a tag |
| `verified` | `1` for verified resources only |
| `sort` | `relevance`, `popular`, `newest`, `updated` |
| `lang` | Language of descriptions and search: `en` (default) or `pl` |
| `limit`, `offset` | Up to 100 per page. The default is 20. |

The response includes `pagination` (`total`, `limit`, `offset`) and `partial`. See
[Search and ranking](search.md).

## Read a resource

A resource id includes its type, for example `skill/code-review`.

| Route | Returns |
|---|---|
| `GET /v1/resources/:id` | Metadata and trust status. `?version=` selects a version. |
| `GET /v1/resources/:id/versions` | Every available version, newest first |
| `GET /v1/resources/:id/versions/:version` | The release file itself, with content, not wrapped in `data`. For a skill added by link: `link` with the repository, commit, and file digests instead of content |
| `GET /v1/resources/:id/verification` | Trust status and the signed record, if one exists |

`GET /registry.json` returns the whole index without file content. The CLI uses it.

## Submit a resource

The public site publishes through [pull requests](publishing.md). This route exists only on
servers with `MAP_SUBMISSIONS=1`.

`POST /v1/submissions` with `content-type: application/json`.

```json
{
  "type": "skill",
  "id": "code-review",
  "files": [{ "path": "SKILL.md", "encoding": "utf8", "content": "---\nname: code-review\n…" }],
  "attribution": { "mode": "name", "name": "Ada" },
  "rightsConfirmed": true
}
```

Instead of `files`, send `repository` with a GitHub URL, or the form fields `name`,
`category`, `description`, `license`, and `content`. The response contains `id`, `state`,
`checks`, and a private `statusUrl`. A verification status in the request is rejected.

## Vote

`POST /v1/resources/:id/votes` with `{ "voted": true }` or `{ "voted": false }`. It needs a
signed-in browser session. On the public site, the vote is stored as a reaction on GitHub.

## Report

Only with `MAP_SUBMISSIONS=1`: `POST /v1/resources/:id/reports` with `reason` (`malicious`, `copyright`,
`impersonation`, `spam`, `broken`, `other`) and `detail`.

## Limits

| Action | Limit for each client |
|---|---|
| Search | 180 per minute |
| Read | 300 per minute |
| Vote | 30 per minute |
| Submit | 5 per hour |
| Report | 10 per hour |

Over the limit, the API returns status 429 with `retry-after` in seconds.

Moderation has no public API. Moderators use the website.
