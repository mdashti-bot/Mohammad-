# Security

The repository and website are public. Assume everything in either can be read by anyone.

## Where secrets live

| Secret | Production | Local development |
|---|---|---|
| Notion key and database ids, sign-in passphrase, session signing key; later WHOOP, USDA and Make secrets | Cloudflare Worker secrets | `apps/worker/.dev.vars` and `*.local.json`, ignored by Git |
| WHOOP access and refresh tokens (later) | Durable Object storage | Local Worker storage |

- `VITE_` variables are public. Only the Worker's address goes there.
- Do not commit Notion database ids, exports, measurements or photos.
- If a secret is ever committed, replace it at the provider. Deleting the commit is not enough.

## Signing in

- There is one owner and one passphrase, at least 12 characters long.
- Five attempts are allowed per network in 15 minutes, and 100 in total. Attempts are counted in one place before the passphrase is checked, so sending many at once does not help.
- Someone using many networks could reach the total limit and block new sign-ins for up to 15 minutes. Devices already signed in keep working.
- A session lasts 7 days and renews when the website opens. The passphrase is needed again 30 days after signing in.
- Changing the passphrase or signing key signs out every device.

## Requests

- Every endpoint except `/health` and `/login` needs a valid session.
- The Worker checks every value against the schema and rejects unknown fields.
- A record is only reachable through its own database.
- Deleting moves a row to Notion's Trash, where it can be restored.
- Visitors see a safe message and a request id. Logs hold the path, status and timing, never searches, values or tokens.
- A create that fails without a clear answer is not repeated automatically. Sending the same `entryId` again is safe.

- USDA receives only the food words typed in the search box, or a product barcode, sent by the Worker. Open Food Facts receives only product barcodes.
- The camera picture is read on the device and never sent anywhere. The barcode reader comes from this website, not from another company's server.

- A workout in progress, and the exercise list, are also kept in the browser so logging works without a connection. Finishing the workout or signing out clears it, except for sets that have not reached Notion yet.

- Progress photos are redrawn on the device before upload, which removes hidden details such as location. Notion stores them, and the Worker passes them only to a signed-in session, without caching.

## WHOOP and automation

- Access is read-only and limited to recovery, cycles, sleep and workouts.
- WHOOP's keys stay in the Durable Object. Each renewal cancels the previous key, so only one renewal runs at a time.
- The address WHOOP returns to needs no session, so it accepts only a one-time code created by the signed-in owner in the last 10 minutes.
- Make.com has its own key. It can start a WHOOP sync, fetch reports and read every record for backups. It cannot change or delete the records, sign in to the website, or see progress photos. In Make it is stored in a connection that only sends it to the Worker.
- Backups are plain, unencrypted files in the owner's private Google Drive. Reports pass through Telegram.

## Known risk

The session is kept in the browser's local storage, which every site under the same `github.io` account shares. Another project published from this account could read it, so publish only code you trust there, or give this website its own domain. The built page's content security policy blocks scripts from other sites.

## Rules for later phases

- Logs never contain health values.
