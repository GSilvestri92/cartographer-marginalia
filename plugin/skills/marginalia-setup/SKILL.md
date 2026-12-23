---
name: marginalia-setup
description: Use to set up, check, update or remove Artifact Server for the Marginalia skills ("set up Marginalia", "install Artifact Server", "connect our team's Artifact Server", "remove Artifact Server"), or when kb-to-artifact, kb-to-review or review-to-kb find that the Artifact Server tools (artifact_*, comment_*) are missing.
---

# Set up Marginalia

`kb-to-artifact`, `kb-to-review` and `review-to-kb` need Artifact Server. This skill connects the user's agent to one: on this
machine, or their team's. The script is `<skill dir>/scripts/setup.mjs`, where `<skill dir>` is the folder of this
file. It prints JSON, or an error on stderr with exit code 1.

## 1. Check first

To remove or update Artifact Server, or to fix `stableLinks`, go on with `status` below, then "Remove or update". For a setup,
if the tools `artifact_*` and `comment_*` are already available, it is done: say so and stop.

    node "<skill dir>/scripts/setup.mjs" status

- No `node`: a server on this machine needs Node.js 24.12 or newer. Ask the user to install it; do not install it for them.
- `node.ok` false: the same, for a newer version. A team server does not need it to run, only this script does.
- `clients` shows this agent as `ours`: it is connected already. `other`: the user added an entry on their own, leave it.
  Either way this session is older than the connection, so ask the user to start a new one.

## 2. Ask which server

- **On this machine:** private, only this computer can open the pages. Good for one person.
- **The team's:** colleagues can comment. The user gives the address, which ends in `/mcp`.

Setting up a team server is not part of this skill: point to
https://github.com/plannotator/artifact-server/blob/v0.2.0/docs/deployment.md.

## 3. Say what will happen, then wait for a yes

For this machine, take the values from `status`:
- the download: `pinned.url`, version, size in MB; the checksum is verified before anything is unpacked;
- the folders: `program.path`, and `data.path` for the published pages;
- the agent's MCP configuration gets an entry `artifact-server`, for every project of this user;
- a server that answers only to this machine starts when the agent needs it, and stays on in the background, on port 43117 when
  it is free: links kept in the KB then survive a restart. `status` says so in `stableLinks`. With Codex, Cursor or VS Code the server
  gets a random port if they are the first to start it. When it is false and the port is free, for example after an update of Marginalia
  from 0.3.0 or earlier, `stop` and then `connect` again, on a yes.

For the team's: only the MCP entry, with that address.

**Do nothing until the user agrees.** Asking for a review is not agreeing to an installation.

## 4. Do it

On this machine (`install` unpacks about 42,000 files and can take a few minutes, longer than a default
command timeout):

    node "<skill dir>/scripts/setup.mjs" install
    node "<skill dir>/scripts/setup.mjs" connect <claude|codex|cursor|vscode>

The team's:

    node "<skill dir>/scripts/setup.mjs" team <claude|codex> "https://<host>/mcp"

Other agents: give the user the address, or for this machine the command in `cli` followed by
`mcp --data <data.path>`, to add as an MCP server in the agent's settings.

If a step fails, show the message and stop. Do not work around it: do not skip the checksum, take another version
or edit the agent's configuration by hand. "Already has an unmanaged entry" means the user added Artifact Server on
their own: leave it.

## 5. Finish

The tools appear in a **new session**. Tell the user to start one, and for a team server to sign in when the
browser asks. Then they can repeat their request.

## Remove or update

- **`stableLinks` false**, with port 43117 free: on a yes, `stop` and then `connect` again (step 3 says when it happens).
- **Remove:** tell the user what goes (the MCP entry of each connected agent, the running server, `program.path`), wait for a
  yes, then run `setup.mjs remove`. `unchecked` lists agents whose entry it could not look at, because the program or the agent's
  command does not run: tell the user to look for an `artifact-server` entry there. It keeps `dataKept`, which holds their pages and comments: say where it is, and never delete it
  unless they ask for exactly that. A team entry is removed with `claude mcp remove --scope user artifact-server`.
- **Update:** the version is pinned by the plugin, so a new one comes with a new version of Marginalia. After it, say
  what will happen (step 3), then on a yes: `setup.mjs stop`, copy the data folder (Artifact Server upgrades its data and
  cannot go back), `install`, `connect`, which replaces the old entry. The old version stays in its folder next to
  `program.path`: offer to delete it once the new one works.
