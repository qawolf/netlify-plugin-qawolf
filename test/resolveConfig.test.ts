import { describe, expect, it } from "vitest";

import { resolveConfig } from "../src/resolveConfig.js";
import type { EnvRecord, NetlifyGitCommit } from "../src/types.js";

const baseEnv: EnvRecord = {
  BRANCH: "main",
  COMMIT_REF: "abc1234def5678",
  CONTEXT: "production",
  DEPLOY_ID: "65f1a2b3c4d5e6f7a8b9c0d1",
  DEPLOY_PRIME_URL: "https://example.netlify.app",
  DEPLOY_URL: "https://65f1a2b3c4d5e6f7a8b9c0d1--example.netlify.app",
  HEAD: "main",
  QAWOLF_API_KEY: "qawolf_secret_key",
  QAWOLF_WORKSPACE_ID: "ws_123",
  REPOSITORY_URL: "https://github.com/acme/web.git",
  SITE_NAME: "acme-web",
};

const sampleCommits: NetlifyGitCommit[] = [
  {
    author: { name: "Ada Lovelace" },
    message: "Ship checkout redesign",
    sha: "abc1234def5678",
  },
];

describe("resolveConfig", () => {
  it("resolves a production Netlify deploy with git metadata", () => {
    const result = resolveConfig({
      commits: sampleCommits,
      env: baseEnv,
      inputs: {},
    });

    expect(result).toEqual({
      config: {
        apiKey: "qawolf_secret_key",
        baseUrl: "https://app.qawolf.com",
        environmentLabel: "production",
        report: {
          deployTarget: "https://example.netlify.app",
          environment: { name: "production" },
          metadata: {
            commitAuthorName: "Ada Lovelace",
            commitMessage: "Ship checkout redesign",
            commitSha: "abc1234def5678",
            commitUrl: "https://github.com/acme/web/commit/abc1234def5678",
            ref: "main",
            repository: "acme/web",
          },
          providerDeploymentId: "netlify_65f1a2b3c4d5e6f7a8b9c0d1",
          status: "success",
          workspaceId: "ws_123",
        },
        waitForVerdict: undefined,
      },
      kind: "run",
    });
  });

  it("derives an ephemeral PR environment on deploy-preview", () => {
    const result = resolveConfig({
      env: {
        ...baseEnv,
        BRANCH: "feat/new-nav",
        CONTEXT: "deploy-preview",
        DEPLOY_PRIME_URL: "https://deploy-preview-42--acme-web.netlify.app",
        HEAD: "feat/new-nav",
        PULL_REQUEST: "true",
        REVIEW_ID: "42",
      },
      inputs: {
        baseEnvironment: "production",
      },
    });

    expect(result.kind).toBe("run");
    if (result.kind !== "run") return;

    expect(result.config.report.environment).toEqual({
      baseEphemeralEnvironment: "production",
      ephemeral: true,
      name: "acme-web-pr-42",
    });
    expect(result.config.report.metadata).toMatchObject({
      pullRequestNumber: 42,
      ref: "feat/new-nav",
      repository: "acme/web",
    });
  });

  it("falls back to SITE_NAME and omits pullRequestNumber when REPOSITORY_URL is absent", () => {
    const result = resolveConfig({
      env: {
        ...baseEnv,
        CONTEXT: "deploy-preview",
        PULL_REQUEST: "true",
        REPOSITORY_URL: undefined,
        REVIEW_ID: "17",
      },
    });

    expect(result.kind).toBe("run");
    if (result.kind !== "run") return;

    expect(result.config.report.environment).toEqual({
      ephemeral: true,
      name: "acme-web-pr-17",
    });
    expect(result.config.report.metadata?.pullRequestNumber).toBeUndefined();
    expect(result.config.report.metadata?.repository).toBeUndefined();
  });

  it("skips when QAWOLF_SKIP or skip input is enabled", () => {
    expect(
      resolveConfig({
        env: { ...baseEnv, QAWOLF_SKIP: "true" },
      }),
    ).toEqual({
      kind: "skip",
      reason: "QAWOLF_SKIP=true",
    });

    expect(
      resolveConfig({
        env: baseEnv,
        inputs: { skip: true },
      }),
    ).toEqual({
      kind: "skip",
      reason: "Plugin input skip is true.",
    });
  });

  it("filters by configured contexts", () => {
    const skipped = resolveConfig({
      env: { ...baseEnv, CONTEXT: "branch-deploy" },
      inputs: { contexts: ["production", "deploy-preview"] },
    });
    expect(skipped.kind).toBe("skip");

    const allowed = resolveConfig({
      env: { ...baseEnv, CONTEXT: "deploy-preview" },
      inputs: { contexts: "production, deploy-preview" },
    });
    expect(allowed.kind).toBe("run");
  });

  it("supports explicit environment, service, environmentVariables, and waitForVerdict options", () => {
    const result = resolveConfig({
      env: baseEnv,
      inputs: {
        baseEnvironment: "production",
        baseUrl: "https://staging.qawolf.com",
        deploymentId: "custom-deploy-1",
        deploymentUrl: "https://custom.example.com",
        environment: "preview-checkout",
        environmentVariables: '{"FEATURE_FLAG":"on"}',
        ephemeralEnvironment: true,
        onNeedsReview: "wait",
        onNotTested: "pass",
        onSuperseded: "pass",
        service: "web-app",
        timeout: "30m",
        waitForVerdict: true,
        workspaceId: "ws_override",
      },
    });

    expect(result.kind).toBe("run");
    if (result.kind !== "run") return;

    expect(result.config.baseUrl).toBe("https://staging.qawolf.com");
    expect(result.config.report).toMatchObject({
      deployTarget: "https://custom.example.com",
      environment: {
        baseEphemeralEnvironment: "production",
        ephemeral: true,
        name: "preview-checkout",
      },
      environmentVariables: { FEATURE_FLAG: "on" },
      providerDeploymentId: "custom-deploy-1",
      service: "web-app",
      workspaceId: "ws_override",
    });
    expect(result.config.waitForVerdict).toEqual({
      policy: {
        onNeedsReview: "wait",
        onNotTested: "pass",
        onSuperseded: "pass",
      },
      timeoutMs: 30 * 60 * 1000,
    });
  });

  it("returns actionable errors for invalid configuration", () => {
    expect(
      resolveConfig({ env: { ...baseEnv, QAWOLF_API_KEY: undefined } }),
    ).toEqual({
      kind: "error",
      message: "QAWOLF_API_KEY environment variable is required.",
    });

    expect(
      resolveConfig({ env: { ...baseEnv, QAWOLF_WORKSPACE_ID: undefined } }),
    ).toEqual({
      kind: "error",
      message:
        "workspaceId input or QAWOLF_WORKSPACE_ID environment variable is required.",
    });

    expect(
      resolveConfig({
        env: baseEnv,
        inputs: { baseEnvironment: "production" },
      }),
    ).toEqual({
      kind: "error",
      message:
        "baseEnvironment is only valid when ephemeralEnvironment is true (or on a deploy-preview without an explicit environment).",
    });

    expect(
      resolveConfig({
        env: baseEnv,
        inputs: { timeout: "30", waitForVerdict: true },
      }),
    ).toEqual({
      kind: "error",
      message:
        "timeout '30' is not a valid duration (use values like 15m, 30m, 1h, or 900s).",
    });

    expect(
      resolveConfig({
        env: baseEnv,
        inputs: { environmentVariables: { BAD: 123 } },
      }),
    ).toEqual({
      kind: "error",
      message: "environmentVariables.BAD must be a string.",
    });
  });
});
