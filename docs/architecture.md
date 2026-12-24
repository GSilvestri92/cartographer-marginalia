# Architecture

## Repository structure

- `plugin/`: only what Cartographer installs, with `cartographer-plugin.yaml` at its root. Every file here is part of the digest, so changing one means the plugin must be approved again. It contains only skills ([ADR 0003](adr/0003-plugin-contains-only-skills.md)):
  - `plugin/skills/kb-to-artifact/`: skill and helper script (`scripts/artifact.mjs`).
  - `plugin/skills/kb-to-review/`: skill and helper script (`scripts/render.mjs`).
  - `plugin/skills/marginalia-setup/`: skill and helper script (`scripts/setup.mjs`).
  - `plugin/skills/review-to-kb/`: skill only (`SKILL.md`), using Artifact Server and Cartographer MCP tools directly.
- `dev/`: tests, one file per script. Outside the digest. GitHub Actions runs them on Windows, Linux and macOS (`.github/workflows/test.yml`).
- `docs/`, `AGENTS.md`, `CLAUDE.md`, `README.md`, `SECURITY.md`: outside the digest. `docs/assets/` holds the animated demo (`demo.svg`) and the screenshot (`artifact.png`) used in `README.md`; `docs/adr/` holds architecture decision records; `docs/spec.md` holds requirements, verified constraints and what is left to test.

## Scripts

They use only Node.js built-in modules. How to call them is in the `SKILL.md` next to each one.

- `kb-to-review/scripts/render.mjs` converts KB pages to static HTML, one file per page, with no scripts and no links between pages ([ADR 0004](adr/0004-review-pages-do-not-link-to-each-other.md)). It reads the KB through `cartographer call`, and `artifact.mjs` uses the same reading functions.
- `kb-to-artifact/scripts/artifact.mjs` records the source pages of an artifact, and attaches the origin and the preview to the artifact's page in the KB. It is the only script that writes to the KB.
- `marginalia-setup/scripts/setup.mjs` installs, connects, starts, stops and removes Artifact Server. `connect claude` puts a copy of it next to the program: that copy is the launcher (`bridge`) that starts the server on the fixed port ([ADR 0001](adr/0001-fixed-port-43117.md)). This is why it is a single file that imports nothing from the rest of the plugin.
