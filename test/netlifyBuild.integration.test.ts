import { execFile } from "node:child_process";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { NetlifyOnSuccessArgs } from "../src/types.js";

const execFileAsync = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, "..");

type CapturedRequest = {
  authorization: string | undefined;
  body: unknown;
  method: string | undefined;
  url: string | undefined;
  userAgent: string | undefined;
};

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function startMockQaWolfServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
  requests: CapturedRequest[];
}> {
  const requests: CapturedRequest[] = [];
  const server = createServer(async (req, res) => {
    const rawBody = await readBody(req);
    requests.push({
      authorization: req.headers.authorization,
      body: rawBody ? JSON.parse(rawBody) : undefined,
      method: req.method,
      url: req.url,
      userAgent: req.headers["user-agent"],
    });

    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        result: {
          data: {
            json: {
              deployment: {
                id: "dep_netlify_e2e",
                status: "success",
                url: "https://app.qawolf.com/environments/env_1/runs",
              },
            },
          },
        },
      }),
    );
  });

  await new Promise<void>((resolveListen) => {
    server.listen(0, "127.0.0.1", () => resolveListen());
  });
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolveClose) => server.close(() => resolveClose())),
    requests,
  };
}

describe("Netlify Build integration (bundled dist/index.js + manifest.yml)", () => {
  let tempDir: string | undefined;

  beforeAll(async () => {
    await execFileAsync(process.execPath, [join(repoRoot, "esbuild.mjs")], {
      cwd: repoRoot,
    });
  });

  afterEach(async () => {
    if (tempDir) {
      await rm(tempDir, { force: true, recursive: true });
      tempDir = undefined;
    }
  });

  it("loads manifest.yml + dist/index.js in @netlify/build and reports deployment to QA Wolf", async () => {
    const mockServer = await startMockQaWolfServer();

    try {
      tempDir = await mkdtemp(join(tmpdir(), "netlify-plugin-qawolf-"));
      await symlink(repoRoot, join(tempDir, "plugin"), "dir");
      await writeFile(
        join(tempDir, "netlify.toml"),
        [
          "[build]",
          '  publish = "."',
          "",
          "[[plugins]]",
          '  package = "./plugin"',
          "  [plugins.inputs]",
          `    baseUrl = ${JSON.stringify(mockServer.baseUrl)}`,
          '    deploymentUrl = "https://acme.netlify.app"',
          '    service = "web"',
        ].join("\n"),
      );

      const netlifyBuildBin = join(
        repoRoot,
        "node_modules",
        ".bin",
        "netlify-build",
      );

      const { stdout } = await execFileAsync(
        netlifyBuildBin,
        ["--offline", "--context=production"],
        {
          cwd: tempDir,
          env: {
            ...process.env,
            BRANCH: "main",
            COMMIT_REF: "deadbeef1234567",
            DEPLOY_ID: "65f1a2b3c4d5e6f7a8b9c0d1",
            HEAD: "main",
            QAWOLF_API_KEY: "qawolf_test_token",
            QAWOLF_WORKSPACE_ID: "ws_test_123",
            REPOSITORY_URL: "https://github.com/acme/web.git",
          },
        },
      );

      expect(stdout).toContain("netlify-plugin-qawolf");
      expect(mockServer.requests).toHaveLength(1);
      expect(mockServer.requests[0]).toEqual({
        authorization: "Bearer qawolf_test_token",
        body: {
          json: {
            deployTarget: "https://acme.netlify.app",
            environment: {
              name: "production",
            },
            metadata: {
              commitSha: "deadbeef1234567",
              commitUrl: "https://github.com/acme/web/commit/deadbeef1234567",
              ref: "main",
              repository: "acme/web",
            },
            providerDeploymentId: "netlify_65f1a2b3c4d5e6f7a8b9c0d1",
            service: "web",
            status: "success",
            workspaceId: "ws_test_123",
          },
        },
        method: "POST",
        url: "/api/trpc/public.deployment.reportStatus",
        userAgent: "netlify-plugin-qawolf/2.0.0",
      });
    } finally {
      await mockServer.close();
    }
  }, 30_000);

  it("executes bundled dist/index.js onSuccess for deploy-preview with ephemeral PR environment", async () => {
    const mockServer = await startMockQaWolfServer();
    const savedEnv = { ...process.env };

    try {
      Object.assign(process.env, {
        BRANCH: "feat/demo",
        COMMIT_REF: "deadbeef1234567",
        CONTEXT: "deploy-preview",
        DEPLOY_ID: "65f1a2b3c4d5e6f7a8b9c0d2",
        DEPLOY_PRIME_URL: "https://deploy-preview-99--acme.netlify.app",
        HEAD: "feat/demo",
        PULL_REQUEST: "true",
        QAWOLF_API_KEY: "qawolf_test_token",
        QAWOLF_WORKSPACE_ID: "ws_test_123",
        REPOSITORY_URL: "https://github.com/acme/web.git",
        REVIEW_ID: "99",
      });

      const bundleUrl = pathToFileURL(join(repoRoot, "dist/index.js")).href;
      const plugin = (await import(bundleUrl)) as {
        onSuccess: (args: NetlifyOnSuccessArgs) => Promise<void>;
      };

      const failPlugin = vi.fn();
      const show = vi.fn();
      await plugin.onSuccess({
        inputs: {
          baseEnvironment: "production",
          baseUrl: mockServer.baseUrl,
        },
        utils: {
          build: { failPlugin },
          status: { show },
        },
      });

      expect(failPlugin).not.toHaveBeenCalled();
      expect(show).toHaveBeenCalledWith({
        summary: "Deployment reported to 'acme-web-pr-99'",
        text: "Deployment dep_netlify_e2e\nhttps://app.qawolf.com/environments/env_1/runs",
        title: "QA Wolf",
      });
      expect(mockServer.requests).toHaveLength(1);
      expect(mockServer.requests[0]?.body).toEqual({
        json: {
          deployTarget: "https://deploy-preview-99--acme.netlify.app",
          environment: {
            baseEphemeralEnvironment: "production",
            ephemeral: true,
            name: "acme-web-pr-99",
          },
          metadata: {
            commitSha: "deadbeef1234567",
            commitUrl: "https://github.com/acme/web/commit/deadbeef1234567",
            pullRequestNumber: 99,
            ref: "feat/demo",
            repository: "acme/web",
          },
          providerDeploymentId: "netlify_65f1a2b3c4d5e6f7a8b9c0d2",
          status: "success",
          workspaceId: "ws_test_123",
        },
      });
    } finally {
      for (const key of Object.keys(process.env)) {
        if (!(key in savedEnv)) delete process.env[key];
      }
      Object.assign(process.env, savedEnv);
      await mockServer.close();
    }
  });
});
