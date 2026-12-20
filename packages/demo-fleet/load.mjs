// Loads the "Acme Pay" demo fleet from disk: 14 repositories, plus the incident and its fix.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function readRepo(dir, name) {
  return {
    name,
    files: walk(dir).map((f) => ({ path: relative(dir, f).split(sep).join('/'), content: readFileSync(f, 'utf8') })),
  };
}

/** @returns {{ fleet: {name: string, files: {path: string, content: string}[]}[], fix: any, incident: any, pullRequest: any }} */
export function loadDemo() {
  const reposDir = join(root, 'repos');
  const fleet = readdirSync(reposDir).sort().map((name) => readRepo(join(reposDir, name), name));
  const meta = JSON.parse(readFileSync(join(root, 'fix', 'fix.json'), 'utf8'));
  const after = fleet.find((r) => r.name === meta.pullRequest.repo);
  const fix = {
    repo: after.name,
    repoAfter: after.files,
    changes: meta.pullRequest.changedFiles.map((path) => ({
      path,
      before: readFileSync(join(root, 'fix', 'before', path), 'utf8'),
      after: after.files.find((f) => f.path === path).content,
    })),
  };
  return { fleet, fix, incident: meta.incident, pullRequest: meta.pullRequest };
}
