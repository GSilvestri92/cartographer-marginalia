import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { answer } from "../plugin/skills/kb-to-review/scripts/cartographer.mjs";

const render = fileURLToPath(new URL("../plugin/skills/kb-to-review/scripts/render.mjs", import.meta.url));
const artifact = fileURLToPath(new URL("../plugin/skills/kb-to-artifact/scripts/artifact.mjs", import.meta.url));
const success = (text) => JSON.stringify({ line: 1, id: 0, tool: "concept_read", ok: true, result: { content: [{ type: "text", text }] } });

test("answer reads the tool's JSON from a batch line", () => {
  const page = { id: "m/a", body: "Hello", content_hash: "h1" };
  assert.deepEqual(answer(success(JSON.stringify(page)), "content_hash"), page);
  assert.deepEqual(answer(success("[]")), []);
  assert.equal(answer(success("null")), null);
});

test("answer keeps the tool's error message", () => {
  const line = JSON.stringify({ line: 2, id: 1, tool: "concept_read", ok: false, error: { code: 1, message: "not found" } });
  assert.throws(() => answer(line, "content_hash"), { message: "not found" });
});

test("answer reports invalid JSON without leaking a SyntaxError", () => {
  assert.throws(() => answer(success("plain text")), { name: "Error", message: /non-JSON text: plain text/ });
  assert.throws(() => answer("broken line"), { name: "Error", message: /invalid JSON: broken line/ });
});

test("answer rejects other shapes and missing hashes", () => {
  assert.throws(() => answer(JSON.stringify({ body: "Hello", content_hash: "h1" })), /unexpected answer/);
  assert.throws(() => answer(JSON.stringify({ ok: true, result: { structuredContent: {} } })), /unexpected answer/);
  assert.throws(() => answer(success('{"body":"Hello"}'), "content_hash"), /missing content_hash/);
  assert.throws(() => answer(success('{"content":"cG5n"}'), "sha256"), /missing sha256/);
});

// Windows needs a real executable for spawnSync("cartographer") without a shell.
// Preload the fake before the CLI imports spawnSync, and update the named ESM export too.
// Keeping the fake in the CLI process also avoids starting Node for every batch.
const preload = String.raw`
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { appendFileSync } from "node:fs";
import assert from "node:assert/strict";

const original = childProcess.spawnSync;
let writes = 0;

childProcess.spawnSync = function (command, args, options) {
  if (command !== "cartographer") return original.apply(this, arguments);
  assert.deepEqual(args, ["call", "--provider", "claude", "--kb", "kb1", "--batch", "-", "--output", "json"]);
  assert.equal(options.encoding, "utf8");
  const requests = options.input.trim().split("\n").map((line) => JSON.parse(line));
  appendFileSync("calls.jsonl", JSON.stringify(requests) + "\n");
  const lines = requests.map(({ tool, arguments: a, id }, i) => {
    assert.equal(id, i);
    const base = { line: i + 1, id, tool };
    const ok = (value) => ({ ...base, ok: true, result: { content: [{ type: "text", text: JSON.stringify(value) }] } });
    const error = (message) => ({ ...base, ok: false, error: { code: 1, message } });
    if (tool === "concept_read") {
      assert.equal(a.full, true);
      if (a.id === "m/a") return ok({
        id: a.id, frontmatter: { title: "A" }, content_hash: "h1",
        body: "![Good](good.png) ![Gone](gone.png) ![Unverified](bad.png)",
      });
      if (a.id === "m/b") return ok({ id: a.id, body: "Second page", content_hash: "h2" });
      return error("page not found");
    }
    assert.equal(a.concept_id, "m/a");
    if (tool === "asset_read") {
      assert.equal(a.encoding, "base64");
      if (a.path === "good.png") return ok({ content: "cG5n", sha256: "image-hash" });
      if (a.path === "bad.png") return ok({ content: "YmFk" });
      return error("image not found");
    }
    if (tool === "asset_list") return ok([]);
    if (tool === "asset_write") {
      writes++;
      if (writes === 2 && process.env.FAIL_SECOND === "1") return error("preview refused");
      return ok({ path: a.path, sha256: "written-hash" });
    }
    throw new Error("unexpected tool: " + tool);
  });
  return { status: lines.some((l) => !l.ok) ? 1 : 0, stdout: lines.map((l) => JSON.stringify(l)).join("\n") + "\n", stderr: "" };
};
syncBuiltinESMExports();
`;

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "cartographer test "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = join(dir, "fake cartographer.mjs");
  writeFileSync(fake, preload);
  // A file URL keeps spaces and Windows backslashes out of the NODE_OPTIONS argument.
  const run = (script, args, failSecond = false) => spawnSync(process.execPath, [script, ...args], {
    cwd: dir, encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(fake).href}`, FAIL_SECOND: failSecond ? "1" : "0" },
  });
  const read = (file) => readFileSync(join(dir, file), "utf8");
  const calls = () => read("calls.jsonl").trim().split("\n").map((line) => JSON.parse(line));
  return { dir, run, read, calls };
}

const from = {
  schema: 1, kb: "kb1",
  pages: [{ id: "m/a", title: "A", content_hash: "h1" }, { id: "m/b", title: "m/b", content_hash: "h2" }],
};

test("render CLI embeds readable images and reports missing or unverified ones", (t) => {
  const { run, read, calls } = fixture(t);
  const r = run(render, ["--kb", "kb1", "--out", "review", "m/a", "m/b"]);
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  assert.deepEqual(r.stdout.trim().split(/\r?\n/), ["kb1/m/a.html", "kb1/m/b.html", "index.html"]);
  assert.match(r.stderr, /images not found, shown as text:/);
  assert.match(r.stderr, /m\/a: gone\.png/);
  assert.match(r.stderr, /m\/a: bad\.png/);
  const html = read("review/kb1/m/a.html");
  assert.match(html, /data:image\/png;base64,cG5n/);
  assert.doesNotMatch(html, /YmFk/);
  assert.match(html, /Gone .*gone\.png/);
  assert.match(html, /Unverified .*bad\.png/);
  assert.match(html, /Content hash: <code>h1<\/code>/);
  assert.match(read("review/kb1/m/b.html"), /Second page/);
  assert.match(read("review/index.html"), /Pages under review/);
  const batches = calls();
  assert.deepEqual(batches.map((batch) => batch.map((r) => r.tool)), [
    ["concept_read", "concept_read"], ["asset_read", "asset_read", "asset_read"],
  ]);
  assert.deepEqual(batches[1].map((r) => r.arguments.path), ["good.png", "gone.png", "bad.png"]);
});

test("sources CLI reads whole pages once and saves their hashes", (t) => {
  const { run, read, calls } = fixture(t);
  const r = run(artifact, ["sources", "--kb", "kb1", "--out", "sources.json", "m/a", "m/b", "m/a"]);
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  assert.equal(r.stdout.trim(), "sources.json");
  assert.deepEqual(JSON.parse(read("sources.json")), from);
  assert.deepEqual(calls(), [[
    { tool: "concept_read", arguments: { id: "m/a", full: true }, id: 0 },
    { tool: "concept_read", arguments: { id: "m/b", full: true }, id: 1 },
  ]]);
});

test("a page that cannot be read is named, and nothing is written", (t) => {
  const { dir, run } = fixture(t);
  const r = run(render, ["--kb", "kb1", "--out", "review", "m/a", "m/gone"]);
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), "m/gone: page not found");
  assert.ok(!existsSync(join(dir, "review")));
});

function attach(t, failSecond) {
  const { dir, run, calls } = fixture(t);
  writeFileSync(join(dir, "sources.json"), JSON.stringify(from));
  writeFileSync(join(dir, "shot.png"), Buffer.from("png"));
  const r = run(artifact, [
    "attach", "--kb", "kb1", "--page", "m/a", "--preview", "shot.png", "--sources", "sources.json",
    "--artifact", "art_1", "--version", "ver_1",
  ], failSecond);
  assert.ifError(r.error);
  const batches = calls();
  assert.deepEqual(batches.map((batch) => batch.map((r) => r.tool)), [["asset_list"], ["asset_write"], ["asset_write"]]);
  const record = batches[1][0].arguments;
  const preview = batches[2][0].arguments;
  assert.equal(record.path, "origin.json");
  assert.equal(record.encoding, "text");
  assert.deepEqual(JSON.parse(record.content), { ...from, artifact: "art_1", version: "ver_1" });
  assert.equal(preview.path, "preview.png");
  assert.equal(preview.encoding, "base64");
  assert.equal(preview.content, "cG5n");
  return r;
}

test("attach CLI writes the record before the preview", (t) => {
  const r = attach(t, false);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { written: ["origin.json", "preview.png"], stale: [] });
});

test("attach CLI reports the tool error and how to resume after the second write fails", (t) => {
  const r = attach(t, true);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr.trim(), "origin.json is written, preview.png is not: preview refused. Once that is fixed, run the same command again");
});
