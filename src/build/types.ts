import type { ReportDeploymentParams } from "@qawolf/ci-sdk";

import type { ChangesModeSchema } from "../schema/siteConfig.js";
import type { z } from "zod";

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

export type NetlifyGitFileMatchResult = {
  created: string[];
  deleted: string[];
  edited: string[];
  modified: string[];
};

export type NetlifyGitUtils = {
  commits?: NetlifyGitCommit[];
  fileMatch?: (...patterns: string[]) => NetlifyGitFileMatchResult;
};

export type NetlifyBuildUtils = {
  build: {
    failPlugin: (message: string, options?: { error?: Error }) => void;
  };
  git?: NetlifyGitUtils;
  status: {
    show: (options: { summary: string; text?: string; title?: string }) => void;
  };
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

export type ResolvedBuildConfig = {
  apiKey: string;
  baseUrl: string;
  changes: z.infer<typeof ChangesModeSchema>;
  checkUrlReachability: boolean;
  environmentLabel: string;
  report: ReportDeploymentParams;
  reportBuildLifecycle: boolean;
  waitForVerdict: VerdictWaitOptions | undefined;
  watchPaths: string[];
};

export type ResolveBuildConfigResult =
  | { kind: "skip"; reason: string }
  | { kind: "error"; message: string }
  | { config: ResolvedBuildConfig; kind: "run" };
