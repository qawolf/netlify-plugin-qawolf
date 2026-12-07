import { NetlifyExtension } from "@netlify/sdk";

import {
  runOnError,
  runOnPreBuild,
  runOnSuccess,
} from "./build/runBuildHandlers.js";
import type { NetlifyBuildUtils } from "./build/types.js";
import { BUILD_EVENT_HANDLER_ENABLED_ENV_VAR } from "./schema/constants.js";
import {
  DEFAULT_SITE_CONFIG,
  type SiteConfig,
  SiteConfigSchema,
} from "./schema/siteConfig.js";
import { type TeamConfig, TeamConfigSchema } from "./schema/teamConfig.js";

const extension = new NetlifyExtension<SiteConfig, TeamConfig>();

function isExtensionEnabledForSite(): boolean {
  const flag = process.env[BUILD_EVENT_HANDLER_ENABLED_ENV_VAR]
    ?.trim()
    .toLowerCase();
  // Enable when explicitly toggled on in Site Configuration OR when a site
  // supplies QAWOLF_API_KEY directly via environment variables.
  if (flag === "false" || flag === "0") return false;
  if (flag === "true" || flag === "1") return true;
  return Boolean(process.env.QAWOLF_API_KEY?.trim());
}

async function loadConfigs(options: {
  client: {
    getSiteConfiguration: (
      teamId: string,
      siteId: string,
    ) => Promise<{ config: SiteConfig } | null>;
    getTeamConfiguration: (
      teamId: string,
    ) => Promise<{ config: TeamConfig } | null>;
  };
  constants: { ACCOUNT_ID?: string; SITE_ID?: string };
}): Promise<{
  siteConfig: SiteConfig;
  teamConfig: Partial<TeamConfig> | null;
}> {
  const teamId = options.constants.ACCOUNT_ID;
  const siteId = options.constants.SITE_ID;

  let teamConfig: Partial<TeamConfig> | null = null;
  let siteConfig: SiteConfig = DEFAULT_SITE_CONFIG;

  if (teamId) {
    try {
      const teamRes = await options.client.getTeamConfiguration(teamId);
      if (teamRes?.config) {
        const parsed = TeamConfigSchema.partial().safeParse(teamRes.config);
        if (parsed.success) teamConfig = parsed.data;
      }
    } catch (error) {
      console.warn(
        `🐺 QA Wolf: Could not load team configuration (${error instanceof Error ? error.message : String(error)}); falling back to environment variables.`,
      );
    }

    if (siteId) {
      try {
        const siteRes = await options.client.getSiteConfiguration(
          teamId,
          siteId,
        );
        if (siteRes?.config) {
          const parsed = SiteConfigSchema.safeParse(siteRes.config);
          if (parsed.success) siteConfig = parsed.data;
        }
      } catch (error) {
        console.warn(
          `🐺 QA Wolf: Could not load site configuration (${error instanceof Error ? error.message : String(error)}); using defaults.`,
        );
      }
    }
  }

  return { siteConfig, teamConfig };
}

extension.addBuildEventHandler(
  "onPreBuild",
  async ({ client, constants, utils }) => {
    if (!isExtensionEnabledForSite()) return;
    const { siteConfig, teamConfig } = await loadConfigs({ client, constants });
    await runOnPreBuild({
      siteConfig,
      teamConfig,
      utils: utils as unknown as NetlifyBuildUtils,
    });
  },
);

extension.addBuildEventHandler(
  "onSuccess",
  async ({ client, constants, utils }) => {
    if (!isExtensionEnabledForSite()) return;
    const { siteConfig, teamConfig } = await loadConfigs({ client, constants });
    await runOnSuccess({
      siteConfig,
      teamConfig,
      utils: utils as unknown as NetlifyBuildUtils,
    });
  },
);

extension.addBuildEventHandler(
  "onError",
  async ({ client, constants, utils }) => {
    if (!isExtensionEnabledForSite()) return;
    const { siteConfig, teamConfig } = await loadConfigs({ client, constants });
    await runOnError({
      siteConfig,
      teamConfig,
      utils: utils as unknown as NetlifyBuildUtils,
    });
  },
);

extension.addEdgeFunctions("src/edge-functions", {
  prefix: "qawolf",
  shouldInjectFunction: () =>
    process.env.QAWOLF_PREVIEW_BYPASS_ENABLED?.trim().toLowerCase() === "true",
});

export { extension };
