---
name: riui-asset-memory
description: "Prepare and retrieve canonical references and state-specific visual variants for characters, props and locations, preserving identity and avoiding conflicting references."
---

# riui-asset-memory

## Input
Use the canonical entity, required narrative state, approved references, model/endpoint capabilities and generation task. Read existing castkit, scenecraft and production bible as needed.

## Procedure
- Retrieve the exact asset ID, state, role and context. Propose generation only if a compatible reference is missing. Never silently substitute an intact object for a broken one.
- Preserve canonical identity. For a wardrobe change, create derived outfit and sheet variants; for injury, wetness, staining or damage, use an approved base/previous state as an edit anchor. Explicitly describe the change and protect unchanged features. Do not assign a new identity ID.
- Use high-resolution face locks. Preserve RIUI's three-panel sheet: headless front, back, and large frontal face on neutral grey. Avoid two competing face authorities. Character-reference lighting, backgrounds and panel framing do not govern the scene.
- The current outfit generation includes a head; when a secondary face weakens identity, propose an A/B test of a headless outfit input or crop while retaining the original identity and back hair evidence. Do not make it universal without testing.
- Prefer rich wardrobe textures with Seedream if its actual conditioning matches the task. Krea style_images alone is not reliable identity conditioning. Prefer compatible reference-anchored editing for identity-sensitive tasks; Nano Banana is a starting recommendation based on RIUI observations, not a guarantee.
- When teeth matter for speech or smiling, propose a face lock and sheet with relaxed lips very slightly parted, revealing a natural sliver of upper teeth, without forcing a smile. Choose a stored dental-reference policy. Keep closed lips when that policy is not selected. Do not apply a reference-only mouth pose to a silent shot. A/B test before changing global defaults. Existing compilers currently say lips closed; see TECHNIQUE_COVERAGE.md for the implementation proposal.
- Record parent, generation, state, provenance, approval and scope. Use approved variants as anchors by default. A crop from a generated frame is derived, never an automatic canonical master.
- Preserve user-uploaded reference assets and separate global identity from project-local state changes.

## Output
Return a non-executed plan with role, assetId, stateId, parent, reference scopes, recommended model and expected cost/unknowns. If state variants are not supported yet, report the gap rather than overwriting the shared asset. Present a short user-facing description before advanced details.

## Acceptance
Changing a jacket must not change earlier scenes or other projects. Two appearance states share identity; a damaged object stays damaged when shown again. No spend without confirmation.

## Evidence
CANVAS §3.2 and Table 4 (R1); VideoMemory §3.3 (R2); RIUI castkit, Production Bible §§3/9 and documented user observations (E1/E2).
