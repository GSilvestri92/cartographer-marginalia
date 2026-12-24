import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assetPath, build, imagesOf, markdown, safeId } from "../plugin/skills/kb-to-review/scripts/render.mjs";

const link = (id, label) => `<a>${label || id}</a>`;
const page = (id, body, frontmatter = {}) => ({ id, body, frontmatter, content_hash: "h".repeat(64) });

test("page content cannot inject HTML", () => {
  const h = markdown('<script>x</script> `<b>` [a](javascript:alert(1)) [q](https://x.y/"onclick=1)\n\n```\n</code><img>\n```', link);
  assert.doesNotMatch(h, /<script|<img|<b>|href="javascript|" ?onclick/);
});
test("nothing inside a URL or an alt text becomes a tag in the attribute", () => {
  const body = "[a](https://x.y/![z](https://q.y/onmouseover=alert`1`//)) [b](https://x.y/[[id|lab]]) ![`c` [[id|lab]]](c.png)";
  const h = build("k", [page("m/a", body)], { "m/a": { "c.png": "Qw==" } }).get("k/m/a.html");
  for (const [, value] of h.matchAll(/(?:href|alt)="([^"]*)"/g)) assert.doesNotMatch(value, /[<>\u0000]/);
  assert.equal(h.match(/<a /g).length, 2);
  assert.match(h, /href="https:\/\/x\.y\/!\[z\]\(https:\/\/q\.y\/onmouseover=alert`1`\/\/\)"/);
  assert.match(h, /href="https:\/\/x\.y\/\[\[id\|lab\]\]"/);
  assert.match(h, /alt="`c` \[\[id\|lab\]\]"/);
});
test("the text of the page is kept as written", () => {
  assert.equal(markdown("# Guide to C#", link), "<h1>Guide to C#</h1>");
  assert.equal(markdown("## Closed ##", link), "<h2>Closed</h2>");
  assert.equal(markdown("```cmd``` runs\n\n# After", link), "<p><code>cmd</code> runs</p>\n<h1>After</h1>");
  assert.equal(markdown("\\*plain\\* \\`x\\` `a\\*b` C:\\dir", link), "<p>*plain* &#96;x&#96; <code>a\\*b</code> C:\\dir</p>".replaceAll("&#96;", "`"));
  assert.match(markdown("[w](https://x.y/Foo_(bar)) (see [z](https://x.y/z))", link), /href="https:\/\/x\.y\/Foo_\(bar\)" rel="noreferrer">w<\/a> \(see <a href="https:\/\/x\.y\/z"/);
});
test("a pipe in a link or code does not split a table cell", () => {
  const h = markdown("| a | b |\n|---|---|\n| [[m/x|X]] | `p|q` |", link);
  assert.equal(h.match(/<td>/g).length, 2);
  assert.match(h, /<a>X<\/a>/);
});
test("nested and loose lists, tasks", () => {
  const h = markdown("- a\n  - b\n  - c\n\n- d\n- [x] e", link);
  assert.equal(h.match(/<ul>/g).length, 2);
  assert.equal(h.match(/<li/g).length, 5);
  assert.match(h, /☑/);
});
test("code in a numbered step stays in the step", () => {
  const h = markdown("1. run\n\n   ```sh\n   a\n     b\n   ```\n2. next", link);
  assert.equal(h.match(/<ol/g).length, 1);
  assert.match(h, /<pre><code>a\n  b<\/code>/);
});
test("no line is lost and odd input terminates", () => {
  for (const [s, want] of [
    ["```\nopen", /open/], ["|x", /\|x/], ["- ", /<li>/], ["#", /#/], ["> ", /<blockquote>/],
    ["a_b_c **x", /a_b_c \*\*x/], ["---", /<hr>/], ["1) a\n- b", /<li>a<\/li>[\s\S]*<li>b<\/li>/], ["  - a\n- b", /<li>a<\/li>[\s\S]*<li>b<\/li>/],
  ]) assert.match(markdown(s, link), want, s);
  assert.match(markdown("snake_case_name", link), /snake_case_name/);
});
test("very deep quotes and lists do not stop the page", () => {
  for (const s of [">".repeat(20000) + " end", "* - ".repeat(5000) + "end"]) assert.match(markdown(s, link), /end/);
  assert.equal(markdown("> > > a", link).match(/<blockquote>/g).length, 3);
});
test("the file path is the page ID, and pages do not link to each other", () => {
  const f = build("kb1", [page("m/a", "see [[m/n/b]] and [[z/q|Q]]"), page("m/n/b", "# B")]);
  assert.deepEqual([...f.keys()], ["kb1/m/a.html", "kb1/m/n/b.html", "index.html"]);
  for (const h of f.values()) assert.doesNotMatch(h, /<a /);
  assert.deepEqual([...build("kb1", [page("m/a", "x")]).keys()], ["kb1/m/a.html"]);
  assert.match(f.get("kb1/m/a.html"), /Q <span class="ref">\(z\/q\)/);
});
test("IDs that leave the folder, duplicates and partial pages are refused", () => {
  assert.throws(() => build("k", [page("../x", "")]));
  assert.throws(() => build("..", [page("x", "")]));
  assert.throws(() => build("k", [page("x", ""), page("x", "")]));
  assert.throws(() => build("k", [{ id: "x" }]));
});
test("older page IDs are accepted, names that a system cannot store are not", () => {
  for (const id of ["m/città", "m/_index", "m/a b", "m/v1.2"]) assert.ok(safeId(id), id);
  for (const id of ["", "m/", "/m", "m//a", "m/..", "./a", "m/.git", "m/a.", "m/a ", "m\\a", "C:/a", "m/a:b", "m/a\u0000", "m/NUL", "m/aux.x", "-m/a", "m/$(x)", "m/`x`"]) assert.ok(!safeId(id), id);
  assert.throws(() => build("k", [page("m/A", ""), page("m/a", "")]), /twice/);
});
test("the scripts run through a link to their folder", (t) => {
  const d = mkdtempSync(join(tmpdir(), "marginalia-")); t.after(() => rmSync(d, { recursive: true, force: true }));
  symlinkSync(fileURLToPath(new URL("../plugin/skills", import.meta.url)), join(d, "skills"), "junction");
  for (const s of ["kb-to-review/scripts/render.mjs", "kb-to-artifact/scripts/artifact.mjs", "marginalia-setup/scripts/setup.mjs"]) {
    const r = spawnSync(process.execPath, [join(d, "skills", s)], { encoding: "utf8" });
    assert.equal(r.status, 1, s);
    assert.match(r.stderr, /usage/, s);
  }
});
test("images of the page are embedded, all others stay text", () => {
  const body = "![Flow <b>](img/flow.svg) ![x](./a%20b.PNG) ![gone](no.png) ![web](https://x.y/z.png) [![in](c.png)](https://x.y/)\n\n```\n![code](code.png)\n```";
  assert.deepEqual(imagesOf({ body }), ["img/flow.svg", "a b.PNG", "no.png", "c.png"]);
  const h = build("k", [page("m/a", body)], { "m/a": { "img/flow.svg": "QQ==", "a b.PNG": "Qg==", "c.png": "Qw==" } }).get("k/m/a.html");
  assert.match(h, /<img src="data:image\/svg\+xml;base64,QQ==" alt="Flow &#60;b&#62;">/);
  assert.match(h, /<img src="data:image\/png;base64,Qg=="/);
  assert.match(h, /<a href="https:&#?[^>]*><img|<a href="https:\/\/x\.y\/" rel="noreferrer"><img/);
  assert.match(h, /gone <span class="ref">/);
  assert.equal(h.match(/<img/g).length, 3);
});
test("an image outside its page, or not an image, is not read", () => {
  for (const u of ["../b/x.png", "/x.png", "a/../../x.png", "%2e%2e/x.png", "..\\x.png", "data:image/png;base64,QQ==", "https://x.y/z.png", "x.html", "x", "%"]) assert.equal(assetPath(u), null, u);
  assert.equal(assetPath("a/../x.png"), "x.png");
});
