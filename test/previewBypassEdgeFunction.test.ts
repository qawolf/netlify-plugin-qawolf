import type { Context } from "@netlify/edge-functions";
import { afterEach, describe, expect, it } from "vitest";

import qawolfPreviewBypass, {
  timingSafeEqual,
} from "../src/edge-functions/preview-bypass.js";
import { PREVIEW_BYPASS_SECRET_ENV_VAR } from "../src/schema/constants.js";

describe("qawolfPreviewBypass edge function", () => {
  const originalSecret = process.env[PREVIEW_BYPASS_SECRET_ENV_VAR];

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env[PREVIEW_BYPASS_SECRET_ENV_VAR];
    } else {
      process.env[PREVIEW_BYPASS_SECRET_ENV_VAR] = originalSecret;
    }
  });

  it("performs constant-time equality checks", () => {
    expect(timingSafeEqual("secret-token", "secret-token")).toBe(true);
    expect(timingSafeEqual("secret-token", "secret-tokeN")).toBe(false);
    expect(timingSafeEqual("short", "longer")).toBe(false);
  });

  it("stamps authenticated header when bypass token matches", async () => {
    process.env[PREVIEW_BYPASS_SECRET_ENV_VAR] = "top-secret-bypass";
    const req = new Request("https://preview.example.com/", {
      headers: { "x-qawolf-preview-bypass": "top-secret-bypass" },
    });
    const ctx = {
      next: async () => new Response("ok", { status: 200 }),
    } as unknown as Context;

    const res = await qawolfPreviewBypass(req, ctx);
    expect(res.headers.get("x-qawolf-preview-bypass")).toBe("authenticated");
  });

  it("passes through untouched when secret does not match", async () => {
    process.env[PREVIEW_BYPASS_SECRET_ENV_VAR] = "top-secret-bypass";
    const req = new Request("https://preview.example.com/", {
      headers: { "x-qawolf-preview-bypass": "wrong" },
    });
    const ctx = {
      next: async () => new Response("ok", { status: 200 }),
    } as unknown as Context;

    const res = await qawolfPreviewBypass(req, ctx);
    expect(res.headers.get("x-qawolf-preview-bypass")).toBeNull();
  });
});
