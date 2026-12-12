# Message between orchestrators

Orchestrators never talk directly. Write the message in a code block, then tell Zah: "Forward this to the <area> orchestrator." Keep it short and self-contained: the receiver has not seen your session.

```
TO: <frontend | backend | contract> orchestrator
FROM: <frontend | backend | contract> orchestrator
TYPE: <gate passed | spec change request | question | blocker | heads-up>
LINKS: <issue / PR numbers, merged spec PR if any>

CONTEXT:
<2 to 4 sentences: what happened and why it matters to you>

ASK:
<exactly what you need the receiver to do, or "none, FYI">

NEEDED BY: <date or "before #<n> can start">
```

Also post the same text as a comment on the receiver's epic (#4 contract, #5 backend, #6 frontend). The receiver replies the same way.
