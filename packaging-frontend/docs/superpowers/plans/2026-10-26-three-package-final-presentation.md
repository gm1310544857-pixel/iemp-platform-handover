# Three Package Final Presentation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Present the final shell-carton, assembly-carton, and board-box results in one reference-style layout driven by current calculation results.

**Architecture:** Pure adapters map each module result into a read-only presentation model. One layout component renders the heading, interactive scene, front inset, metrics, logic and conclusion. A carton renderer serves shell and assembly; the existing board-box renderer remains the board-box hero.

**Tech Stack:** React 18, TypeScript, React Three Fiber, Three.js, Vitest, Playwright.

---

### Task 1: Data adapters

**Files:** `src/modules/presentation/presentationSpec.ts`, `src/modules/presentation/presentationSpec.test.ts`

- [x] Write tests for shell placement coordinates, assembly centered placement, and board-box layer/partition data.
- [x] Run `npm run test:run -- src/modules/presentation/presentationSpec.test.ts` and confirm feature-missing failure.
- [x] Implement the typed adapters without changing source candidates.
- [x] Re-run the focused test and confirm all assertions pass.

### Task 2: Shared final layout and carton scene

**Files:** `src/modules/presentation/FinalPresentation.tsx`, `src/modules/presentation/CartonPresentationScene.tsx`, `src/modules/presentation/finalPresentation.css`, `src/modules/presentation/FinalPresentation.test.tsx`

- [x] Write a behavior test for the shared heading, candidate-specific metrics, front inset, conclusion, and scene-view control.
- [x] Run the focused test and confirm it fails because the component is absent.
- [x] Build the shared layout, SVG inset and R3F carton stage with exterior/cutaway views.
- [x] Re-run the focused test and confirm it passes.

### Task 3: Connect three modules

**Files:** `src/modules/shell/components/ShellPackagingPage.tsx`, `src/modules/assembly/components/AssemblyPackagingPage.tsx`, `src/modules/board-box/components/BoardBoxPackagingPage.tsx`, `src/modules/board-box/visualization/BoardBoxScene.tsx`, `e2e/final-presentation.spec.ts`

- [x] Write a browser test that calculates each module and checks the current presentation.
- [x] Connect the three adapters and renderers to the selected result.
- [x] Add board-box closed exterior rendering while preserving its existing controls.
- [x] Run unit tests, build, then focused browser tests and inspect screenshots.

No Git repository is present in this workspace, so commits are omitted.

