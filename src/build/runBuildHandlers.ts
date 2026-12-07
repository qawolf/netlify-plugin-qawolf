import {
  type CollectDeployChangesResult,
  type DeploymentVerdict,
  makeQaWolfSdk,
  type ReportDeploymentParams,
  type ReportDeploymentResult,
  type WaitForVerdictParams,
} from "@qawolf/ci-sdk";

import { EXTENSION_USER_AGENT } from "../schema/constants.js";
import type { SiteConfig } from "../schema/siteConfig.js";
import type { TeamConfig } from "../schema/teamConfig.js";
import { collectSmartSmokeChanges } from "./collectChanges.js";
import {
  checkDeployUrlReachability,
  type PreflightResult,
} from "./preflightCheck.js";
import { resolveBuildConfig } from "./resolveBuildConfig.js";
import type {
  EnvRecord,
  NetlifyBuildUtils,
  NetlifyGitCommit,
  ResolvedBuildConfig,
} from "./types.js";
import {
  type Clock,
  describeVerdict,
  describeVerdictFailure,
  formatVerdictDetails,
  isPassingVerdict,
  waitForSettledVerdict,
} from "./waitForVerdict.js";

const LOG_PREFIX = "🐺 QA Wolf:";

export type DeploymentClient = {
  collectDeployChanges: (
    params:
      | {
          environment: { name: string };
          service?: string;
          workspaceId: string;
        }
      | {
          since: string;
          workspaceId: string;
        },
  ) => Promise<CollectDeployChangesResult>;
  reportStatus: (
    params: ReportDeploymentParams,
  ) => Promise<ReportDeploymentResult>;
  waitForVerdict: (params: WaitForVerdictParams) => Promise<DeploymentVerdict>;
};

export type BuildHandlerDependencies = {
  checkReachability?: (url: string) => Promise<PreflightResult>;
  clock?: Clock;
  createClient?: (config: {
    apiKey: string;
    baseUrl: string;
  }) => DeploymentClient;
  env?: EnvRecord;
  log?: (message: string) => void;
  signal?: AbortSignal;
};

export type BuildHandlerInput = {
  siteConfig?: SiteConfig;
  teamConfig?: Partial<TeamConfig> | null;
  utils: NetlifyBuildUtils;
};

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

const defaultClock: Clock = {
  now: () => Date.now(),
  sleep: defaultSleep,
};

function defaultCreateClient({
  apiKey,
  baseUrl,
}: {
  apiKey: string;
  baseUrl: string;
}): DeploymentClient {
  const sdk = makeQaWolfSdk({
    apiKey,
    serviceBase: baseUrl,
    userAgent: EXTENSION_USER_AGENT,
  });
  return {
    collectDeployChanges: (params) =>
      sdk.deployment.collectDeployChanges(params),
    reportStatus: (params) => sdk.deployment.reportStatus(params),
    waitForVerdict: (params) => sdk.deployment.waitForVerdict(params),
  };
}

function readGitCommits(
  utils: NetlifyBuildUtils,
): NetlifyGitCommit[] | undefined {
  // `@netlify/build` exposes `utils.git` as a lazy getter that runs `git rev-parse HEAD`,
  // which throws when a deploy runs outside a git repository (for example CLI/zip deploys).
  try {
    return utils.git?.commits;
  } catch {
    return undefined;
  }
}

function hasMatchingChangedPaths(
  utils: NetlifyBuildUtils,
  watchPaths: string[],
): boolean {
  if (watchPaths.length === 0) return true;
  try {
    const fileMatch = utils.git?.fileMatch;
    if (!fileMatch) return true;
    const match = fileMatch(...watchPaths);
    return (
      match.created.length > 0 ||
      match.deleted.length > 0 ||
      match.edited.length > 0 ||
      match.modified.length > 0
    );
  } catch {
    // If git diff is unavailable (e.g. first deploy or non-git deploy), do not skip.
    return true;
  }
}

function describeReportFailure(
  result: Exclude<ReportDeploymentResult, { outcome: "reported" }>,
): string {
  const message =
    "message" in result && result.message ? `: ${result.message}` : "";
  switch (result.outcome) {
    case "conflict":
    case "invalid-request":
    case "not-found":
    case "unauthorized":
      return `QA Wolf refused the deployment report (${result.outcome})${message}.`;
    case "invalid-response-body":
      return "QA Wolf answered the deployment report with a body this extension does not understand. Update the QA Wolf extension.";
    case "network-error":
      return "Failed to reach the QA Wolf API while reporting the deployment.";
    case "server-error":
    case "unexpected-status":
      return `QA Wolf answered the deployment report with HTTP status ${result.httpStatus}${message}.`;
  }
}

function withProcessSignal(externalSignal: AbortSignal | undefined): {
  cleanup: () => void;
  signal: AbortSignal;
} {
  if (externalSignal) {
    return { cleanup: () => {}, signal: externalSignal };
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once("SIGINT", abort);
  process.once("SIGTERM", abort);
  return {
    cleanup: () => {
      process.removeListener("SIGINT", abort);
      process.removeListener("SIGTERM", abort);
    },
    signal: controller.signal,
  };
}

function resolveOrSkip(
  input: BuildHandlerInput,
  env: EnvRecord,
  log: (message: string) => void,
  { failOnError }: { failOnError: boolean },
): ResolvedBuildConfig | undefined {
  const resolved = resolveBuildConfig({
    commits: readGitCommits(input.utils),
    env,
    siteConfig: input.siteConfig,
    teamConfig: input.teamConfig,
  });

  if (resolved.kind === "skip") {
    log(`${LOG_PREFIX} Skipping — ${resolved.reason}`);
    if (failOnError) {
      input.utils.status.show({
        summary: "Skipped",
        text: resolved.reason,
        title: "QA Wolf",
      });
    }
    return undefined;
  }

  if (resolved.kind === "error") {
    if (failOnError) {
      input.utils.build.failPlugin(`${LOG_PREFIX} ${resolved.message}`);
    } else {
      log(`${LOG_PREFIX} Skipping lifecycle report — ${resolved.message}`);
    }
    return undefined;
  }

  if (!hasMatchingChangedPaths(input.utils, resolved.config.watchPaths)) {
    const reason = `No changed files matched watchPaths (${resolved.config.watchPaths.join(", ")}).`;
    log(`${LOG_PREFIX} Skipping — ${reason}`);
    if (failOnError) {
      input.utils.status.show({
        summary: "Skipped",
        text: reason,
        title: "QA Wolf",
      });
    }
    return undefined;
  }

  return resolved.config;
}

/**
 * `onPreBuild`: when lifecycle reporting is enabled, reports `status: "pending"`
 * so QA Wolf's Deployments timeline reflects in-progress Netlify builds. Never
 * fails a site build if reporting fails.
 */
export async function runOnPreBuild(
  input: BuildHandlerInput,
  deps: BuildHandlerDependencies = {},
): Promise<void> {
  const env = deps.env ?? process.env;
  const createClient = deps.createClient ?? defaultCreateClient;
  const log = deps.log ?? console.log;

  const config = resolveOrSkip(input, env, log, { failOnError: false });
  if (!config || !config.reportBuildLifecycle) return;

  const client = createClient({
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
  });

  log(
    `${LOG_PREFIX} Reporting deployment ${config.report.providerDeploymentId} as pending for '${config.environmentLabel}'.`,
  );
  try {
    const result = await client.reportStatus({
      ...config.report,
      status: "pending",
    });
    if (result.outcome !== "reported") {
      log(
        `${LOG_PREFIX} ⚠️ Could not report pending status: ${describeReportFailure(result)}`,
      );
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    log(`${LOG_PREFIX} ⚠️ Could not report pending status: ${detail}`);
  }
}

/**
 * `onError`: when lifecycle reporting is enabled, reports `status: "failure"`
 * when a Netlify build fails. Never masks the underlying build error.
 */
export async function runOnError(
  input: BuildHandlerInput,
  deps: BuildHandlerDependencies = {},
): Promise<void> {
  const env = deps.env ?? process.env;
  const createClient = deps.createClient ?? defaultCreateClient;
  const log = deps.log ?? console.log;

  const config = resolveOrSkip(input, env, log, { failOnError: false });
  if (!config || !config.reportBuildLifecycle) return;

  const client = createClient({
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
  });

  log(
    `${LOG_PREFIX} Reporting deployment ${config.report.providerDeploymentId} as failure for '${config.environmentLabel}'.`,
  );
  try {
    const result = await client.reportStatus({
      ...config.report,
      status: "failure",
    });
    if (result.outcome !== "reported") {
      log(
        `${LOG_PREFIX} ⚠️ Could not report failure status: ${describeReportFailure(result)}`,
      );
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    log(`${LOG_PREFIX} ⚠️ Could not report failure status: ${detail}`);
  }
}

/**
 * `onSuccess`: runs once the Netlify deploy is live. Optionally checks URL
 * reachability, collects Smart Smoke Suites changes, reports `status: "success"`,
 * and optionally waits for QA Wolf's test verdict.
 */
export async function runOnSuccess(
  input: BuildHandlerInput,
  deps: BuildHandlerDependencies = {},
): Promise<void> {
  const env = deps.env ?? process.env;
  const clock = deps.clock ?? defaultClock;
  const createClient = deps.createClient ?? defaultCreateClient;
  const checkReachability =
    deps.checkReachability ?? checkDeployUrlReachability;
  const log = deps.log ?? console.log;
  const { utils } = input;

  const config = resolveOrSkip(input, env, log, { failOnError: true });
  if (!config) return;

  if (config.checkUrlReachability && config.report.deployTarget) {
    const preflight = await checkReachability(config.report.deployTarget);
    if (preflight.kind === "auth-blocked") {
      log(
        `${LOG_PREFIX} ⚠️ ${config.report.deployTarget} returned HTTP ${preflight.status}. If Netlify password protection or Basic Auth is enabled, configure QA Wolf preview bypass or runner credentials so tests can reach the site.`,
      );
    } else if (preflight.kind === "unreachable") {
      log(
        `${LOG_PREFIX} ⚠️ Reachability check for ${config.report.deployTarget} did not complete (${preflight.detail}); continuing to report deployment.`,
      );
    }
  }

  const client = createClient({
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
  });

  const changes =
    config.changes === "since-last-deploy"
      ? await collectSmartSmokeChanges({
          client,
          env,
          log,
          report: config.report,
        })
      : undefined;

  log(
    `${LOG_PREFIX} Reporting deployment ${config.report.providerDeploymentId} for environment '${config.environmentLabel}' (${config.report.deployTarget ?? "no URL"}).`,
  );

  let reportResult: ReportDeploymentResult;
  try {
    const first = await client.reportStatus(
      changes ? { ...config.report, changes } : config.report,
    );
    if (changes && first.outcome === "invalid-request") {
      log(
        `${LOG_PREFIX} ⚠️ QA Wolf refused the report with changes${first.message ? ` (${first.message})` : ""}; retrying without changes.`,
      );
      reportResult = await client.reportStatus(config.report);
    } else {
      reportResult = first;
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    utils.build.failPlugin(
      `${LOG_PREFIX} Failed to report deployment: ${detail}`,
      error instanceof Error ? { error } : undefined,
    );
    return;
  }

  if (reportResult.outcome !== "reported") {
    utils.build.failPlugin(
      `${LOG_PREFIX} ${describeReportFailure(reportResult)}`,
    );
    return;
  }

  const { deployment } = reportResult;

  if (!config.waitForVerdict) {
    const changeNote = changes?.items?.length
      ? `\nSmart Smoke changes sent: ${changes.items.length}`
      : "";
    utils.status.show({
      summary: `Deployment reported to '${config.environmentLabel}'`,
      text: `Deployment ${deployment.id}\n${deployment.url}${changeNote}`,
      title: "QA Wolf",
    });
    return;
  }

  log(
    `${LOG_PREFIX} Waiting for QA Wolf verdict on deployment ${deployment.id}...`,
  );
  const { cleanup, signal } = withProcessSignal(deps.signal);

  try {
    const { knownRuns, verdict } = await waitForSettledVerdict(
      {
        deploymentId: deployment.id,
        keepWaitingOnNeedsReview:
          config.waitForVerdict.policy.onNeedsReview === "wait",
        signal,
        timeoutMs: config.waitForVerdict.timeoutMs,
      },
      {
        clock,
        info: (message) => log(`${LOG_PREFIX} ${message}`),
        waitForVerdict: (params) => client.waitForVerdict(params),
      },
    );

    if (!isPassingVerdict(verdict, config.waitForVerdict.policy)) {
      utils.build.failPlugin(
        `${LOG_PREFIX} ${describeVerdictFailure({
          knownRuns,
          policy: config.waitForVerdict.policy,
          verdict,
        })}`,
      );
      return;
    }

    utils.status.show({
      summary: describeVerdict(verdict),
      text: formatVerdictDetails({
        deploymentUrl: deployment.url,
        knownRuns,
        verdict,
      }),
      title: "QA Wolf",
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    utils.build.failPlugin(
      `${LOG_PREFIX} Failed while waiting for verdict: ${detail}`,
      error instanceof Error ? { error } : undefined,
    );
  } finally {
    cleanup();
  }
}
