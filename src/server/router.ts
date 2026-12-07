import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  BUILD_EVENT_HANDLER_ENABLED_ENV_VAR,
  DEFAULT_QAWOLF_BASE_URL,
} from "../schema/constants.js";
import { DEFAULT_SITE_CONFIG, SiteConfigSchema } from "../schema/siteConfig.js";
import { type TeamConfig, TeamConfigSchema } from "../schema/teamConfig.js";
import {
  listQaWolfDeployments,
  listQaWolfEnvironments,
  listQaWolfLoops,
  type QaWolfCredentials,
  testQaWolfConnection,
} from "./qaWolfApi.js";
import { procedure, router } from "./trpc.js";

function maskSecret(secret: string): string {
  if (secret.length <= 8) return "••••••••";
  return `${secret.slice(0, 6)}••••${secret.slice(-4)}`;
}

async function readTeamConfig(
  client: {
    getTeamConfiguration: (
      teamId: string,
    ) => Promise<{ config: unknown } | null>;
  },
  teamId: string,
): Promise<TeamConfig | undefined> {
  const existing = await client.getTeamConfiguration(teamId);
  if (!existing?.config) return undefined;
  const parsed = TeamConfigSchema.safeParse(existing.config);
  return parsed.success ? parsed.data : undefined;
}

async function resolveQaWolfCredentials({
  client,
  siteId,
  teamId,
}: {
  client: {
    getSiteConfiguration: (
      teamId: string,
      siteId: string,
    ) => Promise<{ config: unknown } | null>;
    getTeamConfiguration: (
      teamId: string,
    ) => Promise<{ config: unknown } | null>;
  };
  siteId: string | null | undefined;
  teamId: string;
}): Promise<QaWolfCredentials> {
  const teamConfig = await readTeamConfig(client, teamId);
  if (!teamConfig?.apiKey) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "QA Wolf is not connected yet. Configure your API key in Team Configuration → QA Wolf.",
    });
  }

  let siteWorkspaceId: string | undefined;
  if (siteId) {
    const siteRes = await client.getSiteConfiguration(teamId, siteId);
    const parsedSite = SiteConfigSchema.safeParse(siteRes?.config);
    if (parsedSite.success && parsedSite.data.workspaceId) {
      siteWorkspaceId = parsedSite.data.workspaceId;
    }
  }

  return {
    apiKey: teamConfig.apiKey,
    baseUrl: teamConfig.baseUrl,
    workspaceId: siteWorkspaceId || teamConfig.workspaceId || undefined,
  };
}

const TeamSettingsSaveInputSchema = z.object({
  apiKey: z.string().trim().optional(),
  baseUrl: z
    .string()
    .trim()
    .url("Base URL must be a valid http or https URL.")
    .refine(
      (value) => value.startsWith("http://") || value.startsWith("https://"),
      "Base URL must start with http:// or https://.",
    )
    .default(DEFAULT_QAWOLF_BASE_URL),
  workspaceId: z.string().trim().optional().default(""),
});

const TestConnectionInputSchema = z.object({
  apiKey: z.string().trim().optional(),
  baseUrl: z.string().trim().optional(),
});

export const appRouter = router({
  buildEventHandler: router({
    disable: procedure.mutation(async ({ ctx: { client, siteId, teamId } }) => {
      if (!teamId || !siteId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Both teamId and siteId are required.",
        });
      }
      await client.deleteEnvironmentVariable({
        accountId: teamId,
        key: BUILD_EVENT_HANDLER_ENABLED_ENV_VAR,
        siteId,
      });
      return { enabled: false };
    }),
    enable: procedure.mutation(async ({ ctx: { client, siteId, teamId } }) => {
      if (!teamId || !siteId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Both teamId and siteId are required.",
        });
      }
      await client.createOrUpdateVariable({
        accountId: teamId,
        key: BUILD_EVENT_HANDLER_ENABLED_ENV_VAR,
        siteId,
        value: "true",
      });
      return { enabled: true };
    }),
    status: procedure.query(async ({ ctx: { client, siteId, teamId } }) => {
      if (!teamId || !siteId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Both teamId and siteId are required.",
        });
      }
      const envVars = await client.getEnvironmentVariables({
        accountId: teamId,
        siteId,
      });
      const entry = envVars.find(
        (variable) => variable.key === BUILD_EVENT_HANDLER_ENABLED_ENV_VAR,
      );
      const enabled = Boolean(
        entry?.values.some((val) => val.value.trim().toLowerCase() === "true"),
      );
      return { enabled };
    }),
  }),

  qaWolf: router({
    deployments: procedure.query(
      async ({ ctx: { client, siteId, teamId } }) => {
        if (!teamId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "teamId is required.",
          });
        }
        const credentials = await resolveQaWolfCredentials({
          client,
          siteId,
          teamId,
        });
        try {
          return await listQaWolfDeployments(credentials);
        } catch (error) {
          throw new TRPCError({
            cause: error,
            code: "BAD_GATEWAY",
            message:
              error instanceof Error
                ? error.message
                : "Failed to list QA Wolf deployments.",
          });
        }
      },
    ),

    environments: procedure.query(
      async ({ ctx: { client, siteId, teamId } }) => {
        if (!teamId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "teamId is required.",
          });
        }
        const credentials = await resolveQaWolfCredentials({
          client,
          siteId,
          teamId,
        });
        try {
          return await listQaWolfEnvironments(credentials);
        } catch (error) {
          throw new TRPCError({
            cause: error,
            code: "BAD_GATEWAY",
            message:
              error instanceof Error
                ? error.message
                : "Failed to list QA Wolf environments.",
          });
        }
      },
    ),

    loops: procedure.query(async ({ ctx: { client, siteId, teamId } }) => {
      if (!teamId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "teamId is required.",
        });
      }
      const credentials = await resolveQaWolfCredentials({
        client,
        siteId,
        teamId,
      });
      try {
        return await listQaWolfLoops(credentials);
      } catch (error) {
        throw new TRPCError({
          cause: error,
          code: "BAD_GATEWAY",
          message:
            error instanceof Error
              ? error.message
              : "Failed to list QA Wolf loops.",
        });
      }
    }),

    testConnection: procedure
      .input(TestConnectionInputSchema)
      .mutation(async ({ ctx: { client, teamId }, input }) => {
        if (!teamId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "teamId is required.",
          });
        }
        const existing = await readTeamConfig(client, teamId);
        const apiKey = input.apiKey || existing?.apiKey;
        if (!apiKey) {
          return {
            error: "Enter a QA Wolf API key first.",
            ok: false as const,
          };
        }
        const baseUrl =
          input.baseUrl || existing?.baseUrl || DEFAULT_QAWOLF_BASE_URL;
        return testQaWolfConnection({ apiKey, baseUrl });
      }),
  }),

  siteSettings: router({
    mutate: procedure
      .input(SiteConfigSchema)
      .mutation(async ({ ctx: { client, siteId, teamId }, input }) => {
        if (!teamId || !siteId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Both teamId and siteId are required.",
          });
        }

        await client.upsertSiteConfiguration(teamId, siteId, input);

        // Keep Edge Function injection toggle synced to site build env vars.
        if (input.enablePreviewBypassEdgeFunction) {
          await client.createOrUpdateVariable({
            accountId: teamId,
            key: "QAWOLF_PREVIEW_BYPASS_ENABLED",
            siteId,
            value: "true",
          });
          await client.createOrUpdateVariable({
            accountId: teamId,
            key: "QAWOLF_PREVIEW_BYPASS_HEADER",
            siteId,
            value: input.previewBypassHeader,
          });
        } else {
          await client
            .deleteEnvironmentVariable({
              accountId: teamId,
              key: "QAWOLF_PREVIEW_BYPASS_ENABLED",
              siteId,
            })
            .catch(() => undefined);
        }

        return input;
      }),

    query: procedure.query(async ({ ctx: { client, siteId, teamId } }) => {
      if (!teamId || !siteId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Both teamId and siteId are required.",
        });
      }
      const existing = await client.getSiteConfiguration(teamId, siteId);
      if (!existing?.config) return DEFAULT_SITE_CONFIG;
      const parsed = SiteConfigSchema.safeParse(existing.config);
      return parsed.success ? parsed.data : DEFAULT_SITE_CONFIG;
    }),
  }),

  teamSettings: router({
    mutate: procedure
      .input(TeamSettingsSaveInputSchema)
      .mutation(async ({ ctx: { client, teamId }, input }) => {
        if (!teamId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "teamId is required.",
          });
        }

        const existing = await readTeamConfig(client, teamId);
        const apiKey = input.apiKey || existing?.apiKey;
        if (!apiKey) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "QA Wolf API key is required.",
          });
        }

        const nextConfig: TeamConfig = TeamConfigSchema.parse({
          apiKey,
          baseUrl: input.baseUrl,
          workspaceId: input.workspaceId,
        });

        await client.upsertTeamConfiguration(teamId, nextConfig);

        return {
          apiKeyPreview: maskSecret(nextConfig.apiKey),
          baseUrl: nextConfig.baseUrl,
          hasApiKey: true,
          workspaceId: nextConfig.workspaceId,
        };
      }),

    query: procedure.query(async ({ ctx: { client, teamId } }) => {
      if (!teamId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "teamId is required.",
        });
      }
      const existing = await readTeamConfig(client, teamId);
      if (!existing) {
        return {
          apiKeyPreview: "",
          baseUrl: DEFAULT_QAWOLF_BASE_URL,
          hasApiKey: false,
          workspaceId: "",
        };
      }
      return {
        apiKeyPreview: maskSecret(existing.apiKey),
        baseUrl: existing.baseUrl,
        hasApiKey: true,
        workspaceId: existing.workspaceId,
      };
    }),
  }),
});

export type AppRouter = typeof appRouter;
