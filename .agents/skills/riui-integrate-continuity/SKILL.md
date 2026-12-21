---
name: riui-integrate-continuity
description: "Incrementally implement approved RIUI state, reference and continuity improvements while preserving existing architecture, original skills, and safety of generation spending."
---

# riui-integrate-continuity

## Before modifying
Read AGENTS.md, VISION.md, PRODUCTION_BIBLE.md, skills/README.md and approved architecture/gap analysis/roadmap. Inspect branch and local changes. Without approval, produce a plan or proposed diff only. Do not modify imported skills, commit secrets/data, or trigger paid generation.

## Workflow
1. Find existing symbols (Project/Asset/Shot, inheritPlaces, plateFor, shotRefs, videoRefs, lintShot, ensureProjectShape). Extend instead of duplicating.
2. Design optional/backward-compatible contracts and migrations. Keep pure deterministic logic in domain, compilation in prompting, IO in generation/store, API and UI thin. Do not use an LLM when a deterministic rule suffices.
3. Implement one approved task with a failing test and minimal change. Preserve legacy seeds and projects; mark unknown when data cannot reliably be inferred.
4. Add project-local visual variants and snapshot/fingerprint only when applicable. Preview, quote and generation must agree. Cite the source and scope of each new rule in the Production Bible.
5. Verify npm run typecheck, npm test and the affected browser flow; if unavailable, report the missing verification. Mock only verifies contracts, not audiovisual quality. Obtain budget approval before real generation.
6. Report changed files, migration, risks, tests and limitations. Do not modify production or commit without the required approval.

## Evidence
Approved docs/ARCHITECTURE.md, ROADMAP.md, GAP_ANALYSIS.md, TECHNIQUE_COVERAGE.md and RESEARCH_SYNTHESIS.md, R1–R5. Repository AGENTS.md takes precedence.
