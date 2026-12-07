import {
  Alert,
  Button,
  Card,
  CardLoader,
  CardTitle,
  Link,
  SiteDeploySurface,
} from "@netlify/sdk/ui/react/components";

import { trpc } from "../trpc.js";

export const SiteDeploy = () => {
  const deployments = trpc.qaWolf.deployments.useQuery(undefined, {
    retry: false,
  });

  if (deployments.isLoading) {
    return (
      <SiteDeploySurface>
        <CardLoader />
      </SiteDeploySurface>
    );
  }

  return (
    <SiteDeploySurface>
      <Card>
        <div className="tw-flex tw-items-center tw-justify-between">
          <CardTitle>Recent QA Wolf Deployments</CardTitle>
          <Button
            level="secondary"
            loading={deployments.isFetching}
            onClick={() => void deployments.refetch()}
          >
            Refresh
          </Button>
        </div>

        {deployments.error ? (
          <div className="tw-mt-4">
            <Alert type="warn" title="Unable to load QA Wolf deployments">
              {deployments.error.message}
            </Alert>
          </div>
        ) : deployments.data && deployments.data.length === 0 ? (
          <p className="tw-mt-3 tw-text-sm">
            No deployments have been reported to this QA Wolf workspace yet.
          </p>
        ) : (
          <div className="tw-mt-4 tw-overflow-x-auto">
            <table className="tw-w-full tw-text-left tw-text-sm">
              <thead>
                <tr className="tw-border-b tw-border-gray-200 dark:tw-border-gray-700">
                  <th className="tw-py-2 tw-pr-4">Environment</th>
                  <th className="tw-py-2 tw-pr-4">Status</th>
                  <th className="tw-py-2 tw-pr-4">Branch / Commit</th>
                  <th className="tw-py-2 tw-pr-4">Runs</th>
                  <th className="tw-py-2">QA Wolf</th>
                </tr>
              </thead>
              <tbody className="tw-divide-y tw-divide-gray-200 dark:tw-divide-gray-700">
                {(deployments.data ?? []).map((dep) => (
                  <tr key={dep.id}>
                    <td className="tw-py-2 tw-pr-4 tw-font-medium">
                      <div>{dep.environmentName ?? "—"}</div>
                      {dep.service ? (
                        <div className="tw-text-xs tw-opacity-75">
                          {dep.service}
                        </div>
                      ) : null}
                    </td>
                    <td className="tw-py-2 tw-pr-4">{dep.status ?? "—"}</td>
                    <td className="tw-py-2 tw-pr-4">
                      <div>{dep.branch ?? "—"}</div>
                      {dep.commitSha ? (
                        <div className="tw-font-mono tw-text-xs tw-opacity-75">
                          {dep.commitSha.slice(0, 7)}
                        </div>
                      ) : null}
                    </td>
                    <td className="tw-py-2 tw-pr-4">{dep.runCount}</td>
                    <td className="tw-py-2">
                      <Link href={dep.url}>View runs</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </SiteDeploySurface>
  );
};
