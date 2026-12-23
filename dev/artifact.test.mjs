import test from "node:test";
import assert from "node:assert/strict";
import { attachment, sources, stalePreviews } from "../plugin/skills/kb-to-artifact/scripts/artifact.mjs";

const from = sources("kb1", [{ id: "m/a", frontmatter: { title: "A" }, content_hash: "h1" }, { id: "m/b", content_hash: "h2" }]);
const o = { kb: "kb1", page: "m/a", name: "sales", preview: "C:/x/Shot.PNG", sources: "s.json", artifact: "art_1", version: "ver_1" };
const image = Buffer.from("png");

test("sources keep the hash of each page", () => {
  assert.deepEqual(from.pages, [{ id: "m/a", title: "A", content_hash: "h1" }, { id: "m/b", title: "m/b", content_hash: "h2" }]);
});
test("an attachment is the preview and the record of its origin", () => {
  const [b, a] = attachment(o, image, from, []);
  assert.equal(a.path, "artifacts/sales.png");
  assert.equal(Buffer.from(a.content, "base64").toString(), "png");
  assert.equal(b.path, "artifacts/sales.json");
  assert.deepEqual(JSON.parse(b.content), { ...from, artifact: "art_1", version: "ver_1" });
  assert.ok(!("if_match" in a) && !("if_match" in b));
});
test("on the artifact's own page the names are fixed", () => {
  assert.deepEqual(attachment({ ...o, name: undefined }, image, from, []).map((a) => a.path), ["origin.json", "preview.png"]);
});
test("an existing preview is replaced only when asked, against the version read", () => {
  const current = [{ path: "artifacts/sales.png", sha256: "old" }];
  assert.throws(() => attachment(o, image, from, current), /already has/);
  const [b, a] = attachment({ ...o, replace: true }, image, from, current);
  assert.equal(a.if_match, "old");
  assert.ok(!("if_match" in b));
});
test("the record of another artifact is not replaced", () => {
  const current = [{ path: "artifacts/sales.png", sha256: "a" }, { path: "artifacts/sales.json", sha256: "b" }];
  assert.throws(() => attachment({ ...o, replace: true }, image, from, current, { artifact: "art_2" }), /art_2, not art_1/);
  assert.deepEqual(attachment({ ...o, replace: true }, image, from, current, { artifact: "art_1" }).map((a) => a.if_match), ["b", "a"]);
});
test("an attachment that stopped halfway is finished by the same command", () => {
  const current = [{ path: "artifacts/sales.json", sha256: "b" }];
  const again = attachment(o, image, from, current, { artifact: "art_1", version: "ver_1" });
  assert.deepEqual(again.map((a) => a.if_match), ["b", undefined]);
  assert.throws(() => attachment(o, image, from, current, { artifact: "art_1", version: "ver_0" }), /use --replace/);
  assert.throws(() => attachment(o, image, from, current, { artifact: "art_2", version: "ver_1" }), /art_2/);
});
test("a preview left in another format is reported", () => {
  const current = ["preview.png", "preview.svg", "origin.json", "preview-2.png", "artifacts/sales.svg", "artifacts/sales.json"].map((path) => ({ path }));
  assert.deepEqual(stalePreviews({ preview: "n.svg" }, current), ["preview.png"]);
  assert.deepEqual(stalePreviews(o, current), ["artifacts/sales.svg"]);
});
test("bad names, files that are not images, large previews and foreign sources are refused", () => {
  assert.throws(() => attachment({ ...o, name: "../x" }, image, from, []), /--name/);
  assert.throws(() => attachment({ ...o, preview: "x.html" }, image, from, []), /not an image/);
  assert.throws(() => attachment(o, Buffer.alloc((2 << 20) + 1), from, []), /under 2 MB/);
  assert.throws(() => attachment({ ...o, kb: "kb2" }, image, from, []), /not written by/);
  assert.throws(() => attachment(o, image, {}, []), /not written by/);
});
