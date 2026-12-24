// Installs one pinned release of Artifact Server for the current user and connects it to an agent.
// No dependencies. Prints JSON. See ../SKILL.md: the user agrees before `install`, `connect`, `team`, `stop` and `remove`.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

export const RELEASE = {
  version: "0.2.0",
  url: "https://github.com/plannotator/artifact-server/releases/download/v0.2.0/artifact-server-0.2.0-node.tar.gz",
  size: 34544287,
  sha256: "ec9e12dd4438d844fb7300627ab2f62467df5c47b6bd5bb1db59f4c57b62031f",
};
// Always the same port, so that a link to an artifact kept in the KB still works after a restart.
export const PORT = 43117;
const MIN_NODE = [24, 12];
const CLIENTS = ["claude", "codex", "cursor", "vscode"];

const nodeOk = () => {
  const [a, b] = process.versions.node.split(".").map(Number);
  return a > MIN_NODE[0] || (a === MIN_NODE[0] && b >= MIN_NODE[1]);
};
const places = (o) => {
  const root = resolve(o.root ?? join(homedir(), ".marginalia", "artifact-server"));
  const program = join(root, RELEASE.version);
  return { root, program, launcher: join(root, "setup.mjs"), main: join(program, "dist", "cli", "main.js"), data: resolve(o.data ?? join(homedir(), ".artifact-server")) };
};

/**
 * Unpacks a tar whose entries all live in one top folder, without that folder.
 * Hard links become copies: the release has more links to one file than NTFS allows.
 */
export function unpack(tar, dest) {
  const root = resolve(dest);
  const text = (b) => { const n = b.indexOf(0); return b.toString("utf8", 0, n < 0 ? b.length : n); };
  const at = (name) => {
    const parts = name.split("/").filter((p) => p && p !== ".");
    if (/^[/\\]|^[A-Za-z]:/.test(name) || parts.some((p) => p === ".." || /[\\:]/.test(p))) throw new Error(`unsafe path in the archive: ${name}`);
    const path = resolve(root, ...parts.slice(1));
    if (path !== root && !path.startsWith(root + sep)) throw new Error(`unsafe path in the archive: ${name}`);
    return path;
  };
  let long = {};
  let files = 0;
  let pos = 0;
  while (pos + 512 <= tar.length) {
    const h = tar.subarray(pos, pos + 512);
    if (h.every((b) => b === 0)) return files;
    const sum = h.reduce((s, b, i) => s + (i >= 148 && i < 156 ? 32 : b), 0);
    if (sum !== parseInt(text(h.subarray(148, 156)).trim(), 8)) throw new Error("damaged archive");
    const size = parseInt(text(h.subarray(124, 136)).trim() || "0", 8);
    if (!Number.isSafeInteger(size) || pos + 512 + size > tar.length) throw new Error("damaged archive");
    const body = tar.subarray(pos + 512, pos + 512 + size);
    pos += 512 + Math.ceil(size / 512) * 512;
    const type = String.fromCharCode(h[156] || 48);
    if (type === "g") continue;
    if (type === "x") {
      for (let i = 0; i < body.length;) {
        const space = body.indexOf(32, i);
        const len = Number(body.toString("latin1", i, space));
        if (space < 0 || !(len > 0)) throw new Error("damaged archive");
        const rec = body.toString("utf8", space + 1, i + len - 1);
        const eq = rec.indexOf("=");
        if (rec.slice(0, eq) === "path") long.path = rec.slice(eq + 1);
        if (rec.slice(0, eq) === "linkpath") long.link = rec.slice(eq + 1);
        if (rec.slice(0, eq) === "size") throw new Error("unsupported archive");
        i += len;
      }
      continue;
    }
    if (type === "L") { long.path = text(body); continue; }
    if (type === "K") { long.link = text(body); continue; }
    const prefix = text(h.subarray(257, 263)) === "ustar" ? text(h.subarray(345, 500)) : "";
    const path = at(long.path ?? (prefix ? `${prefix}/` : "") + text(h.subarray(0, 100)));
    const link = long.link ?? text(h.subarray(157, 257));
    long = {};
    if (type === "5") { mkdirSync(path, { recursive: true }); continue; }
    if (type !== "0" && type !== "1") throw new Error(`unsupported entry type ${type} in the archive`);
    mkdirSync(dirname(path), { recursive: true });
    if (type === "1") copyFileSync(at(link), path);
    else writeFileSync(path, body);
    if (process.platform !== "win32" && parseInt(text(h.subarray(100, 108)), 8) & 0o100) chmodSync(path, 0o755);
    files++;
  }
  throw new Error("damaged archive");
}

const run = (main, args, env) => {
  const r = spawnSync(process.execPath, [main, ...args], { encoding: "utf8", env: env ?? process.env, windowsHide: true, timeout: 90_000 });
  if (r.error) throw r.error;
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
};
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const versionOf = (main) => (existsSync(main) ? run(main, ["--version"]).out : null);

/** Agents running in a desktop app are often not on PATH; Claude Code tells its children where it is. */
export function agentEnv(env = process.env) {
  const exe = env.CLAUDE_CODE_EXECPATH;
  if (!exe || !/^claude(\.exe)?$/i.test(basename(exe)) || !existsSync(exe)) return env;
  const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  return { ...env, [key]: [env[key], dirname(exe)].filter(Boolean).join(delimiter) };
}

/**
 * How to start an agent's command. On Windows npm installs a .cmd, which only cmd.exe can run: every argument is quoted,
 * and the characters that cmd.exe reads inside quotes too are refused.
 */
export function agentCommand(name, args, env, platform = process.platform) {
  if (platform !== "win32") return { file: name, args, options: {} };
  const path = env[Object.keys(env).find((k) => k.toUpperCase() === "PATH")] ?? "";
  const file = path.split(";").map((d) => d.replace(/"/g, "").trim()).filter(Boolean)
    .flatMap((d) => [join(d, `${name}.exe`), join(d, `${name}.cmd`)]).find((f) => existsSync(f));
  if (!file) return { file: name, args, options: {} };
  if (file.endsWith(".exe")) return { file, args, options: {} };
  const line = [file, ...args].map((a) => {
    if (/["%\r\n]/.test(a)) throw new Error(`cannot pass this to ${file}: ${a}`);
    return `"${a.replace(/\\+$/, "$&$&")}"`;
  }).join(" ");
  return { file: env.ComSpec ?? "cmd.exe", args: ["/d", "/s", "/c", `"${line}"`], options: { windowsVerbatimArguments: true } };
}

function runAgent(name, args) {
  const env = agentEnv();
  const c = agentCommand(name, args, env);
  const r = spawnSync(c.file, c.args, { encoding: "utf8", env, windowsHide: true, timeout: 60_000, ...c.options });
  if (r.error) throw Object.assign(new Error(`cannot run ${name}: ${r.error.message}`), { code: r.error.code });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}`.trim() };
}
const claude = (args) => runAgent("claude", args);

/** What `claude mcp get` says about our entry: "none", "ours" (it runs a program under root) or "other". */
export function claudeEntry(code, out, root) {
  if (code !== 0) {
    if (/^No MCP server named/m.test(out)) return "none";
    throw new Error(`cannot read the MCP configuration of Claude Code: ${out}`);
  }
  const user = /^\s*Scope: User config/m.test(out);
  const args = out.match(/^\s*Args: (.*)$/m)?.[1] ?? "";
  return user && args.startsWith(root + sep) ? "ours" : "other";
}
const claudeGet = () => claude(["mcp", "get", "artifact-server"]);
const claudeState = (p) => { const r = claudeGet(); return claudeEntry(r.code, r.out, p.root); };

// Artifact Server 0.2.0 has its own `connect claude`, which does not understand the answers of current Claude Code.
function connectClaude(p) {
  const now = claudeGet();
  const state = claudeEntry(now.code, now.out, p.root);
  if (state === "other") throw new Error("Claude Code already has an unmanaged artifact-server entry: left as it is");
  // A copy outside the plugin, whose folder changes with each version.
  if (resolve(import.meta.filename) !== p.launcher) copyFileSync(import.meta.filename, p.launcher);
  const args = [p.launcher, "bridge", "--root", p.root, "--data", p.data];
  if (state === "ours") {
    // Claude Code cannot replace an entry, only remove and add it: one that is already right is not put at risk.
    const line = (key) => now.out.match(new RegExp(`^\\s*${key}: (.*?)\\s*$`, "m"))?.[1];
    if (line("Command") === process.execPath && line("Args") === args.join(" ")) return;
    disconnectClaude();
  }
  const r = claude(["mcp", "add", "--transport", "stdio", "--scope", "user", "artifact-server", "--", process.execPath, ...args]);
  if (r.code !== 0) throw new Error(`${r.out}${state === "ours" ? "\nThe old entry is already removed, so Claude Code is not connected now: once this is fixed, run connect claude again" : ""}`);
}
function disconnectClaude() {
  const r = claude(["mcp", "remove", "--scope", "user", "artifact-server"]);
  if (r.code !== 0) throw new Error(`could not disconnect claude, nothing removed: ${r.out}`);
}

const recordOf = (p) => json(existsSync(join(p.data, "local-service.json")) ? readFileSync(join(p.data, "local-service.json"), "utf8") : "");
const healthy = (record) => (record?.pid && record.origin
  ? fetch(new URL("/health", record.origin), { signal: AbortSignal.timeout(2000) }).then(async (r) => r.ok && (await r.json()).status === "ok").catch(() => false)
  : false);
export const portFree = (port) => new Promise((done) => {
  const s = createServer().once("error", () => done(false));
  s.listen(port, "127.0.0.1", () => s.close(() => done(true)));
});

/** Takes the start lock. One whose process is gone, or that is older than any start can last, was left by a crash. */
export function takeLock(lock) {
  for (let i = 0; i < 2; i++) {
    try { writeFileSync(lock, `${process.pid}\n`, { flag: "wx", mode: 0o600 }); return true; } catch (e) { if (e.code !== "EEXIST") return false; }
    try {
      const seen = readFileSync(lock, "utf8");
      const pid = Number(seen.trim());
      let gone = Date.now() - statSync(lock).mtimeMs > 600_000;
      if (!gone && Number.isSafeInteger(pid) && pid > 0) try { process.kill(pid, 0); } catch (e) { gone = e.code === "ESRCH"; }
      if (!gone) return false;
      // Another agent may have replaced it since: only the one that was read is removed.
      const old = `${lock}.${process.pid}`;
      renameSync(lock, old);
      if (readFileSync(old, "utf8") !== seen) { renameSync(old, lock); return false; }
      rmSync(old, { force: true });
    } catch (e) { if (e.code !== "ENOENT") return false; }
  }
  return false;
}

/**
 * Starts the server on PORT unless it runs already, the way the bridge of Artifact Server 0.2.0 does on a random port:
 * same lock file, same hidden --managed option. When it cannot, the bridge starts it on a random port.
 */
export async function ensure(p, port = PORT) {
  if (await healthy(recordOf(p)) || !(await portFree(port))) return;
  mkdirSync(p.data, { recursive: true, mode: 0o700 });
  const lock = join(p.data, "local-service-start.lock");
  if (!takeLock(lock)) return; // another agent is starting it
  try {
    if (await healthy(recordOf(p))) return;
    const log = openSync(join(p.data, "local-service.log"), "a", 0o600);
    spawn(process.execPath, [p.main, "start", "--data", p.data, "--port", String(port), "--managed"], {
      detached: true, windowsHide: true, stdio: ["ignore", log, log], env: { ARTIFACT_SERVER_REQUEST_LOG_SAMPLE_RATE: "0", ...process.env },
    }).on("error", () => {}).unref();
    closeSync(log);
    for (let i = 0; i < 100 && !(await healthy(recordOf(p))); i++) await new Promise((r) => setTimeout(r, 100));
  } finally {
    rmSync(lock, { force: true });
  }
}

/** What the agent runs: the server on its port, then the bridge of Artifact Server in this same process. */
async function bridge(p) {
  await ensure(p).catch((e) => console.error(`marginalia: ${e.message}`));
  process.argv = [process.execPath, p.main, "mcp", "--data", p.data];
  await import(pathToFileURL(p.main).href);
}

/** Starts the bridge as an agent would and counts the tools it offers. */
async function countTools(p) {
  await ensure(p);
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [p.main, "mcp", "--data", p.data], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    const end = (f, v) => { clearTimeout(timer); child.stdin.end(); child.kill(); f(v); };
    const timer = setTimeout(() => end(fail, new Error("Artifact Server did not answer within 30 seconds")), 30_000);
    const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
    child.on("error", (e) => end(fail, e));
    child.on("exit", (code) => end(fail, new Error(`Artifact Server stopped (exit ${code})`)));
    child.stdin.on("error", () => {});
    let text = "";
    child.stdout.setEncoding("utf8").on("data", (d) => {
      text += d;
      const lines = text.split("\n");
      text = lines.pop();
      for (const m of lines.map(json)) {
        if (m?.error) end(fail, new Error(m.error.message));
        else if (m?.id === 1) { send({ method: "notifications/initialized" }); send({ id: 2, method: "tools/list", params: {} }); }
        else if (m?.id === 2) end(done, m.result.tools.length);
      }
    });
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "marginalia-setup", version: "1" } } });
  });
}

function status(p) {
  const version = versionOf(p.main);
  const doctor = version ? json(run(p.main, ["doctor", "--data", p.data], agentEnv()).out) : null;
  return {
    pinned: RELEASE,
    node: { version: process.versions.node, needed: `>=${MIN_NODE.join(".")}`, ok: nodeOk() },
    program: { path: p.program, version, installed: version === RELEASE.version },
    data: { path: p.data, exists: existsSync(p.data) },
    running: doctor?.service?.reachable ?? false,
    origin: doctor?.service?.reachable ? recordOf(p)?.origin ?? null : null,
    stableLinks: doctor?.service?.reachable ? recordOf(p)?.origin === `http://127.0.0.1:${PORT}` : null,
    clients: Object.fromEntries((doctor?.clients ?? []).map((c) => [c.client, c.client === "claude" && c.installed
      ? claudeState(p) : !c.installed ? "not found" : c.managed ? "ours" : "none"])),
    cli: version ? [process.execPath, p.main] : null,
  };
}

/** Windows refuses to rename a folder while another program, often an antivirus, has a file in it open. */
export async function patiently(action, waits = [250, 500, 1000, 2000, 4000, 8000]) {
  for (const ms of waits) {
    try { return action(); } catch (e) { if (!["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e; }
    await new Promise((r) => setTimeout(r, ms));
  }
  return action();
}

async function install(p, archive) {
  if (!nodeOk()) throw new Error(`Artifact Server ${RELEASE.version} needs Node.js ${MIN_NODE.join(".")} or newer; this is ${process.versions.node}`);
  if (versionOf(p.main) === RELEASE.version) return { installed: p.program, already: true };
  if (existsSync(p.program)) throw new Error(`${p.program} exists but does not work: check it, then run remove`);
  let gz;
  if (archive) gz = readFileSync(archive);
  else {
    const res = await fetch(RELEASE.url, { signal: AbortSignal.timeout(600_000) });
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    gz = Buffer.from(await res.arrayBuffer());
  }
  const sha = createHash("sha256").update(gz).digest("hex");
  if (sha !== RELEASE.sha256) throw new Error(`checksum mismatch, nothing installed: expected ${RELEASE.sha256}, got ${sha}`);
  const staging = `${p.program}.partial-${process.pid}`;
  mkdirSync(p.root, { recursive: true });
  try {
    const files = unpack(gunzipSync(gz), staging);
    const got = versionOf(join(staging, "dist", "cli", "main.js"));
    if (got !== RELEASE.version) throw new Error(`the unpacked program does not start (version: ${got})`);
    await patiently(() => renameSync(staging, p.program));
    return { installed: p.program, already: false, files };
  } finally {
    rmSync(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function connect(p, client) {
  if (!CLIENTS.includes(client)) throw new Error(`choose a client: ${CLIENTS.join(", ")}`);
  if (versionOf(p.main) !== RELEASE.version) throw new Error("not installed: run install first");
  if (client === "claude") connectClaude(p);
  else {
    const r = run(p.main, ["connect", client, "--data", p.data], agentEnv());
    if (r.code !== 0) throw new Error(r.err || r.out || "connect failed");
  }
  return { connected: client, tools: await countTools(p) };
}

/** The MCP address of a team server, or an error. */
export function teamUrl(text) {
  const u = new URL(text);
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash || u.pathname !== "/mcp") throw new Error("the address must be https://<host>/mcp");
  return u.href;
}

function team(client, address) {
  if (client !== "claude" && client !== "codex") throw new Error("team supports claude and codex; add the address in the settings of other agents");
  const url = teamUrl(address);
  const args = client === "claude"
    ? ["mcp", "add", "--transport", "http", "--scope", "user", "artifact-server", url]
    : ["mcp", "add", "artifact-server", "--url", url];
  const r = runAgent(client, args);
  if (r.code !== 0) throw new Error(r.out);
  return { connected: client, server: url };
}

/** The command line of a process, empty when there is none or it belongs to someone else. */
function commandLine(pid) {
  const [file, args] = process.platform === "win32"
    ? [join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command",
      `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; (Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}').CommandLine`]]
    : ["/bin/ps", ["-ww", "-o", "args=", "-p", String(pid)]];
  const r = spawnSync(file, args, { encoding: "utf8", windowsHide: true, timeout: 30_000 });
  // ps exits with 1 when there is no such process.
  if (r.error || (process.platform === "win32" && r.status !== 0)) throw new Error(`cannot check process ${pid}, nothing stopped: ${r.error?.message ?? r.stderr.trim()}`);
  return r.stdout.trim();
}

/** Whether a command line is that of the server of this data folder. */
export function isServer(line, data, platform = process.platform) {
  const same = (s) => (platform === "win32" ? s.toLowerCase() : s);
  const at = same(line).indexOf(same(data));
  return at >= 0 && /\sstart\s+"?--data"?[\s=]+"?$/.test(line.slice(0, at)) && /^("|\s|$)/.test(line.slice(at + data.length));
}

async function stop(p) {
  const record = recordOf(p);
  if (!Number.isSafeInteger(record?.pid) || record.pid <= 0 || !(await healthy(record))) return false;
  // After a crash the PID may belong to another program, while another server answers on the same port.
  if (!isServer(commandLine(record.pid), p.data)) return false;
  process.kill(record.pid);
  for (let i = 0; i < 50; i++) {
    try { process.kill(record.pid, 0); } catch { return true; }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`the server (process ${record.pid}) did not stop`);
}

async function remove(p) {
  const disconnected = [];
  // Agents whose entry could not be looked at: it may be left, pointing to a program that is gone.
  const unchecked = [];
  const existed = existsSync(p.program);
  const connected = existsSync(p.launcher); // only `connect claude` writes it
  const clients = versionOf(p.main) ? json(run(p.main, ["doctor", "--data", p.data], agentEnv()).out)?.clients : null;
  if (connected || (clients ? clients.some((c) => c.client === "claude" && c.installed) : existed)) {
    let state;
    try { state = claudeState(p); } catch (e) { if (e.code !== "ENOENT") throw e; unchecked.push("claude"); }
    if (state === "ours") { disconnectClaude(); disconnected.push("claude"); }
  }
  // Only the program can disconnect the others.
  if (!clients && (existed || connected)) unchecked.push(...CLIENTS.filter((c) => c !== "claude"));
  for (const c of clients?.filter((c) => c.managed && !disconnected.includes(c.client)) ?? []) {
    const r = run(p.main, ["disconnect", c.client, "--data", p.data], agentEnv());
    if (r.code !== 0) throw new Error(`could not disconnect ${c.client}, nothing removed: ${r.err || r.out}`);
    disconnected.push(c.client);
  }
  const stopped = await stop(p);
  rmSync(p.program, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  rmSync(p.launcher, { force: true });
  return { disconnected, unchecked, stopped, removed: existed ? p.program : null, dataKept: existsSync(p.data) ? p.data : null };
}

/** Runs the installed CLI, on the local server unless told otherwise, for example `cli publish <path>`. */
async function cli(p, args) {
  if (!versionOf(p.main)) throw new Error("not installed: run install first");
  const own = args.some((a) => /^--(data|server|profile|token-file)(=|$)/.test(a));
  if (!own) await countTools(p); // starts the server when it is not running
  const child = spawn(process.execPath, [p.main, ...args, ...(own ? [] : ["--data", p.data])], { stdio: "inherit" });
  child.on("exit", (code) => { process.exitCode = code ?? 1; });
}

async function main(argv) {
  const o = {};
  const args = [];
  const command = argv[0];
  // Everything after `cli` belongs to Artifact Server.
  const own = command === "cli" ? [] : argv.slice(1);
  for (let i = 0; i < own.length; i++) {
    const m = own[i].match(/^--(root|data|archive)$/);
    if (m && own[i + 1]) o[m[1]] = own[++i];
    else if (own[i].startsWith("--")) throw new Error(`unknown or incomplete option ${own[i]}`);
    else args.push(own[i]);
  }
  const p = places(o);
  const out = {
    status: () => status(p), install: () => install(p, o.archive), connect: () => connect(p, args[0]),
    team: () => team(args[0], args[1]), stop: async () => ({ stopped: await stop(p) }), remove: () => remove(p),
  }[command];
  if (command === "cli") return cli(p, argv.slice(1));
  if (command === "bridge") return bridge(p);
  if (!out) throw new Error("usage: setup.mjs status | install | connect <client> | team <client> <https://host/mcp> | stop | remove | cli <artifactserver arguments>");
  console.log(JSON.stringify(await out(), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
}
