// An experiment, not a part of Yonder: it measures the ways to run Claude Code from a program, with the same prompts,
// the same Claude Code and the same login. `bun bridge/bench/engines.ts --cwd <trusted folder> [--routes a,b]
// [--configs bare,real] [--n 10] [--out file.json]`. Each run is three turns in one session: a new session ("cold"), a
// second message ("warm"), and a turn with one tool call ("tool"). It uses credits: three small Haiku turns for each run.
// docs/experiments/claude-engines.md tells what the numbers mean.
//
// The routes:
//   bg       `claude --bg`, and `claude stop` + `claude --bg --resume` for the next message: Yonder today.
//   bg-type  `claude --bg`, and the next message typed into the live session through `claude attach`.
//   print    `claude -p` with stream JSON, one process for each turn.
//   stream   One `claude -p` with stream JSON on its input too: the process stays for the whole session.
//   sdk      The Claude Agent SDK, with the installed Claude Code as its program.
//   acp      The ACP adapter of Claude Code (it holds the Agent SDK), as an ACP agent.
//   pty      The interactive Claude Code in a terminal that nobody sees, with the keys typed.
import * as acp from "@agentclientprotocol/sdk";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { Terminal } from "@xterm/headless";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { spawn } from "node:child_process";

const arg = (name: string, or = "") => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const CWD = arg("cwd");
if (!CWD || !existsSync(CWD)) throw new Error("Give --cwd, a folder that Claude Code trusts.");
const N = Number(arg("n", "3"));
const OUT = arg("out", join(CWD, "engines.json"));
const MODEL = arg("model", "haiku");
const CLAUDE = Bun.which("claude")!;
const HOME = homedir();
// Each route gets the same environment: that of this shell with no variable of a Claude Code session, and one config
// folder. A background session gets its environment from the service of Claude Code, so only its config folder is sure.
const CONFIG = process.env.BENCH_CONFIG_DIR ?? process.env.CLAUDE_CONFIG_DIR ?? join(HOME, ".claude");
const ENV: Record<string, string> = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !/^(CLAUDE|ANTHROPIC)/.test(k))) as Record<string, string>;
if (CONFIG !== join(HOME, ".claude")) ENV.CLAUDE_CONFIG_DIR = CONFIG;
const PROJECT = join(CONFIG, "projects", CWD.replace(/[^a-zA-Z0-9]/g, "-"));

type Config = "bare" | "real";
// bare: no MCP server, no settings, so no hook and no plugin. real: what the user has.
const flags = (c: Config) => (c === "bare" ? ["--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--setting-sources", ""] : []);
const TOOL = ["--allowedTools", "Bash"];
const COLD = "Reply with the single word: ok";
const WARM = "Reply with the single word: yes";
const toolPrompt = (stamp: string) => `Use the Bash tool to run this exact command, and then reply with the single word done: python3 -c "import time;open('${stamp}','w').write(str(time.time()))"`;

type Usage = { input: number; cacheWrite: number; cacheRead: number; output: number };
// The times of one turn, in ms from its send: the first piece of text, the first whole message, and the end.
// `toolLag` is the time from the start of the tool to the moment the program sees the call: under 0, it sees it first.
type Turn = { firstToken?: number; firstMessage?: number; done?: number; toolSeen?: number; toolLag?: number; fileLag?: number; usage?: Usage; error?: string };
type Info = { version?: string; auth?: string; limit?: string; overage?: boolean; model?: string; tools?: number; mcp?: number; [k: string]: unknown };
type Session = { send(prompt: string, from: number): Promise<Turn>; rss(): number; info: Info; close(): Promise<void> };
type Route = { configs: Config[]; open(config: Config, from: number): Promise<Session> };

const now = () => performance.now();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sh = async (argv: string[], cwd = CWD) => {
  const p = Bun.spawn(argv, { cwd, env: ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return `${out}\n${err}`;
};
// The memory of a process and of each process under it, in MB.
function rssOf(root: number | undefined) {
  if (!root) return 0;
  const rows = Bun.spawnSync(["ps", "-axo", "pid=,ppid=,rss="]).stdout.toString().trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
  const take = (pid: number): number => rows.filter((r) => r[1] === pid).reduce((sum, r) => sum + take(r[0]), rows.find((r) => r[0] === pid)?.[2] ?? 0);
  return Math.round(take(root) / 1024);
}
const usageOf = (u: Record<string, any> | undefined): Usage | undefined =>
  u && { input: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 };

// One event of the stream JSON of Claude Code (also the messages of the Agent SDK) into the times of a turn.
function mark(turn: Turn, info: Info, e: Record<string, any>, from: number) {
  const t = Math.round(now() - from);
  if (e.type === "system" && e.subtype === "init") Object.assign(info, { version: e.claude_code_version, auth: e.apiKeySource, model: e.model, tools: e.tools?.length, mcp: e.mcp_servers?.length });
  if (e.type === "rate_limit_event") Object.assign(info, { limit: e.rate_limit_info?.rateLimitType, overage: e.rate_limit_info?.isUsingOverage });
  if (e.type === "stream_event" && e.event?.type === "content_block_delta" && e.event.delta?.type === "text_delta") turn.firstToken ??= t;
  if (e.type === "stream_event" && e.event?.type === "content_block_start" && e.event.content_block?.type === "tool_use") turn.toolSeen ??= Date.now();
  if (e.type === "assistant")
    for (const b of e.message?.content ?? []) {
      if (b.type === "text" && b.text) turn.firstMessage ??= t;
      if (b.type === "tool_use") turn.toolSeen ??= Date.now();
    }
  if (e.type === "result") Object.assign(turn, { done: t, usage: usageOf(e.usage), ...(e.is_error && { error: String(e.result ?? e.subtype) }) });
}
async function* lines(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of stream) {
    const parts = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = parts.pop()!;
    for (const p of parts) if (p.trim()) yield p;
  }
}
const json = (line: string) => {
  try {
    return JSON.parse(line) as Record<string, any>;
  } catch {
    return {};
  }
};
// The lag of the tool call, from the file that the tool wrote when it started.
const lag = (turn: Turn, stamp: string) => {
  if (turn.toolSeen && existsSync(stamp)) turn.toolLag = Math.round(turn.toolSeen - Number(readFileSync(stamp, "utf8")) * 1000);
  delete turn.toolSeen;
  return turn;
};
const stampOf = (prompt: string) => prompt.match(/open\('([^']+)'/)?.[1] ?? "";
const within = <T>(p: Promise<T>, ms: number, what: string) => Promise.race([p, sleep(ms).then(() => Promise.reject(new Error(`${what}: no end in ${ms / 1000} s`)))]);

// The transcript of a session, read as Yonder reads it: the bridge has no stream of a background session.
async function follow(file: string, skip: number, from: number): Promise<Turn> {
  const turn: Turn = {};
  const ids = new Map<string, Usage>();
  // The turn starts at the message of the user: Claude Code writes the end of the turn before it (turn_duration) late.
  let started = false;
  for (let at = skip; ; ) {
    const all = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
    const fresh = all.slice(at).map(json);
    at = all.length;
    for (const e of fresh) {
      const t = Math.round(now() - from);
      if (e.type === "user" && !(Array.isArray(e.message?.content) && e.message.content.some((b: any) => b.type === "tool_result"))) started = true;
      if (!started) continue;
      if (e.type === "assistant") {
        for (const b of e.message?.content ?? []) {
          // `fileLag`: the time from the stamp of the message to its line in the file.
          if (b.type === "text" && b.text && turn.firstMessage === undefined) (turn.firstMessage = t), (turn.fileLag = Date.now() - Date.parse(e.timestamp));
          if (b.type === "tool_use") turn.toolSeen ??= Date.now();
        }
        if (e.message?.id && e.message.usage) ids.set(e.message.id, usageOf(e.message.usage)!);
        if (e.message?.stop_reason === "end_turn") turn.done ??= t;
      }
      if (e.type === "system" && e.subtype === "turn_duration") turn.done ??= t;
    }
    if (turn.done !== undefined) break;
    await sleep(20);
  }
  const sum = [...ids.values()];
  turn.usage = sum.length ? { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 } : undefined;
  for (const u of sum) for (const k of Object.keys(u) as (keyof Usage)[]) turn.usage![k] += u[k];
  return turn;
}
const count = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).length : 0);
const versionOf = (file: string) => readFileSync(file, "utf8").match(/"version":"([\d.]+)"/)?.[1];

// A hidden terminal with Claude Code in it, and the text typed as Yonder types a message (typeIn in main.ts).
function terminal(argv: string[]) {
  const term = new Terminal({ cols: 100, rows: 50, scrollback: 0, allowProposedApi: true });
  const proc = Bun.spawn(argv, { cwd: CWD, env: { ...ENV, TERM: "xterm-256color" }, terminal: { cols: 100, rows: 50, data: (_t, d) => term.write(d) } });
  const rows = async () => {
    await new Promise<void>((r) => term.write("", r));
    return Array.from({ length: term.rows }, (_, i) => term.buffer.active.getLine(i)?.translateToString(true).trimEnd() ?? "");
  };
  // The prompt box: a line that starts with ❯ under a rule.
  const ready = async () => {
    for (const end = now() + 30_000; now() < end; await sleep(25)) {
      const r = await rows();
      if (r.some((l, i) => l.startsWith("❯") && /^[─▔]{20}/.test(r[i - 1] ?? ""))) return;
    }
    throw new Error("The terminal did not show the prompt box.");
  };
  const type = async (text: string) => {
    await ready();
    const keys = `${text} `;
    for (let i = 0; i < keys.length; i += 4) {
      proc.terminal!.write(keys.slice(i, i + 4));
      await sleep(4);
    }
    await sleep(300);
    proc.terminal!.write("\r");
  };
  return { proc, type, ready, stop: () => (proc.kill(), term.dispose()) };
}

// A background session of Claude Code. `next` sends the second message and the later ones.
function background(next: (id8: string, session: string, prompt: string) => Promise<void>): Route {
  return {
    configs: ["bare", "real"],
    async open(config) {
      let id8 = "";
      let file = "";
      const info: Info = {};
      return {
        info,
        async send(prompt, from) {
          const skip = file ? count(file) : 0;
          if (!file) {
            const out = await sh([CLAUDE, "--bg", "--model", MODEL, ...flags(config), ...TOOL, "--", prompt]);
            id8 = out.match(/backgrounded · ([0-9a-f]{8})/)?.[1] ?? "";
            if (!id8) throw new Error(`claude --bg: ${out.trim().slice(0, 200)}`);
            for (const end = now() + 20_000; now() < end && !file; await sleep(20)) {
              const name = existsSync(PROJECT) && readdirSync(PROJECT).find((f) => f.startsWith(id8) && f.endsWith(".jsonl"));
              if (name) file = join(PROJECT, name);
            }
            if (!file) throw new Error("The background session wrote no transcript.");
          } else await next(id8, file.slice(PROJECT.length + 1, -6), prompt);
          const turn = lag(await within(follow(file, skip, from), 90_000, "bg"), stampOf(prompt));
          info.version ??= versionOf(file);
          return turn;
        },
        rss: () => rssOf((JSON.parse(Bun.spawnSync([CLAUDE, "agents", "--json"], { cwd: CWD, env: ENV }).stdout.toString() || "[]") as any[]).find((a) => a.id === id8)?.pid),
        async close() {
          if (id8) await sh([CLAUDE, "stop", id8]), await sh([CLAUDE, "rm", id8]);
        },
      };
    },
  };
}
const ROSTER = join(CONFIG, "daemon/roster.json");
const inRoster = (id8: string) => existsSync(ROSTER) && !!json(readFileSync(ROSTER, "utf8")).workers?.[id8];

const ROUTES: Record<string, Route> = {
  // As resume in main.ts: stop, wait until the roster drops the session, then resume with no other option.
  bg: background(async (id8, session, prompt) => {
    await sh([CLAUDE, "stop", id8]);
    for (const end = now() + 5000; now() < end && inRoster(id8); ) await sleep(5);
    const out = await sh([CLAUDE, "--bg", "--resume", session, "--", prompt]);
    if (!/backgrounded/.test(out)) throw new Error(`claude --bg --resume: ${out.trim().slice(0, 200)}`);
  }),
  "bg-type": background(async (id8, _session, prompt) => {
    const t = terminal([CLAUDE, "attach", id8]);
    await t.type(prompt).finally(() => setTimeout(t.stop, 2000));
  }),
  print: {
    configs: ["bare", "real"],
    async open(config) {
      const info: Info = {};
      let session = "";
      let pid = 0;
      return {
        info,
        async send(prompt, from) {
          const turn: Turn = {};
          const proc = Bun.spawn([CLAUDE, "-p", prompt, "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", MODEL, ...flags(config), ...TOOL, ...(session ? ["--resume", session] : [])], { cwd: CWD, env: ENV, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
          pid = proc.pid;
          await within((async () => {
            for await (const l of lines(proc.stdout)) {
              const e = json(l);
              session ||= e.session_id ?? "";
              mark(turn, info, e, from);
            }
          })(), 90_000, "print");
          return lag(turn, stampOf(prompt));
        },
        // No process stays between two turns.
        rss: () => (pid && rssOf(pid)) || 0,
        close: async () => {},
      };
    },
  },
  stream: {
    configs: ["bare", "real"],
    async open(config) {
      const info: Info = {};
      const proc = Bun.spawn([CLAUDE, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", MODEL, ...flags(config), ...TOOL], { cwd: CWD, env: ENV, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
      let turn: Turn = {};
      let from = 0;
      let end = () => {};
      void (async () => {
        for await (const l of lines(proc.stdout)) {
          const e = json(l);
          mark(turn, info, e, from);
          if (e.type === "result") end();
        }
      })();
      return {
        info,
        async send(prompt, start) {
          [turn, from] = [{}, start];
          const done = new Promise<void>((r) => (end = r));
          proc.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: prompt }] } })}\n`);
          proc.stdin.flush();
          await within(done, 90_000, "stream");
          return lag(turn, stampOf(prompt));
        },
        rss: () => rssOf(proc.pid),
        async close() {
          proc.stdin.end();
          proc.kill();
        },
      };
    },
  },
  sdk: {
    configs: ["bare", "real"],
    async open(config) {
      const info: Info = {};
      const waiting: ((m: IteratorResult<any>) => void)[] = [];
      const queued: any[] = [];
      const input: AsyncIterable<any> = { [Symbol.asyncIterator]: () => ({ next: () => (queued.length ? Promise.resolve({ value: queued.shift(), done: false }) : new Promise((r) => waiting.push(r))) }) };
      const push = (m: unknown) => (waiting.length ? waiting.shift()!({ value: m, done: false }) : queued.push(m));
      let pid = 0;
      const q = query({
        prompt: input,
        options: {
          cwd: CWD, model: MODEL, env: ENV, pathToClaudeCodeExecutable: CLAUDE, includePartialMessages: true, allowedTools: ["Bash"],
          settingSources: config === "bare" ? [] : ["user", "project", "local"],
          ...(config === "bare" && { mcpServers: {}, strictMcpConfig: true }),
          // The SDK starts Claude Code itself: this keeps its process ID for the memory.
          spawnClaudeCodeProcess: (o: any) => {
            const child = spawn(o.command, o.args, { cwd: o.cwd, env: o.env, stdio: ["pipe", "pipe", "ignore"], signal: o.signal });
            pid = child.pid ?? 0;
            return child as any;
          },
        } as any,
      });
      let turn: Turn = {};
      let from = 0;
      let end = () => {};
      void (async () => {
        for await (const m of q) {
          mark(turn, info, m as Record<string, any>, from);
          if ((m as any).type === "result") end();
        }
      })().catch(() => end());
      return {
        info,
        async send(prompt, start) {
          [turn, from] = [{}, start];
          const done = new Promise<void>((r) => (end = r));
          push({ type: "user", message: { role: "user", content: prompt }, parent_tool_use_id: null, session_id: "" });
          await within(done, 90_000, "sdk");
          // What the SDK gives as data where the terminal has a panel: the MCP servers and the commands.
          if (info.mcpStatusMs === undefined) {
            const t = now();
            const servers = await q.mcpServerStatus().catch(() => undefined);
            Object.assign(info, { mcpStatusMs: Math.round(now() - t), mcpServers: servers?.length, commands: (await q.supportedCommands().catch(() => []))?.length });
          }
          return lag(turn, stampOf(prompt));
        },
        rss: () => rssOf(pid),
        async close() {
          waiting.shift()?.({ value: undefined, done: true });
          await q.interrupt().catch(() => {});
          (q as any).close?.();
        },
      };
    },
  },
  acp: {
    // The adapter takes no flag of Claude Code, so it has only the settings of the user.
    configs: ["real"],
    async open() {
      const info: Info = {};
      const proc = spawn(join(import.meta.dir, "../../node_modules/.bin/claude-agent-acp"), [], { cwd: CWD, env: { ...ENV, ANTHROPIC_MODEL: MODEL, CLAUDE_CODE_EXECUTABLE: CLAUDE }, stdio: ["pipe", "pipe", "ignore"] });
      let turn: Turn = {};
      let from = 0;
      const conn = new acp.ClientSideConnection(
        () => ({
          async sessionUpdate({ update }) {
            const u = update as Record<string, any>;
            if (u.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") turn.firstToken ??= Math.round(now() - from);
            if (u.sessionUpdate === "tool_call") turn.toolSeen ??= Date.now();
          },
          async requestPermission(p) {
            const yes = p.options.find((o) => o.kind === "allow_once" || o.kind === "allow_always") ?? p.options[0];
            return { outcome: { outcome: "selected", optionId: yes.optionId } };
          },
        }),
        acp.ndJsonStream(Writable.toWeb(proc.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(proc.stdout!) as unknown as ReadableStream<Uint8Array>),
      );
      const init = await conn.initialize({ protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} });
      Object.assign(info, { version: `adapter ${(init as any).agentInfo?.version ?? "?"}` });
      const { sessionId } = await conn.newSession({ cwd: CWD, mcpServers: [] });
      return {
        info,
        async send(prompt, start) {
          [turn, from] = [{}, start];
          const r = (await within(conn.prompt({ sessionId, prompt: [{ type: "text", text: prompt }] }), 90_000, "acp")) as Record<string, any>;
          turn.done = Math.round(now() - from);
          turn.usage = usageOf(r.usage && { input_tokens: r.usage.inputTokens, cache_creation_input_tokens: r.usage.cachedWriteTokens, cache_read_input_tokens: r.usage.cachedReadTokens, output_tokens: r.usage.outputTokens });
          return lag(turn, stampOf(prompt));
        },
        rss: () => rssOf(proc.pid),
        async close() {
          proc.kill();
        },
      };
    },
  },
  pty: {
    configs: ["bare", "real"],
    async open(config) {
      const info: Info = {};
      const session = crypto.randomUUID();
      const file = join(PROJECT, `${session}.jsonl`);
      const t = terminal([CLAUDE, "--model", MODEL, "--session-id", session, "--no-chrome", ...flags(config), ...TOOL]);
      return {
        info,
        async send(prompt, from) {
          const skip = count(file);
          await t.type(prompt);
          const turn = lag(await within(follow(file, skip, from), 90_000, "pty"), stampOf(prompt));
          info.version ??= versionOf(file);
          return turn;
        },
        rss: () => rssOf(t.proc.pid),
        async close() {
          t.stop();
        },
      };
    },
  },
};

type Sample = { route: string; config: Config; round: number; cold?: Turn; warm?: Turn; tool?: Turn; rss?: number; info?: Info; error?: string };
const samples: Sample[] = existsSync(OUT) && process.argv.includes("--more") ? JSON.parse(readFileSync(OUT, "utf8")).samples : [];
const names = arg("routes", Object.keys(ROUTES).join(",")).split(",");
const configs = arg("configs", "bare,real").split(",") as Config[];
for (let round = 0; round < N; round++) {
  // Another order in each round, so that no route always runs first, and the cache of the model is fair.
  const order = names.flatMap((route) => configs.filter((c) => ROUTES[route].configs.includes(c)).map((config) => ({ route, config }))).sort(() => Math.random() - 0.5);
  for (const { route, config } of order) {
    const s: Sample = { route, config, round };
    let session: Session | undefined;
    try {
      const from = now();
      session = await within(ROUTES[route].open(config, from), 60_000, `${route} open`);
      s.cold = await session.send(COLD, from);
      // A person sends the next message some time after the answer: a session is busy for about 2 seconds after it.
      await sleep(3000);
      s.warm = await session.send(WARM, now());
      await sleep(3000);
      s.rss = session.rss();
      s.tool = await session.send(toolPrompt(join(CWD, `stamp-${route}-${config}-${round}`)), now());
      s.info = session.info;
    } catch (e) {
      s.error = (e as Error).message;
    }
    await session?.close().catch(() => {});
    samples.push(s);
    console.log(`${round} ${route}/${config}: ${s.error ?? `cold ${s.cold?.firstToken ?? "-"}/${s.cold?.firstMessage ?? "-"}/${s.cold?.done} warm ${s.warm?.firstToken ?? "-"}/${s.warm?.firstMessage ?? "-"}/${s.warm?.done} tool ${s.tool?.done} lag ${s.tool?.toolLag} rss ${s.rss}`}`);
    writeFileSync(OUT, JSON.stringify({ claude: CLAUDE.replace(HOME, "~"), model: MODEL, at: new Date().toISOString(), samples }, null, 1));
  }
}
process.exit(0);
