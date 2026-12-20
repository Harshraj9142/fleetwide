// Rovo agent actions. The same actions are exposed to external coding agents through the rovo:mcp module.
import { checkAgainstDirectives } from './service';
import { getDirective, listDirectives } from './store';
import type { DirectiveRecord } from './types';

type Payload = Record<string, unknown> & { inputs?: Record<string, unknown> };

const input = (p: Payload, name: string): string | undefined => {
  const v = p?.[name] ?? p?.inputs?.[name];
  return v === undefined || v === null || v === '' ? undefined : String(v);
};

const plain = (s: string) => s.replace(/`/g, '');

function brief(d: DirectiveRecord) {
  const repos = Object.values(d.repos);
  const by = (s: string) => repos.filter((r) => r.state === s).map((r) => r.repo);
  return {
    id: d.id,
    rule: plain(d.ruleLabel),
    incident: `${d.incident.key}: ${d.incident.summary}`,
    status: d.status,
    dueDate: d.dueDate,
    violating: by('affected'),
    needsReview: by('review'),
    verified: by('verified'),
  };
}

async function find(id?: string): Promise<DirectiveRecord | undefined> {
  if (id) return getDirective(id.trim().toUpperCase());
  return (await listDirectives())[0];
}

/** list-directives */
export async function listDirectivesAction() {
  const all = await listDirectives();
  if (!all.length) return { directives: [], note: 'No directives have been issued yet.' };
  return { directives: all.map(brief) };
}

/** get-directive-rule: what a coding agent must do, with the compliant pattern from the real fix. */
export async function getRuleAction(payload: Payload) {
  const d = await find(input(payload, 'directiveId'));
  if (!d) return { error: 'No such directive.' };
  const r = d.rule;
  return {
    id: d.id,
    rule: plain(d.ruleLabel),
    why: d.incident.rootCause ?? `Lesson from ${d.incident.key}: ${d.incident.summary}`,
    machineRule: r,
    howToComply:
      r.kind === 'required-property'
        ? `Every call to ${r.target.method}() on a client from ${r.target.module}${r.literalFilter ? ` with '${r.literalFilter.value}'` : ''} must pass an object with a ${r.property} property as argument ${r.argIndex + 1}. Spreading a helper or a variable that sets it is fine.`
        : `Every call to ${r.target.method}() on a client from ${r.target.module} must run inside ${r.wrapper}().`,
    nonCompliantExample: d.example.before,
    compliantExample: d.example.after,
  };
}

/** check-code: check a file a coding agent is about to write against every directive. */
export async function checkCodeAction(payload: Payload) {
  const content = input(payload, 'code');
  const path = input(payload, 'filePath') ?? 'snippet.ts';
  if (!content) return { error: 'Pass the file contents in `code`.' };
  const r = await checkAgainstDirectives([{ path, content }]);
  return {
    passed: r.passed,
    directivesChecked: r.directivesChecked,
    message: r.message,
    violations: r.violations.map((v) => ({
      directive: v.directive,
      rule: v.title,
      line: v.line,
      verdict: v.verdict,
      reason: plain(v.reason),
      code: v.snippet,
      compliantExample: v.compliantExample,
    })),
  };
}

/** fleet-status: which repositories comply with a directive, and the work items tracking the rest. */
export async function fleetStatusAction(payload: Payload) {
  const d = await find(input(payload, 'directiveId'));
  if (!d) return { error: 'No directives yet.' };
  return {
    ...brief(d),
    repositories: Object.values(d.repos)
      .filter((r) => r.state !== 'clear' || r.findings.length)
      .map((r) => ({
        repo: r.repo,
        state: r.state,
        owners: r.owners,
        workItem: r.workItem?.key,
        lastChecked: r.lastCheckedAt,
        commit: r.lastCommit?.slice(0, 8),
        violations: r.findings.filter((f) => f.verdict === 'confirmed').length,
        needsReview: r.findings.filter((f) => f.verdict === 'inconclusive').length,
      })),
    textSearchComparison: d.sweep.grep,
  };
}

/** explain-finding: the evidence behind Airworthy's verdict for one repository. */
export async function explainFindingAction(payload: Payload) {
  const d = await find(input(payload, 'directiveId'));
  const repo = input(payload, 'repo');
  if (!d) return { error: 'No directives yet.' };
  const rc = repo ? d.repos[repo] : undefined;
  if (!rc) return { error: `Pass one of: ${Object.keys(d.repos).join(', ')}` };
  return {
    directive: d.id,
    repo: rc.repo,
    state: rc.state,
    findings: rc.findings.map((f) => ({
      location: `${f.file}:${f.line}`,
      function: f.functionName,
      verdict: f.verdict,
      reason: plain(f.reason),
      code: f.snippet,
      copyOf: f.clone ? `${f.clone.seedRepo}/${f.clone.seedFile} ${f.clone.seedFunction}() (${Math.round(f.clone.similarity * 100)}% similar)` : undefined,
    })),
    history: rc.history,
  };
}
