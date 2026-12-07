# QA Wolf Netlify Extension

The official [Netlify Extension](https://developers.netlify.com/sdk/get-started/introduction/) for [QA Wolf](https://www.qawolf.com/), built on `@netlify/sdk` v5 and `@qawolf/ci-sdk` v3.

No legacy `manifest.yml` Build Plugin boilerplate — install once on your Netlify team, configure QA Wolf natively inside the Netlify Dashboard, and automatically test every Netlify deploy with QA Wolf loops and Smart Smoke Suites.

## Features

- **Native Netlify Dashboard UI (`@netlify/sdk/ui/react`)**:
  - **Team Configuration**: Connect your QA Wolf API key once (masked on read), click **Test connection** (`/api/v0/identity`) to auto-detect your Workspace ID (or pick from organization workspaces).
  - **Site Build & Deploy Configuration**: Enable/disable QA Wolf per site (`QAWOLF_EXTENSION_ENABLED`), select target QA Wolf environments and Deploy Preview base environments from **live QA Wolf dropdowns** (`environment.find`), and view active QA Wolf loops (`loop.find`).
  - **Site Deploys**: View recent QA Wolf deployments (`deployment.find`), run counts, statuses, and direct links to QA Wolf runs inside Netlify.
- **Full Deploy Lifecycle Build Event Handlers**:
  - `onPreBuild` reports `status: "pending"` (opt-in, enabled by default)
  - `onSuccess` reports `status: "success"` once the deploy is live
  - `onError` reports `status: "failure"` if the Netlify build fails
- **Smart Smoke Suites (`changes` collection)**: Collects commits and changed file paths via `@qawolf/ci-sdk` `deployment.collectDeployChanges` (falling back to Netlify's `CACHED_COMMIT_REF` on first deploy) with automatic secret redaction.
- **Zero-config Deploy Previews & Branch Deploys**:
  - Deploy Previews automatically create per-PR ephemeral environments (`{owner}-{repo}-pr-{REVIEW_ID}`, `ephemeral: true`, with `pullRequestNumber` + `repository` metadata).
  - Branch Deploys map to the git branch name (e.g. `staging`) by default, or Netlify's `CONTEXT` if preferred.
- **Immutable Deploy URLs**: Choose between `DEPLOY_PRIME_URL` (canonical context URL) or `DEPLOY_URL` (immutable per-build URL that never shifts mid-test when a newer commit lands).
- **Monorepo & Secret Forwarding**:
  - Optional `autoService` (derives `service` from `PACKAGE_PATH` / `SITE_NAME`) and `watchPaths` filtering via `utils.git.fileMatch`.
  - Automatically forwards `QAWOLF_ENV_*` Netlify environment variables (stripping the prefix) as QA Wolf run environment overrides without exposing secrets in config files.
- **Protected Preview Preflight & Optional Bypass Edge Function**:
  - Warns loudly if the deploy URL responds with HTTP `401`/`403` before reporting.
  - Optionally injects a standalone Netlify Edge Function (`src/edge-functions/preview-bypass.ts`) verifying `QAWOLF_PREVIEW_BYPASS_SECRET` in constant time.
- **Opt-in Verdict Gating**: Defaults to fire-and-forget (`waitForVerdict: false`) so Netlify build minutes aren't consumed; enable `waitForVerdict` with live `onProgress` stage streaming, `timeout`, `onNotTested`, `onSuperseded`, and `onNeedsReview`.

## Architecture

```
extension.yaml                     # Extension manifest + UI surfaces
details.md                         # Netlify Extensions Marketplace listing
netlify.toml                       # Extension host site build & function config
src/
  index.ts                         # NetlifyExtension (onPreBuild, onSuccess, onError, addEdgeFunctions)
  schema/                          # Shared Zod v4 TeamConfig & SiteConfig schemas
  build/                           # Config resolution, Smart Smoke changes, preflight, verdict wait
  edge-functions/preview-bypass.ts # Standalone optional preview-bypass Edge Function
  server/                          # QA Wolf public v1 API client + tRPC router
  endpoints/trpc.ts                # Netlify Function tRPC entrypoint (/api/trpc)
  ui/                              # Vite + React + Netlify SDK UI surfaces
```

## Development

Requirements: Node.js 22.12+ (recommended Node 24).

```bash
npm install
npm run check   # typecheck (backend + UI), oxlint + oxfmt, Vitest suite, netlify-extension build
npm run dev     # run local Netlify Extension UI & functions dev server on port 8989
```

## Deploying & Publishing to Netlify Extensions

1. Deploy this repository to a Netlify host site (`netlify deploy --prod` or connect via Git in Netlify — `netlify.toml` runs `netlify-extension build` and publishes `.ntli/site/static` + `src/endpoints`).
2. Register the extension under slug `qawolf` in the Netlify Partner / Extensions portal pointing to the host site URL.

## Upgrading from v1 (`1.x` legacy Build Plugin)

`v2.0.0` replaces the deprecated `manifest.yml` Build Plugin and legacy QA Wolf v1 `/api/netlify/suites` endpoints with an official `@netlify/sdk` v5 Netlify Extension backed by QA Wolf's public v1 API (`deployment.reportStatus`, `deployment.waitForVerdict`, `environment.find`, `loop.find`, `deployment.find`).

## Support

Need help? Check the [QA Wolf documentation](https://docs.qawolf.com/) or email us at [hello@qawolf.com](mailto:hello@qawolf.com).
