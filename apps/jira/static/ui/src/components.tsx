import { router } from '@forge/bridge';
import type { ReactNode } from 'react';
import type { Check, DiffLine, DirectiveRecord, Finding, RepoCompliance, RepoState } from './types';

/** Text with `code spans`. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/).filter(Boolean).map((part, i) => (part.startsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : <span key={i}>{part}</span>))}
    </>
  );
}

export function openIssue(key: string) {
  void router.open(`/browse/${key}`);
}

export function IssueLink({ k }: { k: string }) {
  return (
    <a
      onClick={(e) => {
        e.preventDefault();
        openIssue(k);
      }}
    >
      {k}
    </a>
  );
}

const STATE: Record<RepoState, { label: string; icon: string; cls: string }> = {
  affected: { label: 'Violation', icon: '✕', cls: 'danger' },
  review: { label: 'Needs review', icon: '?', cls: 'warn' },
  verified: { label: 'Verified', icon: '✓', cls: 'ok' },
  clear: { label: 'Clear', icon: '–', cls: '' },
};

export function StateBadge({ state }: { state: RepoState }) {
  const s = STATE[state];
  return (
    <span className={`badge ${s.cls}`}>
      <span aria-hidden>{s.icon}</span>
      {s.label}
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="row subtle">
      <span className="spinner" />
      {label}
    </span>
  );
}

export function ErrorBanner({ error }: { error: string }) {
  return (
    <div className="banner danger">
      <strong>Something went wrong.</strong> <span>{error}</span>
    </div>
  );
}

export function SectionTitle({ step, done, children }: { step?: number; done?: boolean; children: ReactNode }) {
  return (
    <div className="section-title">
      {step !== undefined && <span className={`step ${done ? 'done' : ''}`}>{done ? '✓' : step}</span>}
      <h2>{children}</h2>
    </div>
  );
}

export function DiffView({ files }: { files: { path: string; hunks: DiffLine[][] }[] }) {
  return (
    <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
      {files.map((f) => (
        <div className="diff" key={f.path}>
          <div className="diff-file">{f.path}</div>
          <pre>
            {f.hunks.map((h, hi) => (
              <div key={hi}>
                {hi > 0 && <div className="hunk-sep" />}
                {h.map((l, i) => (
                  <span key={i} className={`ln ${l.kind === '+' ? 'add' : l.kind === '-' ? 'del' : ''}`}>
                    <span className="gutter">{l.kind === ' ' ? '' : l.kind}</span>
                    {l.text}
                  </span>
                ))}
              </div>
            ))}
          </pre>
        </div>
      ))}
    </div>
  );
}

export function Gate({ checks }: { checks: Check[] }) {
  return (
    <ul className="checks">
      {checks.map((c) => (
        <li key={c.name}>
          <span className={`tick ${c.passed ? '' : 'fail'}`} aria-label={c.passed ? 'passed' : 'failed'}>
            {c.passed ? '✓' : '✕'}
          </span>
          <span>
            <strong>{c.name}.</strong> <span className="subtle">{c.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Stats({ d }: { d: DirectiveRecord }) {
  const t = d.sweep.totals;
  return (
    <div className="stats">
      <Stat value={d.sweep.reposScanned} label={`Repositories inspected · ${d.sweep.filesScanned} files`} />
      <Stat value={t.confirmed} label="Violations" badge={<span className="badge danger">✕</span>} />
      <Stat value={t.affectedRepos} label="Repositories affected" />
      <Stat value={t.inconclusive} label="Calls needing review" badge={<span className="badge warn">?</span>} />
    </div>
  );
}

function Stat({ value, label, badge }: { value: number; label: string; badge?: ReactNode }) {
  return (
    <div className="stat">
      <div className="value">{value}</div>
      <div className="label">
        {badge}
        {label}
      </div>
    </div>
  );
}

/** How a text search for the same call would have done, against Airworthy. */
export function GrepCompare({ d }: { d: DirectiveRecord }) {
  const g = d.sweep.grep;
  const t = d.sweep.totals;
  const grepReview = Math.max(0, g.hits - g.truePositives - g.noise);
  const scale = Math.max(g.hits + g.missed, t.confirmed + t.inconclusive, 1);
  const seg = (n: number, cls: string, tip: string) =>
    n > 0 ? (
      <div className={`seg ${cls}`} style={{ flex: `${n} 0 0` }}>
        {n}
        <span className="tip">{tip}</span>
      </div>
    ) : null;
  const pad = (used: number) => <div style={{ flex: `${scale - used} 0 0` }} />;
  return (
    <div>
      <div className="compare">
        <div className="who">
          Text search
          <span className="small muted">
            <code>{g.pattern}</code>
          </span>
        </div>
        <div className="bar" role="img" aria-label={`Text search: ${g.hits} hits, ${g.truePositives} real, ${g.noise} false alarms, ${g.missed} missed`}>
          {seg(g.truePositives, 'tp', `${g.truePositives} real violations found`)}
          {seg(grepReview, 'review', `${grepReview} undecidable call(s)`)}
          {seg(g.noise, 'noise', `${g.noise} false alarms: safe calls, comments, tests, other objects`)}
          {seg(g.missed, 'missed', `${g.missed} violations missed: aliases, factories, re-exports`)}
          {pad(g.truePositives + grepReview + g.noise + g.missed)}
        </div>
        <div className="who">
          Airworthy
          <span className="small muted">module-aware inspection</span>
        </div>
        <div className="bar" role="img" aria-label={`Airworthy: ${t.confirmed} violations, ${t.inconclusive} for review, none missed`}>
          {seg(t.confirmed, 'tp', `${t.confirmed} violations, each with evidence`)}
          {seg(t.inconclusive, 'review', `${t.inconclusive} call(s) Airworthy cannot decide: sent for review`)}
          {pad(t.confirmed + t.inconclusive)}
        </div>
      </div>
      <div className="legend mt-s">
        <span>
          <span className="key" style={{ background: 'var(--ok-bold)' }} />
          Real violation found
        </span>
        <span>
          <span className="key" style={{ background: 'var(--warn-bg)', border: '1px solid var(--warn-text)' }} />
          False alarm
        </span>
        <span>
          <span className="key" style={{ border: '1.5px dashed var(--danger-bold)' }} />
          Violation missed
        </span>
        <span>
          <span className="key" style={{ background: 'var(--neutral)' }} />
          Needs a person
        </span>
      </div>
      <p className="small subtle mt-s">
        A text search for <code>{g.pattern}</code> returns {g.hits} lines: {g.truePositives} real, {g.noise} false alarms, and it misses {g.missed} violations
        that use another name for the same client. Airworthy found {t.confirmed}.
      </p>
    </div>
  );
}

export function FleetMap({
  repos,
  selected,
  onSelect,
  flash,
}: {
  repos: RepoCompliance[];
  selected?: string;
  onSelect?: (repo: string) => void;
  flash?: string;
}) {
  const order: Record<RepoState, number> = { affected: 0, review: 1, verified: 2, clear: 3 };
  const sorted = [...repos].sort((a, b) => order[a.state] - order[b.state] || a.repo.localeCompare(b.repo));
  return (
    <div className="fleet">
      {sorted.map((r) => {
        const v = r.findings.filter((f) => f.verdict === 'confirmed').length;
        const q = r.findings.filter((f) => f.verdict === 'inconclusive').length;
        return (
          <button
            key={r.repo}
            className={`tile ${r.state} ${selected === r.repo ? 'selected' : ''} ${flash === r.repo ? 'flash' : ''}`}
            onClick={() => onSelect?.(r.repo)}
            title={`${r.repo}: ${STATE[r.state].label}`}
          >
            <div className="row spread">
              <span className="name">{r.repo}</span>
            </div>
            <div className="row mt-s wrap" style={{ gap: 6 }}>
              <StateBadge state={r.state} />
              {r.workItem && <span className="small subtle">{r.workItem.key}</span>}
            </div>
            <div className="meta">
              {r.state === 'affected' && `${v} violation${v === 1 ? '' : 's'}`}
              {r.state === 'review' && `${q} call${q === 1 ? '' : 's'} to review`}
              {r.state === 'verified' && `passes at ${r.lastCommit?.slice(0, 8) ?? 'latest'}`}
              {r.state === 'clear' && (r.findings.length ? `${r.findings.length} safe call${r.findings.length === 1 ? '' : 's'}` : 'not affected')}
              {r.owners.length > 0 && ` · ${r.owners[0]}`}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function FindingCard({ f }: { f: Finding }) {
  const label = f.verdict === 'confirmed' ? <span className="badge danger">✕ Violation</span> : f.verdict === 'inconclusive' ? <span className="badge warn">? Needs review</span> : <span className="badge ok">✓ Safe</span>;
  return (
    <div className={`finding ${f.verdict}`}>
      <div className="row wrap spread">
        <span className="row" style={{ gap: 6 }}>
          {label}
          <code>
            {f.file}:{f.line}
          </code>
          <span className="small subtle">in {f.functionName}()</span>
        </span>
        {f.clone && (
          <span className="badge info plain" title={`Copy of ${f.clone.seedRepo}/${f.clone.seedFile}`}>
            {Math.round(f.clone.similarity * 100)}% copy of {f.clone.seedFunction}()
          </span>
        )}
      </div>
      <div className="small mt-s">
        <Rich text={f.reason} />
      </div>
      <pre>{f.snippet}</pre>
    </div>
  );
}

export function RepoDetail({ rc, onReinspect, busy }: { rc: RepoCompliance; onReinspect?: () => void; busy?: boolean }) {
  return (
    <div className="card">
      <div className="row spread wrap">
        <div className="row">
          <h2>{rc.repo}</h2>
          <StateBadge state={rc.state} />
        </div>
        <div className="row">
          {rc.workItem && (
            <span className="small">
              Work item <IssueLink k={rc.workItem.key} />
            </span>
          )}
          {onReinspect && (
            <button className="btn" onClick={onReinspect} disabled={busy}>
              {busy ? 'Inspecting…' : 'Re-inspect'}
            </button>
          )}
        </div>
      </div>
      <div className="small subtle mt-s">
        Owners: {rc.owners.join(', ') || 'unknown'} · last inspected {new Date(rc.lastCheckedAt).toLocaleString()}
        {rc.lastCommit && ` at ${rc.lastCommit.slice(0, 8)}`}
      </div>
      {rc.workItemError && <div className="banner warn mt-s small">Work item could not be created: {rc.workItemError}</div>}
      <div className="mt">
        {rc.findings.length === 0 && <div className="muted">No calls to the target in this repository.</div>}
        {rc.findings.map((f, i) => (
          <FindingCard key={i} f={f} />
        ))}
      </div>
      <h3 className="mt">History</h3>
      <ul className="timeline">
        {[...rc.history].reverse().map((h, i) => (
          <li key={i}>
            <span className="muted" style={{ minWidth: 150 }}>
              {new Date(h.at).toLocaleString()}
            </span>
            <span className="grow">{h.event}</span>
            <span className={h.confirmed ? 'badge danger' : h.inconclusive ? 'badge warn' : 'badge ok'}>
              {h.confirmed ? `${h.confirmed} violation${h.confirmed === 1 ? '' : 's'}` : h.inconclusive ? `${h.inconclusive} to review` : 'passes'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Example({ d }: { d: DirectiveRecord }) {
  return (
    <div className="two-col">
      <div>
        <h3>Before the fix</h3>
        <div className="diff">
          <pre>
            {d.example.before.split('\n').map((l, i) => (
              <span key={i} className="ln">
                {l}
              </span>
            ))}
          </pre>
        </div>
      </div>
      <div>
        <h3>After the fix (compliant)</h3>
        <div className="diff">
          <pre>
            {d.example.after.split('\n').map((l, i) => (
              <span key={i} className={`ln ${l.trim() && !d.example.before.split('\n').includes(l) ? 'add' : ''}`}>
                {l}
              </span>
            ))}
          </pre>
        </div>
      </div>
    </div>
  );
}
