/** A source file inside a repository. `path` is repo-relative, using forward slashes. */
export interface SourceFile {
  path: string;
  content: string;
}

export interface Repo {
  name: string;
  files: SourceFile[];
}

/** A call target: a method reached from anything exported by `module` (e.g. `@acme/ledger-client` + `post`). */
export interface TargetSpec {
  module: string;
  method: string;
}

/** Every matching call must pass an object at `argIndex` that contains `property`. */
export interface RequiredPropertyInvariant {
  kind: 'required-property';
  target: TargetSpec;
  argIndex: number;
  property: string;
  /** Optional narrowing: only calls whose argument at `argIndex` is this string literal. */
  literalFilter?: { argIndex: number; value: string };
}

/** Every matching call must sit inside a call to `wrapper` (e.g. `withRetry(() => client.post(...))`). */
export interface RequiredWrapperInvariant {
  kind: 'required-wrapper';
  target: TargetSpec;
  wrapper: string;
  literalFilter?: { argIndex: number; value: string };
}

export type Invariant = RequiredPropertyInvariant | RequiredWrapperInvariant;

export type Verdict = 'confirmed' | 'cleared' | 'inconclusive';

export interface CallCheck {
  file: string;
  line: number;
  column: number;
  functionName: string;
  /** The source line of the call, trimmed. */
  snippet: string;
  verdict: Verdict;
  reason: string;
}

/** One changed file in the fix pull request. */
export interface FixChange {
  path: string;
  before: string;
  after: string;
}

export interface Fix {
  repo: string;
  /** Full repository snapshot after the fix (used for cross-file resolution and the "rest of repo" check). */
  repoAfter: SourceFile[];
  changes: FixChange[];
}

export interface DetectedEdit {
  invariant: Invariant;
  file: string;
  line: number;
  description: string;
  /** The literal first argument of the fixed call, if any (e.g. '/refunds'). */
  literal?: string;
}

export interface GeneralizationOption {
  id: string;
  label: string;
  invariant: Invariant;
}

export interface Fingerprint {
  repo: string;
  file: string;
  functionName: string;
  line: number;
  endLine: number;
  hashes: number[];
}

export interface ValidationResult {
  passed: boolean;
  /** Violations the inspection finds in the code before the fix (must be >= 1). */
  flagsBefore: CallCheck[];
  /** Violations the inspection finds in the code after the fix (must be 0). */
  flagsAfter: CallCheck[];
  /** Results on the rest of the fixed repository (other files, after the fix). */
  restOfRepo: CallCheck[];
  checks: { name: string; passed: boolean; detail: string }[];
}

export interface CloneMatch {
  similarity: number;
  seedRepo: string;
  seedFile: string;
  seedFunction: string;
}

export interface Finding extends CallCheck {
  repo: string;
  /** Code owners of the file, from the repository's CODEOWNERS. */
  owners: string[];
  clone?: CloneMatch;
}

export interface RepoResult {
  /** Who should receive the work item: owners of the affected files, else the repository default. */
  owners: string[];
  repo: string;
  status: 'affected' | 'review' | 'clear';
  findings: Finding[];
  filesScanned: number;
  filesSkipped: number;
}

export interface GrepHit {
  repo: string;
  file: string;
  line: number;
  snippet: string;
}

export interface SweepResult {
  invariant: Invariant;
  repos: RepoResult[];
  totals: { confirmed: number; cleared: number; inconclusive: number; affectedRepos: number };
  grep: { pattern: string; hits: GrepHit[] };
  comparison: GrepComparison;
}

/** How a plain text search would have done on the same fleet. */
export interface GrepComparison {
  grepHits: number;
  /** grep hits that are real violations. */
  grepTruePositives: number;
  /** Real violations grep did not find (aliases, factories, re-exports...). */
  grepMissed: Finding[];
  /** grep hits that are not violations (safe calls, comments, tests, unrelated objects). */
  grepNoise: GrepHit[];
}
