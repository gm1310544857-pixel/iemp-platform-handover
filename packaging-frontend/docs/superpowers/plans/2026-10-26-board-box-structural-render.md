# Board-box Structural Render Implementation Plan

**Goal:** Turn the board-box result into a rotatable, labeled, two-level structural view close to the approved reference image.

**Architecture:** Keep `BoardBoxCandidate.placements` and `partitions` as the only layout data. Derive presentation geometry in a pure function, then render a cutaway crate, illustrative tank meshes, supports, and callouts in the existing React Three Fiber scene. Keep all display geometry separate from engineering calculations.

**Tech Stack:** React 18, React Three Fiber, Three.js, Vitest, Playwright.

---

### Task 1: Candidate-driven geometry

**Files:** `src/modules/board-box/visualization/BoardBoxScene.tsx`, `src/modules/board-box/tests/visualization.test.tsx`

- [x] Add a failing test for four KO11 products in two layers, separator position, and no mutation of the candidate.
- [x] Run `npm run test:run -- src/modules/board-box/tests/visualization.test.tsx` and check the expected failure.
- [x] Implement a pure scene geometry function that maps placements and actual horizontal partitions, preserving orientation and dimensions.
- [x] Run the focused test again.

### Task 2: Structural WebGL scene

**Files:** `src/modules/board-box/visualization/BoardBoxScene.tsx`, `src/modules/board-box/visualization/BoardBoxTankModel.tsx`, `src/styles.css`

- [x] Add a failing UI test for the reference-style structure summary and view controls.
- [x] Replace transparent colored boxes with a front-open opaque crate, actual divider placement, dark pallet base, presentation-only foam cradles, and a contoured tank model for each placement.
- [x] Add mouse rotation, zoom, view reset, and a labeled cutaway view. Hide display-only callouts when the user selects a clean view.
- [x] Run focused tests and TypeScript build.

### Task 3: Browser acceptance

**Files:** `e2e/board-box-structure.spec.ts`

- [x] Add a browser test that loads the KO11 four-piece candidate, finds the WebGL canvas and label controls, and verifies rotation and cutaway toggles.
- [x] Run the browser test and capture a screenshot; visually inspect tank count, layering, clipping, shadow, and label placement.
- [x] Adjust rendering based on the screenshot, then rerun the browser test, all unit tests, and production build.

The project directory currently has no Git repository, so this plan and implementation cannot be committed here.
