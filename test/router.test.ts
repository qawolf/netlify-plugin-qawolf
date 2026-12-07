import { describe, expect, it, vi } from "vitest";

import { DEFAULT_SITE_CONFIG } from "../src/schema/siteConfig.js";
import { appRouter } from "../src/server/router.js";

function makeContext(overrides: Record<string, unknown> = {}) {
  const teamStore = new Map<string, unknown>();
  const siteStore = new Map<string, unknown>();
  const envStore = new Map<string, string>();

  const client = {
    createOrUpdateVariable: vi.fn(
      async ({ key, value }: { key: string; value: string }) => {
        envStore.set(key, value);
      },
    ),
    deleteEnvironmentVariable: vi.fn(async ({ key }: { key: string }) => {
      envStore.delete(key);
    }),
    getEnvironmentVariables: vi.fn(async () =>
      [...envStore.entries()].map(([key, value]) => ({
        key,
        values: [{ context: "all", value }],
      })),
    ),
    getSiteConfiguration: vi.fn(async (teamId: string, siteId: string) => {
      const config = siteStore.get(`${teamId}:${siteId}`);
      return config ? { config } : null;
    }),
    getTeamConfiguration: vi.fn(async (teamId: string) => {
      const config = teamStore.get(teamId);
      return config ? { config } : null;
    }),
    upsertSiteConfiguration: vi.fn(
      async (teamId: string, siteId: string, config: unknown) => {
        siteStore.set(`${teamId}:${siteId}`, config);
      },
    ),
    upsertTeamConfiguration: vi.fn(async (teamId: string, config: unknown) => {
      teamStore.set(teamId, config);
    }),
  };

  return {
    client,
    ctx: {
      client,
      siteId: "site_1",
      teamId: "team_1",
      ...overrides,
    } as unknown as Parameters<typeof appRouter.createCaller>[0],
    envStore,
  };
}

describe("tRPC appRouter", () => {
  it("saves team settings, masks the API key on read, and preserves existing key on partial update", async () => {
    const { ctx } = makeContext();
    const caller = appRouter.createCaller(ctx);

    const saved = await caller.teamSettings.mutate({
      apiKey: "qawolf_super_secret_1234",
      baseUrl: "https://app.qawolf.com",
      workspaceId: "ws_1",
    });
    expect(saved.hasApiKey).toBe(true);
    expect(saved.apiKeyPreview).toBe("qawolf••••1234");
    expect(JSON.stringify(saved)).not.toContain("super_secret");

    const updated = await caller.teamSettings.mutate({
      baseUrl: "https://staging.qawolf.com",
      workspaceId: "ws_2",
    });
    expect(updated.apiKeyPreview).toBe("qawolf••••1234");
    expect(updated.workspaceId).toBe("ws_2");

    const queried = await caller.teamSettings.query();
    expect(queried).toEqual({
      apiKeyPreview: "qawolf••••1234",
      baseUrl: "https://staging.qawolf.com",
      hasApiKey: true,
      workspaceId: "ws_2",
    });
  });

  it("toggles buildEventHandler enabled env var and syncs site preview bypass env vars", async () => {
    const { ctx, envStore } = makeContext();
    const caller = appRouter.createCaller(ctx);

    expect(await caller.buildEventHandler.status()).toEqual({ enabled: false });
    await caller.buildEventHandler.enable();
    expect(await caller.buildEventHandler.status()).toEqual({ enabled: true });

    await caller.siteSettings.mutate({
      ...DEFAULT_SITE_CONFIG,
      enablePreviewBypassEdgeFunction: true,
      environment: "staging",
      previewBypassHeader: "x-custom-bypass",
    });
    expect(envStore.get("QAWOLF_PREVIEW_BYPASS_ENABLED")).toBe("true");
    expect(envStore.get("QAWOLF_PREVIEW_BYPASS_HEADER")).toBe(
      "x-custom-bypass",
    );

    const site = await caller.siteSettings.query();
    expect(site.environment).toBe("staging");
    expect(site.enablePreviewBypassEdgeFunction).toBe(true);

    await caller.buildEventHandler.disable();
    expect(await caller.buildEventHandler.status()).toEqual({ enabled: false });
  });
});
