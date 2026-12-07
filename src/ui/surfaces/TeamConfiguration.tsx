import {
  Alert,
  Button,
  ButtonGroup,
  Card,
  CardLoader,
  CardTitle,
  Link,
  TeamConfigurationSurface,
} from "@netlify/sdk/ui/react/components";
import { useEffect, useState } from "react";

import { DEFAULT_QAWOLF_BASE_URL } from "../../schema/constants.js";
import type { ConnectionCheckResult } from "../../server/qaWolfApi.js";
import { trpc } from "../trpc.js";

const inputClass =
  "tw-mt-1 tw-block tw-w-full tw-rounded tw-border tw-border-gray-300 tw-bg-white tw-px-3 tw-py-2 tw-text-sm tw-text-gray-900 dark:tw-border-gray-700 dark:tw-bg-gray-900 dark:tw-text-gray-100";

export const TeamConfiguration = () => {
  const utils = trpc.useUtils();
  const teamSettings = trpc.teamSettings.query.useQuery();

  const [apiKey, setApiKey] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [baseUrl, setBaseUrl] = useState(DEFAULT_QAWOLF_BASE_URL);
  const [checkResult, setCheckResult] = useState<ConnectionCheckResult | null>(
    null,
  );
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!teamSettings.data) return;
    setWorkspaceId(teamSettings.data.workspaceId);
    setBaseUrl(teamSettings.data.baseUrl || DEFAULT_QAWOLF_BASE_URL);
  }, [teamSettings.data]);

  const saveMutation = trpc.teamSettings.mutate.useMutation({
    onSuccess: async () => {
      setApiKey("");
      setSavedMessage("QA Wolf team settings saved.");
      await utils.teamSettings.query.invalidate();
    },
  });

  const testMutation = trpc.qaWolf.testConnection.useMutation({
    onSuccess: (result) => {
      setCheckResult(result);
      if (result.ok && result.kind === "workspace-key" && !workspaceId) {
        setWorkspaceId(result.workspaceId);
      } else if (
        result.ok &&
        result.kind === "user-or-org-key" &&
        !workspaceId &&
        result.workspaces.length === 1 &&
        result.workspaces[0]
      ) {
        setWorkspaceId(result.workspaces[0].id);
      }
    },
  });

  if (teamSettings.isLoading) {
    return (
      <TeamConfigurationSurface>
        <CardLoader />
      </TeamConfigurationSurface>
    );
  }

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    setSavedMessage(null);
    saveMutation.mutate({
      apiKey: apiKey.trim() || undefined,
      baseUrl: baseUrl.trim() || DEFAULT_QAWOLF_BASE_URL,
      workspaceId: workspaceId.trim(),
    });
  };

  const handleTest = () => {
    setSavedMessage(null);
    testMutation.mutate({
      apiKey: apiKey.trim() || undefined,
      baseUrl: baseUrl.trim() || DEFAULT_QAWOLF_BASE_URL,
    });
  };

  return (
    <TeamConfigurationSurface>
      <Card>
        <CardTitle>QA Wolf Team Connection</CardTitle>
        <p className="tw-mt-2 tw-text-sm">
          Connect your QA Wolf workspace once for your Netlify team. Create an
          API key in QA Wolf under{" "}
          <strong>Workspace Settings → API Keys</strong> (
          <Link href="https://docs.qawolf.com/deployment-testing/ci-sdk">
            docs
          </Link>
          ).
        </p>

        <form onSubmit={handleSave} className="tw-mt-4 tw-space-y-4">
          <div>
            <label
              htmlFor="qawolf-api-key"
              className="tw-block tw-text-sm tw-font-semibold"
            >
              QA Wolf API key
            </label>
            <input
              id="qawolf-api-key"
              type="password"
              autoComplete="off"
              className={inputClass}
              placeholder={
                teamSettings.data?.hasApiKey
                  ? `Saved (${teamSettings.data.apiKeyPreview}) — leave blank to keep`
                  : "qawolf_..."
              }
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="qawolf-workspace-id"
              className="tw-block tw-text-sm tw-font-semibold"
            >
              Default Workspace ID
            </label>
            <input
              id="qawolf-workspace-id"
              type="text"
              className={inputClass}
              placeholder="Auto-filled on Test connection, or paste from QA Wolf settings"
              value={workspaceId}
              onChange={(event) => setWorkspaceId(event.target.value)}
            />
            {checkResult?.ok &&
            checkResult.kind === "user-or-org-key" &&
            checkResult.workspaces.length > 0 ? (
              <div className="tw-mt-2">
                <label
                  htmlFor="qawolf-workspace-picker"
                  className="tw-block tw-text-xs tw-font-medium"
                >
                  Pick a workspace from {checkResult.organizationName}:
                </label>
                <select
                  id="qawolf-workspace-picker"
                  className={inputClass}
                  value={workspaceId}
                  onChange={(event) => setWorkspaceId(event.target.value)}
                >
                  <option value="">Select a workspace...</option>
                  {checkResult.workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name} ({ws.id})
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="qawolf-base-url"
              className="tw-block tw-text-sm tw-font-semibold"
            >
              QA Wolf API Base URL
            </label>
            <input
              id="qawolf-base-url"
              type="url"
              className={inputClass}
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
            />
          </div>

          {checkResult ? (
            <Alert
              type={checkResult.ok ? "success" : "error"}
              title={
                checkResult.ok ? "Connection verified" : "Connection failed"
              }
            >
              {checkResult.ok
                ? checkResult.kind === "workspace-key"
                  ? `Authenticated to QA Wolf workspace "${checkResult.workspaceName}" (${checkResult.workspaceId}).`
                  : `Authenticated to organization "${checkResult.organizationName}" (${checkResult.workspaces.length} workspaces available).`
                : checkResult.error}
            </Alert>
          ) : null}

          {saveMutation.error ? (
            <Alert type="error" title="Could not save settings">
              {saveMutation.error.message}
            </Alert>
          ) : null}

          {savedMessage ? (
            <Alert type="success" title="Saved">
              {savedMessage}
            </Alert>
          ) : null}

          <ButtonGroup>
            <Button
              type="submit"
              level="primary"
              loading={saveMutation.isPending}
            >
              Save configuration
            </Button>
            <Button
              type="button"
              level="secondary"
              loading={testMutation.isPending}
              onClick={handleTest}
            >
              Test connection
            </Button>
          </ButtonGroup>
        </form>
      </Card>
    </TeamConfigurationSurface>
  );
};
