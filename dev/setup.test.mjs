import test from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttp } from "node:http";
import { createServer } from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { agentCommand, agentEnv, claudeEntry, isServer, takeLock, teamUrl, unpack, patiently, portFree } from "../plugin/skills/marginalia-setup/scripts/setup.mjs";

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
/** An agent's command that writes its arguments to a file and answers `out`, as npm installs it. */
function fakeAgent(dir, name, log, out = "", fails = "") {
  mkdirSync(dir, { recursive: true });
  const js = join(dir, `${name}.js`);
  writeFileSync(js, `require("fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n"); process.stdout.write(${JSON.stringify(out)}); if (process.argv[3] === ${JSON.stringify(fails)}) process.exitCode = 1;`);
  if (process.platform === "win32") writeFileSync(join(dir, `${name}.cmd`), `@echo off\r\n"${process.execPath}" "%~dp0${name}.js" %*\r\n`);
  else { writeFileSync(join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`); chmodSync(join(dir, name), 0o755); }
}
/** Runs the script with only `bin` on PATH and its own home, away from the real configuration. */
const setup = (d, bin, ...args) => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(path|claude_code_execpath)$/i.test(k)));
  return spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { ...env, PATH: bin, HOME: d, USERPROFILE: d } });
};
const calls = (log) => readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("an agent that npm installed as a .cmd is run, with its arguments intact", (t) => {
  const d = temp(t); const bin = join(d, "my bin"); const log = join(d, "log");
  fakeAgent(bin, "codex", log);
  const r = setup(d, bin, "team", "codex", "https://a&b.example.com/mcp");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(calls(log), [["mcp", "add", "artifact-server", "--url", "https://a&b.example.com/mcp"]]);
});
// The lookup joins with the separator of this system, so this one is only for Windows.
test("what cmd.exe would expand is refused", { skip: process.platform !== "win32" && "Windows only" }, (t) => {
  const d = temp(t); writeFileSync(join(d, "codex.cmd"), "");
  for (const a of ["%PATH%", 'a"b', "a\nb"]) assert.throws(() => agentCommand("codex", [a], { Path: d }, "win32"), /cannot pass/);
});
test("remove disconnects Claude Code when the program is broken, and names what it could not check", (t) => {
  const d = temp(t); const root = join(d, "root"); const bin = join(d, "bin"); const log = join(d, "log");
  const main = join(root, "0.2.0", "dist", "cli", "main.js");
  const broken = () => { mkdirSync(dirname(main), { recursive: true }); writeFileSync(main, "process.exit(1)"); writeFileSync(join(root, "setup.mjs"), ""); };
  broken();
  fakeAgent(bin, "claude", log, `artifact-server:\n  Scope: User config\n  Args: ${join(root, "setup.mjs")} bridge\n`);
  const r = setup(d, bin, "remove", "--root", root, "--data", join(d, "data"));
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual([out.disconnected, out.unchecked], [["claude"], ["codex", "cursor", "vscode"]]);
  assert.deepEqual(calls(log).map((c) => c[1]), ["get", "remove"]);
  assert.ok(!existsSync(join(root, "setup.mjs")) && !existsSync(join(root, "0.2.0")));
  broken();
  const none = setup(d, join(d, "empty"), "remove", "--root", root, "--data", join(d, "data"));
  assert.equal(none.status, 0, none.stderr);
  assert.deepEqual(JSON.parse(none.stdout).unchecked, ["claude", "codex", "cursor", "vscode"]);
});
/** Runs the script without blocking, for a test that answers it from this process. */
const setupAsync = (d, bin, ...args) => new Promise((done) => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(path|claude_code_execpath)$/i.test(k)));
  const c = spawn(process.execPath, [script, ...args], { env: { ...env, PATH: bin, HOME: d, USERPROFILE: d } });
  let stdout = ""; let stderr = "";
  c.stdout.on("data", (x) => { stdout += x; }); c.stderr.on("data", (x) => { stderr += x; });
  c.on("close", (status) => done({ status, stdout, stderr }));
});
test("stop ends the server of its data folder, never another program with the recorded PID", async (t) => {
  const d = temp(t); const data = join(d, "da ta"); mkdirSync(data);
  const web = createHttp((_, res) => res.end('{"status":"ok"}'));
  await new Promise((r) => web.listen(0, "127.0.0.1", r)); t.after(() => web.close());
  const main = join(d, "main.js"); writeFileSync(main, "setInterval(() => {}, 1000)");
  const start = (...args) => { const c = spawn(process.execPath, [main, ...args], { stdio: "ignore" }); t.after(() => c.kill()); return c; };
  const stop = async (pid) => {
    writeFileSync(join(data, "local-service.json"), JSON.stringify({ pid, origin: `http://127.0.0.1:${web.address().port}` }));
    const r = await setupAsync(d, d, "stop", "--root", join(d, "root"), "--data", data);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).stopped;
  };
  const other = start("start", "--data", `${data}-2`);
  const ours = start("start", "--data", data, "--port", "1", "--managed");
  const ended = new Promise((r) => ours.on("exit", r));
  assert.equal(await stop(other.pid), false);
  assert.equal(other.exitCode ?? other.signalCode, null);
  assert.equal(await stop(ours.pid), true);
  await ended;
});
test("a command line is matched on the whole data folder", () => {
  const win = 'C:\\node.exe C:\\m\\main.js start --data "C:\\Us er\\Data" --port 1 --managed';
  assert.ok(isServer(win, "c:\\us er\\data", "win32"));
  assert.ok(isServer("node /m/main.js start --data /home/u/data --managed", "/home/u/data", "linux"));
  for (const line of ["", "node /m/main.js start --data /home/u/data2", "node /m/main.js mcp --data /home/u/data", "vim /home/u/data", "node main.js start --data /home/u/Data"]) assert.ok(!isServer(line, "/home/u/data", "linux"), line);
});
test("connecting again leaves a right entry alone, and says when a failure leaves none", async (t) => {
  const d = temp(t); const root = join(d, "root"); const data = join(d, "data"); const bin = join(d, "bin"); const log = join(d, "log");
  const main = join(root, "0.2.0", "dist", "cli", "main.js"); mkdirSync(dirname(main), { recursive: true });
  // Answers --version only: connect fails after the entry, which is what is tested here. The record of a server that
  // answers keeps it from starting one on the real port.
  const web = createHttp((_, res) => res.end('{"status":"ok"}'));
  await new Promise((r) => web.listen(0, "127.0.0.1", r)); t.after(() => web.close());
  mkdirSync(data); writeFileSync(join(data, "local-service.json"), JSON.stringify({ pid: process.pid, origin: `http://127.0.0.1:${web.address().port}` }));
  writeFileSync(main, 'if (process.argv[2] === "--version") console.log("0.2.0"); else process.exit(3);');
  const entryOf = (args) => `artifact-server:\n  Scope: User config\n  Command: ${process.execPath}\n  Args: ${args}\n`;
  const right = `${join(root, "setup.mjs")} bridge --root ${root} --data ${data}`;
  const connect = () => { rmSync(log, { force: true }); return setupAsync(d, bin, "connect", "claude", "--root", root, "--data", data); };

  fakeAgent(bin, "claude", log, entryOf(right));
  assert.doesNotMatch((await connect()).stderr, /old entry/);
  assert.deepEqual(calls(log).map((c) => c[1]), ["get"]);
  assert.ok(existsSync(join(root, "setup.mjs")));
  fakeAgent(bin, "claude", log, entryOf(`${right}-old`), "add");
  const r = await connect();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /old entry is already removed/);
  assert.deepEqual(calls(log).map((c) => c[1]), ["get", "remove", "add"]);
});
test("a start lock left by a crash is taken, one in use is not", (t) => {
  const lock = join(temp(t), "lock");
  assert.equal(takeLock(lock), true);
  assert.equal(takeLock(lock), false); // this process is alive
  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  writeFileSync(lock, `${dead}\n`);
  assert.equal(takeLock(lock), true);
  assert.equal(readFileSync(lock, "utf8"), `${process.pid}\n`);
  writeFileSync(lock, "");
  assert.equal(takeLock(lock), false);
  utimesSync(lock, new Date(0), new Date(0));
  assert.equal(takeLock(lock), true);
});
test("a taken port is seen as taken", async () => {
  const s = createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address();
  assert.equal(await portFree(port), false);
  await new Promise((r) => s.close(r));
  assert.equal(await portFree(port), true);
});
