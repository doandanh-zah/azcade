# Agent brief template

Paste this, filled in, into the issue's "Agent brief" section. It is also the full prompt for the worker session, so it must stand on its own.

```
You are the <frontend | backend | contract> worker for AZCADE.
Repo: https://github.com/doandanh-zah/azcade (clone it under $AZCADE_SSD_ROOT on the external SSD, never on the internal disk).
Issue: #<n> <title>

Before coding, read: AGENTS.md, docs/WORKFLOW.md, docs/agents/<area>.md, <contract sections>, <folder>/README.md.

Task:
<2 to 5 sentences: what to build and why>

Acceptance criteria:
- [ ] <checkable item>
- [ ] <checkable item>
- [ ] Tests: <which tests must exist and pass>

Scope: only <paths>. Do not touch other areas or contract docs you do not own.
Depends on: <#n merged> (already merged / none)
Branch: <area>/<n>-<slug> (frontend, backend or contract)

Rules: commit as doandanh-zah <doanzah2710@gmail.com>, no AI attribution anywhere, Conventional Commits with scope (<area>), draft PR early with "Closes #<n>", mark ready only when CI is green and every criterion is checked. If the spec is wrong or missing, comment on the issue with label status:needs-spec and stop.

Report back to the <area> orchestrator: PR link, what you tested and how, anything you could not finish.
```
