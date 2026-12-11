# Interlock architecture

Forge app for Jira (required) + Confluence (optional). A CAPA (Jira issue) locks exact values on a
Confluence work instruction ("Weld current | 185 A ± 5"). When the page is published, Interlock
re-parses it and compares each locked value tolerance-aware: OK (inside the locked band), DRIFT
(outside), MISSING (row deleted). Drift opens a "Control drift" Jira issue linked to the CAPA, and
one click on the page restores only the drifted cell. Locks and drift events are pushed into
Teamwork Graph (graph:connector) so Rovo Search finds them; the lock owner comes from a Teamwork
Graph curated query. A Rovo agent answers questions through 3 actions that reuse the same code.

UI Kit only (one UI stack). Storage: Forge KVS. No external egress, no secrets, no LLM calls.

## Data flow

```
 Confluence page                                   Jira CAPA issue
 ┌──────────────────────────┐                      ┌──────────────────────────┐
 │ byline "Interlock"        │ invoke              │ issue panel              │ invoke
 │  pageStatus / lockRows /  ├──────┐              │  capaStatus (KVS only)   ├──────┐
 │  restore                  │      │              └──────────────────────────┘      │
 └──────────────────────────┘      ▼                                                ▼
                      ┌────────────────────────── src/index.ts (handlers) ─────────────────────┐
 publish ──trigger──► │ onPageUpdated ─┐   resolver (makeResolver<Api>)   Rovo actions (GET)    │
 (avi:confluence:     │ skip selfGen.  │   bylineProps   onConnectionChange                      │
  updated:page)       └────────────────┼──────────────────┬───────────────────────────┬─────────┘
                                       ▼                  ▼                           ▼
                      src/core.ts  inspect ─► engine.parseRows + engine.compare   src/graph.ts
                                   detectDrift / lockRows / restore ──────────► syncGraph(rec)
                                       │            │                             graph.setObjects
                                       ▼            ▼                                  │
                         src/lib/atlassian.ts   src/lib/store.ts (KVS)                 ▼
                         Jira REST v3 (as app)   page:<id>  capa:<key>        Teamwork Graph
                         Confluence REST v2      twg:connection  seed         (Rovo Search)
                         TWG curated query (as user)
```

Who calls what, and as whom:

| Caller (context)          | Confluence REST    | Jira REST | Teamwork Graph            |
|---------------------------|--------------------|-----------|---------------------------|
| byline resolver           | as user            | as app    | owner query as user; setObjects |
| page-updated trigger      | as app             | as app    | setObjects                |
| setup page resolver       | as user            | as app    | -                         |
| Jira issue panel resolver | none (KVS only)    | none      | -                         |
| Rovo actions              | as app (check-page)| none      | -                         |
| connector handler         | none               | none      | setObjects (backfill)     |

No Jira-module code calls Confluence (the open 401 report is that direction). docs/SPIKE.md tests
every row above on day 1 and lists the pivot for each failure.

## Drift rules (src/core.ts)

- At most one unresolved DriftEvent per lock. Lock goes non-OK with no open event: new event + Jira
  issue + CAPA comment. Still non-OK with an open event: update that event, no new issue. Back to OK:
  resolve the event as `edited-back`. Restore resolves it as `restored` and comments on the drift issue.
- The byline shows a live check (computed, not persisted). Persisted status comes from the trigger.
- Event id `${lockId}@${pageVersion}` keeps retries idempotent.

## File map (owner in brackets)

| Path | Purpose |
|------|---------|
| `manifest.yml` [lead] | modules, scopes, Rovo agent prompt + actions |
| `src/types.ts` [lead] | all shared data shapes + `Api` resolver contract |
| `src/lib/store.ts` [lead] | the only KVS access (keys `page:`, `capa:`, `twg:connection`, `seed`) |
| `src/lib/atlassian.ts` [lead] | the only REST/TWG access: `getPage`, `updatePageBody`, `createPage`, `canEditPage`, `listSpaces`, `listProjects`, `getIssue`, `createIssue`, `assignIssue`, `linkIssues`, `addComment`, `adf`, `pageOwnerFromGraph` |
| `src/engine.ts` [engine] | `parseRows`, `compare`, `restoreCell` (pure) |
| `src/engine.test.ts` [engine] | the one test file (`npm test`) |
| `src/demo-page.ts` [engine] | demo work instruction storage XHTML |
| `src/seed.ts` [engine] | `setupInfo`, `seedDemo` |
| `src/core.ts` [backend] | `inspect`, `openDrift`, `pageStatus`, `lockRows`, `detectDrift`, `restore`, `capaStatus` |
| `src/graph.ts` [backend] | `syncGraph`, `onConnectionChange` |
| `src/index.ts` [backend] | handlers named in manifest.yml (thin) |
| `src/frontend/ui.tsx` [ui] | shared UI bits + `invoke = makeInvoke<Api>()` |
| `src/frontend/byline.tsx` [ui] | Confluence byline: status, lock, restore |
| `src/frontend/capa-panel.tsx` [ui] | Jira issue panel: CAPA locks + drift history |
| `src/frontend/setup.tsx` [ui] | Confluence global page "Interlock setup" + Seed demo data |
| `docs/SPIKE.md` [lead] | day-1 platform checklist and pivots |

## Env vars, commands, demo path

No env vars or secrets: Forge handles auth for every Atlassian call (`.gitignore` still excludes `.env*`).
Commands and the demo path the video follows are in [README.md](README.md) ("Run it", "Demo path").
