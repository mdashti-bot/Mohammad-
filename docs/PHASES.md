# Phases

Work happens one phase at a time. The next phase starts only with the owner's explicit permission.

## Phase 1: Foundation

- [x] Architecture and security documents
- [x] Project structure
- [x] Website and Worker skeletons with tests
- [x] Automated checks and a deployment workflow (inactive)
- [x] Local Git repository
- [x] GitHub repository created and pushed
- [x] Owner's approval

## Phase 2: Notion databases

- [x] 16 databases with relations, rollups and formulas
- [x] Calculations tested
- [x] Design documented
- [x] Test rows removed
- [x] Owner's approval

## Phase 3: Secure backend

- [x] Private sign-in with attempt limits
- [x] Validated reading and writing for all 16 databases
- [x] Duplicate prevention and Notion limit handling
- [x] Website sign-in in English and Arabic
- [x] Tested locally against a stand-in for Notion
- [x] Live on Cloudflare; reading, writing and duplicate prevention tested with the real Notion databases
- [x] Public website switched on
- [x] Owner's approval

## Phase 4: Nutrition tracker

- [x] Daily targets that keep earlier days unchanged
- [x] Food search: own foods, and USDA basic or branded foods
- [x] Custom foods from labels, raw or cooked, with Arabic names
- [x] Logging in g, ml or servings, with edit and delete
- [x] Daily totals, what is left, favourites, recent foods, history and water
- [x] Tested in English and Arabic, on desktop and phone sizes
- [x] USDA key added, and search confirmed on the live website
- [x] Owner's approval

Left for a later phase: saved meals, recipes, barcode scanner, weekly and monthly reports.

## Phase 5: Workout tracker

- [x] Starter equipment, exercises and Push, Pull, Legs program, all editable
- [x] Up to five choices per muscle group, based on the gym's equipment and preferences
- [x] Custom exercises and equipment; replacing exercises during a workout
- [x] Every set recorded with weight, reps, RPE, type and note
- [x] Sets kept on the device and sent when the connection returns
- [x] Last time's weights, only for the same exercise and equipment
- [x] Rest timer and workout history
- [x] Tested in English and Arabic, on desktop and phone sizes
- [x] Starter data added on the live website
- [x] Owner's approval

Left for a later phase: exercise photos.

## Phase 6: Progress and body tracking

- [x] Body weight with weekly averages, measurements and body fat
- [x] Private progress photos, shrunk and without location details
- [x] Strength charts and records for each exercise and equipment
- [x] Weekly volume, sets per muscle group, and totals
- [x] Comparisons by week, month, and 3, 6 and 12 months
- [x] Tested in English and Arabic, on desktop and phone sizes
- [x] Photos tested with the real Notion
- [x] Owner's approval

## Phase 7: Recovery and WHOOP

- [x] Daily check-in: sleep, soreness, fatigue, energy and rest days
- [x] Recovery trends, with WHOOP's measurements beside them when there are any
- [x] WHOOP connection, sync and 30-day import, following its published API
- [x] Tested against a stand-in for WHOOP, in English and Arabic
- [ ] WHOOP connected (the owner does not have one yet; see SETUP.md)
- [ ] Synced twice a day by Make.com (only useful once WHOOP is connected)
- [x] Owner's approval to continue without WHOOP

## Phase 8: Meals, recipes and barcodes

- [x] Saved meals, also made from what was logged
- [x] Recipe calculator by cooked weight or servings
- [x] Barcode scanner, with the number typed by hand as a fallback
- [x] Product lookup in the owner's foods, USDA and Open Food Facts
- [x] Weekly and monthly nutrition reports
- [x] Tested in English and Arabic, on desktop and phone sizes, with a drawn barcode
- [ ] Scanner tried with a real camera
- [x] Owner's approval

## Phase 9: Home screen and awards

- [x] Home screen: calories, macros, water, today's workout, the week, weight and recovery
- [x] Awards: personal records, workout and food streaks, protein, weekly goals and busy months
- [x] Each award saved in Notion once
- [x] Weekly workout goal in Settings
- [x] Tested in English and Arabic, on desktop and phone sizes
- [ ] Tried with the real Notion
- [x] Owner's approval

## Phase 10: Reports and backups

- [x] Weekly and monthly reports in Arabic, each sent once
- [x] Full backups in parts, which fail rather than leave rows out
- [ ] Make.com scenarios for reports and backups, with a retry and failure alerts
- [ ] Tried with the real Notion, Telegram and Google Drive
- [ ] Owner's approval

## Phase 11 onwards

Not defined here. The original brief was cut off partway through Phase 1, so the remaining phases need to be supplied or agreed by the owner.
