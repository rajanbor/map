# Link file v1

A file in `.map/links/` lists skills that stay in their author's public GitHub repository.
The registry shows them with the author's name, and `map add` downloads them from the
author. One file describes one repository: `.map/links/<owner>-<repository>.yaml`.

Machine contract: [`link.schema.json`](../../schemas/link.schema.json). The reasons are in
[ADR-0015](../../../.map/decisions/0015-linked-skills.md).

| Field | Required | Meaning |
|---|---|---|
| `repository` | yes | `https://github.com/<owner>/<repository>`, without a branch or path. |
| `skills[].path` | yes | Directory with `SKILL.md`, or `.` for the top of the repository. |
| `skills[].category` | yes | Category id from [`taxonomy.yaml`](../../../.map/taxonomy.yaml). |
| `skills[].tags` | no | Lowercase search terms. |
| `skills[].name` | no | Title on the website. Without it, the title or name in `SKILL.md`. |

Other fields are errors. The description, author, license, and version are read from the
author's repository, so they cannot be set here.

## Example

```yaml
repository: https://github.com/acme/agent-skills
skills:
  - path: skills/code-review
    category: engineering/testing
    tags: [review, pull requests]
    name: Code Review
```

This becomes `skill/acme/code-review`, from the owner and the `name` in `SKILL.md`.

## The lockfile

`pnpm links` writes `.map/links.lock.json`. Do not edit it by hand. For each skill it has:

- the commit, and the path, size, and SHA-256 digest of every file;
- the version, which is the date of the author's last change, such as `2026.11.10`;
- the license, and whether MAP may install the skill;
- the scripts, warnings, and automated checks.

| Command | Effect |
|---|---|
| `pnpm links` | Looks for new versions of every skill |
| `pnpm links --new` | Pins only skills that are not in the lockfile yet |
| `pnpm links --check` | Reads and scans those skills, and writes nothing. CI runs this |
| `pnpm links --rescan` | Also repeats the checks for skills that did not change |

Set `GITHUB_TOKEN`, because GitHub allows only 60 requests an hour without it.

A skill that is not in the lockfile yet is valid, but it is not published. A skill that
cannot be read keeps its earlier versions.

## License

The first of these applies: a license file in the skill's directory, `license` in
`SKILL.md`, the license of the repository. With a known open license, the website shows the
content and `map add` works. Otherwise the skill is only listed, with a link to the author.

## Limits

200 files and 8 MB for one skill, and 2 MB for one file. Symbolic links and submodules are
refused.

## Compatibility

New in this release. Registry entries of linked skills have `origin: "linked"` and a `link`
field instead of `files`. Earlier CLI versions cannot install them.

## Acceptance criteria

- A file that does not match the schema, or uses an unknown category, fails the build.
- A skill cannot be listed twice, and two skills cannot have the same reference.
- A downloaded file whose digest differs from the lockfile is never installed.
- A skill without a known open license is never installed, and its content is not shown.
