
claudeX &mdash; Claude Code eXtended
====================================

This is *Dr. Ralf S. Engelschall* (RSE)'s opinionated [Claude Code](https://code.claude.com)
environment for macOS and Linux. It mainly provides a thin `claudex` (claude eXtended)
wrapper command which provides the following distinct features on top of the regular
Claude Code command:

- **Adjusted Theme**: It uses the companion tool [ansi-quantone](https://github.com/rse/ansi-quantone),
  also from RSE, to on-the-fly re-color Claude Code's terminal UI
  (enforced to run in regular light theme with RGB colors) into the RSE brown/blue
  color theme, without having to patch Claude Code (with tools like
  TweakCC, which regularly have to be updated to not fail on this task).

  *Rationale*: RSE is obsessed from "distraction free coding", which,
  for him, implies that everthing has to use his unobtrusive brown/blue
  color theme.

- **Terminal Multiplexing**: It uses the companion tool [tmux](https://github.com/tmux/tmux)
  to run Claude Code and its companion tools in an opinionated virtual
  terminal environment, with multiple screens and multiple panes on each
  screen.

  *Rationale*: Allow one to easily run multiple Claude Code sessions in
  parallel with full terminal interaction.

- **Encapsulated Runtime**: It optionally uses the companion tool
  [capsula](https://github.com/rse/capsula), also from RSE, for
  executing `claude` inside a cleverly established Docker container,
  which mimicks the host environment (filesystem layout, user/group
  name/id, etc) as close as possible.

  *Rationale*: Prevents any programs `claude` spawns from
  damaging more than the current working directory.

- **Companion Tools**: It allows you to execute (visually in a modal window on top
  of Claude Code with the help of tmux popups) the companion tools
  [LazyGit](https://github.com/jesseduffield/lazygit) (for Git version
  control) and [Bash](https://www.gnu.org/software/bash/)
  (for Shell).

  *Rationale*: The most important companion tool is LazyGit, allowing
  the easily partial backout of changes Claude Code made to source code.

Impressions
-----------

The following is a main view of the macOS Terminal with a **claudeX**
session running. Three Claude Code instances are running in separate
panes of the screen.

![screenshot](doc/screenshot-1.png)

This is with LazyGit opened on top of Claude Code in a modal window:

![screenshot](doc/screenshot-2.png)

Installation
------------

```sh
# initially
$ npm install -g @rse/claudex
$ claudex [-C/--capsula] install

# regularly
$ claudex [-C/--capsula] update
```

Usage
-----

```sh
$ claudex
    [-C|--capsula]         # execute Claude Code inside a Capsula sandbox container")
    [-T|--tmux [session]]  # wrap Claude Code in a Tmux terminal multiplexing session (optional session name)")
    [-R|--recolor]         # wrap Claude Code with ANSI recoloing for improved theming")
    [-D|--debug]           # enable the debug overlay of the ANSI recoloring (toggled by CTRL+a d)")
    [-A|--ase]             # enable ASE-specific Claude Code statusline and ASE_* environment variables")
    [...options...]        # arbitrary Claude Code options
```

```sh
#   example: run Claude Code with Gemma 4 31B MTP under local Ollama
$ CLAUDE_MODEL="ollama:/gemma4:31b-coding-mtp-bf16?context=262K" claudex -T -R -A
```

```sh
#   example: run Claude Code with Google Gemini 3.5 Flash via remote OpenRouter
$ CLAUDE_MODEL="openrouter:google/gemini-3.5-flash?context=1000000" claudex -T -R -A
```

```sh
#   example: run Claude Code with a Codex model via a local proxy
$ CLAUDE_MODEL="codex:gpt-6.1-sol[1m]" claudex -T -R -A
```

Codex mode requires `claude-code-proxy` in `$PATH` with its Codex
authentication configured. claudeX reuses a healthy proxy at
`http://127.0.0.1:18765`, or automatically starts
`claude-code-proxy serve --port 18765 --no-monitor` and waits for readiness.
The proxy stays running after Claude Code exits so other sessions can reuse it.
With `-C`, the proxy and its authentication must be available inside the container.

See Also
--------

- [Claude Code](https://code.claude.com)
- [Capsula](https://github.com/rse/capsula)
- [Tmux](https://github.com/tmux/tmux)
- [ANSI Quantone](https://github.com/rse/ansi-quantone)
- [Agentic Software Engineering (ASE)](https://github.com/rse/ase)

License
-------

Copyright &copy; 2026 [Dr. Ralf S. Engelschall](https://engelschall.com)<br/>
Licensed under [GPL 3.0](https://spdx.org/licenses/GPL-3.0-only)

