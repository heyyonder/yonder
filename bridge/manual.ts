// The pages of the user manual, for about_yonder (main.ts). An import `with { type: "file" }` gives the path of the
// file, and the compiled bridge of a downloaded app carries a copy, as it carries the README. So the installed app
// answers from the same pages as a copy from the source. A new page of docs/manual/ needs a line here and a row in
// docs/manual/README.md: `bun run check-docs` fails when one is missing.
import index from "../docs/manual/README.md" with { type: "file" };
import agents from "../docs/manual/agents.md" with { type: "file" };
import automation from "../docs/manual/automation.md" with { type: "file" };
import backup from "../docs/manual/backup.md" with { type: "file" };
import canvas from "../docs/manual/canvas.md" with { type: "file" };
import computers from "../docs/manual/computers.md" with { type: "file" };
import gettingStarted from "../docs/manual/getting-started.md" with { type: "file" };
import names from "../docs/manual/names.md" with { type: "file" };
import people from "../docs/manual/people.md" with { type: "file" };
import profiles from "../docs/manual/profiles.md" with { type: "file" };
import settings from "../docs/manual/settings.md" with { type: "file" };
import skills from "../docs/manual/skills.md" with { type: "file" };
import themes from "../docs/manual/themes.md" with { type: "file" };
import troubleshooting from "../docs/manual/troubleshooting.md" with { type: "file" };
import workspaces from "../docs/manual/workspaces.md" with { type: "file" };
import mcp from "../docs/mcp.md" with { type: "file" };
import voice from "../docs/voice/README.md" with { type: "file" };
import { readFileSync } from "node:fs";

// The topic of a page is the name of its file, or of its folder for a README.md: `getting-started`, `mcp`, `voice`.
const PAGES = new Map<string, string>(Object.entries({ agents, automation, backup, canvas, computers, "getting-started": gettingStarted, names, people, profiles, settings, skills, themes, troubleshooting, workspaces, mcp, voice }));

// The topics with what each one tells, from the table of docs/manual/README.md: "`agents`: Agents. Start, follow, ...".
// Each topic is in backticks, because `swap` of the voice names keeps those.
export const topics = () =>
  [...readFileSync(index, "utf8").matchAll(/^\| \[([^\]]+)\]\(([^)]+)\) \| (.+) \|$/gm)]
    .map(([, title, target, tells]) => ({ topic: target.replace(/^\.\.\//, "").replace(/(\/README)?\.md$/, ""), title, tells }))
    .filter((t) => PAGES.has(t.topic))
    .map((t) => `\`${t.topic}\`: ${t.title}. ${t.tells}`);

// The text of one page, read at each call, so that a change to a page is live at once from the source.
export const page = (topic: string) => (PAGES.has(topic) ? readFileSync(PAGES.get(topic)!, "utf8") : undefined);
