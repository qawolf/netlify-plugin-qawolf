import type { DeploymentVerdict, ReportDeploymentResult } from "@qawolf/ci-sdk";
import { describe, expect, it, vi } from "vitest";

import { type DeploymentClient, runPlugin } from "../src/runPlugin.js";
import type { EnvRecord, NetlifyPluginUtils } from "../src/types.js";

const baseEnv: EnvRecord = {
  COMMIT_REF: "abc1234",
  CONTEXT: "production",
  DEPLOY_ID: "deploy123",
  DEPLOY_PRIME_URL: "https://example.netlify.app",
  HEAD: "main",
  QAWOLF_API_KEY: "secret",
  QAWOLF_WORKSPACE_ID: "ws_123",
  REPOSITORY_URL: "https://github.com/acme/web",
};

function makeUtils(): {
  failPlugin: ReturnType<typeof vi.fn>;
  show: ReturnType<typeof vi.fn>;
  utils: NetlifyPluginUtils;
} {
  const failPlugin = vi.fn();
  const show = vi.fn();
  return {
    failPlugin,
    show,
    utils: {
      build: { failPlugin },
      git: {
        commits: [
          {
            author: { name: "Ada" },
            message: "Release 2.0",
            sha: "abc1234",
          },
        ],
      },
      status: { show },
    },
  };
}

function makeClient({
  reportStatus = vi.fn<DeploymentClient["reportStatus"]>().mockResolvedValue({
    deployment: {
      id: "dep_1",
      status: "success",
      url: "https://app.qawolf.com/environments/env_1/runs",
    },
    outcome: "reported",
  }),
  waitForVerdict = vi.fn<DeploymentClient["waitForVerdict"]>(),
}: Partial<DeploymentClient> = {}): DeploymentClient {
  return { reportStatus, waitForVerdict };
}

describe("runPlugin", () => {
  it("reports the deployment without waiting by default", async () => {
    const { failPlugin, show, utils } = makeUtils();
    const client = makeClient();

    await runPlugin(
      { inputs: {}, utils },
      {
        createClient: () => client,
        env: baseEnv,
        log: () => {},
      },
    );

    expect(client.reportStatus).toHaveBeenCalledTimes(1);
    expect(client.waitForVerdict).not.toHaveBeenCalled();
    expect(failPlugin).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith({
      summary: "Deployment reported to 'production'",
      text: "Deployment dep_1\nhttps://app.qawolf.com/environments/env_1/runs",
      title: "QA Wolf",
    });
  });

  it("skips without creating an API client when QAWOLF_SKIP is true", async () => {
    const { failPlugin, show, utils } = makeUtils();
    const createClient = vi.fn();

    await runPlugin(
      { inputs: {}, utils },
      {
        createClient,
        env: { ...baseEnv, QAWOLF_SKIP: "true" },
        log: () => {},
      },
    );

    expect(createClient).not.toHaveBeenCalled();
    expect(failPlugin).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith({
      summary: "Skipped",
      text: "QAWOLF_SKIP=true",
      title: "QA Wolf",
    });
  });

  it("fails the plugin cleanly on invalid config without calling the API", async () => {
    const { failPlugin, show, utils } = makeUtils();
    const createClient = vi.fn();

    await runPlugin(
      { inputs: {}, utils },
      {
        createClient,
        env: { ...baseEnv, QAWOLF_API_KEY: undefined },
        log: () => {},
      },
    );

    expect(createClient).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
    expect(failPlugin).toHaveBeenCalledWith(
      "🐺 QA Wolf: QAWOLF_API_KEY environment variable is required.",
    );
  });

  it("fails the plugin when QA Wolf refuses the deployment report", async () => {
    const { failPlugin, utils } = makeUtils();
    const reportStatus = vi
      .fn<DeploymentClient["reportStatus"]>()
      .mockResolvedValue({
        message: "invalid key",
        outcome: "unauthorized",
      } satisfies ReportDeploymentResult);

    await runPlugin(
      { inputs: {}, utils },
      {
        createClient: () => makeClient({ reportStatus }),
        env: baseEnv,
        log: () => {},
      },
    );

    expect(failPlugin).toHaveBeenCalledWith(
      "🐺 QA Wolf: QA Wolf refused the deployment report (unauthorized): invalid key.",
    );
  });

  it("waits for a passing verdict when waitForVerdict is true", async () => {
    const { failPlugin, show, utils } = makeUtils();
    const verdict: DeploymentVerdict = {
      deploymentId: "dep_1",
      outcome: "passed",
      runs: [
        {
          blockingBugCount: 0,
          runId: "run_1",
          runUrl: "https://app.qawolf.com/runs/run_1",
          status: "passed",
          triggerName: "Production",
        },
      ],
    };
    const client = makeClient({
      waitForVerdict: vi
        .fn<DeploymentClient["waitForVerdict"]>()
        .mockResolvedValue(verdict),
    });

    await runPlugin(
      { inputs: { waitForVerdict: true }, utils },
      {
        createClient: () => client,
        env: baseEnv,
        log: () => {},
      },
    );

    expect(client.waitForVerdict).toHaveBeenCalledTimes(1);
    expect(failPlugin).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith({
      summary: "QA Wolf found no blocking bug.",
      text: "https://app.qawolf.com/runs/run_1",
      title: "QA Wolf",
    });
  });

  it("fails the plugin on a failed verdict with run link", async () => {
    const { failPlugin, utils } = makeUtils();
    const verdict: DeploymentVerdict = {
      blockingBugCount: 2,
      deploymentId: "dep_1",
      outcome: "failed",
      runs: [
        {
          blockingBugCount: 2,
          runId: "run_2",
          runUrl: "https://app.qawolf.com/runs/run_2",
          status: "failed",
          triggerName: "Production",
        },
      ],
    };
    const client = makeClient({
      waitForVerdict: vi
        .fn<DeploymentClient["waitForVerdict"]>()
        .mockResolvedValue(verdict),
    });

    await runPlugin(
      { inputs: { waitForVerdict: true }, utils },
      {
        createClient: () => client,
        env: baseEnv,
        log: () => {},
      },
    );

    expect(failPlugin).toHaveBeenCalledWith(
      "🐺 QA Wolf: QA Wolf found 2 blocking bugs. https://app.qawolf.com/runs/run_2",
    );
  });

  it("honors onNotTested policy", async () => {
    const { failPlugin, show, utils } = makeUtils();
    const verdict: DeploymentVerdict = {
      deploymentId: "dep_1",
      outcome: "not-tested",
      reason: "no-trigger-matched",
      triggers: [],
    };
    const client = makeClient({
      waitForVerdict: vi
        .fn<DeploymentClient["waitForVerdict"]>()
        .mockResolvedValue(verdict),
    });

    await runPlugin(
      { inputs: { onNotTested: "pass", waitForVerdict: true }, utils },
      {
        createClient: () => client,
        env: baseEnv,
        log: () => {},
      },
    );

    expect(failPlugin).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith({
      summary: "Nothing tested this deployment: no loop matched it.",
      text: "https://app.qawolf.com/environments/env_1/runs",
      title: "QA Wolf",
    });
  });

  it("polls again when onNeedsReview is wait until the run settles", async () => {
    const { failPlugin, show, utils } = makeUtils();
    let now = 1_000;
    const waitForVerdict = vi
      .fn<DeploymentClient["waitForVerdict"]>()
      .mockResolvedValueOnce({
        deploymentId: "dep_1",
        outcome: "needs-review",
        runs: [
          {
            blockingBugCount: 0,
            runId: "run_3",
            runUrl: "https://app.qawolf.com/runs/run_3",
            status: "failed",
            triggerName: "Production",
          },
        ],
      })
      .mockResolvedValueOnce({
        deploymentId: "dep_1",
        outcome: "passed",
        runs: [
          {
            blockingBugCount: 0,
            runId: "run_3",
            runUrl: "https://app.qawolf.com/runs/run_3",
            status: "passed",
            triggerName: "Production",
          },
        ],
      });

    await runPlugin(
      {
        inputs: {
          onNeedsReview: "wait",
          timeout: "5m",
          waitForVerdict: true,
        },
        utils,
      },
      {
        clock: {
          now: () => now,
          sleep: async (ms) => {
            now += ms;
          },
        },
        createClient: () => makeClient({ waitForVerdict }),
        env: baseEnv,
        log: () => {},
      },
    );

    expect(waitForVerdict).toHaveBeenCalledTimes(2);
    expect(failPlugin).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith({
      summary: "QA Wolf found no blocking bug.",
      text: "https://app.qawolf.com/runs/run_3",
      title: "QA Wolf",
    });
  });

  it("handles a throwing utils.git getter when deploying outside a git repo", async () => {
    const failPlugin = vi.fn();
    const show = vi.fn();
    const client = makeClient();
    const utils: NetlifyPluginUtils = {
      build: { failPlugin },
      get git(): never {
        throw new Error("fatal: not a git repository");
      },
      status: { show },
    };

    await runPlugin(
      { inputs: {}, utils },
      {
        createClient: () => client,
        env: baseEnv,
        log: () => {},
      },
    );

    expect(failPlugin).not.toHaveBeenCalled();
    expect(client.reportStatus).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalled();
  });
});
