import test from "node:test";
import assert from "node:assert/strict";
import { build, markdown } from "../plugin/skills/kb-to-review/scripts/render.mjs";

const link = (id, label) => `<a>${label || id}</a>`;
const page = (id, body, frontmatter = {}) => ({ id, body, frontmatter, content_hash: "h".repeat(64) });

test("page content cannot inject HTML", () => {
  const h = markdown('<script>x</script> `<b>` [a](javascript:alert(1)) [q](https://x.y/"onclick=1)\n\n```\n</code><img>\n```', link);
  assert.doesNotMatch(h, /<script|<img|<b>|href="javascript|" ?onclick/);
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
  for (const s of ["```\nopen", "|x", "- ", "#", "> ", "a_b_c **x", "---", "1) a\n- b", "  - a\n- b"]) markdown(s, link);
  assert.match(markdown("snake_case_name", link), /snake_case_name/);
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
