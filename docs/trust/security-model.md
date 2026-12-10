# Security model

Resources are instructions and files that other people wrote. MAP treats them as
untrusted data at every step.

## What MAP does

- **Never runs resource content.** The CLI copies files. The registry parses and scans
  them. Scripts keep their executable bit only with `--allow-scripts`.
- **Checks content.** Every download is compared with the digest in the registry index,
  and then validated and scanned again on your computer.
- **Limits where files go.** Installation writes only inside the resource's own directory
  in `.map/`. It refuses absolute paths, `..`, links, and locally changed files.
- **Asks before risky installs.** Scripts and high-severity findings in skills, workflows,
  tools, and policies need your approval.
- **Pins versions.** `map.lock` stores the version and digest of everything installed.

## What the registry does

- Accepts GitHub attribution only from a signed-in session.
- Keeps submissions out of every public page, search, and download until a moderator
  publishes them.
- Renders Markdown without HTML, scripts, or remote images.
- Imports only from `github.com`, without following redirects.
- Pins every [linked skill](../registry/publishing.md#add-a-skill-by-link) to one commit and
  the digest of each file, so a later change by its author is never installed unseen.
- Rejects writes from other sites, limits request rates and sizes, and records every
  moderation decision in a log that cannot be edited.
- Stores a GitHub account's numeric id and username. It does not store email addresses,
  access tokens, or IP addresses.

## What MAP cannot do

- Prove that a text is harmless. A scan finds known patterns only.
- Protect you from what an agent does with an instruction that you approved. Read skills
  before you install them, and keep your agent's permission prompts on.
- Protect a registry whose server or signing key is stolen. If that happens, remove the
  key from `registry.trustedKeys`.

To report a vulnerability, follow the [security policy](../../SECURITY.md).
