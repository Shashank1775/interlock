// Drift core: one implementation of lock / check / restore shared by the byline, the trigger and the Rovo actions.
import { addComment, adf, assignIssue, canEditPage, createIssue, getIssue, getPage, linkIssues, pageOwnerFromGraph, updatePageBody, type As } from './lib/atlassian';
import * as store from './lib/store';
import { compare, parseRows, restoreCell } from './engine';
import { syncGraph } from './graph';
import type { Api, Check, ConfPage, DriftEvent, Lock, PageRecord, PageStatus, Row } from './types';

type Inspection = { page: ConfPage; rec?: PageRecord; rows: Row[]; checks: Record<string, Check> };

/** Normalised CAPA key, or undefined when it is not a Jira issue key. */
export function capaKeyOf(raw: unknown): string | undefined {
  const key = String(raw ?? '').trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]+-\d+$/.test(key) ? key : undefined;
}

/** The lock's one unresolved drift event, if any (there is never more than one). */
export const openDrift = (rec: PageRecord, lockId: string) => rec.drift.find((e) => e.lockId === lockId && !e.resolvedAt);

const checkAll = (locks: Lock[], rows: Row[]): Record<string, Check> =>
  Object.fromEntries(locks.map((l) => [l.id, compare(l.lockedRaw, rows.find((r) => r.key === l.key)?.value)]));

/** Reads the page and its record, and checks every lock against the page as it is now. */
export async function inspect(pageId: string, as: As): Promise<Inspection> {
  const [page, rec] = await Promise.all([getPage(pageId, as), store.getPage(pageId)]);
  const rows = parseRows(page.body);
  return { page, rec, rows, checks: checkAll(rec?.locks ?? [], rows) };
}

const toStatus = ({ page, rec, rows, checks }: Inspection): PageStatus => ({
  pageId: page.id,
  title: page.title,
  url: page.url,
  version: page.version,
  locks: (rec?.locks ?? []).map((l) => ({ ...l, live: checks[l.id] })),
  drift: rec?.drift ?? [],
  candidates: rows.filter((r) => !rec?.locks.some((l) => l.key === r.key)),
});

/** Byline view: live check, nothing persisted. */
export const pageStatus = async (pageId: string) => toStatus(await inspect(pageId, 'user'));

export async function lockRows(pageId: string, cloudId: string, accountId: string, input: Parameters<Api['lockRows']>[0]): Promise<PageStatus> {
  const { keys } = input;
  const capaKey = capaKeyOf(input.capaKey);
  const rationale = String(input.rationale ?? '').trim();
  if (!Array.isArray(keys) || !keys.length || !keys.every((k) => typeof k === 'string')) throw new Error('Pick at least one value to lock');
  if (!capaKey) throw new Error('The CAPA must be a Jira issue key, e.g. QA-12');
  if (!rationale || rationale.length > 500) throw new Error('The rationale must be 1-500 characters');

  const [{ page, rec: old, rows }, canEdit, capa, graphOwner] = await Promise.all([
    inspect(pageId, 'user'),
    canEditPage(pageId),
    getIssue(capaKey).catch((e: Error) => void console.error(e.message)),
    pageOwnerFromGraph(cloudId, pageId).catch((e: Error) => void console.warn(`Teamwork Graph owner lookup failed: ${e.message}`)),
  ]);
  if (!canEdit) throw new Error('You need edit permission on this page to lock values');
  if (!capa) throw new Error(`CAPA ${capaKey} not found`);
  const picked = [...new Set(keys)].map((k) => {
    const row = rows.find((r) => r.key === k);
    if (!row) throw new Error(`"${k}" is not a value on this page`);
    return row;
  });

  const pageOwner = page.ownerId ?? page.authorId;
  const [ownerId, ownerSource]: [string, Lock['ownerSource']] = graphOwner
    ? [graphOwner, 'teamwork-graph']
    : pageOwner
      ? [pageOwner, 'page-owner']
      : [accountId, 'locker'];
  console.log(`Interlock lock owner source: ${ownerSource}`); // docs/SPIKE.md row 4 reads this line

  const lockedAt = new Date().toISOString();
  const fresh = picked.map(
    (row): Lock => ({
      id: `${pageId}:${row.key}`,
      key: row.key,
      label: row.label,
      lockedRaw: row.value,
      capaKey,
      rationale,
      ownerId,
      ownerSource,
      lockedBy: accountId,
      lockedAt,
      lockedVersion: page.version,
      status: 'OK',
      observedRaw: row.value,
      checkedVersion: page.version,
    }),
  );
  const rec: PageRecord = {
    pageId,
    title: page.title,
    url: page.url,
    locks: [...(old?.locks ?? []).filter((l) => !fresh.some((f) => f.id === l.id)), ...fresh],
    drift: old?.drift ?? [],
  };
  await store.savePage(rec);
  await syncGraph(rec);
  await addComment(
    capaKey,
    adf.doc(
      adf.p(`Interlock locked ${fresh.length} value(s) on `, adf.link(`${page.title} v${page.version}`, page.url)),
      adf.table(['Parameter', 'Locked value'], fresh.map((l) => [l.label, l.lockedRaw])),
      adf.p(`Why: ${rationale}`),
    ),
  );
  return toStatus({ page, rec, rows, checks: checkAll(rec.locks, rows) });
}

/** Opens the "Control drift" Jira issue for a new event and tells the CAPA. Sets event.issueKey as soon as the issue exists. */
async function raiseDrift(event: DriftEvent, lock: Lock, page: ConfPage): Promise<void> {
  const issueKey = await createIssue(
    lock.capaKey.split('-')[0],
    `Control drift: ${lock.label} on ${page.title}`,
    adf.doc(
      adf.table(['Parameter', 'Locked by CAPA', 'On the page now', 'Result'], [[lock.label, lock.lockedRaw, event.observedRaw ?? 'row removed', event.status]]),
      adf.p(event.reason),
      adf.p(`Why it is locked: ${lock.rationale}`),
      adf.p('Owner: ', adf.mention(lock.ownerId)),
      ...(event.editorId ? [adf.p('Changed by: ', adf.mention(event.editorId))] : []),
      adf.p('Page: ', adf.link(`${page.title} v${page.version}`, page.url)),
      adf.p('Fix: open the page, click Interlock in the byline, then Restore.'),
    ),
  );
  event.issueKey = issueKey;
  await assignIssue(issueKey, lock.ownerId).catch((e: Error) => console.warn(`Could not assign ${issueKey} to the owner: ${e.message}`));
  await linkIssues(issueKey, lock.capaKey);
  await addComment(
    lock.capaKey,
    adf.doc(
      adf.p(
        'Control drift on ',
        adf.link(`${page.title} v${page.version}`, page.url),
        `: ${lock.label} is ${event.observedRaw ?? 'missing'}, locked at ${lock.lockedRaw}. Raised ${issueKey}.`,
      ),
    ),
  );
}

/** Page-updated trigger: persists each lock's status and applies the drift rules in ARCHITECTURE.md. */
export async function detectDrift(pageId: string, editorId: string | undefined, as: As): Promise<void> {
  if (!(await store.getPage(pageId))?.locks.length) return; // most page edits stop here, before any REST call
  const { page, rec, checks } = await inspect(pageId, as);
  if (!rec) return;
  const before = JSON.stringify(rec);
  const now = new Date().toISOString();

  for (const lock of rec.locks) {
    const check = checks[lock.id];
    const open = openDrift(rec, lock.id);
    Object.assign(lock, { status: check.status, observedRaw: check.observedRaw, checkedVersion: page.version });
    if (check.status === 'OK') {
      if (open) Object.assign(open, { resolvedAt: now, resolvedBy: editorId, resolution: 'edited-back' });
    } else if (open) {
      Object.assign(open, { status: check.status, observedRaw: check.observedRaw, reason: check.reason });
    } else {
      const event: DriftEvent = {
        id: `${lock.id}@${page.version}`,
        lockId: lock.id,
        capaKey: lock.capaKey,
        label: lock.label,
        lockedRaw: lock.lockedRaw,
        status: check.status,
        observedRaw: check.observedRaw,
        reason: check.reason,
        pageVersion: page.version,
        editorId,
        detectedAt: now,
      };
      rec.drift.unshift(event);
      // The event is kept even if Jira fails, so a retry never opens a second issue for it.
      await raiseDrift(event, lock, page).catch((e: Error) => console.error(`Interlock could not raise drift ${event.id}: ${e.message}`));
    }
  }

  // shortcut: keeps the newest 50 drift events per page; move history to its own KVS keys if pages drift more than that.
  rec.drift = rec.drift.slice(0, 50);
  if (JSON.stringify(rec) === before) return;
  Object.assign(rec, { title: page.title, url: page.url });
  await store.savePage(rec);
  await syncGraph(rec);
}

/** Writes the locked value back into the drifted cell only, as the user, and resolves the open event. */
export async function restore(pageId: string, accountId: string, lockId: string): Promise<PageStatus> {
  const rec = await store.getPage(pageId);
  const lock = rec?.locks.find((l) => l.id === lockId);
  if (!rec || !lock) throw new Error(`Unknown lock ${lockId}`);

  const page = await getPage(pageId, 'user');
  const body = restoreCell(page.body, lock.key, lock.lockedRaw);
  await updatePageBody(page, body, `Interlock: restored ${lock.label} to ${lock.lockedRaw} per CAPA ${lock.capaKey}`, 'user');
  Object.assign(lock, { status: 'OK', observedRaw: lock.lockedRaw, checkedVersion: page.version + 1 });

  const open = openDrift(rec, lockId);
  if (open) {
    Object.assign(open, { resolvedAt: new Date().toISOString(), resolvedBy: accountId, resolution: 'restored' });
    if (open.issueKey)
      await addComment(
        open.issueKey,
        adf.doc(adf.p(`Restored ${lock.label} to ${lock.lockedRaw} on `, adf.link(`${page.title} v${page.version + 1}`, page.url), ' by ', adf.mention(accountId), '.')),
      ).catch((e: Error) => console.warn(`Could not comment on ${open.issueKey}: ${e.message}`));
  }
  await store.savePage(rec);
  await syncGraph(rec);
  return pageStatus(pageId);
}

/** Jira issue panel: the pages holding this CAPA's locks, filtered to this CAPA. KVS only. */
export const capaStatus = async (capaKey: string): Promise<PageRecord[]> =>
  (await store.pagesForCapa(capaKey)).map((r) => ({
    ...r,
    locks: r.locks.filter((l) => l.capaKey === capaKey),
    drift: r.drift.filter((e) => e.capaKey === capaKey),
  }));
