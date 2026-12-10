# Introduction

MAP (Missing AI Patterns) is an open collection of reusable resources for AI tools, and
the tools to find, check, install, and share them.

A **resource** is a directory or Markdown file with a little metadata. There are nine
types: skills, patterns, workflows, knowledge, tools, policies, evaluations,
specifications, and reference implementations. All types share
[one format](resources.md).

| Part | What it does |
|---|---|
| [`.map/`](map-directory.md) | Holds the resources and knowledge of one project. It is the source of truth. |
| [`map` CLI](cli.md) | Installs, validates, and updates resources, and writes instruction files for coding agents. |
| Registry | The website and [API](registry/api.md) for searching and publishing resources. |
| [MCP server](integrations/mcp.md) | Lets an AI client search and read resources. Read-only. |

## Start here

- [Install the CLI and set up a project](getting-started.md)
- [Publish a resource](registry/publishing.md)
- [Understand what "verified" means](trust/verification.md)

## Reference

- [JSON Schemas and their guides](../library/docs/schemas/README.md)
- [Pattern library guide](../library/README.md)
- [Architecture decisions](../.map/decisions/README.md)
