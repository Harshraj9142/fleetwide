import type { Finding, Fingerprint, Fix, Invariant, Repo, SweepResult } from '@fleetwide/engine';

export interface DemoData {
  fleet: Repo[];
  fix: Fix;
  incident: {
    key: string;
    summary: string;
    severity: string;
    service: string;
    detectedAt: string;
    resolvedAt: string;
    impact: string;
    rootCause: string;
  };
  pullRequest: { repo: string; id: number; title: string; author: string; changedFiles: string[] };
}

export type SourceKind = 'demo' | 'bitbucket';

export interface Settings {
  source: SourceKind;
  /** Bitbucket workspace slug (bitbucket source). */
  workspace?: string;
  /** Only sweep repositories whose name matches this regular expression (bitbucket source). */
  repoFilter?: string;
  /** Project that receives directive work items. Defaults to the incident's project. */
  projectKey?: string;
  issueType?: string;
  /** CODEOWNERS handle -> Jira account id. */
  owners: Record<string, string>;
}

export interface PullRequestInfo {
  repo: string;
  id: number | string;
  title: string;
  author?: string;
  url?: string;
  changedFiles: string[];
}

export interface IncidentInfo {
  key: string;
  summary: string;
  severity: string;
  url?: string;
  impact?: string;
  rootCause?: string;
}

export type RepoState = 'affected' | 'review' | 'clear' | 'verified';

export interface RepoCompliance {
  repo: string;
  state: RepoState;
  owners: string[];
  findings: Finding[];
  workItem?: { key: string; id: string };
  workItemError?: string;
  lastCheckedAt: string;
  lastCommit?: string;
  history: { at: string; event: string; commit?: string; confirmed: number; inconclusive: number }[];
}

export interface DirectiveRecord {
  id: string;
  title: string;
  summary: string;
  incident: IncidentInfo;
  pullRequest: PullRequestInfo;
  rule: Invariant;
  ruleLabel: string;
  optionId: string;
  validation: { name: string; passed: boolean; detail: string }[];
  /** Before/after of the fixed call, shown to teams as the compliant pattern. */
  example: { file: string; before: string; after: string };
  seeds: Fingerprint[];
  source: SourceKind;
  issuedAt: string;
  issuedBy?: string;
  dueDate: string;
  status: 'active' | 'complied';
  repos: Record<string, RepoCompliance>;
  sweep: {
    totals: SweepResult['totals'];
    reposScanned: number;
    filesScanned: number;
    durationMs: number;
    grep: { pattern: string; hits: number; truePositives: number; missed: number; noise: number };
  };
}
