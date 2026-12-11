// Forge function handlers named in manifest.yml. Thin: all logic lives in core.ts, graph.ts and seed.ts.
import { makeResolver } from '@forge/resolver';
import { capaKeyOf, capaStatus, detectDrift, inspect, lockRows, openDrift, pageStatus, restore } from './core';
import * as store from './lib/store';
import { seedDemo, setupInfo } from './seed';
import type { Api, DriftEvent, Lock, PageRecord } from './types';

// Ids come from the Forge context only, never from the payload.
export const resolver = makeResolver<Api>({
  pageStatus: ({ context }) => pageStatus(context.extension.content.id),
  lockRows: ({ payload, context }) => lockRows(context.extension.content.id, context.cloudId, context.accountId, payload),
  restore: ({ payload, context }) => restore(context.extension.content.id, context.accountId, payload.lockId),
  capaStatus: ({ context }) => capaStatus(context.extension.issue.key),
  setupInfo,
  seedDemo: ({ payload }) => seedDemo(payload),
});

/** Byline title from persisted state (the trigger writes it), so it costs one KVS read. */
export async function bylineProps(payload: { extension: { content: { id: string } } }) {
  const rec = await store.getPage(payload.extension.content.id);
  const locked = rec?.locks.length ?? 0;
  const drifted = rec?.drift.filter((e) => !e.resolvedAt).length ?? 0;
  if (drifted) return { title: `Interlock · ${drifted} drifted`, tooltip: `${drifted} CAPA-locked value(s) changed on this page. Click to restore.` };
  if (locked) return { title: `Interlock · ${locked} locked`, tooltip: `${locked} value(s) on this page are locked to a CAPA` };
  return { title: 'Interlock', tooltip: 'Lock values on this page to a CAPA' };
}

export async function onPageUpdated(event: { selfGenerated?: boolean; atlassianId?: string; content: { id: string } }) {
  // manifest ignoreSelf only works for Jira events, so Restore's own page update is skipped here.
  if (event.selfGenerated) return;
  try {
    await detectDrift(event.content.id, event.atlassianId, 'app');
  } catch (e) {
    console.error(`Interlock drift check failed for page ${event.content.id}: ${(e as Error).message}`);
  }
}

export { onConnectionChange } from './graph';

// ---------- Rovo actions: (payload, context); inputs are LLM-extracted, so validate and fall back to the page/issue context ----------

type ActionPayload = { pageId?: unknown; capaKey?: unknown; context?: { confluence?: { contentId?: unknown }; jira?: { issueKey?: unknown } } };

// shortcut: trusts any page id the agent passes (KVS + check-page read as the app), so locked values of a restricted page are visible to Rovo users; add a per-user permission check before real customer data.
const pageIdOf = (p: ActionPayload) => [p.pageId, p.context?.confluence?.contentId].map(String).find((id) => /^\d+$/.test(id));
const capaOf = (p: ActionPayload) => [p.capaKey, p.context?.jira?.issueKey].map(capaKeyOf).find(Boolean);

const lockOut = (l: Lock) => ({
  parameter: l.label,
  locked: l.lockedRaw,
  capa: l.capaKey,
  rationale: l.rationale,
  ownerAccountId: l.ownerId,
  lastResult: l.status,
  lastSeen: l.observedRaw,
  pageVersion: l.checkedVersion,
});
const driftOut = (e: DriftEvent) => ({
  parameter: e.label,
  locked: e.lockedRaw,
  now: e.observedRaw,
  result: e.status,
  reason: e.reason,
  capa: e.capaKey,
  driftIssue: e.issueKey,
  pageVersion: e.pageVersion,
  detectedAt: e.detectedAt,
  resolution: e.resolution ?? 'open',
});
const pageOut = (r: PageRecord) => ({ pageTitle: r.title, pageUrl: r.url, locks: r.locks.map(lockOut), drift: r.drift.map(driftOut) });

export async function getLocksForPage(payload: ActionPayload) {
  const pageId = pageIdOf(payload);
  const rec = pageId ? await store.getPage(pageId) : undefined;
  return rec?.locks.length ? pageOut(rec) : `No values are locked on ${pageId ? `page ${pageId}` : 'this page'}.`;
}

export async function checkPage(payload: ActionPayload) {
  const pageId = pageIdOf(payload);
  if (!pageId) return 'Open the Confluence page, or give its numeric page id.';
  const { page, rec, checks } = await inspect(pageId, 'app');
  if (!rec?.locks.length) return `No values are locked on "${page.title}".`;
  return {
    pageTitle: page.title,
    pageVersion: page.version,
    pageUrl: page.url,
    values: rec.locks.map((l) => ({
      parameter: l.label,
      locked: l.lockedRaw,
      now: checks[l.id].observedRaw,
      result: checks[l.id].status,
      reason: checks[l.id].reason,
      capa: l.capaKey,
      driftIssue: openDrift(rec, l.id)?.issueKey,
    })),
  };
}

export async function listDriftForCapa(payload: ActionPayload) {
  const capa = capaOf(payload);
  if (!capa) return 'Give the CAPA as a Jira issue key, e.g. QA-12, or open the CAPA issue.';
  const pages = await capaStatus(capa);
  return pages.length ? { capa, pages: pages.map(pageOut) } : `CAPA ${capa} has no Interlock locks.`;
}
