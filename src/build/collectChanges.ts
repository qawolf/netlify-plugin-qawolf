import type {
  CollectDeployChangesResult,
  DeploymentChanges,
  ReportDeploymentParams,
} from "@qawolf/ci-sdk";

import type { EnvRecord } from "./types.js";

export type CollectChangesClient = {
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
};

const CHANGES_DEADLINE_MS = 30_000;

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T | "timed-out"> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve("timed-out"), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Collects deploy changes for QA Wolf Smart Smoke Suites without ever failing
 * the build. First asks QA Wolf for the environment's last deployed commit; if
 * QA Wolf has no earlier deploy yet and Netlify exposes `CACHED_COMMIT_REF`,
 * falls back to collecting commits since `CACHED_COMMIT_REF`.
 */
export async function collectSmartSmokeChanges({
  client,
  deadlineMs = CHANGES_DEADLINE_MS,
  env,
  log,
  report,
}: {
  client: CollectChangesClient;
  deadlineMs?: number;
  env: EnvRecord;
  log: (message: string) => void;
  report: ReportDeploymentParams;
}): Promise<DeploymentChanges | undefined> {
  const envSelector = report.environment;
  if (!envSelector || !("name" in envSelector)) return undefined;

  const runCollection = async (): Promise<DeploymentChanges | undefined> => {
    const first = await client.collectDeployChanges({
      environment: { name: envSelector.name },
      ...(report.service ? { service: report.service } : {}),
      workspaceId: report.workspaceId,
    });

    if (first.outcome === "collected") {
      return first.changes;
    }

    const cachedCommitRef = env.CACHED_COMMIT_REF?.trim();
    const commitRef = env.COMMIT_REF?.trim();
    if (
      first.outcome === "no-starting-commit" &&
      first.reason === "no-earlier-deploy" &&
      cachedCommitRef &&
      cachedCommitRef !== commitRef
    ) {
      const fallback = await client.collectDeployChanges({
        since: cachedCommitRef,
        workspaceId: report.workspaceId,
      });
      if (fallback.outcome === "collected") {
        return fallback.changes;
      }
      log(
        `⚠️ QA Wolf could not collect changes since CACHED_COMMIT_REF (${fallback.outcome}): ${fallback.message}`,
      );
      return undefined;
    }

    if (first.outcome !== "no-starting-commit") {
      log(
        `⚠️ QA Wolf could not collect changes (${first.outcome}): ${first.message}`,
      );
    }
    return undefined;
  };

  try {
    const result = await withTimeout(runCollection(), deadlineMs);
    if (result === "timed-out") {
      log(
        "⚠️ Collecting deploy changes for Smart Smoke Suites timed out; reporting without changes.",
      );
      return undefined;
    }
    return result;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    log(
      `⚠️ Failed collecting deploy changes for Smart Smoke Suites (${detail}); reporting without changes.`,
    );
    return undefined;
  }
}
