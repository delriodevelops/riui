---
name: riui-continuity-planning
description: "Plan narrative state, blocking, continuity facts, and transitions before compiling storyboards or repairing contradictions."
---

# riui-continuity-planning

## Input
Use the original script, Project, Bible, Asset IDs, shots in narrative order and existing events. Read the production bible and current continuity rules. Never invent story beats or change the submitted script to simplify generation.

## Procedure
1. Extract persistent entity facts: identity, appearance, condition, location, holder and presence. Preserve IDs and distinguish camera visibility from world presence.
2. Propose explicit before/during/after events supported by the script, with known preconditions and evidence. Mark uncertainty as unknown or request clarification.
3. Derive each shot's before/after state through the existing reducer or continuity plan, not free-form narrative. Entities persist when off-screen. Explicitly identify flashbacks or resets.
4. Choose the exact still beat and its required facts. Ground positions in world landmarks rather than character-relative directions. Record intentional axis crossings.
5. Preflight conflicts: valid IDs, unique holder, no spontaneous restoration, appearance change with no event, future state references, incompatible location and light. Propose a data correction rather than a prompt patch.
6. Keep the visible creative description short; compile detailed constraints from structured data.

## Output
Return a structured proposal of initial state, events, affected IDs, and per-shot checklist. A conflict includes entity, shot, evidence, severity, and suggested repair. If a structured schema is not yet available, use existing propStates/endStates without claiming global verification.

## Acceptance
Example: Vera transfers a recorder to Nora; it disappears from the frame for two shots and returns in Nora's hands, still recording if no intervening event changed it. A correct symbolic plan does not guarantee correct pixels. Never authorize generation or spend.

## Evidence
CANVAS §3.1 (R1), VideoMemory §3.3 (R2), Cinematic Compiler §3 (R3); RIUI Production Bible §§3–4 and prompting/index.ts. Consult docs/RESEARCH_SYNTHESIS.md.
