import type { ReportDeploymentParams } from "@qawolf/ci-sdk";

export type NetlifyGitCommit = {
  author?: {
    date?: string;
    email?: string;
    name?: string;
  };
  committer?: {
    date?: string;
    email?: string;
    name?: string;
  };
  message?: string;
  sha?: string;
};

export type NetlifyPluginUtils = {
  build: {
    failPlugin: (message: string, options?: { error?: Error }) => void;
  };
  git?: {
    commits?: NetlifyGitCommit[];
  };
  status: {
    show: (options: { summary: string; text?: string; title?: string }) => void;
  };
};

export type NetlifyPluginInputs = {
  baseEnvironment?: unknown;
  baseUrl?: unknown;
  contexts?: unknown;
  deploymentId?: unknown;
  deploymentUrl?: unknown;
  environment?: unknown;
  environmentVariables?: unknown;
  ephemeralEnvironment?: unknown;
  onNeedsReview?: unknown;
  onNotTested?: unknown;
  onSuperseded?: unknown;
  service?: unknown;
  skip?: unknown;
  timeout?: unknown;
  waitForVerdict?: unknown;
  workspaceId?: unknown;
};

export type NetlifyOnSuccessArgs = {
  inputs?: NetlifyPluginInputs;
  utils: NetlifyPluginUtils;
};

export type EnvRecord = Record<string, string | undefined>;

export type VerdictPolicy = {
  onNeedsReview: "fail" | "wait";
  onNotTested: "fail" | "pass";
  onSuperseded: "fail" | "pass";
};

export type VerdictWaitOptions = {
  policy: VerdictPolicy;
  timeoutMs: number;
};

export type ResolvedPluginConfig = {
  apiKey: string;
  baseUrl: string;
  environmentLabel: string;
  report: ReportDeploymentParams;
  waitForVerdict: VerdictWaitOptions | undefined;
};

export type ResolveConfigResult =
  | { kind: "skip"; reason: string }
  | { kind: "error"; message: string }
  | { config: ResolvedPluginConfig; kind: "run" };
