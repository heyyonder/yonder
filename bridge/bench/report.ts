// The tables of docs/experiments/claude-engines.md from the files of engines.ts: `bun bridge/bench/report.ts <file> ...`.
// Each time is the median of the runs in ms, with the fastest and the slowest run after it.
import { readFileSync } from "node:fs";

type Turn = { firstToken?: number; firstMessage?: number; done?: number; toolLag?: number; fileLag?: number; usage?: { input: number; cacheWrite: number; cacheRead: number; output: number } };
type Sample = { route: string; config: string; cold?: Turn; warm?: Turn; tool?: Turn; rss?: number; info?: Record<string, unknown>; error?: string };

const samples = process.argv.slice(2).flatMap((f) => JSON.parse(readFileSync(f, "utf8")).samples as Sample[]);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2)) : undefined;
};
const cell = (xs: (number | undefined)[]) => {
  const v = xs.filter((x): x is number => typeof x === "number");
  return v.length ? `${median(v)} (${Math.min(...v)} to ${Math.max(...v)})` : "none";
};
// The first text that the program can show: the first piece of a stream, else the first whole message.
const first = (t?: Turn) => t?.firstToken ?? t?.firstMessage;
const tokens = (t?: Turn) => t?.usage && t.usage.input + t.usage.cacheWrite + t.usage.cacheRead;
const ORDER = ["bg", "bg-type", "print", "stream", "sdk", "acp", "pty"];

for (const config of ["bare", "real"]) {
  const rows = ORDER.map((route) => ({ route, all: samples.filter((s) => s.route === route && s.config === config) })).filter((r) => r.all.length);
  if (!rows.length) continue;
  console.log(`\n### ${config}\n`);
  console.log("| Route | Runs | Failed | New session: first text | Second message: first text | Second message: end | Tool turn: end | Tool call seen after its start | Memory when idle (MB) |");
  console.log("|---|---|---|---|---|---|---|---|---|");
  for (const { route, all } of rows) {
    const ok = all.filter((s) => !s.error);
    console.log(`| \`${route}\` | ${ok.length} | ${all.length - ok.length} | ${cell(ok.map((s) => first(s.cold)))} | ${cell(ok.map((s) => first(s.warm)))} | ${cell(ok.map((s) => s.warm?.done))} | ${cell(ok.map((s) => s.tool?.done))} | ${cell(ok.map((s) => s.tool?.toolLag))} | ${cell(ok.map((s) => s.rss))} |`);
  }
  console.log("\n| Route | Input tokens, new session | Of those, written to the cache | Input tokens, second message | Of those, written to the cache | Transcript line after its stamp, second message |");
  console.log("|---|---|---|---|---|---|");
  for (const { route, all } of rows) {
    const ok = all.filter((s) => !s.error);
    console.log(`| \`${route}\` | ${cell(ok.map((s) => tokens(s.cold)))} | ${cell(ok.map((s) => s.cold?.usage?.cacheWrite))} | ${cell(ok.map((s) => tokens(s.warm)))} | ${cell(ok.map((s) => s.warm?.usage?.cacheWrite))} | ${cell(ok.map((s) => s.warm?.fileLag))} |`);
  }
  console.log("\n| Route | Claude Code | Sign-in | Limit that the turn counts on | Usage credits | Tools | MCP servers |");
  console.log("|---|---|---|---|---|---|---|");
  for (const { route, all } of rows) {
    const info = all.find((s) => s.info && Object.keys(s.info).length)?.info ?? {};
    console.log(`| \`${route}\` | ${info.version ?? "not given"} | ${info.auth === "none" ? "the plan (no API key)" : (info.auth ?? "not given")} | ${info.limit ?? "not given"} | ${info.overage === undefined ? "not given" : info.overage ? "yes" : "no"} | ${info.tools ?? "not given"} | ${info.mcp ?? "not given"} |`);
  }
  const sdk = samples.find((s) => s.route === "sdk" && s.config === config && s.info?.mcpStatusMs !== undefined)?.info;
  if (sdk) console.log(`\nThe SDK gave the status of ${sdk.mcpServers} MCP servers in ${sdk.mcpStatusMs} ms, and a list of ${sdk.commands} commands.`);
  for (const s of samples.filter((x) => x.error && x.config === config)) console.log(`\nFailed: \`${s.route}\`: ${s.error}`);
}
