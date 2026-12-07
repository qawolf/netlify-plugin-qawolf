import {
  type DeploymentVerdict,
  makeQaWolfSdk,
  type ReportDeploymentParams,
  type ReportDeploymentResult,
  type WaitForVerdictParams,
} from "@qawolf/ci-sdk";

import { resolveConfig } from "./resolveConfig.js";
import type {
  EnvRecord,
  NetlifyGitCommit,
  NetlifyOnSuccessArgs,
  NetlifyPluginUtils,
} from "./types.js";
import {
  type Clock,
  describeVerdict,
  describeVerdictFailure,
  isPassingVerdict,
  runsToShow,
  waitForSettledVerdict,
} from "./waitForVerdict.js";

declare const __PLUGIN_VERSION__: string | undefined;

const LOG_PREFIX = "🐺 QA Wolf:";
const USER_AGENT = `netlify-plugin-qawolf/${typeof __PLUGIN_VERSION__ === "string" ? __PLUGIN_VERSION__ : "2.0.0"}`;

export type DeploymentClient = {
  reportStatus: (
    params: ReportDeploymentParams,
  ) => Promise<ReportDeploymentResult>;
  waitForVerdict: (params: WaitForVerdictParams) => Promise<DeploymentVerdict>;
};

export type PluginDependencies = {
  clock?: Clock;
  createClient?: (config: {
    apiKey: string;
    baseUrl: string;
  }) => DeploymentClient;
  env?: EnvRecord;
  log?: (message: string) => void;
  signal?: AbortSignal;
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
    userAgent: USER_AGENT,
  });
  return sdk.deployment;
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
      return "QA Wolf answered the deployment report with a body this plugin does not understand. Update netlify-plugin-qawolf.";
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

function readGitCommits(
  utils: NetlifyPluginUtils,
): NetlifyGitCommit[] | undefined {
  // `@netlify/build` exposes `utils.git` as a lazy getter that runs `git rev-parse HEAD`,
  // which throws when a deploy runs outside a git repository (for example CLI/zip deploys).
  try {
    return utils.git?.commits;
  } catch {
    return undefined;
  }
}

export async function runPlugin(
  args: NetlifyOnSuccessArgs,
  deps: PluginDependencies = {},
): Promise<void> {
  const env = deps.env ?? process.env;
  const clock = deps.clock ?? defaultClock;
  const createClient = deps.createClient ?? defaultCreateClient;
  const log = deps.log ?? console.log;
  const { utils } = args;

  const resolved = resolveConfig({
    commits: readGitCommits(utils),
    env,
    inputs: args.inputs,
  });

  if (resolved.kind === "skip") {
    log(`${LOG_PREFIX} Skipping — ${resolved.reason}`);
    utils.status.show({
      summary: "Skipped",
      text: resolved.reason,
      title: "QA Wolf",
    });
    return;
  }

  if (resolved.kind === "error") {
    utils.build.failPlugin(`${LOG_PREFIX} ${resolved.message}`);
    return;
  }

  const { config } = resolved;
  const client = createClient({
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
  });

  log(
    `${LOG_PREFIX} Reporting deployment ${config.report.providerDeploymentId} for environment '${config.environmentLabel}' (${config.report.deployTarget ?? "no URL"}).`,
  );

  let reportResult: ReportDeploymentResult;
  try {
    reportResult = await client.reportStatus(config.report);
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
    utils.status.show({
      summary: `Deployment reported to '${config.environmentLabel}'`,
      text: `Deployment ${deployment.id}\n${deployment.url}`,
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

    const runUrls = runsToShow(verdict, knownRuns)
      .map((run) => run.runUrl)
      .join("\n");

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
      text: runUrls || deployment.url,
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
