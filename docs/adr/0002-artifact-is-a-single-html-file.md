# 0002. Publish interactive artifacts as a single HTML file

Date: 2026-12-23
Status: accepted

## Context

Artifact Server serves separate files of an artifact from a `*.localhost` subdomain. Chrome loads them, but the built-in browser of the Claude desktop app does not. The review window also allows inline scripts and styles while blocking requests to any other site (no CDN).

## Decision

`kb-to-artifact` publishes every interactive artifact as a single `index.html` file containing all CSS, JavaScript, data and images inline.

## Consequences

- Interactive artifacts load in both external browsers and the Claude desktop app's built-in browser, with no external network requests.
- Styles, scripts, data and images cannot be split into separate files or loaded from a CDN.
