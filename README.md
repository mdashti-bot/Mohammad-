# Fitness System

A personal system for nutrition, training, body measurements and WHOOP data. Currently at Phase 2: the foundation and the Notion databases.

- [Architecture](docs/ARCHITECTURE.md)
- [Database design](docs/DATABASE.md)
- [Security](docs/SECURITY.md)
- [Phases](docs/PHASES.md)

## Structure

```
apps/web          Website (React, TypeScript, Vite), hosted on GitHub Pages
apps/worker       Secure backend (Cloudflare Worker)
packages/shared   Types used by both
docs              Design documents
.github           Automated checks and deployment
```

## Run it

Requires Node.js 26. In Windows PowerShell, use `npm.cmd` if `npm` is blocked by the execution policy.

1. `npm install`
2. Copy `apps/web/.env.example` to `apps/web/.env.local`
3. `npm run dev:worker`, and in a second terminal `npm run dev:web`
4. Open http://localhost:5173

Checks: `npm run typecheck`, `npm test`, `npm run build`
