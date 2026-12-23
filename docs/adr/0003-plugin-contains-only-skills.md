# 0003. Keep the plugin to skills only

Date: 2026-12-23
Status: accepted

## Context

Cartographer plugin scripts cannot reach `localhost` or IP addresses through `permissions.net`, and a plugin page in the Atlas can only call read-only tools.

## Decision

The Marginalia plugin contains only skills (with helper scripts run by the agent) and declares no permissions, hooks, server scripts or tools of its own.

## Consequences

- Agents talk to Artifact Server and Cartographer through their existing MCP tools and CLIs rather than a plugin server or Atlas page.
- The plugin declares no permissions for the user to review at approval time.
- Running the helper scripts requires Node.js and the `cartographer` command in the agent's environment.
