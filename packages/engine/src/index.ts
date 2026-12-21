import { RepoAnalyzer } from './analyzer.js';
import { detectEdits, generalizations } from './synthesize.js';
import { sweep, type SweepOptions } from './sweep.js';
import { seedFingerprints, validate } from './validate.js';
import type {
  CallCheck,
  DetectedEdit,
  Fix,
  GeneralizationOption,
  Invariant,
  Repo,
  SourceFile,
  SweepResult,
  ValidationResult,
} from './types.js';

export * from './types.js';
export { RepoAnalyzer } from './analyzer.js';
export { detectEdits, generalizations } from './synthesize.js';
export { validate, seedFingerprints } from './validate.js';
export { sweep, sweepRepo, grep, compareWithGrep } from './sweep.js';
export { parseCodeowners, ownersFor, findCodeowners, CODEOWNERS_PATHS } from './owners.js';
export { functionFingerprints, similarity, winnow } from './fingerprint.js';

export interface DraftOption extends GeneralizationOption {
  validation: ValidationResult;
}

export interface DirectiveDraft {
  edit: DetectedEdit;
  options: DraftOption[];
  /** The broadest option that passes the validation gate, if any. */
  recommended: string | null;
}

/**
 * Step 1-2 of Fleetwide: read the fix, derive candidate inspections, and run every candidate
 * through the validation gate. Nothing here calls an LLM; every result is deterministic.
 */
export function draftDirectives(fix: Fix): DirectiveDraft[] {
  return detectEdits(fix).map((edit) => {
    const options = generalizations(edit).map((o) => ({ ...o, validation: validate(fix, o.invariant) }));
    const recommended = options.find((o) => o.validation.passed)?.id ?? null;
    return { edit, options, recommended };
  });
}

/** Step 3: sweep a fleet with an accepted inspection, using copies of the buggy code as extra evidence. */
export function runDirective(fleet: Repo[], fix: Fix, inv: Invariant, opts?: SweepOptions): SweepResult {
  return sweep(fleet, inv, seedFingerprints(fix, inv), opts);
}

/**
 * For merge checks and MCP: check code against active inspections.
 * `context` lets cross-file resolution see the rest of the repository.
 */
export function checkCode(
  files: SourceFile[],
  invariants: Invariant[],
  context: SourceFile[] = [],
): { invariant: Invariant; results: CallCheck[] }[] {
  const byPath = new Map(context.map((f) => [f.path, f]));
  for (const f of files) byPath.set(f.path, f);
  const analyzer = new RepoAnalyzer('snippet', [...byPath.values()]);
  return invariants.map((inv) => ({
    invariant: inv,
    results: files.flatMap((f) => analyzer.checkFile(f.path, inv)),
  }));
}
