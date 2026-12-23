
ChangeLog
=========

1.3.5 (2026-12-23)
------------------

- FEATURE [othr]: add tmux keys `l`/`L` for `sc` (Search Content), if available, in a popup/split pane

1.3.4 (2026-12-22)
------------------

- BUGFIX [othr]: no longer prune the macOS app bundle of the active Claude Code version on `install`/`update`

1.3.3 (2026-12-20)
------------------

- FEATURE [othr, docs]: add option `-D` for the debug overlay of `ansi-quantone` (toggled by `CTRL+a d`)
- UPDATE [infr]: upgrade NPM dependencies
- BUGFIX [othr]: map the prompt prefix `#5f5f5f/#f0f0f0` of newer Claude Code onto blue background
- BUGFIX [othr]: map the inline code `#4c4cee/#f0f0f0` of prompts onto a slightly lighter blue background

1.3.2 (2026-12-17)
------------------

- FEATURE: add tmux keys `p`/`P` (with `-A`) for `ase config edit` in a popup/split pane

1.2.4 (2026-12-06)
------------------

- FEATURE: enforce light theme and RGB colors (also under Tmux) when starting Claude Code
- IMPROVEMENT: replace `ansi-recolor` with `ansi-quantone` for recoloring (`-R`)

1.2.1 (2026-11-28)
------------------

- FEATURE: add tmux key `G` for LazyGit in a vertically split pane (similar to `T`)
- FEATURE: add tmux key `F` for `lf` in a vertically split pane (similar to `T`)
- FEATURE: add tmux key `S` for a shell in a vertically split pane (similar to `T`)
- FEATURE: add tmux key `O` for toggling the pane layout between vertical and horizontal splitting

1.1.15 (2026-11-27)
-------------------

- FEATURE: add tmux key `C` for a new pane with a fork of the Claude Code session of the current pane
- FEATURE: add back tmux key `f` for `lf` file browser popup (with `bat`/`timg` preview, recolored)

1.1.14 (2026-11-19)
-------------------

- BUGFIX: install/update `typescript` together with `typescript-language-server`, as the LSP needs it
- UPDATE: upgrade NPM dependencies

1.1.13 (2026-11-16)
-------------------

- BUGFIX: skip `ansi-recolor` wrapping (`-R`) in print mode (`-p`) or with non-TTY stdout

1.1.12 (2026-11-15)
-------------------

- IMPROVEMENT: map ANSI color 68 to blue in `ansi-recolor` theme for Claude Code

1.1.11 (2026-11-07)
-------------------

- FEATURE: add tmux key `i` for typing `/ase:ase-task-id ` into the current pane
- FEATURE: add tmux key `e` for typing `/ase:ase-task-edit ` into the current pane
- IMPROVEMENT: change tmux key `p` to type `/ase:ase-meta-config set agent.persona `

1.1.9 (2026-11-06)
------------------

- FEATURE: add tmux keys `t`/`T` for ASE task of pane in popup/top pane (`ase task board --task`)
- IMPROVEMENT: change tmux key binding `B` to ASE Task Board TUI in top pane and move WUI to `W`
- IMPROVEMENT: name tmux panes of keys `B`/`T` "ASE Task Board" and "ASE Task Board: Task Edit"
- IMPROVEMENT: open tmux panes of keys `B`/`T` with 60% of the window height

1.1.8 (2026-10-31)
------------------

- IMPROVEMENT: use dedicated tmux(1) socket to no interfere with regular tmux usages
- UPDATE: upgrade NPM dependencies

1.1.7 (2026-10-18)
------------------

- CLEANUP: complete changelog entries

1.1.6 (2026-10-18)
------------------

- FEATURE: add tmux key bindings `b`/`B` for ASE Task Board TUI/WUI (`ase task board`)
- IMPROVEMENT: add LazyGit custom stash command `s` which includes untracked files
- UPDATE: upgrade NPM dependencies

1.1.5 (2026-10-10)
------------------

- IMPROVEMENT: derive tmux session name as `<basedir>-<branch>` in multi-worktree setups

1.1.4 (2026-10-10)
------------------

- BUGFIX: fix popup styling under latest tmux 3.8
- UPDATE: upgrade NPM dependencies

1.1.3 (2026-10-08)
------------------

- UPDATE: adapt LazyGit configuration to latest LazyGit (diff view hunk mode, colors)
- UPDATE: upgrade NPM dependencies

1.1.2 (2026-10-03)
------------------

- IMPROVEMENT: disable claude.ai MCP servers for foreign LLM providers

1.1.1 (2026-10-03)
------------------

- BUGFIX: pass `CLAUDE_MODEL`, `CLAUDEX_FLAGS` and API keys into new tmux sessions
- BUGFIX: correctly handle session name argument of `-T` in `CLAUDEX_FLAGS` processing
- BUGFIX: fail fatally on failed Claude Code install/update commands
- CLEANUP: properly quote paths in Claude Code install/update shell commands

1.1.0 (2026-10-03)
------------------

- FEATURE: add support for OpenAI GPT models via `codex:` `CLAUDE_MODEL` and `claude-code-proxy`
- IMPROVEMENT: explicitly map Fable model for foreign LLM providers
- IMPROVEMENT: improve ordering of side panels in LazyGit
- BUGFIX: correctly pass-through `CLAUDE_MODEL` to Docker container

1.0.17 (2026-09-28)
-------------------

- IMPROVEMENT: add more color mappings to ansi-recolor configuration
- BUGFIX: fix coloring under latest Claude Code
- BUGFIX: do not break on non-interactive TTYs when determining color depth
- UPDATE: upgrade NPM dependencies

1.0.16 (2026-08-25)
-------------------

- UPDATE: upgrade to newer LazyGit configuration (diff renderers, hunk mode in staging view)

1.0.15 (2026-08-08)
-------------------

- IMPROVEMENT: support more package managers
- IMPROVEMENT: use package manager which was used to install a tool

1.0.14 (2026-08-06)
-------------------

- BUGFIX: do not use sudo if not really required

1.0.13 (2026-08-06)
-------------------

- IMPROVEMENT: pass-through --version option to Claude Code and just extend with own version information
- IMPROVEMENT: improve LazyGit configuration

1.0.12 (2026-08-02)
-------------------

- BUGFIX: allow NPM scripts for "ansi-recolor" (again)
- UPDATE: upgrade NPM dependencies

1.0.11 (2026-07-26)
-------------------

- BUGFIX: allow NPM scripts for "ansi-recolor"
- UPDATE: upgrade NPM dependencies

1.0.10 (2026-07-11)
-------------------

- IMPROVEMENT: provide statusline via `ase setup statusline`
- IMPROVEMENT: add more usage examples to README
- BUGFIX: fix `CLAUDE_MODEL` passing into tmux session

1.0.9 (2026-06-15)
------------------

- FEATURE: add support for OpenRouter-based LLM usage via `openrouter:` `CLAUDE_MODEL`
- IMPROVEMENT: support text selection in `tmux` fullscreen mode via `ansi-recolor.conf`

1.0.8 (2026-05-29)
------------------

- IMPROVEMENT: document Ollama `CLAUDE_MODEL` usage example in README
- BUGFIX: validate `CLAUDE_MODEL` and throw on invalid (non-empty) value
- UPDATE: upgrade to Node 26 (once again)
- UPDATE: upgrade NPM dependencies

1.0.7 (2026-05-22)
------------------

- IMPROVEMENT: add support for `@ase_agent_status` variable
- UPDATE: upgrade to Node 26

1.0.6 (2026-05-13)
------------------

- BUGFIX: do not assume path to Node exists inside container again

1.0.5 (2026-05-13)
------------------

- BUGFIX: fix "claudex -C install|update" by correctly passing options -s (sudo) to capsula
- BUGFIX: use "node" inside container instead of full path to Node executable
- BUGFIX: correctly pass environment to container processes
- BUGFIX: remove incorrect Capsula environment check

1.0.4 (2026-05-10)
------------------

- IMPROVEMENT: set `ASE_HEADLESS=true` when option -A/--ase and -p/--print are given

1.0.3 (2026-05-10)
------------------

- BUGFIX: ignore global -T (tmux) option if claude -p (print) option is present

1.0.2 (2026-05-10)
------------------

- IMPROVEMENT: provide a STX "publish" target for convenient release

1.0.1 (2026-05-10)
------------------

- BUGFIX: ignore flags in CLAUDEX\_FLAGS for the native Claude Code commands

1.0.0 (2026-05-10)
------------------

- IMPROVEMENT: install also ASE (@rse/ase)
- IMPROVEMENT: add "claude stats" functionality, based on CodeBurn tool
- CLEANUP: provide ASE specific Tmux config only under global option -A
- CLEANUP: refactoring for using the global options in all internal commands
- CLEANUP: update AGENTS.md file to reflect all changes to claudex.ts

0.9.24 (2026-05-10)
-------------------

- BUGFIX: further Windows workarounds related to tmux configuration
- CLEANUP: make ESLint happy
- REFACTOR: simplify `tmux.conf` patching by overwriting entries

0.9.23 (2026-05-10)
-------------------

- IMPROVEMENT: detect psmux on Windows and apply tmux.conf color fallback
- IMPROVEMENT: replace "echo $LOGNAME" with a portable variant
- BUGFIX: fix opening panes under Windows
- BUGFIX: workaround tmux statusline color issues under psmux on Windows
- BUGFIX: fix regexp use in psmux color fallback
- UPDATE: drop "--source winget" to avoid pinning to older package versions

0.9.22 (2026-05-09)
-------------------

- BUGFIX: fix building under Windows
- BUGFIX: workaround shell argument escaping and tmux argument parsing problems under Windows
- BUGFIX: fix internal script invocation
- CLEANUP: record CHANGELOG entry for previous change

0.9.21 (2026-05-09)
-------------------

- IMPROVEMENT: support CLAUDEX\_FLAGS env variable for passing default options
- IMPROVEMENT: provide convenience keystrokes including CTRL+t for task switching
- IMPROVEMENT: improve temp file cleanup approach for tmux config
- BUGFIX: ensure docker container is really running
- BUGFIX: fix typo in code
- UPDATE: align AGENTS.md with current code state
- CLEANUP: internally, use CLAUDEX\_FLAGS\_PASSTHROUGH for the option passing
- CLEANUP: always use "node claudex.js" internally for self-execution
- REFACTOR: move pruning of obsolete Claude versions to later in flow

0.9.20 (2026-05-09)
-------------------

- BUGFIX: try to workaround problems again in self-reference under Windows

0.9.19 (2026-05-09)
-------------------

- BUGFIX: try to workaround problems again in self-reference under Windows

0.9.18 (2026-05-09)
-------------------

- BUGFIX: try to workaround problems in self-reference under Windows

0.9.17 (2026-05-09)
-------------------

- BUGFIX: fix tool finding under Windows

0.9.16 (2026-05-09)
-------------------

- CLEANUP: cleanup descriptions

0.9.15 (2026-05-09)
-------------------

- FEATURE: add `-A`/`--ase` global option to make ASE features conditional
- FEATURE: add `CHANGELOG.md` file
- IMPROVEMENT: apply ANSI recoloring to `lazygit` only when global `-R` option is given
- IMPROVEMENT: apply tmux-specific settings only under option `-T`
- IMPROVEMENT: take over more useful settings from dotfiles
- IMPROVEMENT: improve portability across platforms
- UPDATE: switch license to GPL
- CLEANUP: various code cleanups

0.9.14 (2026-05-09)
-------------------

- IMPROVEMENT: allow `-T <session>` to name the session
- CLEANUP: cleanup after refactoring
- CLEANUP: ignore generated file

0.9.13 (2026-05-09)
-------------------

- IMPROVEMENT: switch to `CTRL+a s` for starting the shell and support PowerShell, too
- IMPROVEMENT: support `SHELL` env variable
- IMPROVEMENT: support `CLAUDEX_PKG` for forcing a particular package manager
- IMPROVEMENT: improve the `exec` simulation
- IMPROVEMENT: multiple improvements to install
- IMPROVEMENT: tell the agent the right commands
- IMPROVEMENT: be more robust on the execution
- IMPROVEMENT: move the key-binding to config file
- BUGFIX: fail fast for empty Ollama model
- BUGFIX: fix pruning of old versions
- BUGFIX: fallback value for session
- CLEANUP: remove obsolete information
- CLEANUP: escape strings on interpolation
- REFACTOR: major refactoring by using commander.js to make `claudex` a seamless wrapper around `claude` only

0.9.12 (2026-05-08)
-------------------

- FEATURE: add an AGENTS.md file
- IMPROVEMENT: be more portable by using `which` and `chalk` packages
- IMPROVEMENT: make more portable towards Windows support
- IMPROVEMENT: improve portability across all platforms
- IMPROVEMENT: provide also update command
- IMPROVEMENT: make some commands optional
- IMPROVEMENT: vertical alignment of imports
- IMPROVEMENT: do not skip top-level header
- IMPROVEMENT: sort variables
- IMPROVEMENT: use camel-case
- IMPROVEMENT: use helper function to reduce redundancy
- BUGFIX: fix typography
- BUGFIX: fix URL
- UPDATE: upgrade dependencies
- UPDATE: add `stx` and `eslint` infrastructure
- CLEANUP: remove old debugging aids
- CLEANUP: cleanup package description
- CLEANUP: cleanup README
- CLEANUP: various code cleanups
- CLEANUP: make ESLint happy
- CLEANUP: ignore `.ase` directory
- CLEANUP: add ignore files
- CLEANUP: remove generated file from VCS
- CLEANUP: remove `ccusage`
- CLEANUP: remove SC for now as it makes too much trouble for others as a dependency
- CLEANUP: remove SC references
- CLEANUP: move screenshots into `doc` folder
- CLEANUP: remove LF tool for now to make claudeX more portable
- CLEANUP: remove RSE reference

0.9.11 (2026-05-04)
-------------------

- IMPROVEMENT: use new coloring functionality

0.9.10 (2026-05-04)
-------------------

- IMPROVEMENT: switch to new functionality

0.9.9 (2026-05-03)
------------------

- IMPROVEMENT: switch to new `ase statusline` (where we factored out the code into)

0.9.8 (2026-05-03)
------------------

- FEATURE: add support for editing the current ASE task plan
- IMPROVEMENT: improve statuslines

0.9.7 (2026-05-03)
------------------

- FEATURE: support ASE persona
- IMPROVEMENT: adapt to recent ASE changes

0.9.6 (2026-05-02)
------------------

- IMPROVEMENT: invert the `-h`/host option to `-s`/sandbox

0.9.5 (2026-05-01)
------------------

- FEATURE: support `ase diagram` clipping
- IMPROVEMENT: support ASE color mode in `ase diagram` rendering
- IMPROVEMENT: allow hyperlinks

0.9.4 (2026-04-30)
------------------

- IMPROVEMENT: embed code of statusline into claudeX
- CLEANUP: remove `VERSION.txt` and use `package.json` now

0.9.3 (2026-04-30)
------------------

- REFACTOR: migrate from Bash to Node/TypeScript
- BUGFIX: fix version

0.9.2 (2026-04-27)
------------------

- IMPROVEMENT: improve status bar
- IMPROVEMENT: improve status line
- IMPROVEMENT: support narrow terminals (especially in tmux panes)
- IMPROVEMENT: sync with official `tmux.conf` from my dotfiles project

0.9.1 (2026-04-18)
------------------

- IMPROVEMENT: more colors for Claude Code
- CLEANUP: cleanup status lines

0.9.0 (2026-04-16)
------------------

- FEATURE: add support for Ollama models (like Qwen or Gemma)
- FEATURE: try to better support agent teams
- IMPROVEMENT: allow `-h` (host) option more consistently
- IMPROVEMENT: improve install/update commands
- IMPROVEMENT: recolor also LazyGit and LF
- IMPROVEMENT: support update and install locally, too
- IMPROVEMENT: allow mouse to be toggled and change key for window mute
- IMPROVEMENT: add more tools
- IMPROVEMENT: synchronize with my dotfiles project
- IMPROVEMENT: add screenshots
- IMPROVEMENT: improve styling
- IMPROVEMENT: add a "see also" section
- IMPROVEMENT: use small "c" for the name
- BUGFIX: fix colors
- BUGFIX: try to fix colors
- BUGFIX: fix one more color
- BUGFIX: fix color of plan
- UPDATE: add version
- CLEANUP: cleanup naming
- CLEANUP: cleanup config
- CLEANUP: reduce verbose outputs
- CLEANUP: remove trailing blank
- CLEANUP: initially place under version control

