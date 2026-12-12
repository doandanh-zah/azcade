# 0004: Area orchestrators, build gates, license

Status: accepted
Date: 2026-12-13

## Context

The build runs as three area orchestrators (frontend, backend, contract) with worker and reviewer sessions. The maintainer wants the frontend to lead and finish the basic UI before the backend starts. Season 0 stays on 28/12/2026 (decision 0003), and a strict frontend, then backend, then contract order cannot reach that date. The frontend orchestrator also reported that the full Gate 1 design scope would miss 19/12.

## Decision

- **Roles and flow** as in `docs/WORKFLOW.md`: orchestrators never write code; one worker session per issue; one reviewer session per PR; messages between orchestrators go through the maintainer and are posted on the receiver's epic.
- **Build order:** frontend leads; Gate 1 (UI basic on mock data, on a real Seeker, target 19/12) unlocks backend workers. The **contract area starts now**, in parallel, because its work does not depend on the UI and its unknowns (ER behavior, delegation cost) are the biggest risk. Anything in `docs/ONCHAIN.md` that users would see still needs the frontend's agreement.
- **Gate 1 scope cut:** hi-fi for the 6 Season 0 screens with loading and error states; one board per brand direction; app scaffold and mock layer in parallel with design; "play" is a mock round button; canvas pulse instead of a live ER subscription. Screens 4, 8, 9 and offline states come after Gate 1.
- **Device:** Gate 1 runs on a real Seeker.
- **License:** MIT for the code. The AZCADE name, logo and brand assets are not licensed.

## Consequences

- Backend has about 5 days between Gate 1 and Gate 2, so the backend orchestrator plans fully before 19/12.
- The contract area may need rework if a later UI decision changes an account the app reads; the frontend reviews ONCHAIN.md changes to limit that.
- Gate 1 needs maintainer reviews in under about 12 hours each to hold 19/12.
