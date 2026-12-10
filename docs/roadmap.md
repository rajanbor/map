# Limitations and roadmap

## Current limitations

**Registry**

- The website is prepared for Vercel but not deployed. It publishes through pull requests
  and keeps votes on GitHub (ADR-0014), so it cannot verify resources.
- No resource has a verification record. A maintainer has to create a signing key and review
  each version first.
- GitHub sign-in and voting on the website need a GitHub App. They are tested against
  simulated GitHub responses, not yet against GitHub itself.
- Repository import works with public GitHub repositories only, and not with branch names
  that contain a slash.
- Functional evaluation is done by a person. The server never runs submitted code.
- There is no notification when a submission changes state. Authors check the status page.
- One server process per data directory. Rate limits are kept in memory and start again
  after a restart.

**CLI and resources**

- The npm release 0.5.1 is older than this repository. Install from Git.
- `map add` and `map skills add` are separate. A registry skill goes to `.map/skills/`, and a
  second command copies it to an agent's directory.
- The MCP server is experimental and not on npm.
- Content scans are heuristic. They miss new attacks and report some harmless text.
- Detection is static. The profiler reads marker files and dependencies to a depth of three
  directories, and cannot tell whether a declared library is used.
- The default source for `map skills` is a personal collection, partly in Polish. Add your
  own in `map.config.json`.
- MAP writes instruction files and skills for an agent, but not its permissions, hooks, MCP
  servers, or model settings. Skills install into the project only.

**Content**

- 5 of 96 patterns are published. The others are planned and can be read with
  `map patterns`, but not installed.

## Planned

- Deploy the registry and retire the static site.
- Publish the current packages on npm.
- Review and verify the curated resources.
- Optional semantic search behind the existing search interface.
- Source-code analyzers as separate, opt-in adapters.
