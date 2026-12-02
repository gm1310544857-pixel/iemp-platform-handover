# 壳体纸箱包装 Web 应用实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建可本地运行、可测试、可导出的壳体纸箱包装 Web 应用，使用真实排布坐标驱动计算、三维和图纸。

**Architecture:** `modules/shell/domain` 定义稳定数据模型；`modules/shell/engine` 从输入确定性生成产品坐标、约束和排序；React 组件只消费 `PackingResult`。三维、正交 SVG 和报告均从同一 `placements` 读取，避免展示与计算脱节。

**Tech Stack:** React 18、TypeScript、Vite、Three.js、React Three Fiber、Vitest、React Testing Library、Playwright。

---

### Task 1: 初始化可构建的前端工程与测试基础

**Files:**
- Create: `F:\Codex Project\包装方案设计\fuel-tank-shell-web\package.json`
- Create: `F:\Codex Project\包装方案设计\fuel-tank-shell-web\vite.config.ts`
- Create: `F:\Codex Project\包装方案设计\fuel-tank-shell-web\tsconfig.json`
- Create: `F:\Codex Project\包装方案设计\fuel-tank-shell-web\src\main.tsx`
- Create: `F:\Codex Project\包装方案设计\fuel-tank-shell-web\src\test\setup.ts`

- [ ] **Step 1: 写失败的测试入口文件**

```ts
import { describe, expect, it } from 'vitest'

describe('shell carton web app', () => {
  it('runs the test harness', () => expect(true).toBe(true))
})
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npm test -- --run`

Expected: FAIL，原因是 `package.json` 和 Vitest 配置不存在。

- [ ] **Step 3: 建立 Vite、TypeScript、Vitest 与 Playwright 脚本**

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "test": "vitest",
    "test:run": "vitest run",
    "test:e2e": "playwright test"
  }
}
```

- [ ] **Step 4: 验证基础工程**

Run: `npm install; npm run test:run; npm run build`

Expected: 单元测试通过，生产构建退出码为 0。

### Task 2: 定义领域模型、默认参数和朝向生成

**Files:**
- Create: `src/modules/shell/domain/types.ts`
- Create: `src/modules/shell/domain/defaults.ts`
- Create: `src/modules/shell/engine/orientations.ts`
- Create: `src/modules/shell/tests/orientations.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('keeps six directional identifiers while reusing duplicate geometries', () => {
  const orientations = generateOrientations({ length: 100, width: 100, height: 50 })
  expect(orientations).toHaveLength(6)
  expect(new Set(orientations.map(item => item.id)).size).toBe(6)
  expect(new Set(orientations.map(item => item.geometryKey)).size).toBe(3)
})
```

- [ ] **Step 2: 运行并确认失败**

Run: `npm run test:run -- orientations.test.ts`

Expected: FAIL，`generateOrientations` 未定义。

- [ ] **Step 3: 实现类型和朝向**

```ts
export type Orientation = {
  id: 'LWH+' | 'LHW+' | 'WLH+' | 'WHL+' | 'HLW+' | 'HWL+'
  sizeX: number; sizeY: number; sizeZ: number
  geometryKey: string
  forwardAxis: 'x' | 'y' | 'z'
}

export const generateOrientations = (p: ProductInput): Orientation[] =>
  permutations(p.length, p.width, p.height).map((values, index) => ({
    id: ORIENTATION_IDS[index], sizeX: values[0], sizeY: values[1], sizeZ: values[2],
    geometryKey: values.join('×'), forwardAxis: FORWARD_AXES[index],
  }))
```

- [ ] **Step 4: 验证朝向测试**

Run: `npm run test:run -- orientations.test.ts`

Expected: PASS；完整方向 id 不会因尺寸相同而丢失。

### Task 3: 实现真实坐标排布、间隙和下层支撑检查

**Files:**
- Create: `src/modules/shell/engine/layout.ts`
- Create: `src/modules/shell/engine/support.ts`
- Create: `src/modules/shell/tests/layout.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('creates exactly five placements without a virtual sixth item', () => {
  const layout = createGridLayout(orientation, 5, { columns: 2, rows: 2, layers: 2 }, gaps)
  expect(layout.placements).toHaveLength(5)
  expect(layout.placements.map(p => p.productIndex)).toEqual([1, 2, 3, 4, 5])
})

it('uses carton coordinates after product rotation', () => {
  const layout = createGridLayout(rotatedOrientation, 2, { columns: 2, rows: 1, layers: 1 }, gaps)
  expect(layout.placements[1].positionX - layout.placements[0].positionX)
    .toBeCloseTo(rotatedOrientation.sizeX + gaps.gapX)
})

it('flags an unsupported upper placement', () => {
  expect(checkLayerSupport([lowerPlacement], [offsetUpperPlacement]).needsInterlayerSupport).toBe(true)
})
```

- [ ] **Step 2: 确认测试失败**

Run: `npm run test:run -- layout.test.ts`

Expected: FAIL，排布和支撑函数尚不存在。

- [ ] **Step 3: 实现从真实坐标推导尺寸**

```ts
export const createGridLayout = (orientation, quantity, grid, gaps): Layout => {
  const placements = Array.from({ length: quantity }, (_, index) => placementForIndex(index, orientation, grid, gaps))
  return { placements, usedDimensions: boundsOf(placements), layerCount: 1 + Math.max(...placements.map(p => p.layerIndex)) }
}
```

`placementForIndex` 依次填充 X 列、Y 行、Z 层；每件坐标均使用朝向后的 `sizeX/sizeY/sizeZ` 与纸箱坐标间隙。`checkLayerSupport` 逐个计算上层投影与下层投影交集，未覆盖时返回 `needsInterlayerSupport`。

- [ ] **Step 4: 验证排布测试**

Run: `npm run test:run -- layout.test.ts`

Expected: PASS；5 件精确、间隙正确、支撑标识正确。

### Task 4: 实现候选搜索、硬约束、去重和稳定评价

**Files:**
- Create: `src/modules/shell/engine/search.ts`
- Create: `src/modules/shell/engine/constraints.ts`
- Create: `src/modules/shell/engine/evaluation.ts`
- Create: `src/modules/shell/tests/search.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('generates the stated two-piece reference candidate', () => {
  const result = calculatePacking(referenceTwoPieceRequest)
  expect(result.otherCandidates).toContainEqual(expect.objectContaining({
    innerDimensions: { length: 1095, width: 643.6, height: 598.1 },
    outerDimensions: { length: 1110, width: 658.6, height: 628.1 },
  }))
})

it('rejects outer long and short sides at their strict limits', () => {
  expect(checkConstraints(equal2000Long).isFeasible).toBe(false)
  expect(checkConstraints(equal1200Short).isFeasible).toBe(false)
})

it('does not merge same-size cartons with different placements', () => {
  expect(deduplicateCandidates([differentLayoutA, differentLayoutB])).toHaveLength(2)
})

it('never returns NaN and keeps ordering stable when metrics tie', () => {
  const first = rankCandidates(tiedCandidates).map(x => x.id)
  const second = rankCandidates(tiedCandidates).map(x => x.id)
  expect(first).toEqual(second); expect(first.every(id => id.length > 0)).toBe(true)
})
```

- [ ] **Step 2: 确认测试失败**

Run: `npm run test:run -- search.test.ts`

Expected: FAIL，搜索和评价函数不存在。

- [ ] **Step 3: 实现计算引擎**

`calculatePacking` 根据外部约束推导最大列/行/层，只枚举可容纳的网格；指定模式固定真实件数，自动模式在上限内枚举数量。每个候选执行内外尺寸、严格约束、支撑、利用率、单件外部体积、产品总净重和工程警示计算。

```ts
const normalized = (value: number, min: number, max: number) => max === min ? 1 : (value - min) / (max - min)
const candidateKey = (item: PackingCandidate) => JSON.stringify({
  quantity: item.quantity, orientation: item.orientation.id, placements: item.placements,
  layerCount: item.layerCount, inner: item.innerDimensions, outer: item.outerDimensions, gaps: item.gaps,
})
```

搜索遇到 `searchBudget` 时返回 `searchComplete: false`、已搜索数、可行数和限制原因；不完整时推荐原因使用“已搜索范围内”。

- [ ] **Step 4: 验证搜索与边界**

Run: `npm run test:run -- search.test.ts`

Expected: PASS；原始案例、非满矩阵、边界、去重、稳定评分和截断说明均通过。

### Task 5: 构建输入、推荐、对比与导出界面

**Files:**
- Create: `src/App.tsx`
- Create: `src/modules/shell/components/PackingForm.tsx`
- Create: `src/modules/shell/components/Recommendation.tsx`
- Create: `src/modules/shell/components/CandidateTable.tsx`
- Create: `src/modules/shell/components/ExportActions.tsx`
- Create: `src/modules/shell/components/ShellPackagingPage.tsx`
- Create: `src/modules/shell/tests/page.test.tsx`

- [ ] **Step 1: 写失败交互测试**

```tsx
it('calculates a specified five-piece plan and switches selected candidate', async () => {
  render(<ShellPackagingPage />)
  await userEvent.click(screen.getByLabelText('指定装箱数量'))
  await userEvent.clear(screen.getByLabelText('指定件数'))
  await userEvent.type(screen.getByLabelText('指定件数'), '5')
  await userEvent.click(screen.getByRole('button', { name: '生成包装方案' }))
  expect(await screen.findByText('5 件')).toBeInTheDocument()
})
```

- [ ] **Step 2: 确认失败**

Run: `npm run test:run -- page.test.tsx`

Expected: FAIL，页面组件不存在。

- [ ] **Step 3: 实现页面**

页面为左侧输入、右侧结果：模式 A 显示指定数量，模式 B 隐藏它；点击生成时调用 `calculatePacking`，保留输入快照，自动选中推荐候选。页面展示几何可行/工程待验证、支撑、重量、尺寸与操作提示；无可行方案与截断均给出原因。

`ExportActions` 生成方案 JSON、候选 CSV 和打印报告路由，导出数据来自当前 `PackingResult`，不自行重算。

- [ ] **Step 4: 验证界面测试**

Run: `npm run test:run -- page.test.tsx`

Expected: PASS。

### Task 6: 以同一 placements 实现三维、SVG 正交图和打印报告

**Files:**
- Create: `src/modules/shell/visualization/PackingScene.tsx`
- Create: `src/modules/shell/visualization/OrthographicViews.tsx`
- Create: `src/modules/shell/components/PrintableReport.tsx`
- Create: `src/modules/shell/tests/visualization.test.tsx`

- [ ] **Step 1: 写失败测试**

```tsx
it('renders one 3D product mesh and one SVG rectangle per placement', () => {
  const candidate = fivePieceCandidate()
  render(<><PackingScene candidate={candidate} /><OrthographicViews candidate={candidate} /></>)
  expect(screen.getAllByTestId('product-placement')).toHaveLength(5)
  expect(screen.getAllByTestId('top-view-product')).toHaveLength(5)
})
```

- [ ] **Step 2: 确认失败**

Run: `npm run test:run -- visualization.test.tsx`

Expected: FAIL，组件不存在。

- [ ] **Step 3: 实现可视化和报告**

`PackingScene` 的半透明纸箱、每件 Box、序号和方向箭头均从 `candidate.placements` / `candidate.orientation` 生成；提供重置、俯/正/侧、缩放和显示纸箱操作。`OrthographicViews` 使用同一 placements 绘制 SVG。`PrintableReport` 使用 SVG 图、输入快照、坐标和检查，不依赖三维截图。

- [ ] **Step 4: 验证可视化测试**

Run: `npm run test:run -- visualization.test.tsx`

Expected: PASS；产品数量与坐标数据一致。

### Task 7: 端到端验证、说明文档和构建验收

**Files:**
- Create: `playwright.config.ts`
- Create: `e2e/shell-carton.spec.ts`
- Create: `README.md`
- Create: `docs/algorithm.md`

- [ ] **Step 1: 写 Playwright 主流程**

```ts
test('user creates, compares and exports a shell carton plan', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('指定装箱数量').check()
  await page.getByLabel('指定件数').fill('5')
  await page.getByRole('button', { name: '生成包装方案' }).click()
  await expect(page.getByText('产品以外包络长方体表示')).toBeVisible()
  await expect(page.getByTestId('product-placement')).toHaveCount(5)
  await expect(page.getByRole('button', { name: '导出 JSON' })).toBeEnabled()
})
```

- [ ] **Step 2: 运行并验证主流程**

Run: `npm run test:e2e`

Expected: PASS。

- [ ] **Step 3: 写入运行和算法文档**

README 写明 `npm install`、`npm run dev`、`npm run test:run`、`npm run build` 与导出方式；算法文档明确网格模型、约束、支撑检查、搜索截断和工程边界。

- [ ] **Step 4: 完整验收**

Run: `npm run test:run; npm run build; npm run test:e2e`

Expected: 全部测试、生产构建和主要交互测试通过。
