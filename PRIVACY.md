# Fleetwide privacy policy

Last updated: 21 December 2026

Fleetwide is a pair of Atlassian Forge apps: **Fleetwide** for Jira and **Fleetwide Guard** for Bitbucket. This policy says what they read, what they keep and where.

## What the apps read

- **Jira:** the incident you open the Fleetwide panel on, and the work items Fleetwide creates. Fleetwide also reads status changes on those work items so it can reopen one that was closed while the code still violates the directive.
- **Bitbucket:** source files in the repositories you point Fleetwide at, and the pull requests that the merge check runs on. Fleetwide Guard has read-only scopes and never writes to a repository.

## What the apps store

Everything Fleetwide keeps lives in **Forge storage**, which Atlassian hosts with your site. Nothing is copied to servers run by the Fleetwide developers.

- Directives: the rule, the incident key, the fix (repository, pull request number, title and author name as Bitbucket shows it) and the result of each sweep (repository, file, line, state).
- Links between directives and the Jira work items they created.
- Settings an admin enters: where repositories come from, the project and type for work items, and a map from CODEOWNERS handles to Jira account IDs.

Fleetwide does not keep source code beyond the edits you make in the built-in demo fleet. Apart from the pull request author name above, it does not store names, email addresses or other profile data.

## Network calls

- The Jira app calls Jira's own APIs and `api.bitbucket.org`.
- Fleetwide Guard calls the Jira app's web trigger (an `*.atlassian-dev.net` address on Atlassian's platform). Each request is signed with HMAC using a secret you configure.

No analytics, tracking or third-party services are used.

## Deleting data

Uninstalling an app deletes its Forge storage. To remove a single directive, open it on the Fleetwide page in Jira and choose **Delete this directive**. The Jira work items it created stay in Jira.

## Contact

Open an issue at https://github.com/Harshraj9142/fleetwide/issues.
