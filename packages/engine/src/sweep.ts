import { RepoAnalyzer } from './analyzer.js';
import { functionFingerprints, similarity } from './fingerprint.js';
import { findCodeowners, ownersFor, parseCodeowners } from './owners.js';
import { isCodeFile, isTestFile } from './parse.js';
import type { Finding, Fingerprint, GrepComparison, GrepHit, Invariant, Repo, RepoResult, SweepResult } from './types.js';

export interface SweepOptions {
  /** Jaccard similarity (0..1) above which a function counts as a copy of a buggy seed function. */
  similarityThreshold?: number;
  /** Plain-text pattern for the "what grep would find" comparison, e.g. `ledger.post(`. */
  grepPattern?: string;
  includeTests?: boolean;
}

/** Run one inspection across a fleet of repositories. */
export function sweep(fleet: Repo[], inv: Invariant, seeds: Fingerprint[], opts: SweepOptions = {}): SweepResult {
  const threshold = opts.similarityThreshold ?? 0.6;
  const repos: RepoResult[] = fleet.map((repo) => sweepRepo(repo, inv, seeds, threshold, opts.includeTests ?? false));
  const all = repos.flatMap((r) => r.findings);
  const grepPattern = opts.grepPattern ?? `.${inv.target.method}(`;
  const hits = grep(fleet, grepPattern);
  return {
    invariant: inv,
    repos,
    totals: {
      confirmed: all.filter((f) => f.verdict === 'confirmed').length,
      cleared: all.filter((f) => f.verdict === 'cleared').length,
      inconclusive: all.filter((f) => f.verdict === 'inconclusive').length,
      affectedRepos: repos.filter((r) => r.status === 'affected').length,
    },
    grep: { pattern: grepPattern, hits },
    comparison: compareWithGrep(all, hits),
  };
}

export function sweepRepo(repo: Repo, inv: Invariant, seeds: Fingerprint[], threshold = 0.6, includeTests = false): RepoResult {
  const analyzer = new RepoAnalyzer(repo.name, repo.files);
  const rules = parseCodeowners(findCodeowners(repo.files)?.content ?? '');
  const findings: Finding[] = analyzer
    .checkRepo(inv, { includeTests })
    .map((c) => ({ ...c, repo: repo.name, owners: ownersFor(rules, c.file) }));

  // Copies of the buggy function(s): attach as evidence, or report copies whose call we couldn't resolve.
  if (seeds.length) {
    const marker = `.${inv.target.method}(`;
    for (const f of repo.files) {
      if (!isCodeFile(f.path) || (!includeTests && isTestFile(f.path)) || !f.content.includes(marker)) continue;
      for (const fp of functionFingerprints(repo.name, f.path, f.content)) {
        let best: { seed: Fingerprint; sim: number } | null = null;
        for (const seed of seeds) {
          if (seed.repo === repo.name && seed.file === f.path && seed.functionName === fp.functionName) continue;
          const sim = similarity(seed.hashes, fp.hashes);
          if (sim >= threshold && (!best || sim > best.sim)) best = { seed, sim };
        }
        if (!best) continue;
        const clone = {
          similarity: Math.round(best.sim * 100) / 100,
          seedRepo: best.seed.repo,
          seedFile: best.seed.file,
          seedFunction: best.seed.functionName,
        };
        const inside = findings.filter((x) => x.file === f.path && x.line >= fp.line && x.line <= fp.endLine);
        if (inside.length) inside.forEach((x) => (x.clone = clone));
        else {
          findings.push({
            repo: repo.name,
            file: f.path,
            line: fp.line,
            column: 1,
            functionName: fp.functionName,
            snippet: (f.content.split('\n')[fp.line - 1] ?? '').trim(),
            owners: ownersFor(rules, f.path),
            verdict: 'inconclusive',
            reason: `This function is a ${Math.round(best.sim * 100)}% copy of the buggy \`${best.seed.functionName}()\`, but its \`${inv.target.method}()\` call could not be traced to \`${inv.target.module}\``,
            clone,
          });
        }
      }
    }
  }

  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const code = repo.files.filter((f) => isCodeFile(f.path));
  const skipped = includeTests ? 0 : code.filter((f) => isTestFile(f.path)).length;
  const status = findings.some((f) => f.verdict === 'confirmed')
    ? 'affected'
    : findings.some((f) => f.verdict === 'inconclusive')
      ? 'review'
      : 'clear';
  const actionable = findings.filter((f) => f.verdict !== 'cleared');
  const owners = [...new Set(actionable.flatMap((f) => f.owners))];
  return {
    repo: repo.name,
    status,
    owners: owners.length ? owners : ownersFor(rules, '__any__'),
    findings,
    filesScanned: code.length - skipped,
    filesSkipped: skipped,
  };
}

/** What a plain text search finds: every line containing the pattern, comments and tests included. */
export function grep(fleet: Repo[], pattern: string): GrepHit[] {
  const hits: GrepHit[] = [];
  for (const repo of fleet) {
    for (const f of repo.files) {
      if (!isCodeFile(f.path)) continue;
      f.content.split('\n').forEach((line, i) => {
        if (line.includes(pattern)) hits.push({ repo: repo.name, file: f.path, line: i + 1, snippet: line.trim() });
      });
    }
  }
  return hits;
}

export function compareWithGrep(findings: Finding[], hits: GrepHit[]): GrepComparison {
  const key = (repo: string, file: string, line: number) => `${repo}|${file}|${line}`;
  const confirmed = findings.filter((f) => f.verdict === 'confirmed');
  const confirmedKeys = new Set(confirmed.map((f) => key(f.repo, f.file, f.line)));
  const hitKeys = new Set(hits.map((h) => key(h.repo, h.file, h.line)));
  const truePositives = hits.filter((h) => confirmedKeys.has(key(h.repo, h.file, h.line)));
  const inconclusiveKeys = new Set(findings.filter((f) => f.verdict === 'inconclusive').map((f) => key(f.repo, f.file, f.line)));
  return {
    grepHits: hits.length,
    grepTruePositives: truePositives.length,
    grepMissed: confirmed.filter((f) => !hitKeys.has(key(f.repo, f.file, f.line))),
    grepNoise: hits.filter((h) => !confirmedKeys.has(key(h.repo, h.file, h.line)) && !inconclusiveKeys.has(key(h.repo, h.file, h.line))),
  };
}
