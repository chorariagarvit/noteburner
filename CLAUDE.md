# NoteBurner - Claude Code Guide

@AGENTS.md

## Claude Code specifics

- The shared project guide above (architecture, security rules, deploy order, conventions) is in `AGENTS.md`; keep project-wide guidance there so every agent sees the same rules.
- Prefer the dedicated file tools over shell `cat`/`sed`; run independent checks (unit tests, frontend build) in parallel.
- Dev servers and Playwright runs are long-lived: start them with background execution and wait for completion instead of polling.
- Use the `code-review` skill for diffs and `security-review` for anything touching auth, sessions, one-time access, uploads or billing.

- Extension releases go through the store APIs, not the dashboards: follow `docs/EXTENSION_PUBLISHING_API.md`. Mint tokens in the shell, never print key or token values, and keep the helper scripts out of the repo unless asked. A Chrome upload of the zip fails with `PKG_MUST_UPDATE_AS_CRX`; use the signed `.crx`.
- Before saying a CI run is green, list every check of the commit, not only the workflow's summary: SonarCloud and the Cloudflare builds report separately.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
