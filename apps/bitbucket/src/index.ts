// Airworthy Guard: the Bitbucket half of Airworthy.
//  - Merge check: blocks a pull request that breaks a directive (an incident's lesson).
//  - Push trigger: when a default branch changes, sends a snapshot to Airworthy in Jira, which
//    re-inspects the repository and closes (or reopens) its work item.
import api, { assumeTrustedRoute, fetch } from '@forge/api';
import { BitbucketSource, type BitbucketTransport } from '@airworthy/bitbucket';
import { createHmac } from 'node:crypto';

const transport: BitbucketTransport = (path) => api.asApp().requestBitbucket(assumeTrustedRoute(path), { headers: { Accept: 'application/json' } });

const brace = (uuid: string) => encodeURIComponent(uuid.startsWith('{') ? uuid : `{${uuid}}`);

async function bb<T>(path: string): Promise<T> {
  const res = await transport(path);
  const text = await res.text();
  if (!res.ok) throw new Error(`Bitbucket ${res.status} for ${path.split('?')[0]}: ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}

/** Call Airworthy in Jira through its web trigger, signed with the shared secret. */
async function directive<T>(body: unknown): Promise<T> {
  const url = process.env.AIRWORTHY_URL;
  const secret = process.env.AIRWORTHY_SHARED_SECRET;
  if (!url || !secret) throw new Error('Pair Airworthy Guard first: set AIRWORTHY_URL and AIRWORTHY_SHARED_SECRET with `forge variables set --encrypt`.');
  const payload = JSON.stringify(body);
  const ts = String(Date.now());
  const sig = createHmac('sha256', secret).update(`${ts}.${payload}`).digest('hex');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-airworthy-timestamp': ts, 'x-airworthy-signature': sig },
    body: payload,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Airworthy answered ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}

interface MergeCheckEvent {
  workspace: { uuid: string };
  repository: { uuid: string };
  pullrequest: { id: number };
  trigger?: { type: string };
}

export async function mergeCheck(event: MergeCheckEvent) {
  try {
    const ws = brace(event.workspace.uuid);
    const repoId = brace(event.repository.uuid);
    const repo = await bb<{ slug: string; name: string }>(`/2.0/repositories/${ws}/${repoId}?fields=slug,name`);
    const pr = await bb<{ source: { commit: { hash: string } } }>(`/2.0/repositories/${ws}/${repoId}/pullrequests/${event.pullrequest.id}?fields=source.commit.hash`);
    const diff = await bb<{ values: { status: string; new?: { path: string } }[] }>(
      `/2.0/repositories/${ws}/${repoId}/pullrequests/${event.pullrequest.id}/diffstat?pagelen=100&fields=values.status,values.new.path`,
    );
    const changed = diff.values.filter((d) => d.status !== 'removed' && d.new?.path).map((d) => d.new!.path);
    if (!changed.some((p) => /\.(?:[cm]?[jt]sx?)$/.test(p))) return { success: true, message: 'Airworthy: no JavaScript or TypeScript changes.' };

    const source = new BitbucketSource(transport, ws);
    const files = await source.snapshot(repoId, pr.source.commit.hash);
    const r = await directive<{ passed: boolean; message: string }>({ op: 'check', repo: repo.slug, changed, files });
    return { success: r.passed, message: `Airworthy: ${r.message}`.slice(0, 1000) };
  } catch (e) {
    // Fail open with a clear message: a Airworthy outage should not freeze every merge.
    console.error(e);
    return { success: true, message: `Airworthy could not run its check: ${e instanceof Error ? e.message : e}` };
  }
}

export async function onPush(event: any) {
  const wsUuid: string | undefined = event?.workspace?.uuid ?? event?.repository?.workspace?.uuid;
  const repoUuid: string | undefined = event?.repository?.uuid;
  if (!wsUuid || !repoUuid) return console.warn('push event without repository', JSON.stringify(event).slice(0, 500));
  const ws = brace(wsUuid);
  const repoId = brace(repoUuid);
  const repo = await bb<{ slug: string; mainbranch?: { name: string } }>(`/2.0/repositories/${ws}/${repoId}?fields=slug,mainbranch.name`);
  const main = repo.mainbranch?.name ?? 'main';
  const pushed: string[] = (event?.changes ?? event?.push?.changes ?? []).map((c: any) => c?.new?.name ?? c?.ref?.displayId).filter(Boolean);
  if (pushed.length && !pushed.includes(main)) return console.log(`push to ${pushed.join(', ')} ignored; default branch is ${main}`);

  const source = new BitbucketSource(transport, ws);
  const commit = await source.headCommit(repoId);
  const files = await source.snapshot(repoId, commit);
  const r = await directive({ op: 'pushed', repo: repo.slug, commit, files });
  console.log(`re-inspected ${repo.slug} at ${commit.slice(0, 8)}: ${JSON.stringify(r)}`);
}
