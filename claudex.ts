#!/usr/bin/env node
/*!
**  claudeX -- Claude Code eXtended
**  Copyright (c) 2026 Dr. Ralf S. Engelschall <rse@engelschall.com>
**  Licensed under GPL 3.0 <https://spdx.org/licenses/GPL-3.0-only>
*/

import * as fs              from "node:fs"
import * as path            from "node:path"
import * as os              from "node:os"
import { spawn }            from "node:child_process"
import { execa, execaSync } from "execa"
import which                from "which"
import chalk                from "chalk"
import deepmerge            from "deepmerge"
import { Command }          from "commander"
import * as shQ             from "shell-quote"

/*  type for environment variable map  */
type Env = Record<string, string | undefined>

/*  determine our base directory (handle absolute, relative, PATH, symlinks)  */
const findBaseDir = (): string => {
    const argv1 = process.argv[1] ?? ""
    let resolved = argv1
    try {
        resolved = fs.realpathSync(argv1)
    }
    catch (_e) {
        /*  ignore  */
    }
    return path.dirname(resolved)
}
const basedir = findBaseDir()

/*  the path used for self-invocation  */
const selfPathJS = path.join(basedir, "claudex.js")

/*  helper for displaying info messages  */
const info = (msg: string): void => {
    process.stderr.write(`${chalk.blue("claudex: ")}${chalk.blue.bold("INFO:")}${chalk.blue(` ${msg}`)}\n`)
}

/*  helper for raising a fatal error  */
const fatal = (msg: string): never => {
    process.stderr.write(`${chalk.red("claudex: ")}${chalk.red.bold("ERROR:")}${chalk.red(` ${msg}`)}\n`)
    process.exit(1)
}

/*  helper to locate a tool in $PATH (cross-platform).
    On Windows, `which.sync` can fail to find App Execution Aliases
    (zero-byte reparse-point stubs under %LOCALAPPDATA%\Microsoft\WindowsApps,
    e.g. winget.exe, python.exe), because the `stat()` check inside the
    `which` package may not classify them as regular files. As a fallback
    we therefore also consult the native `where` command on Windows.  */
const findTool = (tool: string): string | null => {
    const r = which.sync(tool, { nothrow: true })
    if (r !== null)
        return r
    if (process.platform === "win32") {
        const r2 = execaSync("where", [ tool ], { reject: false, windowsHide: true })
        if ((r2.exitCode ?? 1) === 0) {
            const line = (r2.stdout ?? "").split(/\r?\n/)[0].trim()
            if (line !== "")
                return line
        }
    }
    return null
}

/*  helper to detect whether the active `tmux` is actually `psmux`
    (the Windows port). psmux does not identify itself via `tmux -V`,
    so we instead check whether we are on Windows AND a `psmux` command
    is available in $PATH. The result is cached after the first call.  */
let isPsmuxCached: boolean | null = null
const isPsmux = (): boolean => {
    if (isPsmuxCached !== null)
        return isPsmuxCached
    isPsmuxCached = process.platform === "win32" && findTool("psmux") !== null
    return isPsmuxCached
}

/*  the known package managers, in the order of their detection preference
    (on Fedora "yum" is just an alias for "dnf", hence "dnf" comes first)  */
const packageManagers: { name: string, plat: string, tool: string, key: string }[] = [
    { name: "winget", plat: "win32",  tool: "winget", key: "windows:winget" },
    { name: "choco",  plat: "win32",  tool: "choco",  key: "windows:choco"  },
    { name: "ports",  plat: "darwin", tool: "port",   key: "macos:ports"    },
    { name: "brew",   plat: "darwin", tool: "brew",   key: "macos:brew"     },
    { name: "apt",    plat: "linux",  tool: "apt",    key: "linux:apt"      },
    { name: "dnf",    plat: "linux",  tool: "dnf",    key: "linux:dnf"      },
    { name: "yum",    plat: "linux",  tool: "yum",    key: "linux:yum"      },
    { name: "zypper", plat: "linux",  tool: "zypper", key: "linux:zypper"   },
    { name: "pacman", plat: "linux",  tool: "pacman", key: "linux:pacman"   },
    { name: "apk",    plat: "linux",  tool: "apk",    key: "linux:apk"      }
]

/*  helper for detecting the platform and package manager combination  */
const detectPlatform = (): string => {
    /*  honor explicit override via CLAUDEX_PKG (e.g. "brew", "ports", "apt", ...)
        to disambiguate hosts where multiple package managers are installed  */
    const override = process.env.CLAUDEX_PKG ?? ""
    if (override !== "") {
        const entry = packageManagers.find((pm) => pm.name === override)
        if (entry === undefined)
            return fatal(`unknown CLAUDEX_PKG value "${override}" ` +
                `(allowed: ${packageManagers.map((pm) => pm.name).join(", ")})`)
        if (process.platform !== entry.plat)
            return fatal(`CLAUDEX_PKG="${override}" is not valid on platform "${process.platform}"`)
        if (findTool(entry.tool) === null)
            return fatal(`CLAUDEX_PKG="${override}" requested but tool "${entry.tool}" not found in $PATH`)
        return entry.key
    }

    /*  detect the first available package manager of the current platform  */
    const entry = packageManagers.find((pm) =>
        pm.plat === process.platform && findTool(pm.tool) !== null)
    if (entry === undefined)
        return fatal(`unsupported platform "${process.platform}" or no known package manager found`)
    return entry.key
}

/*  helper for detecting the installation prefixes of the macOS package
    managers, derived from the location of their own driver programs
    (MacPorts: <prefix>/bin/port, Homebrew: <prefix>/bin/brew).
    The result is cached after the first call.  */
let macosPrefixesCached: { key: string, prefix: string }[] | null = null
const macosPrefixes = (): { key: string, prefix: string }[] => {
    if (macosPrefixesCached !== null)
        return macosPrefixesCached
    macosPrefixesCached = []
    for (const pm of packageManagers.filter((pm) => pm.plat === "darwin")) {
        const location = findTool(pm.tool)
        if (location !== null)
            macosPrefixesCached.push({ key: pm.key, prefix: path.dirname(path.dirname(location)) })
    }
    return macosPrefixesCached
}

/*  helper for detecting the package manager which provides an already
    installed tool. On macOS, MacPorts and Homebrew can coexist and each
    tool can originate from either of them, so the responsible manager is
    determined by the installation prefix the tool resides in. On all
    other platforms the single detected package manager applies. A "null"
    result means the tool is not under control of a package manager.  */
const detectPlatformForTool = (tool: string): string | null => {
    if (process.platform !== "darwin" || (process.env.CLAUDEX_PKG ?? "") !== "")
        return detectPlatform()
    const location = findTool(tool)
    if (location === null)
        return detectPlatform()
    let target = location
    try {
        target = fs.realpathSync(location)
    }
    catch (_e) {
        /*  intentionally ignored  */
    }
    const below = (p: string, prefix: string): boolean =>
        p === prefix || p.startsWith(`${prefix}${path.sep}`)
    for (const entry of macosPrefixes())
        if (below(location, entry.prefix) || below(target, entry.prefix))
            return entry.key

    /*  the tool found in $PATH is none of the managed ones (it can be a
        manually installed program or a wrapper shadowing the managed one),
        so still check whether a package manager provides it, too  */
    for (const entry of macosPrefixes())
        if (fs.existsSync(path.join(entry.prefix, "bin", tool)))
            return entry.key
    return null
}

/*  helper to spawn a child synchronously inheriting stdio, then exit
    with its code (the closest equivalent of Bash "exec ...")  */
const execInherit = (file: string, args: string[], opts: { env?: Env } = {}): never => {
    const r = execaSync(file, args, {
        stdio:        "inherit",
        env:          opts.env,
        reject:       false,
        windowsHide:  false
    })
    process.exit(r.exitCode ?? 1)
}

/*  helper to execute a platform-specific command  */
const executeCommand = (config: { [ platform: string ]: string[] | string }, platformOverride?: string, fatalOnFailure = false) => {
    const platform = platformOverride ?? detectPlatform()
    const osName = platform.split(":")[0]
    const command = config[platform] ?? config[`${osName}:*`] ?? config["*"]
    if (command === undefined)
        fatal(`no command configured for platform "${platform}"`)
    const cmd = command instanceof Array ? command : command.split(/\s+/)
    info(`execute: $ ${cmd.join(" ")}`)
    const result = execaSync(cmd[0], cmd.slice(1), {
        stdio:        "inherit",
        env:          process.env,
        reject:       false,
        windowsHide:  false
    })
    const exitCode = result.exitCode ?? 1
    if (fatalOnFailure && exitCode !== 0)
        fatal(`failed to execute "${cmd[0]}" (exit ${exitCode})`)
    return exitCode
}

/*  helper to update an externally managed tool with exactly the package
    manager which actually provides it, instead of just the preferred one  */
const updateTool = (tool: string, config: { [ platform: string ]: string[] | string }) => {
    const platform = detectPlatformForTool(tool)
    if (platform === null) {
        info(`skip update of "${tool}" (not provided by MacPorts or Homebrew)`)
        return 0
    }
    return executeCommand(config, platform, true)
}

/*  helper to determine whether a global NPM installation requires sudo(8),
    i.e., whether the target directories of the NPM global prefix are not
    writable by us. The result is cached after the first call.  */
let npmNeedsSudoCached: boolean | null = null
const npmNeedsSudo = (): boolean => {
    if (npmNeedsSudoCached !== null)
        return npmNeedsSudoCached
    npmNeedsSudoCached = false
    if (process.platform === "win32" || (process.getuid?.() ?? 0) === 0 || findTool("sudo") === null)
        return npmNeedsSudoCached
    const r = execaSync("npm", [ "prefix", "-g" ], { reject: false })
    const prefix = (r.stdout ?? "").trim()
    if ((r.exitCode ?? 1) !== 0 || prefix === "") {
        /*  on a failed detection stay with the conservative variant  */
        npmNeedsSudoCached = true
        return npmNeedsSudoCached
    }
    npmNeedsSudoCached = ![ path.join(prefix, "lib", "node_modules"), path.join(prefix, "bin") ].every((dir) => {
        /*  fall back to the nearest already existing ancestor directory  */
        while (!fs.existsSync(dir) && path.dirname(dir) !== dir)
            dir = path.dirname(dir)
        try {
            fs.accessSync(dir, fs.constants.W_OK)
            return true
        }
        catch (_e) {
            return false
        }
    })
    return npmNeedsSudoCached
}

/*  helper to assemble a global NPM installation command  */
const npmInstallGlobal = (...args: string[]): string =>
    `${npmNeedsSudo() ? "sudo " : ""}npm install -g ${args.join(" ")}`

/*  helper to ensure a tool is available  */
const ensureTool = (tool: string | string[], options: {
    install?:  { [ platform: string ]: string[] | string },
    hint?:     string,
    optional?: boolean
} = {}): void => {
    const tools = typeof tool === "string" ? [ tool ] : tool
    for (const toolName of tools) {
        let r = findTool(toolName)
        if (r === null && options.install) {
            const rc = executeCommand(options.install)
            if (rc !== 0) {
                if (options.optional)
                    continue
                fatal(`failed to install required tool "${toolName}" (exit ${rc})` +
                    (options.hint !== undefined ? ` -- hint: ${options.hint}` : ""))
            }
            r = findTool(toolName)
        }
        if (r !== null)
            continue
        if (options.optional)
            continue
        if (options.hint !== undefined)
            fatal(`required tool "${toolName}" not found in $PATH -- hint: ${options.hint}`)
        else
            fatal(`required tool "${toolName}" not found in $PATH`)
    }
}

/*  re-invoke this same script (mirrors "$0 ..." in Bash)  */
const self = async (...args: string[]): Promise<number> => {
    const r = await execa(process.execPath, [ selfPathJS, ...args ], {
        stdio:  "inherit",
        reject: false
    })
    if ((r.exitCode ?? 1) !== 0)
        process.exit(r.exitCode ?? 1)
    return r.exitCode ?? 0
}

/*  derive the session/project name from a directory: usually its basename,
    but for a multi-worktree setup "<basedir>/<branch>/" with an "active"
    symlink in "<basedir>/" (pointing to one of the worktrees) the name is
    "<basedir>-<branch>", as the bare branch name (e.g. "master") is not unique  */
const deriveSessionName = (dir: string): string => {
    const name   = path.basename(dir)
    const parent = path.dirname(dir)
    if (name !== "" && parent !== dir) {
        try {
            if (fs.lstatSync(path.join(parent, "active")).isSymbolicLink())
                return `${path.basename(parent)}-${name}`
        }
        catch (_e) {
            /*  no "active" symlink, so no multi-worktree setup  */
        }
    }
    return name
}

/*  detect the session/project name by walking up from the current working
    directory looking for an AGENTS.md / CLAUDE.md marker; fall back to the
    basename of the current working directory  */
const detectSessionName = (): string => {
    let dir = process.cwd()
    while (true) {
        if (fs.existsSync(path.join(dir, "AGENTS.md")) || fs.existsSync(path.join(dir, "CLAUDE.md")))
            return deriveSessionName(dir)
        const parent = path.dirname(dir)
        if (parent === dir)
            break
        dir = parent
    }
    const session = deriveSessionName(process.cwd()) || "default"
    info(`no AGENTS.md/CLAUDE.md marker found; using cwd basename "${session}" as session name`)
    return session
}

/*  determine information  */
const HOME        = process.env.HOME ?? os.homedir()
const detectUser = (): string => {
    if (process.env.USER)
        return process.env.USER
    if (process.env.LOGNAME)
        return process.env.LOGNAME
    if (process.env.USERNAME)
        return process.env.USERNAME
    try {
        return os.userInfo().username
    }
    catch (_e) {
        return ""
    }
}
const USER        = detectUser()
const TERM        = process.env.TERM ?? ""
const ENVIRONMENT = process.env.ENVIRONMENT ?? ""

/*  helper: prune all but the given active Claude Code version
    (on macOS, a version can be a symbolic link to an executable
    below "bundles/<version>@<id>/claude.app/")  */
const pruneClaudeVersions = (active: string | null): void => {
    if (active === null)
        return
    const activePath = path.join(HOME, ".local/share/claude/versions", active)
    if (!fs.existsSync(activePath))
        return
    const target      = fs.realpathSync(activePath)
    const versionsDir = fs.realpathSync(path.dirname(activePath))
    const bundlesDir  = path.join(versionsDir, "bundles")
    const versions    = fs.readdirSync(versionsDir)
        .filter((f) => f !== active && f !== "bundles")
        .map((f) => path.join(versionsDir, f))
    const bundles     = !fs.existsSync(bundlesDir) ? [] : fs.readdirSync(bundlesDir)
        .map((f) => path.join(bundlesDir, f))
        .filter((f) => !target.startsWith(f + path.sep))
    for (const f of [ ...versions, ...bundles ]) {
        try {
            fs.rmSync(f, { recursive: true, force: true })
        }
        catch (_e) {
            /*  ignore removal failures (best-effort pruning)  */
        }
    }
}

/*  helper: detect the active Claude Code version via the installed binary  */
const detectActiveClaudeVersion = (binName: string): string | null => {
    try {
        const r = execaSync(path.join(HOME, ".local/bin", binName), [ "--version" ], { reject: false })
        if (r.exitCode !== 0)
            return null
        const m = /^(\S+)/.exec(r.stdout ?? "")
        if (m)
            return m[1]
    }
    catch (_e) {
        /*  binary missing or not executable  */
    }
    return null
}

/*  options for the top-level command  */
type TopOpts = {
    ase?:     boolean,
    capsula?: boolean,
    recolor?: boolean,
    debug?:   boolean,
    tmux?:    boolean | string
}

/*  the ansi-quantone options of a profile (with its debug mode on "-D")  */
const quantoneArgs = (opts: TopOpts, profile: string): string[] => [
    "-C", path.join(basedir, "ansi-quantone.yaml"),
    "-p", profile,
    ...(opts.debug ? [ "-d" ] : [])
]

/*  action: install host-side or in-container dependencies  */
const actionInstall = async (capsula: boolean): Promise<void> => {
    /*  sanity check environment  */
    if (ENVIRONMENT === "capsula")
        fatal("cannot execute \"install\" command from within Capsula environment")

    /*  ensure we are not running from the home directory
        in order to not read-write mount its ~/.local/!  */
    try {
        process.chdir(basedir)
    }
    catch (_e) {
        fatal("cannot switch to base directory")
    }

    /*  dispatch according to host/container mode  */
    if (capsula) {
        info("update Debian GNU/Linux operating system")
        await self("internal", "capsula", "-s", "sudo", "-E", "apt", "update", "-qq")
        await self("internal", "capsula", "-s", "sudo", "-E", "apt", "upgrade", "-qq", "-y")

        info("install Tmux / LazyGit / Git")
        await self("internal", "capsula", "-s", "sudo", "-E", "apt", "install", "-qq", "-y", "tmux", "lazygit", "git")

        info("install Node.js")
        await self("internal", "capsula", "-s", "sudo", "-E", "bash", "-o", "pipefail", "-c", "curl -fsSL https://deb.nodesource.com/setup_24.x | bash -")
        await self("internal", "capsula", "-s", "sudo", "-E", "apt", "install", "-qq", "-y", "nodejs")
        await self("internal", "capsula", "-s", "sudo", "-E", "apt", "install", "-qq", "-y", "binutils", "gcc", "g++", "make")

        info("install Claude Code")
        await self("internal", "capsula", "bash", "-o", "pipefail", "-c", `PATH=${shQ.quote([ path.join(HOME, ".local/bin") ])}:"$PATH"; curl -fsSL https://claude.ai/install.sh | bash`)

        info("install ANSI-Quantone")
        await self("internal", "capsula", "-s", "sudo", "-E", "npm", "install", "-y", "-g", "--allow-scripts=node-pty,tty-attr", "ansi-quantone")

        info("install TypeScript LS")
        await self("internal", "capsula", "-s", "sudo", "-E", "npm", "install", "-y", "-g", "typescript-language-server typescript")

        info("install CodeBurn")
        await self("internal", "capsula", "-s", "sudo", "-E", "npm", "install", "-y", "-g", "codeburn")

        info("install ASE")
        await self("internal", "capsula", "-s", "sudo", "-E", "npm", "install", "-y", "-g", "--allow-scripts=fsevents,node-pty", "@rse/ase")

        info("install Claude wrapper")
        await self("internal", "capsula", "-s", "sudo", "install", "-c", "-m", "755", `${basedir}/claude`, "/usr/bin/claude")

        /*  prune obsolete versions only after successful install  */
        await self("internal", "capsula", "bash", "-c",
            "VERSIONS=\"$HOME/.local/share/claude/versions\"; " +
            "[ -d \"$VERSIONS\" ] || exit 0; " +
            "ACTIVE=$(\"$HOME/.local/bin/claude\" --version 2>/dev/null | awk '{print $1; exit}'); " +
            "[ -n \"$ACTIVE\" ] || exit 0; " +
            "[ -f \"$VERSIONS/$ACTIVE\" ] || exit 0; " +
            "find \"$VERSIONS\" -mindepth 1 -maxdepth 1 ! -name \"$ACTIVE\" -exec rm -rf {} +"
        )
    }
    else {
        const platform = detectPlatform()

        info("install Tmux")
        ensureTool("tmux", {
            hint: /^windows:/.test(platform) ?
                "https://github.com/psmux/psmux/" :
                "https://github.com/tmux/tmux/",
            install: {
                "windows:winget": "winget install --accept-package-agreements --accept-source-agreements --silent -e psmux",
                "windows:choco":  "choco install -y --accept-license --no-progress psmux",
                "macos:ports":    "sudo port -N install tmux",
                "macos:brew":     "brew install tmux",
                "linux:apt":      "sudo apt install -y tmux",
                "linux:dnf":      "sudo dnf install -y tmux",
                "linux:yum":      "sudo yum install -y tmux",
                "linux:zypper":   "sudo zypper --non-interactive install tmux",
                "linux:pacman":   "sudo pacman -S --needed --noconfirm tmux",
                "linux:apk":      "sudo apk add --no-interactive tmux"
            }
        })

        info("install LazyGit")
        ensureTool("lazygit", {
            optional: true,
            hint: "https://github.com/jesseduffield/lazygit/",
            install: {
                "windows:winget": "winget install --accept-package-agreements --accept-source-agreements --silent -e --id JesseDuffield.lazygit",
                "windows:choco":  "choco install -y --accept-license --no-progress lazygit",
                "macos:ports":    "sudo port -N install lazygit",
                "macos:brew":     "brew install lazygit",
                "linux:apt":      "sudo apt install -y lazygit",
                "linux:dnf":      "sudo dnf install -y lazygit",
                "linux:yum":      "sudo yum install -y lazygit",
                "linux:zypper":   "sudo zypper --non-interactive install lazygit",
                "linux:pacman":   "sudo pacman -S --needed --noconfirm lazygit",
                "linux:apk":      "sudo apk add --no-interactive lazygit"
            }
        })

        info("install Git")
        ensureTool("git", {
            optional: true,
            hint: "https://git-scm.com",
            install: {
                "windows:winget": "winget install --accept-package-agreements --accept-source-agreements --silent -e --id Git.Git",
                "windows:choco":  "choco install -y --accept-license --no-progress git",
                "macos:ports":    "sudo port -N install git",
                "macos:brew":     "brew install git",
                "linux:apt":      "sudo apt install -y git",
                "linux:dnf":      "sudo dnf install -y git",
                "linux:yum":      "sudo yum install -y git",
                "linux:zypper":   "sudo zypper --non-interactive install git",
                "linux:pacman":   "sudo pacman -S --needed --noconfirm git",
                "linux:apk":      "sudo apk add --no-interactive git"
            }
        })

        info("install Node.js")
        ensureTool([ "node", "npm" ], {
            hint: "https://nodejs.org",
            install: {
                "windows:winget": "winget install --accept-package-agreements --accept-source-agreements --silent -e --id OpenJS.NodeJS.LTS",
                "windows:choco":  "choco install -y --accept-license --no-progress nodejs",
                "macos:ports":    "sudo port -N install nodejs26 npm12",
                "macos:brew":     "brew install node",
                "linux:apt":      [ "bash", "-o", "pipefail", "-c", "curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash - && sudo apt install -y nodejs" ],
                "linux:dnf":      "sudo dnf install -y nodejs npm",
                "linux:yum":      "sudo yum install -y nodejs npm",
                "linux:zypper":   "sudo zypper --non-interactive install nodejs npm",
                "linux:pacman":   "sudo pacman -S --needed --noconfirm nodejs npm",
                "linux:apk":      "sudo apk add --no-interactive nodejs npm"
            }
        })

        info("install ANSI-Quantone")
        ensureTool("ansi-quantone", {
            hint: "https://github.com/rse/ansi-quantone",
            install: {
                "*": npmInstallGlobal("--allow-scripts=node-pty,tty-attr", "ansi-quantone")
            }
        })

        info("install TypeScript-Language-Server")
        ensureTool("typescript-language-server", {
            hint: "https://github.com/typescript-language-server/typescript-language-server",
            install: {
                "*": npmInstallGlobal("typescript-language-server")
            }
        })

        info("install CodeBurn")
        ensureTool("codeburn", {
            hint: "https://www.npmjs.com/package/codeburn",
            install: {
                "*": npmInstallGlobal("codeburn")
            }
        })

        info("install ASE")
        ensureTool("ase", {
            hint: "https://ase.tools",
            install: {
                "*": npmInstallGlobal("--allow-scripts=fsevents,node-pty", "@rse/ase")
            }
        })

        info("install Claude Code")
        if (process.platform !== "win32") {
            /*  run installation script  */
            ensureTool("bash", { hint: "https://www.gnu.org/software/bash/" })
            ensureTool("curl", { hint: "https://curl.se/" })
            await execa("bash", [ "-o", "pipefail", "-c", `PATH=${shQ.quote([ path.join(HOME, ".local/bin") ])}:"$PATH"; curl -fsSL https://claude.ai/install.sh | bash` ], {
                stdio: "inherit"
            })

            /*  prune obsolete versions only after successful install  */
            pruneClaudeVersions(detectActiveClaudeVersion("claude"))
        }
        else {
            if (!process.env.PSModulePath)
                fatal("on Windows the \"install\" command has to be run from within a PowerShell session")

            /*  run installation script  */
            ensureTool("powershell")
            await execa("powershell", [ "-NoProfile", "-Command", "irm https://claude.ai/install.ps1 | iex" ], {
                stdio: "inherit"
            })

            /*  prune obsolete versions only after successful install  */
            pruneClaudeVersions(detectActiveClaudeVersion("claude.exe"))
        }
    }
}

/*  action: update host-side or in-container components  */
const actionUpdate = async (capsula: boolean): Promise<void> => {
    /*  sanity check environment  */
    if (ENVIRONMENT === "capsula")
        fatal("cannot execute \"update\" command from within Capsula environment")

    /*  ensure we are not running from the home directory
        in order to not read-write mount its ~/.local/!  */
    try {
        process.chdir(basedir)
    }
    catch (_e) {
        fatal("cannot switch to base directory")
    }

    /*  dispatch according to host/container mode  */
    if (capsula) {
        info("update Debian GNU/Linux operating system")
        await self("internal", "capsula", "-s", "sudo", "apt", "update", "-qq")
        await self("internal", "capsula", "-s", "sudo", "apt", "upgrade", "-qq", "-y")

        info("update Claude Code")
        await self("internal", "capsula", "bash", "-c", `PATH=${shQ.quote([ path.join(HOME, ".local/bin") ])}:"$PATH"; ${shQ.quote([ path.join(HOME, ".local/bin/claude") ])} update`)

        info("update ANSI-Quantone")
        await self("internal", "capsula", "-s", "sudo", "-E", "npm", "install", "-y", "-g", "--allow-scripts=node-pty,tty-attr", "ansi-quantone")

        info("update TypeScript LS")
        await self("internal", "capsula", "-s", "sudo", "-E", "npm", "install", "-y", "-g", "typescript-language-server typescript")

        info("update CodeBurn")
        await self("internal", "capsula", "-s", "sudo", "-E", "npm", "install", "-y", "-g", "codeburn")

        info("update ASE")
        await self("internal", "capsula", "-s", "sudo", "-E", "npm", "install", "-y", "-g", "--allow-scripts=fsevents,node-pty", "@rse/ase")

        info("update Claude wrapper")
        await self("internal", "capsula", "-s", "sudo", "install", "-c", "-m", "755", `${basedir}/claude`, "/usr/bin/claude")
    }
    else {
        info("update Tmux")
        updateTool("tmux", {
            "windows:winget": "winget upgrade --accept-package-agreements --accept-source-agreements --silent -e psmux",
            "windows:choco":  "choco upgrade -y --accept-license --no-progress psmux",
            "macos:ports":    "sudo port -N upgrade tmux",
            "macos:brew":     "brew upgrade tmux",
            "linux:apt":      "sudo apt install --only-upgrade -y tmux",
            "linux:dnf":      "sudo dnf upgrade -y tmux",
            "linux:yum":      "sudo yum update -y tmux",
            "linux:zypper":   "sudo zypper --non-interactive update tmux",
            "linux:pacman":   "sudo pacman -S --noconfirm tmux",
            "linux:apk":      "sudo apk upgrade --no-interactive tmux"
        })

        info("update LazyGit")
        updateTool("lazygit", {
            "windows:winget": "winget upgrade --accept-package-agreements --accept-source-agreements --silent -e --id JesseDuffield.lazygit",
            "windows:choco":  "choco upgrade -y --accept-license --no-progress lazygit",
            "macos:ports":    "sudo port -N upgrade lazygit",
            "macos:brew":     "brew upgrade lazygit",
            "linux:apt":      "sudo apt install --only-upgrade -y lazygit",
            "linux:dnf":      "sudo dnf upgrade -y lazygit",
            "linux:yum":      "sudo yum update -y lazygit",
            "linux:zypper":   "sudo zypper --non-interactive update lazygit",
            "linux:pacman":   "sudo pacman -S --noconfirm lazygit",
            "linux:apk":      "sudo apk upgrade --no-interactive lazygit"
        })

        info("update Git")
        updateTool("git", {
            "windows:winget": "winget upgrade --accept-package-agreements --accept-source-agreements --silent -e --id Git.Git --source winget",
            "windows:choco":  "choco upgrade -y --accept-license --no-progress git",
            "macos:ports":    "sudo port -N upgrade git",
            "macos:brew":     "brew upgrade git",
            "linux:apt":      "sudo apt install --only-upgrade -y git",
            "linux:dnf":      "sudo dnf upgrade -y git",
            "linux:yum":      "sudo yum update -y git",
            "linux:zypper":   "sudo zypper --non-interactive update git",
            "linux:pacman":   "sudo pacman -S --noconfirm git",
            "linux:apk":      "sudo apk upgrade --no-interactive git"
        })

        info("update Node.js")
        updateTool("node", {
            "windows:winget": "winget upgrade --accept-package-agreements --accept-source-agreements --silent -e --id OpenJS.NodeJS.LTS",
            "windows:choco":  "choco upgrade -y --accept-license --no-progress nodejs",
            "macos:ports":    "sudo port -N upgrade nodejs26 npm12",
            "macos:brew":     "brew upgrade node",
            "linux:apt":      "sudo apt install --only-upgrade -y nodejs",
            "linux:dnf":      "sudo dnf upgrade -y nodejs npm",
            "linux:yum":      "sudo yum update -y nodejs npm",
            "linux:zypper":   "sudo zypper --non-interactive update nodejs npm",
            "linux:pacman":   "sudo pacman -S --noconfirm nodejs npm",
            "linux:apk":      "sudo apk upgrade --no-interactive nodejs npm"
        })

        info("update ANSI-Quantone")
        executeCommand({
            "*": npmInstallGlobal("--allow-scripts=node-pty,tty-attr", "ansi-quantone")
        }, undefined, true)

        info("update TypeScript-Language-Server")
        executeCommand({
            "*": npmInstallGlobal("typescript-language-server typescript")
        }, undefined, true)

        info("update CodeBurn")
        executeCommand({
            "*": npmInstallGlobal("codeburn")
        }, undefined, true)

        info("update ASE")
        executeCommand({
            "*": npmInstallGlobal("--allow-scripts=fsevents,node-pty", "@rse/ase")
        }, undefined, true)

        info("update Claude Code")
        if (process.platform !== "win32") {
            ensureTool("bash")
            await execa("bash", [ "-c", `PATH=${shQ.quote([ path.join(HOME, ".local/bin") ])}:"$PATH"; ${shQ.quote([ path.join(HOME, ".local/bin/claude") ])} update` ], {
                stdio: "inherit"
            })

            /*  prune obsolete versions only after successful update  */
            pruneClaudeVersions(detectActiveClaudeVersion("claude"))
        }
        else {
            if (!process.env.PSModulePath)
                fatal("on Windows the \"update\" command has to be run from within a PowerShell session")
            ensureTool("powershell")
            await execa("powershell", [ "-NoProfile", "-Command", "claude update" ], {
                stdio: "inherit"
            })

            /*  prune obsolete versions only after successful update  */
            pruneClaudeVersions(detectActiveClaudeVersion("claude.exe"))
        }
    }
}

/*  action: internal "tmux" -- spawn tmux with our generated configuration.
    The tmux.conf bind-keys for new claude panes invoke "claudex" (which is
    expected to be in $PATH); the parent invocation's pass-through flags
    (e.g. "-R") are propagated to those panes via the CLAUDEX_FLAGS env var
    (set by actionDefault when entering tmux mode), which the env-merge in
    main() picks up.  */
const actionInternalTmux = (opts: TopOpts, args: string[]): never => {
    ensureTool("tmux")
    let conf = fs.readFileSync(path.join(basedir, "tmux.conf"), "utf8")
    if (opts.ase) {
        /*  ASE-specific bind-keys (only when "-A" is in effect)  */
        conf +=
            "bind-key q display-popup -E -w 95% -h 95% -T \"─◀#[reverse] ⧉ Task Edit (ase task edit) #[noreverse]▶\" claudex internal ase-task-edit\n" +
            "bind-key Q split-window -c \"#{pane_current_path}\" -v -f -b -l 60% \"claudex internal ase-task-edit\" \\; select-pane -T \"ASE Task Edit\"\n" +
            "bind-key b display-popup -E -w 95% -h 95% -T \"─◀#[reverse] ⧉ Task Board (ase task board) #[noreverse]▶\" claudex internal ase-task-board\n" +
            "bind-key B split-window -c \"#{pane_current_path}\" -v -f -b -l 60% \"claudex internal ase-task-board\" \\; select-pane -T \"ASE Task Board\"\n" +
            "bind-key h display-popup -E -w 95% -h 95% -T \"─◀#[reverse] ⧉ Man Pages (ase man) #[noreverse]▶\" claudex internal ase-man\n" +
            "bind-key H split-window -c \"#{pane_current_path}\" -v -f -b -l 60% \"claudex internal ase-man\" \\; select-pane -T \"ASE Man Pages\"\n" +
            "bind-key p display-popup -E -w 95% -h 95% -T \"─◀#[reverse] ⧉ Config Edit (ase config edit) #[noreverse]▶\" claudex internal ase-config-edit\n" +
            "bind-key P split-window -c \"#{pane_current_path}\" -v -f -b -l 60% \"claudex internal ase-config-edit\" \\; select-pane -T \"ASE Config Edit\"\n" +
            "bind-key W run-shell -b \"claudex internal ase-task-board --web\"\n" +
            "bind-key t display-popup -E -w 95% -h 95% -T \"─◀#[reverse] ⧉ Task View (ase task board --task) #[noreverse]▶\" claudex internal ase-task-view\n" +
            "bind-key T split-window -c \"#{pane_current_path}\" -v -f -b -l 60% \"claudex internal ase-task-view --last\" \\; select-pane -T \"ASE Task Board: Task Edit\"\n" +
            "bind-key i send-keys \"/ase:ase-task-id \"\n" +
            "bind-key e send-keys \"/ase:ase-task-edit \"\n"
    }
    if (process.platform !== "win32" && findTool("sc") !== null) {
        /*  "Search Content" bind-keys (only when "sc" is available, but never
            on Windows, where "sc" is the Service Control command)  */
        conf +=
            "bind-key l display-popup -E -w 95% -h 95% -T \"─◀#[reverse] ⧉ Search Content (sc) #[noreverse]▶\" sc\n" +
            "bind-key L split-window -c \"#{pane_current_path}\" -v -f -b -l 60% \"sc\" \\; select-pane -T \"Search Content (sc)\"\n"
    }
    if (isPsmux()) {
        /*  psmux does not honor the reverse ANSI sequence in at least the statusline
            and not some expansions in the pane border format  */
        conf +=
            "set-option -g status-style                 bg=black,fg=color15\n" +
            "set-option -g status-left                  \" claudeX #[bg=blue,fg=color15] ※ @USER@ #[bg=black,fg=color15] #{?session_attached,#[bg=red,fg=color15] ⚑ #{session_name} #[bg=black,fg=color15],}\"\n" +
            "set-option -g window-status-current-style  bg=red,fg=color15\n" +
            "set-option -g window-status-bell-style     bg=blue,fg=color15\n" +
            "set-option -g window-status-activity-style bg=blue,fg=color15\n" +
            "set-option -g message-style                bg=blue,fg=color15\n" +
            "set-hook   -g -u pane-exited\n" +
            "set-hook   -g -u after-split-window\n" +
            "bind-key g display-popup -E -w 95% -h 95% -T \"─◀( ⧉ Version Control (lazygit) )▶\" claudex internal lazygit\n" +
            "bind-key f display-popup -E -w 95% -h 95% -T \"─◀( ⧉ File Browser (lf) )▶\"         claudex internal lf\n" +
            "bind-key s display-popup -E -w 95% -h 95% -T \"─◀( ⧉ Shell )▶\"                     claudex internal shell\n" +
            (opts.ase ?
                "bind-key q display-popup -E -w 95% -h 95% -T \"─◀( ⧉ Task Edit (ase task edit) )▶\" claudex internal ase-task-edit\n" +
                "bind-key b display-popup -E -w 95% -h 95% -T \"─◀( ⧉ Task Board (ase task board) )▶\" claudex internal ase-task-board\n" +
                "bind-key t display-popup -E -w 95% -h 95% -T \"─◀( ⧉ Task View (ase task board --task) )▶\" claudex internal ase-task-view\n" +
                "bind-key p display-popup -E -w 95% -h 95% -T \"─◀( ⧉ Config Edit (ase config edit) )▶\" claudex internal ase-config-edit\n" : "")
    }
    /*  propagate model-selection environment variables into the tmux
        server's global environment, so that they survive into every pane
        (tmux does not carry arbitrary variables across the client/server
        boundary -- only those listed in "update-environment" -- hence the
        externally set CLAUDE_MODEL/OPENROUTER_API_KEY would otherwise be
        lost before actionDefault reads them)  */
    for (const name of [ "CLAUDE_MODEL", "OPENROUTER_API_KEY" ]) {
        const val = process.env[name]
        if (val !== undefined && val !== "")
            conf += `set-environment -g ${name} ${shQ.quote([ val ])}\n`
    }
    conf = conf.replace(/@USER@/g, USER)
    const confFile = path.join(os.tmpdir(), `claudex-tmux-${process.pid}.conf`)
    fs.writeFileSync(confFile, conf, { mode: 0o600, flag: "wx" })
    /*  ensure the temp config is removed on normal exit AND on signal-driven
        termination (SIGINT/SIGTERM); SIGKILL and process panics remain
        uncoverable. tmux.conf is read once at startup and not re-read via
        source-file, so early removal is safe.  */
    const cleanup = (): void => {
        try { fs.unlinkSync(confFile) }
        catch (_e) { /*  ignore  */ }
    }
    process.on("exit",    cleanup)
    process.on("SIGINT",  () => { cleanup(); process.exit(130) })
    process.on("SIGTERM", () => { cleanup(); process.exit(143) })

    /*  pass each new Unix session its own invocation environment  */
    if (!isPsmux() && args[0] === "new-session")
        for (const name of [ "CLAUDEX_FLAGS", "CLAUDEX_INTERNAL_EXEC", "CLAUDE_MODEL", "OPENROUTER_API_KEY" ])
            args.splice(1, 0, "-e", `${name}=${process.env[name] ?? ""}`)

    /*  use a dedicated server socket on Unix, so our configuration neither
        leaks into nor gets shadowed by the user's regular tmux server  */
    const r = execaSync("tmux", [
        ...(!isPsmux() ? [ "-L", "claudex" ] : []),
        "-f", confFile,
        ...args
    ], {
        stdio:        "inherit",
        reject:       false,
        windowsHide:  false
    })
    cleanup()
    return process.exit(r.exitCode ?? 1)
}

/*  action: internal "shell" -- spawn an interactive login shell  */
const actionInternalShell = (_opts: TopOpts, args: string[]): never => {
    if (process.platform === "win32") {
        const shell = process.env.SHELL ?? process.env.ComSpec ?? "powershell"
        const name = path.basename(shell).toLowerCase().replace(/\.exe$/, "")
        if (name === "powershell" || name === "pwsh") {
            ensureTool(name)
            return execInherit(name, [ "-NoLogo", "-NoProfile", ...args ])
        }
        else {
            ensureTool(shell)
            return execInherit(shell, args)
        }
    }
    else {
        const shell = process.env.SHELL ?? "bash"
        ensureTool(shell)
        return execInherit(shell, [ "-l", ...args ])
    }
}

/*  action: internal "ase-task-edit" -- edit the ASE task associated with the current tmux pane  */
const actionInternalAseTaskEdit = async (_opts: TopOpts): Promise<void> => {
    ensureTool("ase")
    const r1 = execaSync("tmux", [ "display-message", "-p", "#{@ase_task_id}" ], { reject: false })
    const tid = (r1.stdout ?? "").trim()
    if (tid !== "")
        execInherit("ase", [ "task", "edit", tid ])
    else {
        process.stderr.write("no ASE task id known for this pane yet\n")
        await new Promise((resolve) => setTimeout(resolve, 2000))
    }
}

/*  action: internal "ase-task-board" -- show the ASE task board (keeping errors visible briefly);
    with "--web" it runs via tmux "run-shell", so stdout (the URL) is suppressed to avoid tmux view mode  */
const actionInternalAseTaskBoard = async (_opts: TopOpts, args: string[]): Promise<void> => {
    ensureTool("ase")
    const web = args.includes("--web")
    const r = execaSync("ase", [ "task", "board", ...args ], {
        stdio:        web ? [ "ignore", "ignore", "inherit" ] : "inherit",
        reject:       false,
        windowsHide:  false
    })
    if (!web && (r.exitCode ?? 1) !== 0)
        await new Promise((resolve) => setTimeout(resolve, 2000))
}

/*  action: internal "ase-task-view" -- show the ASE task associated with the current tmux pane in the task board;
    with "--last" it runs in a freshly split pane, so the task is taken from the previously active pane  */
const actionInternalAseTaskView = async (opts: TopOpts, args: string[]): Promise<void> => {
    const target = args.includes("--last") ? [ "-t", "{last}" ] : []
    const r1 = execaSync("tmux", [ "display-message", "-p", ...target, "#{@ase_task_id}" ], { reject: false })
    const tid = (r1.stdout ?? "").trim()
    if (tid !== "")
        await actionInternalAseTaskBoard(opts, [ "--task", tid ])
    else {
        process.stderr.write("no ASE task id known for this pane yet\n")
        await new Promise((resolve) => setTimeout(resolve, 2000))
    }
}

/*  action: internal "ase-man" -- show the ASE man pages  */
const actionInternalAseMan = async (opts: TopOpts, args: string[]): Promise<void> => {
    const r = execaSync("ase", [ "man" ], {
        stdio:        "inherit",
        reject:       false,
        windowsHide:  false
    })
    if ((r.exitCode ?? 1) !== 0)
        await new Promise((resolve) => setTimeout(resolve, 2000))
}

/*  action: internal "ase-config-edit" -- edit the ASE configuration interactively  */
const actionInternalAseConfigEdit = async (_opts: TopOpts): Promise<void> => {
    ensureTool("ase")
    const r = execaSync("ase", [ "config", "edit" ], {
        stdio:        "inherit",
        reject:       false,
        windowsHide:  false
    })
    if ((r.exitCode ?? 1) !== 0)
        await new Promise((resolve) => setTimeout(resolve, 2000))
}

/*  action: internal "claude-session" -- Claude Code "SessionStart" hook,
    recording the session id of the current tmux pane as the pane option "@claudex_session_id"  */
const actionInternalClaudeSession = async (_opts: TopOpts): Promise<void> => {
    let input = ""
    for await (const chunk of process.stdin)
        input += String(chunk)
    let sid = ""
    try {
        sid = (JSON.parse(input) as { session_id?: string }).session_id ?? ""
    }
    catch (_e) {
        /*  ignore  */
    }
    const pane = process.env.TMUX_PANE ?? ""
    if (/^[0-9a-zA-Z-]+$/.test(sid))
        execaSync("tmux", [ "set-option", "-p", ...(pane !== "" ? [ "-t", pane ] : []), "@claudex_session_id", sid ], { reject: false })
}

/*  action: internal "claude-fork" -- run Claude Code in a freshly split pane
    with a fork of the Claude Code session of the previously active pane  */
const actionInternalClaudeFork = async (_opts: TopOpts): Promise<void> => {
    const r1 = execaSync("tmux", [ "display-message", "-p", "-t", "{last}", "#{@claudex_session_id}" ], { reject: false })
    const sid = (r1.stdout ?? "").trim()
    if (sid !== "")
        execInherit(process.execPath, [ selfPathJS, "--fork-session", "--resume", sid ])
    else {
        process.stderr.write("no Claude Code session id known for previous pane\n")
        await new Promise((resolve) => setTimeout(resolve, 2000))
    }
}

/*  action: internal "lf" -- spawn lf (optionally recolored)  */
const actionInternalLF = (opts: TopOpts, args: string[]): never => {
    ensureTool("bat")
    ensureTool("lf")
    const env: Env = { ...process.env, TERM: "xterm-color" }

    /*  pass the absolute previewer path, double-quoted and escaped for lf's command parser  */
    const previewer = path.join(basedir, "lf-preview").replace(/[\\"]/g, "\\$&")
    const lfArgs = [
        "-config",  path.join(basedir, "lf.conf"),
        "-command", `set previewer "${previewer}"`,
        ...args
    ]
    if (opts.recolor) {
        ensureTool("ansi-quantone")
        return execInherit("ansi-quantone", [
            ...quantoneArgs(opts, "lf"),
            "--", "lf", ...lfArgs
        ], { env })
    }
    return execInherit("lf", lfArgs, { env })
}

/*  action: internal "lazygit" -- spawn lazygit (optionally recolored)  */
const actionInternalLazygit = (opts: TopOpts, args: string[]): never => {
    ensureTool("git")
    ensureTool("lazygit")
    const env: Env = { ...process.env, TERM: "xterm-color" }
    if (opts.recolor) {
        ensureTool("ansi-quantone")
        return execInherit("ansi-quantone", [
            ...quantoneArgs(opts, "lazygit"),
            "--", "lazygit", "-ucf", path.join(basedir, "lazygit.yaml"),
            ...args
        ], { env })
    }
    return execInherit("lazygit", [
        "-ucf", path.join(basedir, "lazygit.yaml"),
        ...args
    ], { env })
}

/*  action: internal "capsula" -- enter/start a Capsula container with the curated env-var/dotfile setup  */
const actionInternalCapsula = (_opts: TopOpts, args: string[]): never => {
    /*  sanity check environment  */
    ensureTool("capsula")
    if (ENVIRONMENT === "capsula")
        fatal("cannot execute \"internal capsula\" command from within Capsula environment")

    /*  define list of environment variables  */
    const envs = [ "TERM", "HOME" ]
    const envOpts: string[] = [ "-e", "!" ]
    for (const e of envs)
        envOpts.push("-e", e)
    if (process.env.OPENROUTER_API_KEY !== undefined)
        envOpts.push("-e", "OPENROUTER_API_KEY")

    /*  find list of dot-files (relative to $HOME)  */
    const dotfiles = [
        ".inputrc",
        ".dotfiles/inputrc",
        ".bash_login",
        ".bash_logout",
        ".bashrc",
        ".dotfiles/bashrc",
        ".ssh/authorized_keys",
        ".ssh/known_hosts!",
        ".ssh/config",
        ".dotfiles/sshconfig",
        ".vimrc",
        ".dotfiles/vimrc",
        ".vim",
        ".tmux.conf",
        ".dotfiles/tmux.conf",
        ".gitconfig",
        ".dotfiles/gitconfig",
        ".npmrc",
        ".npm!",
        ".cache!",
        ".claude!",
        ".claude.json!"
    ]
    const dotfileOpts: string[] = [ "-m", "!" ]
    for (const dotfile of dotfiles) {
        const p = dotfile.endsWith("!") ? dotfile.slice(0, -1) : dotfile
        if (fs.existsSync(path.join(HOME, p)))
            dotfileOpts.push("-m", dotfile)
    }

    /*  find all sensitive ".env" files from current working
        directory up to root directory for hiding  */
    const nullOpts: string[] = [ "-n", "!" ]
    let dir = process.cwd()
    while (true) {
        const envFile = path.join(dir, ".env")
        if (fs.existsSync(envFile) && fs.statSync(envFile).isFile())
            nullOpts.push("-n", envFile)
        const parent = path.dirname(dir)
        if (parent === dir)
            break
        dir = parent
    }

    /*  execute  */
    return execInherit("capsula", [
        "-c", "claude",
        "-t", "debian",
        "-P", "linux/arm64",
        ...envOpts,
        ...dotfileOpts,
        ...nullOpts,
        "-p", "!",
        "-e", `CLAUDE_MODEL=${process.env.CLAUDE_MODEL ?? ""}`,
        "-e", `CLAUDEX=${basedir}`,
        "-b", basedir,
        ...args
    ])
}

/*  action: internal "exec" -- execute a command supplied via the
    $CLAUDEX_INTERNAL_EXEC environment variable. The variable value is split
    into argv via shell-quote (honoring '..' and ".." quoting, no shell
    expansion of operators), and then the resulting command is run with stdio
    inherited. This indirection exists to work around platforms (notably
    Windows tmux) that mishandle quoting when a command is passed via "tmux
    new-session" as multiple trailing argv items: we instead pass the whole
    command as a single env-var value.  */
const actionInternalExec = (_opts: TopOpts): never => {
    const cmdline = process.env.CLAUDEX_INTERNAL_EXEC ?? ""
    if (cmdline === "")
        fatal("CLAUDEX_INTERNAL_EXEC environment variable is empty or unset")
    const parsed = shQ.parse(cmdline)
    const argv: string[] = []
    for (const tok of parsed) {
        if (typeof tok === "string")
            argv.push(tok)
        else
            fatal("CLAUDEX_INTERNAL_EXEC contains unsupported shell construct (operators, globs, or env-var expansion are not allowed)")
    }
    if (argv.length === 0)
        fatal("CLAUDEX_INTERNAL_EXEC contains no command to execute")
    const [ file, ...rest ] = argv
    return execInherit(file, rest)
}

/*  action: "stats" -- show Claude Code usage statistics via codeburn  */
const actionStats = async (args: string[]): Promise<never> => {
    ensureTool("codeburn", { hint: "run \"claudex install\" or \"claudex update\" first" })
    return execInherit("codeburn", [ "report", "--provider", "claude", "--period", "30days", ...args ])
}

/*  action: internal sub-dispatch (tmux, shell, ase-task-edit, ase-task-board, ase-task-view,
    ase-man, ase-config-edit, claude-session, claude-fork, lazygit, lf, capsula, exec)  */
const actionInternal = async (opts: TopOpts, args: string[]): Promise<void> => {
    const util = args[0]
    const rest = args.slice(1)
    switch (util) {
        case "tmux":            return actionInternalTmux(opts, rest)
        case "shell":           return actionInternalShell(opts, rest)
        case "ase-task-edit":   return actionInternalAseTaskEdit(opts)
        case "ase-task-board":  return actionInternalAseTaskBoard(opts, rest)
        case "ase-task-view":   return actionInternalAseTaskView(opts, rest)
        case "ase-man":         return actionInternalAseMan(opts, rest)
        case "ase-config-edit": return actionInternalAseConfigEdit(opts)
        case "claude-session":  return actionInternalClaudeSession(opts)
        case "claude-fork":     return actionInternalClaudeFork(opts)
        case "lazygit":         return actionInternalLazygit(opts, rest)
        case "lf":              return actionInternalLF(opts, rest)
        case "capsula":         return actionInternalCapsula(opts, rest)
        case "exec":            return actionInternalExec(opts)
        default:
            fatal(`invalid internal command "${util ?? ""}"`)
    }
}

/*  action: top-level command -- run "claude"  */
const actionDefault = async (opts: TopOpts, args: string[]): Promise<never> => {
    /*  build the inner self-invocation flag list. Pass-through "-R"/"-D"/"-A" only,
        as "-C" and "-T" are consumed at the outer layer to avoid recursion.  */
    const innerFlags: string[] = []
    if (opts.recolor)
        innerFlags.push("-R")
    if (opts.debug)
        innerFlags.push("-D")
    if (opts.ase)
        innerFlags.push("-A")

    /*  branch: tmux mode (with or without capsula)  */
    if (opts.tmux) {
        /*  determine session name (from "-T <name>" option value, or auto-detected)  */
        let session: string
        if (typeof opts.tmux === "string" && opts.tmux !== "")
            session = opts.tmux
        else
            session = detectSessionName()

        /*  build the in-pane self-invocation  */
        const inPane = shQ.quote([ "node" /* process.execPath is not valid inside container! */, selfPathJS, ...innerFlags, ...args ])

        /*  propagate the chosen pass-through flags to subsequent in-pane
            "claudex" invocations via the CLAUDEX_FLAGS env var (honored by
            the env-merge in main())  */
        const claudexFlags = innerFlags.join(" ")

        /*  dispatch according to global options  */
        if (opts.capsula) {
            /*  enter/start container, then run tmux inside it  */
            ensureTool("docker")
            const container = `capsula-${USER}-debian-claude-${session}`
            const inspect = execaSync("docker", [ "inspect", "-f", "{{.State.Running}}", container ], { reject: false })
            if (inspect.exitCode === 0) {
                /*  start the container if it exists but is not running  */
                if (inspect.stdout.trim() !== "true")
                    execaSync("docker", [ "start", container ], { reject: false, stdio: "ignore" })

                /*  enter already running container and run tmux  */
                return execInherit("docker", [
                    "exec", "-i", ...(process.stdin.isTTY ? [ "-t" ] : []),
                    "-w", process.cwd(),
                    "-e", `CLAUDE_MODEL=${process.env.CLAUDE_MODEL ?? ""}`,
                    ...(process.env.OPENROUTER_API_KEY !== undefined ? [ "-e", "OPENROUTER_API_KEY" ] : []),
                    container,
                    "bash", "-c",
                    `TERM=${shQ.quote([ TERM ])} ` +
                    `HOME=${shQ.quote([ HOME ])} ` +
                    `CLAUDEX_FLAGS=${shQ.quote([ claudexFlags ])} ` +
                    `CLAUDEX_INTERNAL_EXEC=${shQ.quote([ inPane ])} ` +
                    `sudo -E -u ${shQ.quote([ USER ])} ` +
                    `${shQ.quote([ "node" /* process.execPath is not valid inside container! */, selfPathJS ])} ` +
                    `${opts.ase ? "-A " : ""}internal tmux new-session -A -s ${shQ.quote([ session ])} ` +
                    `-n claude ${shQ.quote([ "claudex internal exec" ])}`
                ])
            }
            else {
                /*  start a new container and run tmux  */
                return execInherit(process.execPath, [
                    selfPathJS, "internal", "capsula",
                    "-e", `CLAUDEX_FLAGS=${claudexFlags}`,
                    "-e", `CLAUDEX_INTERNAL_EXEC=${inPane}`,
                    "-C", container, "node" /* process.execPath is not valid inside container! */, selfPathJS,
                    ...(opts.ase ? [ "-A" ] : []), "internal", "tmux",
                    "new-session", "-A", "-s", session, "-n", "claude",
                    "claudex", "internal", "exec"
                ])
            }
        }
        else {
            /*  enter/start plain tmux  */
            return execInherit(process.execPath, [
                selfPathJS,
                ...(opts.ase ? [ "-A" ] : []), "internal", "tmux",
                "new-session", "-A", "-s", session, "-n", "claude",
                "claudex", "internal", "exec"
            ], {
                env: {
                    CLAUDEX_FLAGS: claudexFlags,
                    CLAUDEX_INTERNAL_EXEC: inPane
                }
            })
        }
    }

    /*  branch: capsula-only mode  */
    if (opts.capsula) {
        if (ENVIRONMENT === "capsula")
            fatal("cannot execute capsula mode from within Capsula environment")
        ensureTool("docker")
        const session = detectSessionName()
        const container = `capsula-${USER}-debian-claude-${session}`
        const inspect = execaSync("docker", [ "inspect", "-f", "{{.State.Running}}", container ], { reject: false })
        const passthru = [ ...innerFlags, ...args ]
        if (inspect.exitCode === 0) {
            /*  start the container if it exists but is not running  */
            if (inspect.stdout.trim() !== "true")
                execaSync("docker", [ "start", container ], { reject: false, stdio: "ignore" })

            /*  enter already running container and run claude (single-quote shell-escape)  */
            return execInherit("docker", [
                "exec", "-i", ...(process.stdin.isTTY ? [ "-t" ] : []),
                "-w", process.cwd(),
                "-e", `CLAUDE_MODEL=${process.env.CLAUDE_MODEL ?? ""}`,
                ...(process.env.OPENROUTER_API_KEY !== undefined ? [ "-e", "OPENROUTER_API_KEY" ] : []),
                container,
                "bash", "-c",
                `TERM=${shQ.quote([ TERM ])} ` +
                `HOME=${shQ.quote([ HOME ])} ` +
                `sudo -E -u ${shQ.quote([ USER ])} ` +
                `${shQ.quote([ "node" /* process.execPath is not valid inside container! */, selfPathJS ])} ` +
                `${shQ.quote(passthru)}`
            ])
        }
        else {
            /*  start a new container and run claude  */
            return execInherit(process.execPath, [
                selfPathJS,
                "internal", "capsula", "-C", container,
                "node" /* process.execPath is not valid inside container! */, selfPathJS,
                ...passthru
            ], { env: process.env })
        }
    }

    /*  branch: plain claude -- execute Claude Code, optionally
        wrapped with ansi-quantone when "-R" was given (but never in
        non-interactive print mode or with a non-TTY stdout, as recoloring
        through a PTY would merge stdout/stderr and break piped output)  */
    const recolor = opts.recolor === true
        && process.stdout.isTTY === true
        && !args.includes("-p") && !args.includes("--print")
    if (recolor)
        ensureTool("ansi-quantone")
    process.env.PATH = `${path.join(HOME, ".local/bin")}${path.delimiter}${process.env.PATH ?? ""}`
    ensureTool("claude")
    const env: Env = { ...process.env }

    /*  enforce RGB colors, as Claude Code clamps to 256 colors under tmux otherwise
        (and the RGB-based source colors of the ansi-quantone mappings would not match)  */
    env.CLAUDE_CODE_TMUX_TRUECOLOR = "1"

    const claudeModel = process.env.CLAUDE_MODEL ?? ""
    if (/^ollama:/.test(claudeModel)) {
        /*  parse ollama[://<host>[:<port>]]/<model>[?[context=<size>],[capabilities=<list>]]  */
        let remainder = claudeModel.slice("ollama:".length)
        let ohost = "localhost:11434"
        if (remainder.startsWith("//")) {
            remainder = remainder.slice(2)
            const slash = remainder.indexOf("/")
            if (slash >= 0) {
                ohost = remainder.slice(0, slash)
                remainder = remainder.slice(slash + 1)
            }
            else {
                ohost = remainder
                remainder = ""
            }
        }
        else if (remainder.startsWith("/"))
            remainder = remainder.slice(1)
        const qIdx = remainder.indexOf("?")
        const model = qIdx >= 0 ? remainder.slice(0, qIdx) : remainder
        if (model === "")
            fatal("invalid CLAUDE_MODEL: missing model name in " +
                `"${claudeModel}" (expected: ollama:[//host[:port]]/<model>[?...])`)
        let context = "200k"
        let capabilities = ""
        if (qIdx >= 0) {
            const query = remainder.slice(qIdx + 1)
            for (const pair of query.split(",")) {
                const eq = pair.indexOf("=")
                const key = eq >= 0 ? pair.slice(0, eq) : pair
                const val = eq >= 0 ? pair.slice(eq + 1) : ""
                if (key === "context")           context      = val
                else if (key === "capabilities") capabilities = val
            }
        }

        /*  override Claude Code configuration  */
        env.ANTHROPIC_API_KEY                = ""
        env.ANTHROPIC_AUTH_TOKEN             = "ollama"
        env.ANTHROPIC_BASE_URL               = `http://${ohost}`
        env.ANTHROPIC_CUSTOM_MODEL_OPTION_SUPPORTED_CAPABILITIES = capabilities
        env.ANTHROPIC_DEFAULT_FABLE_MODEL    = model
        env.ANTHROPIC_DEFAULT_OPUS_MODEL     = model
        env.ANTHROPIC_DEFAULT_SONNET_MODEL   = model
        env.ANTHROPIC_DEFAULT_HAIKU_MODEL    = model
        env.CLAUDE_CODE_SUBAGENT_MODEL       = model
        env.CLAUDE_CODE_ATTRIBUTION_HEADER   = "0"
        env.CLAUDE_CODE_AUTO_COMPACT_WINDOW  = context
        env.DISABLE_LOGIN_COMMAND            = "1"
        env.DISABLE_LOGOUT_COMMAND           = "1"
        env.ENABLE_TOOL_SEARCH               = "auto"
        env.ENABLE_CLAUDEAI_MCP_SERVERS      = "false"
    }
    else if (/^openrouter:/.test(claudeModel)) {
        if (!process.env.OPENROUTER_API_KEY)
            fatal("CLAUDE_MODEL uses \"openrouter:\" but the OPENROUTER_API_KEY environment variable is not set")
        /*  parse openrouter:<model>[?[context=<size>],[capabilities=<list>]]  */
        const remainder = claudeModel.slice("openrouter:".length)
        const qIdx = remainder.indexOf("?")
        const model = qIdx >= 0 ? remainder.slice(0, qIdx) : remainder
        if (model === "")
            fatal("invalid CLAUDE_MODEL: missing model name in " +
                `"${claudeModel}" (expected: openrouter:<model>[?...])`)
        let context = "200k"
        let capabilities = ""
        if (qIdx >= 0) {
            const query = remainder.slice(qIdx + 1)
            for (const pair of query.split(",")) {
                const eq = pair.indexOf("=")
                const key = eq >= 0 ? pair.slice(0, eq) : pair
                const val = eq >= 0 ? pair.slice(eq + 1) : ""
                if (key === "context")           context      = val
                else if (key === "capabilities") capabilities = val
            }
        }

        /*  override Claude Code configuration  */
        env.ANTHROPIC_API_KEY                = ""
        env.ANTHROPIC_AUTH_TOKEN             = process.env.OPENROUTER_API_KEY
        env.ANTHROPIC_BASE_URL               = "https://openrouter.ai/api"
        env.ANTHROPIC_CUSTOM_MODEL_OPTION_SUPPORTED_CAPABILITIES = capabilities
        env.ANTHROPIC_DEFAULT_FABLE_MODEL    = model
        env.ANTHROPIC_DEFAULT_OPUS_MODEL     = model
        env.ANTHROPIC_DEFAULT_SONNET_MODEL   = model
        env.ANTHROPIC_DEFAULT_HAIKU_MODEL    = model
        env.CLAUDE_CODE_SUBAGENT_MODEL       = model
        env.CLAUDE_CODE_ATTRIBUTION_HEADER   = "0"
        env.CLAUDE_CODE_AUTO_COMPACT_WINDOW  = context
        env.DISABLE_LOGIN_COMMAND            = "1"
        env.DISABLE_LOGOUT_COMMAND           = "1"
        env.ENABLE_TOOL_SEARCH               = "auto"
        env.ENABLE_CLAUDEAI_MCP_SERVERS      = "false"
    }
    else if (/^codex:/.test(claudeModel)) {
        const model = claudeModel.slice("codex:".length)
        if (model.trim() === "")
            fatal("invalid CLAUDE_MODEL: missing model name in " +
                `"${claudeModel}" (expected: codex:<model>)`)

        /*  reuse a healthy proxy or start a persistent detached server  */
        const baseURL = "http://127.0.0.1:18765"
        const deadline = Date.now() + 10000
        let proxy: ReturnType<typeof spawn> | undefined
        let proxyError = ""
        while (true) {
            try {
                const response = await fetch(`${baseURL}/healthz`, { signal: AbortSignal.timeout(500) })
                await response.body?.cancel()
                if (response.ok)
                    break
            }
            catch (_e) {
                /*  not ready yet  */
            }
            if (proxy === undefined) {
                ensureTool("claude-code-proxy", { hint: "install claude-code-proxy and configure its Codex authentication first" })
                proxy = spawn("claude-code-proxy", [ "serve", "--port", "18765", "--no-monitor" ], {
                    detached:    true,
                    stdio:       "ignore",
                    windowsHide: true
                })
                proxy.on("error", (err: Error) => { proxyError = err.message })
                proxy.unref()
            }
            else if (proxyError !== "" || proxy.exitCode !== null || proxy.signalCode !== null)
                fatal("failed to start claude-code-proxy" +
                    (proxyError !== "" ? `: ${proxyError}` : ` (exit ${proxy.exitCode ?? proxy.signalCode})`) +
                    " -- run \"claude-code-proxy serve --port 18765 --no-monitor\" for details")
            if (Date.now() >= deadline) {
                proxy.kill()
                fatal(`claude-code-proxy did not become ready at ${baseURL} within 10 seconds`)
            }
            await new Promise((resolve) => setTimeout(resolve, 100))
        }

        /*  override Claude Code configuration as in the claude-codex wrapper  */
        env.ANTHROPIC_BASE_URL                         = baseURL
        env.ANTHROPIC_API_KEY                          = ""
        env.ANTHROPIC_AUTH_TOKEN                       = "unused"
        env.ANTHROPIC_DEFAULT_MODEL                    = model
        env.ANTHROPIC_DEFAULT_FABLE_MODEL              = "gpt-6-astra[1m]"
        env.ANTHROPIC_DEFAULT_OPUS_MODEL               = "gpt-6.1-sol[1m]"
        env.ANTHROPIC_DEFAULT_SONNET_MODEL             = "gpt-6-luna[1m]"
        env.ANTHROPIC_DEFAULT_HAIKU_MODEL              = "gpt-6-luna[1m]"
        env.CLAUDE_CODE_SUBAGENT_MODEL                 = "inherit"
        env.CLAUDE_CODE_AUTO_COMPACT_WINDOW            = "272000"
        env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC   = "1"
        env.CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK  = "1"
        env.DISABLE_LOGIN_COMMAND                      = "1"
        env.DISABLE_LOGOUT_COMMAND                     = "1"
        env.ENABLE_TOOL_SEARCH                         = "auto"
        env.ENABLE_CLAUDEAI_MCP_SERVERS                = "false"
    }
    else if (claudeModel !== "")
        fatal(`invalid CLAUDE_MODEL "${claudeModel}" ` +
            "(supports only: \"ollama[://<host>[:<port>]]/<model>[?[context=<size>],[capabilities=<list>]]\", " +
            "\"openrouter:<model>[?[context=<size>],[capabilities=<list>]]\" and \"codex:<model>\")")

    /*  override ASE configuration (for its diagram rendering)  */
    if (opts.ase) {
        if (env.ASE_TERM_WIDTH === undefined) {
            let width = 0
            if (process.stdout.isTTY) {
                const cols = process.stdout.columns
                if (typeof cols === "number" && cols > 0)
                    width = cols
            }
            env.ASE_TERM_WIDTH = `${width}`
        }
        if (env.ASE_TERM_COLORS === undefined) {
            let colorMode = "none"
            const depth = process.stdout.isTTY ? process.stdout.getColorDepth() : 1
            if (depth >= 8)
                colorMode = "ansi256"
            else if (depth >= 4)
                colorMode = "ansi16"
            env.ASE_TERM_COLORS = colorMode
        }
        if (args.includes("-p") || args.includes("--print"))
            env.ASE_HEADLESS = "true"
    }

    /*  determine Claude Code settings  */
    let claudeSettings = {
        "theme": "light",
        "env": {
            "DISABLE_TELEMETRY":       "1",
            "DISABLE_AUTOUPDATER":     "1",
            "DISABLE_BUG_COMMAND":     "1",
            "DISABLE_ERROR_REPORTING": "1"
        },
        "verbose": false,
        "spinnerTipsEnabled": false,
        "spinnerVerbs": {
            "mode": "replace",
            "verbs": [
                "Working",
                "Working (Just be patient)"
            ]
        }
    } as Record<string, unknown>
    if (process.env.TMUX) {
        claudeSettings = deepmerge(claudeSettings, {
            "env": {
                "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1"
            },
            "teammateMode": "tmux",
            "preferences": {
                "tmuxSplitPanes": true
            },

            /*  record the session id in the tmux pane (for forking it via tmux key "C")  */
            "hooks": {
                "SessionStart": [ {
                    "hooks": [ {
                        "type":    "command",
                        "command": shQ.quote([ process.execPath, selfPathJS, "internal", "claude-session" ])
                    } ]
                } ]
            }
        })
    }

    /*  execute "claude"  */
    const claudeBin = path.join(HOME, ".local/bin/claude")
    if (recolor) {
        return execInherit("ansi-quantone", [
            ...quantoneArgs(opts, "claude"),
            "--", claudeBin,
            "--settings", JSON.stringify(claudeSettings),
            ...args
        ], { env })
    }
    else {
        return execInherit(claudeBin, [
            "--settings", JSON.stringify(claudeSettings),
            ...args
        ], { env })
    }
}

/*  action: top-level "-h/--help"  */
const actionHelp = (): never => {
    /*  run "claude --help"  */
    process.env.PATH = `${path.join(HOME, ".local/bin")}${path.delimiter}${process.env.PATH ?? ""}`
    ensureTool("claude")
    const claudeBin = path.join(HOME, ".local/bin/claude")
    execaSync(claudeBin, [ "--help" ], { reject: false, stdio: [ "ignore", "inherit", "inherit" ] })

    /*  append our claudeX extension information  */
    process.stdout.write(
        "\n" +
        "claudeX extension options (honored before claude):\n" +
        "  -C, --capsula        execute Claude Code inside a Capsula sandbox container\n" +
        "  -T, --tmux [session] wrap Claude Code in a Tmux terminal multiplexing session (optional session name)\n" +
        "  -R, --recolor        wrap Claude Code with ANSI recoloring for improved theming\n" +
        "  -D, --debug          enable the debug overlay of the ANSI recoloring (toggled by CTRL+a d)\n" +
        "  -A, --ase          enable ASE-specific ASE_* environment variables and Tmux settings\n" +
        "\n" +
        "claudeX extension subcommands (honored before claude):\n" +
        "  install              install host-side or in-container dependencies\n" +
        "  update               update  host-side or in-container dependencies\n" +
        "  stats                show Claude Code usage statistics\n" +
        "  internal …           internal command dispatcher (internal use only)\n"
    )
    process.exit(0)
}

/*  action: top-level "-v/-V/--version"  */
const actionVersion = (): never => {
    /*  run "claude --version"  */
    process.env.PATH = `${path.join(HOME, ".local/bin")}${path.delimiter}${process.env.PATH ?? ""}`
    ensureTool("claude")
    const claudeBin = path.join(HOME, ".local/bin/claude")
    execaSync(claudeBin, [ "--version" ], { reject: false, stdio: [ "ignore", "inherit", "inherit" ] })

    /*  append our claudeX extension information  */
    const version = (JSON.parse(fs.readFileSync(path.join(basedir, "package.json"), "utf8")) as { version: string }).version
    process.stdout.write(`${version} (claudeX)\n`)
    process.exit(0)
}

/*  the main procedure -- builds and dispatches according to options and commands  */
const main = async (): Promise<void> => {
    /*  honor the external CLAUDEX_FLAGS environment variable as a way to set
        the top-level "-R"/"-C"/"-T"/"-A" flags by default. Merge env-derived
        flags with the command-line flags (env first, command-line second, so
        the user can extend or override on the command line). Skip for the
        "internal" sub-dispatch; tmux.conf bind-keys invoke plain "claudex",
        whose defaults come from CLAUDEX_FLAGS. Skip flags already present
        on argv to avoid duplicating boolean options.  */
    {
        const topArgs = process.argv.slice(2)
        const subcmd = topArgs.find((a, i) =>
            !a.startsWith("-") && (i === 0 || (topArgs[i - 1] !== "-T" && topArgs[i - 1] !== "--tmux"))) ?? ""
        const envFlags = (process.env.CLAUDEX_FLAGS ?? "").trim()
        const claudeNativeSubcmds = [
            "agents", "auth", "auto-mode", "doctor", "mcp",
            "plugin", "plugins", "project", "setup-token", "ultrareview"
        ]
        const isClaudeNative = claudeNativeSubcmds.includes(subcmd)
        if (envFlags !== "" && subcmd !== "internal" && !isClaudeNative) {
            const tokens = envFlags.split(/\s+/).filter((t) => t !== "")

            /*  provide check whether global options are present  */
            const aliases: Record<string, string> = {
                "-R": "--recolor", "--recolor": "-R",
                "-D": "--debug",   "--debug":   "-D",
                "-C": "--capsula", "--capsula": "-C",
                "-T": "--tmux",    "--tmux":    "-T",
                "-A": "--ase",     "--ase":     "-A"
            }
            const present = (tok: string): boolean => {
                if (topArgs.includes(tok))
                    return true
                const alt = aliases[tok]
                if (alt !== undefined && topArgs.includes(alt))
                    return true
                return false
            }

            /*  ignore "-T"/"--tmux" from CLAUDEX_FLAGS when claude is
                invoked with any of these options, as the corresponding
                non-interactive or session-related modes are incompatible
                with wrapping claude inside a Tmux session  */
            const noTmuxOpts = [ "-p", "--print" ]
            const skipTmux = topArgs.some((a) => noTmuxOpts.includes(a))
            const filtered: string[] = []
            for (let i = 0; i < tokens.length; i++) {
                const t = tokens[i]
                if (skipTmux && (t === "-T" || t === "--tmux")) {
                    if (i + 1 < tokens.length && !tokens[i + 1].startsWith("-"))
                        i++
                    continue
                }
                filtered.push(t)
            }

            /*  insert in front of the other arguments  */
            const toInsert: string[] = []
            for (let i = 0; i < filtered.length; i++) {
                const t = filtered[i]
                const hasSession = (t === "-T" || t === "--tmux")
                    && i + 1 < filtered.length && !filtered[i + 1].startsWith("-")
                if (!present(t)) {
                    toInsert.push(t)
                    if (hasSession)
                        toInsert.push(filtered[i + 1])
                }
                if (hasSession)
                    i++
            }
            if (toInsert.length > 0)
                process.argv.splice(2, 0, ...toInsert)
        }
    }

    /*  intercept top-level "-h/--help" and "-v/-V/--version" before commander
        grabs them, so we can pass-through to "claude" and append our extension info  */
    const topArgs = process.argv.slice(2)
    const firstNonFlag = topArgs.findIndex((a, i) =>
        !a.startsWith("-") && (i === 0 || (topArgs[i - 1] !== "-T" && topArgs[i - 1] !== "--tmux")))
    const headFlags = firstNonFlag < 0 ? topArgs : topArgs.slice(0, firstNonFlag)
    const subcmd = firstNonFlag < 0 ? "" : topArgs[firstNonFlag]
    if ((headFlags.includes("-h") || headFlags.includes("--help"))
        && subcmd !== "install" && subcmd !== "update" && subcmd !== "internal")
        actionHelp()
    if ((headFlags.includes("-v") || headFlags.includes("-V") || headFlags.includes("--version"))
        && subcmd !== "install" && subcmd !== "update" && subcmd !== "internal")
        actionVersion()

    /*  dispatch main command  */
    const program = new Command()
    program
        .name("claudex")
        .description("Claude Code eXtended")
        .enablePositionalOptions()
        .passThroughOptions()
        .allowUnknownOption()
        .helpOption(false)
        .option("-C, --capsula",        "execute Claude Code inside a Capsula sandbox container")
        .option("-T, --tmux [session]", "wrap Claude Code in a Tmux terminal multiplexing session (optional session name)")
        .option("-R, --recolor",        "wrap Claude Code with ANSI recoloring for improved theming")
        .option("-D, --debug",          "enable the debug overlay of the ANSI recoloring (toggled by CTRL+a d)")
        .option("-A, --ase",            "enable ASE-specific ASE_* environment variables and Tmux settings")
        .argument("[args...]",          "arguments passed unparsed to Claude Code")
        .action(async (args: string[], opts: TopOpts) => {
            await actionDefault(opts, args)
        })

    /*  dispatch "install" sub-command  */
    program
        .command("install")
        .description("install host-side or in-container dependencies")
        .helpOption("-h, --help", "display help for command")
        .action(async (_opts: object, cmd: Command) => {
            const capsula = cmd.parent?.opts().capsula === true
            await actionInstall(capsula)
        })

    /*  dispatch "update" sub-command  */
    program
        .command("update")
        .description("update host-side or in-container dependencies")
        .helpOption("-h, --help", "display help for command")
        .action(async (_opts: object, cmd: Command) => {
            const capsula = cmd.parent?.opts().capsula === true
            await actionUpdate(capsula)
        })

    /*  dispatch "stats" sub-command  */
    program
        .command("stats")
        .description("show Claude Code usage statistics")
        .helpOption("-h, --help", "display help for command")
        .allowUnknownOption()
        .argument("[args...]", "additional arguments passed to codeburn")
        .action(async (args: string[]) => {
            await actionStats(args)
        })

    /*  dispatch "internal" sub-command  */
    program
        .command("internal")
        .description("internal command dispatcher (tmux, shell, lazygit, lf, ase-task-edit, ase-task-board, ase-task-view, ase-man, ase-config-edit, claude-session, claude-fork, capsula)")
        .helpOption("-h, --help", "display help for command")
        .passThroughOptions()
        .allowUnknownOption()
        .argument("[args...]", "internal command name and its arguments")
        .action(async (args: string[], _opts: object, cmd: Command) => {
            const opts = (cmd.parent?.opts() ?? {}) as TopOpts
            await actionInternal(opts, args)
        })

    await program.parseAsync(process.argv)
}
main().catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err)
    fatal(msg)
})

