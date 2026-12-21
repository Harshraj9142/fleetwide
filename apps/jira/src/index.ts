import Resolver from '@forge/resolver';
import { webTrigger, type WebTriggerRequest, type WebTriggerResponse } from '@forge/api';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DEMO } from './generated/demo';
import { checkAgainstDirectives, draft, issueDirective, onWorkItemUpdated, reinspect, reinspectAll } from './service';
import { resetDemoFiles, setDemoFile, DemoSource } from './sources/demo';
import { deleteDirective, getDirective, getSettings, listDirectives, saveSettings } from './store';

export { checkCodeAction, explainFindingAction, fleetStatusAction, getRuleAction, listDirectivesAction } from './actions';

// ---------------------------------------------------------------- UI resolvers

const resolver = new Resolver();
type Req = { payload: any; context: any };

const ctx = (req: Req) => ({
  issueKey: req.context?.extension?.issue?.key as string | undefined,
  siteUrl: req.context?.siteUrl as string | undefined,
  accountId: req.context?.accountId as string | undefined,
});

/** Wrap a resolver so errors reach the UI as data instead of a generic failure. */
const safe = (fn: (req: Req) => Promise<unknown>) => async (req: Req) => {
  try {
    return { ok: true, data: await fn(req) };
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
};

resolver.define('draft', safe(async (req) => {
  const c = ctx(req);
  const key = req.payload?.issueKey ?? c.issueKey;
  if (!key) throw new Error('Open Fleetwide from an incident.');
  return draft(key, { prUrl: req.payload?.prUrl, siteUrl: c.siteUrl });
}));

resolver.define('issue', safe(async (req) => {
  const c = ctx(req);
  return issueDirective({
    issueKey: req.payload?.issueKey ?? c.issueKey,
    editIndex: req.payload?.editIndex,
    optionId: req.payload?.optionId,
    siteUrl: c.siteUrl,
    accountId: c.accountId,
  });
}));

resolver.define('list', safe(async () => listDirectives()));
resolver.define('get', safe(async (req) => getDirective(req.payload.id)));
resolver.define('reinspect', safe(async (req) => {
  if (req.payload.repo) return (await reinspect(req.payload.id, req.payload.repo, { event: 'Manual re-inspection' })).directive;
  return reinspectAll(req.payload.id, 'Manual re-inspection');
}));
resolver.define('delete', safe(async (req) => deleteDirective(req.payload.id)));
resolver.define('settings', safe(async () => getSettings()));
resolver.define('guardUrl', safe(async () => webTrigger.getUrl('guard')));
resolver.define('saveSettings', safe(async (req) => saveSettings(req.payload)));

// Demo fleet code editor: real edits, real re-inspection.
resolver.define('demoRepos', safe(async () => DEMO.fleet.map((r) => ({ name: r.name, files: r.files.map((f) => f.path) }))));
resolver.define('demoFile', safe(async (req) => {
  const { repo } = await new DemoSource().loadRepo(req.payload.repo);
  const f = repo.files.find((x) => x.path === req.payload.path);
  const original = DEMO.fleet.find((r) => r.name === req.payload.repo)?.files.find((x) => x.path === req.payload.path)?.content;
  return { content: f?.content ?? '', edited: f?.content !== original };
}));
resolver.define('demoCheck', safe(async (req) => {
  // What the Bitbucket merge check would say about this change.
  const { repo } = await new DemoSource().loadRepo(req.payload.repo);
  const changed = { path: req.payload.path, content: req.payload.content };
  return checkAgainstDirectives([changed], repo.files.filter((f) => f.path !== changed.path));
}));
resolver.define('demoPush', safe(async (req) => {
  await setDemoFile(req.payload.repo, req.payload.path, req.payload.content);
  const results = [];
  for (const d of await listDirectives()) {
    if (d.source !== 'demo') continue;
    const r = await reinspect(d.id, req.payload.repo, { event: `Push to main: ${req.payload.path}` });
    results.push({ directive: d.id, previous: r.previous, state: r.repo.state, workItem: r.repo.workItem?.key });
  }
  return results;
}));
resolver.define('demoReset', safe(async () => resetDemoFiles()));

export const handler = resolver.getDefinitions();

// ---------------------------------------------------------------- Jira trigger: closing a work item by hand

export async function onIssueUpdated(event: any) {
  const changedStatus = (event?.changelog?.items ?? []).some((i: any) => i.field === 'status');
  const key = event?.issue?.key;
  if (!changedStatus || !key) return;
  const outcome = await onWorkItemUpdated(key);
  console.log(`work item ${key}: ${outcome}`);
}

// ---------------------------------------------------------------- scheduled re-inspection (fallback when Guard is not installed)

export async function scheduledReinspection() {
  for (const d of await listDirectives()) {
    if (d.status !== 'active' || d.source !== 'bitbucket') continue;
    await reinspectAll(d.id).catch((e) => console.warn(`re-inspection of ${d.id} failed: ${e}`));
  }
}

// ---------------------------------------------------------------- web trigger for Fleetwide Guard (Bitbucket)

const json = (statusCode: number, body: unknown): WebTriggerResponse => ({
  statusCode,
  headers: { 'Content-Type': ['application/json'] },
  body: JSON.stringify(body),
});

function verified(req: WebTriggerRequest): boolean {
  const secret = process.env.FLEETWIDE_SHARED_SECRET;
  if (!secret) return false;
  const ts = req.headers['x-fleetwide-timestamp']?.[0] ?? '';
  const sig = req.headers['x-fleetwide-signature']?.[0] ?? '';
  if (!ts || Math.abs(Date.now() - Number(ts)) > 5 * 60_000) return false;
  const want = createHmac('sha256', secret).update(`${ts}.${req.body}`).digest('hex');
  return sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}

export async function guardWebtrigger(req: WebTriggerRequest): Promise<WebTriggerResponse> {
  if (!verified(req)) return json(401, { error: 'bad signature' });
  const body = JSON.parse(req.body || '{}');
  try {
    if (body.op === 'check') {
      // Merge check: changed files, with the rest of the repository as context.
      const files = (body.files ?? []) as { path: string; content: string }[];
      const changed = new Set<string>(body.changed ?? files.map((f) => f.path));
      return json(200, await checkAgainstDirectives(files.filter((f) => changed.has(f.path)), files.filter((f) => !changed.has(f.path))));
    }
    if (body.op === 'pushed') {
      // A push to a default branch: re-inspect that repository for every directive that tracks it.
      const out = [];
      for (const d of await listDirectives()) {
        if (d.source !== 'bitbucket' || !d.repos[body.repo]) continue;
        const r = await reinspect(d.id, body.repo, { files: body.files, commit: body.commit, event: `Push ${String(body.commit ?? '').slice(0, 8)}` });
        out.push({ directive: d.id, previous: r.previous, state: r.repo.state });
      }
      return json(200, { reinspected: out });
    }
    if (body.op === 'directives') return json(200, { directives: (await listDirectives()).map((d) => ({ id: d.id, rule: d.rule })) });
    return json(400, { error: `unknown op ${body.op}` });
  } catch (e) {
    console.error(e);
    return json(500, { error: e instanceof Error ? e.message : String(e) });
  }
}
