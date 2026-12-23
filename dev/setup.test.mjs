import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { agentEnv, claudeEntry, teamUrl, unpack, patiently, portFree } from "../plugin/skills/marginalia-setup/scripts/setup.mjs";

const script = fileURLToPath(new URL("../plugin/skills/marginalia-setup/scripts/setup.mjs", import.meta.url));
const temp = (t) => { const d = mkdtempSync(join(tmpdir(), "marginalia-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
function entry(name, { type = "0", body = "", link = "" } = {}) {
  const data = Buffer.from(body);
  const h = Buffer.alloc(512);
  h.write(name, 0); h.write("0000644\0", 100); h.write(data.length.toString(8).padStart(11, "0") + "\0", 124);
  h.write("        ", 148); h.write(type, 156); h.write(link, 157); h.write("ustar\0" + "00", 257);
  h.write(h.reduce((s, b) => s + b, 0).toString(8).padStart(6, "0") + "\0 ", 148);
  return Buffer.concat([h, data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}
const tar = (...e) => Buffer.concat([...e, Buffer.alloc(1024)]);
const pax = (key, value) => { let n = 0; let s; do { n = s?.length ?? 0; s = `${n} ${key}=${value}\n`; } while (s.length !== n); return entry("pax", { type: "x", body: s }); };

test("unpack drops the top folder, copies hard links and reads long names", (t) => {
  const d = temp(t);
  const long = `app/${"d".repeat(90)}/${"f".repeat(60)}`;
  const n = unpack(tar(entry("app/", { type: "5" }), entry("app/a.txt", { body: "hello" }), entry("app/b/c.txt", { type: "1", link: "app/a.txt" }), pax("path", long), entry("short", { body: "x" })), d);
  assert.equal(n, 3);
  assert.equal(readFileSync(join(d, "b", "c.txt"), "utf8"), "hello");
  assert.equal(readFileSync(join(d, ...long.split("/").slice(1)), "utf8"), "x");
});
test("unpack refuses paths outside the folder, symlinks and damage", (t) => {
  const d = temp(t);
  for (const name of ["app/../../x", "/etc/x", "C:/x", "app/..\\x"]) assert.throws(() => unpack(tar(entry(name)), d), /unsafe/);
  assert.throws(() => unpack(tar(entry("app/l", { type: "1", link: "app/../../secret" })), d), /unsafe/);
  assert.throws(() => unpack(tar(entry("app/l", { type: "2", link: "/etc" })), d), /unsupported/);
  assert.throws(() => unpack(entry("app/a", { body: "x" }), d), /damaged/);
  const bad = tar(entry("app/a")); bad[0] ^= 1;
  assert.throws(() => unpack(bad, d), /damaged/);
});
test("a package with another checksum is not installed", (t) => {
  const d = temp(t);
  const file = join(d, "p.tar.gz"); writeFileSync(file, "not the release");
  const r = spawnSync(process.execPath, [script, "install", "--root", join(d, "root"), "--data", join(d, "data"), "--archive", file], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /checksum mismatch|needs Node/);
  assert.deepEqual(existsSync(join(d, "root")) ? readdirSync(join(d, "root")) : [], []);
});
test("Claude Code is found outside PATH, and nothing else is trusted", (t) => {
  const d = temp(t);
  const exe = join(d, "claude.exe"); writeFileSync(exe, "");
  assert.equal(agentEnv({ Path: "x", CLAUDE_CODE_EXECPATH: exe }).Path, ["x", dirname(exe)].join(delimiter));
  const other = { PATH: "x", CLAUDE_CODE_EXECPATH: process.execPath };
  assert.equal(agentEnv(other), other);
});
test("an entry the user added is never taken for ours", () => {
  const root = join(tmpdir(), "m");
  const get = (scope, args) => `artifact-server:\n  Scope: ${scope}\n  Type: stdio\n  Command: node\n  Args: ${args}\n`;
  assert.equal(claudeEntry(0, get("User config (all projects)", `${root}${sep}0.2.0${sep}main.js mcp`), root), "ours");
  assert.equal(claudeEntry(0, get("User config (all projects)", `${root}-other${sep}main.js mcp`), root), "other");
  assert.equal(claudeEntry(0, get("Project config", `${root}${sep}main.js mcp`), root), "other");
  assert.equal(claudeEntry(1, 'No MCP server named "artifact-server". Run `claude mcp add` to add one.', root), "none");
  assert.throws(() => claudeEntry(1, "broken", root));
});
test("only an https /mcp address without credentials is a team server", () => {
  assert.equal(teamUrl("https://a.example.com/mcp"), "https://a.example.com/mcp");
  for (const u of ["http://a.example.com/mcp", "https://u:p@a.example.com/mcp", "https://a.example.com/", "https://a.example.com/mcp?token=1", "--x"]) assert.throws(() => teamUrl(u));
});
test("a rename that Windows refuses for a moment is tried again", async () => {
  let n = 0;
  const busy = (code) => () => { if (++n < 3) throw Object.assign(new Error(code), { code }); return "done"; };
  assert.equal(await patiently(busy("EPERM"), [1, 1, 1]), "done");
  n = 0;
  await assert.rejects(patiently(busy("ENOENT"), [1, 1, 1]), /ENOENT/);
  n = -9;
  await assert.rejects(patiently(busy("EBUSY"), [1]), /EBUSY/);
});
test("a taken port is seen as taken", async () => {
  const s = createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address();
  assert.equal(await portFree(port), false);
  await new Promise((r) => s.close(r));
  assert.equal(await portFree(port), true);
});
