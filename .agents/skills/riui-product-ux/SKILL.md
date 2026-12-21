---
name: riui-product-ux
description: "Design and incrementally implement outcome-driven RIUI interfaces for script intake, asset preparation, creative intent, continuity review, generation and export without exposing unnecessary model complexity."
---

# riui-product-ux

## Before modifying
Read AGENTS.md, VISION.md, PRODUCT_UX.md and the current Studio, AssetEditor, ProjectProvider, pipeline, intake and BudgetCard code. Confirm the proposed scope with the user before production changes. Keep Spanish UI labels and existing styles, navigation, canvas, inspector and timeline.

## Design rules
- Start from the user's creative intent, visible results and next action. Present a short editable description and meaningful status. Keep camera/technical prompt/model controls under advanced disclosure. The compiled prompt is generated from structured state, not the user's primary authoring surface.
- One main preparation action per stage. Build a plan of missing dependencies and show an accurate quote before chargeable work. Reuse valid references. Never frame "one click" as silently spending unlimited money; maintain explicit authorization and changed-quote rejection.
- Recommend models by task and capability with a concise reason; advanced overrides remain available. Expose useful reference scopes, not a wall of prompt text.
- For characters, reuse existing face/outfit/sheet/voice slots. Provide an understandable workflow and state; expose dental-reference policy as advanced and suggest it when relevant. Changing a variant shows affected shots; preserve canonical identity, prior approved versions and unaffected scenes.
- For locations, show verified master/reverse views and scene states, and a before/after continuity summary in the existing position disclosure. Never present unverified synthetic sweeps as metric geometry.
- For QC, show specific issues with evidence, reference comparison, and repair actions. Distinguish unknown, not visible, failed, approved and stale states. Never silently approve or rerender. Show status using label/icon plus color, with accessible focus and keyboard flows.
- Keep the 4–6 official storyboard stills in narrative order and separately from optional clips. Export clean storyboards and keep detailed QC/cost in an optional technical view.
- Avoid new parallel editors, stacked modals, redundant dashboards and filler text. Use existing tokens, responsive layout and accessible labels.

## Validation
Test the targeted user journey and keyboard/loading/error states. Evaluate user effort and result quality separately from API wait time. Inspect longest labels and responsive layout in a real browser; report if unverified. Ensure quote, preview and executed request agree. No code change or commit without required authorization.

## Evidence
RIUI AGENTS.md §§1–3, PRODUCT_UX.md, TECHNIQUE_COVERAGE.md, Roadmap. These UX designs are proposals, not measured usability improvements.
