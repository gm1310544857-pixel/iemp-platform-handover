import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { resultMessages } from './resultMessages'

export type Language = 'zh-CN' | 'en'

const embeddedInPlatform = typeof window !== 'undefined' && window.parent !== window
function initialLanguage(): Language {
  if (embeddedInPlatform) {
    try { return localStorage.getItem('iemp-standard-time-language') === 'en' ? 'en' : 'zh-CN' }
    catch { return 'zh-CN' }
  }
  return 'zh-CN'
}

type LanguageContextValue = {
  language: Language
  toggleLanguage: () => void
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

const translations: Record<string, string> = {
  '燃油箱通用包装方案设计系统': 'Fuel Tank Packaging Design System',
  '包装模块': 'Packaging modules',
  '包装方案设计': 'Packaging Design',
  '包装类型': 'Packaging types',
  '左侧导航': 'Sidebar navigation',
  '参数设置': 'Parameters',
  '包装结构': 'Packaging structure',
  '准备生成方案': 'Ready to generate a plan',
  '填写基础信息，按需调整间隙、包装结构与高级约束，再点击「生成方案」。': 'Enter basic information, adjust clearances, packaging structure, or constraints as needed, then select Generate plan.',
  '确认产品尺寸和装载要求': 'Confirm product dimensions and loading requirements',
  '查看外尺寸、内尺寸和校验状态': 'Review outer dimensions, inner dimensions, and validation status',
  '在结果标签中核对排布和候选方案': 'Check the layout and candidate plans in the results tabs',
  '生成方案': 'Generate plan',
  '暂无法生成方案': 'Unable to generate a plan',
  '方案概览': 'Plan overview',
  '方案概览 ·': 'Plan overview · ',
  '方案操作': 'Plan actions',
  '新建方案': 'New plan',
  '保存方案': 'Save plan',
  '方案管理': 'Manage plans',
  '工作台': 'Dashboard',
  '包装工作台': 'Packaging dashboard',
  '查看全部方案': 'View all plans',
  '进入设计': 'Open design',
  '进行中方案': 'Active plans',
  '最近修改方案': 'Recently updated plans',
  '正在加载方案…': 'Loading plans…',
  '筛选包装类型': 'Filter by packaging type',
  '全部类型': 'All types',
  '复制方案': 'Copy plan',
  '方案已归档。': 'Plan archived.',
  '方案已恢复。': 'Plan restored.',
  '方案已删除。': 'Plan deleted.',
  '重试': 'Retry',
  '未保存方案': 'Unsaved plan',
  '历史版本': 'Historical version',
  '历史记录': 'Version history',
  '恢复为新版本': 'Restore as new version',
  '另存为': 'Save as',
  '方案名称': 'Plan name',
  '方案编号（选填）': 'Plan code (optional)',
  '方案已保存。': 'Plan saved.',
  '进行中': 'Active',
  '已归档': 'Archived',
  '搜索方案': 'Search plans',
  '搜索方案名称或编号': 'Search by plan name or code',
  '保存': 'Save',
  '打开': 'Open',
  '复制': 'Copy',
  '导出 JSON': 'Export JSON',
  '恢复': 'Restore',
  '归档': 'Archive',
  '删除': 'Delete',
  '删除方案': 'Delete plan',
  '确认删除': 'Confirm deletion',
  '取消': 'Cancel',
  '关闭': 'Close',
  '正在处理…': 'Working…',
  '没有匹配的方案。': 'No matching plans.',
  '暂无已归档方案。': 'No archived plans.',
  '暂无保存的方案。': 'No saved plans.',
  '打开版本': 'Open version',
  '返回方案列表': 'Back to plans',
  '删除后，方案及其历史版本将永久清除。': 'Deletion permanently removes the plan and its version history.',
  '请输入方案名称。': 'Enter a plan name.',
  '请在标准工时工作区登录后重试。': 'Sign in to the Standard Time workspace and try again.',
  '包装方案数据格式不受支持': 'Unsupported packaging plan data format',
  '方案已被其他会话修改，请重新打开后重试': 'The plan changed in another session. Reopen it and try again.',
  '请先恢复已归档的方案': 'Restore the archived plan before saving changes',
  '操作失败，请重试。': 'The request failed. Try again.',
  '本地工作区': 'Local workspace',
  '装载数量': 'Loading quantity',
  '校验状态': 'Validation status',
  '几何校验通过': 'Geometry checks passed',
  '几何待复核': 'Geometry review required',
  '尺寸已计算': 'Dimensions calculated',
  '箱身尺寸（不含盖）': 'Carton body dimensions (lid excluded)',
  '实测长宽 · 高度未记录': 'Measured length and width · Height not recorded',
  '估算长宽 · 高度未记录': 'Estimated length and width · Height not recorded',
  '三维预览': '3D preview',
  '装载排布': 'Loading layout',
  '候选方案': 'Candidate plans',
  '托盘设计': 'Pallet design',
  '暂无排布': 'No layout available',
  '总成按固定方向单件装箱，优先匹配标准箱。': 'Assembly uses one unit per carton in a fixed orientation and prioritizes matching a standard carton.',
  '请检查尺寸、数量或筛选条件。': 'Check dimensions, quantity, or filters.',
  '请检查产品尺寸和约束后重新生成。': 'Check product dimensions and constraints, then generate a new plan.',
  '理论尺寸 · 结构尺寸待确认': 'Theoretical dimensions · Structure pending confirmation',
  '指定装载模式仅展示当前方案。': 'Specified loading mode displays the current plan only.',
  '当前条件下没有可行候选。': 'No feasible candidate under the current conditions.',
  '产品总重量：': 'Total product weight: ',
  '壳体纸箱包装': 'Shell Carton Packaging',
  '总成纸箱包装': 'Assembly Carton Packaging',
  '围板箱包装': 'Pallet Box Packaging',
  '料架包装': 'Rack Packaging',
  '方案工作台': 'Plan workbench',
  '关键输出信息': 'Key output information',
  '长 × 宽 × 高（mm）': 'L × W × H (mm)',
  '长边 × 短边 × 高（mm）': 'Long side × short side × height (mm)',
  '推荐方案概览': 'Recommended plan overview',
  '装箱数量': 'Quantity',
  '内尺寸': 'Inner dimensions',
  '外尺寸': 'Outer dimensions',
  '利用率': 'Utilization',
  '约束状态': 'Constraint status',
  '满足输入约束': 'Meets input constraints',
  '待复核': 'Review required',
  '固定方向 · 每箱 1 件': 'Fixed orientation · 1 unit per carton',
  '总成纸箱推荐': 'Assembly carton recommendation',
  '从左侧输入开始': 'Start with the parameters on the left',
  '填写产品尺寸和数量模式后，生成可比较的纸箱尺寸、利用率、约束状态与三维装箱展示。': 'Enter product dimensions and quantity mode to generate comparable carton dimensions, utilization, constraint status, and a 3D packing view.',
  '确认基础信息与数量模式': 'Confirm base information and quantity mode',
  '按需展开六方向预留、箱体结构和高级约束': 'Expand six-direction clearance, carton structure, and advanced constraints as needed',
  '点击底部“生成包装方案”': 'Select “Generate packaging plan” at the bottom',
  '三维装箱展示': '3D packing view',
  '查看装箱结构与操作细节': 'Inspect the packing structure and interaction details',
  '尺寸明细': 'Dimension details',
  '装箱排布': 'Packing layout',
  '约束校验': 'Constraint checks',
  '其他候选方案': 'Other candidate plans',
  '当前装箱排布': 'Current packing layout',
  '当前查看': 'Currently viewing',
  '产品以外包络长方体表示，非真实壳体外形。': 'Products are shown as bounding boxes, not the actual shell geometry.',
  '三维装箱展示保留在上方工作台，可继续使用其中的原有交互。': 'The 3D packing view remains above and retains its existing interactions.',
  '当前没有可查看的装箱排布。': 'No packing layout is available to view.',
  '未找到满足当前输入的可行候选，请调整尺寸、预留或约束后重试。': 'No feasible candidate meets the current inputs. Adjust dimensions, clearance, or constraints and try again.',
  '暂无其他候选方案': 'No other candidate plans',
  '在当前数量、尺寸和约束下没有可比较的其他可行候选。': 'No comparable feasible candidates exist for the current quantity, dimensions, and constraints.',
  '基础信息': 'Basic information',
  '间隙参数': 'Clearance parameters',
  '箱体结构': 'Carton structure',
  '高级约束': 'Advanced constraints',
  '输入参数': 'Input parameters',
  '产品名称': 'Product name',
  '产品长度': 'Product length',
  '产品宽度': 'Product width',
  '产品高度': 'Product height',
  '产品重量': 'Product weight',
  '单件重量': 'Unit weight',
  '单件重量（kg，可选）': 'Unit weight (kg, optional)',
  '产品长度（mm）': 'Product length (mm)',
  '产品宽度（mm）': 'Product width (mm)',
  '产品高度（mm）': 'Product height (mm)',
  '产品重量（kg，可选）': 'Product weight (kg, optional)',
  '生成包装方案': 'Generate packaging plan',
  '生成总成纸箱方案': 'Generate assembly carton plan',
  '生成围板箱方案': 'Generate pallet box plan',
  '生成料架包装方案': 'Generate rack packaging plan',
  '⌁  生成包装方案（界面交互示意）': '⌁ Generate packaging plan',
  '载入 MIA 壳体参考尺寸': 'Load MIA shell reference dimensions',
  '载入 MIA 总成参考尺寸': 'Load MIA assembly reference dimensions',
  '载入 KO11 演示参数': 'Load KO11 demo parameters',
  '基础信息与数量模式': 'Basic information and quantity mode',
  '产品尺寸与装箱数量': 'Product dimensions and packing quantity',
  '壳体纸箱设计': 'Shell carton design',
  '总成纸箱设计': 'Assembly carton design',
  '围板箱包装设计': 'Pallet box packaging design',
  '料架包装设计': 'Rack packaging design',
  '油箱尺寸': 'Fuel tank dimensions',
  '油箱基本信息': 'Fuel tank information',
  '每箱装多少件？': 'Units per carton',
  '自动推荐最合适的装箱数量': 'Automatically recommend the most suitable carton quantity',
  '指定每箱件数': 'Specify units per carton',
  '指定件数': 'Specified quantity',
  '平放壳体仅允许单层装载。': 'Flat shells may only be packed in a single layer.',
  '指定件数无法在当前约束下等量分层装箱，请调整数量或拆分装箱。': 'The requested quantity cannot be packed in equal layers under the current constraints. Adjust the quantity or split it across boxes.',
  '六方向箱壁预留': 'Six-direction carton-wall clearance',
  '六方向预留': 'Six-sided clearance',
  '六方向预留距离': 'Six-sided clearance distances',
  '同层相邻间隙': 'Same-layer adjacent gaps',
  '安装余量与净空': 'Installation allowances and clearance',
  '长、宽方向的箱壁安装余量均按单侧填写，计算时计入两侧。': 'Enter the wall installation allowance per side along each axis. Both sides are included in the calculation.',
  '装箱预留距离': 'Packing clearance',
  '仅计算纸箱内腔六个方向的预留距离；产品之间按紧密排列处理。': 'Only the six inner-cavity clearances are calculated; products are packed tightly together.',
  '前侧预留距离': 'Front clearance',
  '后侧预留距离': 'Rear clearance',
  '左侧预留距离': 'Left clearance',
  '右侧预留距离': 'Right clearance',
  '上方预留距离': 'Top clearance',
  '下方预留距离': 'Bottom clearance',
  '纸板层数与厚度': 'Board layer count and thickness',
  '纸箱材料': 'Carton material',
  '纸板层数': 'Board layer count',
  '纸板厚度': 'Board thickness',
  '纸板厚度（mm）': 'Board thickness (mm)',
  '箱身尺寸按纸板厚度自动计算，箱盖由人工确认。': 'Carton-body dimensions are calculated from board thickness; the lid requires manual confirmation.',
  '产品、数量与外高模式': 'Product, quantity, and outer-height mode',
  '参数与工程边界': 'Parameters and engineering boundaries',
  '产品基本信息': 'Product information',
  '数量与外高': 'Quantity and outer height',
  '总成尺寸与固定装箱规则': 'Assembly dimensions and fixed packing rules',
  '总成尺寸': 'Assembly dimensions',
  '总成装箱规则': 'Assembly packing rules',
  '每箱 1 件燃油箱总成': 'One fuel-tank assembly per carton',
  '保持输入的长、宽、高方向；本阶段不进行旋转、多件排列或叠放优化。': 'The input length, width, and height directions are retained; this stage does not optimize rotation, multi-unit layout, or stacking.',
  '包装间隙设置': 'Packaging clearance settings',
  '前部间隙': 'Front gap',
  '后部间隙': 'Rear gap',
  '左侧间隙': 'Left gap',
  '右侧间隙': 'Right gap',
  '底部间隙': 'Bottom gap',
  '顶部间隙': 'Top gap',
  '长度总预留：': 'Total length clearance:',
  '宽度总预留：': 'Total width clearance:',
  '高度总预留：': 'Total height clearance:',
  '纸箱结构参数（高级设置）': 'Carton structural parameters (advanced)',
  '原项目参考配置：纸板层数、有效纸板厚度和高度结构增量': 'Reference configuration: board layer count, effective board thickness, and height structural allowance',
  '工程边界说明': 'Engineering-boundary notes',
  '当前模块保持既有标准箱匹配与单件装箱规则；没有新增可编辑的算法约束。': 'This module retains the existing standard-carton matching and single-unit packing rules; no new algorithm constraints are editable.',
  '单位统一：mm、kg · 标准箱优先匹配 · 任何有效参数修改均自动更新结果': 'Units: mm, kg · standard cartons are matched first · any valid parameter change updates results automatically',
  '⌁  重新计算总成纸箱方案': '⌁ Recalculate assembly carton plan',
  '输入总成长、宽、高和间隙后，生成单件总成纸箱的尺寸与防护状态。': 'Enter assembly length, width, height, and clearances to generate the dimensions and protection status for a single assembly carton.',
  '六方向保护空间': 'Six-direction protection space',
  '纸板与高度结构增量': 'Board and height structural allowances',
  '尺寸上限、搜索与评分': 'Dimension limits, search, and scoring',
  '展开高级设置': 'Expand advanced settings',
  '收起高级设置': 'Collapse advanced settings',
  '高级设置': 'Advanced settings',
  '尺寸上限、层数限制、箱底厚度、评分规则': 'Dimension limits, layer limits, bottom thickness, and scoring rules',
  '纸箱长边 < 2000 · 短边 < 1200 · 高≤': 'Carton long side < 2000 · short side < 1200 · height ≤',
  'mm · 最多': 'mm · up to',
  '层 · 全部同向': 'layers · single orientation',
  '壳体纸箱预留距离三维示意图': '3D shell-carton clearance diagram',
  '总成纸箱预留距离三维示意图': '3D assembly-carton clearance diagram',
  '围板箱安装余量与净空三维示意图': '3D pallet-box clearance diagram',
  '壳体紧密排列。六向预留从整组壳体的外包络量到对应的纸箱内壁。': 'Shells are packed tightly. Measure each clearance from the group envelope to the corresponding inner carton wall.',
  '每箱一件总成。六向预留从总成外包络量到对应的纸箱内壁。': 'One assembly per carton. Measure each clearance from the assembly envelope to the corresponding inner carton wall.',
  '顶部净空从顶部缓冲上表面量到顶盖内侧。竖向隔板安装间隙沿隔板跨度在两端分别预留。': 'Measure top clearance from the top of the cushion to the inside of the lid. Leave an installation gap at both ends of the vertical partition span.',
  '长向箱壁余量': 'Lengthwise wall margin',
  '宽向箱壁余量': 'Widthwise wall margin',
  '从箱壁余量内沿量到隔板端部': 'From wall-margin line to partition end',
  '料架预留距离三维示意图': '3D rack clearance diagram',
  '油箱沿料架长度排列时': 'For tanks arranged lengthwise',
  '默认 0 mm': 'Default 0 mm',
  '上预留距离': 'Top clearance',
  '下预留距离': 'Bottom clearance',
  '左预留距离': 'Left clearance',
  '右预留距离': 'Right clearance',
  '前预留距离': 'Front clearance',
  '后预留距离': 'Rear clearance',
  '上方预留距离是下层油箱顶面到上层支撑底面的净空。': 'Top clearance is measured from the top of the lower tank to the underside of the upper support.',
  '每两层之间计一次，层间支撑厚度单独计入。': 'Count one gap per adjacent pair of layers and add support thickness separately.',
  '下方预留默认 0 mm，底层油箱直接贴在底座承托面上。': 'Bottom clearance defaults to 0 mm. The bottom-layer tanks sit directly on the base support surface.',
  '高级规则': 'Advanced rules',
  '展开或收起间隙、隔板和候选筛选': 'Expand or collapse clearances, partitions, and candidate filters',
  '结构布置规则（mm）': 'Structural layout rules (mm)',
  '六方向结构': 'Six-direction structure',
  '前后沿油箱长轴，左右沿油箱宽轴。固定件随油箱一起旋转。': 'Front and rear follow the tank length. Left and right follow its width. Fixtures rotate with the tank.',
  '前侧固定件厚度': 'Front fixture thickness',
  '后侧固定件厚度': 'Rear fixture thickness',
  '左侧固定件厚度': 'Left fixture thickness',
  '右侧固定件厚度': 'Right fixture thickness',
  '上方缓冲厚度': 'Top cushion thickness',
  '下方底座高度': 'Bottom base height',
  '结构细节': 'Structure details',
  '层板、支撑、顶盖与隔板': 'Boards, supports, lid, and partitions',
  '产品长度第一侧固定装置厚度': 'Product-length first-side fixing thickness',
  '产品长度第二侧固定装置厚度': 'Product-length second-side fixing thickness',
  '产品宽度第一侧固定装置厚度': 'Product-width first-side fixing thickness',
  '产品宽度第二侧固定装置厚度': 'Product-width second-side fixing thickness',
  '长度方向箱壁安装余量': 'Length-direction wall installation margin',
  '宽度方向箱壁安装余量': 'Width-direction wall installation margin',
  '托盘底座高度': 'Pallet base height',
  '水平层板厚度': 'Horizontal board thickness',
  '层间支撑结构高度': 'Interlayer support height',
  '顶部缓冲': 'Top cushioning',
  '顶部净空': 'Top clearance',
  '顶盖结构增量': 'Lid structural allowance',
  '层数搜索上限': 'Layer-search limit',
  '自动外高': 'Automatic outer height',
  '手动外高': 'Manual outer height',
  '外部高度（mm）': 'Outer height (mm)',
  '结构布置规则': 'Structural layout rules',
  '固定装置、箱壁余量与高度结构': 'Fixings, wall margins, and height structure',
  '物理隔板': 'Physical partitions',
  '物理隔板（厚度可编辑，材料可选）': 'Physical partitions (editable thickness, optional material)',
  '启用竖向隔板': 'Enable vertical partitions',
  '竖向隔板厚度': 'Vertical partition thickness',
  '竖向隔板安装间隙': 'Vertical partition installation gap',
  '竖向隔板附加高度': 'Vertical partition additional height',
  '竖向隔板材料（可选）': 'Vertical partition material (optional)',
  '水平层板材料（可选）': 'Horizontal board material (optional)',
  '层间承载已确认': 'Interlayer bearing confirmed',
  '顶盖固定已确认': 'Lid fixation confirmed',
  '特殊部件防护已确认': 'Special-component protection confirmed',
  '候选筛选条件': 'Candidate filters',
  '候选筛选': 'Candidate filtering',
  '仅使用已实测内净尺寸': 'Use measured inner clear dimensions only',
  '单位统一：mm、kg · 结果为几何预选，载荷、防护、顶盖固定和特殊部件均需工程确认。': 'Units: mm, kg · results are geometrically preselected; load, protection, lid fixation, and special components require engineering confirmation.',
  '⌁  生成围板箱方案': '⌁ Generate pallet box plan',
  '填写产品、数量与外高模式，生成规格库匹配、实际层数和工程待确认项。': 'Enter product, quantity, and outer-height mode to generate a standard-library match, actual layer count, and engineering items pending confirmation.',
  '无法生成方案：': 'Unable to generate plan:',
  '产品矩形包络': 'Product bounding box',
  '单件重量（选填）': 'Unit weight (optional)',
  '载入 X248 参考演示': 'Load X248 reference demo',
  '演示包络与结构参数为假设值，项目上限取自 X248 资料。': 'Demo envelope and structural parameters are assumed; project limits are based on X248 reference data.',
  '装载要求': 'Loading requirements',
  '装载模式': 'Loading mode',
  '指定装载数量': 'Specify loading quantity',
  '每箱固定 1 件': 'Fixed at 1 unit per carton',
  '默认比较原始方向和水平旋转 90°，各层朝向一致，使用 2～4 个非空装载层。': 'Compares the original orientation and a horizontal 90° rotation. Uses the same orientation across 2–4 non-empty layers.',
  '指定总数量': 'Specified total quantity',
  '指定层数': 'Specified layer count',
  '自动选层': 'Automatic layer selection',
  '允许摆放方向': 'Allowed placement orientation',
  '原始方向与水平旋转 90°': 'Original orientation and 90° horizontal rotation',
  '仅原始方向': 'Original orientation only',
  '仅水平旋转 90°': '90° horizontal rotation only',
  '各层朝向一致，产品高度方向固定，使用 2～4 个非空装载层。': 'All layers use the same orientation; product height is fixed and 2–4 non-empty loading layers are used.',
  '高级参数': 'Advanced parameters',
  '尺寸上限、预留与结构': 'Dimension limits, clearance, and structure',
  '料架外尺寸上限（mm）': 'Rack outer-dimension limits (mm)',
  '未填写的尺寸不设上限。': 'Leave a dimension blank to keep it unrestricted.',
  '自动推荐数量需填写最大外长度和最大外宽度。': 'Enter the maximum outer length and width for automatic quantity recommendations.',
  '产品预留与间隙（mm）': 'Product clearance and gaps (mm)',
  '框架结构占用（mm）': 'Frame structure occupancy (mm)',
  '件': 'units',
  '层': 'layers',
  '最大外长度': 'Maximum outer length',
  '最大外宽度': 'Maximum outer width',
  '最大外高度': 'Maximum outer height',
  '前后沿料架长度方向，左右沿宽度方向。': 'Front and rear follow the rack length direction; left and right follow the width direction.',
  '前侧预留': 'Front clearance',
  '后侧预留': 'Rear clearance',
  '左侧预留': 'Left clearance',
  '右侧预留': 'Right clearance',
  '长度方向相邻间隙': 'Length-direction adjacent gap',
  '宽度方向相邻间隙': 'Width-direction adjacent gap',
  '底部产品预留': 'Bottom product clearance',
  '顶部产品预留': 'Top product clearance',
  '空白或 0 mm 按理论尺寸计算，结构尺寸待工程确认。': 'Blank or 0 mm uses theoretical dimensions; structural dimensions require engineering confirmation.',
  '前侧框架占用': 'Front frame occupancy',
  '后侧框架占用': 'Rear frame occupancy',
  '左侧框架占用': 'Left frame occupancy',
  '右侧框架占用': 'Right frame occupancy',
  '底座及脚轮总高度': 'Base and caster total height',
  '层间支撑结构厚度': 'Interlayer support structure thickness',
  '顶部框架高度': 'Top-frame height',
  '生成料架方案': 'Generate rack plan',
  '通用料架布置与尺寸初算': 'General-purpose rack layout and preliminary dimensions',
  '钢制周转料架': 'Steel returnable rack',
  '总装载数量': 'Total loaded quantity',
  '装载层数': 'Loading layers',
  '各层件数（自下而上）': 'Units per layer (bottom to top)',
  '几何约束': 'Geometric constraints',
  '料架三维示意': 'Rack 3D view',
  '当前环境无法使用 WebGL 2。': 'WebGL 2 is unavailable in the current environment.',
  '框架与层架油箱示意模型': 'Illustrative rack-frame and fuel-tank model',
  '油箱最大外廓和料架占用按计算尺寸绘制。油箱曲面、接头形状及脚轮样式为示意。': 'The fuel-tank envelope and rack occupancy use calculated dimensions. Tank curves, connector shapes, and caster styling are illustrative.',
  '料架内外尺寸': 'Rack inner and outer dimensions',
  '方向': 'Direction',
  '内部': 'Inner',
  '外部': 'Outer',
  '长度': 'Length',
  '宽度': 'Width',
  '高度': 'Height',
  '内部高度为装载净高，含层间间隙与支撑厚度。外部尺寸计入已输入的框架、底座及脚轮占用。': 'Inner height is the loading clear height, including interlayer gaps and support thickness. Outer dimensions include the entered frame, base, and caster occupancy.',
  '分层装载明细': 'Layered loading details',
  '单层网格为 ': 'Each layer grid is ',
  ' 列 × ': ' columns × ',
  ' 行，层序由底向上。': ' rows, ordered bottom to top.',
  '装载层': 'Loading layer',
  '摆放方向': 'Placement orientation',
  '第 ': 'Layer ',
  '原始方向': 'Original orientation',
  '外部长度': 'Outer length',
  '外部宽度': 'Outer width',
  '外部高度': 'Outer height',
  '产品几何重叠': 'Product geometric overlap',
  '内部有效空间': 'Effective inner space',
  '结构参数已录入': 'Structural parameters entered',
  '通用料架 · V1.0': 'General-purpose rack · V1.0',
  '从产品包络开始': 'Start with the product envelope',
  '输入长、宽、高，选择自动推荐或指定数量，生成料架内外尺寸、分层装载明细和可旋转的三维示意。': 'Enter length, width, and height, then choose automatic recommendation or a specified quantity to generate rack inner and outer dimensions, layered loading details, and a rotatable 3D view.',
  'V1.0 输出为几何布置与尺寸初算。钢结构、承载能力、焊接、定位及运输安全需单独校核。': 'V1.0 output provides preliminary geometry and dimensions. Steel structure, load capacity, welding, positioning, and transport safety require separate verification.',
  '等待计算': 'Waiting for calculation',
  '等待总成参数': 'Waiting for assembly parameters',
  '等待围板箱方案': 'Waiting for pallet box plan',
  '等待料架方案': 'Waiting for rack plan',
  '推荐壳体纸箱包装方案': 'Recommended shell carton packaging plan',
  '总成纸箱包装推荐结果': 'Assembly carton packaging recommendation',
  '围板箱包装推荐结果': 'Pallet box packaging recommendation',
  '料架包装推荐结果': 'Rack packaging recommendation',
  '几何预选，工程待验证': 'Geometrically preselected · engineering validation pending',
  '推荐新箱：尺寸已计算，箱型结构待确认。': 'Recommended new carton: dimensions calculated; carton structure requires confirmation.',
  '满足': 'Pass',
  '未通过': 'Fail',
  '通过': 'Pass',
  '自动推荐数量': 'Automatic quantity recommendation',
  '指定实际数量': 'Specify actual quantity',
  '实际产品数量': 'Actual product quantity',
  '自动计算数量': 'Calculate quantity automatically',
  '当前规则网格模型内的最优方案': 'Best plan within the current rule-grid model',
  '已搜索范围内的推荐方案': 'Recommended plan within the searched range',
  '工程待验证': 'Engineering validation pending',
  '工程状态': 'Engineering status',
  '搜索状态': 'Search status',
  '打印此报告': 'Print this report',
  '导出': 'Export',
}

const englishByChinese = new Map(Object.entries({ ...translations, ...resultMessages }))
const hasChinese = /\p{Script=Han}/u
const packagingTitle = /^(壳体纸箱包装|总成纸箱包装|围板箱包装)(.+)$/
const dimensions: Readonly<Record<string, string>> = {
  外长: 'Outer length', 外宽: 'Outer width', 外高: 'Outer height',
  内长: 'Inner length', 内宽: 'Inner width', 内高: 'Inner height',
  前部: 'Front', 后部: 'Rear', 左侧: 'Left', 右侧: 'Right', 底部: 'Bottom', 顶部: 'Top',
  长: 'Length', 宽: 'Width', 高: 'Height',
}

const englishTemplates: ReadonlyArray<readonly [RegExp, string]> = [
  [/^选择料架方案 (\d+)$/, 'Select rack plan $1'],
  [/^选择方案 (\S+)$/, 'Select plan $1'],
  [/^方案 (\d+)$/, 'Plan $1'],
  [/^开放式料架，(\d+) 层，(\d+) 件油箱示意模型$/, 'Open rack model, $1 layers, $2 fuel tanks'],
  [/^统一朝向 (\S+)，产品位置取自当前候选$/, 'Uniform orientation $1. Product positions follow the selected plan.'],
  [/^每箱 (\d+) 件、共 (\d+) 层；几何可行，工程待验证。$/, '$1 units per carton across $2 layers. Geometrically feasible, engineering validation pending.'],
  [/^装箱数量 (\d+) 件、理论矩形包络利用率 ([\d.]+)%、单件箱身体积（不含盖）([\d.]+) m³。$/, '$1 units per carton · Theoretical envelope utilization $2% · Carton body volume per unit $3 m³ (excluding lid).'],
  [/^俯视图第 (\d+) 层$/, 'top view, layer $1'],
  [/^(\d+)层瓦楞$/, '$1-ply corrugated board'],
  [/^预留：前\/后 ([\d./]+)，左\/右 ([\d./]+) mm$/, 'Clearance: front/rear $1, left/right $2 mm'],
  [/^预留：前\/后 ([\d./]+)，上\/下 ([\d./]+) mm$/, 'Clearance: front/rear $1, top/bottom $2 mm'],
  [/^预留：左\/右 ([\d./]+)，上\/下 ([\d./]+) mm$/, 'Clearance: left/right $1, top/bottom $2 mm'],
  [/^每层最多 (\d+) 件，实际装载 (\d+) 件$/, 'Capacity per layer: $1 units. Actual load: $2 units.'],
  [/^(\d+) 件 · (\d+|-) 层$/, '$1 units · $2 layers'],
  [/^每层 (\d+) 件$/, '$1 units per layer'],
  [/^单层网格 (\d+) 列 × (\d+) 排，每层装载 (\d+) 件$/, '$1 columns × $2 rows, with $3 units per layer'],
  [/^各层件数 ([\d /]+)$/, 'Units by layer: $1'],
  [/^(\d+) 件\/层$/, '$1 per layer'],
  [/^逐层 ([\d /]+)$/, 'Layers: $1'],
  [/^托盘底座 ([\d.]+) mm、围板及产品位置取自当前候选$/, 'Pallet base: $1 mm. Panels and product positions follow the selected plan.'],
  [/^([A-Z0-9-]+) 内净尺寸按目录固定预留 60 mm 估算，尚未实测。$/, '$1 clear inner dimensions are estimated using the 60 mm catalog allowance and await measurement.'],
  [/^竖向隔板 ([AB])$/, 'Vertical partition $1'],
  [/^(\d+) 件分 (\d+) 层装入(\S+)；几何预选，工程待验证。$/, '$1 units packed in $2 layers in $3. Geometrically preselected, engineering validation pending.'],
  [/^按当前尺寸、间隙、朝向和层数，最多可装 (\d+) 件，无法装载指定的 (\d+) 件。$/, 'The current dimensions, clearances, orientation, and layers fit at most $1 units. The requested $2 units do not fit.'],
  [/^([A-Z0-9-]+) (\d+)° (\d+) 层无法均分指定数量。$/, '$1: the requested quantity cannot be divided equally across $3 layers at $2°.'],
  [/^(\d+) 层至少需要 ([\d.]+) mm 外高，超过外高上限 ([\d.]+) mm。$/, '$1 layers require an outer height of at least $2 mm, above the $3 mm limit.'],
  [/^最长边必须水平摆放，已排除 (\d+) 个朝向。$/, 'The longest edge must be horizontal. Excluded $1 orientations.'],
  [/^搜索达到 (\d+) 个候选的预算上限。$/, 'Search reached the budget of $1 candidates.'],
  [/^([A-Z0-9-]+) (\d+)° 平面排布不足一件。$/, '$1 at $2° has no room for a unit.'],
  [/^([A-Z0-9-]+) (\d+)° (\d+) 层容量不足指定数量。$/, '$1 at $2° with $3 layers cannot fit the requested quantity.'],
  [/^([A-Z0-9-]+) 手动外高低于最小 400 mm。$/, '$1: manual outer height is below the 400 mm minimum.'],
  [/^([A-Z0-9-]+) 手动外高不符合加工档位。$/, '$1: manual outer height does not match an available manufacturing increment.'],
  [/^([A-Z0-9-]+) 外高不足以容纳 (\d+) 层产品。$/, '$1: outer height is insufficient for $2 layers.'],
  [/^([A-Z0-9-]+) 推荐外高 ([\d.]+) mm 超过已确认最大外高 ([\d.]+) mm。$/, '$1: recommended outer height $2 mm exceeds the confirmed maximum of $3 mm.'],
  [/^推荐外高 ([\d.]+) mm 超过临时上限 ([\d.]+) mm，待工程确认。$/, 'Recommended outer height $1 mm exceeds the provisional $2 mm limit and requires engineering confirmation.'],
  [/^([A-Z0-9-]+) 竖向隔板安装间隙超过可安装跨度。$/, '$1: vertical partition installation gap exceeds the available span.'],
  [/^建议拆分：([\d +]+) 件\/箱；单箱最大容量 (\d+) 件，不构成工程批准。$/, 'Suggested split: $1 units per box. Maximum per box: $2 units. Engineering approval is pending.'],
  [/^上层(\d+)件$/, 'Upper layer: $1 units'],
  [/^下层(\d+)件$/, 'Lower layer: $1 units'],
  [/^第\s*(\d+)\s*层\s*(\d+)\s*件$/, 'Layer $1: $2 units'],
  [/^至少需要 ([\d.]+) mm 外长，超过外长上限 ([\d.]+) mm$/, 'Required outer length is at least $1 mm, above the $2 mm limit'],
  [/^至少需要 ([\d.]+) mm 外宽，超过外宽上限 ([\d.]+) mm$/, 'Required outer width is at least $1 mm, above the $2 mm limit'],
]

const validationRequirements: Readonly<Record<string, string>> = {
  '必须为正数。': 'must be positive.',
  '必须为非负数。': 'must be zero or greater.',
  '必须为正整数。': 'must be a positive integer.',
  '必须为有限非负数。': 'must be a finite number of zero or greater.',
  '须填写大于 0 的数值（mm）。': 'must be greater than 0 mm.',
  '须大于等于 0 mm。': 'must be at least 0 mm.',
}

export function translateCopy(text: string): string {
  if (!hasChinese.test(text)) return text
  const trimmed = text.trim()
  const exact = englishByChinese.get(text) ?? englishByChinese.get(trimmed)
  if (exact !== undefined) {
    return text.slice(0, text.length - text.trimStart().length) + exact + text.slice(text.trimEnd().length)
  }

  for (const [pattern, english] of englishTemplates) {
    if (pattern.test(trimmed)) return trimmed.replace(pattern, english)
  }
  for (const [ending, requirement] of Object.entries(validationRequirements)) {
    if (trimmed.endsWith(ending)) {
      const field = trimmed.slice(0, -ending.length)
      return translateCopy(field).trimEnd() + ' ' + requirement
    }
  }
  const assemblyConclusion = trimmed.match(/^每箱 1 件，选用(.+)；实际包装适配性及防护待验证。$/)
  if (assemblyConclusion) {
    return `One unit per carton using ${translateCopy(assemblyConclusion[1])}. Physical fit and protection are pending validation.`
  }
  const missingStructure = trimmed.match(/^待工程确认，零值或未填项包括(.+)$/)
  if (missingStructure) return 'Confirm these zero or blank structural allowances: ' + translateCopy(missingStructure[1])
  const zeroClearance = trimmed.match(/^(.+?)方向(?:设为 0 mm，未提供该方向的产品预留空间|没有预留空间)，实际包装适用性需确认。$/)
  if (zeroClearance) return 'Zero clearance: ' + translateCopy(zeroClearance[1]) + '. Confirm physical packing fit.'
  const title = trimmed.match(packagingTitle)
  if (title) {
    const suffix = translateCopy(title[2])
    return `${translateCopy(title[1])} ${suffix}`
  }
  const note = trimmed.match(/^（(.+)）$/)
  if (note) return `(${translateCopy(note[1])})`
  if (trimmed.includes('；')) return trimmed.split('；').map(translateCopy).join('; ')
  const checks = trimmed.match(/^(.+?)：(.+?)(?:（(.+)）)?$/)
  if (checks && !checks[1].includes('；') && !checks[2].includes('；')) {
    return `${translateCopy(checks[1])}: ${translateCopy(checks[2])}${checks[3] ? ` (${translateCopy(checks[3])})` : ''}`
  }
  const compound = trimmed.split(/([、，。])/)
  if (compound.length > 1) {
    return compound.map((part, index) => index % 2 ? ({ '；': '; ', '、': ', ', '，': ', ', '。': '. ' }[part]) : translateCopy(part)).join('').trimEnd()
  }
  return translateMeasurements(text)
}

function translateMeasurements(text: string) {
  return text
    .replace(/第\s*(\d+)\s*层/g, 'Layer $1')
    .replace(/(?<!\p{Script=Han})(外长|外宽|外高|内长|内宽|内高|前部|后部|左侧|右侧|底部|顶部|长|宽|高)(?=\s*\d)/gu, label => dimensions[label])
    .replace(/(\d+(?:\.\d+)?)\s*([件层列排行])(?!\p{Script=Han})/gu, (_, count: string, unit: string) => {
      const label = ({ 件: 'unit', 层: 'layer', 列: 'column', 排: 'row', 行: 'row' })[unit]
      return `${count} ${label}${count === '1' ? '' : 's'}`
    })
}

type LocalizedCopy = { source: string; displayed: string }
const attributes = ['aria-label', 'title', 'placeholder'] as const

function localizeTree(root: HTMLElement, localize: (node: Node, value: string, write: (value: string) => void, attribute?: string) => void) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node.parentElement?.closest('[translate="no"], script, style')) continue
    localize(node, node.nodeValue ?? '', value => { node.nodeValue = value })
  }
  for (const element of [root, ...root.querySelectorAll('[aria-label], [title], [placeholder]')]) {
    if (element.closest('[translate="no"]')) continue
    for (const attribute of attributes) {
      const copy = element.getAttribute(attribute)
      if (copy !== null) localize(element, copy, value => element.setAttribute(attribute, value), attribute)
    }
  }
}

export function useLanguage() {
  return useContext(LanguageContext) ?? { language: 'zh-CN' as const, toggleLanguage: () => {} }
}

export function LanguageSwitcher() {
  const { language, toggleLanguage } = useLanguage()
  if (embeddedInPlatform) return null
  const isChinese = language === 'zh-CN'
  return <button className="language-switcher" type="button" onClick={toggleLanguage} aria-label={isChinese ? 'Switch to English' : 'Switch to Chinese'}>
    <span aria-hidden="true">{isChinese ? 'EN' : 'ZH'}</span>
  </button>
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(initialLanguage)
  useEffect(() => {
    if (!embeddedInPlatform) return
    const synchronize = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return
      if (event.data?.type === 'iemp:language' && (event.data.language === 'en' || event.data.language === 'zh-CN')) {
        setLanguage(event.data.language)
      }
    }
    window.addEventListener('message', synchronize)
    window.parent.postMessage({type:'iemp:language-ready'}, window.location.origin)
    return () => window.removeEventListener('message', synchronize)
  }, [])
  const rootRef = useRef<HTMLDivElement>(null)
  const originalCopy = useRef(new WeakMap<Node, Map<string, LocalizedCopy>>())
  const value = useMemo(() => ({ language, toggleLanguage: () => setLanguage((current) => current === 'zh-CN' ? 'en' : 'zh-CN') }), [language])

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    document.documentElement.lang = language
    document.title = language === 'en' ? 'Fuel Tank Packaging Design System' : '燃油箱通用包装方案设计系统'
    const options = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...attributes] }
    const observer = new MutationObserver(() => localize())
    const updateCopy = (node: Node, value: string, write: (value: string) => void, key = '') => {
      const history = originalCopy.current.get(node)
      const previous = history?.get(key)
      if (previous?.displayed === value) {
        if (language === 'zh-CN') {
          write(previous.source)
          history?.delete(key)
        }
        return
      }
      history?.delete(key)
      if (language === 'zh-CN') return
      const displayed = translateCopy(value)
      if (displayed === value) return
      const next = history ?? new Map<string, LocalizedCopy>()
      next.set(key, { source: value, displayed })
      originalCopy.current.set(node, next)
      write(displayed)
    }
    const localize = () => {
      observer.disconnect()
      if (!root.isConnected) return
      localizeTree(root, updateCopy)
      const portals = document.querySelectorAll<HTMLElement>('[data-packaging-portal]')
      for (const portal of portals) localizeTree(portal, updateCopy)
      if (language === 'en') {
        observer.observe(root, options)
        observer.observe(document.body, { childList: true })
        for (const portal of portals) observer.observe(portal, options)
      }
    }
    localize()
    return () => observer.disconnect()
  }, [language])

  return <LanguageContext.Provider value={value}><div className="language-root" ref={rootRef}>{children}</div></LanguageContext.Provider>
}
