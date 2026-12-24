// Renders Cartographer pages as static HTML for a review. No dependencies, no scripts in the output,
// nothing loaded from the network. Everything that comes from a page is escaped.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { pathToFileURL } from "node:url";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** An ID that stays inside its folder on every system, and that a shell does not expand between double quotes. Older pages can have accents, spaces or a leading underscore. */
export const safeId = (id) => !id.startsWith("-") && id.split("/").every((p) =>
  p && !/^[.\s]|[.\s]$|[<>:"\\|?*$`\u0000-\u001f\u007f]/.test(p) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p));
/** Whether this file is the program being run, also through a link to its folder. */
export const isMain = (url) => Boolean(process.argv[1]) && url === pathToFileURL(realpathSync(process.argv[1])).href;
const fileOf = (kb, id) => `${kb}/${id}.html`;

// The image types the Atlas shows. An SVG in <img> runs no script.
const IMAGE = { avif: "avif", gif: "gif", jpeg: "jpeg", jpg: "jpeg", png: "png", svg: "svg+xml", webp: "webp" };
const imageType = (path) => Object.hasOwn(IMAGE, path.split(".").at(-1).toLowerCase()) ? `image/${IMAGE[path.split(".").at(-1).toLowerCase()]}` : null;

/** The asset of its own page that an image points to, or null: remote, outside the page's folder, or not an image. */
export function assetPath(url) {
  let path;
  try { path = posix.normalize(decodeURIComponent(url)); } catch { return null; }
  return /^(\/|\.\.(\/|$))|[\\:]/.test(path) || !imageType(path) ? null : path;
}

export function inline(text, link, image) {
  const kept = [];
  // A fragment that is done, and the text it came from: an attribute takes the text, never the HTML.
  const keep = (html, source) => `\u0000${kept.push({ html, source: plain(source) }) - 1}\u0000`;
  const plain = (t) => t?.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n].source);
  let s = text.replace(/\u0000/g, "");
  // Escapes and code together, left to right: an escaped backtick opens no code, and code has no escapes.
  s = s.replace(/\\([!-/:-@[-`{}~])|(`+)(.+?)\2(?!`)/g, (all, char, _t, c) => (char ? keep(esc(char), char) : keep(`<code>${esc(c.trim())}</code>`, all)));
  s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (all, id, label) => keep(link(plain(id).trim(), plain(label)), all));
  const ref = (label, url) => /^https?:\/\//i.test(url)
    ? `<a href="${esc(url)}" rel="noreferrer">${esc(label || url)}</a>`
    : `${esc(label)} <span class="ref">(${esc(url)})</span>`;
  // Images first: one can be the label of a link.
  s = s.replace(/!\[([^\]]*)\]\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\)/g, (all, alt, url) => {
    const src = image?.(plain(url));
    return keep(src ? `<img src="${esc(src)}" alt="${esc(plain(alt))}">` : ref(alt, plain(url)), all);
  });
  s = s.replace(/\[([^\]]*)\]\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\)/g, (all, label, url) => keep(ref(label, plain(url)), all));
  s = esc(s)
    .replace(/\*\*(?=\S)(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*]+?)\*(?![\w*])/g, "$1<em>$2</em>")
    .replace(/(^|[^\w])_(?=[^\s_])([^_]+?)_(?!\w)/g, "$1<em>$2</em>");
  // Kept fragments can hold others (code inside a link label).
  for (let i = 0; i < 5 && s.includes("\u0000"); i++) s = s.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n].html);
  return s;
}

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
// Backticks after the opening ones make it code inside a line, not a block.
const FENCE = /^\s*(`{3,}(?!.*`)|~{3,})/;
// Closing hashes need a space before them: "C#" keeps its own.
const HEAD = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const DELIM = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

function cells(row) {
  const out = [""];
  let code = false;
  const r = row.trim().replace(/^\|/, "");
  for (let i = 0; i < r.length; i++) {
    if (r[i] === "\\" && r[i + 1] === "|") { out[out.length - 1] += "|"; i++; continue; }
    if (r[i] === "`") code = !code;
    // A pipe inside [[id|label]] or code is not a column.
    const cur = out[out.length - 1];
    const inLink = cur.lastIndexOf("[[") > cur.lastIndexOf("]]");
    if (r[i] === "|" && !code && !inLink) out.push("");
    else out[out.length - 1] += r[i];
  }
  if (out.length > 1 && out.at(-1).trim() === "") out.pop();
  return out.map((c) => c.trim());
}

const indentOf = (l) => l.match(/^\s*/)[0].length;

// Deeper than any real page: beyond it quotes and lists stay text, or a hostile line would exhaust the stack.
const MAX_DEPTH = 50;

export function markdown(src, link, image, depth = 0) {
  if (depth > MAX_DEPTH) return `<p>${inline(src, link, image)}</p>`;
  const lines = src.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  const out = [];
  let i = 0;
  const isTable = (n) => lines[n]?.includes("|") && lines[n + 1]?.includes("-") && lines[n + 1].includes("|") && DELIM.test(lines[n + 1]);
  const starts = (n) => { const l = lines[n]; return FENCE.test(l) || HEAD.test(l) || RULE.test(l) || LIST.test(l) || /^\s*>/.test(l) || isTable(n); };
  while (i < lines.length) {
    const l = lines[i];
    let m;
    if (!l.trim()) { i++; continue; }
    if ((m = l.match(FENCE))) {
      const close = new RegExp(`^\\s*${m[1][0]}{${m[1].length},}\\s*$`);
      const pad = indentOf(l);
      const code = [];
      for (i++; i < lines.length && !close.test(lines[i]); i++) code.push(lines[i].slice(Math.min(pad, indentOf(lines[i]))));
      i++;
      out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
    } else if ((m = l.match(HEAD))) {
      out.push(`<h${m[1].length}>${inline(m[2], link, image)}</h${m[1].length}>`); i++;
    } else if (RULE.test(l)) {
      out.push("<hr>"); i++;
    } else if (isTable(i)) {
      const row = (r, tag) => `<tr>${cells(r).map((c) => `<${tag}>${inline(c, link, image)}</${tag}>`).join("")}</tr>`;
      const head = row(l, "th");
      const body = [];
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) body.push(row(lines[i], "td"));
      out.push(`<div class="scroll"><table><thead>${head}</thead><tbody>${body.join("")}</tbody></table></div>`);
    } else if (/^\s*>/.test(l)) {
      const q = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*> ?/, ""));
      out.push(`<blockquote>${markdown(q.join("\n"), link, image, depth + 1)}</blockquote>`);
    } else if ((m = l.match(LIST))) {
      const base = m[1].length;
      const ordered = /\d/.test(m[2]);
      const items = [];
      while (i < lines.length && (m = lines[i].match(LIST)) && m[1].length === base && /\d/.test(m[2]) === ordered) {
        const width = lines[i].length - m[3].length;
        const item = [m[3]];
        for (i++; i < lines.length; i++) {
          const n = lines[i];
          if (!n.trim()) {
            const next = lines.slice(i + 1).find((x) => x.trim());
            if (next && indentOf(next) > base) { item.push(""); continue; }
            break;
          }
          if (indentOf(n) > base) item.push(n.slice(Math.min(width, indentOf(n))));
          else if (!starts(i)) item.push(n.trim());
          else break;
        }
        // A blank line between two items of the same list does not end it.
        let j = i;
        while (j < lines.length && !lines[j].trim()) j++;
        const nx = lines[j]?.match(LIST);
        if (nx && nx[1].length === base && /\d/.test(nx[2]) === ordered) i = j;
        const task = item[0].match(/^\[([ xX])\]\s+(.*)$/);
        if (task) item[0] = task[2];
        const box = task ? `<span class="box">${task[1] === " " ? "☐" : "☑"}</span> ` : "";
        const html = markdown(item.join("\n"), link, image, depth + 1).replace(/^<p>([\s\S]*?)<\/p>/, "$1");
        items.push(`<li${task ? ' class="task"' : ""}>${box}${html}</li>`);
      }
      const first = l.match(/^\s*(\d+)/);
      out.push(ordered ? `<ol start="${first[1]}">${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
    } else {
      const p = [l.trim()];
      for (i++; i < lines.length && lines[i].trim() && !starts(i); i++) p.push(lines[i].trim());
      out.push(`<p>${inline(p.join("\n"), link, image)}</p>`);
    }
  }
  return out.join("\n");
}

const CSS = `:root{color-scheme:light dark;--bg:#fbfaf7;--fg:#22262b;--dim:#646b74;--line:#dcd9d0;--soft:#f0eee7;--link:#0b5c8a}
@media(prefers-color-scheme:dark){:root{--bg:#16191d;--fg:#e4e6e8;--dim:#9aa2ab;--line:#343a41;--soft:#20252a;--link:#7cc0ea}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.6 system-ui,sans-serif}
main{max-width:46rem;margin:0 auto;padding:2.5rem 1.25rem 4rem;overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:2em 0 .5em}h1{font-size:1.9rem;margin-top:.6em}h2{font-size:1.35rem}h3{font-size:1.1rem}
a{color:var(--link)}img{max-width:100%;height:auto}.meta,footer,.ref{color:var(--dim);font-size:.85rem}footer{margin-top:3rem;border-top:1px solid var(--line);padding-top:1rem}
code{font:.88em ui-monospace,Consolas,monospace;background:var(--soft);padding:.1em .3em;border-radius:3px}
pre{background:var(--soft);padding:1rem;overflow-x:auto;border-radius:6px;overflow-wrap:normal}pre code{padding:0;background:none}
.scroll{overflow-x:auto}table{border-collapse:collapse;font-size:.93rem;overflow-wrap:normal}th,td{border:1px solid var(--line);padding:.45rem .7rem;text-align:left;vertical-align:top}th{background:var(--soft)}
blockquote{margin:1em 0;padding-left:1rem;border-left:3px solid var(--line)}hr{border:0;border-top:1px solid var(--line);margin:2rem 0}
li{margin:.25em 0}.task{list-style:none;margin-left:-1.2em}`;

const shell = (title, body) => `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head>
<body><main>
${body}
</main></body></html>
`;

/** The assets a page shows as images, found by rendering it: an image in a code block is not one. */
export function imagesOf(page) {
  const found = new Set();
  markdown(page.body, () => "", (url) => { const p = assetPath(url); if (p) found.add(p); });
  return [...found];
}

/** pages: concept_read results; images: page ID to { asset path: base64 }. Returns a Map of relative path to HTML. */
export function build(kb, pages, images = {}) {
  if (!NAME.test(kb)) throw new Error(`invalid KB name: ${kb}`);
  const ids = new Set();
  for (const p of pages) {
    if (!p?.id || !safeId(p.id)) throw new Error(`invalid page ID: ${p?.id}`);
    if (typeof p.body !== "string" || !p.content_hash) throw new Error(`${p.id}: not a whole page (no body or content_hash)`);
    // Two IDs that differ only in case are one file on Windows and macOS.
    const file = p.id.normalize("NFC").toLowerCase();
    if (ids.has(file)) throw new Error(`${p.id}: listed twice`);
    ids.add(file);
  }
  const titles = new Map(pages.map((p) => [p.id, p.frontmatter?.title || p.id]));
  const files = new Map();
  for (const p of pages) {
    const f = p.frontmatter ?? {};
    // Not links: following one inside the review window of Artifact Server 0.2.0 leaves a blank page.
    const link = (id, label) => {
      const text = label || titles.get(id) || id;
      return `${esc(text)}${text === id ? "" : ` <span class="ref">(${esc(id)})</span>`}`;
    };
    const image = (url) => {
      const path = assetPath(url);
      const data = path && images[p.id]?.[path];
      return data ? `data:${imageType(path)};base64,${data}` : null;
    };
    const title = titles.get(p.id);
    const hasH1 = /^\s*#\s/.test(p.body);
    files.set(fileOf(kb, p.id), shell(title, `<p class="meta">${[p.id, f.type, f.status].filter(Boolean).map(esc).join(" · ")}</p>
${hasH1 ? "" : `<h1>${esc(title)}</h1>\n`}${markdown(p.body, link, image)}
<footer>Copy for review of <code>${esc(p.id)}</code>, KB <code>${esc(kb)}</code>.<br>Content hash: <code>${esc(p.content_hash)}</code></footer>`));
  }
  if (pages.length > 1) files.set("index.html", shell("Pages under review", `<h1>Pages under review</h1>
<p>To open a page, choose it in <strong>Files</strong> (in full screen: <strong>•••</strong>, then <strong>View files</strong>). Then comment on the passage you mean.</p>
<ul>${pages.map((p) => `<li><strong>${esc(titles.get(p.id))}</strong> <code>${esc(fileOf(kb, p.id))}</code>${p.frontmatter?.description ? `<br><span class="meta">${esc(p.frontmatter.description)}</span>` : ""}</li>`).join("\n")}</ul>`));
  return files;
}

/** Runs tools of one KB in one `cartographer call`; an answer per request, in order. A failed one has `ok: false`. */
export function call(requests, { provider, url, kb }) {
  const input = requests.map(([tool, args], id) => JSON.stringify({ tool, arguments: args, id })).join("\n") + "\n";
  const r = spawnSync("cartographer", ["call", ...(url ? ["--url", url] : ["--provider", provider]), "--kb", kb, "--batch", "-", "--output", "json"], { input, encoding: "utf8", maxBuffer: 512 << 20 });
  if (r.error) throw new Error(`cannot run cartographer: ${r.error.message}`);
  const lines = r.stdout.trim().split("\n").filter(Boolean);
  if (lines.length !== requests.length) throw new Error(`cartographer call failed:\n${r.stderr}\n${r.stdout.slice(0, 2000)}`);
  return lines;
}

export const readPages = (ids, o) => call(ids.map((id) => ["concept_read", { id, full: true }]), o).map((l) => parseLine(l));

/** The images of the pages as base64, and those that could not be read. */
export function readImages(pages, o) {
  const wanted = pages.flatMap((p) => imagesOf(p).map((path) => ({ id: p.id, path })));
  const images = {};
  const missing = [];
  if (!wanted.length) return { images, missing };
  call(wanted.map((w) => ["asset_read", { concept_id: w.id, path: w.path, encoding: "base64" }]), o).forEach((line, i) => {
    const { id, path } = wanted[i];
    try { (images[id] ??= {})[path] = parseLine(line, "content", "sha256").content; } catch { missing.push(`${id}: ${path}`); }
  });
  return { images, missing };
}

/** One line of `cartographer call --batch`, down to the tool's own JSON, which has the two given keys. */
export function parseLine(line, key = "body", hash = "content_hash") {
  let v = JSON.parse(line);
  for (let i = 0; i < 6 && v && !(key in Object(v) && hash in Object(v)); i++) {
    if (typeof v === "string") v = JSON.parse(v);
    else v = v.structuredContent ?? v.result ?? v.content?.[0]?.text ?? v.text;
  }
  if (!v?.[hash]) throw new Error(`unexpected answer from cartographer: ${line.slice(0, 300)}`);
  return v;
}

function main(argv) {
  const opt = { provider: "claude" };
  const ids = [];
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(kb|out|provider|url)$/);
    if (m) opt[m[1]] = argv[++i];
    else if (argv[i].startsWith("--")) throw new Error(`unknown option ${argv[i]}`);
    else ids.push(argv[i]);
  }
  if (!opt.kb || !opt.out || !opt.provider || !ids.length) throw new Error("usage: render.mjs --kb <kb> --out <empty dir> [--provider <client> | --url <server>] <id> [<id> ...]");
  const bad = ids.find((id) => !safeId(id));
  if (bad) throw new Error(`invalid page ID: ${bad}`);
  if (existsSync(opt.out) && readdirSync(opt.out).length) throw new Error(`${opt.out} is not empty: everything in it would be published`);
  const pages = readPages(ids, opt);
  const { images, missing } = readImages(pages, opt);
  if (missing.length) console.error(`images not found, shown as text:\n${missing.join("\n")}`);
  const files = build(opt.kb, pages, images);
  for (const [rel, html] of files) {
    const path = join(opt.out, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, html);
  }
  console.log([...files.keys()].join("\n"));
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
