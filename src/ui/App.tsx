import { Surfaces, useNetlifyExtensionUIFetch } from "@netlify/sdk/ui/react";
import { SurfaceRoute, SurfaceRouter } from "@netlify/sdk/ui/react/components";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import { useState } from "react";

import { SiteBuildDeployConfiguration } from "./surfaces/SiteBuildDeployConfiguration.jsx";
import { SiteDeploy } from "./surfaces/SiteDeploy.jsx";
import { TeamConfiguration } from "./surfaces/TeamConfiguration.jsx";
import { trpc } from "./trpc.js";

export const App = () => {
  const fetch = useNetlifyExtensionUIFetch();
  const [queryClient] = useState(() => new QueryClient());
  const [trpcClient] = useState(() =>
    trpc.createClient({
      links: [
        httpBatchLink({
          fetch,
          url: "/api/trpc",
        }),
      ],
    }),
  );

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <SurfaceRouter>
          <SurfaceRoute surface={Surfaces.TeamConfiguration}>
            <TeamConfiguration />
          </SurfaceRoute>
          <SurfaceRoute surface={Surfaces.SiteBuildDeployConfiguration}>
            <SiteBuildDeployConfiguration />
          </SurfaceRoute>
          <SurfaceRoute surface={Surfaces.SiteDeploy}>
            <SiteDeploy />
          </SurfaceRoute>
        </SurfaceRouter>
      </QueryClientProvider>
    </trpc.Provider>
  );
};
