// Atlassian REST + Teamwork Graph client (FROZEN, owned by the lead).
// Every product API call shape the app uses lives here, verified against the current docs.
// Builders call these functions; they never call api.requestJira/requestConfluence directly.
import api, { route, type Route } from '@forge/api';
import type { ConfPage, SetupInfo } from '../types';

/** 'user' only works inside UI Kit resolvers (user context). Triggers, actions and connector handlers use 'app'. */
export type As = 'app' | 'user';
type Init = { method?: 'GET' | 'POST' | 'PUT'; body?: unknown };

async function call<T>(product: 'jira' | 'confluence', path: Route, init: Init, as: As): Promise<T> {
  const client = as === 'user' ? api.asUser() : api.asApp();
  const options = {
    method: init.method ?? 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  };
  const res = product === 'jira' ? await client.requestJira(path, options) : await client.requestConfluence(path, options);
  const text = await res.text();
  // Status + body in the message: this is what docs/SPIKE.md tells you to look for in `forge logs`.
  if (!res.ok) throw new Error(`${product} ${options.method} ${path.value} as ${as} -> ${res.status} ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

// Jira is the required product, so Jira is always called as the app.
const jira = <T>(path: Route, init: Init = {}) => call<T>('jira', path, init, 'app');
const confluence = <T>(path: Route, as: As, init: Init = {}) => call<T>('confluence', path, init, as);

// ---------- Confluence (REST v2) ----------

interface V2Page {
  id: string;
  title: string;
  ownerId?: string | null;
  authorId?: string;
  version: { number: number };
  body?: { storage?: { value: string } };
  _links: { webui: string; base?: string };
}

const toPage = (p: V2Page): ConfPage => ({
  id: p.id,
  title: p.title,
  version: p.version.number,
  body: p.body?.storage?.value ?? '',
  url: `${p._links.base ?? ''}${p._links.webui}`,
  ownerId: p.ownerId ?? undefined,
  authorId: p.authorId,
});

export const getPage = async (pageId: string, as: As) => toPage(await confluence<V2Page>(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, as));

/** Publishes a new version of the page with `body`. */
export const updatePageBody = (page: ConfPage, body: string, message: string, as: As) =>
  confluence<void>(route`/wiki/api/v2/pages/${page.id}`, as, {
    method: 'PUT',
    body: { id: page.id, status: 'current', title: page.title, body: { representation: 'storage', value: body }, version: { number: page.version + 1, message } },
  });

export const createPage = async (spaceId: string, title: string, body: string, as: As) =>
  toPage(
    await confluence<V2Page>(route`/wiki/api/v2/pages`, as, {
      method: 'POST',
      body: { spaceId, status: 'current', title, body: { representation: 'storage', value: body } },
    }),
  );

/** True when the calling user may edit the page (gate for actions that write to Jira as the app). */
export const canEditPage = async (pageId: string) =>
  (await confluence<{ operations: { operation: string; targetType: string }[] }>(route`/wiki/api/v2/pages/${pageId}/operations`, 'user')).operations.some(
    (o) => o.operation === 'update' && o.targetType === 'page',
  );

export const listSpaces = async (as: As) => (await confluence<{ results: SetupInfo['spaces'] }>(route`/wiki/api/v2/spaces?limit=50`, as)).results;

// ---------- Jira (REST v3) ----------

export const listProjects = async () => (await jira<{ values: SetupInfo['projects'] }>(route`/rest/api/3/project/search?maxResults=50`)).values;

/** Throws (404) when the issue does not exist or the app cannot see it. */
export const getIssue = (key: string) => jira<{ key: string }>(route`/rest/api/3/issue/${key}?fields=summary`);

/** Creates an issue of type "Task" (or the project's first standard type). No labels/assignee: they are not on every create screen. */
export async function createIssue(projectKey: string, summary: string, description: AdfDoc): Promise<string> {
  const project = await jira<{ issueTypes: { id: string; name: string; subtask: boolean }[] }>(route`/rest/api/3/project/${projectKey}`);
  const types = project.issueTypes.filter((t) => !t.subtask);
  const type = types.find((t) => t.name === 'Task') ?? types[0];
  const created = await jira<{ key: string }>(route`/rest/api/3/issue`, {
    method: 'POST',
    body: { fields: { project: { key: projectKey }, issuetype: { id: type.id }, summary, description } },
  });
  return created.key;
}

/** Throws when the user is not assignable in that project; callers catch and log. */
export const assignIssue = (key: string, accountId: string) =>
  jira<void>(route`/rest/api/3/issue/${key}/assignee`, { method: 'PUT', body: { accountId } });

/** "Relates" exists on every Jira Cloud site. */
export const linkIssues = (inwardKey: string, outwardKey: string) =>
  jira<void>(route`/rest/api/3/issueLink`, {
    method: 'POST',
    body: { type: { name: 'Relates' }, inwardIssue: { key: inwardKey }, outwardIssue: { key: outwardKey } },
  });

export const addComment = (key: string, body: AdfDoc) =>
  jira<void>(route`/rest/api/3/issue/${key}/comment`, { method: 'POST', body: { body } });

// ---------- Atlassian Document Format (Jira descriptions and comments) ----------

type AdfNode = { type: string; [k: string]: unknown };
export type AdfDoc = { type: 'doc'; version: 1; content: AdfNode[] };
const text = (t: string, href?: string): AdfNode => ({ type: 'text', text: t, ...(href ? { marks: [{ type: 'link', attrs: { href } }] } : {}) });

export const adf = {
  doc: (...content: AdfNode[]): AdfDoc => ({ type: 'doc', version: 1, content }),
  /** Strings become text nodes; empty strings are dropped (ADF rejects empty text). */
  p: (...parts: (string | AdfNode)[]): AdfNode => ({
    type: 'paragraph',
    content: parts.filter((x) => x !== '').map((x) => (typeof x === 'string' ? text(x) : x)),
  }),
  link: (t: string, href: string) => text(t, href),
  mention: (accountId: string): AdfNode => ({ type: 'mention', attrs: { id: accountId } }),
  table: (head: string[], rows: string[][]): AdfNode => ({
    type: 'table',
    content: [head, ...rows].map((cells, i) => ({
      type: 'tableRow',
      content: cells.map((c) => ({ type: i ? 'tableCell' : 'tableHeader', content: [adf.p(c || '-')] })),
    })),
  }),
};

// ---------- Teamwork Graph (curated queries, as the user only) ----------

const PAGE_OWNERS = `query interlock_pageOwners($id: ID!) {
  confluencePageOwners(id: $id, first: 1) {
    edges { node { __typename ... on AtlassianUser { accountId name } } }
  }
}`;

/** Owner of a Confluence page from Teamwork Graph, or undefined (not indexed yet, app-owned page). Only valid in UI Kit resolvers (asUser). */
export async function pageOwnerFromGraph(cloudId: string, pageId: string, attempt = 1): Promise<string | undefined> {
  const res = await api.asUser().requestTeamworkGraph(PAGE_OWNERS, { id: `ari:cloud:confluence:${cloudId}:page/${pageId}` }, 'interlock_pageOwners');
  const json = (await res.json()) as {
    data?: { confluencePageOwners: { edges: { node: { accountId?: string } }[] } };
    errors?: { extensions?: { retryable?: boolean } }[];
  };
  // TWG returns transient 503s (e.g. PERMISSION_RATE_LIMITED) as retryable errors: back off and retry twice.
  if (json.errors?.some((e) => e.extensions?.retryable) && attempt < 3) {
    await new Promise((r) => setTimeout(r, 700 * attempt));
    return pageOwnerFromGraph(cloudId, pageId, attempt + 1);
  }
  // HTTP 200 with `errors` is a failure too (missing scope, bad query).
  if (!res.ok || json.errors?.length || !json.data) throw new Error(`twg interlock_pageOwners -> ${res.status} ${JSON.stringify(json.errors ?? json).slice(0, 300)}`);
  return json.data.confluencePageOwners.edges[0]?.node.accountId;
}
