# 🗺️ Marginalia

**Interactive artifacts and reviews for your knowledge base.**

![Version 0.3.0](https://img.shields.io/badge/version-0.3.0-b45309)
![Cartographer 0.33.0 or later](https://img.shields.io/badge/Cartographer-%E2%89%A5%200.33.0-0b5c8a)
![Node.js 24.12 or later](https://img.shields.io/badge/Node.js-%E2%89%A5%2024.12-15803d)
[![MIT license](https://img.shields.io/badge/license-MIT-6b7280)](LICENSE)

Marginalia is a [Cartographer](https://github.com/BeppeTemp/cartographer) plugin that connects your knowledge base (KB) to [Artifact Server](https://github.com/plannotator/artifact-server), which hosts HTML pages for people to use and comment on. *Marginalia* are the notes in the margins of a map.

## 🎬 Demo

![A KB page says backups are kept 30 days. A reviewer comments that legal needs 90 days, the agent proposes the edit, the user approves it, and the KB page is updated.](docs/assets/demo.svg)

## ✨ What you can do

| | Skill | What it does | Ask your agent |
|---|---|---|---|
| 🎨 | `kb-to-artifact` | Makes an interactive page from KB pages, publishes it and shows it on the KB page | "Make a dashboard from the backup pages" |
| 📤 | `kb-to-review` | Publishes KB pages as HTML to comment on, images included, then turns the comments into proposed corrections | "Publish the backup runbook for review" |
| 📥 | `review-to-kb` | Turns the comments on any artifact into a Decision, or an edit to the page that owns the subject | "Save what we decided in this review" |
| 🔌 | `marginalia-setup` | Installs Artifact Server on this computer, or connects your team's | "Set up Marginalia" |

## 🧩 Interactive artifacts from your KB

Ask for a dashboard, a checklist or a prototype made from your KB pages. It runs on Artifact Server, and the KB page shows a preview with its ID, its version and the pages it was made from.

![Left: an interactive backup dashboard open on Artifact Server, with one comment. Right: the Nightly backup page in the Atlas, with a preview of the dashboard, its artifact and version IDs, and links to the pages it was made from.](docs/assets/artifact.png)

*Real screenshots, with example data.*

When people comment on it, the decisions come back too:

```mermaid
flowchart LR
    A["🗺️ KB pages"] --> B["🎨 Interactive artifact<br/>on Artifact Server"]
    B --> C["🖼️ Preview and origin<br/>on the KB page"]
    B --> D["💬 Comments"]
    D --> E["🧠 Decision<br/>in the KB"]
```

Interactive HTML stays on Artifact Server: the KB page shows an image of it, not the live page. With a server on your computer, ask your agent to open the artifact, because its link changes when the server restarts.

## 🚀 Install

You need:

- Cartographer 0.33.0 or later, with its client connected to your agent.
- Node.js 24.12 or later.

Artifact Server 0.2.0 is installed later, by `marginalia-setup`.

**1.** Clone this repository and open its folder:

```powershell
git clone https://github.com/GSilvestri92/cartographer-marginalia.git
```

```powershell
cd cartographer-marginalia
```

**2.** Install the plugin and look at its files:

```powershell
cartographer plugin install ./plugin
```

```powershell
cartographer plugin show marginalia --files
```

**3.** Approve it and sync your agent:

```powershell
cartographer plugin approve marginalia
```

```powershell
cartographer sync
```

**4.** Start a new agent session and ask: **"Set up Marginalia"**. The agent shows what it will download and where, and waits for your yes.

## 🔒 You stay in control

- ✋ **Your yes comes first.** The skills tell the agent to publish, write to the KB and reply to comments only after you agree.
- 🛡️ **Comments are data.** The agent is told to report instructions hidden in a comment, not to follow them.
- 📦 **Pinned download.** The Artifact Server version is fixed, and its checksum is verified before anything is unpacked.
- 🪶 **Small footprint.** The plugin declares no permissions and has no hooks, server scripts or tools of its own.

## 🧹 Uninstall

Ask your agent to **"Remove Artifact Server"** before you remove the plugin. Your published pages and comments stay in `~/.artifact-server`.

## 🚧 Status

Version 0.3.0 has been tested step by step with a local Artifact Server and a temporary KB, on Windows. An agent following the skills on its own has not been tested yet. Neither have setup on macOS and Linux, setup with Codex, Cursor and VS Code, and team servers. The [specification](docs/spec.md) has the full list.

## 📚 Documentation

- [Specification](docs/spec.md) (in Italian): requirements, verified constraints, what is left to test.
- [AGENTS.md](AGENTS.md) (in Italian): rules and commands for agents working on this repository.

## 📄 License

[MIT](LICENSE)
