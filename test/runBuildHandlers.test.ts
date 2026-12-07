import type {
  CollectDeployChangesResult,
  DeploymentVerdict,
} from "@qawolf/ci-sdk";
import { describe, expect, it, vi } from "vitest";

import {
  type DeploymentClient,
  runOnError,
  runOnPreBuild,
  runOnSuccess,
} from "../src/build/runBuildHandlers.js";
import type { EnvRecord, NetlifyBuildUtils } from "../src/build/types.js";
import { SiteConfigSchema } from "../src/schema/siteConfig.js";

const baseEnv: EnvRecord = {
  CACHED_COMMIT_REF: "prev1111",
  COMMIT_REF: "curr2222",
  CONTEXT: "production",
  DEPLOY_ID: "deploy123",
  DEPLOY_PRIME_URL: "https://example.netlify.app",
  HEAD: "main",
  REPOSITORY_URL: "https://github.com/acme/web",
};

const teamConfig = {
  apiKey: "qawolf_secret",
  baseUrl: "https://app.qawolf.com",
  workspaceId: "ws_123",
};

function makeUtils(fileMatchResult?: {
  created: string[];
  deleted: string[];
  edited: string[];
  modified: string[];
}) {
  const failPlugin = vi.fn();
  const show = vi.fn();
  const utils: NetlifyBuildUtils = {
    build: { failPlugin },
    git: {
      commits: [{ author: { name: "Ada" }, message: "Ship", sha: "curr2222" }],
      ...(fileMatchResult
        ? { fileMatch: vi.fn().mockReturnValue(fileMatchResult) }
        : {}),
    },
    status: { show },
  };
  return { failPlugin, show, utils };
}

function makeClient(
  overrides: Partial<DeploymentClient> = {},
): DeploymentClient {
  return {
    collectDeployChanges: vi
      .fn<DeploymentClient["collectDeployChanges"]>()
      .mockResolvedValue({
        changes: {
          items: [
            {
              changedPaths: ["src/checkout.ts"],
              kind: "commit",
              sha: "curr2222",
              title: "Ship",
            },
          ],
        },
        coverage: { settingsUrl: undefined, status: "not-covered" },
        outcome: "collected",
        repository: undefined,
      } satisfies CollectDeployChangesResult),
    reportStatus: vi.fn<DeploymentClient["reportStatus"]>().mockResolvedValue({
      deployment: {
        id: "dep_1",
        status: "success",
        url: "https://app.qawolf.com/environments/env_1/runs",
      },
      outcome: "reported",
    }),
    waitForVerdict: vi.fn<DeploymentClient["waitForVerdict"]>(),
    ...overrides,
  };
}

describe("build event handlers", () => {
  it("reports pending on onPreBuild and failure on onError when lifecycle reporting is enabled", async () => {
    const { utils } = makeUtils();
    const client = makeClient();

    await runOnPreBuild(
      { siteConfig: SiteConfigSchema.parse({}), teamConfig, utils },
      { createClient: () => client, env: baseEnv, log: () => {} },
    );
    await runOnError(
      { siteConfig: SiteConfigSchema.parse({}), teamConfig, utils },
      { createClient: () => client, env: baseEnv, log: () => {} },
    );

    expect(client.reportStatus).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ status: "pending" }),
    );
    expect(client.reportStatus).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ status: "failure" }),
    );
  });

  it("collects Smart Smoke changes with CACHED_COMMIT_REF fallback and reports on onSuccess", async () => {
    const { failPlugin, show, utils } = makeUtils();
    const collectDeployChanges = vi
      .fn<DeploymentClient["collectDeployChanges"]>()
      .mockResolvedValueOnce({
        coverage: { settingsUrl: undefined, status: "not-covered" },
        message: "No earlier deploy",
        outcome: "no-starting-commit",
        reason: "no-earlier-deploy",
        repository: undefined,
      })
      .mockResolvedValueOnce({
        changes: {
          items: [
            {
              changedPaths: ["src/app.tsx"],
              kind: "commit",
              sha: "curr2222",
              title: "Ship",
            },
          ],
        },
        coverage: { settingsUrl: undefined, status: "not-covered" },
        outcome: "collected",
        repository: undefined,
      });
    const client = makeClient({ collectDeployChanges });

    await runOnSuccess(
      { siteConfig: SiteConfigSchema.parse({}), teamConfig, utils },
      {
        checkReachability: async () => ({ kind: "ok", status: 200 }),
        createClient: () => client,
        env: baseEnv,
        log: () => {},
      },
    );

    expect(collectDeployChanges).toHaveBeenNthCalledWith(1, {
      environment: { name: "production" },
      workspaceId: "ws_123",
    });
    expect(collectDeployChanges).toHaveBeenNthCalledWith(2, {
      since: "prev1111",
      workspaceId: "ws_123",
    });
    expect(client.reportStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: {
          items: [
            {
              changedPaths: ["src/app.tsx"],
              kind: "commit",
              sha: "curr2222",
              title: "Ship",
            },
          ],
        },
        status: "success",
      }),
    );
    expect(failPlugin).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith(
      expect.objectContaining({
        summary: "Deployment reported to 'production'",
      }),
    );
  });

  it("skips reporting when monorepo watchPaths have no matching changed files", async () => {
    const { failPlugin, show, utils } = makeUtils({
      created: [],
      deleted: [],
      edited: [],
      modified: [],
    });
    const createClient = vi.fn();

    await runOnSuccess(
      {
        siteConfig: SiteConfigSchema.parse({ watchPaths: ["apps/web/**"] }),
        teamConfig,
        utils,
      },
      { createClient, env: baseEnv, log: () => {} },
    );

    expect(createClient).not.toHaveBeenCalled();
    expect(failPlugin).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith(
      expect.objectContaining({ summary: "Skipped" }),
    );
  });

  it("warns when preflight reachability detects HTTP 401/403 and still reports", async () => {
    const { failPlugin, utils } = makeUtils();
    const client = makeClient();
    const logs: string[] = [];

    await runOnSuccess(
      {
        siteConfig: SiteConfigSchema.parse({ changes: "none" }),
        teamConfig,
        utils,
      },
      {
        checkReachability: async () => ({ kind: "auth-blocked", status: 401 }),
        createClient: () => client,
        env: baseEnv,
        log: (msg) => logs.push(msg),
      },
    );

    expect(logs.some((line) => line.includes("returned HTTP 401"))).toBe(true);
    expect(client.reportStatus).toHaveBeenCalledTimes(1);
    expect(failPlugin).not.toHaveBeenCalled();
  });

  it("streams live verdict progress and surfaces trigger notes when waitForVerdict is enabled", async () => {
    const { failPlugin, show, utils } = makeUtils();
    const logs: string[] = [];
    const verdict: DeploymentVerdict = {
      deploymentId: "dep_1",
      outcome: "passed",
      runs: [
        {
          blockingBugCount: 0,
          runId: "run_1",
          runUrl: "https://app.qawolf.com/runs/run_1",
          status: "passed",
          triggerName: "Production Smoke",
        },
      ],
    };
    const waitForVerdict = vi
      .fn<DeploymentClient["waitForVerdict"]>()
      .mockImplementation(async (params) => {
        await params.onProgress?.({ stage: "waiting-for-evaluation" });
        await params.onProgress?.({
          runs: verdict.runs,
          stage: "waiting-for-verdict",
        });
        return verdict;
      });
    const client = makeClient({ waitForVerdict });

    await runOnSuccess(
      {
        siteConfig: SiteConfigSchema.parse({
          changes: "none",
          waitForVerdict: true,
        }),
        teamConfig,
        utils,
      },
      {
        checkReachability: async () => ({ kind: "ok", status: 200 }),
        createClient: () => client,
        env: baseEnv,
        log: (msg) => logs.push(msg),
      },
    );

    expect(failPlugin).not.toHaveBeenCalled();
    expect(logs.some((line) => line.includes("Tracking 1 QA Wolf run"))).toBe(
      true,
    );
    expect(show).toHaveBeenCalledWith({
      summary: "QA Wolf found no blocking bug.",
      text: "Production Smoke: passed — https://app.qawolf.com/runs/run_1",
      title: "QA Wolf",
    });
  });

  it("handles a throwing utils.git getter cleanly outside a git repo", async () => {
    const failPlugin = vi.fn();
    const show = vi.fn();
    const client = makeClient();
    const utils: NetlifyBuildUtils = {
      build: { failPlugin },
      get git(): never {
        throw new Error("fatal: not a git repository");
      },
      status: { show },
    };

    await runOnSuccess(
      {
        siteConfig: SiteConfigSchema.parse({ changes: "none" }),
        teamConfig,
        utils,
      },
      {
        checkReachability: async () => ({ kind: "ok", status: 200 }),
        createClient: () => client,
        env: baseEnv,
        log: () => {},
      },
    );

    expect(failPlugin).not.toHaveBeenCalled();
    expect(client.reportStatus).toHaveBeenCalledTimes(1);
  });
});
