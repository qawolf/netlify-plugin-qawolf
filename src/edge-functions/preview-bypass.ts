import type { Config, Context } from "@netlify/edge-functions";

// Standalone Edge Function: copied directly into user sites by Netlify SDK,
// so constants stay inline with zero relative imports.
const DEFAULT_PREVIEW_BYPASS_HEADER = "x-qawolf-preview-bypass";
const PREVIEW_BYPASS_SECRET_ENV_VAR = "QAWOLF_PREVIEW_BYPASS_SECRET";

type NetlifyEdgeGlobal = {
  Netlify?: {
    env?: {
      get: (key: string) => string | undefined;
    };
  };
};

function getEdgeEnv(key: string): string | undefined {
  const fromNetlify = (globalThis as NetlifyEdgeGlobal).Netlify?.env?.get(key);
  if (fromNetlify !== undefined) return fromNetlify;
  if (typeof process !== "undefined" && process.env) {
    return process.env[key];
  }
  return undefined;
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Optional Edge Function injected when a site enables preview-bypass support.
 * Validates a shared secret header sent by QA Wolf runners using a constant-time
 * comparison and stamps `x-qawolf-preview-bypass: authenticated` on verified
 * preview requests so downstream middleware or auth gates can allow QA Wolf.
 */
export default async function qawolfPreviewBypass(
  request: Request,
  context: Context,
): Promise<Response> {
  const expectedSecret = getEdgeEnv(PREVIEW_BYPASS_SECRET_ENV_VAR)?.trim();
  const headerName =
    getEdgeEnv("QAWOLF_PREVIEW_BYPASS_HEADER")?.trim() ||
    DEFAULT_PREVIEW_BYPASS_HEADER;

  if (!expectedSecret) {
    return context.next();
  }

  const provided = request.headers.get(headerName)?.trim() ?? "";
  if (provided && timingSafeEqual(provided, expectedSecret)) {
    const response = await context.next();
    const headers = new Headers(response.headers);
    headers.set("x-qawolf-preview-bypass", "authenticated");
    return new Response(response.body, {
      headers,
      status: response.status,
      statusText: response.statusText,
    });
  }

  return context.next();
}

export const config: Config = {
  path: "/*",
};
