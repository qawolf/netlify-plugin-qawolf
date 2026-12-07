import { readFileSync } from "node:fs";

import * as esbuild from "esbuild";

const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
);

await esbuild.build({
  banner: {
    js: 'import { createRequire as topLevelCreateRequire } from "node:module";\nconst require = topLevelCreateRequire(import.meta.url);',
  },
  bundle: true,
  define: {
    __PLUGIN_VERSION__: JSON.stringify(version),
  },
  entryPoints: ["src/index.ts"],
  format: "esm",
  minify: true,
  outfile: "dist/index.js",
  packages: "bundle",
  platform: "node",
  target: "node20",
});
