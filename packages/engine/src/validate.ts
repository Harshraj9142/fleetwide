import { RepoAnalyzer } from './analyzer.js';
import { fingerprintsAtLines } from './fingerprint.js';
import type { CallCheck, Fingerprint, Fix, Invariant, ValidationResult } from './types.js';

/**
 * The validation gate: an inspection is accepted only if, on the incident's own fix,
 *  1. it FLAGS the code before the fix,
 *  2. it PASSES the code after the fix,
 *  3. it is quiet (no confirmed violations) on the rest of the fixed repository.
 */
export function validate(fix: Fix, inv: Invariant): ValidationResult {
  const after = new RepoAnalyzer(fix.repo, fix.repoAfter);
  const before = after.withOverrides(fix.changes.map((c) => ({ path: c.path, content: c.before })));
  const changed = new Set(fix.changes.map((c) => c.path));

  const flagsBefore: CallCheck[] = [];
  const flagsAfter: CallCheck[] = [];
  for (const c of fix.changes) {
    flagsBefore.push(...before.checkFile(c.path, inv).filter((r) => r.verdict === 'confirmed'));
    flagsAfter.push(...after.checkFile(c.path, inv).filter((r) => r.verdict === 'confirmed'));
  }
  const restOfRepo = after.checkRepo(inv, { exclude: changed });
  const restConfirmed = restOfRepo.filter((r) => r.verdict === 'confirmed');

  const checks = [
    {
      name: 'Flags the code before the fix',
      passed: flagsBefore.length > 0,
      detail: flagsBefore.length > 0
        ? `${flagsBefore.length} violation(s) found in the pre-fix code`
        : 'The inspection did not find the original bug, so it cannot be trusted',
    },
    {
      name: 'Passes the code after the fix',
      passed: flagsAfter.length === 0,
      detail: flagsAfter.length === 0
        ? 'No violations remain in the fixed code'
        : `${flagsAfter.length} violation(s) still reported after the fix`,
    },
    {
      name: 'Quiet on the rest of the fixed repository',
      passed: restConfirmed.length === 0,
      detail: restConfirmed.length === 0
        ? `${restOfRepo.length} other matching call(s) checked, none violate it`
        : `${restConfirmed.length} other call(s) in ${fix.repo} also violate it: the fix may be incomplete, or the rule too broad`,
    },
  ];
  return { passed: checks.every((c) => c.passed), flagsBefore, flagsAfter, restOfRepo, checks };
}

/** Fingerprints of the buggy functions (before the fix), used to find copies of them elsewhere. */
export function seedFingerprints(fix: Fix, inv: Invariant): Fingerprint[] {
  const result: Fingerprint[] = [];
  const after = new RepoAnalyzer(fix.repo, fix.repoAfter);
  const before = after.withOverrides(fix.changes.map((c) => ({ path: c.path, content: c.before })));
  for (const c of fix.changes) {
    const lines = before.checkFile(c.path, inv).filter((r) => r.verdict === 'confirmed').map((r) => r.line);
    if (lines.length) result.push(...fingerprintsAtLines(fix.repo, c.path, c.before, lines));
  }
  return result;
}
