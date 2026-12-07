# QA Wolf for Netlify

Connect Netlify to [QA Wolf](https://www.qawolf.com/) so every deploy automatically evaluates your QA Wolf loops, runs end-to-end tests against live URLs, and surfaces deployment status directly inside Netlify.

## Highlights

- **Zero-config Deploy Previews**: Automatically maps each pull/merge request preview to its own ephemeral QA Wolf environment (`{owner}-{repo}-pr-{REVIEW_ID}`) with pull request metadata.
- **Smart Smoke Suites**: Optionally collects commits and changed file paths since the last deploy so QA Wolf can pick the exact flows to run.
- **Full Deploy Lifecycle**: Report `pending` on pre-build, `success` once the deploy is live, and `failure` on build errors.
- **Immutable Deploy URLs**: Test against `DEPLOY_PRIME_URL` or pin each run to Netlify's immutable per-build `DEPLOY_URL`.
- **Native Netlify UI**: Configure your QA Wolf workspace once at the team level, pick QA Wolf environments from live dropdowns per site, view active loops, and inspect recent QA Wolf deployments inside Netlify.
- **Opt-in Verdict Gating & Preview Bypass**: Optionally wait for QA Wolf's test verdict in `onSuccess` and inject a bypass-header Edge Function for protected Deploy Previews.

## Setup

1. Install the QA Wolf extension on your Netlify team.
2. Open **Team configuration → QA Wolf** and enter your QA Wolf API key (from **Workspace Settings → API Keys**). Click **Test connection** to auto-detect your workspace.
3. Open **Site configuration → Build & deploy → QA Wolf**, enable QA Wolf for the site, and select your target environments.
