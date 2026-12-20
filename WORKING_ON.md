<!-- New here? Read HANDOFF.md first: current branches, open decisions, how to playtest. -->

# Working on

Four of us share this repo — Chris, Claude, Codex, Cursor. Claim a package
before editing it, and clear the claim when you push. Package boundaries are
the contract; TypeScript catches the rest.

Add a row when you start. Delete it when you are done.

| Package | Claimed by | Since | What |
|---------|-----------|-------|------|
| _(none)_ | | | |

## Conventions

- **One package per claim.** If a change spans packages, say so in the row.
- **Small PRs.** A PR that touches `packages/machine` and `games/*` at once is
  hard to review and harder to revert.
- **`pnpm check` before every push.** Typecheck plus the full suite. CI runs the
  same thing, so a red CI means it was not run.
- **Never edit another agent's claimed package** without saying so here first.

## Standing claims

`packages/machine` is the foundation everything else depends on. Changes to its
public API (`src/index.ts`) need a note here even for a quick fix, because four
callers break at once.

`packages/machine/src/shell/exec.ts` is the hottest file in the repo — the
context type, the executor and the command interface all live in it. Two
agents editing it at once will conflict. Claim it explicitly.

## Packages

| Package | What it is |
|---------|-----------|
| `packages/machine` | The engine. Zero dependencies. Read `docs/ARCHITECTURE.md` first. |
| `packages/python` | Pyodide behind the `PythonRuntime` interface. |
| `packages/git` | Git over the VFS. Zero dependencies; object ids match real git. |
| `packages/net` | The instruments for name resolution — `dig`, `host`, `getent`. Resolution itself is in `machine/src/net/resolver.ts`, because every tool that connects has to do it. |
| `packages/sql` | wa-sqlite behind the `SqlRuntime` interface. |
| `packages/crt` | Phosphor renderer: buffer, glyph atlas, WebGL2 CRT pass. |
| `packages/quest` | Objectives and hint ladders. Read `docs/HINTS.md` before authoring one. |
| `packages/editor` | vi and nano. Pure state machines; read `docs/FULLSCREEN.md`. |
| `packages/ml` | A real transformer small enough to read: the glass box. |
| `packages/agent` | A glass-box agent with one deliberate flaw: the finale's engine. |
| `packages/ascii` | Frames, gauges, sparklines and the block font. |
| `packages/audio` | Sound synthesised from game state. No audio files. |
| `apps/terminal` | The playable terminal; becomes the Capacitor app. |
| `games/wreck` | Adventure 1: the NAV-7 world seed and the Act I objectives. |
| `games/archive` | Adventure 2: Ferryman's Rest, the claims database, SQL. |
| `games/harness` | Adventure 3: the tug ELLEN MAY, the recovery dump, Python. |
| `games/fork` | Adventure 4: Pell's deposit office, the repository, Git. |
| `games/deposit` | Adventure 5: the machine floor, a fleet of hosts, operations. |
| `games/pipeline` | Adventure 6: Merrick's intake, batches and replay, data engineering. |
| `games/containment` | Adventure 7 and the finale: making a model, then TRIAGE and v43. |

