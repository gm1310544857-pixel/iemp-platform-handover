# Longest Edge Horizontal Constraint Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prevent every shell-carton candidate from placing a product's original longest edge on the carton vertical Z axis.

**Architecture:** Extend orientation metadata with the source product axis for Z, then filter forbidden orientations before grid enumeration. Record the satisfied hard constraint on each candidate so the recommendation, printed report and exports all report the same underlying result.

**Tech Stack:** React 18, TypeScript, Vitest, React Testing Library, Playwright.

---

## File structure

- Modify `src/modules/shell/domain/types.ts`: represent the original product axis that maps to vertical Z and add the hard-constraint check result.
- Modify `src/modules/shell/engine/orientations.ts`: attach source-axis metadata and expose the orientation eligibility helper.
- Modify `src/modules/shell/engine/search.ts`: prune forbidden orientations before any grid/candidate loop and report rule-based exclusions.
- Modify `src/modules/shell/components/Recommendation.tsx`: expose the hard-constraint pass status in the recommendation.
- Modify `src/modules/shell/components/PrintableReport.tsx`: print the same hard-constraint status.
- Modify `src/modules/shell/components/ExportActions.tsx`: include the hard-constraint status in CSV exports.
- Modify `src/modules/shell/tests/orientations.test.ts`: cover orientation source-axis metadata and tied-longest dimensions.
- Modify `src/modules/shell/tests/search.test.ts`: prove forbidden candidates are absent, retained candidates preserve benchmark dimensions, and an all-equal product is rejected by the rule.
- Modify `src/modules/shell/tests/visualization.test.tsx`: prove the report and CSV include the new status.
- Modify `src/modules/shell/tests/layout.test.ts`: update the typed orientation fixture with its vertical source axis.

### Task 1: Describe vertical source axes and eligibility

**Files:**
- Modify: `src/modules/shell/domain/types.ts`
- Modify: `src/modules/shell/engine/orientations.ts`
- Test: `src/modules/shell/tests/orientations.test.ts`

- [x] **Step 1: Write the failing orientation tests**

```ts
it('labels the product source axis used as carton Z', () => {
  const orientations = generateOrientations({ id: 'tank', length: 100, width: 60, height: 40 })
  expect(Object.fromEntries(orientations.map((item) => [item.id, item.verticalProductAxis]))
    .toMatchObject({ 'LWH+': 'height', 'LHW+': 'width', 'WLH+': 'height', 'WHL+': 'length', 'HLW+': 'width', 'HWL+': 'length' })
})

it('rejects every orientation whose vertical source is tied for the product maximum', () => {
  const product = { id: 'tied', length: 300, width: 300, height: 200 }
  expect(generateOrientations(product).filter((item) => keepsLongestEdgeHorizontal(item, product)).map((item) => item.id))
    .toEqual(['LWH+', 'WLH+'])
})
```

- [x] **Step 2: Run the orientation test to verify it fails**

Run: `npx vitest run src/modules/shell/tests/orientations.test.ts`

Expected: FAIL because `verticalProductAxis` and `keepsLongestEdgeHorizontal` do not exist.

- [x] **Step 3: Add the minimal type and eligibility implementation**

```ts
export type ProductDimensionAxis = 'length' | 'width' | 'height'

export type Orientation = {
  // existing fields
  verticalProductAxis: ProductDimensionAxis
}

export function keepsLongestEdgeHorizontal(orientation: Orientation, product: ProductInput) {
  const largest = Math.max(product.length, product.width, product.height)
  return product[orientation.verticalProductAxis] < largest
}
```

Attach `height`, `width`, `height`, `length`, `width`, `length` to LWH+, LHW+, WLH+, WHL+, HLW+, HWL+ respectively.

- [x] **Step 4: Run the orientation test to verify it passes**

Run: `npx vitest run src/modules/shell/tests/orientations.test.ts`

Expected: PASS.

### Task 2: Prune forbidden orientations before candidate search

**Files:**
- Modify: `src/modules/shell/domain/types.ts`
- Modify: `src/modules/shell/engine/search.ts`
- Test: `src/modules/shell/tests/search.test.ts`

- [x] **Step 1: Write the failing search tests**

```ts
it('never searches an MIA candidate with original length on carton Z', () => {
  const result = calculatePacking({ ...request, specifiedQuantity: 1 })
  expect(result.otherCandidates.some((candidate) => ['WHL+', 'HWL+'].includes(candidate.orientation.id))).toBe(false)
  expect(result.otherCandidates.every((candidate) => candidate.constraintResults.longestEdgeHorizontal)).toBe(true)
})

it('retains the allowed six-piece LWH benchmark candidate', () => {
  const candidate = calculatePacking({ ...request, specifiedQuantity: 6 }).otherCandidates.find((item) =>
    item.orientation.id === 'LWH+' && item.grid.columns === 1 && item.grid.rows === 2 && item.grid.layers === 3)
  expect(candidate?.innerDimensions).toEqual({ length: 1095, width: 1126.2, height: 940.4 })
})

it('reports no candidate when all three product dimensions are tied for longest', () => {
  const result = calculatePacking({ ...request, product: { id: 'cube', length: 300, width: 300, height: 300 }, specifiedQuantity: 1 })
  expect(result.otherCandidates).toHaveLength(0)
  expect(result.rejectedSummary.join(' ')).toContain('最长边必须水平摆放')
})
```

- [x] **Step 2: Run the search test to verify it fails**

Run: `npx vitest run src/modules/shell/tests/search.test.ts`

Expected: FAIL because WHL+/HWL+ candidates are currently returned and the new constraint field is absent.

- [x] **Step 3: Add pre-enumeration pruning and audit text**

```ts
const orientations = generateOrientations(request.product)
const allowedOrientations = orientations.filter((orientation) => keepsLongestEdgeHorizontal(orientation, request.product))
if (allowedOrientations.length !== orientations.length) {
  rejected.add(`最长边必须水平摆放，已排除 ${orientations.length - allowedOrientations.length} 个朝向。`)
}
outer: for (const orientation of allowedOrientations) {
  // existing grid search body
}
```

Add `longestEdgeHorizontal: true` to each candidate's `constraintResults`, and add the property to `ConstraintResults`.

- [x] **Step 4: Run the search test to verify it passes**

Run: `npx vitest run src/modules/shell/tests/search.test.ts`

Expected: PASS.

### Task 3: Surface the fixed rule consistently in results, reports and CSV

**Files:**
- Modify: `src/modules/shell/components/Recommendation.tsx`
- Modify: `src/modules/shell/components/PrintableReport.tsx`
- Modify: `src/modules/shell/components/ExportActions.tsx`
- Test: `src/modules/shell/tests/visualization.test.tsx`

- [x] **Step 1: Write the failing presentation test**

```tsx
it('prints the longest-edge-horizontal hard constraint', () => {
  const report = within(render(<PrintableReport result={result} candidate={candidate} />).container)
  expect(report.getByText(/最长边水平摆放：通过/)).toBeInTheDocument()
})
```

- [x] **Step 2: Run the visualization test to verify it fails**

Run: `npx vitest run src/modules/shell/tests/visualization.test.tsx`

Expected: FAIL because no report text describes the constraint.

- [x] **Step 3: Add the shared status text**

```tsx
<li>产品最长边水平摆放：{candidate.constraintResults.longestEdgeHorizontal ? '通过' : '未通过'}</li>
```

In the printable report, add `最长边水平摆放：{statusText(candidate.constraintResults.longestEdgeHorizontal)}` to the existing constraint-status row.

Add a `最长边水平摆放` CSV heading and output `通过` when `item.constraintResults.longestEdgeHorizontal` is true, otherwise `未通过`.

- [x] **Step 4: Run the visualization test to verify it passes**

Run: `npx vitest run src/modules/shell/tests/visualization.test.tsx`

Expected: PASS.

### Task 4: Run full regression verification

**Files:**
- No code changes.

- [x] **Step 1: Run the unit and component suite**

Run: `npm run test:run`

Expected: all Vitest files and tests pass.

- [x] **Step 2: Build the production bundle**

Run: `npm run build`

Expected: TypeScript and Vite build complete successfully.

- [x] **Step 3: Run browser regression tests**

Run: `npm run test:e2e`

Expected: all Playwright tests pass, including candidate generation and current-plan visualization.

## Self-review

- Spec coverage: Tasks 1–2 enforce and audit the hard rule; Task 3 makes it visible in result/report; Task 4 verifies all affected paths.
- Placeholder scan: no TODO/TBD or unspecified implementation steps remain.
- Type consistency: `verticalProductAxis`, `keepsLongestEdgeHorizontal`, and `longestEdgeHorizontal` are defined before their later use.
