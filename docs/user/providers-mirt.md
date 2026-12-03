# Mirt

Run tasks through the Mirt backend, the `mirtd` daemon on the server machine. Mirt is listed first, so new threads use it by default whenever mirtd is running.

## Set up Mirt

1. Start the Mirt backend on the same machine as the server: `mirtd serve` if it is installed, or `vp run start:mirtd` (after `vp run build:mirtd`) from a checkout of this repository, where it lives in `apps/mirtd`. The first start writes an API token to `~/.mirt/token`.
2. Open **Settings → Providers** and refresh **Mirt**. It turns ready once mirtd answers and reports at least one available agent (`mirtd agents` lists them).
3. If mirtd listens elsewhere or keeps its token in another file, set **Server URL** and **Token file**.

The server URL must be a loopback `http` address (`127.0.0.1`, `localhost` or `[::1]`): the token is only ever sent to this machine and never reaches your browser or phone. Remote clients still work, because they talk to the Mirt app server, which talks to mirtd.

## Models

Each available mirtd agent appears as a model, plus one entry per model the agent suggests, written `agent/model` (for example `claude-code/sonnet`). Picking the bare agent lets it use its own default model.

## Limitations

- Each thread is one Mirt session and each message starts a new Mirt task. You cannot send a follow-up while a task is running; stop it or wait.
- Steering, approvals, plan mode, rollback, forking and subagents are not available. Tasks run with the permissions configured in mirtd, so Mirt threads must use **Full access**; Mirt refuses other modes, and is unavailable when your organization's policy caps the mode below Full access.
- Replies appear when each message is complete rather than streaming word by word.
- Mirt does not generate thread titles, commit messages or pull request text; those stay with your other providers.
