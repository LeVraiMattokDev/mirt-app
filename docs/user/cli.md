# CLI reference (`mirt`)

The `mirt` command runs and manages Mirt servers, background services, remote access, threads, workflows, and diagnostics. Run `mirt --help` or `mirt <command> --help` for full flags.

See [Install Mirt](./install.md#command-line) for installation (`curl -fsSL https://raw.githubusercontent.com/LeVraiMattokDev/mirt-app/main/scripts/install.sh | sh`, `irm https://raw.githubusercontent.com/LeVraiMattokDev/mirt-app/main/scripts/install.ps1 | iex`, or `npx mirt@latest`).

## Running and connecting

| Command                  | Description                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `t3 [path]` / `mirt start` | Start a foreground server and open the web app (optionally in a project directory).                                              |
| `mirt serve`               | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                     |
| `mirt app [path]`          | Open a directory as a project/thread in the running desktop app.                                                                 |
| `mirt up`                  | Interactive setup for remote access (Mirt Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `mirt connect`             | Manage Mirt Connect (`mirt connect`, `status`, `login`, `logout`, `link`, `unlink`).                                                 |
| `mirt status`              | Show how other devices can reach this host (`--json`).                                                                           |
| `mirt pair`                | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                    |

## Background service and updates

| Command                       | Description                                                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mirt service`                  | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `mirt update [version]`         | Update `mirt` and the service (`--channel nightly`, `--allow-downgrade`, `--yes`).                                                                    |
| `mirt install` / `mirt uninstall` | Install or remove the `mirt` launcher and background service (keeps `~/.mirt-app/userdata`).                                                                |

## Threads, projects, and workflows

| Command       | Description                                                                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mirt thread`   | Script threads on the host (`start`, `send`, `show`, `list`; supports `--wait`, `--json`, `--worktree`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-t3-thread). |
| `mirt project`  | Manage projects on the host (e.g. `mirt project add <path> --track <folder>`).                                                                                                                                  |
| `mirt workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                        |

## Environments, auth, themes, and policy

| Command          | Description                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mirt environment` | Link or manage peer environments (`mirt environment link <addr> --pairing-code <code> --access <mode>`, `--from <file>`).                                |
| `mirt auth`        | Manage pairing codes, sessions, and Mirt Connect device approvals (`pairing create`, `session list/revoke/issue`, `connect-device list/approve/revoke`). |
| `mirt theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                    |
| `mirt policy`      | Validate, inspect, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`).              |

## Diagnostics and maintenance

| Command            | Description                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------- |
| `mirt doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`).                                       |
| `mirt browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `mirt trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `mirt triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the Mirt triage playbook.                    |
| `mirt feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
