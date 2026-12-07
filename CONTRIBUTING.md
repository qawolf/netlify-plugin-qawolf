# Contributions

Thanks for contributing to the QA Wolf Netlify Extension!

Everyone is welcome regardless of personal background. We enforce a [Code of Conduct](CODE_OF_CONDUCT.md) to promote a positive and inclusive environment.

## Development

Requirements: Node.js 24 (matching `@qawolf/ci-sdk`).

```bash
npm install
npm run check
```

Available scripts in `package.json`:

- `npm run dev` — start the local Netlify Extension UI & tRPC dev server (`netlify-extension dev`)
- `npm run typecheck` — typecheck both backend (`tsconfig.backend.json`) and React UI (`tsconfig.ui.json`)
- `npm run lint` — run `oxlint --type-aware` and `oxfmt --check .`
- `npm run lint:fix` — auto-format and auto-fix lint issues
- `npm test` — run Vitest unit tests
- `npm run build` — build buildtime handlers, Edge Functions, tRPC functions, and Vite Extension UI (`netlify-extension build`)
- `npm run check` — run all of the above
