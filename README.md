# Antibody

**One incident. Fleet-wide immunity.**

When an incident is fixed in one service, the same bug usually still exists elsewhere: copied handlers, shared
patterns, code written by people (and coding agents) who never saw the postmortem. "Check other services for the same
issue" is the action item that never gets done.

An immune system meets an infection once, then remembers it: it finds the same threat anywhere in the body and stops
it coming back. Antibody gives a fleet of services that memory, on Atlassian Forge. Each lesson becomes a **directive**
(named after aviation's Airworthiness Directives, where one aircraft's fault means every aircraft of that type is
inspected and fixed): a rule proven on the real fix, swept across every repository, and enforced on new code.

## What it does

1. **Reads the fix.** On a Jira Service Management incident, Antibody reads the pull request that fixed it and works
   out what changed, as a machine-checkable rule (for example: *every `.post()` on a `@acme/ledger-client` client must
   pass `idempotencyKey`*).
2. **Proves the rule on the fix itself.** A rule is only issued if it flags the code *before* the fix, passes the code
   *after* it, and stays quiet on the rest of the fixed repository. No guessing.
3. **Sweeps every repository.** A module-aware inspection follows imports, aliases (`ledger as lc`), factories
   (`createLedgerClient()`), local re-exports, spreads of helpers, and arguments passed in by callers in other files. It
   also finds structural copies of the buggy function. Calls it cannot decide are marked for review, never guessed.
4. **Assigns the work.** One Jira work item per affected repository, routed by CODEOWNERS, with a due date from the
   incident's severity, linked to the incident.
5. **Closes only on proof.** A work item closes itself when a re-inspection of the code passes. Moving it to Done by hand
   triggers a re-inspection, and it reopens if the violation is still there. Regressions reopen it too.
6. **Prevents reintroduction.** A Bitbucket merge check blocks pull requests that break any directive, and coding agents
   can call `check-code` over MCP before they write code.

## Atlassian platform

| Piece | Where |
|---|---|
| `jira:issuePanel` on incidents: read the fix, choose the rule, issue the directive | `apps/jira` |
| `jira:globalPage`: the directive register, fleet map, demo code editor, settings | `apps/jira` |
| `rovo:agent` **Antibody Inspector** with five `action`s | `apps/jira/manifest.yml` |
| `rovo:mcp` exposing the same actions to external coding agents | `apps/jira/manifest.yml` |
| `trigger` on `avi:jira:updated:issue`: a work item closed by hand is re-inspected | `apps/jira/src/index.ts` |
| `webtrigger` (HMAC-signed) paired with Antibody Guard | `apps/jira/src/index.ts` |
| `bitbucket:mergeCheck` and `avi:bitbucket:push:repository` trigger: **Antibody Guard** | `apps/bitbucket` |
| Forge KVS for directives, settings and demo edits | `apps/jira/src/store.ts` |

## Repository layout

```
packages/engine       the inspection engine: fix reading, validation gate, sweep, clone detection (no AI, deterministic)
packages/bitbucket    Bitbucket Cloud reader shared by both apps
packages/demo-fleet   "Acme Pay": 14 services, the double-refund incident and its fix, hand-labelled ground truth
apps/jira             Antibody for Jira and JSM (Forge app)
apps/jira/static/ui   Custom UI (React)
apps/bitbucket        Antibody Guard for Bitbucket (Forge app)
```

## Results on the demo fleet

Measured by `packages/engine/test/demo-fleet.test.ts` against the hand-labelled `packages/demo-fleet/expected.json`:

| | Violations found | False alarms | Violations missed |
|---|---|---|---|
| Text search for `ledger.post(` | 3 of 6 | 10 | 3 |
| Antibody | 6 of 6 | 0 | 0 |

The demo fleet was written to contain realistic hard cases; it is not a benchmark. Each case is listed with its reason in
`expected.json`.

## Develop

```bash
npm install
npm run build          # engine, Bitbucket reader, bundled demo fleet and the UI
npm test               # engine, Bitbucket reader and the Jira app flow (fake Jira and storage)
npm run preview        # http://localhost:5173 (global page) and http://localhost:5173/?issue=INC-7 (incident panel)
```

## Deploy

```bash
# Antibody for Jira
npm run build          # always build before deploying
cd apps/jira
forge register         # first time only
forge deploy
forge install --product jira --site <your-site>.atlassian.net

# Antibody Guard for Bitbucket (optional: merge check and verification on push)
cd ../bitbucket
forge register
forge variables set --encrypt ANTIBODY_URL <web trigger URL shown in Antibody settings>
forge variables set --encrypt ANTIBODY_SHARED_SECRET <a long random string>
forge deploy
forge install --product bitbucket --site <workspace>
# and the same secret in the Jira app:
cd ../jira && forge variables set --encrypt ANTIBODY_SHARED_SECRET <same string> && forge deploy
```

Antibody starts in **demo mode** on the bundled Acme Pay fleet, so it works without Bitbucket. To sweep a real
workspace, choose Bitbucket in Antibody settings and set `BITBUCKET_EMAIL` and `BITBUCKET_API_TOKEN` (an API token
with repository and pull request read scopes) with `forge variables set --encrypt`.
