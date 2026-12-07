import type { ReportDeploymentParams } from "@qawolf/ci-sdk";
import slugify from "slugify";

import {
  DEFAULT_QAWOLF_BASE_URL,
  QAWOLF_ENV_FORWARD_PREFIX,
} from "../schema/constants.js";
import { DEFAULT_SITE_CONFIG, type SiteConfig } from "../schema/siteConfig.js";
import type { TeamConfig } from "../schema/teamConfig.js";
import { parseDuration } from "./parseDuration.js";
import { buildCommitUrl, parseRepositoryUrl } from "./parseRepositoryUrl.js";
import type {
  EnvRecord,
  NetlifyGitCommit,
  ResolveBuildConfigResult,
  VerdictWaitOptions,
} from "./types.js";

const MAX_IDENTIFIER_LENGTH = 255;
const MAX_COMMIT_MESSAGE_LENGTH = 2048;

function nonEmptyString(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function isTruthyFlag(value: string | undefined): boolean {
  if (!value) return false;
  return ["1", "true", "t"].includes(value.trim().toLowerCase());
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function parsePositiveInt(value: string | undefined): number | undefined {
  const trimmed = value?.trim();
  if (!trimmed || !/^\d+$/u.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function buildPullRequestEnvironmentName({
  pullRequestNumber,
  repository,
  siteName,
}: {
  pullRequestNumber: number;
  repository: string | undefined;
  siteName: string | undefined;
}): string {
  const prefix = repository
    ? repository.replaceAll("/", "-")
    : (siteName ?? "netlify");
  return slugify(`${prefix}-pr-${pullRequestNumber}`, { lower: true }).slice(
    0,
    MAX_IDENTIFIER_LENGTH,
  );
}

function resolveEnvironment({
  branch,
  context,
  pullRequestNumber,
  repository,
  siteConfig,
  siteName,
  envOverride,
}: {
  branch: string | undefined;
  context: string | undefined;
  envOverride: string | undefined;
  pullRequestNumber: number | undefined;
  repository: string | undefined;
  siteConfig: SiteConfig;
  siteName: string | undefined;
}):
  | {
      environment: Extract<
        NonNullable<ReportDeploymentParams["environment"]>,
        { name: string }
      >;
    }
  | { error: string } {
  const explicitEnvironment =
    nonEmptyString(siteConfig.environment) ?? envOverride;
  const baseEnvironment = nonEmptyString(siteConfig.baseEnvironment);

  const isDeployPreviewPr =
    !explicitEnvironment &&
    context === "deploy-preview" &&
    pullRequestNumber !== undefined;

  let derivedName: string | undefined;
  if (explicitEnvironment) {
    derivedName = explicitEnvironment;
  } else if (isDeployPreviewPr) {
    derivedName = buildPullRequestEnvironmentName({
      pullRequestNumber,
      repository,
      siteName,
    });
  } else if (
    context === "branch-deploy" &&
    siteConfig.branchEnvironmentMode === "branch" &&
    branch
  ) {
    derivedName = branch;
  } else {
    derivedName = context;
  }

  if (!derivedName) {
    return {
      error:
        "Could not determine a QA Wolf environment. Configure one in Site Configuration or set QAWOLF_ENVIRONMENT.",
    };
  }

  if (derivedName.length > MAX_IDENTIFIER_LENGTH) {
    return {
      error: `Environment name must be at most ${MAX_IDENTIFIER_LENGTH} characters.`,
    };
  }

  const ephemeral = siteConfig.ephemeralEnvironment ?? isDeployPreviewPr;
  if (baseEnvironment && !ephemeral) {
    return {
      error:
        "baseEnvironment is only valid for ephemeral environments (such as deploy previews or when ephemeralEnvironment is true).",
    };
  }

  if (ephemeral) {
    return {
      environment: {
        ...(baseEnvironment
          ? { baseEphemeralEnvironment: baseEnvironment }
          : {}),
        ephemeral: true,
        name: derivedName,
      },
    };
  }

  return { environment: { name: derivedName } };
}

function resolveDeployTarget(
  siteConfig: SiteConfig,
  env: EnvRecord,
): string | undefined {
  const explicit = nonEmptyString(siteConfig.deploymentUrl);
  if (explicit) return explicit;
  if (siteConfig.deployUrlSource === "unique") {
    return (
      nonEmptyString(env.DEPLOY_URL) ??
      nonEmptyString(env.DEPLOY_PRIME_URL) ??
      nonEmptyString(env.URL)
    );
  }
  return (
    nonEmptyString(env.DEPLOY_PRIME_URL) ??
    nonEmptyString(env.DEPLOY_URL) ??
    nonEmptyString(env.URL)
  );
}

function resolveService(
  siteConfig: SiteConfig,
  env: EnvRecord,
): string | undefined {
  const explicit = nonEmptyString(siteConfig.service);
  if (explicit) return explicit;
  if (!siteConfig.autoService) return undefined;

  const packagePath = nonEmptyString(env.PACKAGE_PATH);
  if (packagePath) {
    return slugify(packagePath.replaceAll("/", "-"), { lower: true }).slice(
      0,
      MAX_IDENTIFIER_LENGTH,
    );
  }
  const siteName = nonEmptyString(env.SITE_NAME);
  return siteName
    ? slugify(siteName, { lower: true }).slice(0, MAX_IDENTIFIER_LENGTH)
    : undefined;
}

function collectForwardedEnvVars(
  siteConfig: SiteConfig,
  env: EnvRecord,
): Record<string, string> | undefined {
  const merged: Record<string, string> = {};

  if (siteConfig.forwardEnvPrefix) {
    for (const [key, value] of Object.entries(env)) {
      if (!key.startsWith(QAWOLF_ENV_FORWARD_PREFIX) || value === undefined) {
        continue;
      }
      const stripped = key.slice(QAWOLF_ENV_FORWARD_PREFIX.length);
      if (stripped.length > 0) {
        merged[stripped] = value;
      }
    }
  }

  for (const [key, value] of Object.entries(siteConfig.environmentVariables)) {
    merged[key] = value;
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

function resolveWaitOptions(
  siteConfig: SiteConfig,
): VerdictWaitOptions | undefined | { error: string } {
  if (!siteConfig.waitForVerdict) return undefined;

  const timeoutMs = parseDuration(siteConfig.timeout);
  if (timeoutMs === "invalid") {
    return {
      error: `timeout '${siteConfig.timeout}' is not a valid duration (use values like 15m, 30m, 1h, or 900s).`,
    };
  }

  return {
    policy: {
      onNeedsReview: siteConfig.onNeedsReview,
      onNotTested: siteConfig.onNotTested,
      onSuperseded: siteConfig.onSuperseded,
    },
    timeoutMs,
  };
}

function buildMetadata({
  commits,
  env,
  pullRequestNumber,
  repositoryInfo,
}: {
  commits: NetlifyGitCommit[] | undefined;
  env: EnvRecord;
  pullRequestNumber: number | undefined;
  repositoryInfo: ReturnType<typeof parseRepositoryUrl>;
}): ReportDeploymentParams["metadata"] {
  const commitSha = nonEmptyString(env.COMMIT_REF);
  const ref = nonEmptyString(env.HEAD) ?? nonEmptyString(env.BRANCH);
  const repository = repositoryInfo?.repository;

  const commit = commitSha
    ? commits?.find((entry) => entry.sha === commitSha)
    : undefined;
  const commitMessage = nonEmptyString(commit?.message)?.slice(
    0,
    MAX_COMMIT_MESSAGE_LENGTH,
  );
  const commitAuthorName = (
    nonEmptyString(commit?.author?.name) ??
    nonEmptyString(commit?.committer?.name)
  )?.slice(0, MAX_IDENTIFIER_LENGTH);

  const commitUrl =
    repositoryInfo && commitSha
      ? buildCommitUrl({
          host: repositoryInfo.host,
          repository: repositoryInfo.repository,
          sha: commitSha,
        })
      : undefined;

  const metadata: NonNullable<ReportDeploymentParams["metadata"]> = {
    ...(commitAuthorName ? { commitAuthorName } : {}),
    ...(commitMessage ? { commitMessage } : {}),
    ...(commitSha ? { commitSha } : {}),
    ...(commitUrl ? { commitUrl } : {}),
    ...(pullRequestNumber !== undefined && repository
      ? { pullRequestNumber }
      : {}),
    ...(ref ? { ref } : {}),
    ...(repository ? { repository } : {}),
  };

  return Object.keys(metadata).length > 0 ? metadata : undefined;
}

export function resolveBuildConfig({
  commits,
  env,
  siteConfig = DEFAULT_SITE_CONFIG,
  teamConfig,
}: {
  commits?: NetlifyGitCommit[];
  env: EnvRecord;
  siteConfig?: SiteConfig;
  teamConfig?: Partial<TeamConfig> | null;
}): ResolveBuildConfigResult {
  if (siteConfig.skip) {
    return { kind: "skip", reason: "Site configuration skip is enabled." };
  }
  if (isTruthyFlag(env.QAWOLF_SKIP)) {
    return { kind: "skip", reason: `QAWOLF_SKIP=${env.QAWOLF_SKIP}` };
  }

  const context = nonEmptyString(env.CONTEXT);
  if (
    siteConfig.contexts.length > 0 &&
    (!context || !siteConfig.contexts.includes(context))
  ) {
    return {
      kind: "skip",
      reason: `Deploy context '${context ?? "unknown"}' is not in configured contexts (${siteConfig.contexts.join(", ")}).`,
    };
  }

  const apiKey =
    nonEmptyString(env.QAWOLF_API_KEY) ?? nonEmptyString(teamConfig?.apiKey);
  if (!apiKey) {
    return {
      kind: "error",
      message:
        "QA Wolf API key is required. Configure it in Team Configuration → QA Wolf or set QAWOLF_API_KEY.",
    };
  }

  const workspaceId =
    nonEmptyString(siteConfig.workspaceId) ??
    nonEmptyString(env.QAWOLF_WORKSPACE_ID) ??
    nonEmptyString(teamConfig?.workspaceId);
  if (!workspaceId) {
    return {
      kind: "error",
      message:
        "QA Wolf Workspace ID is required. Configure it in Team/Site Configuration → QA Wolf or set QAWOLF_WORKSPACE_ID.",
    };
  }

  const baseUrl =
    nonEmptyString(env.QAWOLF_BASE_URL) ??
    nonEmptyString(env.QAWOLF_URL) ??
    nonEmptyString(teamConfig?.baseUrl) ??
    DEFAULT_QAWOLF_BASE_URL;
  if (!isHttpUrl(baseUrl)) {
    return {
      kind: "error",
      message: `QA Wolf baseUrl '${baseUrl}' must be a valid http or https URL.`,
    };
  }

  const deployId = nonEmptyString(env.DEPLOY_ID);
  if (!deployId) {
    return {
      kind: "error",
      message: "Netlify DEPLOY_ID environment variable is required.",
    };
  }
  const providerDeploymentId = `netlify_${deployId}`;
  if (providerDeploymentId.length > MAX_IDENTIFIER_LENGTH) {
    return {
      kind: "error",
      message: `Derived deployment id exceeds ${MAX_IDENTIFIER_LENGTH} characters.`,
    };
  }

  const deployTarget = resolveDeployTarget(siteConfig, env);
  if (!deployTarget) {
    return {
      kind: "error",
      message:
        "Could not determine deployment URL from DEPLOY_PRIME_URL, DEPLOY_URL, or site configuration.",
    };
  }
  if (!isHttpUrl(deployTarget)) {
    return {
      kind: "error",
      message: `Deployment URL '${deployTarget}' must be a valid http or https URL.`,
    };
  }

  const repositoryInfo = parseRepositoryUrl(env.REPOSITORY_URL);
  const isPullRequest = env.PULL_REQUEST?.trim().toLowerCase() !== "false";
  const pullRequestNumber = isPullRequest
    ? parsePositiveInt(env.REVIEW_ID)
    : undefined;

  const resolvedEnv = resolveEnvironment({
    branch: nonEmptyString(env.HEAD) ?? nonEmptyString(env.BRANCH),
    context,
    envOverride: nonEmptyString(env.QAWOLF_ENVIRONMENT),
    pullRequestNumber,
    repository: repositoryInfo?.repository,
    siteConfig,
    siteName: nonEmptyString(env.SITE_NAME),
  });
  if ("error" in resolvedEnv) {
    return { kind: "error", message: resolvedEnv.error };
  }

  const waitForVerdict = resolveWaitOptions(siteConfig);
  if (waitForVerdict && "error" in waitForVerdict) {
    return { kind: "error", message: waitForVerdict.error };
  }

  const service = resolveService(siteConfig, env);
  const environmentVariables = collectForwardedEnvVars(siteConfig, env);
  const metadata = buildMetadata({
    commits,
    env,
    pullRequestNumber,
    repositoryInfo,
  });

  const report: ReportDeploymentParams = {
    deployTarget,
    environment: resolvedEnv.environment,
    ...(environmentVariables ? { environmentVariables } : {}),
    ...(metadata ? { metadata } : {}),
    providerDeploymentId,
    ...(service ? { service } : {}),
    status: "success",
    workspaceId,
  };

  return {
    config: {
      apiKey,
      baseUrl,
      changes: siteConfig.changes,
      checkUrlReachability: siteConfig.checkUrlReachability,
      environmentLabel: resolvedEnv.environment.name,
      report,
      reportBuildLifecycle: siteConfig.reportBuildLifecycle,
      waitForVerdict,
      watchPaths: siteConfig.watchPaths,
    },
    kind: "run",
  };
}
