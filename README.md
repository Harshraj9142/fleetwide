<p align="center">
  <img src="apps/jira/static/ui/public/icon.svg" width="72" height="72" alt="Fleetwide logo">
</p>

<h1 align="center">Fleetwide</h1>

<p align="center">
  <strong>Fix once. Fixed fleet-wide.</strong><br>
  Every incident fix becomes a directive: an inspection proven on the fix and enforced across every repository.
</p>

<p align="center">
  <img alt="Built on Atlassian Forge" src="https://img.shields.io/badge/built%20on-Atlassian%20Forge-0C66E4">
  <img alt="Jira, Jira Service Management and Bitbucket" src="https://img.shields.io/badge/Jira%20%C2%B7%20JSM%20%C2%B7%20Bitbucket-1D3B8B">
  <img alt="Rovo agent and MCP" src="https://img.shields.io/badge/Rovo%20agent%20%C2%B7%20MCP-4BCE97">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6">
</p>

![The Fleetwide directive register in Jira: the rule, its incident, verification progress and open violations](docs/images/directive-register.png)

## Why

When an incident is fixed in one service, the same bug usually still exists elsewhere: copied handlers, shared
patterns, code written by people (and coding agents) who never saw the postmortem. "Check other services for the same
issue" is the action item that never gets done.

Aviation solved this decades ago with **Airworthiness Directives**. When one aircraft has a fault, every aircraft of
that type must be inspected and fixed, and each fix is recorded. Fleetwide brings that discipline to software teams on
Atlassian. Each incident fix becomes a **directive**: a rule proven on the real fix, swept across every repository,
tracked in Jira until each owner has fixed it, and enforced on new code.

## How it works

1. **Read the fix.** On a Jira Service Management incident, Fleetwide reads the pull request that fixed it and works
   out what changed, as a machine-checkable rule. For example: *every `.post()` on a `@acme/ledger-client` client must
   pass `idempotencyKey`*.
2. **Prove the rule on the fix itself.** A rule can only be issued if it flags the code *before* the fix, passes the
   code *after* it, and stays quiet on the rest of the fixed repository.
3. **Sweep every repository.** A module-aware inspection follows imports, aliases (`ledger as lc`), factories
   (`createLedgerClient()`), local re-exports, spreads of helpers, and arguments passed in by callers in other files. It
   also finds structural copies of the buggy function. A call it cannot decide is marked for review, never guessed.
4. **Assign the work.** One Jira work item per affected repository, routed by CODEOWNERS, due by the incident's
   severity (SEV-1: 3 days, SEV-2: 7, SEV-3: 14, SEV-4: 30), and linked to the incident.
5. **Close only on proof.** A work item closes itself when a re-inspection of the code passes. Moving it to Done by hand
   triggers a re-inspection, and it reopens if the violation is still there. A regression reopens it too.
6. **Prevent reintroduction.** A Bitbucket merge check blocks pull requests that break any directive, and coding agents
   can check their code over Rovo or MCP before it is written.

## A walk through it

### On the incident: turn the fix into a proven rule

The incident panel shows the fix, the lesson Fleetwide learned from it, and how broadly that lesson can apply. Each
candidate rule shows the result of the validation gate, and only a rule that passes it can be issued.

<p align="center">
  <img src="docs/images/incident-panel.png" width="640" alt="The incident panel: candidate rules, each with the three validation checks passed">
</p>

### Across the fleet: one work item per owner

Issuing the directive inspects every repository. The fleet map shows each repository's state with its owner and work
item, and every finding links to the exact line and the reason it was flagged. Here, two repositories have already
been verified: the one that was fixed in the incident, and one fixed afterwards.

![The fleet map: five repositories violating, one needing review, two verified and six clear](docs/images/fleet-map.png)

### On every pull request: the lesson stays learned

Fleetwide Guard runs the same inspection as a Bitbucket merge check. The register's demo editor runs that check too, so
it can be tried without Bitbucket.

![A change to billing-service is blocked because it breaks directive AD-2026-001](docs/images/merge-blocked.png)

### In Rovo and coding agents

The **Fleetwide Inspector** Rovo agent answers questions such as *"Which repositories still violate the latest
directive?"* and checks pasted code against every active directive. The same five actions are available to external
coding agents over MCP (see [Connect a coding agent over MCP](#connect-a-coding-agent-over-mcp)).

## Compared with a text search

Measured by `packages/engine/test/demo-fleet.test.ts` against the hand-labelled `packages/demo-fleet/expected.json`:

| | Violations found | False alarms | Violations missed |
|---|---|---|---|
| Text search for `ledger.post(` | 3 of 6 | 10 | 3 |
| Fleetwide | 6 of 6 | 0 | 0 |

The demo fleet was written to contain realistic hard cases; it is not a benchmark. Each case is listed with its reason
in `expected.json`.

## Design principles

- **Deterministic.** The inspection engine is a parser and a set of rules, not a language model. The same code always
  gives the same answer, and every finding names its file, line and reason.
- **Proven before it is enforced.** A rule that does not pass the validation gate on the real fix cannot be issued.
- **Honest about uncertainty.** A call whose arguments cannot be resolved is sent for review instead of being counted as
  a violation or as a pass.
- **Closed by evidence.** Work items close when the code passes re-inspection, not when someone moves a card.
- **Your data stays in Atlassian.** Directives, settings and findings are kept in Forge storage. See
  [PRIVACY.md](PRIVACY.md).

## Architecture

```mermaid
flowchart LR
  INC["JSM incident<br/>and its fix"] --> PANEL["Incident panel"]
  PANEL --> ENGINE["Inspection engine<br/>read fix · validation gate · sweep"]
  ENGINE --> AD["Directive<br/>(Forge storage)"]
  AD --> ITEMS["Jira work items<br/>one per owner"]
  AD --> REG["Directive register<br/>fleet map"]
  AD --> ROVO["Rovo agent and MCP<br/>five actions"]
  GUARD["Fleetwide Guard<br/>Bitbucket merge check and push"] -- "signed web trigger" --> AD
  ITEMS -- "moved to Done" --> ENGINE
```

| Atlassian module | What it does | Where |
|---|---|---|
| `jira:issuePanel` | Read the fix, choose the rule, issue the directive | `apps/jira` |
| `jira:globalPage` | Directive register, fleet map, demo code editor, settings | `apps/jira` |
| `rovo:agent` | **Fleetwide Inspector**, with five `action`s | `apps/jira/manifest.yml` |
| `rovo:mcp` | The same actions for external coding agents | `apps/jira/manifest.yml` |
| `trigger` on `avi:jira:updated:issue` | Re-inspect a work item that was closed by hand | `apps/jira/src/index.ts` |
| `scheduledTrigger` (hourly) | Re-inspect active Bitbucket directives, a fallback when Guard is not installed | `apps/jira/src/index.ts` |
| `webtrigger` (HMAC-signed) | Receives checks and pushes from Fleetwide Guard | `apps/jira/src/index.ts` |
| `bitbucket:mergeCheck` and `avi:bitbucket:push:repository` | **Fleetwide Guard**: block and verify | `apps/bitbucket` |
| Forge storage | Directives, settings and demo edits | `apps/jira/src/store.ts` |

### Repository layout

```
packages/engine       the inspection engine: fix reading, validation gate, sweep, clone detection
packages/bitbucket    Bitbucket Cloud reader shared by both apps
packages/demo-fleet   "Acme Pay": 14 services, the double-refund incident and its fix, hand-labelled ground truth
apps/jira             Fleetwide for Jira and Jira Service Management (Forge app)
apps/jira/static/ui   Custom UI (React)
apps/bitbucket        Fleetwide Guard for Bitbucket (Forge app)
```

## Getting started

### Requirements

- Node.js 22
- The [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), logged in with `forge login`
- A Jira Cloud site. The panel works on any work item; incidents usually live in Jira Service Management

### Develop

```bash
npm install
npm run build          # engine, Bitbucket reader, bundled demo fleet and the UI
npm test               # 46 tests: engine, Bitbucket reader, and the Jira app flow against a fake Jira and storage
npm run preview        # http://localhost:5173 (register) and http://localhost:5173/?issue=INC-7 (incident panel)
```

### Deploy

```bash
# Fleetwide for Jira
npm run build          # always build before deploying
cd apps/jira
forge register         # first time only
forge deploy
forge install --product jira --site <your-site>.atlassian.net

# Fleetwide Guard for Bitbucket (optional: merge check and verification on push)
cd ../bitbucket
forge register
forge variables set --encrypt FLEETWIDE_URL <web trigger URL shown in Fleetwide settings>
forge variables set --encrypt FLEETWIDE_SHARED_SECRET <a long random string>
forge deploy
forge install --product bitbucket --site <workspace>
# and the same secret in the Jira app:
cd ../jira && forge variables set --encrypt FLEETWIDE_SHARED_SECRET <same string> && forge deploy
```

Fleetwide starts in **demo mode** on the bundled Acme Pay fleet, so it works without Bitbucket. Open any incident,
open the Fleetwide panel, and issue the directive. To sweep a real workspace, choose Bitbucket in Fleetwide settings and
set `BITBUCKET_EMAIL` and `BITBUCKET_API_TOKEN` (an API token with repository and pull request read scopes) with
`forge variables set --encrypt`.

## Connect a coding agent over MCP

Fleetwide's five actions (`list-directives`, `get-directive-rule`, `check-code`, `fleet-status`, `explain-finding`)
are exposed through `rovo:mcp`, so a coding agent can check its own code against your directives.

1. A site admin turns it on: Atlassian Administration → Apps → Sites → your site → Connected apps → Fleetwide →
   **Tools** → **Enable tools**.
2. Add the server to an MCP client. With Claude Code:

   ```bash
   claude mcp add --transport http fleetwide https://mcp.atlassian.com/forge/d28e7dee-0758-4584-ac9d-f70755d5ebf8
   ```

3. Run `/mcp` in Claude Code, sign in, choose your site and approve. Tools run with your own Jira permissions.

## Privacy and terms

See [PRIVACY.md](PRIVACY.md) for what the apps read and store, and [TERMS.md](TERMS.md) for the terms of use.
Questions and issues: [GitHub issues](https://github.com/Harshraj9142/fleetwide/issues).
