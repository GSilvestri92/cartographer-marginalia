// The batch client shared by kb-to-review and kb-to-artifact. No dependencies.
import { spawnSync } from "node:child_process";

/** Runs tools of one KB in one `cartographer call`; an answer per request, in order. A failed one has `ok: false`. */
export function call(requests, { provider, url, kb }) {
  const input = requests.map(([tool, args], id) => JSON.stringify({ tool, arguments: args, id })).join("\n") + "\n";
  const r = spawnSync("cartographer", ["call", ...(url ? ["--url", url] : ["--provider", provider]), "--kb", kb, "--batch", "-", "--output", "json"], { input, encoding: "utf8", maxBuffer: 512 << 20 });
  if (r.error) throw new Error(`cannot run cartographer: ${r.error.message}`);
  const lines = r.stdout.trim().split("\n").filter(Boolean);
  if (lines.length !== requests.length) throw new Error(`cartographer call failed:\n${r.stderr}\n${r.stdout.slice(0, 2000)}`);
  return lines;
}

/** One batch answer, down to the tool's own JSON. Reads also require the hash of what was read. */
export function answer(line, hash) {
  let v;
  try { v = JSON.parse(line); } catch { throw new Error(`cartographer returned invalid JSON: ${line.slice(0, 300)}`); }
  if (v?.ok === false) throw new Error(v.error?.message ?? `unexpected answer from cartographer: ${line.slice(0, 300)}`);
  const text = v?.result?.content?.[0]?.text;
  if (v?.ok !== true || typeof text !== "string") throw new Error(`unexpected answer from cartographer: ${line.slice(0, 300)}`);
  let value;
  try { value = JSON.parse(text); } catch { throw new Error(`cartographer tool returned non-JSON text: ${text.slice(0, 300)}`); }
  if (hash && !value?.[hash]) throw new Error(`cartographer answer missing ${hash}: ${text.slice(0, 300)}`);
  return value;
}

/** The whole pages, in order. The error of one that cannot be read names it. */
export const readPages = (ids, o) => call(ids.map((id) => ["concept_read", { id, full: true }]), o).map((line, i) => {
  try { return answer(line, "content_hash"); } catch (e) { throw new Error(`${ids[i]}: ${e.message}`); }
});

/** The requested images as base64, and those that could not be read. */
export function readImages(wanted, o) {
  const images = {};
  const missing = [];
  if (!wanted.length) return { images, missing };
  call(wanted.map((w) => ["asset_read", { concept_id: w.id, path: w.path, encoding: "base64" }]), o).forEach((line, i) => {
    const { id, path } = wanted[i];
    try {
      const { content } = answer(line, "sha256");
      if (typeof content !== "string") throw new Error("missing image content");
      (images[id] ??= {})[path] = content;
    } catch { missing.push(`${id}: ${path}`); }
  });
  return { images, missing };
}
