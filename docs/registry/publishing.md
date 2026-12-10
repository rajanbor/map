# Publishing

The repository is the database of the registry. A resource is a directory in
[`.map/`](../../.map/), a pull request proposes it, and the website shows it after a
maintainer merges it. There is no other way to add something to the public site.

## Add a skill by link

Use this for a skill that already has a public GitHub repository, yours or someone else's.
The skill stays there, and MAP shows it with the author's name.

1. [Create a link file](https://github.com/rajanbor/map/new/main?filename=.map%2Flinks%2Fowner-repository.yaml&value=repository%3A+https%3A%2F%2Fgithub.com%2Fowner%2Frepository%0Askills%3A%0A++-+path%3A+skills%2Fmy-skill%0A++++category%3A+engineering%0A++++tags%3A+%5Bfirst-tag%2C+second-tag%5D%0A).
   Name it after the owner and repository, or edit the file if the repository has one.
2. Enter the repository, the directory with `SKILL.md`, and a
   [category](../../.map/taxonomy.yaml).
3. Open the pull request. CI reads the skill and scans it.
4. A maintainer checks it, pins the exact version, and merges.

```yaml
repository: https://github.com/owner/repository
skills:
  - path: skills/my-skill
    category: engineering
    tags: [first-tag, second-tag]
```

The name, description, author, and license come from the repository. Without a known open
license, MAP only lists the skill: its content is not shown and `map add` does not work. If
it is your skill, add a `LICENSE` file. All fields are in the
[link file format](../../library/docs/schemas/link.md).

A change in the author's repository does not change what MAP installs. A maintainer has to
pin the new version first.

## What belongs in MAP

- It solves one concrete task that people really have.
- The description says what it does and when to use it.
- The instructions work on their own, or say which tools they need.
- It adds something that MAP does not have. For the same task, the better one stays.
- The author and license are clear, and scripts do only what the skill says.

Popularity alone is not a reason. Skills that only advertise a product are not accepted.

## Publish a resource

Use this for something that has no repository of its own.


1. Choose a type and select **Create**. GitHub opens a new file with a filled-in template,
   and makes a fork for you if you need one.
2. Change `my-...` in the path to your id, and fill in the fields.
3. Choose **Propose changes**, and open the pull request to `main`.
4. CI checks the format. A maintainer reviews and merges it.

The website updates by itself a few minutes after the merge, and voting opens.

| Type | Use it for | File | |
|---|---|---|---|
| Skill | Instructions an agent loads for a task | `.map/skills/my-skill/SKILL.md` | [Create](https://github.com/rajanbor/map/new/main?filename=.map%2Fskills%2Fmy-skill%2FSKILL.md&value=---%0Aname%3A+my-skill%0Adescription%3A+What+it+does.+Use+when+...%0Alicense%3A+MIT%0Ametadata%3A%0A++title%3A+My+Skill%0A++version%3A+%221.0.0%22%0A++author%3A+Your+Name%0A++category%3A+engineering%0A++tags%3A+first-tag%2C+second-tag%0A++updated%3A+%222026-01-01%22%0A---%0A%0A%23+My+Skill%0A%0AInstructions+for+the+agent.%0A) |
| Workflow | An ordered procedure with checkpoints | `.map/workflows/my-workflow/README.md` | [Create](https://github.com/rajanbor/map/new/main?filename=.map%2Fworkflows%2Fmy-workflow%2FREADME.md&value=---%0Atype%3A+workflow%0Aname%3A+My+Workflow%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Workflow%0A%0AContent.%0A) |
| Knowledge | Facts and definitions | `.map/knowledge/my-knowledge/README.md` | [Create](https://github.com/rajanbor/map/new/main?filename=.map%2Fknowledge%2Fmy-knowledge%2FREADME.md&value=---%0Atype%3A+knowledge%0Aname%3A+My+Knowledge%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Knowledge%0A%0AContent.%0A) |
| Tool | A tool and how to use it safely | `.map/tools/my-tool/README.md` | [Create](https://github.com/rajanbor/map/new/main?filename=.map%2Ftools%2Fmy-tool%2FREADME.md&value=---%0Atype%3A+tool%0Aname%3A+My+Tool%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Tool%0A%0AContent.%0A) |
| Policy | Rules that must hold | `.map/policies/my-policy/README.md` | [Create](https://github.com/rajanbor/map/new/main?filename=.map%2Fpolicies%2Fmy-policy%2FREADME.md&value=---%0Atype%3A+policy%0Aname%3A+My+Policy%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Policy%0A%0AContent.%0A) |
| Evaluation | Datasets, rubrics, or judge prompts | `.map/evals/my-evaluation/README.md` | [Create](https://github.com/rajanbor/map/new/main?filename=.map%2Fevals%2Fmy-evaluation%2FREADME.md&value=---%0Atype%3A+evaluation%0Aname%3A+My+Evaluation%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Evaluation%0A%0AContent.%0A) |
| Specification | A contract that other work follows | `.map/specifications/my-specification/README.md` | [Create](https://github.com/rajanbor/map/new/main?filename=.map%2Fspecifications%2Fmy-specification%2FREADME.md&value=---%0Atype%3A+specification%0Aname%3A+My+Specification%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Specification%0A%0AContent.%0A) |
| Reference implementation | Runnable code that shows a pattern | `.map/references/my-reference/README.md` | [Create](https://github.com/rajanbor/map/new/main?filename=.map%2Freferences%2Fmy-reference%2FREADME.md&value=---%0Atype%3A+reference%0Aname%3A+My+Reference+implementation%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Reference+implementation%0A%0AContent.%0A) |
| Pattern | A reusable architecture decision with trade-offs | `.map/patterns/<category>/<id>/` | [See the template](../../library/templates/PATTERN_TEMPLATE.md) |

A resource can have more files, such as examples or scripts. Put them in the same
directory.

## Fields

Every type has the same required fields, so every resource looks the same on the website.
CI rejects a resource that does not follow the
[resource schema](../../library/docs/schemas/resource.md).

| Field | Shown as | Rules |
|---|---|---|
| `name` | Title | For a skill, `name` is the id and `metadata.title` is the title |
| `description` | Text on the card | Required. One or two sentences |
| `version` | Version | Required. `1.0.0` for a new resource |
| `license` | License | Required. An [SPDX identifier](https://spdx.org/licenses/) |
| `categories` (skill: `category`) | Side menu | Required. An id from [`taxonomy.yaml`](../../.map/taxonomy.yaml) |
| `updated` | Publication date | Required. The date of this version |
| `author` | Author | Optional. Shown as not confirmed |
| `tags` | Tags | Optional |

## Change a resource

Edit the files, raise `version`, and set `updated`. CI refuses changed content under a
version that is already published.

## Votes

A vote is a 👍 reaction on the resource's vote issue. Sign in on the website to vote with
one click, or react on GitHub. GitHub counts one vote for each account.

## Translations

The website is in English and Polish. English is the main language, and anything without a
translation is shown in English. Polish descriptions are in
[`docs/pl/index.json`](../pl/index.json), by resource and version.

## Command line

The CLI uses the registry from the latest
[GitHub release](https://github.com/rajanbor/map/releases), so `map add` finds a new
resource after the next release.

## Through your own registry server

This applies only to a server that runs with `MAP_SUBMISSIONS=1`. Every submission is checked automatically, and then reviewed by a moderator. Nothing is
searchable or installable before that.

- **Website.** Open **Publish** and write the content, enter a public GitHub URL, or
  upload files.
- **CLI.** Submit a resource from your workspace. Without `--yes`, the command only shows
  what it would send.

```bash
map publish skill/code-review --yes
```

- **API.** See [`POST /v1/submissions`](api.md#submit-a-resource).

All three use the same checks. The limits are 100 files and 512 KB. Archives, symbolic
links, and private repositories are not accepted.

### Author

| Choice | What is shown |
|---|---|
| Anonymous | "Anonymous" |
| Name or pseudonym | The name, marked as not confirmed |
| GitHub | Your GitHub account, after you sign in |

A GitHub URL that you type never counts as proof of ownership. An anonymous submission
goes through the same review. If you publish with an account, only that account can publish
later versions under the same id.

### States

| State | Meaning |
|---|---|
| In review | Automated checks passed. A moderator will look at it. |
| Changes requested | Read the note, make changes, and submit again. |
| Rejected | The note explains why. |
| Published | Available in search, the API, and the CLI. Not yet verified. |

After submission you get a private status address. Keep it if you submitted without an
account.

A published version can later be **quarantined** (hidden during an investigation),
**revoked** (withdrawn permanently, with a public reason), or the resource can be
**deprecated** (still available, not recommended).

Publication does not mean that a resource is safe. See
[Verification](../trust/verification.md).
