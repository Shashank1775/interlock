# Interlock

**A corrective action that cannot be quietly undone.** Interlock locks the exact work-instruction
values a CAPA fixed (for example `Weld current | 185 A ± 5` on a Confluence page) to that CAPA in
Jira. When someone later publishes an edit that moves a locked value out of tolerance, Interlock opens
a linked "Control drift" issue in Jira, assigns it to the control owner and offers a one-click restore
of just that cell.

Built on Atlassian Forge for Jira + Confluence. Targets Codegeist 2026 **Apps for Specialized
Industries** (manufacturing quality) and the **Best Teamwork Graph Integration** bonus.

## The problem

In a plant, a CAPA (corrective and preventive action) closes when the fix is written into the work
instruction: weld current back to 185 A, wire feed 7.5 m/min. Six months later someone edits the
page, the old value creeps back, and the defect returns. The CAPA in Jira and the page in Confluence
never knew about each other. Quality systems such as ISO 9001 require proof that a corrective action
stayed effective; today that proof is a manual audit.

## What it does

1. **Lock.** On any Confluence page, click **Interlock** in the byline. It lists every parameter it
   can read (table rows and "Label: value" lines). Tick the controlled ones, enter the CAPA key and
   a rationale, and lock. The CAPA gets a comment listing what was locked and why.
2. **Detect.** Every published version is re-parsed and compared tolerance-aware: `7.6 m/min` is
   inside `7.5 m/min ± 0.3` (OK), `170 A` is below `185 A ± 5` (DRIFT), a deleted row is MISSING.
   The engine understands ±, `+5/-3`, ranges, `≤`/`≥`/max/min, relative `± 2%`, unit aliases
   (`amps`, `deg C`, `lpm`) and plain text.
3. **Escalate.** A drift opens one "Control drift" Jira issue: linked to the CAPA, assigned to the
   control owner, with a locked-vs-now table, the editor and the rationale. The CAPA gets a comment.
   The byline title turns into "Interlock · 1 drifted".
4. **Restore.** One click rewrites only the drifted cell (every other byte of the page is untouched),
   publishes a new version with an audit message, resolves the drift and comments on the drift issue.
5. **Ask.** The Rovo agent **Interlock** answers "Has anything on this page drifted from its CAPA?"
   from live data, and Rovo Search finds every lock and drift event.

## How it uses Atlassian tech

| Platform piece | Used for |
|---|---|
| **Teamwork Graph connector** (`graph:connector`, `@forge/teamwork-graph`) | Every lock and drift event is upserted as an `atlassian:document` object, associated with the CAPA and drift issue keys, so Rovo Search and Rovo Chat find "weld current locked at 185 A ± 5 (CAPA QA-1)" next to native content. Backfills on connect, upserts on every change. |
| **Teamwork Graph curated query** (`requestTeamworkGraph`, `confluencePageOwners`) | Finds the control owner of the page when a value is locked. The drift issue is assigned to that owner, and the UI marks the owner "via Teamwork Graph". Falls back to the page owner from REST. |
| **Rovo agent + 3 actions** (`rovo:agent`, `action`) | `get-locks-for-page`, `check-page` (live re-check), `list-drift-for-capa`. They reuse the same core code as the UI and the page context, so the user never pastes an id. |
| **Confluence** | Byline item (UI Kit modal), global page "Interlock setup", `avi:confluence:updated:page` trigger, REST v2 page read/update/create. |
| **Jira** | Issue panel on the CAPA (locks and drift timeline), REST v3 issues, links, comments, assignment. |
| **Forge platform** | UI Kit only (one UI stack), Forge KVS, resolver contract typed end to end with `makeResolver<Api>` / `makeInvoke<Api>`. No external egress, no secrets, no LLM calls of its own. |

## Architecture

```
Confluence page                         Jira CAPA issue
 byline (UI Kit) ──invoke──┐             issue panel (UI Kit) ──invoke──┐
 publish ──trigger──┐      │                                            │
                    ▼      ▼                                            ▼
              src/index.ts  (thin handlers: resolver, trigger, Rovo actions, connector)
                    │
              src/core.ts   inspect · lockRows · detectDrift · restore · capaStatus
               │         │                     │
   src/engine.ts      src/lib/atlassian.ts   src/graph.ts ──setObjects──► Teamwork Graph ──► Rovo Search
   (pure: parse,      (only REST/TWG access)  src/lib/store.ts (only KVS access)
    compare, restore)
```

- One implementation of each rule: the byline, the trigger and the Rovo `check-page` action all call
  `core.inspect`. The engine is pure TypeScript with no I/O, and the only REST and KVS access are
  `src/lib/atlassian.ts` and `src/lib/store.ts`.
- Drift rules: at most one open drift event per lock; event id `lockId@pageVersion` keeps trigger
  retries idempotent; back in tolerance resolves it as `edited-back`, Restore as `restored`.
- Details, the call matrix (who calls what, as app or user) and the file map: [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it

Prerequisites: Node 22+, Forge CLI 16 (`npm i -g @forge/cli`), an Atlassian developer site.
There are **no environment variables or API keys**: Forge handles auth for every Atlassian call.

```bash
npm install
npm run check        # tsc + offline manifest validation + engine tests
forge register       # once: gives the app its real id
forge deploy
forge install -p Jira --site <site>.atlassian.net
forge install -p Confluence --site <site>.atlassian.net
forge tunnel         # optional live dev
```

First-time setup, step by step: [SETUP.md](SETUP.md). Day-1 platform checklist with a fallback for
every cross-product call: [docs/SPIKE.md](docs/SPIKE.md).

## Demo path (judges can reproduce it in about 3 minutes)

1. Confluence > Apps > **Interlock setup**. Pick a space and a Jira project, click **Seed demo data**.
   This creates a weld-cell work instruction plus a CAPA and an NCR in Jira, already linked.
2. Open the work instruction, click **Interlock** in the byline. Tick **Weld current** (185 A ± 5)
   and **Wire feed speed** (7.5 m/min ± 0.3), enter the CAPA key and a rationale, click **Lock 2 values**.
3. Edit the page: replace the whole weld current cell with `170 A` and the whole wire feed cell with
   `7.6 m/min`. Publish.
4. Wait a few seconds and reload. The byline reads **Interlock · 1 drifted**. Jira has
   "Control drift: Weld current on WI-WELD-07 ...", linked to the CAPA and assigned to the owner.
   Wire feed speed stays OK because 7.6 is inside 7.2–7.8.
5. Open the CAPA in Jira: the **Interlock controls** panel shows both locks and the drift timeline.
6. Back on the page: Interlock > **Restore**. Only the weld current cell changes, in a new page
   version that says why. The drift resolves and the drift issue gets a comment.
7. Rovo: open the agent **Interlock** on the page and ask "Has anything on this page drifted from its
   CAPA?". After connecting the connector (admin.atlassian.com > Apps > Connected apps), Rovo Search
   "weld current" finds the Interlock Controls documents (about 5 minutes to index).

## Known limits (deliberate, marked `shortcut:` in the code)

- Tables: no merged cells or nested tables. The parser reads column 0 as the label and column 1 as the value.
- Teamwork Graph objects are visible to the whole site (`EVERYONE`); restricted pages are not mirrored.
- Rovo actions trust the page id they are given, so a Rovo user could read locked values of a page
  they cannot open. Fine for demo data, not for customer data.
- KVS writes are read-modify-write without a transaction, and drift history keeps the newest 50 events per page.
- Restoring a "Label: value" line drops inline formatting on that one line.
- The byline title updates on page reload (Confluence fetches it at render time).
