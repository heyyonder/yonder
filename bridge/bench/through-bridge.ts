// An experiment: the same agent on three engines, through the real code of the bridge. A check bridge runs on a free
// port with its own config folder, and with the home folder of the user, because `claude -p` finds its sign-in only
// there. `bun bridge/bench/through-bridge.ts --cwd <folder> [--n 5] [--out file.json]`. For each engine it starts an
// agent, sends a second message, and then stops the bridge in the middle of a turn and starts it again. It uses
// credits: three small Haiku turns for each run.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const arg = (name: string, or = "") => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const CWD = arg("cwd");
const N = Number(arg("n", "5"));
const OUT = arg("out", join(CWD, "through-bridge.json"));
// `--gap`: the ms between the answer and the second message. `--steer`: the Steer setting on. `--typed`: one more run
// that sends a message into a turn that runs, to check the message typed into the live session (typeIn in main.ts).
const GAP = Number(arg("gap", "3000"));
const STEER = process.argv.includes("--steer");
const APP = join(import.meta.dir, "../..");
const free = Bun.serve({ port: 0, fetch: () => new Response() });
const PORT = free.port;
free.stop(true);
const BASE = `http://127.0.0.1:${PORT}`;
const CONFIG = join(homedir(), `.config/yonder-${PORT}`);
mkdirSync(CONFIG, { recursive: true });
writeFileSync(join(CONFIG, "config.json"), JSON.stringify({ summaries: false, sumUp: false, textUp: false, steer: STEER }));
// The bridge gets no variable of the Claude Code session that runs this script, and no config folder: the bridge reads
// the transcripts of the default folder of Claude Code, so the agents run on the account of that folder.
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/.test(k))), YONDER_PORT: String(PORT) } as Record<string, string>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();

let bridge!: Bun.Subprocess;
let client: Client;
async function start() {
  bridge = Bun.spawn(["bun", join(APP, "bridge/main.ts")], { cwd: APP, env, stdout: "ignore", stderr: Bun.file(join(CONFIG, "bridge.log")) });
  for (let i = 0; i < 300; i++) {
    if (await fetch(`${BASE}/mcp`).then(() => true, () => false)) break;
    await sleep(100);
  }
  client = new Client({ name: "engines-bench", version: "0.1.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`)));
}
const tool = async (name: string, args: object) => {
  const r = (await client.callTool({ name, arguments: args as Record<string, unknown> })) as { content: { text: string }[]; isError?: boolean };
  const text = r.content?.[0]?.text ?? "";
  if (r.isError) throw new Error(`${name}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text) as Record<string, any>;
  } catch {
    return { text };
  }
};
// The time until the chat of the agent has an answer with `word`, as the app reads it (/conversation).
async function answer(worker: string, word: string, from: number, max = 120_000) {
  for (; now() - from < max; await sleep(50)) {
    const list = (await fetch(`${BASE}/conversation?worker=${worker}`).then((r) => (r.ok ? r.json() : []), () => [])) as { who: string; text?: string }[];
    const last = list.filter((t) => t.who !== "user").at(-1);
    // The spoken prompt of Yonder can add a line for the voice after the word.
    if (last?.text?.trim().toLowerCase().startsWith(word)) return Math.round(now() - from);
  }
  throw new Error(`no answer "${word}" in ${max / 1000} s`);
}

type Sample = { engine: string; round: number; cold?: number; warm?: number; survived?: boolean; error?: string };
const samples: Sample[] = [];
const chat = (id: string) => fetch(`${BASE}/conversation?worker=${id}`).then((r) => r.json(), () => []) as Promise<{ who: string; text?: string }[]>;
const ENGINES = arg("engines", "claude,claudeprint,claudeacp").split(",");
try {
  await start();
  if (process.argv.includes("--typed")) {
    const id = (await tool("start_worker", { workspace: CWD, task: "Write the numbers from 1 to 3000 in words, one per line. Do not use tools. Do not stop early.", name: "Bench typed", cli: "claude", model: "haiku", effort: "low", mode: "bypassPermissions" })).id;
    await sleep(9000);
    const before = (await tool("get_worker", { worker: id })).status;
    const from = now();
    const sent = await tool("message_worker", { worker: id, message: "Stop the list now, and reply with the single word: typed" });
    const took = Math.round(now() - from);
    let status = "";
    for (const end = now() + 150_000; now() < end && status !== "done" && status !== "waiting"; await sleep(1000)) status = (await tool("get_worker", { worker: id })).status;
    const list = await chat(id);
    console.log(`typed: status before ${before} | the call took ${took} ms | note: ${sent.note} | status after ${status} | copies of the message ${list.filter((t) => t.who === "user" && t.text?.includes("Stop the list now")).length} | last answer: ${JSON.stringify(list.filter((t) => t.who !== "user").at(-1)?.text?.slice(-60))}`);
    await tool("remove_worker", { worker: id }).catch(() => {});
  }
  for (let round = 0; round < N; round++) {
    for (const engine of [...ENGINES].sort(() => Math.random() - 0.5)) {
      const s: Sample = { engine, round };
      let id = "";
      try {
        let from = now();
        id = (await tool("start_worker", { workspace: CWD, task: "Reply with the single word: ok", name: `Bench ${engine} ${round}`, cli: engine, model: "haiku", effort: "low", mode: "bypassPermissions" })).id;
        s.cold = await answer(id, "ok", from);
        await sleep(GAP);
        from = now();
        await tool("message_worker", { worker: id, message: "Reply with the single word: yes" });
        s.warm = await answer(id, "yes", from);
        // The last round: does the agent end its turn when the bridge stops in the middle of it and starts again?
        if (round === N - 1) {
          await sleep(3000);
          await tool("message_worker", { worker: id, message: "Use the Bash tool to run `sleep 12`, and then reply with the single word: done" });
          await sleep(5000);
          bridge.kill("SIGTERM");
          await bridge.exited;
          await sleep(1000);
          await start();
          s.survived = await answer(id, "done", now(), 60_000).then(() => true, () => false);
        }
      } catch (e) {
        s.error = (e as Error).message;
        if (process.env.DEBUG && id) {
          const w: Record<string, any> = await tool("get_worker", { worker: id }).catch((x) => ({ text: String(x) }));
          console.log("worker:", JSON.stringify({ status: w.status, activity: w.activity, result: String(w.result ?? w.text ?? "").slice(0, 300), sessionId: w.sessionId }));
          console.log("chat:", JSON.stringify(await fetch(`${BASE}/conversation?worker=${id}`).then((r) => r.json(), () => [])).slice(0, 600));
          console.log("log:", (await Bun.file(join(CONFIG, "bridge.log")).text().catch(() => "")).split("\n").slice(-8).join("\n").slice(0, 900));
        }
      }
      if (id) await tool("remove_worker", { worker: id }).catch(() => {});
      samples.push(s);
      console.log(`${round} ${engine}: ${s.error ?? `cold ${s.cold} warm ${s.warm}${s.survived === undefined ? "" : ` survived ${s.survived}`}`}`);
      writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), samples }, null, 1));
    }
  }
} finally {
  bridge.kill("SIGTERM");
  await bridge.exited;
  // The ACP host of the check bridge is detached: it stops with its socket folder gone, 30 minutes later at most.
  await Bun.spawn(["pkill", "-f", `yonder-${PORT}`]).exited;
  if (process.env.KEEP_LOG) writeFileSync(`${OUT}.log`, await Bun.file(join(CONFIG, "bridge.log")).text().catch(() => ""));
  rmSync(CONFIG, { recursive: true, force: true });
}
process.exit(0);
