# Contributions

Thanks for contributing to `netlify-plugin-qawolf`!

Everyone is welcome regardless of personal background. We enforce a [Code of Conduct](CODE_OF_CONDUCT.md) to promote a positive and inclusive environment.

## Development

Requirements: Node.js 24 (matching `@qawolf/ci-sdk` in `devDependencies`; the built bundle supports Node.js 20+).

```bash
npm install
npm run check
```

Available scripts in `package.json`:

- `npm run typecheck` — run TypeScript type checking (`tsc --noEmit`)
- `npm run lint` — run `oxlint --type-aware` and `oxfmt --check .`
- `npm run lint:fix` — auto-format and auto-fix lint issues
- `npm test` — run Vitest unit tests and the `@netlify/build` integration test
- `npm run build` — bundle `src/index.ts` into `dist/index.js` via `esbuild`
- `npm run check` — run all of the above
