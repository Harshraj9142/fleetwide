import { kvs, WhereConditions } from '@forge/kvs';
import type { DirectiveRecord, Settings } from './types';

const DEFAULT_SETTINGS: Settings = { source: 'demo', owners: {}, issueType: 'Task' };

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await kvs.get<Settings>('settings')) ?? {}) };
}

export async function saveSettings(s: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...s };
  await kvs.set('settings', next);
  return next;
}

export async function nextDirectiveId(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const n = ((await kvs.get<number>(`seq:${year}`)) ?? 0) + 1;
  await kvs.set(`seq:${year}`, n);
  return `AD-${year}-${String(n).padStart(3, '0')}`;
}

export async function saveDirective(d: DirectiveRecord): Promise<void> {
  await kvs.set(`directive:${d.id}`, d);
}

export async function getDirective(id: string): Promise<DirectiveRecord | undefined> {
  return kvs.get<DirectiveRecord>(`directive:${id}`);
}

export async function listDirectives(): Promise<DirectiveRecord[]> {
  const out: DirectiveRecord[] = [];
  let cursor: string | undefined;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('directive:')).limit(50);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany<DirectiveRecord>();
    out.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor);
  return out.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
}

export async function deleteDirective(id: string): Promise<void> {
  const d = await getDirective(id);
  if (!d) return;
  for (const r of Object.values(d.repos)) if (r.workItem) await kvs.delete(`workitem:${r.workItem.key}`);
  await kvs.delete(`directive:${id}`);
}

/** Reverse lookup: Jira work item -> the directive and repository it tracks. */
export async function setWorkItem(issueKey: string, ref: { directiveId: string; repo: string }): Promise<void> {
  await kvs.set(`workitem:${issueKey}`, ref);
}

export async function getWorkItem(issueKey: string): Promise<{ directiveId: string; repo: string } | undefined> {
  return kvs.get(`workitem:${issueKey}`);
}

/** Bitbucket source: which pull request fixed an incident. */
export async function setFixRef(issueKey: string, ref: { repo: string; pr: number | string }): Promise<void> {
  await kvs.set(`fixref:${issueKey}`, ref);
}

export async function getFixRef(issueKey: string): Promise<{ repo: string; pr: number | string } | undefined> {
  return kvs.get(`fixref:${issueKey}`);
}
