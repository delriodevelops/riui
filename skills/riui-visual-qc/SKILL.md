---
name: riui-visual-qc
description: "Audit an empty set, keyframe or generated clip against approved references, narrative state and cinematic intent; propose minimal repairs with human control."
---

# riui-visual-qc

## Input
Use the Generation, exact attached references, before/during/after state, checklist, output media and, for video, sampled frames at cuts and endpoints. Do not judge pixels from the prompt alone.

## Procedure
1. Separate deterministic preflight (facts, contracts and reference limits). For sets, assess landmarks, layout, camera, light and fixed furniture. For stills, assess face, hair, outfit, prop identity/state/count, scale, placement, eyelines, light, cutout halos and natural integration. For video, assess motion, cuts, endpoints, voice, lip-sync and transitions.
2. Ask atomic questions about concrete entities, facts and reference roles. Compare canonical identity, current visual state and matching location view. A character seen only from behind cannot be scored for face or teeth. Record pass/fail/unknown/not-visible with visible evidence; any confidence is uncalibrated unless validated.
3. Do not reward near-duplicate frames; verify script alignment, framing, cinematic variety and actual action. Never claim certainty when occlusion hides evidence.
4. Diagnose the root cause: plan/state, reference, set, composition, face, lighting, motion or backend. Propose minimal Target/Change/Protected repair. Repair a bad set before cast; re-anchor face identity instead of adding contradictory adjectives.
5. Keep versions. Request approval for new cost; never auto-promote a generated crop, update canonical truth, or change the story to fit hallucinations. Human approval remains authoritative.

## Output
Return structured checks by factId, status, evidence, severity and proposed repair. Report uncertainty and critical issues in plain language. No single uncalibrated score should override the director's judgment. If vision is unavailable, return a manual checklist. Never equate mock output with real generation or autonomously purchase a job.

## Evidence
CANVAS QA selector (R1), Cinematic Compiler Pass 4 and anti-degenerate metric (R3), StoryBlender reflection (R4), RIUI Production Bible §7. Do not reuse paper thresholds without calibration.
