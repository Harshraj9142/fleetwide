// In-memory stand-ins for Forge KVS and the Jira REST API, so the whole flow runs locally.
export const store = new Map<string, unknown>();

// Forge KVS rejects keys outside this pattern, so the fake does too.
const KEY = /^(?!\s+$)[a-zA-Z0-9:._\s\-#]+$/;
function checkKey(k: string): string {
  if (!KEY.test(k)) throw new Error(`Field 'key' must match pattern ${KEY.source}: ${k}`);
  return k;
}

export const kvsMock = {
  kvs: {
    get: async (k: string) => structuredClone(store.get(checkKey(k))),
    set: async (k: string, v: unknown) => void store.set(checkKey(k), structuredClone(v)),
    delete: async (k: string) => void store.delete(checkKey(k)),
    query: () => {
      let prefix = '';
      let limit = 50;
      let cursor = 0;
      const q = {
        where: (_p: string, c: { prefix: string }) => ((prefix = c.prefix), q),
        limit: (n: number) => ((limit = n), q),
        cursor: (c: string) => ((cursor = Number(c)), q),
        getMany: async () => {
          const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
          const page = keys.slice(cursor, cursor + limit);
          return {
            results: page.map((key) => ({ key, value: structuredClone(store.get(key)) })),
            nextCursor: cursor + limit < keys.length ? String(cursor + limit) : undefined,
          };
        },
      };
      return q;
    },
  },
  WhereConditions: { beginsWith: (prefix: string) => ({ prefix }) },
};

export interface FakeIssue {
  key: string;
  id: string;
  fields: any;
  comments: any[];
  links: string[];
  properties: Record<string, unknown>;
}

export const jira = {
  issues: new Map<string, FakeIssue>(),
  seq: 100,
  reset() {
    this.issues.clear();
    this.seq = 100;
    this.add('INC-7', { summary: 'Customers refunded twice for a single refund request', project: { key: 'INC' }, priority: { name: 'High' } });
  },
  add(key: string, fields: any) {
    this.issues.set(key, { key, id: String(this.seq++), fields: { status: { name: 'To Do', statusCategory: { key: 'new' } }, ...fields }, comments: [], links: [], properties: {} });
  },
  status(key: string) {
    return this.issues.get(key)!.fields.status.statusCategory.key as string;
  },
};

function respond(status: number, body?: unknown) {
  const t = body === undefined ? '' : JSON.stringify(body);
  return { ok: status < 300, status, text: async () => t, json: async () => JSON.parse(t) };
}

async function requestJira(path: string, init: { method?: string; body?: string } = {}) {
  const method = init.method ?? 'GET';
  const body = init.body ? JSON.parse(init.body) : undefined;
  const [p] = path.split('?');
  let m: RegExpMatchArray | null;
  if (method === 'POST' && p === '/rest/api/3/issue') {
    const project = body.fields.project.key;
    const n = Math.max(0, ...[...jira.issues.keys()].filter((k) => k.startsWith(project + '-')).map((k) => Number(k.split('-')[1]))) + 1;
    const key = `${project}-${n}`;
    jira.add(key, body.fields);
    return respond(201, { id: jira.issues.get(key)!.id, key });
  }
  if (method === 'POST' && p === '/rest/api/3/issueLink') {
    jira.issues.get(body.inwardIssue.key)?.links.push(body.outwardIssue.key);
    return respond(201);
  }
  if ((m = p.match(/^\/rest\/api\/3\/issue\/createmeta\/([^/]+)\/issuetypes$/))) return respond(200, { issueTypes: [{ id: '10001', name: 'Task', subtask: false }, { id: '10002', name: 'Sub-task', subtask: true }] });
  if ((m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)\/comment$/))) {
    jira.issues.get(decodeURIComponent(m[1]))!.comments.push(body.body);
    return respond(201, {});
  }
  if ((m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)\/properties\/([^/]+)$/))) {
    jira.issues.get(decodeURIComponent(m[1]))!.properties[m[2]] = body;
    return respond(204);
  }
  if ((m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)\/transitions$/))) {
    const issue = jira.issues.get(decodeURIComponent(m[1]))!;
    if (method === 'GET') return respond(200, { transitions: [{ id: '11', name: 'To Do', to: { statusCategory: { key: 'new' } } }, { id: '31', name: 'Done', to: { statusCategory: { key: 'done' } } }] });
    issue.fields.status = body.transition.id === '31' ? { name: 'Done', statusCategory: { key: 'done' } } : { name: 'To Do', statusCategory: { key: 'new' } };
    return respond(204);
  }
  if ((m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)$/)) && method === 'GET') {
    const issue = jira.issues.get(decodeURIComponent(m[1]));
    return issue ? respond(200, { id: issue.id, key: issue.key, fields: issue.fields }) : respond(404, { errorMessages: ['not found'] });
  }
  return respond(404, { errorMessages: [`fake jira: no route for ${method} ${path}`] });
}

export const apiMock = {
  default: { asApp: () => ({ requestJira }) },
  route: (strings: TemplateStringsArray, ...vals: unknown[]) =>
    strings.reduce((a, s, i) => a + s + (i < vals.length ? encodeURIComponent(String(vals[i])) : ''), ''),
  fetch: async () => {
    throw new Error('no network in tests');
  },
};
