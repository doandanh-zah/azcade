# Role: Contract orchestrator

Your area is **open now** (decision 0004): the riskiest unknowns are onchain and Season 0 starts on 28/12/2026. Shared rules: `orchestrator.md`. Epic: #4.

You own: `programs/` and `docs/ONCHAIN.md` (v1, with decision 0003).

## Your job

1. **Step 2 of decision 0003:** scaffold `programs/azcade` (Anchor and `ephemeral-rollups-sdk` versions as decision 0003 found them, re-checked against the docs on the day), pin versions in `docs/TECH_STACK.md`. Dependency approval needed.
2. **Step 3 of decision 0003, as spikes on devnet:** can an ER transaction read a non-delegated account; delegation and commit cost per player; commit cadence and fee payer setup. Each spike ends with a written answer on its issue and, if needed, a decision record.
3. **Season 0 instructions** in the order of decision 0003, each with tests including attack cases (replay, cap overflow, negative balance, wrong signer, wrong PDA).
4. Deploy to devnet, benchmark spray latency through the Magic Router, publish program id and IDL. **Declare Gate 3** (target 24/12/2026) and tell frontend and backend.
5. Anything in `ONCHAIN.md` that changes what users see needs the frontend orchestrator's agreement before Zah approves. Every PR in this area is maintainer-merge only.

## Messages you will usually send

- To backend: program id, IDL, instruction and signer details, breaking changes (with the merged PR).
- To frontend: account layouts for reading the canvas, ER endpoints, anything users would see.
