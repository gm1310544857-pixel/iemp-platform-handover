# Professional Illustrative 3D Packaging Scene Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the carton packing scene from translucent cuboids to a professional, placement-accurate industrial packaging illustration.

**Architecture:** Add a pure presentation-geometry module that derives carton, interlayer board, pallet and foam-hint coordinates from a `PackingCandidate` without mutating it. Keep `PackingScene` as the owner of controls and render the derived geometry through focused React Three Fiber components; the JSDOM fallback exposes the same structural semantics for accessibility and regression tests.

**Tech Stack:** React 18, TypeScript, React Three Fiber, Three.js, Vitest, Testing Library, Playwright.

---

### Task 1: Derive deterministic display geometry from a candidate

**Files:**
- Create: `src/modules/shell/visualization/presentationGeometry.ts`
- Create: `src/modules/shell/tests/fixtures/presentationCandidates.ts`
- Create: `src/modules/shell/tests/presentationGeometry.test.ts`

- [ ] **Step 1: Write the failing geometry tests**

```ts
import { describe, expect, it } from 'vitest'
import { derivePresentationGeometry } from '../visualization/presentationGeometry'
import { oneLayerCandidate, twoLayerCandidate } from './fixtures/presentationCandidates'

describe('derivePresentationGeometry', () => {
  it('uses every actual placement and creates one interlayer board for two layers', () => {
    const geometry = derivePresentationGeometry(twoLayerCandidate, 1)
    expect(geometry.products).toHaveLength(twoLayerCandidate.placements.length)
    expect(geometry.interlayerBoards).toHaveLength(1)
    expect(geometry.products[0].center).toEqual([60, 17.5, 45])
  })

  it('does not create an interlayer board for one actual layer', () => {
    expect(derivePresentationGeometry(oneLayerCandidate, 1).interlayerBoards).toEqual([])
  })
})
```

Create the shared fixture first so each geometry test is explicit and deterministic:

```ts
import type { PackingCandidate } from '../../domain/types'

export const oneLayerCandidate: PackingCandidate = {
  id: 'scene-one-layer', quantity: 2,
  orientation: { id: 'LWH+', sizeX: 100, sizeY: 50, sizeZ: 25, geometryKey: '100x50x25', forwardAxis: 'x' },
  placements: [
    { productIndex: 1, positionX: 10, positionY: 20, positionZ: 5, orientationId: 'LWH+', layerIndex: 0, sizeX: 100, sizeY: 50, sizeZ: 25 },
    { productIndex: 2, positionX: 120, positionY: 20, positionZ: 5, orientationId: 'LWH+', layerIndex: 0, sizeX: 100, sizeY: 50, sizeZ: 25 },
  ],
  layerCount: 1, grid: { columns: 2, rows: 1, layers: 1 },
  innerDimensions: { length: 240, width: 90, height: 40 }, outerDimensions: { length: 255, width: 105, height: 70 },
  utilization: .58, unitOuterVolume: .001, productNetWeight: 12,
  gaps: { gapX: 10, gapY: 15, gapZ: 8, front: 10, back: 10, left: 20, right: 20, top: 10, bottom: 5 },
  constraintResults: { longSide: true, shortSide: true, height: true, layers: true, sameOrientation: true, quantity: true },
  needsInterlayerSupport: false, warnings: [], engineeringStatus: '几何可行，工程待验证', evaluationScore: .9, recommendationReason: 'fixture',
}

export const twoLayerCandidate: PackingCandidate = {
  ...oneLayerCandidate, id: 'scene-two-layer', quantity: 3, layerCount: 2, grid: { columns: 2, rows: 1, layers: 2 },
  innerDimensions: { length: 240, width: 90, height: 75 }, outerDimensions: { length: 255, width: 105, height: 105 },
  placements: [...oneLayerCandidate.placements, { productIndex: 3, positionX: 10, positionY: 20, positionZ: 40, orientationId: 'LWH+', layerIndex: 1, sizeX: 100, sizeY: 50, sizeZ: 25 }],
}
```

- [ ] **Step 2: Run the new test and verify RED**

Run: `npm run test:run -- src/modules/shell/tests/presentationGeometry.test.ts`

Expected: FAIL because `presentationGeometry` and its exports do not exist.

- [ ] **Step 3: Implement the smallest pure geometry API**

```ts
export type PresentationBox = {
  id: string
  center: [number, number, number]
  size: [number, number, number]
  layerIndex?: number
}

export type PresentationGeometry = {
  carton: { inner: PresentationBox; outer: PresentationBox; wallThickness: [number, number, number] }
  products: Array<PresentationBox & { productIndex: number; placement: ProductPlacement }>
  interlayerBoards: PresentationBox[]
  foamHints: PresentationBox[]
  pallet: PresentationBox
}

export function derivePresentationGeometry(candidate: PackingCandidate, scale: number): PresentationGeometry {
  // Map X=length, Y=height, Z=width.
  // Product center uses positionX, positionZ, positionY and placement size values.
  // Sort actual layer indices; make one board halfway between each adjacent layer’s extents.
  // Do not add product positions or change candidate data.
}
```

- [ ] **Step 4: Run the focused test and verify GREEN**

Run: `npm run test:run -- src/modules/shell/tests/presentationGeometry.test.ts`

Expected: PASS with the one-layer and two-layer assertions.

- [ ] **Step 5: Run the existing visualization test to guard placement behaviour**

Run: `npm run test:run -- src/modules/shell/tests/visualization.test.tsx`

Expected: PASS without changing candidate placement coordinates.

### Task 2: Build reusable professional scene models

**Files:**
- Create: `src/modules/shell/visualization/ProfessionalSceneModels.tsx`
- Modify: `src/modules/shell/visualization/PackingScene.tsx`

- [ ] **Step 1: Add failing fallback semantics to the existing visualization test**

```tsx
expect(scene.getByTestId('professional-carton-body')).toBeInTheDocument()
expect(scene.getByTestId('professional-pallet')).toBeInTheDocument()
expect(scene.getAllByTestId('professional-product')).toHaveLength(candidate.placements.length)
expect(scene.queryByTestId('professional-interlayer-board')).not.toBeInTheDocument()
expect(scene.getByText(/产品为参数化外观示意，非真实油箱 CAD/)).toBeInTheDocument()
```

For the existing two-layer test fixture, add:

```tsx
expect(scene.getAllByTestId('professional-interlayer-board')).toHaveLength(1)
expect(scene.getAllByTestId('professional-foam-hint')).not.toHaveLength(0)
```

- [ ] **Step 2: Run the visualization test and verify RED**

Run: `npm run test:run -- src/modules/shell/tests/visualization.test.tsx`

Expected: FAIL because the `professional-*` scene markers and CAD disclaimer are absent.

- [ ] **Step 3: Implement composable React Three Fiber models**

```tsx
export function OpenCartonModel({ geometry }: { geometry: PresentationGeometry }) {
  // Render bottom, four walls and four open flaps as separate kraft meshStandardMaterial meshes.
  // Use wallThickness derived from inner/outer dimensions; never use a hard-coded carton size.
}

export function TankEnvelopeModel({ product, explodedOffset, showArrow, showLabel }: { product: PresentationGeometry['products'][number]; explodedOffset: [number, number, number]; showArrow: boolean; showLabel: boolean }) {
  // Render the placement-sized dark shell, a circular service cap and shallow ribs.
  // Place the complete group at product.center plus presentation-only explodedOffset.
}

export function InterlayerBoards({ boards }: { boards: PresentationBox[] }) {
  // Render a visible corrugated board for every derived board, no board for a one-layer packing.
}

export function ProtectiveFoamHints({ hints }: { hints: PresentationBox[] }) {
  // Render pale EPE blocks; these are explicitly visual hints and do not affect candidate calculations.
}

export function PalletBase({ pallet }: { pallet: PresentationBox }) {
  // Render a low brown support base below the carton outer box.
}
```

In `PackingScene.tsx`, replace `ProductBox` and `CartonEnvelopes` in the WebGL branch with these models, while continuing to call the existing `renderOffset` for every product. Use a pale studio canvas background, ambient/key/fill lights, shadows, and an optional floor plane. Keep the current toolbar labels and layer filtering unchanged.

- [ ] **Step 4: Implement matching WebGL fallback markers**

```tsx
<div data-testid="professional-carton-body" className="carton-envelope carton-envelope-outer" />
<div data-testid="professional-pallet" className="fallback-pallet" />
{visibleProducts.map((product) => <span data-testid="professional-product" />)}
{interlayerBoards.map((board) => <i data-testid="professional-interlayer-board" />)}
{foamHints.map((hint) => <i data-testid="professional-foam-hint" />)}
```

The fallback continues to render `data-testid="product-placement"` once per visible placement so existing tests and accessibility information remain valid.

- [ ] **Step 5: Run the visualization test and verify GREEN**

Run: `npm run test:run -- src/modules/shell/tests/visualization.test.tsx`

Expected: PASS. Existing controls, selected-layer count and explosion immutability assertions remain green alongside the new semantic assertions.

### Task 3: Polish the responsive scene frame and verify the complete application

**Files:**
- Modify: `src/styles.css`
- Modify: `README.md`
- Test: `src/modules/shell/tests/visualization.test.tsx`
- Test: `e2e/`

- [ ] **Step 1: Add a failing UI-state assertion for carton visibility**

```tsx
await user.click(scene.getByRole('button', { name: '纸箱' }))
expect(scene.queryByTestId('professional-carton-body')).not.toBeInTheDocument()
expect(scene.getByTestId('professional-pallet')).not.toBeInTheDocument()
expect(scene.getAllByTestId('professional-product')).toHaveLength(candidate.placements.length)
```

- [ ] **Step 2: Run the focused test and verify RED**

Run: `npm run test:run -- src/modules/shell/tests/visualization.test.tsx`

Expected: FAIL until the carton toggle controls the carton and pallet consistently.

- [ ] **Step 3: Implement frame polish and preserve controls**

```css
.packing-scene { overflow: hidden; border-color: #cfd9e0; border-radius: 14px; background: #f7f9fb; box-shadow: 0 12px 28px rgba(28, 54, 75, .10); }
.packing-scene canvas { display: block; background: radial-gradient(circle at 50% 22%, #fff, #e7edf2 72%); }
.scene-structure-notice { border-left-color: #2b6ea6; background: #edf5fb; color: #234d71; }
.fallback-pallet { position: absolute; inset: auto 13% 28px; height: 22px; background: #a97543; border: 1px solid #63411f; }
```

Update the scene notice and `README.md` to state the precise limitation: product shells and protective components are parameterized visual illustrations, not CAD, material, load or protection validation.

- [ ] **Step 4: Run the focused test and verify GREEN**

Run: `npm run test:run -- src/modules/shell/tests/visualization.test.tsx`

Expected: PASS, including the carton visibility assertion.

- [ ] **Step 5: Run the complete verification set**

Run:

```powershell
npm run test:run
npm run build
npm run test:e2e
```

Expected: all tests pass, TypeScript/Vite build succeeds, and Chromium end-to-end tests pass. The existing informational Three.js multiple-instance warning is not treated as a failure unless it becomes a test or build error.

- [ ] **Step 6: Inspect the browser scene manually**

Run: `npm run dev -- --host 127.0.0.1`

Open: `http://127.0.0.1:5173`

Expected: the default isometric view has clear carton depth, open flaps, product relief details, interlayer separation for multi-layer candidates, soft shadows, and unchanged toolbar interaction.
