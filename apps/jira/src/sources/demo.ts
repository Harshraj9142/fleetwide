import { kvs, WhereConditions } from '@forge/kvs';
import type { Fix } from '@fleetwide/engine';
import { DEMO } from '../generated/demo';
import type { PullRequestInfo } from '../types';
import { contentHash, type FixRef, type FleetSource, type LoadedRepo } from './source';

const OVERRIDE = 'demo-file:';

// Forge storage keys may only use letters, digits, spaces and : . _ - #, so '/' in a path is stored as '#'.
const fileKey = (repo: string, path: string) => `${OVERRIDE}${repo}:${path.replace(/\//g, '#')}`;
const pathFromKey = (repo: string, key: string) => key.slice(`${OVERRIDE}${repo}:`.length).replace(/#/g, '/');

/**
 * The bundled "Acme Pay" fleet: 14 services. Edits made in the demo code editor are stored as
 * overrides, so judges can change code and watch Fleetwide re-inspect it.
 */
export class DemoSource implements FleetSource {
  readonly kind = 'demo' as const;

  async listRepos(): Promise<string[]> {
    return DEMO.fleet.map((r) => r.name);
  }

  async loadRepo(name: string): Promise<LoadedRepo> {
    const base = DEMO.fleet.find((r) => r.name === name);
    if (!base) throw new Error(`Unknown demo repository: ${name}`);
    const overrides = await demoOverrides(name);
    const files = base.files.map((f) => ({ path: f.path, content: overrides.get(f.path) ?? f.content }));
    return { repo: { name, files }, commit: contentHash(files) };
  }

  async loadFix(_ref?: FixRef): Promise<{ fix: Fix; pullRequest: PullRequestInfo }> {
    const pr = DEMO.pullRequest;
    return {
      fix: DEMO.fix,
      pullRequest: { repo: pr.repo, id: pr.id, title: pr.title, author: pr.author, changedFiles: pr.changedFiles },
    };
  }
}

export async function demoOverrides(repo: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let cursor: string | undefined;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(`${OVERRIDE}${repo}:`)).limit(50);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany<string>();
    for (const r of page.results) out.set(pathFromKey(repo, r.key), r.value);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

export async function setDemoFile(repo: string, path: string, content: string): Promise<void> {
  const base = DEMO.fleet.find((r) => r.name === repo)?.files.find((f) => f.path === path);
  if (!base) throw new Error(`Unknown demo file: ${repo}/${path}`);
  if (base.content === content) await kvs.delete(fileKey(repo, path));
  else await kvs.set(fileKey(repo, path), content);
}

export async function resetDemoFiles(): Promise<number> {
  let n = 0;
  for (const r of DEMO.fleet) {
    for (const path of (await demoOverrides(r.name)).keys()) {
      await kvs.delete(fileKey(r.name, path));
      n++;
    }
  }
  return n;
}

export function demoIncident() {
  return DEMO.incident;
}
