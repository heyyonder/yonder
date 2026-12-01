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

The run is not done yet.
