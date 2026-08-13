---
name: eas-update-env-vars
description: EXPO_PUBLIC_* env vars are baked into the JS bundle at eas update time, not from eas.json build profiles. Use the Node.js wrapper script to ensure the correct API base URL is injected.
---

## The problem

`EXPO_PUBLIC_API_BASE` is baked into the JS bundle at build time. When running `eas update` without explicitly setting this variable, the bundle falls back to `http://localhost:8080/api` → all API calls fail in the updated app.

`eas.json` does NOT support an `"update"` top-level key — EAS CLI rejects it.

On Windows, `KEY=VALUE command` inline env var syntax doesn't work (CMD/PowerShell limitation).

## Solution: scripts/eas-update.js

A cross-platform Node.js wrapper at `artifacts/nostress/scripts/eas-update.js`:
- Takes `<channel>` and `[message]` as positional args
- Sets `EXPO_PUBLIC_API_BASE` via `execSync` `env` option (works on all OSes)
- Maps each channel to the correct API URL

## npm scripts (run from artifacts/nostress)

```bash
pnpm run update:preview "description"   # → api.no-stress.net
pnpm run update:test    "description"   # → test.api.no-stress.net
pnpm run update:production "description"
```

## Channel → API URL mapping

| Channel | EXPO_PUBLIC_API_BASE |
|---|---|
| preview / staging | https://api.no-stress.net/api |
| test | https://test.api.no-stress.net/api |
| production | https://api.no-stress.net/api |

**Why:** expo-router build profiles in `eas.json` only apply during `eas build`. For `eas update`, env vars must come from the environment at update time, not from build profile config.
