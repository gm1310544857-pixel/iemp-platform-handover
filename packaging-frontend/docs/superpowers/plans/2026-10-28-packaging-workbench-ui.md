# Packaging Workbench UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a shared responsive workbench layout for all packaging pages while preserving algorithms and 3D behavior.

**Architecture:** Keep calculation state in the three existing page components. Add a small presentational tabs component and use semantic disclosure groups in forms; use CSS overrides for the workbench frame and visual hierarchy.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library, Playwright, CSS.

---

### Task 1: Establish tested UI primitives

**Files:**
- Create: `src/components/ResultTabs.tsx`
- Create: `src/components/ResultTabs.test.tsx`

- [ ] Write a failing test that switches a tab by click and keyboard, then run `npm run test:run -- src/components/ResultTabs.test.tsx`.
- [ ] Implement controlled accessible tab semantics and rerun the focused test until it passes.

### Task 2: Compose module result workbenches

**Files:**
- Modify: `src/modules/shell/components/ShellPackagingPage.tsx`
- Modify: `src/modules/assembly/components/AssemblyPackagingPage.tsx`
- Modify: `src/modules/board-box/components/BoardBoxPackagingPage.tsx`
- Modify: existing page tests

- [ ] Write failing page expectations for the new empty state, overview/3D/detail order, and tabs.
- [ ] Wrap existing result content without altering calculations, then rerun focused tests.

### Task 3: Group existing inputs without deleting fields

**Files:**
- Modify: `src/modules/shell/components/PackingForm.tsx`
- Modify: `src/modules/assembly/components/AssemblyForm.tsx`
- Modify: `src/modules/board-box/components/BoardBoxForm.tsx`

- [ ] Write failing test expectations for native group labels and default disclosure state.
- [ ] Move only JSX wrappers into semantic groups, retain labels/state handlers, and rerun focused tests.

### Task 4: Apply responsive visual frame and validate

**Files:**
- Modify: `src/styles.css`
- Modify: `e2e/panel-layout.spec.ts`

- [ ] Write failing viewport assertions for sticky desktop console, 420–500 px 3D stage, and stacked narrow layout.
- [ ] Add scoped CSS workbench rules and rerun focused E2E tests.
- [ ] Run `npm run test:run`, `npx playwright test e2e/panel-layout.spec.ts --reporter=line`, and `npm run build`.
