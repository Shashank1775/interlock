// Teamwork Graph connector: pushes locks and drift events as atlassian:document objects so Rovo Search finds them.
import { graph, types } from '@forge/teamwork-graph';
import * as store from './lib/store';
import type { PageRecord } from './types';

function toDocument(id: string, rec: PageRecord, createdAt: string, issueKeys: string[], displayName: string, description: string, text: string): types.DocumentObject {
  const now = new Date().toISOString();
  return {
    schemaVersion: '1.0',
    id,
    updateSequenceNumber: Date.now(),
    displayName,
    description,
    url: rec.url,
    createdAt,
    lastUpdatedAt: now,
    // shortcut: visible to the whole workspace (replicatesPermissions: false); mirror page restrictions before real customer data
    permissions: [{ accessControls: [{ principals: [{ type: 'EVERYONE' }] }] }],
    associations: { lastUpdatedAt: now, set: [{ associationType: 'issueIdOrKeys', values: issueKeys }] },
    'atlassian:document': { type: { category: 'DOCUMENT', mimeType: 'text/plain' }, content: { mimeType: 'text/plain', text } },
  };
}

const toDocuments = (rec: PageRecord): types.DocumentObject[] => [
  ...rec.locks.map((l) =>
    toDocument(
      `lock:${l.id}`,
      rec,
      l.lockedAt,
      [l.capaKey],
      `${l.label} locked at ${l.lockedRaw} (CAPA ${l.capaKey})`,
      `Why: ${l.rationale}`,
      `${l.label} is locked at ${l.lockedRaw} on the work instruction "${rec.title}" by CAPA ${l.capaKey}. ` +
        `Why: ${l.rationale}. Control owner: ${l.ownerId} (from ${l.ownerSource}). ` +
        `Status ${l.status}${l.observedRaw ? `, the page says ${l.observedRaw}` : ', the row is missing'} at page version ${l.checkedVersion}.`,
    ),
  ),
  ...rec.drift.map((e) =>
    toDocument(
      `drift:${e.id}`,
      rec,
      e.detectedAt,
      e.issueKey ? [e.capaKey, e.issueKey] : [e.capaKey],
      `Control drift: ${e.label} ${e.observedRaw ?? 'removed'} vs ${e.lockedRaw}`,
      e.reason,
      `Control drift on "${rec.title}" version ${e.pageVersion}: ${e.label} is ${e.observedRaw ?? 'missing'} but CAPA ${e.capaKey} locks it at ${e.lockedRaw}. ` +
        `${e.reason}. Why it is locked: ${rec.locks.find((l) => l.id === e.lockId)?.rationale ?? 'not recorded'}. ` +
        `Drift issue ${e.issueKey ?? 'not raised'}. ${e.resolvedAt ? `Resolved (${e.resolution}) at ${e.resolvedAt}.` : 'Still open.'}`,
    ),
  ),
];

/** Upserts the page's locks and drift events into Teamwork Graph. Never throws: graph failures must not break locking or drift. */
export async function syncGraph(rec: PageRecord): Promise<void> {
  try {
    const connectionId = await store.getConnectionId();
    if (!connectionId) {
      console.log('Teamwork Graph connector not connected; skipped');
      return;
    }
    const objects = toDocuments(rec);
    for (let i = 0; i < objects.length; i += 100) {
      const res = await graph.setObjects({ objects: objects.slice(i, i + 100), connectionId });
      const rejected = res.results?.rejected ?? [];
      // success can be true while some objects were rejected, so check both.
      if (!res.success || rejected.length) console.error(`Teamwork Graph setObjects failed for page ${rec.pageId}`, JSON.stringify({ error: res.error, rejected }));
    }
  } catch (e) {
    console.error(`Teamwork Graph sync failed for page ${rec.pageId}: ${(e as Error).message}`);
  }
}

/** graph:connector onConnectionChange. Forge passes the request itself as the first argument. */
export async function onConnectionChange({ action, connectionId }: { action: string; connectionId: string }) {
  if (action === 'DELETED') {
    await store.setConnectionId(undefined); // Atlassian deletes the ingested graph data itself.
  } else {
    await store.setConnectionId(connectionId);
    for (const rec of await store.allPages()) await syncGraph(rec);
  }
  return { success: true };
}
