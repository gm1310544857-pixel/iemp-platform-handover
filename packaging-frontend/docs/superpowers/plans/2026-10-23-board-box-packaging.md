# 围板箱包装设计模块 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在第三个模块入口交付可计算、可比较、可导出和可视化的燃油箱围板箱包装设计。

**Architecture:** 新增完全独立的 `modules/board-box` 垂直模块。纯计算引擎接收产品、规则和 8 种固定规格，输出唯一的候选对象；页面、SVG、R3F 和导出只消费该候选对象，确保数量、坐标、隔板与 BOM 同步。仅 `App.tsx` 注册第三入口，既有壳体/总成计算和三维组件不修改。

**Tech Stack:** React 18、TypeScript、Vitest/Testing Library、Playwright、React Three Fiber、Three.js、Vite。

---

## 文件结构

- 新建 `src/modules/board-box/domain/types.ts`：围板规格、规则、请求、候选、隔板、BOM 与三态约束接口。
- 新建 `src/modules/board-box/domain/config.ts`：八种固定规格和 KO11 演示请求；未实测规格的结构预留在此配置。
- 新建 `src/modules/board-box/engine/calculateBoardBox.ts`：校验、净尺寸、排布、高度、隔板、约束和推荐排序。
- 新建 `src/modules/board-box/components/*`：输入、结果、候选表、导出、模块页面。
- 新建 `src/modules/board-box/visualization/*`：计算结果驱动的 SVG 与独立 R3F 组件。
- 新建 `src/modules/board-box/tests/*`、`e2e/board-box.spec.ts`：计算、界面和端到端回归。
- 修改 `src/App.tsx`、`src/styles.css`：仅注册入口与新增模块样式。

### Task 1: 建立围板箱领域模型与固定规格库

**Files:**
- Create: `src/modules/board-box/domain/types.ts`
- Create: `src/modules/board-box/domain/config.ts`
- Test: `src/modules/board-box/tests/config.test.ts`

- [ ] **Step 1: 写出会失败的规格库测试**

```ts
import { describe, expect, it } from 'vitest'
import { boardBoxCatalog, ko11DemoRequest } from '../domain/config'

describe('board-box catalog', () => {
  it('loads eight fixed external-footprint standards', () => {
    expect(boardBoxCatalog.map(({ id }) => id)).toEqual(['WB-01','WB-02','WB-03','WB-04','WB-05','WB-06','WB-07','WB-08'])
    expect(boardBoxCatalog.find(({ id }) => id === 'WB-05')?.innerSize).toEqual({ length: 1290, width: 1090 })
    expect(boardBoxCatalog.find(({ id }) => id === 'WB-01')?.innerSizeSource).toBe('estimated')
  })
  it('keeps KO11 demonstration parameters out of product defaults', () => {
    expect(ko11DemoRequest.product).toMatchObject({ length: 976, width: 525, height: 426 })
    expect(ko11DemoRequest.rules.heightIncrement).toBe(50)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:run -- src/modules/board-box/tests/config.test.ts`

Expected: FAIL，模块路径不存在。

- [ ] **Step 3: 定义模型和配置，且不把结构预留写进引擎**

```ts
export type CheckState = 'pass' | 'fail' | 'pending'
export type Size2D = { length: number; width: number }
export type Product = { length: number; width: number; height: number; weight?: number }
export type BoardBoxStandard = {
  id: string; historyType: string; outer: Size2D; innerSize?: Size2D
  innerSizeSource: 'measured' | 'estimated'; baseHeight: number; lidHeightDelta: number
  minOuterHeight: number; maxOuterHeight: number; heightIncrement?: number
  maxPayloadKg?: number; maxLayers: number; active: boolean
}
export type BoardBoxRules = {
  edgeLength: number; edgeWidth: number; gapLength: number; gapWidth: number
  estimatedReserveLeft: number; estimatedReserveRight: number; estimatedReserveFront: number; estimatedReserveBack: number
  bottomSupport: number; interlayerModule: number; topCushion: number; topClearance: number
  heightIncrement?: number; searchLayerLimit: number; horizontalBoardGap: number
  horizontalBoardThickness?: number; horizontalBoardMaterial?: string
  verticalEnabled: boolean; verticalInstallationGap: number; verticalExtraHeight: number
  verticalBoardThickness?: number; verticalBoardMaterial?: string; interlayerApproved: boolean
}
const defaultSpec = { baseHeight: 120, lidHeightDelta: 30, minOuterHeight: 400, maxOuterHeight: 1400, heightIncrement: 50, maxLayers: 3, active: true } as const
export const boardBoxCatalog: BoardBoxStandard[] = [
  { id: 'WB-01', historyType: 'CS8', outer: { length: 1200, width: 800 }, innerSizeSource: 'estimated', ...defaultSpec },
  { id: 'WB-02', historyType: 'CS10', outer: { length: 1180, width: 980 }, innerSizeSource: 'estimated', ...defaultSpec },
  { id: 'WB-03', historyType: 'C12', outer: { length: 1220, width: 1140 }, innerSizeSource: 'estimated', ...defaultSpec },
  { id: 'WB-04', historyType: 'C13', outer: { length: 1350, width: 1140 }, innerSizeSource: 'estimated', ...defaultSpec },
  { id: 'WB-05', historyType: 'C13', outer: { length: 1350, width: 1150 }, innerSize: { length: 1290, width: 1090 }, innerSizeSource: 'measured', ...defaultSpec },
  { id: 'WB-06', historyType: 'C15', outer: { length: 1460, width: 1140 }, innerSizeSource: 'estimated', ...defaultSpec },
  { id: 'WB-07', historyType: 'C15', outer: { length: 1470, width: 1140 }, innerSizeSource: 'estimated', ...defaultSpec },
  { id: 'WB-08', historyType: 'C16', outer: { length: 1610, width: 1140 }, innerSizeSource: 'estimated', ...defaultSpec },
]
export const ko11DemoRequest = { product: { length: 976, width: 525, height: 426 }, rules: { edgeLength: 20, edgeWidth: 20, gapLength: 20, gapWidth: 20, estimatedReserveLeft: 30, estimatedReserveRight: 30, estimatedReserveFront: 30, estimatedReserveBack: 30, bottomSupport: 20, interlayerModule: 30, topCushion: 20, topClearance: 10, heightIncrement: 50, searchLayerLimit: 3, horizontalBoardGap: 5, verticalEnabled: true, verticalInstallationGap: 5, verticalExtraHeight: 0, interlayerApproved: false } }
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm run test:run -- src/modules/board-box/tests/config.test.ts`

Expected: PASS，两个断言通过。

### Task 2: 用测试驱动独立计算引擎

**Files:**
- Create: `src/modules/board-box/engine/calculateBoardBox.ts`
- Create: `src/modules/board-box/tests/calculateBoardBox.test.ts`

- [ ] **Step 1: 编写 KO11、高度、指定数量与未知参数的失败测试**

```ts
it('returns KO11 two-layer 90 degree candidate with the specified board results', () => {
  const result = calculateBoardBox({ ...ko11DemoRequest, mode: 'specified', specifiedQuantity: 4 })
  const candidate = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90 && item.layers === 2)
  expect(candidate).toMatchObject({ quantity: 4, perLayer: 2, theoreticalOuterHeight: 1082, recommendedOuterHeight: 1100 })
  expect(candidate?.horizontalBoard).toMatchObject({ length: 1280, width: 1080, quantity: 1 })
  expect(candidate?.verticalBoards.find(({ type }) => type === 'A')?.quantity).toBe(2)
})
it('keeps geometry valid but marks load pending when weight is absent', () => {
  const result = calculateBoardBox({ ...ko11DemoRequest, product: { length: 976, width: 525, height: 426 }, mode: 'automatic' })
  expect(result.recommended?.checks.find(({ key }) => key === 'payload')?.state).toBe('pending')
})
it('rejects vertical partitions when their thickness exceeds usable product gap', () => {
  const result = calculateBoardBox({ ...ko11DemoRequest, rules: { ...ko11DemoRequest.rules, verticalBoardThickness: 25 } })
  expect(result.rejectedReasons.join('')).toContain('竖向隔板')
})
```

- [ ] **Step 2: 运行失败测试**

Run: `npm run test:run -- src/modules/board-box/tests/calculateBoardBox.test.ts`

Expected: FAIL，`calculateBoardBox` 未导出。

- [ ] **Step 3: 最小实现每个结果均从同一候选对象产生**

```ts
const count = (space: number, edge: number, gap: number, size: number) => Math.floor((space - 2 * edge + gap) / (size + gap))
const ceilIncrement = (value: number, increment?: number) => increment ? Math.ceil(value / increment) * increment : value
const outerHeight = (standard: BoardBoxStandard, productHeight: number, layers: number, rules: BoardBoxRules) =>
  standard.baseHeight + rules.bottomSupport + layers * productHeight + (layers - 1) * rules.interlayerModule + rules.topCushion + rules.topClearance + standard.lidHeightDelta

export function calculateBoardBox(request: BoardBoxRequest): BoardBoxResult {
  const validationErrors = validateBoardBoxRequest(request)
  if (validationErrors.length) return { inputSnapshot: request, validationErrors, candidates: [], rejectedReasons: [] }
  const evaluated = boardBoxCatalog.filter(({ active }) => active).flatMap((standard) => [0, 90].flatMap((orientation) => enumerateCandidates(standard, orientation as 0 | 90, request)))
  const candidates = evaluated.filter(({ hardFailure }) => !hardFailure).sort(compareCandidates)
  return { inputSnapshot: request, validationErrors: [], candidates, recommended: candidates[0], rejectedReasons: evaluated.filter(({ hardFailure }) => hardFailure).map(({ hardFailure }) => hardFailure!) }
}
```

- [ ] **Step 4: 增加显式边界断言后运行通过**

Run: `npm run test:run -- src/modules/board-box/tests/calculateBoardBox.test.ts`

Expected: PASS，涵盖 0°/90°、自动/指定数量、自动/手动高度、水平/竖向隔板、重量缺失和估算内尺寸。

### Task 3: 注册第三入口并完成输入与候选/结果页面

**Files:**
- Create: `src/modules/board-box/components/BoardBoxForm.tsx`
- Create: `src/modules/board-box/components/BoardBoxCandidateTable.tsx`
- Create: `src/modules/board-box/components/BoardBoxRecommendation.tsx`
- Create: `src/modules/board-box/components/BoardBoxPackagingPage.tsx`
- Modify: `src/App.tsx`
- Modify: `src/styles.css`
- Test: `src/modules/board-box/tests/BoardBoxPackagingPage.test.tsx`

- [ ] **Step 1: 编写第三入口、KO11、指定数量和待验证状态的失败页面测试**

```tsx
it('opens the third module and renders the KO11 four-piece board-box result', async () => {
  const user = userEvent.setup(); render(<App />)
  await user.click(screen.getByRole('button', { name: '围板箱包装' }))
  await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
  await user.click(screen.getByLabelText('指定装箱数量'))
  await user.clear(screen.getByLabelText('指定件数')); await user.type(screen.getByLabelText('指定件数'), '4')
  await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))
  expect(await screen.findByText('WB-05')).toBeInTheDocument()
  expect(screen.getByText('1100 mm')).toBeInTheDocument()
  expect(screen.getByText('几何预选，工程待验证')).toBeInTheDocument()
})
```

- [ ] **Step 2: 运行失败页面测试**

Run: `npm run test:run -- src/modules/board-box/tests/BoardBoxPackagingPage.test.tsx`

Expected: FAIL，第三入口不存在。

- [ ] **Step 3: 实现只含四项基础输入的页面与选择同步**

```tsx
export function BoardBoxPackagingPage({ onSelectShell, onSelectAssembly }: Props) {
  const [request, setRequest] = useState(defaultBoardBoxRequest)
  const [result, setResult] = useState<BoardBoxResult>()
  const [selected, setSelected] = useState<BoardBoxCandidate>()
  const generate = () => { const next = calculateBoardBox(request); setResult(next); setSelected(next.recommended) }
  return <main className="shell-page"><header className="app-header"><nav>
    <button className="module-button" onClick={onSelectShell}>壳体纸箱包装</button>
    <button className="module-button" onClick={onSelectAssembly}>总成纸箱包装</button>
    <button className="module-button active-module" aria-current="page">围板箱包装</button>
  </nav></header><div className="workspace"><aside className="input-panel"><BoardBoxForm request={request} onChange={setRequest} onGenerate={generate}/></aside><section className="result-panel"><BoardBoxRecommendation candidate={selected}/><BoardBoxCandidateTable candidates={result?.candidates ?? []} selectedId={selected?.id} onSelect={setSelected}/></section></div></main>
}
```

- [ ] **Step 4: 运行页面测试确认通过**

Run: `npm run test:run -- src/modules/board-box/tests/BoardBoxPackagingPage.test.tsx`

Expected: PASS，基础输入不包含隔板位置、候选选择会同步推荐结果。

### Task 4: 实现二维结构图与独立三维围板箱视图

**Files:**
- Create: `src/modules/board-box/visualization/BoardBoxViews.tsx`
- Create: `src/modules/board-box/visualization/BoardBoxScene.tsx`
- Create: `src/modules/board-box/tests/visualization.test.tsx`
- Modify: `src/modules/board-box/components/BoardBoxPackagingPage.tsx`

- [ ] **Step 1: 编写同一 candidate 驱动四张图的失败测试**

```tsx
it('uses candidate placements and board quantities in both SVG and R3F fallbacks', () => {
  render(<BoardBoxVisualizations candidate={ko11Candidate} />)
  expect(screen.getAllByTestId('board-box-top-product')).toHaveLength(4)
  expect(screen.getAllByTestId('board-box-horizontal-board')).toHaveLength(1)
  expect(screen.getAllByTestId('board-box-vertical-board')).toHaveLength(2)
  expect(screen.getByTestId('board-box-side-view')).toHaveTextContent('1100')
})
```

- [ ] **Step 2: 运行失败测试**

Run: `npm run test:run -- src/modules/board-box/tests/visualization.test.tsx`

Expected: FAIL，组件不存在。

- [ ] **Step 3: 实现从 `candidate.placements`、`horizontalBoard` 与 `verticalBoards` 直接绘图的组件**

```tsx
export function BoardBoxViews({ candidate }: { candidate: BoardBoxCandidate }) {
  return <section aria-label="围板箱二维图"><TopPlan candidate={candidate}/><LayerSideView candidate={candidate}/><BoardDimensionViews candidate={candidate}/></section>
}
export function BoardBoxScene({ candidate }: { candidate: BoardBoxCandidate }) {
  // Independent Canvas: base, four panels, lid, simplified tank envelopes and boards.
  // Camera drag/wheel handlers must be local to this module; do not import PackingScene.
  return <section aria-label="围板箱三维示意"><Canvas>{/* meshes map exactly from candidate data */}</Canvas></section>
}
```

- [ ] **Step 4: 运行测试确认图形同步**

Run: `npm run test:run -- src/modules/board-box/tests/visualization.test.tsx`

Expected: PASS，层数变化更新侧视图，禁用竖向隔板后图中数量为零。

### Task 5: 实现 BOM、三态约束与导出

**Files:**
- Create: `src/modules/board-box/components/BoardBoxExportActions.tsx`
- Modify: `src/modules/board-box/components/BoardBoxRecommendation.tsx`
- Modify: `src/modules/board-box/components/BoardBoxPackagingPage.tsx`
- Test: `src/modules/board-box/tests/export.test.tsx`

- [ ] **Step 1: 编写 BOM 与下载内容失败测试**

```tsx
it('exports current selection and lists only its calculated boards in BOM', async () => {
  const user = userEvent.setup(); const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  render(<BoardBoxExportActions result={ko11Result} candidate={ko11Candidate}/>)
  await user.click(screen.getByRole('button', { name: '导出围板箱 JSON' }))
  expect(download).toHaveBeenCalled()
  expect(screen.getByText('水平隔板')).toHaveTextContent('1')
  expect(screen.getByText('竖向隔板')).toHaveTextContent('2')
})
```

- [ ] **Step 2: 运行失败测试**

Run: `npm run test:run -- src/modules/board-box/tests/export.test.tsx`

Expected: FAIL，导出组件不存在。

- [ ] **Step 3: 导出当前候选的 JSON、CSV 和 SVG，并显示完整 BOM/约束**

```ts
const report = { input: result.inputSnapshot, standard: candidate.standard, dimensions: candidate.dimensions, layout: candidate.placements, boards: { horizontal: candidate.horizontalBoard, vertical: candidate.verticalBoards }, bom: candidate.bom, checks: candidate.checks, warnings: candidate.warnings }
download(`${candidate.id}-围板箱方案.json`, JSON.stringify(report, null, 2), 'application/json;charset=utf-8')
download(`${candidate.id}-围板箱参数.csv`, toCsv(result.candidates), 'text/csv;charset=utf-8')
download(`${candidate.id}-围板箱示意.svg`, serializeSvg(), 'image/svg+xml;charset=utf-8')
```

- [ ] **Step 4: 运行导出测试确认通过**

Run: `npm run test:run -- src/modules/board-box/tests/export.test.tsx`

Expected: PASS，导出字段、BOM 和当前界面候选一致。

### Task 6: 执行完整回归与浏览器验收

**Files:**
- Create: `e2e/board-box.spec.ts`
- Modify: `README.md`

- [ ] **Step 1: 写出 KO11 浏览器回归用例**

```ts
test('user generates the KO11 board-box plan from the third module', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '围板箱包装' }).click()
  await page.getByRole('button', { name: '载入 KO11 演示参数' }).click()
  await page.getByRole('button', { name: '生成围板箱方案' }).click()
  await expect(page.getByText('WB-05')).toBeVisible()
  await expect(page.getByText('几何预选，工程待验证')).toBeVisible()
  await expect(page.locator('[data-testid="board-box-top-product"]:visible')).toHaveCount(4)
  await expect(page.getByRole('button', { name: '导出围板箱 JSON' })).toBeEnabled()
})
```

- [ ] **Step 2: 运行新端到端测试确认失败后再实现其缺口**

Run: `npm run test:e2e -- e2e/board-box.spec.ts`

Expected: 首次 FAIL；修复后 PASS。

- [ ] **Step 3: 更新 README 的第三模块使用方法与工程边界**

```md
3. 选择“围板箱包装”，输入产品尺寸或载入 KO11 演示参数；在高级设置中选择指定数量、手动高度、隔板与规则参数。
4. 所有围板箱结果均为几何预选；估算内尺寸、未知材料/厚度、承载和 KO11 特殊防护项必须在工程验证后才能定版。
```

- [ ] **Step 4: 运行最终验证**

Run: `npm run test:run; npm run build; npm run test:e2e`

Expected: 三个命令均以 exit code 0 结束；壳体与总成测试仍通过。

## 提交说明

当前工作目录未初始化 Git。每个任务完成后先运行 `git rev-parse --show-toplevel`；只有该命令成功时才执行 `git add <changed files>` 和 `git commit -m "feat: add board-box packaging"`。不要初始化仓库、不要创建独立演示项目。

## 自检

- 规格、计算、候选推荐、手动/自动高度、两类隔板、BOM、约束、二维/三维和三种导出均有对应任务。
- 所有已使用的类型名和函数名在 Task 1 或 Task 2 中定义；页面只消费计算候选，避免图表/BOM 分叉。
- 未留待补内容；缺失工程参数仅用明确的 `pending` 状态表达，未被伪造为已验证数值。
