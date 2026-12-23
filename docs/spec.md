# Specification

## Purpose

Artifact Server handles reviews, Cartographer handles memory. Without a bridge, the reasons that emerge in the comments stay in the review, and people reading the KB do not know which artifacts exist. Marginalia brings decisions into the KB and pages into review, and links each interactive artifact to the pages it was made from.

## Requirements

1. `review-to-kb` reads all threads, including those sent to an agent, and sorts them into decisions, constraints, open questions and fixes. Only the first two go into the KB.
2. A resolved thread is not the same as an accepted proposal: the outcome is taken from the text.
3. Every Decision carries the artifact ID and the version ID, so that the same review is not recorded twice.
4. `kb-to-review` publishes the text of the KB without having the agent rewrite it.
5. Every comment leads back to its page through the file path.
6. Publishing, writing and replying to comments happen only after the user agrees.
7. `marginalia-setup` installs only the pinned version, verifies the checksum before unpacking, and acts only after the user agrees.
8. `kb-to-artifact` publishes an interactive page as a single file. The interactive HTML does not go into the KB: the artifact has a page of its own there, of type `Artifact`, with a preview, a link, and the artifact and version IDs. That page is linked to the source pages, which are not changed.
9. The origin (`origin.json`, or `artifacts/<name>.json` on an existing page: ID and `content_hash` of the pages, artifact, version) is an attachment of the page, written by a script and not by the agent.
   If the map does not allow the type `Artifact`, the user decides: the skill does not change the contract.
10. `kb-to-review` embeds the images attached to the page itself. All others stay text, and missing ones are reported.

## Verified constraints

With Artifact Server 0.2.0 and Cartographer 0.33.0 and 0.33.1, on 2026-12-23:

- A link to another file, followed inside the review window, leaves the page blank. This is why the pages do not link to each other.
- `&path=<file>` in the review URL opens a file directly.
- `anchor.originalText` contains the text as displayed, without Markdown. A comment with no selection has `anchor: null`; one on the whole version also has `path: null`.
- A resolved thread refuses replies (`COMMENT_RESOLVED`).
- `artifactserver connect claude` fails with Claude Code 2.1.355, because it does not recognize its message "No MCP server named". `setup.mjs` uses `claude mcp add`.
- In the desktop app `claude` is not on PATH: the session gives its location in `CLAUDE_CODE_EXECPATH`.
- `tar` on Windows does not extract the whole package, which exceeds the NTFS hard link limit. `setup.mjs` writes copies.
- The local server started by Artifact Server changes port at every start. Its bridge, however, reuses a server that is already running, so `setup.mjs bridge` starts it first on port 43117, with the same lock file and the hidden option `--managed`: check this again at every change of `RELEASE`. If the port is taken, it falls back to a random one (`stableLinks: false`).
- Only Claude Code uses the launcher: Codex, Cursor and VS Code are connected by `artifactserver connect`, so if they start first the port is random.
- `links.artifact` answers `CONTENT_NOT_PUBLIC` in a browser with no session. `links.review` without `version` works, and always opens the current version.
- `artifactserver publish` looks for the data folder in the current directory by default, not in the home.
- The review window allows inline scripts and styles, but only requests to the same artifact: no CDN.
- The separate files of an artifact are served from a `*.localhost` subdomain. Chrome loads them; the built-in browser of the Claude desktop app does not. This is why the artifact is a single file.
- There is no simple way to read back a single published file: `artifact_get` gives only the manifest, and the link from `artifact_open` is single-use. This is why the origin is kept in the KB.
- The Atlas shows only images attached to the page itself, which must have a folder of its own (`concept_expand`).
- Searching for an artifact ID also finds the page that shows it: `review-to-kb` tells this case apart from a review that is already recorded.
- `cartographer call --kb <kb>` refuses a KB that is not being served: the scripts always pass it.
- `/health` does not say which process answers. `setup.mjs stop` therefore reads the command line of the recorded PID, and ends it only if it is the server of that data folder.
- On Windows, renaming the unpacked folder can fail with `EPERM` if another program is reading it. `setup.mjs` keeps retrying for about 16 seconds.
- Pages whose ID has accents, spaces or a leading underscore are published, open with an encoded `&path=`, and show their real path in the comment box.
- Artifact Server writes its PID in the start lock too, and takes over a lock older than 30 seconds, but then starts on a random port: `setup.mjs` must take over a lock left by a crash first.
- Plugin scripts cannot reach `localhost` or IP addresses with `permissions.net`, and a plugin page in the Atlas can only call read-only tools. This is why the plugin contains only skills.

## To be tested

- `setup.mjs stop` and a second `connect claude` of 0.4.3 with a real Artifact Server and Claude Code: the automated tests use stand-ins.
- The skills used by an agent on its own, including with a hostile comment.
- `marginalia-setup` on macOS and Linux, and with Codex, Cursor and VS Code.
- Updating from one version of Artifact Server to the next.
- A team server, with sign-ins and several reviewers.

## Next step

Report artifacts that are no longer in line with their source pages, by comparing the `content_hash` values recorded in `origin.json`. When the artifact has its own page, recording it does not change the sources; when it is shown on a page that is also a source, the comparison must be made on the content (`concept_history`).
