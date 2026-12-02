# 壳体纸箱包装 Web V2.0 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有壳体纸箱 Web 应用内，以普通包装人员可理解的界面、材料厚度关联和专业三维/图纸展示完成 V2.0。

**Architecture:** 保留 `engine` 的 placements 搜索为唯一计算源；在 `domain` 新增纸箱材料结构配置和显示派生函数。表单、结果卡、三维、正交图和报告只消费 `PackingRequest/PackingCandidate`，不自行重算几何。

**Tech Stack:** React 18、TypeScript、Vite、React Three Fiber/Three.js、SVG、Vitest、React Testing Library、Playwright。

---

### Task 1: 扩展纸箱材料模型与结构增量派生

**Files:**
- Modify: `src/modules/shell/domain/types.ts`
- Modify: `src/modules/shell/domain/defaults.ts`
- Create: `src/modules/shell/domain/cartonStructure.ts`
- Test: `src/modules/shell/tests/cartonStructure.test.ts`

- [ ] 先写失败测试：自动模式在 7.5 mm 厚度下推导长/宽增量 15 mm，手动模式在改厚度后保持三方向增量不变；高度无可靠结构参数时返回待确认状态。
- [ ] 实现 `deriveCartonStructure(structure)`，返回最终增量、结构匹配状态、解释；自动模式仅用 `2 * boardThickness` 推导长宽，不虚构高度壁厚。
- [ ] 将搜索外尺寸仍计算为 `inner + finalDelta`，不重复加入厚度。
- [ ] 运行 `npm run test:run -- cartonStructure.test.ts`。

### Task 2: 评分权重和用户输入合法性

**Files:**
- Modify: `src/modules/shell/engine/search.ts`
- Create: `src/modules/shell/domain/validation.ts`
- Modify: `src/modules/shell/tests/search.test.ts`
- Create: `src/modules/shell/tests/validation.test.ts`

- [ ] 写失败测试：权重 40/30/30 与 4/3/3 排名等价；全零权重报中文验证错误；正数尺寸、非负间隙、有效整数数量才允许计算。
- [ ] 实现权重规范化并在 `rankCandidates` 使用归一化结果；`calculatePacking` 对无效请求返回无方案和明确拒绝原因。
- [ ] 验证严格长短边和高度等于上限的既有边界测试仍通过。

### Task 3: 重构普通模式输入与高级设置

**Files:**
- Modify: `src/modules/shell/components/PackingForm.tsx`
- Create: `src/modules/shell/components/GapGuide.tsx`
- Modify: `src/styles.css`
- Modify: `src/modules/shell/tests/page.test.tsx`

- [ ] 写失败页面测试：空尺寸提交显示中文错误；点击 MIA 按钮载入案例；普通四周间隙同步四面；高级独立间隙值在普通区切换后不被覆盖；高级区默认收起，权重按百分比显示。
- [ ] 依照五段式布局实现普通字段、材料字段和折叠高级设置；移除普通界面的 X/Y/Z、搜索预算、原始增量术语。
- [ ] 实现结构自动/手动模式、MIA 参考差值提示和无效字段提示，保持可访问 label/aria-label。
- [ ] 加入 `GapGuide` SVG、title/tooltip 与产品间距、箱壁、顶底间隙说明。
- [ ] 运行页面测试。

### Task 4: 推荐区、显示尺寸和候选目标集

**Files:**
- Create: `src/modules/shell/domain/presentation.ts`
- Modify: `src/modules/shell/components/Recommendation.tsx`
- Modify: `src/modules/shell/components/CandidateTable.tsx`
- Modify: `src/modules/shell/components/ShellPackagingPage.tsx`
- Test: `src/modules/shell/tests/presentation.test.ts`

- [ ] 写失败测试：显示长宽始终 `max(X,Y) × min(X,Y) × Z` 而 placements 不变；5 件非满层显示各层真实数量；自动候选集产生综合/最小体积/低箱/单层标签且不伪造候选。
- [ ] 实现 `displayDimensions`、`layerQuantities`、`buildCandidateGoals`；候选点击继续用原对象更新三维、图纸和报告。
- [ ] 把推荐区改成核心状态、内外尺寸双卡、装箱/结构/检查分区和可展开尺寸计算明细。
- [ ] 运行展示和页面测试。

### Task 5: 专业三维纸箱、爆炸/分层和标注控制

**Files:**
- Modify: `src/modules/shell/visualization/PackingScene.tsx`
- Modify: `src/modules/shell/tests/visualization.test.tsx`
- Modify: `src/styles.css`

- [ ] 写失败测试：渲染控制中存在爆炸、分层、编号、箭头、尺寸/间隙开关；选第 n 层只渲染该层产品标记；爆炸偏移不修改 candidate placements。
- [ ] 以纸板厚度且结构匹配时绘制有厚度的浅牛皮纸色侧壁；不匹配时绘制明确内外包络并显示待匹配提示。
- [ ] 以蓝灰产品、深蓝轮廓、柔光、自动适配相机、编号和统一方向箭头升级场景；默认等轴测。
- [ ] 添加真实渲染偏移、实际层数动态选项、控制状态和默认外尺寸/详细尺寸标注。
- [ ] 运行可视化测试和 Playwright 截图检查。

### Task 6: 工程风格正交图与打印报告

**Files:**
- Modify: `src/modules/shell/visualization/OrthographicViews.tsx`
- Modify: `src/modules/shell/components/PrintableReport.tsx`
- Modify: `src/modules/shell/components/ExportActions.tsx`
- Modify: `src/modules/shell/tests/visualization.test.tsx`

- [ ] 写失败测试：图纸读取选中方案 placements、显示内外尺寸和产品数；报告含材料层数/厚度、每层件数、完整间隙、结构增量、指标和验证事项。
- [ ] 实现工程图颜色、尺寸辅助线、尺寸/间隙可见开关和安全留白。
- [ ] 让报告使用稳定 SVG 正交图作为保证输出，记录 V2 材料/结构字段和候选状态；JSON/CSV 同步新增字段。
- [ ] 运行图纸/报告测试。

### Task 7: 全量验收与使用说明

**Files:**
- Modify: `e2e/shell-carton.spec.ts`
- Modify: `README.md`
- Modify: `docs/algorithm.md`

- [ ] 写两条 E2E：指定 4 件的内外尺寸/三维/图纸流程；自动厚度结构、手动增量隔离、候选切换和报告流程。
- [ ] 执行 V2 验收：厚度自动、手动结构、非满层、爆炸偏移、顶间隙增高、长短边/高度边界、报告字段。
- [ ] 更新启动说明、V2 材料模型限制、结构待验证含义及已知边界。
- [ ] 运行 `npm run test:run`、`npm run build`、`npm run test:e2e`。
