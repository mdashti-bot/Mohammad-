# Going live

Run the commands in PowerShell, from the project folder. Type secrets only into the prompts these commands show. Never put them in a file that Git tracks, in a chat, or in the website.

## 1. Cloudflare

1. Create a free account at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Connect this PC. A browser window asks you to approve:

   ```powershell
   npm.cmd run worker:login
   ```

3. Publish the Worker. The first time, Cloudflare asks you to choose a `workers.dev` name:

   ```powershell
   npm.cmd run worker:deploy
   ```

   Changing that name later changes the Worker's address, which disconnects the website. Note the address it prints, such as `https://fitness-worker.NAME.workers.dev`. Until step 3 is done, the Worker refuses every sign-in.

## 2. Notion access key

1. Open [notion.so/profile/integrations](https://www.notion.so/profile/integrations) and create an **internal** integration called `Fitness Worker`.
2. Give it permission to read, update and insert content. It needs no access to user information.
3. Give it access to the **Fitness System** page only. Check this in Notion: open the page, then **... > Connections**, and add `Fitness Worker` if it is missing. Without it, every database is reported as not found.
4. Keep the page open; the next step needs the secret it shows.

## 3. Secrets

Each command asks for the value and hides it as you type.

The Notion secret:

```powershell
npm.cmd run worker:secret -- NOTION_TOKEN
```

Your sign-in passphrase, at least 12 characters. Use one you use nowhere else; four or more random words work well:

```powershell
npm.cmd run worker:secret -- LOGIN_PASSPHRASE
```

The key that signs sessions, generated and sent without being shown:

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64url'))" | npm.cmd run worker:secret -- SESSION_SIGNING_KEY
```

The Notion database ids, from the private file on this PC:

```powershell
Get-Content apps/worker/notion.local.json | npm.cmd run worker:secret -- NOTION_DATA_SOURCES
```

The USDA key for food search, free from [fdc.nal.usda.gov](https://fdc.nal.usda.gov/api-key-signup). Everything else works without it:

```powershell
npm.cmd run worker:secret -- USDA_API_KEY
```

## 4. Website

In the GitHub repository:

1. **Settings > Pages**: set the source to **GitHub Actions**.
2. In `.github/workflows/ci.yml`, set `VITE_API_BASE_URL` to the Worker address.
3. Every push to `main` publishes the website once the checks pass. To pause that, add `PAGES_ENABLED` with the value `false` under **Settings > Secrets and variables > Actions > Variables**.

If the website's address does not start with an origin listed in `ALLOWED_ORIGINS` in `apps/worker/wrangler.jsonc`, add it and publish the Worker again.

Sign in on the website. **Notion connection: Ready** means all 16 databases match what the Worker expects. Otherwise it lists what to fix.

## When the owner has a WHOOP

The code has only run against a stand-in, so check the first days against the WHOOP app.

1. In the [WHOOP developer dashboard](https://developer-dashboard.whoop.com), create an app. Set its redirect URL to the Worker address followed by `/whoop/callback`, and choose the scopes for recovery, cycles, sleep and workouts, plus offline access.
2. Store its two keys:

   ```powershell
   npm.cmd run worker:secret -- WHOOP_CLIENT_ID
   ```

   ```powershell
   npm.cmd run worker:secret -- WHOOP_CLIENT_SECRET
   ```

3. On the website, open **Progress > Recovery**, choose **Connect WHOOP**, then **Import 30 days**.
4. For Make.com, do the first step of "Reports and backups" below. Then add a scenario that sends a `POST` to `/automation/whoop-sync` with that value in the `X-Automation-Key` header, at 07:00 and 22:00 Asia/Kuwait.

## Reports and backups

Make.com runs these on a schedule, in Kuwait time.

1. Store a random `MAKE_SHARED_SECRET` of at least 32 characters in the Worker, and the same value in an HTTP API key connection in Make: header `X-Automation-Key` or `Authorization`, allowed origin the Worker's address.
2. **Reports:** `POST /automation/report` with `{"kind":"weekly"}` or `{"kind":"monthly"}` returns `key`, `send` and `text`. If `send` is true, deliver the text, then `POST /automation/report-sent` with that `key`. Until then the report can be fetched again, so a failed delivery is not lost, and afterwards it is never sent twice.
3. **Backups:** `POST /automation/backup` lists the parts. Fetch each with `POST /automation/backup-part` and `{"part":"NAME"}`, and save the answer as a file. Together they hold every record in every database. Progress photos, and columns added by hand in Notion, are not included.

The schedules are in the "Fitness System" folder in Make:

| Scenario | Runs | Does |
|---|---|---|
| Weekly report | Wednesday 23:00 | Last full Monday to Sunday week, to Telegram |
| Monthly report | The 1st, 08:30 | Last month, to Telegram |
| Weekly backup | Friday 04:00 | A dated folder in Google Drive, under "Fitness backups" |

Each request is tried twice, and a Telegram alert says if the second try fails. Deliveries to Telegram and Drive are retried up to three times, 15 minutes apart. Change a time by clicking the clock in the scenario.

There is no automatic restore. The files are JSON, with the same field names as `packages/shared/src/schema.ts`.

## Later

- **Updating:** when the Worker and website both change, publish the Worker first with `npm.cmd run worker:deploy`, then push to `main`.

- **Sign out every device:** set a new `LOGIN_PASSPHRASE` or `SESSION_SIGNING_KEY`.
- **A secret may have leaked:** replace it at Notion first, then run the secret command again.

## Trying it without any accounts

`npm run dev:notion` starts a stand-in for Notion that keeps rows in memory. With `NOTION_API_BASE=http://127.0.0.1:8790` in `apps/worker/.dev.vars`, the Worker uses it instead of the real Notion. Never set `NOTION_API_BASE` in production, because the Worker sends its Notion key to that address.
