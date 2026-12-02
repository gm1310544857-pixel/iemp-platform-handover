# Shell Carton V3.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert the current carton calculation to an open-top, no-lid carton-body model where outside length and width add two board thicknesses and outside height adds only the effective bottom thickness.

**Architecture:** Preserve the placement search and visualization components. Replace the legacy structural increment branch with a single carton-body resolution object used by search, results, and exports. Keep the bottom thickness synchronized to board thickness unless an advanced independent-bottom setting is enabled.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library, Playwright, Vite.

---

### Task 1: Carton-body material model

**Files:**
- Modify: `src/modules/shell/domain/types.ts`
- Modify: `src/modules/shell/domain/defaults.ts`
- Modify: `src/modules/shell/domain/cartonStructure.ts`
- Modify: `src/modules/shell/tests/cartonStructure.test.ts`

- [ ] Write failing tests for 7.5 mm -> 15/15/7.5 mm, 10 mm synchronized bottom, and a 10 mm independent bottom surviving board-thickness changes.
- [ ] Replace legacy automatic/manual structural-increment resolution with `outerLengthAddition`, `outerWidthAddition`, `outerHeightAddition`, `bottomThickness`, and `bottomThicknessMode`.
- [ ] Set the V3 default to seven layers, 7.5 mm board thickness, synchronized bottom, and no 30 mm height increment.
- [ ] Run `npm run test:run -- src/modules/shell/tests/cartonStructure.test.ts`.

### Task 2: Search and V3 formula regressions

**Files:**
- Modify: `src/modules/shell/engine/search.ts`
- Modify: `src/modules/shell/tests/search.test.ts`

- [ ] Write failing tests for the supplied 3-piece 1×1×3 and 6-piece LWH 1×2×3 expected carton-body dimensions.
- [ ] Route all candidate outer dimensions through the V3 carton-body additions only; do not alter placement calculations.
- [ ] Amend warning/status text to say carton body without lid and retain the existing placement, overlap, support, and constraint checks.
- [ ] Run `npm run test:run -- src/modules/shell/tests/search.test.ts`.

### Task 3: Worker-facing input form

**Files:**
- Modify: `src/modules/shell/components/PackingForm.tsx`
- Modify: `src/styles.css`
- Modify: `src/modules/shell/tests/page.test.tsx`

- [ ] Write failing UI tests that confirm only board layer count and board thickness appear in normal material input, while independent bottom thickness is hidden until advanced settings are opened.
- [ ] Remove normal-form legacy structural increment controls and carton-type controls; retain four primary input modules and the advanced panel.
- [ ] Add the synchronized/independent effective-bottom control in advanced settings; independent values remain stable when board thickness changes.
- [ ] Run `npm run test:run -- src/modules/shell/tests/page.test.tsx`.

### Task 4: Results, comparison, and exports

**Files:**
- Modify: `src/modules/shell/components/Recommendation.tsx`
- Modify: `src/modules/shell/components/CandidateTable.tsx`
- Modify: `src/modules/shell/components/PrintableReport.tsx`
- Modify: `src/modules/shell/components/ExportActions.tsx`
- Modify: `src/modules/shell/tests/presentation.test.ts`

- [ ] Write failing render/export tests for the “箱身外尺寸（不含盖）” labels and body material state.
- [ ] Show board thickness, effective bottom thickness, body-only volume wording, explicit no-lid engineering warning, and the renamed “尺寸合规候选方案” table.
- [ ] Ensure JSON, CSV, and printable report distinguish computed carton-body dimensions from lid and complete-package dimensions that require manual confirmation.
- [ ] Run focused presentation tests.

### Task 5: Verification without 3D visual changes

**Files:**
- Verify only: `src/modules/shell/visualization/PackingScene.tsx`
- Verify only: `src/modules/shell/tests/visualization.test.tsx`
- Modify: `README.md`, `docs/algorithm.md`

- [ ] Do not alter three-dimensional visual style, controls, camera, explosion, or layer interaction; preserve the component as requested.
- [ ] Update written calculation and engineering-boundary documentation to V3 formulas and no-lid terminology.
- [ ] Run `npm run test:run`, `npm run build`, and `npm run test:e2e` and report any non-blocking warnings.
