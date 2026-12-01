# Experiment: the ways to run Claude Code

This is an experiment on the branch `experiment/claude-engines`. It is not a part of Yonder, and the branch does not
merge as it is. It asks one question: is another way to run Claude Code better for Yonder than `claude --bg`?

## The routes

Each route runs the Claude Code of the user, with the sign-in of that program. No route holds a token.

| Route | How it runs Claude Code | Who uses it |
|---|---|---|
| `bg` | `claude --bg`. The next message is `claude stop`, then `claude --bg --resume`. The program reads the transcript file. | Yonder today |
| `bg-type` | `claude --bg`. The next message is typed into the live session through `claude attach`. | Yonder today, for a message to a running agent |
| `print` | `claude -p` with stream JSON. One process for each turn, and `--resume` for the next one. | The rows of Cursor and Copilot in Yonder |
| `stream` | One `claude -p` with stream JSON on its input and its output. The process stays for the session. | What the Agent SDK does inside |
| `sdk` | The Claude Agent SDK, with the installed Claude Code as its program. | T3 Code |
| `acp` | The ACP adapter of Claude Code, which holds the Agent SDK, as an ACP agent. | Zed, and each ACP client |
| `pty` | The interactive Claude Code in a terminal that nobody sees, with the keys typed and the transcript read. | herdr, and the cards of Yonder |

## The decision rule

This rule was written before the first result.

Yonder keeps `claude --bg` unless another route does both of these:

1. **It is faster where a user feels it.** With the settings of a real user, the median time from a second message
   to the first text that the program can show is 1 second or more under that of `bg`.
2. **It keeps what Yonder depends on.** The agent survives a restart of the bridge. A phone can approve a tool call.
   The skills, the plugins and the hooks of the user load. A profile with its own config folder works. The turn draws
   on the limits of the plan, not on usage credits.

A route that wins on 1 and fails on 2 does not replace `bg`. Its fast part can still go into `bg`, when that part
alone keeps each item of 2.

A route that uses 20% or more input tokens for the same turn loses, also when it is faster.

## The method

`bridge/bench/engines.ts` runs each route with the same prompts, the same Claude Code, the same model (Haiku) and the
same environment. One run is three turns in one session:

- **cold**: a new session, and "Reply with the single word: ok".
- **warm**: 3 seconds later, "Reply with the single word: yes".
- **tool**: 3 seconds later, one Bash call that writes the time into a file, then one word.

Each turn gives the time from the send to the first piece of text (only a route with a stream has it), to the first
whole message, and to the end of the turn. The tool turn gives the time between the start of the tool and the moment
the program sees the call. The run also gives the memory of the processes of the idle session, and the tokens of each
turn.

Each round runs the routes in another order. `bare` has no MCP server and no settings, so it measures the route
alone. `real` has the settings of the user: the hooks, the plugins and the MCP servers.

## The results

Claude Code 2.1.333, Haiku 5.5, macOS, on one computer, on 1 December 2026. Each time is in ms: the median, then the
fastest and the slowest run. All 102 runs ended with no failure. The files with each run are in `docs/experiments/data/`.

### The route alone (`bare`), 10 runs of each

| Route | Runs | Failed | New session: first text | Second message: first text | Second message: end | Tool turn: end | Tool call seen after its start | Memory when idle (MB) |
|---|---|---|---|---|---|---|---|---|
| `bg` | 10 | 0 | 2153 (1786 to 2251) | 4410 (3046 to 5680) | 4410 (3046 to 5680) | 6477 (5066 to 8064) | 120 (110 to 130) | 359 (351 to 380) |
| `bg-type` | 10 | 0 | 2084 (2057 to 2323) | 3131 (1878 to 3457) | 3131 (1878 to 3457) | 5845 (5368 to 6508) | 117 (109 to 130) | 360 (350 to 372) |
| `print` | 10 | 0 | 1699 (1467 to 2335) | 1709 (1474 to 1873) | 1722 (1486 to 1889) | 4166 (3668 to 4565) | -1607 (-1701 to -1471) | 0 (0 to 0) |
| `stream` | 10 | 0 | 1721 (1436 to 2070) | 1020 (970 to 1154) | 1030 (979 to 1163) | 3509 (3302 to 5613) | -1741 (-3820 to -1590) | 312 (274 to 322) |
| `sdk` | 10 | 0 | 1753 (1499 to 1829) | 1055 (970 to 1650) | 1066 (982 to 1657) | 3405 (3251 to 4050) | -1631 (-1779 to -1560) | 319 (276 to 322) |
| `pty` | 10 | 0 | 2003 (1891 to 2485) | 1523 (1473 to 2271) | 1523 (1473 to 2271) | 3767 (3639 to 4128) | 122 (109 to 192) | 366 (363 to 372) |

| Route | Input tokens, new session | Of those, written to the cache | Input tokens, second message | Of those, written to the cache | Transcript line after its stamp, second message |
|---|---|---|---|---|---|
| `bg` | 34625 (34623 to 34627) | 10144 (10142 to 10146) | 34665 (34663 to 36849) | 6208 (6208 to 8390) | 1505 (130 to 2105) |
| `bg-type` | 34626 (34623 to 36621) | 10145 (10142 to 10184) | 34666 (34663 to 36823) | 6208 (6208 to 6370) | 1574 (116 to 1870) |
| `print` | 19691 (19624 to 19731) | 0 (0 to 4413) | 19771 (19731 to 19815) | 0 (0 to 4604) | none |
| `stream` | 19693 (19626 to 19733) | 0 (0 to 4881) | 19753 (19733 to 19817) | 0 (0 to 4604) | none |
| `sdk` | 16417 (16350 to 16417) | 0 (0 to 4413) | 16457 (16457 to 16541) | 0 (0 to 4604) | none |
| `pty` | 35606 (34950 to 37679) | 5860 (5854 to 9910) | 37826 (34990 to 37831) | 8077 (5974 to 8082) | 139 (130 to 161) |

| Route | Claude Code | Sign-in | Limit that the turn counts on | Usage credits | Tools | MCP servers |
|---|---|---|---|---|---|---|
| `bg` | 2.1.333 | not given | not given | not given | not given | not given |
| `bg-type` | 2.1.333 | not given | not given | not given | not given | not given |
| `print` | 2.1.333 | the plan (no API key) | seven_day | no | 25 | 0 |
| `stream` | 2.1.333 | the plan (no API key) | seven_day | no | 25 | 0 |
| `sdk` | 2.1.333 | the plan (no API key) | seven_day | no | 25 | 0 |
| `pty` | 2.1.333 | not given | not given | not given | not given | not given |

The SDK gave the status of 0 MCP servers in 3 ms, and a list of 56 commands.

### With the settings of the user (`real`), 6 runs of each

| Route | Runs | Failed | New session: first text | Second message: first text | Second message: end | Tool turn: end | Tool call seen after its start | Memory when idle (MB) |
|---|---|---|---|---|---|---|---|---|
| `bg` | 6 | 0 | 4014 (3957 to 4325) | 4682 (2987 to 4969) | 4682 (2987 to 4969) | 8468 (7839 to 8728) | 121 (112 to 128) | 515 (504 to 524) |
| `bg-type` | 6 | 0 | 4139 (3953 to 5294) | 3537 (3310 to 4376) | 3537 (3310 to 4376) | 6788 (4880 to 7192) | 123 (109 to 128) | 537 (511 to 605) |
| `print` | 6 | 0 | 5627 (5505 to 6125) | 1829 (1672 to 2140) | 1846 (1687 to 2165) | 5116 (4834 to 5978) | -2274 (-2521 to -2001) | 0 (0 to 0) |
| `stream` | 6 | 0 | 3458 (3328 to 3808) | 1197 (1059 to 1348) | 1208 (1068 to 1364) | 4230 (3903 to 4544) | -2191 (-2315 to -1999) | 421 (406 to 444) |
| `sdk` | 6 | 0 | 3880 (3442 to 4237) | 1281 (1132 to 1616) | 1292 (1144 to 1626) | 4244 (3741 to 4340) | -2198 (-2319 to -1852) | 423 (416 to 430) |
| `acp` | 6 | 0 | 3804 (3737 to 3864) | 1318 (1065 to 2090) | 1327 (1082 to 2100) | 4496 (3946 to 4859) | -2001 (-2255 to -1725) | 542 (532 to 549) |
| `pty` | 6 | 0 | 3779 (3661 to 4176) | 1889 (1686 to 2090) | 1889 (1686 to 2090) | 5060 (4876 to 5979) | 119 (111 to 126) | 580 (555 to 592) |

| Route | Input tokens, new session | Of those, written to the cache | Input tokens, second message | Of those, written to the cache | Transcript line after its stamp, second message |
|---|---|---|---|---|---|
| `bg` | 57538 (56520 to 58319) | 31801 (30783 to 32582) | 57959 (56818 to 59599) | 25530 (23450 to 33037) | 1662 (152 to 1757) |
| `bg-type` | 57036 (56519 to 57619) | 31299 (30782 to 31882) | 68731 (68079 to 69097) | 35082 (34470 to 35447) | 1640 (1547 to 1820) |
| `print` | 51407 (48766 to 51447) | 0 (0 to 36664) | 53328 (51030 to 53368) | 15823 (0 to 33944) | none |
| `stream` | 42315 (42315 to 42863) | 11465 (0 to 27570) | 52933 (52933 to 52973) | 16768 (0 to 33547) | none |
| `sdk` | 40095 (38897 to 42922) | 23985 (0 to 27428) | 49631 (48428 to 49657) | 32917 (0 to 33547) | none |
| `acp` | 42876 (42348 to 44499) | 11735 (0 to 25073) | 52506 (52006 to 52994) | 21607 (0 to 32620) | none |
| `pty` | 55420 (55134 to 57138) | 23525 (23239 to 25243) | 67560 (66621 to 67941) | 35665 (34726 to 36046) | 140 (132 to 144) |

| Route | Claude Code | Sign-in | Limit that the turn counts on | Usage credits | Tools | MCP servers |
|---|---|---|---|---|---|---|
| `bg` | 2.1.333 | not given | not given | not given | not given | not given |
| `bg-type` | 2.1.333 | not given | not given | not given | not given | not given |
| `print` | 2.1.333 | the plan (no API key) | seven_day | no | 25 | 1 |
| `stream` | 2.1.333 | the plan (no API key) | seven_day | no | 354 | 12 |
| `sdk` | 2.1.333 | the plan (no API key) | seven_day | no | 269 | 12 |
| `acp` | adapter 0.113.0 | not given | not given | not given | not given | not given |
| `pty` | 2.1.333 | not given | not given | not given | not given | not given |

The SDK gave the status of 12 MCP servers in 2 ms, and a list of 178 commands.

How to read the columns:

- **First text** is the first piece of a stream where the route has one (`print`, `stream`, `sdk`, `acp`). `bg`,
  `bg-type` and `pty` have no stream, so it is the first whole message in the transcript file.
- **Tool call seen after its start** under 0 means that the program sees the call before the tool starts.
- **Transcript line after its stamp** is the time from the time stamp of the answer to its line in the transcript
  file. Only a route that reads the transcript has it.
- The sign-in, the limit and the tools come from the first events of a stream. `bg`, `pty` and the ACP adapter give
  none of them. `print` gave its first event before its MCP servers were up, so its count of tools is low.

### The same agent through the bridge, 5 runs of each

`bridge/bench/through-bridge.ts` starts a check bridge with the real code of Yonder, and runs one agent on each
engine: Claude Code as today, and the two rows of `bridge/runtimes/claude-headless.ts`. The time ends when
`/conversation`, which the app reads, has the answer.

The engines are not equal here. The agent of today has each option of Yonder: its tools, its plugins, its hooks for
the approvals and the compaction, and its spoken prompt. The two rows have only the tools of Yonder and, for
`claudeprint`, the spoken prompt. So the rows start lighter, which helps them.

| Engine | Second message after | Steer | New agent to its answer | Second message to its answer | The turn ends after a restart of the bridge in the middle of it |
|---|---|---|---|---|---|
| Claude Code as today | 20 s | off | 4278 (4210 to 5062) | 4825 (4541 to 4872) | yes |
| Claude Code as today | 20 s | on | 4599 (4534 to 5263) | 4920 (4709 to 5121) | yes |
| Claude Code as today | 3 s | on | 5022 (4391 to 5703) | 4948 (4821 to 5034) | yes |
| Claude Code as today, before the fix | 3 s | off | 4590 (4211 to 5396) | 14754 (13498 to 15041) | yes |
| Claude Code as today, after the fix | 3 s | off | 4162 (4103 to 6170) | 3884 (2326 to 4705) | yes |
| `claudeprint`: one `claude -p` for each turn | 3 s | off | 6740 (6343 to 11412) | 4678 (4611 to 4876) | yes |
| `claudeacp`: the ACP adapter in the ACP host | 3 s | off | 6760 (6572 to 15862) | 1568 (1282 to 1686) | yes |
| `claudeacp`: the ACP adapter in the ACP host | 20 s | on | 7529 (6729 to 33766) | 1468 (1275 to 2299) | yes |

A second message costs today's route 4.8 to 4.9 seconds: the bridge stops the session and starts it again. On
`claudeacp` the process stays, and the answer comes after 1.5 seconds.

Two of the ten new agents with Steer on gave no answer in 120 seconds. Nobody looked into them.

**The fix.** For 8 seconds after the start of a turn, the bridge keeps an agent as running, also when its turn
ended. A message in that time went the way of a message to a running agent: the bridge typed it into the live
session. It waited 8 seconds for the words "for agents" in the line under the prompt box, but Claude Code wrote
"← 5 agents" there, because other agents were open. The message then went to the queue. That is the 14.8 seconds of
the table, and each message to an agent that really ran took the same 8 seconds and then waited for the end of the
turn. The bridge now waits for the prompt box itself (pull request 75, merged). In a check with a turn that ran, the
message went in 1.2 seconds, the agent got it one time, and the turn ended. All this is only with the Steer setting
off, which is the default: with Steer on, the bridge stops the turn and types nothing.

### Three more checks

- **A phone can approve a tool call on a route with no screen.** A `PermissionRequest` hook in `--settings`, which
  is how Yonder asks the phone, ran in `claude -p`, and its "allow" let the tool run. The check was one `claude -p`,
  not the row `claudeprint`, which does not pass that hook yet.
- **`claude -p` finds the sign-in only with the home folder of the user.** With another `HOME` and the same config
  folder it said "Not logged in". So a check bridge for these routes cannot have a home folder of its own.
- **The ACP adapter runs the Claude Code of the user.** Its child process was the installed `claude` 2.1.333 with
  stream JSON on its input and its output, and with the config folder of the run. So `acp` is the route `stream`
  with a wrapper.

## What the numbers say

1. **A route with a process that stays answers a second message in 1.2 to 1.6 seconds.** `stream`, `sdk` and `acp`
   are the same engine in three wrappers, and their numbers are the same. Today's route takes 4.8 seconds through
   the bridge, because each message stops the session and starts it again.
2. **`claude -p` for each turn is not faster through the bridge.** The route alone is fast (1.8 seconds), but each
   turn starts a new process with the MCP servers of the user, and the answer came after 4.7 seconds.
3. **A new session costs about the same on each route:** 3.5 to 4.1 seconds with real settings, and 5.6 for
   `print`. The settings of the user add about 2 seconds to each route, mostly for the MCP servers.
4. **A background session writes its answer late.** The line of a second answer came 1.5 seconds after its time
   stamp. In a session in a hidden terminal (`pty`) it came after 0.14 seconds. The cause is not known. Yonder reads
   that file, so each answer after the first shows about 1.5 seconds late.
5. **A stream shows a tool call about 2 seconds before the tool starts.** The transcript shows it 0.12 seconds after
   the start.
6. **A route with no screen sends fewer tokens.** With no settings, a turn is 19,700 input tokens on `print` and
   `stream`, 16,400 on `sdk`, and 34,600 on `bg` and `pty`: the interactive Claude Code has a longer prompt. `bg`
   and `pty` also wrote 6,000 to 8,000 tokens to the cache on the second message, where the others wrote none.
7. **The turns of `print`, `stream` and `sdk` counted on the weekly limit of the plan,** with no usage credits. The
   other routes do not say which limit they count on.
8. **Memory is close.** An idle agent holds 420 MB on `stream` and `sdk`, 515 MB on `bg`, 540 MB on `acp` and 580 MB
   on `pty`, with real settings. `print` holds none between two turns.

## The decision

By the rule above, Yonder keeps `claude --bg`.

- **`claudeacp` wins on speed and fails on one item.** It is 3.3 seconds faster on a second message, which is over
  the 1 second of the rule. But the ACP host of Yonder answers each permission request itself, so a phone cannot
  approve a tool call of an ACP agent. This is the same gap for Codex and each other ACP agent today.
- **`claudeprint` does not win on speed** through the bridge: 4.7 seconds against 4.8.
- **`stream`, `sdk` and `pty` have no engine in Yonder,** so the rule cannot pass them. Each needs a process that
  holds the session while the bridge restarts. The ACP host is that process, and `claudeacp` is the same engine
  inside it.

The part that went into today's route is the fix above.

What would change the decision: a card on the phone for the permission request of an ACP agent. Then `claudeacp`
has the speed, the restart, the config folder of a profile and the settings of the user. Two items of the rule are
still not shown for it: the limit that its turns count on, which the adapter does not tell (the route `stream`, which
is the same program with the same sign-in, counted on the plan), and the plugins and the hooks of Yonder itself,
which the row does not pass yet. These are open too, and none of them was measured:

- The cards of the commands (`/mcp`, `/config`) need a session with a screen. The SDK gave the status of 12 MCP
  servers in 2 ms and a list of 178 commands, so a card for those two can come from data.
- A message to a running agent. `stream` and `sdk` take a second message in the middle of a turn. No run sent one.
- Work that runs after a turn: a shell in the background, a monitor, a wake-up. A background session keeps them.
- Anthropic paused a plan to count the Agent SDK and `claude -p` on a separate credit, in June 2026. It says that it
  will give notice before a change. `claude --bg` is the interactive Claude Code, which that plan did not touch.

## What is built on this branch

- `bridge/bench/engines.ts` and `report.ts`: the benchmark of the seven routes, and its tables.
- `bridge/bench/through-bridge.ts`: the same agent on three engines through a check bridge, with a restart.
- `bridge/runtimes/claude-headless.ts`: `claudeprint` and `claudeacp`, two rows of the CLIs. An agent starts on each,
  takes a second message, and ends its turn after a restart of the bridge. Both show in the list of the CLIs.

Not built: the plugins and the hooks of Yonder in the two rows, an engine for the Agent SDK with no ACP, the
permission card for an ACP agent, a card of a command on another route, and a message into the turn of a `stream`
session.

## Limits of the experiment

- One computer, one day, one model, and 5 to 10 runs of each route. The spread is in each cell.
- Each prompt is one word. A long answer or a long tool call was not measured.
- The benchmark ran on one account, and the bridge runs on another one, because the bridge reads the transcripts
  of the default folder of Claude Code.
- The runs through the bridge came one after the other, hours apart, and not in a mixed order. The load of the
  computer and of the model can differ between them.
- A background session takes its environment from the service of Claude Code, not from the benchmark. Only its
  config folder is sure to be the same as that of the other routes.
- Each session of Claude Code has a socket for messages from other sessions. Nobody tried it as a way to send a
  message with no stop and no terminal.
- No run sent a message into a turn of another engine, and no run measured the cost in money.
