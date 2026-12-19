# Architecture

A personal, single-user fitness system. It contains no AI coach, AI recommendations or Claude API calls.

```
Browser (GitHub Pages, static, public)
   |  HTTPS + session token
   v
Cloudflare Worker  ----> Notion API (primary database)
   ^   |  |------------> WHOOP API (OAuth)
   |   |---------------> USDA FoodData Central
   |
Make.com (schedules, reports, backups; calls the Worker with a shared secret)
```

## Responsibilities

| Part | Does | Never does |
|---|---|---|
| Website, `apps/web` | Screens, charts, language, input checks | Hold a key; call Notion, WHOOP or USDA directly |
| Worker, `apps/worker` | Login, validation, all Notion reads and writes, WHOOP OAuth, sync logic | Decide when scheduled jobs run |
| Make.com | Decides when jobs run, retries, reports, backup, failure alerts | Hold WHOOP tokens or contain calculations |
| Notion | Stores all records | Act as the only place a calculation exists |
| `packages/shared` | Types (later: calculations) used by both website and Worker | Contain anything secret |

## Decisions

1. **The Worker is required, not optional.** GitHub Pages serves only static files, so any key placed there would be public.
2. **Session token, not a cookie.** The site (`github.io`) and Worker (`workers.dev`) are different sites, and iPhone Safari blocks cross-site cookies. Login returns a short-lived signed token sent in the `Authorization` header. A content security policy reduces the risk of script injection.
3. **One Durable Object handles what must happen once.** It counts sign-in attempts and creates identified rows one at a time, so a repeated tap or sync cannot make a duplicate. WHOOP tokens will live there too. Each WHOOP refresh invalidates the previous refresh token, and two simultaneous refreshes make one fail. A single object refreshes one at a time. Tokens are not stored in Notion or Make.
4. **Make triggers, the Worker syncs.** Sync runs at 07:00 and 22:00 Asia/Kuwait (UTC+3, no daylight saving). Make calls one Worker endpoint, which keeps Make credit use low and the logic under test.
5. **Every sync is an upsert.** Records are matched on the WHOOP identifier. If sleep is not scored by 07:00, the 22:00 run fills it in. Each run re-reads the last few days.
6. **Food logs store a snapshot.** Each entry saves its calculated calories and macros. Correcting a food later does not rewrite history.
7. **One row per set.** Each set records its exercise and equipment. Progress is keyed on exercise and equipment together, so a machine press is never compared with a barbell press.
8. **Notion calls are throttled.** Plans below Business allow 180 requests a minute, and data source queries about 3 a second. The Worker honours `Retry-After` and reads in pages.
9. **Dates are Kuwait calendar days.** A meal at 00:30 belongs to the new Kuwait day whatever the server's clock zone.

## Databases

The 16 requested databases. The full design is in [DATABASE.md](DATABASE.md).

| Database | Main relations | Notes |
|---|---|---|
| User Profile | Nutrition Goals | One row |
| Nutrition Goals | User Profile | Has an effective-from date, so old days keep old targets |
| Food Database | - | Values per 100 g or 100 ml; raw and cooked are separate foods |
| Daily Food Log | Food, Saved Meal, Recipe, Daily Activity | Stores snapshots |
| Saved Meals | Food | |
| Recipes | Food | |
| Workout Programs | Exercises | Push, Pull, Legs; A and B |
| Exercises | Equipment | |
| Equipment | - | Available and favourite flags |
| Workout Sessions | Program, Daily Activity | |
| Workout Sets | Session, Exercise, Equipment | One row per set |
| Body Measurements | - | Progress photos attached |
| WHOOP Recovery | Daily Activity, Sleep Records | WHOOP id |
| Sleep Records | Daily Activity | WHOOP id |
| Daily Activity | - | One row per day: strain, water, soreness, fatigue, energy, rest day |
| Achievements | Exercise, Session | |

### Database decisions

- Decided: ingredient quantities are stored as structured text, because a Notion relation cannot hold a quantity.
- Decided: the new system replaces the existing Notion fitness databases and starts empty, with no history imported. The old databases are not removed without a separate confirmation, and any automation that depends on them is switched off first.

## Known limits

- **The website is public.** Anyone can open the page; only a logged-in user can load data.
- **WHOOP** allows 100 requests a minute and 10,000 a day by default, far above this use.
- **Barcodes** need a JavaScript scanner, because Safari does not provide the built-in barcode reader. USDA coverage of Gulf products is likely to be thin, so custom foods from labels matter.
- **Notion file links expire**, so progress photos must be requested through the Worker each time.

## References

- WHOOP: [OAuth](https://developer.whoop.com/docs/developing/oauth/), [rate limits](https://developer.whoop.com/docs/developing/rate-limiting/), [v2 migration](https://developer.whoop.com/docs/developing/v1-v2-migration/)
- Notion: [request limits](https://developers.notion.com/reference/request-limits)
- GitHub: [Pages availability](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)
