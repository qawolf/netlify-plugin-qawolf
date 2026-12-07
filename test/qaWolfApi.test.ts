import { describe, expect, it, vi } from "vitest";

import {
  listQaWolfDeployments,
  listQaWolfEnvironments,
  listQaWolfLoops,
  testQaWolfConnection,
} from "../src/server/qaWolfApi.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    status,
  });
}

describe("qaWolfApi", () => {
  it("verifies a workspace API key via /api/v0/identity", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        team: {
          createdAt: "2026-01-01T00:00:00.000Z",
          id: "ws_123",
          name: "Acme",
        },
      }),
    );

    const result = await testQaWolfConnection(
      { apiKey: "qawolf_key", baseUrl: "https://app.qawolf.com" },
      fetchMock,
    );

    expect(result).toEqual({
      kind: "workspace-key",
      ok: true,
      workspaceId: "ws_123",
      workspaceName: "Acme",
    });
  });

  it("lists environments, loops, and deployments via public tRPC contracts", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          result: {
            data: {
              json: {
                defaultEnvironmentId: "env_1",
                environments: [
                  {
                    alias: "staging",
                    id: "env_1",
                    isDefault: true,
                    isDefaultBase: true,
                    kind: "static",
                    name: "Staging",
                    runConcurrencyLimit: "unlimited",
                    status: "ready",
                    url: "https://app.qawolf.com/acme/environments/env_1",
                  },
                ],
              },
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          result: {
            data: {
              json: {
                loops: [
                  {
                    createdAt: "2026-12-01T00:00:00.000Z",
                    definition: {
                      actionCount: 1,
                      kind: "advanced",
                      whenCount: 1,
                    },
                    description: "Runs on production deploys",
                    id: "loop_1",
                    isPaused: false,
                    name: "Production Smoke",
                    updatedAt: "2026-12-01T00:00:00.000Z",
                    url: "https://app.qawolf.com/acme/loops/loop_1",
                  },
                ],
              },
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          result: {
            data: {
              json: {
                deployments: [
                  {
                    branch: "main",
                    commitSha: "abc1234",
                    deployedAt: "2026-12-07T12:00:00.000Z",
                    deployTarget: "https://acme.netlify.app",
                    environmentId: "env_1",
                    environmentName: "Staging",
                    id: "dep_1",
                    provider: "api",
                    runIds: ["run_1"],
                    service: "web",
                    status: "success",
                    url: "https://app.qawolf.com/acme/deployments",
                  },
                ],
              },
            },
          },
        }),
      );

    const creds = { apiKey: "qawolf_key", workspaceId: "ws_123" };
    const envs = await listQaWolfEnvironments(creds, fetchMock);
    const loops = await listQaWolfLoops(creds, fetchMock);
    const deps = await listQaWolfDeployments(creds, fetchMock);

    expect(envs).toHaveLength(1);
    expect(envs[0]?.alias).toBe("staging");
    expect(loops).toHaveLength(1);
    expect(loops[0]?.name).toBe("Production Smoke");
    expect(deps).toHaveLength(1);
    expect(deps[0]?.runCount).toBe(1);
  });
});
