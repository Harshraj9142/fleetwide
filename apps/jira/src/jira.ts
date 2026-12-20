import api, { route } from '@forge/api';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

async function call<T>(method: Method, path: ReturnType<typeof route>, body?: unknown): Promise<T> {
  const res = await api.asApp().requestJira(path, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Jira ${method} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  if (res.status === 204) return undefined as T;
  const t = await res.text();
  return (t ? JSON.parse(t) : undefined) as T;
}

export interface IssueSummary {
  id: string;
  key: string;
  summary: string;
  projectKey: string;
  priority?: string;
  statusCategory: string;
}

export async function getIssue(key: string): Promise<IssueSummary> {
  const i = await call<any>('GET', route`/rest/api/3/issue/${key}?fields=summary,project,priority,status`);
  return {
    id: i.id,
    key: i.key,
    summary: i.fields.summary,
    projectKey: i.fields.project.key,
    priority: i.fields.priority?.name,
    statusCategory: i.fields.status?.statusCategory?.key ?? 'new',
  };
}

/** The preferred issue type if the project has it, else its first standard type. */
export async function issueTypeFor(projectKey: string, preferred = 'Task'): Promise<{ id: string; name: string }> {
  const r = await call<{ issueTypes?: { id: string; name: string; subtask: boolean }[]; values?: { id: string; name: string; subtask: boolean }[] }>(
    'GET',
    route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`,
  );
  const types = (r.issueTypes ?? r.values ?? []).filter((t) => !t.subtask);
  const t = types.find((x) => x.name.toLowerCase() === preferred.toLowerCase()) ?? types.find((x) => /task|story|bug/i.test(x.name)) ?? types[0];
  if (!t) throw new Error(`Project ${projectKey} has no usable issue type`);
  return t;
}

export async function createIssue(fields: Record<string, unknown>): Promise<{ id: string; key: string }> {
  return call('POST', route`/rest/api/3/issue`, { fields });
}

export async function linkIssues(inwardKey: string, outwardKey: string, type = 'Relates'): Promise<void> {
  await call('POST', route`/rest/api/3/issueLink`, { type: { name: type }, inwardIssue: { key: inwardKey }, outwardIssue: { key: outwardKey } });
}

export async function addComment(key: string, body: unknown): Promise<void> {
  await call('POST', route`/rest/api/3/issue/${key}/comment`, { body });
}

export async function setProperty(key: string, name: string, value: unknown): Promise<void> {
  await call('PUT', route`/rest/api/3/issue/${key}/properties/${name}`, value);
}

/** Move an issue to the first transition that lands in a status of the given category ('done' or 'new'). */
export async function transitionTo(key: string, category: 'done' | 'new' | 'indeterminate'): Promise<boolean> {
  const r = await call<{ transitions: { id: string; name: string; to: { statusCategory: { key: string } } }[] }>(
    'GET',
    route`/rest/api/3/issue/${key}/transitions`,
  );
  const t = r.transitions.find((x) => x.to?.statusCategory?.key === category);
  if (!t) return false;
  await call('POST', route`/rest/api/3/issue/${key}/transitions`, { transition: { id: t.id } });
  return true;
}

export function siteIssueUrl(siteUrl: string | undefined, key: string): string | undefined {
  return siteUrl ? `${siteUrl.replace(/\/$/, '')}/browse/${key}` : undefined;
}
