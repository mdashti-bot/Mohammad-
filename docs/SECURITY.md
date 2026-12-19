# Security

The repository and website are public. Assume everything in either can be read by anyone.

## Where secrets live

| Secret | Production | Local development |
|---|---|---|
| Notion token, WHOOP client id and secret, USDA key, session signing key, Make shared secret | Cloudflare Worker secrets (`npx wrangler secret put NAME`) | `apps/worker/.dev.vars`, ignored by Git |
| WHOOP access and refresh tokens | Durable Object storage | Local Worker storage |

- `VITE_` variables are public. Only the Worker's address goes there.
- Do not commit Notion database ids, exports, measurements or photos.
- If a secret is ever committed, replace it at the provider. Deleting the commit is not enough.

## Rules for later phases

- Every Worker endpoint except `/health` and login requires a valid session or the Make shared secret.
- Login attempts are limited.
- All input is validated in the Worker, even when the website has already checked it.
- Errors returned to the browser carry a request id, never internal details.
- Logs never contain tokens or health values.
- Notion access is limited to the fitness pages only.

## In place now

- Origin allowlist, safe error responses and request ids in the Worker.
- Content security policy in the built website.
- Ignore rules for secret files and personal exports.
