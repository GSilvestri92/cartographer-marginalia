# 0004. Do not link review pages to each other

Date: 2026-12-23
Status: accepted

## Context

In Artifact Server 0.2.0, following a link to another file inside the review window leaves the page blank.

## Decision

`render.mjs` renders internal wiki links (`[[id]]`, `[[id|label]]`) and `index.html` entries as plain text with the page ID or file path, never as `<a>` links to other review pages.

## Consequences

- Reviewers do not hit blank pages when following cross-references inside the review window.
- In multi-page reviews, reviewers switch pages through Artifact Server's **Files** list or open a specific page via `&path=<kb>/<id>.html`.
