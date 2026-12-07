import type {
  DeploymentVerdict,
  VerdictRun,
  VerdictStage,
  WaitForVerdictParams,
} from "@qawolf/ci-sdk";

import { formatDuration } from "./parseDuration.js";
import type { VerdictPolicy } from "./types.js";

/** Between two polls while a run waits for human triage. */
export const NEEDS_REVIEW_POLL_INTERVAL_MS = 30 * 1000;

export type Clock = {
  now: () => number;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
};

export type WaitDependencies = {
  clock: Clock;
  info: (message: string) => void;
  waitForVerdict: (params: WaitForVerdictParams) => Promise<DeploymentVerdict>;
};

export type SettledWait = {
  knownRuns: VerdictRun[];
  verdict: DeploymentVerdict;
};

const transportOutcomes = new Set<DeploymentVerdict["outcome"]>([
  "invalid-response-body",
  "network-error",
  "not-found",
  "server-error",
  "unauthorized",
  "unexpected-status",
]);

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function withMessage(text: string, message: string | undefined): string {
  return message ? `${text}: ${message}` : text;
}

export function isPassingVerdict(
  verdict: DeploymentVerdict,
  policy: VerdictPolicy,
): boolean {
  switch (verdict.outcome) {
    case "canceled-by-caller":
    case "failed":
    case "invalid-response-body":
    case "needs-review":
    case "network-error":
    case "not-found":
    case "run-canceled":
    case "server-error":
    case "timed-out":
    case "unauthorized":
    case "unexpected-status":
      return false;
    case "not-tested":
      return policy.onNotTested === "pass";
    case "passed":
      return true;
    case "superseded":
      return policy.onSuperseded === "pass";
    default:
      throw Error(
        `Unexpected verdict: ${JSON.stringify(verdict satisfies never)}`,
      );
  }
}

export function describeVerdict(verdict: DeploymentVerdict): string {
  switch (verdict.outcome) {
    case "canceled-by-caller":
      return "The build was canceled before QA Wolf answered.";
    case "failed":
      return `QA Wolf found ${plural(verdict.blockingBugCount, "blocking bug")}.`;
    case "invalid-response-body":
      return "QA Wolf answered with a body this extension does not understand. Update the QA Wolf extension.";
    case "needs-review":
      return "The run's failures wait for someone to answer on the run page, so QA Wolf has no verdict yet.";
    case "network-error":
      return "Failed to reach the QA Wolf API.";
    case "not-found":
      return `${withMessage(`QA Wolf found no deployment with id '${verdict.deploymentId}'`, verdict.message)}.`;
    case "not-tested":
      return verdict.reason === "no-trigger-matched"
        ? "Nothing tested this deployment: no loop matched it."
        : "Nothing tested this deployment: a loop matched it but started no run.";
    case "passed":
      return "QA Wolf found no blocking bug.";
    case "run-canceled":
      return "The run was canceled, so QA Wolf reached no verdict.";
    case "server-error":
      return `QA Wolf answered with HTTP status ${verdict.httpStatus}.`;
    case "superseded":
      return "A newer deployment replaced the run before it finished, so QA Wolf reached no verdict for this one.";
    case "timed-out":
      return `Gave up after ${formatDuration(verdict.elapsedMs)} without a verdict.`;
    case "unauthorized":
      return `${withMessage("QA Wolf refused the API key", verdict.message)}.`;
    case "unexpected-status":
      return `${withMessage(`QA Wolf answered with HTTP status ${verdict.httpStatus}`, verdict.message)}.`;
    default:
      throw Error(
        `Unexpected verdict: ${JSON.stringify(verdict satisfies never)}`,
      );
  }
}

export function describeProgressStage(stage: VerdictStage): string {
  switch (stage.stage) {
    case "waiting-for-evaluation":
      return "Waiting for QA Wolf loops to evaluate this deployment...";
    case "waiting-for-run":
      return `QA Wolf matched ${plural(stage.matchedTriggerCount, "loop")}; waiting for runs to start...`;
    case "waiting-for-verdict": {
      const links = stage.runs.map((run) => run.runUrl).join(", ");
      return `Tracking ${plural(stage.runs.length, "QA Wolf run")}${links ? `: ${links}` : ""}`;
    }
    default:
      return "Waiting for QA Wolf verdict...";
  }
}

export function runsToShow(
  verdict: DeploymentVerdict,
  knownRuns: VerdictRun[],
): VerdictRun[] {
  return "runs" in verdict ? verdict.runs : knownRuns;
}

export function formatVerdictDetails({
  deploymentUrl,
  knownRuns,
  verdict,
}: {
  deploymentUrl: string;
  knownRuns: VerdictRun[];
  verdict: DeploymentVerdict;
}): string {
  const lines: string[] = [];
  const runs = runsToShow(verdict, knownRuns);
  for (const run of runs) {
    lines.push(`${run.triggerName}: ${run.status} — ${run.runUrl}`);
  }
  if (verdict.outcome === "not-tested" && verdict.triggers.length > 0) {
    for (const trigger of verdict.triggers) {
      lines.push(`${trigger.triggerName}: ${trigger.message}`);
    }
  }
  if (lines.length === 0) {
    lines.push(deploymentUrl);
  }
  return lines.join("\n");
}

export function describeVerdictFailure({
  knownRuns,
  policy,
  verdict,
}: {
  knownRuns: VerdictRun[];
  policy: VerdictPolicy;
  verdict: DeploymentVerdict;
}): string {
  const hint =
    verdict.outcome === "not-tested" && policy.onNotTested === "fail"
      ? ' Set onNotTested to "pass" if this deployment is not expected to be tested.'
      : "";
  const firstRun = runsToShow(verdict, knownRuns)[0];
  const link = firstRun ? ` ${firstRun.runUrl}` : "";
  return `${describeVerdict(verdict)}${hint}${link}`;
}

export async function waitForSettledVerdict(
  {
    deploymentId,
    keepWaitingOnNeedsReview,
    signal,
    timeoutMs,
  }: {
    deploymentId: string;
    keepWaitingOnNeedsReview: boolean;
    signal: AbortSignal;
    timeoutMs: number;
  },
  deps: WaitDependencies,
): Promise<SettledWait> {
  const startedAt = deps.clock.now();
  const deadlineAt = startedAt + timeoutMs;
  const runsById = new Map<string, VerdictRun>();

  const rememberRuns = (runs: VerdictRun[]) => {
    for (const run of runs) runsById.set(run.runId, run);
  };
  const settle = (verdict: DeploymentVerdict): SettledWait => ({
    knownRuns: [...runsById.values()],
    verdict,
  });
  const canceled = (): SettledWait =>
    settle({ deploymentId, outcome: "canceled-by-caller" });
  const timedOut = (runs: VerdictRun[]): SettledWait =>
    settle({
      deploymentId,
      elapsedMs: deps.clock.now() - startedAt,
      lastStage: { runs, stage: "waiting-for-verdict" },
      outcome: "timed-out",
      runs,
    });

  const ask = async (): Promise<DeploymentVerdict> => {
    const verdict = await deps.waitForVerdict({
      deploymentId,
      onProgress(stage) {
        if (stage.stage === "waiting-for-verdict") rememberRuns(stage.runs);
        deps.info(describeProgressStage(stage));
      },
      signal,
      timeout: Math.max(0, deadlineAt - deps.clock.now()),
    });
    if ("runs" in verdict) rememberRuns(verdict.runs);
    if (signal.aborted && transportOutcomes.has(verdict.outcome)) {
      return { deploymentId, outcome: "canceled-by-caller" };
    }
    return verdict;
  };

  const first = await ask();
  if (!keepWaitingOnNeedsReview || first.outcome !== "needs-review") {
    return settle(first);
  }

  const remainingAfterFirstMs = deadlineAt - deps.clock.now();
  if (remainingAfterFirstMs <= 0) return timedOut(first.runs);

  deps.info(
    `Waiting up to ${formatDuration(remainingAfterFirstMs)} for someone to answer on the run page.`,
  );

  let waitingRuns = first.runs;
  while (true) {
    const remainingMs = deadlineAt - deps.clock.now();
    if (remainingMs <= 0) return timedOut(waitingRuns);

    await deps.clock.sleep(
      Math.min(NEEDS_REVIEW_POLL_INTERVAL_MS, remainingMs),
      signal,
    );
    if (signal.aborted) return canceled();
    if (deps.clock.now() >= deadlineAt) return timedOut(waitingRuns);

    const verdict = await ask();
    if (verdict.outcome === "timed-out") {
      return timedOut(verdict.runs.length > 0 ? verdict.runs : waitingRuns);
    }
    if (verdict.outcome !== "needs-review") return settle(verdict);
    waitingRuns = verdict.runs;
  }
}
