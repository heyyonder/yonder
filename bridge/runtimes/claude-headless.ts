// An experiment (docs/experiments/claude-engines.md): two more ways to run Claude Code, as rows of the CLIs, so that an
// agent of Yonder can run on each one and the routes can be measured side by side. Claude Code itself stays on
// `claude --bg` (claude.ts and main.ts). Both rows run the Claude Code of the user, with the sign-in of that program:
// Yonder holds no token and shows no sign-in of claude.ai.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { acpParse, claudeStream, type Cli, HOME, type Mode, run } from "./common";

const account = async (bin: string) => {
  try {
    return JSON.parse((await run([bin, "auth", "status"])).out).loggedIn ? "Claude plan" : undefined;
  } catch {
    return undefined;
  }
};
const MODES: Partial<Record<Mode, { name: string; args: string[] }>> = {
  bypassPermissions: { name: "Bypass permissions", args: ["--dangerously-skip-permissions"] },
  auto: { name: "Auto", args: ["--permission-mode", "auto"] },
  acceptEdits: { name: "Accept edits", args: ["--permission-mode", "acceptEdits"] },
  plan: { name: "Plan", args: ["--permission-mode", "plan"] },
};
const shared = {
  bins: ["claude"],
  version: /Claude Code/,
  install: "curl -fsSL https://claude.ai/install.sh | bash",
  login: ["auth", "login"],
  account,
  modes: MODES,
  efforts: { low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" },
  models: async () => ["fable", "opus", "sonnet", "haiku"],
  skills: (cwd: string) => [join(cwd, ".claude/skills"), join(HOME, ".claude/skills")],
  terminal: (session: string) => ["--resume", session],
};

// `claude -p` with stream JSON: one process for each turn, as the rows of Cursor and Copilot. The session continues
// with --resume. A turn has no person to ask, so each mode is the flag of Claude Code for it.
export const claudePrint: Cli = {
  ...shared,
  id: "claudeprint",
  name: "Claude Code (one process for each turn)",
  spoken: true,
  mcpRun: true,
  args: (t) => [
    "-p", t.prompt, "--output-format", "stream-json", "--verbose",
    "--mcp-config", JSON.stringify({ mcpServers: { yonder: { type: "http", url: t.mcp } } }),
    ...MODES[t.mode]!.args,
    ...(t.model ? ["--model", t.model] : []),
    ...(t.effort ? ["--effort", t.effort] : []),
    ...(t.spoken ? ["--append-system-prompt", t.spoken] : []),
    ...(t.session ? ["--resume", t.session] : []),
  ],
  parse: claudeStream,
};

// The ACP adapter of Claude Code, which holds the Claude Agent SDK, in the ACP host of Yonder: one process for each
// agent that stays between the turns. CLAUDE_CODE_EXECUTABLE makes the adapter run the Claude Code of the user, not
// the copy that comes with the SDK.
export const claudeAcp: Cli = {
  ...shared,
  id: "claudeacp",
  name: "Claude Code (ACP)",
  spoken: false,
  mcpRun: true,
  acp: {
    modes: { bypassPermissions: "bypassPermissions", auto: "auto", acceptEdits: "acceptEdits", plan: "plan" },
    start(bin, t) {
      const local = join(import.meta.dir, "../../node_modules/.bin/claude-agent-acp");
      return { argv: existsSync(local) ? [local] : ["npx", "-y", "@agentclientprotocol/claude-agent-acp@0.113.0"], env: { CLAUDE_CODE_EXECUTABLE: bin }, model: t.model, effort: t.effort };
    },
  },
  parse: acpParse,
};
