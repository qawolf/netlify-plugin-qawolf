# netlify-plugin-qawolf

A Netlify Build plugin that reports successful Netlify deployments to [QA Wolf](https://www.qawolf.com/) so your QA Wolf [loops](https://docs.qawolf.com/loops/overview) can automatically run end-to-end tests against live deploys — and optionally waits for QA Wolf's test verdict.

## Requirements

- A QA Wolf API key (`QAWOLF_API_KEY`), created in **Workspace Settings → API Keys**
- Your QA Wolf Workspace ID (`QAWOLF_WORKSPACE_ID`), shown on the same page
- Node.js 20 or later in your Netlify build environment
- A QA Wolf [loop](https://docs.qawolf.com/loops/overview) configured to run on deployments

## Quick start

### 1. Add environment variables in Netlify

In **Site configuration → Environment variables**, add:

- `QAWOLF_API_KEY` — your QA Wolf API key (mark as secret)
- `QAWOLF_WORKSPACE_ID` — your QA Wolf workspace ID

### 2. Install the plugin

Add `netlify-plugin-qawolf` as a devDependency:

```bash
npm install --save-dev netlify-plugin-qawolf
```

And enable it in your `netlify.toml`:

```toml
[[plugins]]
package = "netlify-plugin-qawolf"
```

When a Netlify deploy succeeds (`onSuccess`), the plugin reports the live deployment URL, commit metadata, and environment to QA Wolf via `@qawolf/ci-sdk` (`deployment.reportStatus`).

## Deploy Previews & ephemeral environments

On Netlify Deploy Previews (`CONTEXT=deploy-preview` with a pull/merge request `REVIEW_ID`), when you omit the `environment` input, the plugin automatically reports into a per-pull-request ephemeral QA Wolf environment:

- Environment name: `{owner}-{repo}-pr-{REVIEW_ID}` (matching QA Wolf's pull request environment convention; falls back to `{SITE_NAME}-pr-{REVIEW_ID}` if `REPOSITORY_URL` is absent)
- `ephemeral: true` so QA Wolf tears down the environment when the pull request closes
- `pullRequestNumber` and `repository` metadata so QA Wolf links the deploy to the pull request when your code host integration is connected

To choose which QA Wolf environment new preview environments copy from, pass `baseEnvironment`:

```toml
[[plugins]]
package = "netlify-plugin-qawolf"

  [plugins.inputs]
  baseEnvironment = "staging"
```

## Context-specific configuration

Use Netlify's context blocks in `netlify.toml` (or the `contexts` input) to control which deploys report to QA Wolf and which QA Wolf environment they target:

```toml
[[plugins]]
package = "netlify-plugin-qawolf"

  [plugins.inputs]
  contexts = ["production", "deploy-preview"]
  baseEnvironment = "production"

[context.branch-deploy.plugins.inputs]
environment = "staging"
```

## Waiting for QA Wolf's verdict (optional)

By default, the plugin reports the deployment and finishes immediately (`waitForVerdict = false`). Because Netlify's `onSuccess` hook runs after the site is already live, waiting cannot roll back a deploy and counts toward your Netlify build timeout.

If you want the Netlify deploy log and plugin status to wait for QA Wolf's test verdict, set `waitForVerdict = true`:

```toml
[[plugins]]
package = "netlify-plugin-qawolf"

  [plugins.inputs]
  waitForVerdict = true
  timeout = "15m"
  onNotTested = "fail"
  onSuperseded = "fail"
  onNeedsReview = "fail"
```

Set `timeout` below your Netlify site's build timeout so the plugin finishes cleanly with run links instead of being terminated by Netlify.

## Configuration reference

### Environment variables

| Variable              | Required | Description                                                                                                       |
| --------------------- | -------- | ----------------------------------------------------------------------------------------------------------------- |
| `QAWOLF_API_KEY`      | Yes      | QA Wolf API key (workspace, organization, or user key).                                                           |
| `QAWOLF_WORKSPACE_ID` | Yes\*    | QA Wolf workspace ID. Optional if `workspaceId` plugin input is set.                                              |
| `QAWOLF_ENVIRONMENT`  | No       | Default QA Wolf environment name or alias (overridden by `environment` input).                                    |
| `QAWOLF_BASE_URL`     | No       | QA Wolf API base URL (defaults to `https://app.qawolf.com`; legacy `QAWOLF_URL` is also supported as a fallback). |
| `QAWOLF_SKIP`         | No       | Set to `true`, `1`, or `t` to skip reporting the deployment.                                                      |

### Plugin inputs

| Input                  | Type                 | Default                                                                  | Description                                                                                                                                       |
| ---------------------- | -------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspaceId`          | `string`             | `QAWOLF_WORKSPACE_ID`                                                    | QA Wolf workspace ID.                                                                                                                             |
| `environment`          | `string`             | Auto-derived                                                             | QA Wolf environment name or alias. Defaults to `{owner}-{repo}-pr-{REVIEW_ID}` (ephemeral) on `deploy-preview`, or Netlify's `CONTEXT` otherwise. |
| `ephemeralEnvironment` | `boolean`            | `true` on `deploy-preview` (when `environment` is omitted), else `false` | Create an ephemeral QA Wolf environment when `environment` does not match an existing one.                                                        |
| `baseEnvironment`      | `string`             | —                                                                        | Environment name or alias a newly created ephemeral environment copies from. Valid only for ephemeral environments.                               |
| `deploymentUrl`        | `string`             | `DEPLOY_PRIME_URL` / `DEPLOY_URL`                                        | Deployment URL to test.                                                                                                                           |
| `service`              | `string`             | —                                                                        | Service name when multiple applications deploy into one QA Wolf environment (matched by a loop's `servicePattern`).                               |
| `deploymentId`         | `string`             | `netlify_<DEPLOY_ID>`                                                    | Custom `providerDeploymentId`.                                                                                                                    |
| `environmentVariables` | `object \| string`   | —                                                                        | Flat key-value map (or JSON object string) of environment variable overrides for QA Wolf runs.                                                    |
| `contexts`             | `string[] \| string` | All contexts                                                             | Netlify deploy contexts in which to report deployments (e.g. `["production", "deploy-preview"]`).                                                 |
| `waitForVerdict`       | `boolean`            | `false`                                                                  | Wait for QA Wolf's test verdict after reporting the deployment.                                                                                   |
| `timeout`              | `string`             | `"15m"`                                                                  | Maximum wait duration when `waitForVerdict` is `true` (e.g. `"15m"`, `"30m"`, `"1h"`, `"900s"`).                                                  |
| `onNotTested`          | `"fail" \| "pass"`   | `"fail"`                                                                 | Verdict policy when no loop matched or started a run.                                                                                             |
| `onSuperseded`         | `"fail" \| "pass"`   | `"fail"`                                                                 | Verdict policy when a newer deployment replaced the run.                                                                                          |
| `onNeedsReview`        | `"fail" \| "wait"`   | `"fail"`                                                                 | Verdict policy when failures await human review on the run page.                                                                                  |
| `baseUrl`              | `string`             | `"https://app.qawolf.com"`                                               | QA Wolf API base URL.                                                                                                                             |
| `skip`                 | `boolean`            | `false`                                                                  | Skip reporting the deployment when `true`.                                                                                                        |

## Upgrading from v1 (`1.x`)

`v2.0.0` migrates from legacy QA Wolf v1 suite endpoints (`/api/netlify/suites`) to the current QA Wolf public deployment API (`deployment.reportStatus` and `deployment.waitForVerdict` via `@qawolf/ci-sdk`):

1. **Add `QAWOLF_WORKSPACE_ID`** (or the `workspaceId` input) alongside `QAWOLF_API_KEY`.
2. **Create a QA Wolf loop** targeting your environments (reporting a deployment evaluates your workspace's loops).
3. **Opt in to `waitForVerdict = true`** if you previously relied on `v1` blocking the Netlify plugin until runs finished.
4. **Update Node.js** in Netlify to Node 20 or later.

## Development

```bash
npm install
npm run check   # typecheck, lint, unit + @netlify/build integration tests, bundle build
```

## Support

Need help? Check the [QA Wolf documentation](https://docs.qawolf.com/) or email us at [hello@qawolf.com](mailto:hello@qawolf.com).
