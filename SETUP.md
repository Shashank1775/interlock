# Setup: what you (the human) must do

Interlock has **no API keys, no env vars and no paid services**. Forge handles auth for every Atlassian
call, and the developer site, Forge hosting, KVS and Rovo are free for development. Everything below
needs your Atlassian identity or your consent, so an agent cannot do it for you.

Already done on this machine: Node 22 (`/opt/homebrew/bin/node`), Forge CLI 16.1.0
(`/opt/homebrew/bin/forge`), `npm install`, and `npm run check` passing.

## Day 1: get it running on a real site (about 45 min)

1. **Atlassian account.** If you don't have one, sign up at https://id.atlassian.com (free).
2. **API token for the CLI.** https://id.atlassian.com/manage-profile/security/api-tokens >
   Create API token. Keep it in your password manager. You only paste it into step 3.
3. **Log the CLI in** (in your own terminal, never in a chat):
   ```bash
   forge login          # your Atlassian email + the API token
   forge whoami         # check it worked
   ```
4. **Get a demo site** (enterprise Jira + Confluence + Rovo, 90 days, you are its admin):
   ```bash
   forge site provision # note the URL it prints, e.g. something.atlassian.net
   ```
   If the pool is full, create a free developer site at https://go.atlassian.com/cloud-dev instead.
   You must be an org admin there, because the Teamwork Graph connector is enabled in admin.atlassian.com.
5. **On the site, create** a Confluence space (e.g. "Plant Docs") and a Jira project with a **Task**
   issue type (any Scrum/Kanban/business template works, e.g. key `QA`).
6. **Register the app** (this replaces the placeholder `app.id` in `manifest.yml` and asks you to
   accept the Forge developer terms, which you should read and accept yourself):
   ```bash
   cd interlock
   forge register       # name it "Interlock"
   ```
7. **Deploy and install. Jira first: it is the required product.**
   ```bash
   forge deploy
   forge install -p Jira --site <your-site>.atlassian.net
   forge install -p Confluence --site <your-site>.atlassian.net
   forge install list   # both rows, same environment
   ```
   Approve the scope/consent screens in the browser yourself.
8. **Run the day-1 checklist** in [docs/SPIKE.md](docs/SPIKE.md): rows 1-9, in order, with
   `forge logs -s 15m` (or `forge tunnel`) open. Every failing row has a named pivot.
   **Do not install on any other site until all 9 rows pass**: after the first installs, the required
   product (Jira) can no longer be switched.
9. **Connect the Teamwork Graph connector** (row 8): admin.atlassian.com > Apps > Connected apps >
   Interlock > connect **Interlock Controls**. Wait about 5 minutes, then try Rovo Search "weld current".

## Before the deadline (Tue Dec 22, 12:00 PT)

10. **Register for Codegeist 2026** on Devpost, if you haven't already.
11. **Optional polish:** the connector icon in `manifest.yml` borrows a Forge docs icon (marked
    `shortcut:`). Swap in a hosted Interlock icon if you have one.
12. **Record the video** (under 3 minutes is safest) following the demo path in [README.md](README.md).
    Say "Teamwork Graph" on screen where it happens: the owner tag "via Teamwork Graph" on lock, and
    Rovo Search finding the lock and drift documents. In step 3, replace the whole wire feed cell with
    `7.6 m/min`: keeping `± 0.3` makes it drift too. Seed about 10 minutes before you record: a page
    Teamwork Graph has not indexed yet falls back to the page owner and the "via Teamwork Graph" tag
    does not show. If it is missing, seed again, wait, and lock on the new page.
13. **Production deploy + share link for judges:**
    ```bash
    forge deploy -e production
    ```
    Then developer console (`forge console` prints the link) > your app > Distribution > enable
    sharing for Jira and Confluence. Copy the **installation link**. Test it once on a second site
    while logged in as a different user, if you can.
14. **Code repository:** if the Devpost form asks for one, create a GitHub repo yourself and push
    (agents were told not to push). `.gitignore` already excludes `node_modules` and `.env*`.
    There are no secrets in the repo.
15. **Submit on Devpost:**
    - Category: **Apps for Specialized Industries**. Bonus: **Best Teamwork Graph Integration**
      (one bonus per submission; this app is built around it).
    - The installation link from step 13, and the judge steps: install on Jira first, then
      Confluence > Apps > **Interlock setup** > Seed demo data, then follow the steps that page lists.
      Mention the connector step (step 9) for the Rovo Search part.
    - The video link and the README text (lead with the problem and the Teamwork Graph usage).
