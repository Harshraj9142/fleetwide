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
      role="link"
      tabIndex={0}
      onClick={(e) => {
        e.preventDefault();
        openIssue(k);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') openIssue(k);
      }}
    >
      {k}
    </a>
  );
}

// ---------------------------------------------------------------- brand and icons

/** The Fleetwide mark: a formation, led by the fixed one. Same artwork as public/icon.svg. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="6" fill="#1D3B8B" />
      <path d="M8.4 10.2 12 6.6l3.6 3.6" fill="none" stroke="#4BCE97" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4.6 16.4 8.2 12.8l3.6 3.6M12.2 16.4l3.6-3.6 3.6 3.6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ICONS = {
  check: 'M3.5 8.5 6.5 11.5 12.5 4.5',
  cross: 'M4.5 4.5l7 7M11.5 4.5l-7 7',
  minus: 'M4 8h8',
  question: 'M5.8 6a2.2 2.2 0 1 1 3.3 1.9c-.7.4-1.1.9-1.1 1.6v.4M8 12.2v.1',
  info: 'M8 1.9a6.1 6.1 0 1 1 0 12.2A6.1 6.1 0 0 1 8 1.9zM8 7.3v3.9M8 5v.1',
  alert: 'M8 1.9a6.1 6.1 0 1 1 0 12.2A6.1 6.1 0 0 1 8 1.9zM8 4.9v3.8M8 10.9v.1',
  arrow: 'M3.5 8h9M9 4.5 12.5 8 9 11.5',
  calendar: 'M3.5 5.5h9v7h-9zM3.5 8h9M6 3.8v2.4M10 3.8v2.4',
  repo: 'M4 3.5h7.5v9H4zM6 6h3.5M6 8.5h3.5',
  refresh: 'M12 7.5a4 4 0 1 1-1.2-2.9M12 3.5v2.8H9.2',
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={`icon ${className ?? ''}`} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ---------------------------------------------------------------- status

const STATE: Record<RepoState, { label: string; icon: IconName; cls: string }> = {
  affected: { label: 'Violation', icon: 'cross', cls: 'danger' },
  review: { label: 'Needs review', icon: 'question', cls: 'warn' },
  verified: { label: 'Verified', icon: 'check', cls: 'ok' },
  clear: { label: 'Clear', icon: 'minus', cls: 'neutral' },
};

export function StateBadge({ state }: { state: RepoState }) {
  const s = STATE[state];
  return (
    <span className={`lozenge ${s.cls}`}>
      <Icon name={s.icon} size={12} />
      {s.label}
    </span>
  );
}

export function DirectiveStatus({ status }: { status: DirectiveRecord['status'] }) {
  return status === 'complied' ? (
    <span className="lozenge ok bold">
      <Icon name="check" size={12} />
      Fleet complies
    </span>
  ) : (
    <span className="lozenge danger bold">Active</span>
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
    <div className="banner danger" role="alert">
      <Icon name="alert" className="banner-icon" />
      <div>
        <strong>Something went wrong.</strong> <span>{error}</span>
      </div>
    </div>
  );
}

export function Banner({ tone, title, children }: { tone: 'info' | 'ok' | 'warn' | 'danger'; title?: ReactNode; children?: ReactNode }) {
  const icon: IconName = tone === 'ok' ? 'check' : tone === 'danger' ? 'cross' : tone === 'warn' ? 'alert' : 'info';
  return (
    <div className={`banner ${tone}`}>
      <Icon name={icon} className="banner-icon" />
      <div>
        {title && <strong>{title} </strong>}
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- layout

export function SectionTitle({ step, done, children }: { step?: number; done?: boolean; children: ReactNode }) {
  return (
    <div className="section-title">
      {step !== undefined && <span className={`step ${done ? 'done' : ''}`}>{done ? <Icon name="check" size={14} /> : step}</span>}
      <h2>{children}</h2>
    </div>
  );
}

/** A card with a title row: title and description on the left, actions on the right. */
export function Card({ title, description, actions, children, className }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p className="card-desc">{description}</p>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- the fix

export function DiffView({ files }: { files: { path: string; hunks: DiffLine[][] }[] }) {
  return (
    <div className="stack">
      {files.map((f) => (
        <div className="code" key={f.path}>
          <div className="code-head">
            <Icon name="repo" size={14} />
            {f.path}
          </div>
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
            <Icon name={c.passed ? 'check' : 'cross'} size={10} />
          </span>
          <span>
            <strong>{c.name}.</strong> <span className="subtle">{c.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- directive summary

/** Totals for the fleet as it is now: they go down as repositories are fixed and re-inspected. */
export function Stats({ d }: { d: DirectiveRecord }) {
  const repos = Object.values(d.repos);
  const count = (verdict: Finding['verdict']) => repos.reduce((n, r) => n + r.findings.filter((f) => f.verdict === verdict).length, 0);
  return (
    <div className="stats">
      <Stat value={d.sweep.reposScanned} label="Repositories inspected" note={`${d.sweep.filesScanned} files`} />
      <Stat value={count('confirmed')} label="Open violations" tone="danger" icon="cross" />
      <Stat value={repos.filter((r) => r.state === 'affected').length} label="Repositories affected" tone="danger" icon="repo" />
      <Stat value={count('inconclusive')} label="Calls needing review" tone="warn" icon="question" />
    </div>
  );
}

function Stat({ value, label, note, tone, icon }: { value: number; label: string; note?: string; tone?: 'danger' | 'warn'; icon?: IconName }) {
  return (
    <div className="stat">
      <div className="stat-label">
        {icon && (
          <span className={`stat-icon ${tone ?? ''}`}>
            <Icon name={icon} size={12} />
          </span>
        )}
        {label}
      </div>
      <div className="stat-value">{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}

/** Share of tracked repositories that are verified, under review and still violating. */
export function Progress({ d }: { d: DirectiveRecord }) {
  const repos = Object.values(d.repos).filter((r) => r.state !== 'clear' || r.workItem);
  const n = (s: RepoState) => repos.filter((r) => r.state === s).length;
  const total = Math.max(repos.length, 1);
  const parts: [RepoState, string][] = [
    ['verified', 'var(--ok-bold)'],
    ['review', 'var(--warn-bold)'],
    ['affected', 'var(--danger-bold)'],
  ];
  return (
    <div className="progress-block">
      <div className="row spread small">
        <strong>
          {n('verified')} of {repos.length} repositories verified
        </strong>
        <span className="subtle">
          {n('affected')} violating · {n('review')} to review
        </span>
      </div>
      <div className="progress" role="img" aria-label={`${n('verified')} of ${repos.length} verified, ${n('review')} to review, ${n('affected')} violating`}>
        {parts.map(([s, color]) => (n(s) ? <span key={s} style={{ flex: `${n(s)} 0 0`, background: color }} /> : null))}
        {repos.length === 0 && <span style={{ flex: '1 0 0', background: 'var(--ok-bold)' }} />}
      </div>
    </div>
  );
}

/** The top of a directive: id, status, rule, where the lesson came from, progress and totals. */
export function DirectiveHeader({ d, actions, compact }: { d: DirectiveRecord; actions?: ReactNode; compact?: boolean }) {
  return (
    <section className="card hero">
      <div className="row spread wrap">
        <div className="row wrap">
          <span className="ad-id">{d.id}</span>
          <DirectiveStatus status={d.status} />
          <span className="meta-chip">
            <Icon name="calendar" size={14} />
            Issued {new Date(d.issuedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · due {formatDate(d.dueDate)}
          </span>
        </div>
        {actions && <div className="row">{actions}</div>}
      </div>
      <div className="hero-rule">
        <Rich text={d.ruleLabel} />
      </div>
      <div className="small subtle">
        Lesson from <IssueLink k={d.incident.key} /> · {d.incident.summary} · fixed in{' '}
        <strong className="nowrap">
          {d.pullRequest.repo} #{d.pullRequest.id}
        </strong>
      </div>
      {!compact && d.incident.rootCause && <p className="small hero-cause">{d.incident.rootCause}</p>}
      <div className="hero-progress">
        <Progress d={d} />
      </div>
      <div className="hero-stats">
        <Stats d={d} />
      </div>
    </section>
  );
}

export function formatDate(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// ---------------------------------------------------------------- text search comparison

/** How a text search for the same call would have done, against Fleetwide. */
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
          Fleetwide
          <span className="small muted">module-aware inspection</span>
        </div>
        <div className="bar" role="img" aria-label={`Fleetwide: ${t.confirmed} violations, ${t.inconclusive} for review, none missed`}>
          {seg(t.confirmed, 'tp', `${t.confirmed} violations, each with evidence`)}
          {seg(t.inconclusive, 'review', `${t.inconclusive} call(s) Fleetwide cannot decide: sent for review`)}
          {pad(t.confirmed + t.inconclusive)}
        </div>
      </div>
      <div className="legend mt">
        <span>
          <span className="key" style={{ background: 'var(--ok-bold)' }} />
          Real violation found
        </span>
        <span>
          <span className="key noise-key" />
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
      <p className="callout small">
        A text search for <code>{g.pattern}</code> returns {g.hits} lines: {g.truePositives} real, {g.noise} false alarms, and it misses {g.missed} violations that use another name for
        the same client.{' '}
        <strong>
          Fleetwide found {t.confirmed}
          {t.inconclusive > 0 && ` and sent ${t.inconclusive} for review`}.
        </strong>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- fleet map

const ORDER: Record<RepoState, number> = { affected: 0, review: 1, verified: 2, clear: 3 };
const LEGEND: Record<RepoState, (n: number) => string> = {
  affected: () => 'violating',
  review: (n) => (n === 1 ? 'needs review' : 'need review'),
  verified: () => 'verified',
  clear: () => 'clear',
};

export function FleetLegend({ repos }: { repos: RepoCompliance[] }) {
  return (
    <div className="fleet-legend">
      {(Object.keys(ORDER) as RepoState[]).map((s) => {
        const n = repos.filter((r) => r.state === s).length;
        return (
          <span key={s} className={`legend-item ${STATE[s].cls}`}>
            <span className="legend-dot" />
            {n} {LEGEND[s](n)}
          </span>
        );
      })}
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
  const sorted = [...repos].sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.repo.localeCompare(b.repo));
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
            aria-pressed={selected === r.repo}
          >
            <span className="name">{r.repo}</span>
            <span className="row tile-status">
              <StateBadge state={r.state} />
              {r.workItem && <span className="tile-key">{r.workItem.key}</span>}
            </span>
            <span className="meta">
              {r.state === 'affected' && `${v} violation${v === 1 ? '' : 's'}`}
              {r.state === 'review' && `${q} call${q === 1 ? '' : 's'} to review`}
              {r.state === 'verified' && `passes at ${r.lastCommit?.slice(0, 8) ?? 'latest'}`}
              {r.state === 'clear' && (r.findings.length ? `${r.findings.length} safe call${r.findings.length === 1 ? '' : 's'}` : 'not affected')}
              {r.owners.length > 0 && <span className="owner">{r.owners[0]}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- repository detail

export function FindingCard({ f }: { f: Finding }) {
  const label =
    f.verdict === 'confirmed' ? (
      <StateBadge state="affected" />
    ) : f.verdict === 'inconclusive' ? (
      <StateBadge state="review" />
    ) : (
      <span className="lozenge ok">
        <Icon name="check" size={12} />
        Safe
      </span>
    );
  return (
    <div className={`finding ${f.verdict}`}>
      <div className="row wrap spread">
        <span className="row wrap" style={{ gap: 6 }}>
          {label}
          <code>
            {f.file}:{f.line}
          </code>
          <span className="small subtle">in {f.functionName}()</span>
        </span>
        {f.clone && (
          <span className="lozenge info plain" title={`Copy of ${f.clone.seedRepo}/${f.clone.seedFile}`}>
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
    <Card
      className="repo-detail"
      title={
        <span className="row">
          {rc.repo}
          <StateBadge state={rc.state} />
        </span>
      }
      description={
        <>
          Owners: {rc.owners.join(', ') || 'unknown'} · last inspected {new Date(rc.lastCheckedAt).toLocaleString()}
          {rc.lastCommit && ` at ${rc.lastCommit.slice(0, 8)}`}
        </>
      }
      actions={
        <>
          {rc.workItem && (
            <span className="small">
              Work item <IssueLink k={rc.workItem.key} />
            </span>
          )}
          {onReinspect && (
            <button className="btn" onClick={onReinspect} disabled={busy}>
              <Icon name="refresh" size={14} />
              {busy ? 'Inspecting…' : 'Re-inspect'}
            </button>
          )}
        </>
      }
    >
      {rc.workItemError && (
        <div className="mt-s">
          <Banner tone="warn" title="Work item could not be created.">
            {rc.workItemError}
          </Banner>
        </div>
      )}
      <div className="stack">
        {rc.findings.length === 0 && <div className="muted">No calls to the target in this repository.</div>}
        {rc.findings.map((f, i) => (
          <FindingCard key={i} f={f} />
        ))}
      </div>
      <h3 className="mt">History</h3>
      <ul className="timeline">
        {[...rc.history].reverse().map((h, i) => (
          <li key={i}>
            <span className={`timeline-dot ${h.confirmed ? 'danger' : h.inconclusive ? 'warn' : 'ok'}`} />
            <span className="muted timeline-time">{new Date(h.at).toLocaleString()}</span>
            <span className="grow">{h.event}</span>
            <span className={`lozenge ${h.confirmed ? 'danger' : h.inconclusive ? 'warn' : 'ok'}`}>
              {h.confirmed ? `${h.confirmed} violation${h.confirmed === 1 ? '' : 's'}` : h.inconclusive ? `${h.inconclusive} to review` : 'passes'}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function Example({ d }: { d: DirectiveRecord }) {
  const before = d.example.before.split('\n');
  return (
    <div className="two-col">
      <div className="code">
        <div className="code-head">
          <span className="lozenge danger">
            <Icon name="cross" size={12} />
            Before the fix
          </span>
        </div>
        <pre>
          {before.map((l, i) => (
            <span key={i} className="ln">
              {l}
            </span>
          ))}
        </pre>
      </div>
      <div className="code">
        <div className="code-head">
          <span className="lozenge ok">
            <Icon name="check" size={12} />
            After the fix (compliant)
          </span>
        </div>
        <pre>
          {d.example.after.split('\n').map((l, i) => (
            <span key={i} className={`ln ${l.trim() && !before.includes(l) ? 'add' : ''}`}>
              {l}
            </span>
          ))}
        </pre>
      </div>
    </div>
  );
}
