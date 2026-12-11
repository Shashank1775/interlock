// Forge KVS access (FROZEN, owned by the lead). The only module that touches storage keys.
import { kvs, WhereConditions } from '@forge/kvs';
import type { PageRecord, SeedResult } from '../types';

const pageKey = (pageId: string) => `page:${pageId}`;
const capaKey = (key: string) => `capa:${key}`;

export const getPage = (pageId: string) => kvs.get<PageRecord>(pageKey(pageId));

/** Saves the record and keeps the CAPA -> pageIds index in step with its locks. */
export async function savePage(rec: PageRecord): Promise<void> {
  // shortcut: read-modify-write without a transaction, fine for demo traffic; use kvs.transact() if two editors race.
  await kvs.set(pageKey(rec.pageId), rec);
  for (const key of new Set(rec.locks.map((l) => l.capaKey))) {
    const ids = (await kvs.get<string[]>(capaKey(key))) ?? [];
    if (!ids.includes(rec.pageId)) await kvs.set(capaKey(key), [...ids, rec.pageId]);
  }
}

export async function pagesForCapa(key: string): Promise<PageRecord[]> {
  const ids = (await kvs.get<string[]>(capaKey(key))) ?? [];
  const recs = await Promise.all(ids.map(getPage));
  return recs.filter((r): r is PageRecord => !!r);
}

/** Every page record, for the Teamwork Graph backfill. */
export async function allPages(): Promise<PageRecord[]> {
  const out: PageRecord[] = [];
  let cursor: string | undefined;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('page:')).limit(20);
    if (cursor) q = q.cursor(cursor);
    const res = await q.getMany<PageRecord>();
    out.push(...res.results.map((r) => r.value));
    cursor = res.nextCursor;
  } while (cursor);
  return out;
}

export const getConnectionId = () => kvs.get<string>('twg:connection');
export const setConnectionId = (id: string | undefined) =>
  id ? kvs.set('twg:connection', id) : kvs.delete('twg:connection');

export const getSeed = () => kvs.get<SeedResult>('seed');
export const setSeed = (s: SeedResult) => kvs.set('seed', s);
