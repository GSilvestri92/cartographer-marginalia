// Ties an artifact on Artifact Server to the KB pages it was made from. No dependencies. See ../SKILL.md.
import { readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { assetPath, call, isMain, readPages, safeId } from "../../kb-to-review/scripts/render.mjs";

const USAGE = `usage: artifact.mjs sources --kb <kb> --out <file.json> [--provider <client> | --url <server>] <id> [<id> ...]
       artifact.mjs attach --kb <kb> --page <id> --preview <image> --sources <file.json>
                    --artifact <artifact ID> --version <version ID> [--name <slug>] [--replace] [--provider <client> | --url <server>]`;
const MAX = 2 << 20;

/** The pages an artifact is made from, as they are now. */
export const sources = (kb, pages) => ({
  schema: 1, kb, pages: pages.map((p) => ({ id: p.id, title: p.frontmatter?.title ?? p.id, content_hash: p.content_hash })),
});

/**
 * The two asset_write calls of an attachment, the record first: when the preview then fails, the same command
 * finds the record of the same version and goes on, without --replace. `current` is what asset_list says of the page, `previous` the
 * record already there, if any. Without a name the page is the artifact's own; with one, it is a page that shows several.
 */
export function attachment(o, preview, from, current, previous) {
  if (o.name !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(o.name)) throw new Error(`--name must be lower case letters, digits and hyphens: ${o.name}`);
  const image = `${o.name ? `artifacts/${o.name}` : "preview"}${extname(o.preview).toLowerCase()}`;
  if (!assetPath(image)) throw new Error(`${o.preview} is not an image the Atlas shows (png, jpg, gif, webp, avif, svg)`);
  if (preview.length > MAX) throw new Error(`${o.preview} is ${(preview.length / 1048576).toFixed(1)} MB: a preview stays in the history of the KB, keep it under 2 MB`);
  if (from?.schema !== 1 || from.kb !== o.kb || !from.pages?.length) throw new Error(`${o.sources} was not written by "artifact.mjs sources" for the KB ${o.kb}`);
  if (previous && previous.artifact !== o.artifact) throw new Error(`${o.page} shows the artifact ${previous.artifact}, not ${o.artifact}: use another page${o.name ? " or another --name" : ""}`);
  const record = `${JSON.stringify({ ...from, artifact: o.artifact, version: o.version }, null, 2)}\n`;
  const again = previous?.version === o.version;
  return [[recordPath(o), record, "text"], [image, preview.toString("base64"), "base64"]].map(([path, content, encoding]) => {
    const old = current.find((a) => a.path === path);
    if (old && !o.replace && !again) throw new Error(`${o.page} already has ${path}: use --replace for a new version of the same artifact, or another page`);
    return { concept_id: o.page, path, content, encoding, reason: `Artifact ${o.artifact}`, ...(old ? { if_match: old.sha256 } : {}) };
  });
}

const recordPath = (o) => (o.name ? `artifacts/${o.name}.json` : "origin.json");

/** Previews of the same artifact in another format: the page may still show one, so they are reported, not deleted. */
export function stalePreviews(o, current) {
  const stem = o.name ? `artifacts/${o.name}` : "preview";
  const now = `${stem}${extname(o.preview).toLowerCase()}`;
  return current.map((a) => a.path).filter((p) => p !== now && assetPath(p) && p.slice(0, -extname(p).length) === stem);
}

/** The JSON a tool answered, or its error. */
function answer(line) {
  const v = JSON.parse(line);
  if (!v.ok) throw new Error(v.error?.message ?? `unexpected answer from cartographer: ${line.slice(0, 300)}`);
  return JSON.parse(v.result.content[0].text);
}

function main([command, ...argv]) {
  const o = { provider: "claude" };
  const ids = [];
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(kb|out|page|name|preview|sources|artifact|version|provider|url)$/);
    if (m && argv[i + 1]) o[m[1]] = argv[++i];
    else if (argv[i] === "--replace") o.replace = true;
    else if (argv[i].startsWith("--")) throw new Error(`unknown or incomplete option ${argv[i]}`);
    else ids.push(argv[i]);
  }
  const bad = [...ids, ...(o.page ? [o.page] : [])].find((id) => !safeId(id));
  if (bad) throw new Error(`invalid page ID: ${bad}`);
  if (command === "sources" && o.kb && o.out && ids.length) {
    writeFileSync(o.out, `${JSON.stringify(sources(o.kb, readPages([...new Set(ids)], o)), null, 2)}\n`);
    console.log(o.out);
  } else if (command === "attach" && o.kb && o.page && o.preview && o.sources && o.artifact && o.version && !ids.length) {
    const preview = readFileSync(o.preview);
    const from = JSON.parse(readFileSync(o.sources, "utf8"));
    const current = answer(call([["asset_list", { concept_id: o.page }]], o)[0]) ?? [];
    const path = recordPath(o);
    const previous = current.some((a) => a.path === path)
      ? JSON.parse(answer(call([["asset_read", { concept_id: o.page, path, encoding: "text" }]], o)[0]).content) : undefined;
    const writes = attachment(o, preview, from, current, previous);
    const written = writes.map((w, i) => {
      try { return answer(call([["asset_write", w]], o)[0]).path; } catch (e) {
        throw new Error(i ? `${writes[0].path} is written, ${w.path} is not: ${e.message}. Once that is fixed, run the same command again` : e.message);
      }
    });
    console.log(JSON.stringify({ written, stale: stalePreviews(o, current) }));
  } else throw new Error(USAGE);
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
