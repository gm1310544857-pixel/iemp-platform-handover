# Tank Assembly Carton V1.1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace fixed Tank ASSY total clearances with a six-direction, immediately recalculated gap design workflow.

**Architecture:** The assembly configuration carries six gap values and independently configurable carton structure parameters. The calculation remains a pure function that derives three totals exactly once; the page owns editable inputs and regenerates the sole result whenever a valid input changes.

**Tech Stack:** React, TypeScript, Vitest, Testing Library, Playwright.

---

### Task 1: Directional-gap domain model and calculation

**Files:**
- Modify: `src/modules/assembly/domain/types.ts`
- Modify: `src/modules/assembly/domain/config.ts`
- Modify: `src/modules/assembly/domain/calculateAssemblyCarton.ts`
- Test: `src/modules/assembly/tests/calculateAssemblyCarton.test.ts`

- [ ] Write failures for MIA reference gaps, asymmetric custom gaps, zero-gap advisory, invalid gaps, and invalid structural inputs.
- [ ] Run `npm run test:run -- src/modules/assembly/tests/calculateAssemblyCarton.test.ts` and confirm the new expectations fail.
- [ ] Introduce `AssemblyGaps`, derive totals from opposite sides once, validate every gap and structure parameter, and preserve recorded standard-carton dimensions.
- [ ] Re-run the focused domain suite and confirm it passes.

### Task 2: Live configuration form and result summary

**Files:**
- Modify: `src/modules/assembly/components/AssemblyForm.tsx`
- Modify: `src/modules/assembly/components/AssemblyPackagingPage.tsx`
- Modify: `src/modules/assembly/components/AssemblyRecommendation.tsx`
- Modify: `src/styles.css`
- Test: `src/modules/assembly/tests/AssemblyPackagingPage.test.tsx`

- [ ] Add failing UI checks for MIA/custom switching, live recalculation, MIA reset, and structural advanced settings.
- [ ] Implement the compact six-input gap section, preset selector, reset control, collapsed independent structure settings, and result tables.
- [ ] Confirm product values survive gap and preset changes, while valid changes recalculate immediately.

### Task 3: Whole-system verification

**Files:**
- Modify: `e2e/assembly-carton.spec.ts`

- [ ] Add browser coverage for custom asymmetric gaps switching the recorded MIA carton to a new recommendation.
- [ ] Run unit tests, production build, browser tests, and a focused check that shell/board-box/visualization source files are untouched.
