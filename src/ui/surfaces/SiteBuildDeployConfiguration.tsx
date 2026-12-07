import {
  Alert,
  Button,
  ButtonGroup,
  Card,
  CardLoader,
  CardTitle,
  Link,
  SiteBuildDeployConfigurationSurface,
} from "@netlify/sdk/ui/react/components";
import { useEffect, useState } from "react";

import {
  DEFAULT_SITE_CONFIG,
  type SiteConfig,
} from "../../schema/siteConfig.js";
import { trpc } from "../trpc.js";

const inputClass =
  "tw-mt-1 tw-block tw-w-full tw-rounded tw-border tw-border-gray-300 tw-bg-white tw-px-3 tw-py-2 tw-text-sm tw-text-gray-900 dark:tw-border-gray-700 dark:tw-bg-gray-900 dark:tw-text-gray-100";

function splitCsv(text: string): string[] {
  return text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export const SiteBuildDeployConfiguration = () => {
  const utils = trpc.useUtils();
  const handlerStatus = trpc.buildEventHandler.status.useQuery();
  const siteSettings = trpc.siteSettings.query.useQuery();
  const environments = trpc.qaWolf.environments.useQuery(undefined, {
    retry: false,
  });
  const loops = trpc.qaWolf.loops.useQuery(undefined, {
    retry: false,
  });

  const [form, setForm] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [contextsText, setContextsText] = useState("");
  const [watchPathsText, setWatchPathsText] = useState("");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!siteSettings.data) return;
    setForm(siteSettings.data);
    setContextsText(siteSettings.data.contexts.join(", "));
    setWatchPathsText(siteSettings.data.watchPaths.join(", "));
  }, [siteSettings.data]);

  const enableMutation = trpc.buildEventHandler.enable.useMutation({
    onSuccess: () => utils.buildEventHandler.status.invalidate(),
  });
  const disableMutation = trpc.buildEventHandler.disable.useMutation({
    onSuccess: () => utils.buildEventHandler.status.invalidate(),
  });
  const saveMutation = trpc.siteSettings.mutate.useMutation({
    onSuccess: async () => {
      setSavedNotice("Site QA Wolf configuration saved.");
      await utils.siteSettings.query.invalidate();
    },
  });

  if (handlerStatus.isLoading || siteSettings.isLoading) {
    return (
      <SiteBuildDeployConfigurationSurface>
        <CardLoader />
      </SiteBuildDeployConfigurationSurface>
    );
  }

  const isEnabled = handlerStatus.data?.enabled ?? false;
  const staticEnvs = (environments.data ?? []).filter(
    (env) => env.kind === "static",
  );
  const activeLoops = (loops.data ?? []).filter((loop) => !loop.isPaused);

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    setSavedNotice(null);
    saveMutation.mutate({
      ...form,
      contexts: splitCsv(contextsText),
      watchPaths: splitCsv(watchPathsText),
    });
  };

  return (
    <SiteBuildDeployConfigurationSurface>
      <div className="tw-space-y-6">
        <Card>
          <CardTitle>QA Wolf Deployment Reporting</CardTitle>
          <p className="tw-mt-2 tw-text-sm">
            Automatically report builds and live deployments from this Netlify
            site to QA Wolf so your loops run end-to-end tests.
          </p>
          <div className="tw-mt-4">
            <ButtonGroup>
              {isEnabled ? (
                <Button
                  level="secondary"
                  variant="danger"
                  loading={disableMutation.isPending}
                  onClick={() => disableMutation.mutate()}
                >
                  Disable QA Wolf on this site
                </Button>
              ) : (
                <Button
                  level="primary"
                  loading={enableMutation.isPending}
                  onClick={() => enableMutation.mutate()}
                >
                  Enable QA Wolf on this site
                </Button>
              )}
            </ButtonGroup>
          </div>
        </Card>

        {environments.error ? (
          <Alert type="warn" title="QA Wolf team connection needed">
            {environments.error.message}
          </Alert>
        ) : null}

        <Card>
          <CardTitle>Site Settings</CardTitle>
          <form onSubmit={handleSave} className="tw-mt-4 tw-space-y-4">
            <div className="tw-grid tw-gap-4 md:tw-grid-cols-2">
              <div>
                <label
                  htmlFor="qawolf-env"
                  className="tw-block tw-text-sm tw-font-semibold"
                >
                  Target QA Wolf Environment
                </label>
                {staticEnvs.length > 0 ? (
                  <select
                    id="qawolf-env"
                    className={inputClass}
                    value={form.environment}
                    onChange={(event) =>
                      setForm({ ...form, environment: event.target.value })
                    }
                  >
                    <option value="">
                      Auto (PR preview ephemeral / branch / context)
                    </option>
                    {staticEnvs.map((env) => (
                      <option key={env.id} value={env.alias ?? env.name}>
                        {env.name}
                        {env.alias ? ` (${env.alias})` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="qawolf-env"
                    type="text"
                    className={inputClass}
                    placeholder="Leave blank for automatic mapping"
                    value={form.environment}
                    onChange={(event) =>
                      setForm({ ...form, environment: event.target.value })
                    }
                  />
                )}
              </div>

              <div>
                <label
                  htmlFor="qawolf-base-env"
                  className="tw-block tw-text-sm tw-font-semibold"
                >
                  Base Environment for Deploy Previews
                </label>
                {staticEnvs.length > 0 ? (
                  <select
                    id="qawolf-base-env"
                    className={inputClass}
                    value={form.baseEnvironment}
                    onChange={(event) =>
                      setForm({ ...form, baseEnvironment: event.target.value })
                    }
                  >
                    <option value="">Workspace default base</option>
                    {staticEnvs.map((env) => (
                      <option key={env.id} value={env.alias ?? env.name}>
                        {env.name}
                        {env.alias ? ` (${env.alias})` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="qawolf-base-env"
                    type="text"
                    className={inputClass}
                    placeholder="e.g. production or staging"
                    value={form.baseEnvironment}
                    onChange={(event) =>
                      setForm({ ...form, baseEnvironment: event.target.value })
                    }
                  />
                )}
              </div>

              <div>
                <label
                  htmlFor="qawolf-url-source"
                  className="tw-block tw-text-sm tw-font-semibold"
                >
                  Deploy URL to Test
                </label>
                <select
                  id="qawolf-url-source"
                  className={inputClass}
                  value={form.deployUrlSource}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      deployUrlSource: event.target.value as "prime" | "unique",
                    })
                  }
                >
                  <option value="prime">
                    Canonical context URL (DEPLOY_PRIME_URL)
                  </option>
                  <option value="unique">
                    Immutable per-build URL (DEPLOY_URL)
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="qawolf-branch-mode"
                  className="tw-block tw-text-sm tw-font-semibold"
                >
                  Branch Deploy Environment Mapping
                </label>
                <select
                  id="qawolf-branch-mode"
                  className={inputClass}
                  value={form.branchEnvironmentMode}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      branchEnvironmentMode: event.target.value as
                        | "branch"
                        | "context",
                    })
                  }
                >
                  <option value="branch">
                    Use git branch name (e.g. staging)
                  </option>
                  <option value="context">
                    Use Netlify context (branch-deploy)
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="qawolf-changes"
                  className="tw-block tw-text-sm tw-font-semibold"
                >
                  Smart Smoke Suites (Change Collection)
                </label>
                <select
                  id="qawolf-changes"
                  className={inputClass}
                  value={form.changes}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      changes: event.target.value as
                        | "since-last-deploy"
                        | "none",
                    })
                  }
                >
                  <option value="since-last-deploy">
                    Send commits & changed paths since last deploy
                  </option>
                  <option value="none">Disabled</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="qawolf-service"
                  className="tw-block tw-text-sm tw-font-semibold"
                >
                  Service Name (optional)
                </label>
                <input
                  id="qawolf-service"
                  type="text"
                  className={inputClass}
                  placeholder="e.g. storefront-web"
                  value={form.service}
                  onChange={(event) =>
                    setForm({ ...form, service: event.target.value })
                  }
                />
              </div>

              <div>
                <label
                  htmlFor="qawolf-contexts"
                  className="tw-block tw-text-sm tw-font-semibold"
                >
                  Allowed Deploy Contexts (comma-separated)
                </label>
                <input
                  id="qawolf-contexts"
                  type="text"
                  className={inputClass}
                  placeholder="All contexts (e.g. production, deploy-preview)"
                  value={contextsText}
                  onChange={(event) => setContextsText(event.target.value)}
                />
              </div>

              <div>
                <label
                  htmlFor="qawolf-watch-paths"
                  className="tw-block tw-text-sm tw-font-semibold"
                >
                  Monorepo Watch Paths (comma-separated globs)
                </label>
                <input
                  id="qawolf-watch-paths"
                  type="text"
                  className={inputClass}
                  placeholder="All files (e.g. apps/web/**, packages/ui/**)"
                  value={watchPathsText}
                  onChange={(event) => setWatchPathsText(event.target.value)}
                />
              </div>
            </div>

            <div className="tw-space-y-2 tw-pt-2">
              <label className="tw-flex tw-items-center tw-gap-2 tw-text-sm">
                <input
                  type="checkbox"
                  checked={form.reportBuildLifecycle}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      reportBuildLifecycle: event.target.checked,
                    })
                  }
                />
                Report full build lifecycle (pending on pre-build, failure on
                build error)
              </label>

              <label className="tw-flex tw-items-center tw-gap-2 tw-text-sm">
                <input
                  type="checkbox"
                  checked={form.autoService}
                  onChange={(event) =>
                    setForm({ ...form, autoService: event.target.checked })
                  }
                />
                Auto-derive service name from PACKAGE_PATH / SITE_NAME when
                Service Name is blank
              </label>

              <label className="tw-flex tw-items-center tw-gap-2 tw-text-sm">
                <input
                  type="checkbox"
                  checked={form.forwardEnvPrefix}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      forwardEnvPrefix: event.target.checked,
                    })
                  }
                />
                Forward QAWOLF_ENV_* Netlify variables as QA Wolf run
                environment overrides
              </label>

              <label className="tw-flex tw-items-center tw-gap-2 tw-text-sm">
                <input
                  type="checkbox"
                  checked={form.checkUrlReachability}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      checkUrlReachability: event.target.checked,
                    })
                  }
                />
                Warn before reporting if the deploy URL responds with HTTP
                401/403
              </label>

              <label className="tw-flex tw-items-center tw-gap-2 tw-text-sm">
                <input
                  type="checkbox"
                  checked={form.enablePreviewBypassEdgeFunction}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      enablePreviewBypassEdgeFunction: event.target.checked,
                    })
                  }
                />
                Inject QA Wolf preview-bypass Edge Function (uses
                QAWOLF_PREVIEW_BYPASS_SECRET env var)
              </label>

              <label className="tw-flex tw-items-center tw-gap-2 tw-text-sm">
                <input
                  type="checkbox"
                  checked={form.waitForVerdict}
                  onChange={(event) =>
                    setForm({ ...form, waitForVerdict: event.target.checked })
                  }
                />
                Wait for QA Wolf test verdict in onSuccess (counts toward
                Netlify build timeout)
              </label>
            </div>

            {form.waitForVerdict ? (
              <div className="tw-grid tw-gap-4 tw-rounded tw-border tw-border-gray-200 tw-p-3 dark:tw-border-gray-700 md:tw-grid-cols-4">
                <div>
                  <label
                    htmlFor="qawolf-timeout"
                    className="tw-block tw-text-xs tw-font-semibold"
                  >
                    Timeout
                  </label>
                  <input
                    id="qawolf-timeout"
                    type="text"
                    className={inputClass}
                    value={form.timeout}
                    onChange={(event) =>
                      setForm({ ...form, timeout: event.target.value })
                    }
                  />
                </div>
                <div>
                  <label
                    htmlFor="qawolf-not-tested"
                    className="tw-block tw-text-xs tw-font-semibold"
                  >
                    On Not Tested
                  </label>
                  <select
                    id="qawolf-not-tested"
                    className={inputClass}
                    value={form.onNotTested}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        onNotTested: event.target.value as "fail" | "pass",
                      })
                    }
                  >
                    <option value="fail">Fail</option>
                    <option value="pass">Pass</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="qawolf-superseded"
                    className="tw-block tw-text-xs tw-font-semibold"
                  >
                    On Superseded
                  </label>
                  <select
                    id="qawolf-superseded"
                    className={inputClass}
                    value={form.onSuperseded}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        onSuperseded: event.target.value as "fail" | "pass",
                      })
                    }
                  >
                    <option value="fail">Fail</option>
                    <option value="pass">Pass</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="qawolf-needs-review"
                    className="tw-block tw-text-xs tw-font-semibold"
                  >
                    On Needs Review
                  </label>
                  <select
                    id="qawolf-needs-review"
                    className={inputClass}
                    value={form.onNeedsReview}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        onNeedsReview: event.target.value as "fail" | "wait",
                      })
                    }
                  >
                    <option value="fail">Fail</option>
                    <option value="wait">Keep waiting</option>
                  </select>
                </div>
              </div>
            ) : null}

            {saveMutation.error ? (
              <Alert type="error" title="Could not save site settings">
                {saveMutation.error.message}
              </Alert>
            ) : null}

            {savedNotice ? (
              <Alert type="success" title="Saved">
                {savedNotice}
              </Alert>
            ) : null}

            <Button
              type="submit"
              level="primary"
              loading={saveMutation.isPending}
            >
              Save site settings
            </Button>
          </form>
        </Card>

        {loops.data ? (
          <Card>
            <CardTitle>Active QA Wolf Loops ({activeLoops.length})</CardTitle>
            {activeLoops.length === 0 ? (
              <Alert type="info" title="No active loops found">
                Reporting a deployment starts tests only when an active QA Wolf
                loop matches it. Create a deploy loop in QA Wolf to run tests on
                Netlify deploys.
              </Alert>
            ) : (
              <ul className="tw-mt-3 tw-divide-y tw-divide-gray-200 dark:tw-divide-gray-700">
                {activeLoops.map((loop) => (
                  <li
                    key={loop.id}
                    className="tw-flex tw-items-center tw-justify-between tw-py-2 tw-text-sm"
                  >
                    <div>
                      <div className="tw-font-semibold">{loop.name}</div>
                      {loop.description ? (
                        <div className="tw-text-xs tw-opacity-75">
                          {loop.description}
                        </div>
                      ) : null}
                    </div>
                    <Link href={loop.url}>Open loop</Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}
      </div>
    </SiteBuildDeployConfigurationSurface>
  );
};
