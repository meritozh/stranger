---
name: stranger-cli
description: Use when reading or modifying Stranger (mihomo) proxy settings, profiles, YAML overrides, routing rules, proxy nodes, live connections, logs, or 1d/3d/7d traffic stats on macOS via the local `stranger` CLI.
---

# Stranger CLI

`stranger` is a standalone, zero-server local CLI for Stranger (mihomo). It automatically outputs compact JSON when piped (or pass `--json`), and human-readable text in a TTY (`--text`).

## Core Rules for AI Agents

1. **Prefer Overrides / `rule add` over editing remote subscription Profiles**:
   - Remote subscription profiles are overwritten on subscription refresh.
   - To add a routing rule, use `stranger rule add "DOMAIN-SUFFIX,example.com,DIRECT"`.
   - For structured DNS / rule / group patches, create or update an Override with `stranger override create` / `stranger override write`.
2. **Validate before writing (and prefer stdin / `--yaml` under App Sandbox)**:
   - `stranger` runs directly through the signed `Stranger.app` executable (via symlink), so it inherits macOS App Group access cleanly without Gatekeeper or TCC prompts.
   - Because `Stranger.app` is App Sandboxed, pass YAML content via stdin (`--file -`, e.g. `cat patch.yaml | stranger override create "My Patch" --file -`) or `--yaml '...'` rather than external filesystem paths.
   - Use `--dry-run` on `settings set`, `profile write`, `override create`, `override write`, or `rule add` to validate YAML and preview merged counts before persisting.
   - Use `stranger profile preview --summary-only` to verify the merged `runtime.yaml`.
3. **Keep outputs bounded**:
   - `traffic stats`, `connections list`, `rules list`, and `logs` support `--query` and `--limit` / `--tail`. Use them instead of dumping unbounded lists.
4. **Exit codes**:
   - `0`: success
   - `1`: runtime / IO error
   - `2`: invalid arguments or YAML validation error
   - `3`: mihomo core is offline (only affects live-only commands such as `connections list` or `proxy delay`)

## Common Commands

```bash
# Status & diagnostics
stranger status --json
stranger diag
stranger toolbox ip --json
stranger toolbox dns example.com --type A --json

# Traffic statistics, anomaly alerts, live connections, and logs
stranger traffic stats --days 1 --by host --filter proxy --limit 20 --json
stranger traffic stats --days 7 --by process --limit 20 --json
stranger traffic alerts --json
stranger connections list --limit 30 --json
stranger logs --level warning --tail 50 --json

# Proxies & rules
stranger proxy list --groups-only --json
stranger proxy select PROXY "HK-01"
stranger proxy delay PROXY --group --json
stranger rule list --query google --limit 50 --json
stranger rule add "DOMAIN-SUFFIX,example.com,DIRECT"

# Read & write settings, profiles, and overrides
stranger settings get --json
stranger settings set outboundMode=rule allowLan=false --dry-run
stranger mode rule
stranger profile list --json
stranger profile show --json
stranger override list --json
stranger override show ovr_ai_routing --json
stranger override create "Custom Rules" --yaml $'prepend-rules:\n  - DOMAIN-SUFFIX,example.com,DIRECT\n' --enable
stranger reload
```

## Uninstall (Zero Residue)

Uninstall from Stranger Settings → **命令行工具（stranger CLI）** → **彻底卸载 CLI**, or run:

```bash
stranger self-uninstall --yes
```
