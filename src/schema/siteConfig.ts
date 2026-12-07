import { z } from "zod";

import {
  DEFAULT_PREVIEW_BYPASS_HEADER,
  DEFAULT_WAIT_TIMEOUT,
} from "./constants.js";

export const DeployUrlSourceSchema = z.enum(["prime", "unique"]);
export const BranchEnvironmentModeSchema = z.enum(["context", "branch"]);
export const ChangesModeSchema = z.enum(["none", "since-last-deploy"]);
export const PassOrFailSchema = z.enum(["fail", "pass"]);
export const NeedsReviewPolicySchema = z.enum(["fail", "wait"]);

export const SiteConfigSchema = z.object({
  /** Override QA Wolf workspace ID for this site (defaults to Team config). */
  workspaceId: z.string().trim().optional().default(""),
  /** Explicit QA Wolf environment name/alias for non-preview deploys. */
  environment: z.string().trim().optional().default(""),
  /** Whether an explicit environment should be created as ephemeral. */
  ephemeralEnvironment: z.boolean().optional(),
  /** Base QA Wolf environment copied when creating ephemeral environments (e.g. Deploy Previews). */
  baseEnvironment: z.string().trim().optional().default(""),
  /** How branch deploys (CONTEXT=branch-deploy) choose an environment name. */
  branchEnvironmentMode: BranchEnvironmentModeSchema.default("branch"),
  /** Use canonical DEPLOY_PRIME_URL or immutable per-build DEPLOY_URL. */
  deployUrlSource: DeployUrlSourceSchema.default("prime"),
  /** Optional explicit URL override. */
  deploymentUrl: z.string().trim().optional().default(""),
  /** Service identifier for multi-service environments (defaults to PACKAGE_PATH / SITE_NAME when autoService is true). */
  service: z.string().trim().optional().default(""),
  autoService: z.boolean().default(false),
  /** Optional glob/path prefixes for monorepo filtering via utils.git.fileMatch. */
  watchPaths: z.array(z.string().trim().min(1)).default([]),
  /** Restrict reporting to specific Netlify deploy contexts (empty = all contexts). */
  contexts: z.array(z.string().trim().min(1)).default([]),
  /** Collect commit + changed file paths for QA Wolf Smart Smoke Suites. */
  changes: ChangesModeSchema.default("since-last-deploy"),
  /** Report pending in onPreBuild and failure in onError in addition to success in onSuccess. */
  reportBuildLifecycle: z.boolean().default(true),
  /** Forward Netlify env vars prefixed with QAWOLF_ENV_ (stripping prefix) into QA Wolf runs. */
  forwardEnvPrefix: z.boolean().default(true),
  /** Additional static key-value overrides sent as environmentVariables. */
  environmentVariables: z.record(z.string(), z.string()).default({}),
  /** Warn before reporting if the deploy URL returns HTTP 401/403 (e.g. password-protected preview). */
  checkUrlReachability: z.boolean().default(true),
  /** Wait for QA Wolf's test verdict in onSuccess (opt-in). */
  waitForVerdict: z.boolean().default(false),
  timeout: z.string().trim().default(DEFAULT_WAIT_TIMEOUT),
  onNotTested: PassOrFailSchema.default("fail"),
  onSuperseded: PassOrFailSchema.default("fail"),
  onNeedsReview: NeedsReviewPolicySchema.default("fail"),
  /** Inject optional preview-protection bypass Edge Function when enabled. */
  enablePreviewBypassEdgeFunction: z.boolean().default(false),
  previewBypassHeader: z
    .string()
    .trim()
    .min(1)
    .default(DEFAULT_PREVIEW_BYPASS_HEADER),
  skip: z.boolean().default(false),
});

export type SiteConfig = z.infer<typeof SiteConfigSchema>;
export type SiteConfigInput = z.input<typeof SiteConfigSchema>;

export const DEFAULT_SITE_CONFIG: SiteConfig = SiteConfigSchema.parse({});
