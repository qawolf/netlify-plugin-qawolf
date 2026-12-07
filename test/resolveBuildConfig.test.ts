import { describe, expect, it } from "vitest";

import { resolveBuildConfig } from "../src/build/resolveBuildConfig.js";
import type { EnvRecord, NetlifyGitCommit } from "../src/build/types.js";
import { SiteConfigSchema } from "../src/schema/siteConfig.js";

const baseEnv: EnvRecord = {
  BRANCH: "main",
  COMMIT_REF: "abc1234def5678",
  CONTEXT: "production",
  DEPLOY_ID: "65f1a2b3c4d5e6f7a8b9c0d1",
  DEPLOY_PRIME_URL: "https://example.netlify.app",
  DEPLOY_URL: "https://65f1a2b3c4d5e6f7a8b9c0d1--example.netlify.app",
  HEAD: "main",
  PACKAGE_PATH: "apps/storefront",
  REPOSITORY_URL: "https://github.com/acme/web.git",
  SITE_NAME: "acme-web",
};

const teamConfig = {
  apiKey: "qawolf_team_key",
  baseUrl: "https://app.qawolf.com",
  workspaceId: "ws_team",
};

const commits: NetlifyGitCommit[] = [
  {
    author: { name: "Ada Lovelace" },
    message: "Ship checkout redesign",
    sha: "abc1234def5678",
  },
];

describe("resolveBuildConfig", () => {
  it("merges team config, site config, and Netlify env vars", () => {
    const result = resolveBuildConfig({
      commits,
      env: baseEnv,
      siteConfig: SiteConfigSchema.parse({}),
      teamConfig,
    });

    expect(result.kind).toBe("run");
    if (result.kind !== "run") return;

    expect(result.config.report).toEqual({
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
      workspaceId: "ws_team",
    });
  });

  it("maps branch-deploy to git branch by default and supports context mode", () => {
    const branchMode = resolveBuildConfig({
      env: {
        ...baseEnv,
        BRANCH: "staging",
        CONTEXT: "branch-deploy",
        HEAD: "staging",
      },
      siteConfig: SiteConfigSchema.parse({ branchEnvironmentMode: "branch" }),
      teamConfig,
    });
    expect(branchMode.kind).toBe("run");
    if (branchMode.kind === "run") {
      expect(branchMode.config.report.environment).toEqual({ name: "staging" });
    }

    const contextMode = resolveBuildConfig({
      env: {
        ...baseEnv,
        BRANCH: "staging",
        CONTEXT: "branch-deploy",
        HEAD: "staging",
      },
      siteConfig: SiteConfigSchema.parse({ branchEnvironmentMode: "context" }),
      teamConfig,
    });
    expect(contextMode.kind).toBe("run");
    if (contextMode.kind === "run") {
      expect(contextMode.config.report.environment).toEqual({
        name: "branch-deploy",
      });
    }
  });

  it("derives an ephemeral PR environment on deploy-preview and supports immutable DEPLOY_URL", () => {
    const result = resolveBuildConfig({
      env: {
        ...baseEnv,
        BRANCH: "feat/nav",
        CONTEXT: "deploy-preview",
        DEPLOY_PRIME_URL: "https://deploy-preview-42--acme-web.netlify.app",
        DEPLOY_URL: "https://65f1a2b3c4d5e6f7a8b9c0d1--acme-web.netlify.app",
        HEAD: "feat/nav",
        PULL_REQUEST: "true",
        REVIEW_ID: "42",
      },
      siteConfig: SiteConfigSchema.parse({
        autoService: true,
        baseEnvironment: "production",
        deployUrlSource: "unique",
      }),
      teamConfig,
    });

    expect(result.kind).toBe("run");
    if (result.kind !== "run") return;

    expect(result.config.report.deployTarget).toBe(
      "https://65f1a2b3c4d5e6f7a8b9c0d1--acme-web.netlify.app",
    );
    expect(result.config.report.service).toBe("apps-storefront");
    expect(result.config.report.environment).toEqual({
      baseEphemeralEnvironment: "production",
      ephemeral: true,
      name: "acme-web-pr-42",
    });
    expect(result.config.report.metadata).toMatchObject({
      pullRequestNumber: 42,
      repository: "acme/web",
    });
  });

  it("forwards QAWOLF_ENV_* variables and merges static environmentVariables", () => {
    const result = resolveBuildConfig({
      env: {
        ...baseEnv,
        QAWOLF_ENV_PREVIEW_SECRET: "s3cr3t",
        QAWOLF_ENV_TEST_MODE: "e2e",
      },
      siteConfig: SiteConfigSchema.parse({
        environmentVariables: { REGION: "us", TEST_MODE: "override" },
        forwardEnvPrefix: true,
      }),
      teamConfig,
    });

    expect(result.kind).toBe("run");
    if (result.kind !== "run") return;

    expect(result.config.report.environmentVariables).toEqual({
      PREVIEW_SECRET: "s3cr3t",
      REGION: "us",
      TEST_MODE: "override",
    });
  });

  it("skips on skip flag, QAWOLF_SKIP, or excluded context", () => {
    expect(
      resolveBuildConfig({
        env: { ...baseEnv, QAWOLF_SKIP: "1" },
        teamConfig,
      }).kind,
    ).toBe("skip");

    expect(
      resolveBuildConfig({
        env: baseEnv,
        siteConfig: SiteConfigSchema.parse({ contexts: ["deploy-preview"] }),
        teamConfig,
      }).kind,
    ).toBe("skip");
  });

  it("validates required credentials and baseEnvironment rules", () => {
    expect(resolveBuildConfig({ env: baseEnv }).kind).toBe("error");
    expect(
      resolveBuildConfig({
        env: baseEnv,
        siteConfig: SiteConfigSchema.parse({ baseEnvironment: "staging" }),
        teamConfig,
      }),
    ).toEqual({
      kind: "error",
      message:
        "baseEnvironment is only valid for ephemeral environments (such as deploy previews or when ephemeralEnvironment is true).",
    });
  });
});
