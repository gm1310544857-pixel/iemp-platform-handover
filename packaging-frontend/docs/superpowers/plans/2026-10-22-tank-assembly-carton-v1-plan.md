# Tank Assembly Carton V1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a selectable Tank ASSY sealed-carton calculator without changing the shell calculator or its 3D views.

**Architecture:** The assembly module owns its configuration, standard-carton records, validation, and pure calculation function. A compact React form renders four product inputs and a dedicated result component consumes the single calculation result; the app only owns the module selection state.

**Tech Stack:** React 18, TypeScript, Vite, Vitest, Testing Library, Playwright.

---

### Task 1: Assembly domain calculation

**Files:**
- Create: `src/modules/assembly/domain/config.ts`
- Create: `src/modules/assembly/domain/types.ts`
- Create: `src/modules/assembly/domain/calculateAssemblyCarton.ts`
- Test: `src/modules/assembly/tests/calculateAssemblyCarton.test.ts`

- [ ] Write tests for the MIA matching carton, an oversized product that requires a new carton, boundary matching, and invalid/optional-weight inputs.
- [ ] Run `npm run test:run -- src/modules/assembly/tests/calculateAssemblyCarton.test.ts` and confirm it fails because the assembly calculation module is absent.
- [ ] Implement the independent clearance and sealed-carton structural calculation, stable minimum-volume carton matching, and user-facing validation.
- [ ] Re-run the focused test and confirm all cases pass.

### Task 2: Assembly module UI and navigation

**Files:**
- Create: `src/modules/assembly/components/AssemblyPackagingPage.tsx`
- Create: `src/modules/assembly/components/AssemblyForm.tsx`
- Create: `src/modules/assembly/components/AssemblyRecommendation.tsx`
- Modify: `src/App.tsx`
- Modify: `src/modules/shell/components/ShellPackagingPage.tsx`
- Modify: `src/styles.css`
- Test: `src/modules/assembly/tests/AssemblyPackagingPage.test.tsx`

- [ ] Write UI tests that switch to the second module, load/calculate the MIA ASSY reference, display recorded standard-box outer dimensions, and show validation errors without fabricating weight.
- [ ] Run the focused UI test and confirm it fails before the UI is added.
- [ ] Add the four-input form, calculation results, fixed single-unit statement, required scope warning, and module switch without importing or editing 3D components.
- [ ] Re-run the focused UI test and confirm it passes.

### Task 3: Regression verification

**Files:**
- Modify: `e2e/shell-carton.spec.ts`
- Create: `e2e/assembly-carton.spec.ts`

- [ ] Add a browser assertion for the second-module MIA calculation while retaining the existing shell browser checks.
- [ ] Run `npm run test:run`, `npm run build`, and `npm run test:e2e`.
- [ ] Inspect the final changed-file list and confirm no file under `src/modules/shell/visualization` changed.
