import { identityResponse, publicContractsV1 } from "@qawolf/api-contracts";
import superjson, { type SuperJSONResult } from "superjson";
import type { z } from "zod";

import {
  DEFAULT_QAWOLF_BASE_URL,
  EXTENSION_USER_AGENT,
} from "../schema/constants.js";

export type QaWolfCredentials = {
  apiKey: string;
  baseUrl?: string;
  workspaceId?: string;
};

export type ConnectionCheckResult =
  | {
      kind: "workspace-key";
      ok: true;
      workspaceId: string;
      workspaceName: string;
    }
  | {
      kind: "user-or-org-key";
      ok: true;
      organizationName: string;
      workspaces: Array<{ id: string; name: string }>;
    }
  | {
      error: string;
      ok: false;
    };

export type QaWolfEnvironmentSummary = {
  alias: string | undefined;
  id: string;
  isDefault: boolean;
  isDefaultBase: boolean;
  kind: "static" | "preview";
  name: string;
  status: "blocked" | "needs-investigation" | "ready" | "running";
  url: string;
};

export type QaWolfLoopSummary = {
  description: string | undefined;
  id: string;
  isPaused: boolean;
  kind: string;
  name: string;
  url: string;
};

export type QaWolfDeploymentSummary = {
  branch: string | undefined;
  commitMessage: string | undefined;
  commitSha: string | undefined;
  deployedAt: string;
  deployTarget: string | undefined;
  environmentName: string | undefined;
  id: string;
  provider: "github" | "gitlab" | "api" | undefined;
  runCount: number;
  service: string | undefined;
  status: "pending" | "success" | "failure" | "inactive" | undefined;
  url: string;
};

type PublicReadContract<Input, Output> = {
  input: z.ZodType<unknown, Input>;
  kind: "read";
  name: string;
  output: z.ZodType<Output>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function unwrapSuperJson(data: unknown): unknown {
  if (!isRecord(data)) return data;
  const isEnvelope =
    "json" in data &&
    Object.keys(data).every((key) => key === "json" || key === "meta");
  if (!isEnvelope) return data;
  try {
    return superjson.deserialize(data as unknown as SuperJSONResult);
  } catch {
    return data.json;
  }
}

function unwrapTrpcData(body: unknown): unknown {
  if (!isRecord(body) || !isRecord(body.result)) return undefined;
  return unwrapSuperJson(body.result.data);
}

function readErrorMessage(body: unknown, fallback: string): string {
  if (typeof body !== "object" || body === null) return fallback;
  const trpcMsg = (
    body as { error?: { json?: { message?: unknown }; message?: unknown } }
  ).error;
  if (typeof trpcMsg?.json?.message === "string") return trpcMsg.json.message;
  if (typeof trpcMsg?.message === "string") return trpcMsg.message;
  const topMsg = (body as { message?: unknown }).message;
  if (typeof topMsg === "string") return topMsg;
  return fallback;
}

async function callPublicRead<Input, Output>(
  credentials: QaWolfCredentials,
  contract: PublicReadContract<Input, Output>,
  input: Input,
  fetchImpl: typeof fetch = fetch,
): Promise<Output> {
  const baseUrl = credentials.baseUrl?.trim() || DEFAULT_QAWOLF_BASE_URL;
  const url = new URL(`/api/trpc/public.${contract.name}`, baseUrl);
  url.searchParams.set("input", JSON.stringify({ json: input }));

  const response = await fetchImpl(url, {
    headers: {
      Authorization: `Bearer ${credentials.apiKey}`,
      "User-Agent": EXTENSION_USER_AGENT,
    },
    method: "GET",
  });

  const text = await response.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }

  if (!response.ok) {
    throw new Error(
      readErrorMessage(
        json,
        `QA Wolf API ${contract.name} failed with HTTP ${response.status}.`,
      ),
    );
  }

  const parsed = contract.output.safeParse(unwrapTrpcData(json));
  if (!parsed.success) {
    throw new Error(
      `QA Wolf API ${contract.name} returned an unexpected response shape.`,
    );
  }

  return parsed.data;
}

export async function testQaWolfConnection(
  credentials: QaWolfCredentials,
  fetchImpl: typeof fetch = fetch,
): Promise<ConnectionCheckResult> {
  const baseUrl = credentials.baseUrl?.trim() || DEFAULT_QAWOLF_BASE_URL;
  const url = new URL("/api/v0/identity", baseUrl);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${credentials.apiKey}`,
        "User-Agent": EXTENSION_USER_AGENT,
      },
      method: "GET",
    });
  } catch (error) {
    return {
      error: `Could not reach ${baseUrl}: ${error instanceof Error ? error.message : String(error)}`,
      ok: false,
    };
  }

  const text = await response.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }

  if (!response.ok) {
    return {
      error: readErrorMessage(
        json,
        `QA Wolf rejected the API key (HTTP ${response.status}).`,
      ),
      ok: false,
    };
  }

  const parsed = identityResponse.safeParse(json);
  if (!parsed.success) {
    return {
      error: "Unexpected response from QA Wolf /api/v0/identity.",
      ok: false,
    };
  }

  if ("team" in parsed.data) {
    return {
      kind: "workspace-key",
      ok: true,
      workspaceId: parsed.data.team.id,
      workspaceName: parsed.data.team.name,
    };
  }

  const workspaces: Array<{ id: string; name: string }> = [];
  if ("organizations" in parsed.data && parsed.data.organizations) {
    for (const org of parsed.data.organizations) {
      for (const workspace of org.workspaces) {
        workspaces.push({ id: workspace.id, name: workspace.name });
      }
    }
  }

  return {
    kind: "user-or-org-key",
    ok: true,
    organizationName: parsed.data.organization.name,
    workspaces,
  };
}

export async function listQaWolfEnvironments(
  credentials: QaWolfCredentials,
  fetchImpl: typeof fetch = fetch,
): Promise<QaWolfEnvironmentSummary[]> {
  const data = await callPublicRead(
    credentials,
    publicContractsV1.environment.find,
    {
      includeTerminated: false,
      limit: 100,
      ...(credentials.workspaceId
        ? { workspaceId: credentials.workspaceId }
        : {}),
    },
    fetchImpl,
  );

  return data.environments.map((env) => ({
    alias: env.alias,
    id: env.id,
    isDefault: env.isDefault,
    isDefaultBase: env.isDefaultBase,
    kind: env.kind,
    name: env.name,
    status: env.status,
    url: env.url,
  }));
}

export async function listQaWolfLoops(
  credentials: QaWolfCredentials,
  fetchImpl: typeof fetch = fetch,
): Promise<QaWolfLoopSummary[]> {
  const data = await callPublicRead(
    credentials,
    publicContractsV1.loop.find,
    credentials.workspaceId ? { workspaceId: credentials.workspaceId } : {},
    fetchImpl,
  );

  return data.loops.map((loop) => ({
    description: loop.description,
    id: loop.id,
    isPaused: loop.isPaused,
    kind: loop.definition.kind,
    name: loop.name,
    url: loop.url,
  }));
}

export async function listQaWolfDeployments(
  credentials: QaWolfCredentials,
  fetchImpl: typeof fetch = fetch,
): Promise<QaWolfDeploymentSummary[]> {
  const data = await callPublicRead(
    credentials,
    publicContractsV1.deployment.find,
    {
      limit: 25,
      ...(credentials.workspaceId
        ? { workspaceId: credentials.workspaceId }
        : {}),
    },
    fetchImpl,
  );

  return data.deployments.map((dep) => ({
    branch: dep.branch,
    commitMessage: dep.commitMessage,
    commitSha: dep.commitSha,
    deployedAt: dep.deployedAt,
    deployTarget: dep.deployTarget,
    environmentName: dep.environmentName,
    id: dep.id,
    provider: dep.provider,
    runCount: dep.runIds.length,
    service: dep.service,
    status: dep.status,
    url: dep.url,
  }));
}
