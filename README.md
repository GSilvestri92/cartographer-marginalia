# 🗺️ Marginalia

**Review it as a page. Keep what you learned in the KB.**

![Version 0.2.0](https://img.shields.io/badge/version-0.2.0-b45309)
![Cartographer 0.33.0 or later](https://img.shields.io/badge/Cartographer-%E2%89%A5%200.33.0-0b5c8a)
![Node.js 24.12 or later](https://img.shields.io/badge/Node.js-%E2%89%A5%2024.12-15803d)
[![MIT license](https://img.shields.io/badge/license-MIT-6b7280)](LICENSE)

Marginalia is a [Cartographer](https://github.com/BeppeTemp/cartographer) plugin that connects your knowledge base (KB) to reviews on [Artifact Server](https://github.com/plannotator/artifact-server), where people comment on HTML pages. *Marginalia* are the notes in the margins of a map.

## 🎬 Demo

![A KB page says backups are kept 30 days. A reviewer comments that legal needs 90 days, the agent proposes the edit, the user approves it, and the KB page is updated.](docs/assets/demo.svg)

## ✨ What you can do

| | Skill | What it does | Ask your agent |
|---|---|---|---|
| 📤 | `kb-to-review` | Publishes KB pages as HTML to comment on, then turns the comments into proposed corrections | "Publish the backup runbook for review" |
| 📥 | `review-to-kb` | Turns the comments on any artifact into a Decision, or an edit to the page that owns the subject | "Save what we decided in this review" |
| 🔌 | `marginalia-setup` | Installs Artifact Server on this computer, or connects your team's | "Set up Marginalia" |

## 🧩 Interactive HTML artifacts

A prototype, a dashboard or an illustrated report can be reviewed too. The artifact stays on Artifact Server, and the decisions made in its comments go to the KB:

```mermaid
flowchart LR
    A["🎨 HTML artifact"] --> B["💬 Comments on<br/>Artifact Server"]
    B --> C["🤖 Agent drafts<br/>a Decision"]
    C --> D{"👤 You approve?"}
    D -- yes --> E["🗺️ Cartographer KB"]
    D -- no --> F["Nothing is written"]
```

| | Where it lives |
|---|---|
| 🎨 The HTML artifact, with its images and scripts | Artifact Server |
| 🧠 The decisions and constraints from its review, with the artifact and version IDs | Cartographer KB |

Marginalia does not embed interactive HTML in Cartographer pages. Pages published by `kb-to-review` are static, and an image in them appears as its description and address.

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

Version 0.2.0 has been tested with a local Artifact Server and a temporary KB, on Windows. Setup on macOS and Linux, setup with Codex, Cursor and VS Code, and team servers have not been tested yet. The [specification](docs/spec.md) has the full list.

## 📚 Documentation

- [Specification](docs/spec.md) (in Italian): requirements, verified constraints, what is left to test.
- [AGENTS.md](AGENTS.md) (in Italian): rules and commands for agents working on this repository.

## 📄 License

[MIT](LICENSE)
