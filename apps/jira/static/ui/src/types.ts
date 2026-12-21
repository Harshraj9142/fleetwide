export type {
  DirectiveRecord,
  RepoCompliance,
  RepoState,
  Settings,
  PullRequestInfo,
  IncidentInfo,
} from '../../../src/types';
export type { Finding } from '@fleetwide/engine';

export interface DiffLine {
  kind: ' ' | '+' | '-';
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface Check {
  name: string;
  passed: boolean;
  detail: string;
}

export interface DraftView {
  needsPullRequest: boolean;
  incident: { key: string; summary: string; severity: string; impact?: string; rootCause?: string };
  source: 'demo' | 'bitbucket';
  existing: { id: string; title: string; status: string; issuedAt: string }[];
  pullRequest?: { repo: string; id: number | string; title: string; author?: string; url?: string; changedFiles: string[] };
  diff?: { path: string; hunks: DiffLine[][] }[];
  edits?: {
    description: string;
    file: string;
    line: number;
    recommended: string | null;
    options: { id: string; label: string; passed: boolean; checks: Check[] }[];
  }[];
}

export interface CheckResult {
  passed: boolean;
  directivesChecked: number;
  message: string;
  violations: { directive: string; title: string; file: string; line: number; verdict: string; reason: string; snippet: string }[];
}
