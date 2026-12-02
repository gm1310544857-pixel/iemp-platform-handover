# 围板箱固定规格排布 V2.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert the board-box calculator to a fixed-catalog, four-side-fixing-device model with a three-layer single-box limit, split-box advice, separated partition geometry, and truthful engineering-pending views.

**Architecture:** Keep the catalog immutable and move all V2.0 measurements into `BoardBoxRules` and candidate-derived physical records. The pure engine remains the single source for grid occupancy, product placements, fixing-device concepts, partitions, height and status. React, SVG/R3F, exports and tests consume the candidate rather than recalculating packaging geometry.

**Tech Stack:** React 18, TypeScript, Vite, Vitest, Testing Library, React Three Fiber, Playwright.

---

## File structure

- Modify `src/modules/board-box/domain/types.ts`: replace legacy edge/gap/bottom/interlayer inputs with V2.0 structure inputs and add occupancy, fixing-device and split-advice result records.
- Modify `src/modules/board-box/domain/config.ts`: preserve WB-01–WB-08 and set V2.0 defaults.
- Modify `src/modules/board-box/engine/calculateBoardBox.ts`: calculate fixed-device envelopes, actual layers, residual space, split advice, partitions and height from one normalized model.
- Modify `src/modules/board-box/components/BoardBoxForm.tsx`: expose V2.0 inputs and enforce a 1–3 layer search limit.
- Modify `src/modules/board-box/components/BoardBoxPackagingPage.tsx`, `BoardBoxRecommendation.tsx`, `BoardBoxCandidateTable.tsx`, `BoardBoxExportActions.tsx`: render candidate geometry, capacity excess and engineering status.
- Modify `src/modules/board-box/visualization/BoardBoxViews.tsx`, `BoardBoxScene.tsx`: render independent four-side concepts, real partitions and no bottom foam/support.
- Modify tests under `src/modules/board-box/tests/` and `e2e/board-box-structure.spec.ts`: lock down V2.0 formulas, actual final layers and visual invariants.

The checkout has no `.git` directory, so each task records validation output rather than attempting a commit.

### Task 1: Define V2.0 domain data and defaults

**Files:**
- Modify: `src/modules/board-box/domain/types.ts`
- Modify: `src/modules/board-box/domain/config.ts`
- Test: `src/modules/board-box/tests/config.test.ts`

- [ ] **Step 1: Write failing default/data-source tests**

```ts
it('uses V2 fixed-device and zero-unconfirmed-structure defaults', () => {
  expect(defaultBoardBoxRules).toMatchObject({
    fixingLengthStart: 20, fixingLengthEnd: 20,
    fixingWidthStart: 20, fixingWidthEnd: 20,
    wallInstallMarginLength: 0, wallInstallMarginWidth: 0,
    palletBaseHeight: 120, horizontalBoardThickness: 0,
    interlayerSupportHeight: 0, topCushion: 0,
    topClearance: 0, lidStructureHeight: 0,
  })
})

it('keeps WB-05 measured and all other catalog footprints estimated', () => {
  expect(activeBoardBoxStandards.find((item) => item.id === 'WB-05')?.innerFootprint).toEqual({ length: 1290, width: 1090 })
  expect(activeBoardBoxStandards.filter((item) => item.id !== 'WB-05').every((item) => item.innerFootprintStatus !== 'measured')).toBe(true)
})
```

- [ ] **Step 2: Run the test to verify red**

Run: `npm run test:run -- src/modules/board-box/tests/config.test.ts`

Expected: FAIL because V2.0 fixing-device and height properties do not exist yet.

- [ ] **Step 3: Add the minimal typed model and defaults**

```ts
export type BoardBoxRules = {
  estimateReserves: BoardBoxEdgeReserves
  fixingLengthStart: number
  fixingLengthEnd: number
  fixingWidthStart: number
  fixingWidthEnd: number
  wallInstallMarginLength: number
  wallInstallMarginWidth: number
  verticalPartitionsEnabled: boolean
  verticalBoardThickness: number
  verticalInstallationGap: number
  palletBaseHeight: number
  horizontalBoardThickness: number
  interlayerSupportHeight: number
  topCushion: number
  topClearance: number
  lidStructureHeight: number
  searchLayerLimit?: number
}

export type BoardBoxFixingDevice = {
  id: string
  productId: string
  side: 'length-start' | 'length-end' | 'width-start' | 'width-end'
  position: BoardBoxDimensions3D
  dimensions: BoardBoxDimensions3D
  state: 'pending'
}

export type BoardBoxSplitAdvice = {
  required: boolean
  totalQuantity: number
  perBoxCapacity: number
  boxQuantities: number[]
}
```

Set the config defaults exactly to the Step 1 values; retain `maxLayers: 3`, 50 mm height increment and temporary 1400 mm cap. Remove the legacy public meanings rather than preserving aliases that could cause double counting.

- [ ] **Step 4: Run the test to verify green**

Run: `npm run test:run -- src/modules/board-box/tests/config.test.ts`

Expected: PASS.

- [ ] **Step 5: Record the changed files and test result**

Record `types.ts`, `config.ts`, `config.test.ts`, and the passing command output in the implementation handoff; do not run Git commands because the checkout is not a repository.

### Task 2: Implement fixed-footprint occupancy and V2.0 height math

**Files:**
- Modify: `src/modules/board-box/engine/calculateBoardBox.ts`
- Test: `src/modules/board-box/tests/calculateBoardBox.test.ts`

- [ ] **Step 1: Write failing KO11 geometry and height tests**

```ts
it('uses four fixing sides and partitions to reject KO11 0 degree two-across but accept 90 degree two-per-layer', () => {
  const result = calculateBoardBox(v2Ko11({ selectionMode: 'specified-standard', specifiedQuantity: 2 }))
  const zero = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 0)
  const ninety = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90)
  expect(zero?.perLayer).toBe(1)
  expect(ninety).toMatchObject({ perLayer: 2, grid: { lengthCount: 2, widthCount: 1 } })
  expect(ninety?.usedSpace).toEqual({ length: 1135, width: 1016 })
  expect(ninety?.remainingSpace).toEqual({ length: 155, width: 74 })
})

it('calculates KO11 two-layer V2 height as 972 then rounds to 1000', () => {
  const candidate = findWb05Ninety(calculateBoardBox(v2Ko11({ specifiedQuantity: 4 })))
  expect(candidate).toMatchObject({ theoreticalOuterHeight: 972, outerDimensions: { height: 1000 } })
  expect(candidate?.checks).toContainEqual(expect.objectContaining({ id: 'interlayer-structure', state: 'pending' }))
})
```

- [ ] **Step 2: Run the test to verify red**

Run: `npm run test:run -- src/modules/board-box/tests/calculateBoardBox.test.ts`

Expected: FAIL because the engine still uses product edge clearance, adjacency gaps and bottom support in its formula.

- [ ] **Step 3: Implement the normalized V2.0 geometry helpers**

```ts
function occupiedLength(count: number, product: number, firstFixing: number, secondFixing: number, partition: number, wallMargin: number) {
  return count * (product + firstFixing + secondFixing)
    + Math.max(0, count - 1) * partition
    + 2 * wallMargin
}

function theoreticalHeight(productHeight: number, layers: number, rules: NormalizedRules) {
  const interlayerStructure = rules.horizontalBoardThickness + rules.interlayerSupportHeight
  return rules.palletBaseHeight + layers * productHeight
    + Math.max(0, layers - 1) * interlayerStructure
    + rules.topCushion + rules.topClearance + rules.lidStructureHeight
}
```

Normalize rotated fixing sides, search integer row/column pairs, use only the partition thickness in inter-product separation, compute centered start positions and include `usedSpace`, `remainingSpace`, `remainingSpacePosition` and planar utilization in the candidate. Treat zero unconfirmed height inputs as numeric zero but emit explicit pending checks for multi-layer structure and unconfirmed top structure.

- [ ] **Step 4: Run the focused tests to verify green**

Run: `npm run test:run -- src/modules/board-box/tests/calculateBoardBox.test.ts`

Expected: PASS, including the new KO11 cases.

- [ ] **Step 5: Record validation**

Record the focused test result before moving to quantity/split behavior.

### Task 3: Enforce the three-layer single-box limit and actual physical contents

**Files:**
- Modify: `src/modules/board-box/domain/types.ts`
- Modify: `src/modules/board-box/engine/calculateBoardBox.ts`
- Test: `src/modules/board-box/tests/calculateBoardBox.test.ts`

- [ ] **Step 1: Write failing capacity, final-layer and split-advice tests**

```ts
it('does not create a five-layer candidate for nine KO11 products and returns 6 plus 3 split advice', () => {
  const result = calculateBoardBox(v2Ko11({ selectionMode: 'specified-standard', specifiedQuantity: 9 }))
  expect(result.candidates).toHaveLength(0)
  expect(result.splitAdvice).toEqual(expect.objectContaining({
    required: true, perBoxCapacity: 6, boxQuantities: [6, 3],
  }))
})

it('creates only the actual third-layer product, fixing devices and partitions for five products', () => {
  const candidate = findWb05Ninety(calculateBoardBox(v2Ko11({ specifiedQuantity: 5 })))
  expect(candidate?.placements.filter((item) => item.layerIndex === 2)).toHaveLength(1)
  expect(candidate?.fixingDevices.filter((item) => item.productId === 'product-5')).toHaveLength(4)
  expect(candidate?.partitions.filter((item) => item.layerIndex === 2 && item.kind.startsWith('vertical'))).toHaveLength(0)
})
```

- [ ] **Step 2: Run the test to verify red**

Run: `npm run test:run -- src/modules/board-box/tests/calculateBoardBox.test.ts`

Expected: FAIL because a specified quantity above capacity has no structured split advice and fixing devices do not exist.

- [ ] **Step 3: Add actual-load generation and split calculation**

```ts
function splitQuantities(total: number, capacity: number): number[] {
  const fullBoxCount = Math.floor(total / capacity)
  const finalBox = total % capacity
  return [...Array.from({ length: fullBoxCount }, () => capacity), ...(finalBox ? [finalBox] : [])]
}

const installedLayerCount = Math.ceil(targetQuantity / perLayer)
const singleBoxCapacity = perLayer * maxLayers
```

For a specified quantity above `singleBoxCapacity`, return no single-box candidate, preserve reasons keyed to the standard/orientation and build result-level split advice from the best feasible single-box layout. For valid quantities, generate product placements, four pending concept fixing devices per product, real-layer horizontal boards and only separators between actual neighboring products. Add BOM rows for “四周定位固定装置（概念示意）” with count equal to actual products × 4, not an invented component shape.

- [ ] **Step 4: Run the test to verify green**

Run: `npm run test:run -- src/modules/board-box/tests/calculateBoardBox.test.ts`

Expected: PASS with no candidate above three layers and correct five-product final-layer geometry.

- [ ] **Step 5: Record validation**

Record the focused test result and exact 9-piece split result.

### Task 4: Update V2.0 inputs and engineering output

**Files:**
- Modify: `src/modules/board-box/components/BoardBoxForm.tsx`
- Modify: `src/modules/board-box/components/BoardBoxPackagingPage.tsx`
- Modify: `src/modules/board-box/components/BoardBoxRecommendation.tsx`
- Modify: `src/modules/board-box/components/BoardBoxCandidateTable.tsx`
- Modify: `src/modules/board-box/components/BoardBoxExportActions.tsx`
- Test: `src/modules/board-box/tests/BoardBoxPackagingPage.test.tsx`
- Test: `src/modules/board-box/tests/export.test.tsx`

- [ ] **Step 1: Write failing page/export tests**

```tsx
it('renders independent four-side fixing inputs and never offers a layer limit above 3', () => {
  render(<BoardBoxPackagingPage onSelectShell={vi.fn()} onSelectAssembly={vi.fn()} />)
  expect(screen.getByLabelText('产品长度第一侧固定装置厚度')).toHaveValue(20)
  expect(screen.getByLabelText('层数搜索上限')).toHaveAttribute('max', '3')
  expect(screen.queryByLabelText('底部支撑')).not.toBeInTheDocument()
})

it('shows the 6 + 3 split message when KO11 requested quantity is 9', async () => {
  // Load KO11, choose specified quantity 9, then generate.
  expect(await screen.findByText('建议拆分：6 + 3 件/箱')).toBeInTheDocument()
})

it('exports actual fixing-device counts and no bottom-support line', () => {
  expect(csv).toContain('四周定位固定装置（概念示意）,16')
  expect(csv).not.toContain('底部定位支撑')
})
```

- [ ] **Step 2: Run tests to verify red**

Run: `npm run test:run -- src/modules/board-box/tests/BoardBoxPackagingPage.test.tsx src/modules/board-box/tests/export.test.tsx`

Expected: FAIL because legacy form labels/output and export rows remain.

- [ ] **Step 3: Render V2.0 controls and result fields**

Replace legacy fields with four fixing thicknesses, two wall installation margins, vertical partition controls, pallet/board/support/top/lid height controls and a `max={3}` integer search limit. In recommendation, candidate table and export render actual/maximum/last-layer quantity, used and remaining space, source status, all pending checks and split advice. Keep automatic/manual height and measured-inner filtering.

- [ ] **Step 4: Run tests to verify green**

Run: `npm run test:run -- src/modules/board-box/tests/BoardBoxPackagingPage.test.tsx src/modules/board-box/tests/export.test.tsx`

Expected: PASS.

- [ ] **Step 5: Record validation**

Record focused UI/export tests and the rendered 9-piece split wording.

### Task 5: Make drawings and R3F match the candidate structure

**Files:**
- Modify: `src/modules/board-box/visualization/BoardBoxViews.tsx`
- Modify: `src/modules/board-box/visualization/BoardBoxScene.tsx`
- Test: `src/modules/board-box/tests/visualization.test.tsx`
- Test: `e2e/board-box-structure.spec.ts`

- [ ] **Step 1: Write failing visualization tests**

```tsx
it('renders four independent fixing concepts for each actual product and no bottom support', () => {
  render(<BoardBoxScene candidate={fiveProductCandidate} />)
  expect(screen.getAllByTestId('board-box-fixing-device')).toHaveLength(20)
  expect(screen.queryByTestId('board-box-bottom-support')).not.toBeInTheDocument()
})

it('labels a fixing device as conceptual rather than an approved engineered part', () => {
  render(<BoardBoxViews candidate={fiveProductCandidate} />)
  expect(screen.getByText('固定装置概念示意，具体结构待工程确认')).toBeInTheDocument()
})
```

- [ ] **Step 2: Run tests to verify red**

Run: `npm run test:run -- src/modules/board-box/tests/visualization.test.tsx`

Expected: FAIL because current views do not consume fixing-device records and still derive legacy support geometry.

- [ ] **Step 3: Render candidate-owned structures only**

For each `candidate.fixingDevices`, render a visually distinct simple rectangular concept block with `data-testid="board-box-fixing-device"`; derive size/position from the candidate, not a guessed continuous frame. Render vertical boards outside the device envelope, actual horizontal boards between layers, and centered empty regions. Remove bottom-support geometry/callouts. Add the engineering-concept label to both SVG and scene fallback. Do not alter tank placement, which must remain direct-on-bearing-surface at `palletBaseHeight + layerPitch`.

- [ ] **Step 4: Run focused visual tests to verify green**

Run: `npm run test:run -- src/modules/board-box/tests/visualization.test.tsx`

Expected: PASS.

- [ ] **Step 5: Run serial browser verification**

Run: `npx playwright test e2e/board-box-structure.spec.ts --workers=1 --reporter=list`

Expected: PASS. Serial execution avoids known Windows/WebGL concurrent screenshot instability.

### Task 6: Full regression, build and delivery evidence

**Files:**
- Modify only if a test exposes a V2.0 defect in files listed above.

- [ ] **Step 1: Run the full unit suite**

Run: `npm run test:run`

Expected: all tests PASS.

- [ ] **Step 2: Build production assets**

Run: `npm run build`

Expected: TypeScript build and Vite build PASS.

- [ ] **Step 3: Run serial presentation coverage**

Run: `npx playwright test e2e/final-presentation.spec.ts e2e/board-box-structure.spec.ts --workers=1 --reporter=list`

Expected: PASS.

- [ ] **Step 4: Capture and inspect the V2.0 KO11 scene**

Open the board-box module, load KO11, select WB-05 90° / two layers / four items and capture the internal scene. Verify visually: two products per layer, no bottom support blocks, 16 independent fixing concepts, one actual horizontal layer board, vertical separator outside fixing devices, and visible engineering-pending notice.

- [ ] **Step 5: Report delivery**

Report the changed files, old-to-new formula comparison, KO11 result, automatic/specifed quantity behavior, orientation/height coverage, screenshot path, any failed tests and why, plus outstanding engineering confirmations. Do not describe any candidate as engineering approved solely from geometric calculation.
