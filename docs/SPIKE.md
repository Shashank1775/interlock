# Day-1 platform spike (run after `forge login`)

Goal: prove every cross-product call direction Interlock uses on the dev site, then lock the
required-app orientation **before installing anywhere else**. The required app cannot be changed
once installations exist (App compatibility docs), so a second site or share-link install freezes it.

Chosen orientation: **Jira required, Confluence optional** (`manifest.yml` `app.compatibility`).
Why: Teamwork Graph connectors only run for apps with a Jira installation, and the open Codegeist
report (community topic 104572: Jira-required app gets 401 calling Confluence as the app) is the
Jira-module -> Confluence direction, which Interlock never uses. Lock creation, restore and seeding
run in Confluence context and call Jira (the required app) as the app.

The spike is the demo path itself: no throwaway code. Every REST failure is thrown by
`src/lib/atlassian.ts` as `<product> <METHOD> <path> as <app|user> -> <status> <body>`, so
`forge logs` tells you exactly which direction failed.

## 0. Setup (about 45 min, you)

Do [SETUP.md](../SETUP.md) steps 1-7 first: CLI login, demo site, space + Jira project, register,
deploy, install Jira then Confluence. Keep `forge logs -s 15m` (or `forge tunnel`) open for every row.

## 1. Directions to test (in demo order)

Record PASS/FAIL in the last column.

| # | Do this | Direction proven | Pass looks like | Result |
|---|---------|------------------|-----------------|--------|
| 1 | Confluence > Apps > **Interlock setup** loads | Confluence module -> Confluence as user (spaces); Confluence module -> Jira as app (projects) | both dropdowns filled | PASS (Dec 11, dev site) |
| 2 | Click **Seed demo data** | Confluence as user: create page; Jira as app: create CAPA + NCR, link | page link + CAPA key shown | PASS: PLAT-33510 / PLAT-33511 |
| 3 | Open the demo page, click **Interlock** in the byline (click Allow on first-use consent) | byline resolver -> Confluence as user (read body) | parameter rows listed | PASS: 14 rows |
| 4 | Lock "Weld current" + "Wire feed speed" to the CAPA | Confluence as user (edit permission); Jira as app (get CAPA, comment); TWG curated query as user | locks listed; CAPA has a comment; log line shows owner source `teamwork-graph` | PASS (TWG lookup hit a retryable 503 once; retry added) |
| 5 | Edit the page: wire feed 7.6, weld current 170 A, **Publish** | trigger -> Confluence as app (read body); trigger -> Jira as app (create, assign, link, comment) | within ~10 s: "Control drift" issue linked to CAPA; byline title "Interlock · 1 drifted" | PASS: PLAT-33512 opened, wire feed stayed OK |
| 6 | Byline > **Restore** on weld current | Confluence as user (PUT page) | new page version "Interlock: restored ..."; only that cell changed | PASS: v3, Restored |
| 7 | Open the CAPA in Jira > **Interlock controls** panel | Jira module reads shared KVS written from Confluence context | locks + drift history shown | PASS |
| 8 | admin.atlassian.com > Apps > Connected apps > Interlock > connect **Interlock Controls**; wait ~5 min; Rovo Search "weld current" | connector `onConnectionChange` + `graph.setObjects` (backfill), and setObjects from Confluence-context functions (steps 4-6 after connecting) | logs show accepted objects, no `rejected`; search finds the lock documents | pending: user connects connector |
| 9 | Rovo chat > agent **Interlock** on the demo page: "Has anything on this page drifted from its CAPA?" | Rovo action -> KVS; check-page -> Confluence as app | answer cites CAPA, values, page version | PASS: cited v3 + PLAT-33510 |

Already proven offline (the real SDKs and screens ran against a simulated site): every handler, the
request shapes, scopes, the drift rules and the UI flow. Only the live platform can prove these,
so watch for them while doing the rows above:

- Row 2: click **Seed demo data** a second time. The new page must get a timestamped title. The retry
  matches Confluence's "already exists" 400 message, which is not in the v2 docs.
- Row 3: the status strip at the top of the modal has a coloured border. If it renders unstyled,
  Forge rejected an xcss token: use `elevation.surface.sunken` in place of
  `color.background.danger` in `src/frontend/ui.tsx`.
- Row 4: the CAPA key link in the byline opens the Jira issue. It is root-relative (`/browse/KEY`).
- Row 6: one `onPageUpdated` run follows the Restore. Whether or not it is `selfGenerated`, no new
  issue may appear.

## 2. Pivots (apply the first one that fixes the failing row, redeploy, retest)

**A. Any Jira call from Confluence context fails (rows 1, 2, 4, 5: 401/403 on `jira ...`)**
1. Target the Jira site context explicitly with `withContext` (public in @forge/api 8.2+, "call a
   specific product context"). In `src/lib/atlassian.ts` `call()`, replace the request line with:
   ```ts
   const ctx = getAppContext().installation?.contexts.map(String).find((c) => c.startsWith(`ari:cloud:${product}:`));
   const target = ctx ? client.withContext(ctx) : client;
   const res = product === 'jira' ? await target.requestJira(path, options) : await target.requestConfluence(path, options);
   ```
   (`import api, { getAppContext, route, type Route } from '@forge/api'`). `forge deploy`, retest.
2. Still failing: flip to **Confluence required, Jira optional**. Only allowed while the dev site is
   the only install: `forge uninstall` both products, swap `required` in `manifest.yml`, deploy,
   install Confluence first, then Jira. Retest rows 1-9. If row 8 now fails (connector needs Jira),
   delete the `graph:connector` module, `src/graph.ts` calls and the `*:object:jira` scopes; the
   Teamwork Graph bonus then rests on the curated read (owner lookup), which Atlassian staff said
   is enough.

**B. Trigger cannot read Confluence as the app (row 5: `confluence GET ... as app -> 401`)**
1. Try pivot A.1 (withContext for `confluence`).
2. Read as the editor: add `allowImpersonation: true` to `read:page:confluence` (scopes become a
   map; see Permissions docs), and in `detectDrift` read with `api.asUser(event.atlassianId)`.
   `forge install --upgrade` both products.
3. Last resort, view-time detection: in `src/core.ts` `pageStatus`, call
   `detectDrift(pageId, accountId, 'user')` before building the status. Drift is then caught when
   anyone opens the byline after publishing (the video still shows it seconds after Publish).

**C. Trigger never fires (row 5, no `onPageUpdated` log)**
Check `forge install list` (Confluence install present, same environment) and that the page is a
classic page, not a live doc (seeded pages are classic). Then use pivot B.3.

**D. Byline asks for consent in a loop (row 3)**
Switch the byline reads to the app: in `src/core.ts` use `'app'` for `inspect` in `pageStatus` and
`lockRows`. Restore keeps `'user'` (Confluence enforces the editor's permission and the audit trail
names them); if Restore also loops, use `'app'` and keep the version message naming the user.

**E. Teamwork Graph owner query returns nothing (row 4 logs owner source `page-owner`)**
Not a blocker: the code falls back to the page owner from REST. Check the app's Teamwork Graph
permissions under Connected apps, wait ~5 min after seeding for indexing, retry. Errors arriving
as HTTP 200 are thrown by `pageOwnerFromGraph()` and logged.

**F. setObjects rejected or connector never called (row 8)**
Log lines print `rejected` reasons. Confirm the connector is connected on the Jira side. If writes
only fail from Confluence-context functions, call `syncGraph` from the Jira panel resolver
(`capaStatus`) as well, so the Jira context pushes the same records.

## 3. Lock it in (end of day 1)

- [ ] Orientation decided: Jira-required / Confluence-required (circle one)
- [ ] Pivots applied: ____
- [ ] Rows 1-9 PASS on the dev site
- [ ] Only then: production deploy (`forge deploy -e production`), Distribution > Sharing with Jira
      + Confluence, install from the share link on the second site as a non-contributor.
