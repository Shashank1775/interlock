// Shared contract (FROZEN, owned by the lead). Every module imports its data shapes from here.

/** Result of comparing a locked value with what the page says now. */
export type Status = 'OK' | 'DRIFT' | 'MISSING';

/** One lockable parameter found on a page (table row or "Label: value" line). */
export interface Row {
  key: string; // normalised label, stable across edits (engine.keyOf)
  label: string; // label as written on the page
  value: string; // value text as written, entities decoded, e.g. "185 A ± 5"
}

export interface Check {
  status: Status;
  reason: string; // human sentence, e.g. "170 A is below the locked minimum 180 A"
  observedRaw?: string; // undefined when MISSING
}

export interface Lock {
  id: string; // `${pageId}:${key}` (one lock per parameter per page)
  key: string;
  label: string;
  lockedRaw: string; // value at lock time, the value Restore writes back
  capaKey: string; // Jira issue key of the CAPA, e.g. "QA-12"
  rationale: string;
  ownerId: string; // accountId of the control owner
  ownerSource: 'teamwork-graph' | 'page-owner' | 'locker';
  lockedBy: string; // accountId
  lockedAt: string; // ISO
  lockedVersion: number;
  // Last persisted check (written by the page-updated trigger and by Restore).
  status: Status;
  observedRaw?: string;
  checkedVersion: number;
}

export interface DriftEvent {
  id: string; // `${lockId}@${pageVersion}`
  lockId: string;
  capaKey: string;
  label: string;
  lockedRaw: string;
  status: Exclude<Status, 'OK'>;
  observedRaw?: string;
  reason: string;
  pageVersion: number;
  editorId?: string; // accountId of the editor who caused it
  detectedAt: string;
  issueKey?: string; // the "Control drift" Jira issue
  resolvedAt?: string;
  resolvedBy?: string;
  resolution?: 'restored' | 'edited-back';
}

/** Everything Interlock stores about one Confluence page. KVS key: `page:${pageId}`. */
export interface PageRecord {
  pageId: string;
  title: string;
  url: string;
  locks: Lock[];
  drift: DriftEvent[]; // newest first; at most one unresolved event per lock
}

/** A Confluence page as Interlock needs it (from atlassian.getPage). */
export interface ConfPage {
  id: string;
  title: string;
  version: number;
  body: string; // storage format XHTML
  url: string;
  ownerId?: string;
  authorId?: string;
}

/** Byline view: persisted locks with a live status computed from the current page body. */
export interface PageStatus {
  pageId: string;
  title: string;
  url: string;
  version: number;
  locks: (Lock & { live: Check })[];
  drift: DriftEvent[];
  candidates: Row[]; // parsed rows that are not locked yet
}

export interface SeedInput {
  spaceId: string;
  projectKey: string;
}

export interface SeedResult {
  pageId: string;
  pageUrl: string;
  capaKey: string;
  ncrKey: string;
}

export interface SetupInfo {
  spaces: { id: string; key: string; name: string }[];
  projects: { key: string; name: string }[];
  seeded?: SeedResult;
}

/**
 * Resolver contract between UI Kit frontends and the single `resolver` function.
 * Backend: makeResolver<Api>({...}) from '@forge/resolver'. Frontend: makeInvoke<Api>() from '@forge/bridge'.
 * Page id / issue key / accountId always come from the resolver context, never from the payload.
 */
export type Api = {
  pageStatus: () => PageStatus; // byline
  lockRows: (p: { keys: string[]; capaKey: string; rationale: string }) => PageStatus; // byline
  restore: (p: { lockId: string }) => PageStatus; // byline
  capaStatus: () => PageRecord[]; // Jira issue panel: pages holding this CAPA's locks, filtered to this CAPA
  setupInfo: () => SetupInfo; // Confluence global page
  seedDemo: (p: SeedInput) => SeedResult; // Confluence global page
};
