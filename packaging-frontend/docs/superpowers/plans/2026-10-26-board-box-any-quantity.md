# 围板箱任意数量候选 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 指定任意正整数数量时生成可解释的多层、双方向围板箱方案，不因临时高度上限静默隐藏。

**Architecture:** 计算引擎区分确认高度上限与临时高度上限；候选表按候选而非规格首条失败原因展示。页面只读取引擎的数量、层数、方向、高度状态。

**Tech Stack:** TypeScript、React、Vitest、Playwright。

---

### Task 1: 任意数量候选与高度状态

**Files:**
- Modify: `src/modules/board-box/domain/types.ts`
- Modify: `src/modules/board-box/domain/config.ts`
- Modify: `src/modules/board-box/engine/calculateBoardBox.ts`
- Test: `src/modules/board-box/tests/calculateBoardBox.test.ts`

- [ ] **Step 1: 写 KO11 6 件失败回归测试**

```ts
it('keeps a six-piece three-layer candidate when its outer height exceeds an unconfirmed limit', () => {
  const result = calculateBoardBox({ ...ko11DemoRequest, selectionMode: 'specified-standard', specifiedQuantity: 6 })
  const candidate = result.candidates.find((item) => item.standard.id === 'WB-08' && item.orientation === 90)
  expect(candidate).toMatchObject({ perLayer: 2, installedLayerCount: 3, quantity: 6, theoreticalOuterHeight: 1538, outerDimensions: { height: 1550 } })
  expect(candidate?.checks.some((item) => item.key === 'outer-height-confirmation' && item.state === 'pending')).toBe(true)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:run -- src/modules/board-box/tests/calculateBoardBox.test.ts`

Expected: FAIL，1550 mm 候选仍被当前临时上限删除。

- [ ] **Step 3: 实现确认/临时高度上限状态**

```ts
const heightCheck = outerHeight > standard.heightRules.maxOuterHeight
  ? standard.heightRules.maxOuterHeightStatus === 'confirmed'
    ? check('outer-height-confirmation', '围板箱外高', 'fail', '超过已确认最大外高。')
    : check('outer-height-confirmation', '围板箱外高', 'pending', `推荐外高 ${outerHeight} mm 超过临时上限，待工程确认。`)
  : check('outer-height-confirmation', '围板箱外高', 'pass')
```

- [ ] **Step 4: 运行引擎测试**

Run: `npm run test:run -- src/modules/board-box/tests/calculateBoardBox.test.ts`

Expected: PASS，6 件候选保留；确认上限超限仍为硬失败。

### Task 2: 候选表的完整摆放解释

**Files:**
- Modify: `src/modules/board-box/components/BoardBoxCandidateTable.tsx`
- Modify: `src/modules/board-box/components/BoardBoxRecommendation.tsx`
- Test: `src/modules/board-box/tests/BoardBoxPackagingPage.test.tsx`

- [ ] **Step 1: 写 6 件候选行与原因失败测试**

```tsx
expect(screen.getByText('90° · 3 层')).toBeInTheDocument()
expect(screen.getByText(/2 × 1 件\/层/)).toBeInTheDocument()
expect(screen.getByText(/1550 mm.*待工程确认/)).toBeInTheDocument()
```

- [ ] **Step 2: 实现候选行字段与主要失败原因**

```tsx
<td>{candidate.orientation}° · {candidate.installedLayerCount} 层</td>
<td>{candidate.grid.lengthCount} × {candidate.grid.widthCount} 件/层</td>
<td>{candidate.quantity} / {candidate.capacity}</td>
<td>{candidate.outerDimensions.height} mm · {candidate.checks.find(({ key }) => key === 'outer-height-confirmation')?.state === 'pending' ? '待工程确认' : '满足'}</td>
```

- [ ] **Step 3: 运行页面与全量验证**

Run: `npm run test:run; npm run build; npm run test:e2e`

Expected: 所有命令 exit code 0；6 件方案不再显示为“1 层容量不足”。
