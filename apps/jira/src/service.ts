import {
  checkCode,
  draftDirectives,
  seedFingerprints,
  sweep,
  sweepRepo,
  type CallCheck,
  type Fix,
  type Invariant,
  type Repo,
  type SourceFile,
} from '@airworthy/engine';
import { fetch } from '@forge/api';
import { bullets, code, codeBlock, doc, h, inline, p, panel, strong, text } from './adf';
import { diffHunks, statementAt } from './diff';
import { addComment, createIssue, getIssue, issueTypeFor, linkIssues, setProperty, transitionTo } from './jira';
import { BitbucketSource, parsePullRequestUrl, type BitbucketTransport } from './sources/bitbucket';
import { DemoSource, demoIncident } from './sources/demo';
import { mapLimit, type FixRef, type FleetSource, type LoadedRepo } from './sources/source';
import {
  getDirective,
  getFixRef,
  getSettings,
  getWorkItem,
  listDirectives,
  nextDirectiveId,
  saveDirective,
  setFixRef,
  setWorkItem,
} from './store';
import type { DirectiveRecord, IncidentInfo, RepoCompliance, RepoState, Settings, SourceKind } from './types';

// ---------------------------------------------------------------- sources

function bitbucketTransport(): BitbucketTransport {
  const token = process.env.BITBUCKET_TOKEN;
  const email = process.env.BITBUCKET_EMAIL;
  const apiToken = process.env.BITBUCKET_API_TOKEN;
  const auth = token
    ? `Bearer ${token}`
    : email && apiToken
      ? `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`
      : null;
  if (!auth) {
    throw new Error(
      'Bitbucket access is not configured. Set BITBUCKET_TOKEN, or BITBUCKET_EMAIL and BITBUCKET_API_TOKEN, with `forge variables set --encrypt`.',
    );
  }
  return (path) => fetch(`https://api.bitbucket.org${path}`, { headers: { Authorization: auth, Accept: 'application/json' } });
}

export function sourceFor(kind: SourceKind, settings: Settings): FleetSource {
  if (kind === 'bitbucket') {
    if (!settings.workspace) throw new Error('Set a Bitbucket workspace in Airworthy settings first.');
    return new BitbucketSource(bitbucketTransport(), settings.workspace, settings.repoFilter);
  }
  return new DemoSource();
}

// ---------------------------------------------------------------- incidents

const DUE_DAYS: Record<string, number> = { 'SEV-1': 3, 'SEV-2': 7, 'SEV-3': 14, 'SEV-4': 30 };

function severityFromPriority(priority?: string): string {
  const pr = (priority ?? '').toLowerCase();
  if (/highest|critical|blocker|p1/.test(pr)) return 'SEV-1';
  if (/high|major|p2/.test(pr)) return 'SEV-2';
  if (/low|minor|trivial|p4|p5/.test(pr)) return 'SEV-4';
  return 'SEV-3';
}

async function incidentInfo(issueKey: string, kind: SourceKind, siteUrl?: string): Promise<IncidentInfo & { projectKey: string }> {
  const issue = await getIssue(issueKey);
  const base = {
    key: issue.key,
    summary: issue.summary,
    severity: severityFromPriority(issue.priority),
    url: siteUrl ? `${siteUrl.replace(/\/$/, '')}/browse/${issue.key}` : undefined,
    projectKey: issue.projectKey,
  };
  if (kind !== 'demo') return base;
  const demo = demoIncident();
  return { ...base, severity: demo.severity, impact: demo.impact, rootCause: demo.rootCause };
}

async function fixFor(issueKey: string, source: FleetSource, prUrl?: string): Promise<FixRef | null> {
  if (source.kind === 'demo') return { repo: 'payments-service', pr: 482 };
  if (prUrl) {
    const parsed = parsePullRequestUrl(prUrl);
    if (!parsed) throw new Error('That is not a Bitbucket pull request link (https://bitbucket.org/<workspace>/<repo>/pull-requests/<id>).');
    const ref = { repo: parsed.repo, pr: parsed.pr };
    await setFixRef(issueKey, ref);
    return ref;
  }
  return (await getFixRef(issueKey)) ?? null;
}

// ---------------------------------------------------------------- step 1-2: read the fix, draft the directive

export async function draft(issueKey: string, opts: { prUrl?: string; siteUrl?: string } = {}) {
  const settings = await getSettings();
  const source = sourceFor(settings.source, settings);
  const incident = await incidentInfo(issueKey, source.kind, opts.siteUrl);
  const existing = (await listDirectives())
    .filter((d) => d.incident.key === issueKey)
    .map((d) => ({ id: d.id, title: d.title, status: d.status, issuedAt: d.issuedAt }));
  const ref = await fixFor(issueKey, source, opts.prUrl);
  if (!ref) return { needsPullRequest: true as const, incident, source: source.kind, existing };

  const { fix, pullRequest } = await source.loadFix(ref);
  const drafts = draftDirectives(fix);
  return {
    needsPullRequest: false as const,
    incident,
    source: source.kind,
    pullRequest,
    existing,
    diff: fix.changes.map((c) => ({ path: c.path, hunks: diffHunks(c.before, c.after) })),
    edits: drafts.map((d) => ({
      description: d.edit.description,
      file: d.edit.file,
      line: d.edit.line,
      recommended: d.recommended,
      options: d.options.map((o) => ({ id: o.id, label: o.label, passed: o.validation.passed, checks: o.validation.checks })),
    })),
  };
}

// ---------------------------------------------------------------- step 3-5: issue, sweep, assign

function grepPatternFor(rule: Invariant, snippet?: string): string {
  const m = snippet?.match(new RegExp(`([A-Za-z_$][\\w$]*)\\s*\\.\\s*${rule.target.method}\\s*\\(`));
  return m ? `${m[1]}.${rule.target.method}(` : `.${rule.target.method}(`;
}

function dueDate(severity: string): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + (DUE_DAYS[severity] ?? 14));
  return d.toISOString().slice(0, 10);
}

function exampleFor(fix: Fix, rule: Invariant, flagsBefore: CallCheck[], editLine: number, editFile: string) {
  const change = fix.changes.find((c) => c.path === editFile) ?? fix.changes[0];
  const beforeLine = flagsBefore.find((f) => f.file === change.path)?.line ?? editLine;
  return { file: change.path, before: statementAt(change.before, beforeLine), after: statementAt(change.after, editLine) };
}

async function loadFleet(source: FleetSource): Promise<{ fleet: Repo[]; commits: Record<string, string>; failed: string[] }> {
  const names = await source.listRepos();
  const loaded = await mapLimit(names, 6, async (n) => {
    try {
      return await source.loadRepo(n);
    } catch (e) {
      console.warn(`could not load ${n}: ${e}`);
      return null;
    }
  });
  const ok = loaded.filter((l): l is LoadedRepo => l !== null);
  return {
    fleet: ok.map((l) => l.repo),
    commits: Object.fromEntries(ok.map((l) => [l.repo.name, l.commit])),
    failed: names.filter((_, i) => loaded[i] === null),
  };
}

export async function issueDirective(input: { issueKey: string; editIndex?: number; optionId?: string; siteUrl?: string; accountId?: string }) {
  const t0 = Date.now();
  const settings = await getSettings();
  const source = sourceFor(settings.source, settings);
  const incident = await incidentInfo(input.issueKey, source.kind, input.siteUrl);
  const ref = await fixFor(input.issueKey, source);
  if (!ref) throw new Error('Link the pull request that fixed this incident first.');
  const { fix, pullRequest } = await source.loadFix(ref);

  const drafts = draftDirectives(fix);
  const d = drafts[input.editIndex ?? 0];
  if (!d) throw new Error('Airworthy could not derive a checkable rule from this fix.');
  const option = d.options.find((o) => o.id === (input.optionId ?? d.recommended));
  if (!option || !option.validation.passed) throw new Error('This rule did not pass the validation gate, so it cannot be issued.');
  const rule = option.invariant;
  const seeds = seedFingerprints(fix, rule);

  const { fleet, commits, failed } = await loadFleet(source);
  const grepPattern = grepPatternFor(rule, option.validation.flagsBefore[0]?.snippet);
  const result = sweep(fleet, rule, seeds, { grepPattern });
  const now = new Date().toISOString();
  const id = await nextDirectiveId();

  const repos: Record<string, RepoCompliance> = {};
  for (const r of result.repos) {
    const confirmed = r.findings.filter((f) => f.verdict === 'confirmed').length;
    const inconclusive = r.findings.filter((f) => f.verdict === 'inconclusive').length;
    repos[r.repo] = {
      repo: r.repo,
      state: r.repo === fix.repo && r.status === 'clear' ? 'verified' : r.status,
      owners: r.owners,
      findings: r.findings,
      lastCheckedAt: now,
      lastCommit: commits[r.repo],
      history: [{ at: now, event: 'Fleet sweep', commit: commits[r.repo], confirmed, inconclusive }],
    };
  }

  const record: DirectiveRecord = {
    id,
    title: option.label,
    summary: '',
    incident: { key: incident.key, summary: incident.summary, severity: incident.severity, url: incident.url, impact: incident.impact, rootCause: incident.rootCause },
    pullRequest,
    rule,
    ruleLabel: option.label,
    optionId: option.id,
    validation: option.validation.checks,
    example: exampleFor(fix, rule, option.validation.flagsBefore, d.edit.line, d.edit.file),
    seeds,
    source: source.kind,
    issuedAt: now,
    issuedBy: input.accountId,
    dueDate: dueDate(incident.severity),
    status: 'active',
    repos,
    sweep: {
      totals: result.totals,
      reposScanned: fleet.length,
      filesScanned: result.repos.reduce((n, r) => n + r.filesScanned, 0),
      durationMs: 0,
      grep: {
        pattern: result.grep.pattern,
        hits: result.comparison.grepHits,
        truePositives: result.comparison.grepTruePositives,
        missed: result.comparison.grepMissed.length,
        noise: result.comparison.grepNoise.length,
      },
    },
  };
  record.summary =
    `${incident.key} was fixed in ${pullRequest.repo} #${pullRequest.id}. Airworthy turned the fix into an inspection, proved it on the fix itself, ` +
    `and swept ${fleet.length} repositories: ${result.totals.confirmed} violation(s) in ${result.totals.affectedRepos} repositories` +
    (result.totals.inconclusive ? `, ${result.totals.inconclusive} call(s) need review.` : '.') +
    (failed.length ? ` Could not read: ${failed.join(', ')}.` : '');
  record.status = isComplied(record) ? 'complied' : 'active';
  await saveDirective(record);

  // Work items, one per repository that has to act.
  const projectKey = settings.projectKey || incident.projectKey;
  const actionable = Object.values(repos).filter((r) => r.state === 'affected' || r.state === 'review');
  if (actionable.length) {
    let issueType: { id: string } | null = null;
    try {
      issueType = await issueTypeFor(projectKey, settings.issueType);
    } catch (e) {
      for (const r of actionable) r.workItemError = String(e);
    }
    if (issueType) {
      await mapLimit(actionable, 4, async (rc) => {
        try {
          const assignee = rc.owners.map((o) => settings.owners[o]).find(Boolean);
          const wi = await createIssue({
            project: { key: projectKey },
            issuetype: { id: issueType!.id },
            summary: `[${id}] ${rc.state === 'review' ? 'Review' : 'Fix'} ${rc.repo}: ${plain(record.ruleLabel)}`.slice(0, 250),
            description: workItemDescription(record, rc),
            labels: ['airworthy', id, rc.state === 'review' ? 'airworthy-review' : 'airworthy-fix'],
            duedate: record.dueDate,
            ...(assignee ? { assignee: { accountId: assignee } } : {}),
          });
          rc.workItem = { key: wi.key, id: wi.id };
          await setWorkItem(wi.key, { directiveId: id, repo: rc.repo });
          await Promise.allSettled([linkIssues(incident.key, wi.key), setProperty(wi.key, 'airworthy', { id, repo: rc.repo })]);
        } catch (e) {
          rc.workItemError = String(e).slice(0, 300);
        }
      });
    }
  }
  record.sweep.durationMs = Date.now() - t0;
  await saveDirective(record);
  await addComment(incident.key, incidentComment(record)).catch((e) => console.warn(`incident comment failed: ${e}`));
  return record;
}

function isComplied(d: DirectiveRecord): boolean {
  return Object.values(d.repos).every((r) => r.state === 'clear' || r.state === 'verified');
}

function plain(s: string): string {
  return s.replace(/`/g, '');
}

// ---------------------------------------------------------------- verification

export async function reinspect(
  directiveId: string,
  repoName: string,
  opts: { files?: SourceFile[]; commit?: string; event?: string } = {},
): Promise<{ directive: DirectiveRecord; repo: RepoCompliance; previous: RepoState }> {
  const d = await getDirective(directiveId);
  if (!d) throw new Error(`Unknown directive ${directiveId}`);
  let loaded: LoadedRepo;
  if (opts.files) loaded = { repo: { name: repoName, files: opts.files }, commit: opts.commit ?? 'pushed' };
  else loaded = await sourceFor(d.source, await getSettings()).loadRepo(repoName);

  const rr = sweepRepo(loaded.repo, d.rule, d.seeds);
  const confirmed = rr.findings.filter((f) => f.verdict === 'confirmed').length;
  const inconclusive = rr.findings.filter((f) => f.verdict === 'inconclusive').length;
  const now = new Date().toISOString();
  const rc: RepoCompliance = d.repos[repoName] ?? {
    repo: repoName,
    state: 'clear',
    owners: rr.owners,
    findings: [],
    lastCheckedAt: now,
    history: [],
  };
  const previous = rc.state;
  const wasTracked = previous === 'affected' || previous === 'review' || previous === 'verified';
  const next: RepoState = rr.status === 'affected' ? 'affected' : rr.status === 'review' ? 'review' : wasTracked ? 'verified' : 'clear';

  rc.findings = rr.findings;
  rc.owners = rr.owners;
  rc.lastCheckedAt = now;
  rc.lastCommit = loaded.commit;
  rc.history.push({ at: now, event: opts.event ?? 'Re-inspection', commit: loaded.commit, confirmed, inconclusive });
  rc.state = next;
  d.repos[repoName] = rc;
  d.status = isComplied(d) ? 'complied' : 'active';
  await saveDirective(d);

  if (rc.workItem) {
    const key = rc.workItem.key;
    if (next === 'verified' && previous !== 'verified') {
      await addComment(key, verifiedComment(d, rc)).catch(() => undefined);
      await transitionTo(key, 'done').catch(() => false);
    } else if (next === 'affected' && previous === 'verified') {
      await transitionTo(key, 'new').catch(() => false);
      await addComment(key, regressionComment(d, rc)).catch(() => undefined);
    }
  }
  return { directive: d, repo: rc, previous };
}

/** Re-inspect every repository a directive tracks (used by the scheduled trigger and the UI). */
export async function reinspectAll(directiveId: string, event = 'Scheduled re-inspection') {
  const d = await getDirective(directiveId);
  if (!d) throw new Error(`Unknown directive ${directiveId}`);
  const tracked = Object.values(d.repos).filter((r) => r.state !== 'clear').map((r) => r.repo);
  for (const repo of tracked) await reinspect(directiveId, repo, { event });
  return getDirective(directiveId);
}

/**
 * Someone moved a directive work item to Done. A work item only closes when the code passes:
 * re-inspect now, and reopen it if the violation is still there.
 */
export async function onWorkItemUpdated(issueKey: string): Promise<string> {
  const ref = await getWorkItem(issueKey);
  if (!ref) return 'not a directive work item';
  const issue = await getIssue(issueKey);
  if (issue.statusCategory !== 'done') return 'not closed';
  const d = await getDirective(ref.directiveId);
  const rc = d?.repos[ref.repo];
  if (!d || !rc || rc.state === 'verified' || rc.state === 'clear') return 'already verified';

  const r = await reinspect(d.id, ref.repo, { event: 'Closed by hand: re-inspected' });
  if (r.repo.state === 'affected') {
    await transitionTo(issueKey, 'new').catch(() => false);
    await addComment(issueKey, reopenedComment(r.directive, r.repo));
    return 'reopened';
  }
  if (r.repo.state === 'review') {
    // Only calls Airworthy cannot decide remain: a person may accept them.
    r.repo.state = 'verified';
    r.repo.history.push({ at: new Date().toISOString(), event: 'Review accepted by a person', commit: r.repo.lastCommit, confirmed: 0, inconclusive: r.repo.findings.filter((f) => f.verdict === 'inconclusive').length });
    r.directive.status = isComplied(r.directive) ? 'complied' : 'active';
    await saveDirective(r.directive);
    return 'review accepted';
  }
  return 'verified';
}

// ---------------------------------------------------------------- prevention: merge checks and coding agents

export interface Violation {
  directive: string;
  title: string;
  incident: string;
  file: string;
  line: number;
  verdict: 'confirmed' | 'inconclusive';
  reason: string;
  snippet: string;
  compliantExample: string;
}

/** Check code against every directive ever issued: directives are standing rules. */
export async function checkAgainstDirectives(files: SourceFile[], context: SourceFile[] = []) {
  const directives = await listDirectives();
  const results = checkCode(files, directives.map((d) => d.rule), context);
  const violations: Violation[] = [];
  results.forEach((r, i) => {
    const d = directives[i];
    for (const c of r.results) {
      if (c.verdict === 'cleared') continue;
      violations.push({
        directive: d.id,
        title: plain(d.title),
        incident: `${d.incident.key}: ${d.incident.summary}`,
        file: c.file,
        line: c.line,
        verdict: c.verdict,
        reason: c.reason,
        snippet: c.snippet,
        compliantExample: d.example.after,
      });
    }
  });
  const blocking = violations.filter((v) => v.verdict === 'confirmed');
  return {
    passed: blocking.length === 0,
    directivesChecked: directives.length,
    violations,
    message: blocking.length
      ? `Blocked by ${[...new Set(blocking.map((v) => v.directive))].join(', ')}: ` +
        blocking.map((v) => `${v.file}:${v.line} ${plain(v.reason)}`).join('; ')
      : violations.length
        ? `Passed, with ${violations.length} call(s) Airworthy could not decide: ${violations.map((v) => `${v.file}:${v.line}`).join(', ')}`
        : `Passed ${directives.length} directive(s).`,
  };
}

// ---------------------------------------------------------------- Jira content

function findingBullets(rc: RepoCompliance) {
  return bullets(
    rc.findings
      .filter((f) => f.verdict !== 'cleared')
      .map((f) => [
        code(`${f.file}:${f.line}`),
        text(` in `),
        code(`${f.functionName}()`),
        text(f.verdict === 'confirmed' ? ' (violation): ' : ' (needs review): '),
        ...inline(f.reason),
        ...(f.clone ? [text(` This function is a ${Math.round(f.clone.similarity * 100)}% structural copy of `), code(`${f.clone.seedRepo}/${f.clone.seedFile}`), text('.')] : []),
      ]),
  );
}

function workItemDescription(d: DirectiveRecord, rc: RepoCompliance) {
  return doc(
    panel('warning', p(strong(`Directive ${d.id}`), text(` was issued after incident ${d.incident.key}: ${d.incident.summary}`))),
    h(3, 'The rule'),
    p(...inline(d.ruleLabel)),
    ...(d.incident.rootCause ? [h(3, 'Why'), p(d.incident.rootCause), ...(d.incident.impact ? [p(d.incident.impact)] : [])] : []),
    h(3, `Where ${rc.repo} breaks it`),
    findingBullets(rc),
    h(3, `How the incident was fixed (${d.pullRequest.repo} #${d.pullRequest.id})`),
    p(text('Before:')),
    codeBlock('typescript', d.example.before),
    p(text('After:')),
    codeBlock('typescript', d.example.after),
    h(3, 'How this work item closes'),
    p(
      text('Airworthy re-inspects '),
      code(rc.repo),
      text(' when code is pushed to its default branch, and closes this work item itself once the code passes. Moving it to Done by hand triggers a re-inspection; it reopens if the violation is still there.'),
    ),
    p(text(`Owners: ${rc.owners.join(', ') || 'unknown'} · Due ${d.dueDate}`)),
  );
}

function incidentComment(d: DirectiveRecord) {
  const tracked = Object.values(d.repos).filter((r) => r.state === 'affected' || r.state === 'review');
  return doc(
    p(strong(`Directive ${d.id} issued. `), ...inline(d.ruleLabel)),
    p(d.summary),
    ...(tracked.length
      ? [bullets(tracked.map((r) => [code(r.repo), text(` — ${r.state === 'affected' ? 'violation' : 'needs review'}`), ...(r.workItem ? [text(` → ${r.workItem.key}`)] : [])]))]
      : []),
    p(text(`A text search for "${d.sweep.grep.pattern}" would have returned ${d.sweep.grep.hits} lines: ${d.sweep.grep.truePositives} real violations, ${d.sweep.grep.noise} false alarms, and it misses ${d.sweep.grep.missed} violations.`)),
  );
}

function verifiedComment(d: DirectiveRecord, rc: RepoCompliance) {
  return doc(
    panel('success', p(strong('Verified by Airworthy. '), text(`Re-inspection of ${rc.repo} at ${shortCommit(rc.lastCommit)} found no violations of ${d.id}.`))),
    p(text('This work item was closed because the code passes, not because someone moved it.')),
  );
}

function regressionComment(d: DirectiveRecord, rc: RepoCompliance) {
  return doc(
    panel('error', p(strong('Regression. '), text(`${rc.repo} at ${shortCommit(rc.lastCommit)} violates ${d.id} again.`))),
    findingBullets(rc),
  );
}

function reopenedComment(d: DirectiveRecord, rc: RepoCompliance) {
  return doc(
    panel('error', p(strong('Reopened by Airworthy. '), text(`This was moved to Done, but ${rc.repo} at ${shortCommit(rc.lastCommit)} still violates ${d.id}:`))),
    findingBullets(rc),
    p(text('It will close by itself once a push to the default branch passes re-inspection.')),
  );
}

function shortCommit(c?: string): string {
  return c ? c.slice(0, 8) : 'the latest commit';
}
