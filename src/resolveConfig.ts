import type { ReportDeploymentParams } from "@qawolf/ci-sdk";
import slugify from "slugify";

import { parseDuration } from "./parseDuration.js";
import { buildCommitUrl, parseRepositoryUrl } from "./parseRepositoryUrl.js";
import type {
  EnvRecord,
  NetlifyGitCommit,
  NetlifyPluginInputs,
  ResolveConfigResult,
  VerdictWaitOptions,
} from "./types.js";

const DEFAULT_BASE_URL = "https://app.qawolf.com";
const DEFAULT_WAIT_TIMEOUT = "15m";
const MAX_IDENTIFIER_LENGTH = 255;
const MAX_COMMIT_MESSAGE_LENGTH = 2048;

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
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

function parseContexts(value: unknown): string[] | { error: string } {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (const item of value) {
      const normalized = nonEmptyString(item);
      if (!normalized) {
        return { error: "contexts entries must be non-empty strings." };
      }
      items.push(normalized);
    }
    return items;
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return { error: "contexts must be an array of strings." };
}

function parseEnvironmentVariables(
  value: unknown,
): Record<string, string> | undefined | { error: string } {
  if (value === undefined || value === null || value === "") return undefined;

  let raw: unknown = value;
  if (typeof value === "string") {
    try {
      raw = JSON.parse(value);
    } catch {
      return {
        error:
          "environmentVariables must be a key-value map or valid JSON object.",
      };
    }
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      error:
        "environmentVariables must be a flat object mapping strings to strings.",
    };
  }

  const record: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val !== "string") {
      return {
        error: `environmentVariables.${key} must be a string.`,
      };
    }
    record[key] = val;
  }

  return Object.keys(record).length > 0 ? record : undefined;
}

function parseEnum<const T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
  fieldName: string,
): T | { error: string } {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase() as T;
    if (allowed.includes(normalized)) return normalized;
  }
  return {
    error: `${fieldName} must be one of: ${allowed.join(", ")}.`,
  };
}

function parseOptionalBoolean(
  value: unknown,
  fieldName: string,
): boolean | undefined | { error: string } {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return { error: `${fieldName} must be a boolean.` };
}

function resolveWaitOptions(
  inputs: NetlifyPluginInputs,
): VerdictWaitOptions | undefined | { error: string } {
  const wait = parseOptionalBoolean(inputs.waitForVerdict, "waitForVerdict");
  if (typeof wait === "object") return wait;
  if (!wait) return undefined;

  const rawTimeout = nonEmptyString(inputs.timeout) ?? DEFAULT_WAIT_TIMEOUT;
  const timeoutMs = parseDuration(rawTimeout);
  if (timeoutMs === "invalid") {
    return {
      error: `timeout '${rawTimeout}' is not a valid duration (use values like 15m, 30m, 1h, or 900s).`,
    };
  }

  const onNotTested = parseEnum(
    inputs.onNotTested,
    ["fail", "pass"],
    "fail",
    "onNotTested",
  );
  if (typeof onNotTested === "object") return onNotTested;

  const onSuperseded = parseEnum(
    inputs.onSuperseded,
    ["fail", "pass"],
    "fail",
    "onSuperseded",
  );
  if (typeof onSuperseded === "object") return onSuperseded;

  const onNeedsReview = parseEnum(
    inputs.onNeedsReview,
    ["fail", "wait"],
    "fail",
    "onNeedsReview",
  );
  if (typeof onNeedsReview === "object") return onNeedsReview;

  return {
    policy: {
      onNeedsReview,
      onNotTested,
      onSuperseded,
    },
    timeoutMs,
  };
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
  baseEnvironment,
  context,
  ephemeralInput,
  explicitEnvironment,
  pullRequestNumber,
  repository,
  siteName,
}: {
  baseEnvironment: string | undefined;
  context: string | undefined;
  ephemeralInput: boolean | undefined;
  explicitEnvironment: string | undefined;
  pullRequestNumber: number | undefined;
  repository: string | undefined;
  siteName: string | undefined;
}):
  | {
      environment: Extract<
        NonNullable<ReportDeploymentParams["environment"]>,
        { name: string }
      >;
    }
  | { error: string } {
  const isDeployPreviewPr =
    !explicitEnvironment &&
    context === "deploy-preview" &&
    pullRequestNumber !== undefined;

  const name =
    explicitEnvironment ??
    (isDeployPreviewPr
      ? buildPullRequestEnvironmentName({
          pullRequestNumber,
          repository,
          siteName,
        })
      : context);

  if (!name) {
    return {
      error:
        "Could not determine a QA Wolf environment. Set the 'environment' input or QAWOLF_ENVIRONMENT.",
    };
  }

  if (name.length > MAX_IDENTIFIER_LENGTH) {
    return {
      error: `environment name must be at most ${MAX_IDENTIFIER_LENGTH} characters.`,
    };
  }

  const ephemeral = ephemeralInput ?? isDeployPreviewPr;
  if (baseEnvironment && !ephemeral) {
    return {
      error:
        "baseEnvironment is only valid when ephemeralEnvironment is true (or on a deploy-preview without an explicit environment).",
    };
  }

  if (ephemeral) {
    return {
      environment: {
        ...(baseEnvironment
          ? { baseEphemeralEnvironment: baseEnvironment }
          : {}),
        ephemeral: true,
        name,
      },
    };
  }

  return { environment: { name } };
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
  const rawMessage = nonEmptyString(commit?.message);
  const commitMessage = rawMessage?.slice(0, MAX_COMMIT_MESSAGE_LENGTH);
  const rawAuthor =
    nonEmptyString(commit?.author?.name) ??
    nonEmptyString(commit?.committer?.name);
  const commitAuthorName = rawAuthor?.slice(0, MAX_IDENTIFIER_LENGTH);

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
    // The QA Wolf API requires `repository` whenever `pullRequestNumber` is sent.
    ...(pullRequestNumber !== undefined && repository
      ? { pullRequestNumber }
      : {}),
    ...(ref ? { ref } : {}),
    ...(repository ? { repository } : {}),
  };

  return Object.keys(metadata).length > 0 ? metadata : undefined;
}

export function resolveConfig({
  commits,
  env,
  inputs = {},
}: {
  commits?: NetlifyGitCommit[];
  env: EnvRecord;
  inputs?: NetlifyPluginInputs;
}): ResolveConfigResult {
  const skipInput = parseOptionalBoolean(inputs.skip, "skip");
  if (typeof skipInput === "object") {
    return { kind: "error", message: skipInput.error };
  }
  if (skipInput) {
    return { kind: "skip", reason: "Plugin input skip is true." };
  }
  if (isTruthyFlag(env.QAWOLF_SKIP)) {
    return { kind: "skip", reason: `QAWOLF_SKIP=${env.QAWOLF_SKIP}` };
  }

  const context = nonEmptyString(env.CONTEXT);
  const contexts = parseContexts(inputs.contexts);
  if ("error" in contexts) {
    return { kind: "error", message: contexts.error };
  }
  if (contexts.length > 0 && (!context || !contexts.includes(context))) {
    return {
      kind: "skip",
      reason: `Deploy context '${context ?? "unknown"}' is not in configured contexts (${contexts.join(", ")}).`,
    };
  }

  const apiKey = nonEmptyString(env.QAWOLF_API_KEY);
  if (!apiKey) {
    return {
      kind: "error",
      message: "QAWOLF_API_KEY environment variable is required.",
    };
  }

  const workspaceId =
    nonEmptyString(inputs.workspaceId) ??
    nonEmptyString(env.QAWOLF_WORKSPACE_ID);
  if (!workspaceId) {
    return {
      kind: "error",
      message:
        "workspaceId input or QAWOLF_WORKSPACE_ID environment variable is required.",
    };
  }

  const baseUrl =
    nonEmptyString(inputs.baseUrl) ??
    nonEmptyString(env.QAWOLF_BASE_URL) ??
    nonEmptyString(env.QAWOLF_URL) ??
    DEFAULT_BASE_URL;
  if (!isHttpUrl(baseUrl)) {
    return {
      kind: "error",
      message: `baseUrl '${baseUrl}' must be a valid http or https URL.`,
    };
  }

  const explicitDeploymentId = nonEmptyString(inputs.deploymentId);
  const netlifyDeployId = nonEmptyString(env.DEPLOY_ID);
  const providerDeploymentId =
    explicitDeploymentId ??
    (netlifyDeployId ? `netlify_${netlifyDeployId}` : undefined);
  if (!providerDeploymentId) {
    return {
      kind: "error",
      message:
        "Could not determine a deployment id. Set the 'deploymentId' input when DEPLOY_ID is not present.",
    };
  }
  if (providerDeploymentId.length > MAX_IDENTIFIER_LENGTH) {
    return {
      kind: "error",
      message: `deploymentId must be at most ${MAX_IDENTIFIER_LENGTH} characters.`,
    };
  }

  const deployTarget =
    nonEmptyString(inputs.deploymentUrl) ??
    nonEmptyString(env.DEPLOY_PRIME_URL) ??
    nonEmptyString(env.DEPLOY_URL) ??
    nonEmptyString(env.URL);
  if (!deployTarget) {
    return {
      kind: "error",
      message:
        "Could not determine deployment URL. Set the 'deploymentUrl' input when DEPLOY_PRIME_URL/DEPLOY_URL is not present.",
    };
  }
  if (!isHttpUrl(deployTarget)) {
    return {
      kind: "error",
      message: `deploymentUrl '${deployTarget}' must be a valid http or https URL.`,
    };
  }

  const ephemeralInput = parseOptionalBoolean(
    inputs.ephemeralEnvironment,
    "ephemeralEnvironment",
  );
  if (typeof ephemeralInput === "object") {
    return { kind: "error", message: ephemeralInput.error };
  }

  const baseEnvironment = nonEmptyString(inputs.baseEnvironment);
  const explicitEnvironment =
    nonEmptyString(inputs.environment) ??
    nonEmptyString(env.QAWOLF_ENVIRONMENT);
  const repositoryInfo = parseRepositoryUrl(env.REPOSITORY_URL);
  const isPullRequest = env.PULL_REQUEST?.trim().toLowerCase() !== "false";
  const pullRequestNumber = isPullRequest
    ? parsePositiveInt(env.REVIEW_ID)
    : undefined;

  const resolvedEnv = resolveEnvironment({
    baseEnvironment,
    context,
    ephemeralInput,
    explicitEnvironment,
    pullRequestNumber,
    repository: repositoryInfo?.repository,
    siteName: nonEmptyString(env.SITE_NAME),
  });
  if ("error" in resolvedEnv) {
    return { kind: "error", message: resolvedEnv.error };
  }

  const environmentVariables = parseEnvironmentVariables(
    inputs.environmentVariables,
  );
  if (environmentVariables && "error" in environmentVariables) {
    return { kind: "error", message: environmentVariables.error };
  }

  const waitForVerdict = resolveWaitOptions(inputs);
  if (waitForVerdict && "error" in waitForVerdict) {
    return { kind: "error", message: waitForVerdict.error };
  }

  const service = nonEmptyString(inputs.service);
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
      environmentLabel: resolvedEnv.environment.name,
      report,
      waitForVerdict,
    },
    kind: "run",
  };
}
