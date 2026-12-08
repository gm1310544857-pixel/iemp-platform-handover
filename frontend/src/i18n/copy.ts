// Central UI copy. The left column is the original UI text, never a data key.
const copy = `
FC 精加工 Time Study|FC Finishing Time Study
输入目标 CT、人数与工艺特征，自动生成工位分配、人机交互甘特图并导出 Excel。|Enter target CT, operator limits, and process features to auto-generate station plans, Gantt charts, and Excel reports.
返回优化|Back to optimization
删除优化记录|Delete optimization record
优化记录已删除|Optimization record deleted
请先取消或等待求解完成|Cancel the optimization or wait for it to finish first
确认删除这次优化记录？|Delete this optimization record?
这次优化的候选方案和草稿会一并删除，已应用的项目版本会保留。|Candidates and drafts from this run will be deleted. Applied project versions are retained.
删除后无法恢复此记录。|This record cannot be recovered after deletion.
正在求解的记录不能删除，请先取消或等待求解完成|This optimization is running. Cancel it or wait for completion before deleting the record
同工位不同资源默认并行。同一资源按表顺序执行，指定前序的工序等待前序完成。整线同时检查跨工位共享资源的总负荷。|Different resources at one station run in parallel by default. Each resource follows row order and operations wait for their predecessors. Line CT also accounts for the total workload of resources shared across stations.
同工位不同资源默认并行。同一资源按表顺序执行，指定前序的工序等待前序完成。跨作业点单程每跨一站计 2 秒，并计入下一周期的返回。人工线平衡率包含人工操作和走动。|Different resources at one station run in parallel by default. Each resource follows row order and operations wait for their predecessors. Walking adds 2 s per station hop each way and includes the return trip for the next cycle. Labor balance includes both manual work and walking.
跨作业点单程每跨一站计 2 秒，并计入下一周期的返回。人工线平衡率包含人工操作和走动。|Walking adds 2 s per station hop each way and includes the return trip for the next cycle. Labor balance includes both manual work and walking.
（人工操作时间 + 人员走动时间）÷（参与人数 × 整线 CT）。相邻作业点往返计 4 秒。|(Manual work time + operator walking time) / (operator count × line CT). Round-trip walking between adjacent work points adds 4 s.
统一管理标准工时、产线节拍平衡与包装方案设计|Unified management for standard time, line balancing, and packaging design
使用管理员或普通用户账号访问平台工作区。|Sign in with an administrator or user account to access the platform.
普通用户|Standard user
账号管理|Accounts
账号与用户管理|Account & User Management
管理员可直接新增登录账号、设置初始密码、分配角色、重置密码或停用账号|Administrators can create login accounts, set initial passwords, assign roles, reset passwords, or disable accounts
新增用户账号|Add user account
登录账号|Username
例如：zhangsan 或工号|e.g. zhangsan or employee ID
初始密码（至少 6 位）|Initial password (at least 6 characters)
请输入 6 位以上密码|Enter at least 6 characters
账号角色|Account role
普通用户（只读，可查看、计算与导出）|User (read-only: view, calculate, and export)
管理员（完整读写与账号管理权限）|Administrator (full read/write and account management)
新增用户|Add user
正在创建…|Creating…
已创建账号|Created account
用户账号已创建|User account created
修改本人密码|Change my password
当前密码|Current password
新密码（至少 6 位）|New password (at least 6 characters)
确认新密码|Confirm new password
更新密码|Update password
密码已修改|Password updated
当前密码不正确|Current password is incorrect
新密码长度须至少为 6 位|New password must be at least 6 characters
初始密码长度须至少为 6 位|Initial password must be at least 6 characters
两次输入的新密码不一致|The two new passwords do not match
请输入账号名称|Enter a username
启用中|Active
已停用|Disabled
重置密码|Reset password
输入新密码（至少 6 位）|Enter a new password (at least 6 characters)
确认重置|Confirm reset
用户密码已重置，该账号旧登录会话已自动失效|Password reset. Previous sessions for this user have been signed out
用户密码已重置|User password reset
设为普通用户|Set as user
设为管理员|Set as admin
账号角色已更新|Account role updated
账号已停用|Account disabled
账号已启用|Account enabled
账号已删除|Account deleted
暂无账号记录。|No accounts found.
该账号已存在|This username already exists
不能停用当前登录的管理员或取消自身管理员权限|You cannot disable your own account or remove your own admin role
不能删除当前登录的管理员账号|You cannot delete the currently signed-in administrator
系统至少需要保留一个启用中的管理员账号|At least one active administrator account must remain
管理员可新增用户、按系统功能模块分配访问权限、查看或重置密码，普通用户个人项目与包装方案互相隔离|Administrators can create users, assign module permissions, and view or reset passwords. Standard users' projects and packaging plans are isolated from one another
普通用户（可新建个人项目与方案，数据互相隔离）|User (can create personal projects & plans; isolated per user)
管理员（全部模块、查看所有用户数据与账号管理）|Administrator (all modules, view all user data & account management)
可用功能模块权限|Module permissions
管理员默认拥有全部功能模块权限。|Administrators automatically have access to all modules.
请至少为普通用户勾选一个可用功能模块|Select at least one module for this user
请至少为该用户保留一个功能模块权限|Keep at least one module assigned to this user
分配功能模块权限：|Assign module permissions: 
保存模块权限|Save permissions
功能模块权限已更新|Module permissions updated
功能模块权限|Module permissions
模块权限|Modules
全部模块|All modules
未分配模块|No modules assigned
显示全部密码|Show all passwords
隐藏全部密码|Hide all passwords
显示密码|Show password
隐藏密码|Hide password
复制密码|Copy password
重置后可见|Visible after reset
创建人|Owner
改密|Password
未授权|Unauthorized
当前账号无权访问该模块|Your account does not have access to this module
请联系管理员在「账号管理」中为您开启对应功能模块权限。|Ask an administrator to enable this module in Accounts.
返回平台首页|Back to platform home
已按实际作业点校验连续生产周期、工序先后和资源占用。|The production cycle, precedence, and resource occupancy are validated at the actual work points.
当前沿用系统内置工序优先级。发布自定义工艺路线后，优化自动采用新路线。|The built-in operation precedence is in use. Publishing a custom route makes future optimization use that route.
当前配置尚未通过连续生产排程校验。|This configuration has not passed continuous production schedule validation.
中间工序|Intermediate operations
TURN 堵头|TURN Plug
TURN 隔热板|TURN Heat Shield
TURN 绑带|TURN Strap
Final 标签|Final Label
Final ICV 堵头|Final ICV Plug
Final 装箱|Final Packing
工作台|Dashboard
概览|Overview
标准工时库|Standard Time Library
基础数据|Master Data
工序分类|Operation Categories
项目管理|Project Management
项目作业|Project Work
工艺配置|Process Configuration
工艺路线配置|Process Routing
节拍分析|Cycle Time Analysis
线平衡优化|Line Balancing
导入导出|Import / Export
系统|System
系统设置|Settings
请先登录|Please sign in first
重试|Retry
燃油箱标准工时|Fuel Tank Standard Time
管理系统 V1.0|Management System V1.0
管理系统|Management System
维护标准工时、配置项目工艺、分析产线节拍|Maintain standard times, configure processes, and analyze line cycle time
登录系统|Sign In
使用管理员或只读账号访问工作台。|Sign in with an administrator or read-only account.
账号|Username
密码|Password
正在登录…|Signing in…
登录|Sign in
工艺配置有未保存的修改，请先点击「保存项目」。|There are unsaved process changes. Select Save project first.
项目有未保存的修改，确认离开？|This project has unsaved changes. Leave this page?
当前项目有未保存修改。继续创建项目？|This project has unsaved changes. Continue creating a project?
项目已创建|Project created
项目有未保存的修改，确认退出？|This project has unsaved changes. Sign out?
主导航|Main navigation
本地工作区|Local Workspace
直接使用|Ready to use
管理员|Administrator
只读用户|Read-only user
退出登录|Sign out
标准工时管理|Standard Time Management
当前项目|Current project
切换当前项目|Switch current project
暂无项目|No projects
（已归档）|(Archived)
新建项目|New project
暂无项目，请先在项目管理中新建。|No project is available. Create one in Project Management.
项目已保存|Project saved
工艺路线已发布为 V|Process route published as V
· 保存方案 V|· Saved plan V
查看当前项目的生产节拍、工位负荷及近期项目。|Review the current cycle time, station workloads, and recent projects.
标准工序|Standard operations
条|items
项目|Project
个|items
方案 V|Plan V
个工作站|stations
进入工艺配置|Open process configuration
暂无项目。|No projects available.
最近修改项目|Recently updated projects
全部项目|All projects
项目名称 / 编号|Project name / code
整线 CT（秒）|Line CT (s)
人工线平衡率|Labor balance
（人工操作时间 + 人员走动时间）÷（参与人数 × 整线 CT）。相邻作业点往返计 4 秒。|(Manual work time + operator walking time) ÷ (operators × line CT). A round trip between adjacent work points takes 4 seconds.
含走动|Includes walking
工位线平衡率|Workstation balance
各工位实际占用时间合计 ÷（工作站数 × 实际整线 CT）。同一工位的重叠作业时间只计一次。|Total occupied time across workstations ÷ (workstation count × actual line cycle time). Overlapping work at the same station is counted once.
更新时间|Updated
状态|Status
已归档|Archived
进行中|Active
暂无项目记录。|No project records.
查看当前工作区信息。|Review the current workspace.
工作区信息|Workspace information
访问方式|Access
无需登录|No sign-in required
数据保存|Data storage
本机数据库|Local database
系统版本|System version
查看当前会话和账号权限。|Review the current session and account permissions.
当前账号|Current account
角色|Role
工位待分配|Station not assigned
资源待分配|Resource not assigned
工序待选择|Operation not selected
该操作会把前序工序移到后面，请保留原有先后顺序。|This would move a predecessor after its successor. Preserve the required order.
该工位调整会拆开有前序关系的工序。请同时移动相关工序。|This move would separate dependent operations. Move the related operations together.
工序类别|Operation category
工序编号|Operation code
工位编号|Station code
执行资源编号|Resource code
工序顺序|Operation order
所选工位已不存在，请重新选择。|The selected station no longer exists. Select another station.
所选资源已不存在，请重新选择。|The selected resource no longer exists. Select another resource.
其他工序对这些工序的前序引用也将移除。|References to these operations as predecessors will also be removed.
确认删除|Confirm deletion
条工序配置？|operation assignments?
已复制|Copied
条工序配置|operation assignments
全选当前筛选结果|Select all filtered results
全选|Select all
待分配工位|Unassigned station
序号|No.
工位|Station
类别|Category
原始工序名称|Original operation name
工时（秒）|Time (s)
分配资源|Assigned resource
校验状态|Validation
操作|Actions
选择工序|Select operation
待分配|Unassigned
请选择|Select…
（快照）|(Snapshot)
正常|Valid
拖动工序|Drag operation
拖动调整顺序，分组视图可拖到其他工位|Drag to reorder; in grouped view, drag to another station
复制工序行|Copy operation row
复制|Copy
上移工序|Move operation up
上移|Move up
下移工序|Move operation down
下移|Move down
删除工序行|Delete operation row
删除|Delete
没有符合筛选条件的工序。|No operations match the filters.
暂无工序。|No operations available.
展开|Expand
折叠|Collapse
条工序|operations
人工|Labor
机器|Machine
工位 CT|Station CT
秒|s
工序编辑区|Operation editor
表格视图|Table view
按工位分组|Group by station
搜索配置工序|Search assigned operations
搜索编号或名称|Search by code or name
筛选工位|Filter stations
全部工位|All stations
撤销|Undo
已选|Selected
批量工位|Batch station
选择工位|Select station
应用工位|Apply station
批量资源|Batch resource
选择资源|Select resource
应用资源|Apply resource
批量复制|Batch copy
批量上移|Move selection up
批量下移|Move selection down
批量删除|Delete selection
清空选择|Clear selection
工序代码|Operation code
工序编码|Operation code
类别编号|Category code
类别名称|Category name
分类|Category
工位代码|Station code
资源|Resource
资源编号|Resource code
资源代码|Resource code
执行资源|Execution resource
删除空工作站|Remove empty workstation
新增工作站|Add workstation
恢复空工作站|Restore empty workstation
当前作业点没有其他符合条件的资源|No other eligible resource at this work point
执行资源代码|Execution resource code
顺序|Order
第|No.
行的带引号单元格后应为制表符或换行。|: a quoted cell must be followed by a tab or newline.
从第|Starting at row
行开始的单元格引号未闭合。|: a quoted cell has no closing quote.
所在列。|column.
每个字段请选择不同的 Excel 列。|Select a different Excel column for each field.
工序编号为空|Operation code is empty
工序不存在或已停用|Operation does not exist or is inactive
类别应为|Expected category:
工位为空|Station is empty
工位在当前项目中不存在|Station is not in this project
资源为空|Resource is empty
资源在当前项目中不存在|Resource is not in this project
顺序必须为正整数|Order must be a positive integer
列|Column
从 Excel 粘贴工序|Paste operations from Excel
取消|Cancel
确认加入配置|Add to configuration
Excel 粘贴内容|Excel clipboard content
在这里粘贴 Excel 单元格|Paste Excel cells here
列映射|Column mapping
首行是表头|First row contains headers
（可选）|(Optional)
选择列|Select column
不导入|Do not import
匹配预览|Matching preview
行可加入|rows ready to add
行需修正|rows need correction
请修正标记的问题后再加入配置。|Correct the highlighted issues before adding the rows.
工序匹配预览|Operation matching preview
源行|Source row
已匹配|Matched
请粘贴至少一行工序数据。|Paste at least one operation row.
粘贴内容后可映射列并预览工序。|Paste data to map columns and preview operations.
从 Excel 复制工序编号、工位和资源。可附上类别和顺序，工时从工时库读取。|Copy operation codes, stations, and resources from Excel. Category and order are optional. Times come from the standard time library.
本次粘贴按顺序值从小到大追加到配置末尾。顺序值相同或留空的行分别保留原有先后，留空的行排在最后。|Pasted rows are appended in ascending order. Equal order values retain their original order; blank values are placed last.
工序名称|Operation name
最终工时（秒）|Final time (s)
版本|Version
添加工序|Add operations
返回选择|Back to selection
确认添加|Confirm addition
预览添加|Preview additions
添加工序预览|Operation addition preview
目标工位|Destination station
目标资源|Destination resource
数量|Quantity
可选工序|Available operations
搜索工序|Search operations
搜索工序编号或名称|Search by operation code or name
筛选分类|Filter categories
全部分类|All categories
请输入正整数，每批最多添加|Enter a positive integer. Maximum per batch:
条。|items.
全选筛选结果|Select filtered results
选择|Select
暂无可添加的工序。|No operations are available to add.
工艺约束|Process Constraints
工艺模板|Process Templates
工位布局与工时|Station Layout & Times
方案对比|Plan Comparison
约束已保存至 V|Constraints saved as V
候选草稿已保存|Candidate draft saved
候选已应用为 V|Candidate applied as V
已从 V|Restored from V
恢复为 V|as V
· 当前保存方案 V|· Current saved plan V
优化历史|Optimization history
高级设置|Advanced settings
返回简易模式|Return to simple mode
线平衡指标|Line balance metrics
优化前|Before optimization
优化后|After optimization
目标 CT|Target CT
秒 / 件|s / unit
道工序 ·|operations ·
台设备|machines
瓶颈工位|Bottleneck stations
对比候选方案|Compare candidate plans
方案|Plan
人员 / 设备最高负荷|Highest labor / machine workload
此项目已归档。恢复后可编辑约束、运行及应用候选。|This project is archived. Restore it to edit constraints, run optimization, and apply candidates.
刷新|Refresh
优化模式|Optimization mode
自动优化|Automatic optimization
人工拖拽调整|Manual adjustment
人工草稿已保存|Manual draft saved
布局或阶段工时已保存|Layout or phase times saved
类别模板已保存|Category template saved
请先运行求解，或从优化历史打开一条记录。|Run optimization or open a record from Optimization history.
优化运行记录|Optimization runs
打开记录可查看当时的基准、参数、约束和候选草稿。|Open a run to review its baseline, settings, constraints, and candidate drafts.
运行时间|Run time
源方案|Source plan
搜索重点|Search objective
操作者|Operator
源版本已变化|Source version changed
一键优化|One-click optimization
瓶颈优化|Bottleneck optimization
旧版工位试算|Legacy station evaluation
人工调整|Manual adjustment
候选需调整|Candidate needs adjustment
查看记录|View record
暂无优化运行记录。|No optimization runs.
项目保存版本|Saved project versions
回退将从所选快照恢复工艺配置，并保存为一个新版本。|Restoring a snapshot creates a new version with that process configuration.
保存时间|Saved at
当前|Current
回退到 V|Restore V
所选记录 V|Selected record V
的输入快照|input snapshot
· 目标 CT|· Target CT
· 目标|· Target
站|stations
秒 · 迁移上限|s · Move limit
不限|Unlimited
· 随机种子|· Random seed
跨工位|Cross-station moves
允许|Allowed
限制|Restricted
· 人工重分配|· Labor reassignment
· 联动迁移|· Group moves
模板版本|Template versions
无已保存模板|No saved templates
工序|Operation
工位 / 资源|Station / resource
时间类型|Time type
直接前置实例|Immediate predecessor instances
允许工位 / 能力 / 联动|Allowed stations / capabilities / group
保存候选草稿|Save candidate draft
确认应用候选|Confirm candidate application
确认回退项目|Confirm project restoration
保存草稿|Save draft
确认应用|Confirm application
确认回退|Confirm restoration
草稿名称|Draft name
应用「|Apply “
」并保存为 V|” and save as V
？现有版本仍可在历史中恢复。|? Existing versions remain available in history.
将 V|Restore V
的工艺配置恢复为新版本 V|process configuration as new version V
工作站|Workstation
工位顺序|Station order
工序分配调整|Assignment changes
道|operations
，其中跨工位|, including cross-station moves:
整线 CT|Line CT
参与人员|Assigned operators
人|people
项目目标 CT 将从|Project target CT will change from
秒改为|s to
秒。|s.
工位负荷|Station workloads
· 实际 CT − 目标 CT|· Actual CT − target CT
合计工作量|Total workload
人工 / 设备|Labor / machines
资源占用|Resource occupancy
节拍限制|Cycle time limit
工位瓶颈|Station bottleneck
设备|Machine
人员|Operators
前序等待 / 串行排程|Precedence waiting / serial schedule
串行排程|Serial schedule
保存方案 V|Saved plan V
目标工位没有符合条件的人员或设备|No eligible operator or machine is available at the destination station
· 调整执行资源|· Change resource
联动作业|Grouped operations
· 调整同站顺序|· Change order within station
空工位移至末尾|Move empty station to the end
工位负荷看板|Station workload board
可拖动卡片试排，也可点击选择工位。|Drag cards to try a schedule, or select a station.
基于当前项目工艺配置 ·|Based on the current project's saved process configuration ·
放置到|Drop at
正在校验当前试排…|Checking the current trial…
拖动卡片调整试排，也可点击卡片选择工位或资源。|Drag cards to try an arrangement, or select a card to change its station or resource.
试排待调整，可继续拖动或保存草稿。|This trial needs changes. You can keep adjusting it or save it as a draft.
当前试排无法校验。|The current trial could not be validated.
设备绑定工序只能在原作业点调整顺序。|Equipment-bound operations can only be reordered at their original work point.
此工序已锁定或绑定组合工时，保留原分配。|This operation is locked or has linked time phases. Its assignment stays fixed.
试排已通过周期校验，目标 CT 已满足。|The trial passed cycle validation and meets the target CT.
恢复|Restore
放弃调整|Discard changes
保存人工草稿|Save manual draft
秒 · 整线 CT|s · Line CT
正在复核工位、人员、设备和工序前置关系…|Checking stations, operators, machines, and precedence…
请先在工艺配置保存工位与工序。|Save stations and operations in Process Configuration first.
作业点|Work point
· 空工位|· Empty station
道 · CT|operations · CT
秒 · 工作量|s · Workload
人工＋设备|Labor + machines
组合工时绑定|Combined time binding
已锁定|Locked
可跨站试排|Cross-station scheduling allowed
可同站调整|Reordering within station allowed
· 配置异常|· Configuration issue
联动组|Operation group
放置到末尾|Place at the end
· 当前|· Current
此工序已锁定或绑定组合工时，保留原分配与相对顺序。|This operation is locked or bound to combined time. Preserve its assignment and relative order.
移至工位首位|Move to the start of the station
调整到末尾|Move to the end
收起|Collapse
人工草稿指标|Manual draft metrics
未通过应用校验 ·|Application validation failed ·
已通过约束校验 ·|Constraints validated ·
已满足|Met
未满足|Not met
请查看草稿中的校验问题。|Review the validation issues in the draft.
此调整仍在草稿中。|These changes are still in the draft.
人员与设备占用|Operator and machine occupancy
类型|Type
工作量|Workload
利用率|Utilization
工作站合并|Station merging
设置相邻工作站合并|Merge adjacent workstations
调整历史|Adjustment history
计算依据已更新，请重新求解|Calculation basis updated. Run optimization again.
当前找到的最佳可行方案|Best feasible plan found so far
周期调度|Cyclic scheduling
已评估|Evaluated
个分配|assignments
毫秒|ms
· 已达搜索上限|· Search limit reached
工作站数量尝试结果|Station count search results
目标数量|Target count
当前搜索诊断|Search diagnostics
当前草稿未通过应用校验，请查看校验问题。|This draft did not pass application checks. Review the validation issues.
源版本 V|Source version V
已变化。应用前请从当前版本重新优化。|has changed. Optimize the current version before applying a plan.
此试算候选 CT 为|This trial candidate has a CT of
秒，超过项目目标|s, exceeding the project target of
秒。可保存草稿，正式应用前需要达到项目目标。|s. You can save a draft, but the project target must be met before application.
已通过连续生产校验|Continuous production validated
已证明当前模型和目标下最优|Optimality proven for the current model and objective
已找到可行方案，最优性尚待证明|Feasible plan found; optimality not yet proven
整站顺序|Workstation order
原方案|Original plan
草稿|Draft
工位内执行顺序|Execution order within station
无工序|No operations
资源与工程变更|Resource and engineering changes
方案操作|Plan actions
导出 Excel|Export Excel
另存方案|Save plan as
保存为新版本|Save as new version
已保存方案|Saved plans
已应用为 V|Applied as V
应用此方案|Apply this plan
优化后工序分配表|Optimized operation assignments
道有调整|operations changed
仅看变动|Changes only
工序分配|Operation assignments
工作站 CT|Workstation CT
原工位|Original station
原工作站|Original workstation
原资源|Original resource
需重算|Recalculation needed
通过|Passed
待复核|Review required
已调整|Changed
此方案的工位和资源分配未变动。|This plan has no station or resource assignment changes.
此方案没有工序。|This plan has no operations.
查看|View
项校验提示|validation messages
工序与资源约束|Operation and Resource Constraints
可设置固定工位、前置关系、人员资质和设备能力。|Set fixed stations, precedence, operator qualifications, and machine capabilities.
工位资源与资质|Station resources and qualifications
批量设置（|Batch settings (
工序表|Operation table
流程关系图|Precedence diagram
搜索约束工序|Search constrained operations
约束工位筛选|Filter constraint stations
所有工位|All stations
约束分类筛选|Filter constraint categories
所有分类|All categories
全选本页工序|Select all operations on this page
实际资源|Actual resource
直接前置|Immediate predecessors
工位适用 / 设备能力|Station eligibility / machine capability
约束状态|Constraint status
无有效工位|No eligible station
约束异常|Constraint issue
继承模板|Inherited template
可调整|Adjustable
原分配|Original assignment
编辑|Edit
没有匹配的已保存工序。|No matching saved operations.
共|Total:
上一页|Previous
下一页|Next
编辑约束 ·|Edit constraint ·
工序约束 ·|Operation constraint ·
关闭|Close
保存约束|Save constraints
当前继承|Currently inheriting
模板 V|template V
。在此保存将成为本项目覆盖。|. Saving here creates a project-specific override.
直接前置工序|Immediate predecessor operations
工位适用模式|Station eligibility mode
沿用工时记录或实际资源|Use time record or actual resource
人工占用|Operator occupancy
设备自动运行|Automatic machine run
固定工位|Fixed station
允许工位|Allowed stations
所需设备能力|Required machine capabilities
多个标签用逗号分隔|Separate multiple tags with commas
联动作业组|Operation group
锁定当前工位及资源|Lock current station and resource
额外人员资质类别|Additional operator qualifications
本项目覆盖类别模板|Project overrides category template
备注及确认依据|Notes and verification basis
已保存约束下的有效工位|Eligible stations under saved constraints
无|None
另有|Additional:
条间接前置关系|indirect precedence relations
确认更新已选的|Update the selected
条工序约束？|operation constraints?
批量设置 ·|Batch settings ·
确认批量设置|Confirm batch settings
保持现值|Keep current value
移动锁定|Movement lock
锁定|Lock
解锁|Unlock
统一设置设备能力|Set shared machine capabilities
设备能力标签|Machine capability tags
保存资源约束|Save resource constraints
所在工位|Assigned station
设备能力 / 人员资质|Machine capabilities / operator qualifications
沿用|Inherit
未分配工位|Unassigned station
设备能力|Machine capabilities
能力标签以逗号分隔|Separate capability tags with commas
人员资质|Operator qualifications
没有可显示的工序。|No operations to display.
箭头指向后续工序。点击节点编辑或拖动调整布局。|Arrows point to successor operations. Click a node to edit or drag it to adjust the layout.
缩小流程图|Zoom out diagram
放大流程图|Zoom in diagram
重置视图|Reset view
工艺流程关系图|Process precedence diagram
· 已锁定|· Locked
· 锁定|· Locked
工作站模式|Station mode
自动推荐（比较|Automatic recommendation (compare
与|and
保持当前|Keep current
指定工作站数量|Specify station count
目标工作站数量|Target station count
搜索工作站方案|Search station plans
高级搜索条件|Advanced search conditions
优化目标|Optimization objective
工作站数量优先|Station count first
平衡率优先（固定人员和工位）|Balance first (fixed operators and stations)
工作站与人员综合优化|Combined station and staffing optimization
最少工作站|Minimum stations
最多工作站|Maximum stations
允许合并工作站|Allow station merging
允许启用已配置的备用工作站|Allow configured standby stations
允许重分配有资质的操作员|Allow reassignment of qualified operators
每行填写一个资源编号和阶段秒数，以空格分隔。|Enter a resource code and phase seconds on each line, separated by a space.
工位布局|Station layout
维护实际作业点和已核实的人员可达位置。|Maintain actual work points and verified operator reachability.
新增备用工作站|Add standby workstation
已启用|Enabled
备用 / 停用|Standby / inactive
工作站编号已存在，请从列表选择。|This station code already exists. Select it from the list.
人工与设备组合工时|Combined operator and machine times
组合工时工序|Operation with combined times
阶段顺序|Phase order
保存工时拆分|Save time breakdown
工作站编号|Workstation code
工作站名称|Workstation name
物理位置|Physical location
备用站插入顺序|Standby station insertion order
已核实可到岗人员|Verified available operators
位置可支持的设备能力|Machine capabilities supported at this location
保存工位布局|Save station layout
类别模板|Category templates
工艺类别|Process category
保存项目工序后即可生成类别模板建议。|Save project operations to generate category template suggestions.
· 模板 V|· Template V
· 初始建议|· Initial suggestion
自动建议来自当前项目和标准工时库。|Automatic suggestions use the current project and standard time library.
批量启用完整规则|Enable complete rules in batch
保存中…|Saving…
保存模板|Save template
工位条件|Station conditions
时间类型 / 移动|Time type / movement
未设置|Not set
按条件移动|Move under conditions
标准工序版本有更新|Standard operation version updated
未启用|Disabled
编辑规则|Edit rule
查看规则|View rule
· 规则|· Rule
选择时间类型|Select time type
工位适用条件|Station eligibility conditions
允许的工位编号|Allowed station codes
逗号分隔|Comma-separated
设备能力要求|Machine capability requirements
工序类别编号，逗号分隔|Operation category codes, comma-separated
确认依据|Verification basis
允许按规则调整|Allow adjustments under this rule
启用此模板规则|Enable this template rule
A 最小改动|A Minimum changes
B 平衡率优先|B Balance first
C 人员精简|C Reduce operators
指定工位|Selected stations
全部候选|All candidates
设备能力匹配|Matching machine capabilities
最少工作站优化|Minimize stations
最少人员优化|Minimize operators
综合优化 · 人数优先|Combined · Operators first
综合优化 · 站数优先|Combined · Stations first
综合优化 · 多方案权衡|Combined · Trade-off plans
瓶颈工位优化|Optimize bottleneck stations
正在求解|Optimizing
已找到可行候选|Feasible candidates found
工序或资源配置需要调整|Operation or resource configuration needs adjustment
未找到满足约束的可行方案|No feasible plan satisfies the constraints
未找到更优可行方案|No better feasible plan found
搜索到时限，尚未找到可行候选|Time limit reached without a feasible candidate
已取消求解|Optimization cancelled
求解失败|Optimization failed
标准工时库-已选.|Standard-Time-Selection.
标准工时已保存|Standard time saved
确认|Confirm
停用|Deactivate
启用|Activate
按工序分类顺序显示。点击表头可调整同类别内的排序。|Displayed in category order. Click a column header to sort within each category.
下载模板|Download template
导入工时|Import times
按当前筛选导出|Export filtered results
导出 CSV|Export CSV
新增工序|New operation
筛选状态|Filter status
全部状态|All statuses
不可选|Unavailable
导出所选 Excel|Export selection to Excel
导出所选 CSV|Export selection to CSV
全选本页|Select this page
备注|Notes
修改时间|Modified
分类停用|Category inactive
详情与变更记录|Details and change history
编辑工序|Edit operation
复制工序|Copy operation
没有符合条件的工序。|No matching operations.
每页|Per page
每页条数|Items per page
页|Page
导入标准工时|Import standard times
编辑标准工时|Edit standard time
新增标准工时|New standard time
确认保存并停用该工序？|Save and deactivate this operation?
保存标准工时|Save standard time
中文名称|Chinese name
最终标准工时（秒）|Final standard time (s)
变更原因|Reason for change
最终标准工时|Final standard time
编号|Code
原始名称|Original name
分类编号|Category code
旧版资源备注|Legacy resource note
待确认|To be confirmed
秒 · V|s · V
项目引用|Project references
当前无项目引用。|No project references.
变更记录|Change history
字段|Field
修改前|Before
修改后|After
时间|Time
原因|Reason
暂无变更记录。|No change records.
确认停用该类别？该类别下的工序将无法新增到项目。|Deactivate this category? Its operations will no longer be available for new assignments.
工序分类已保存|Operation category saved
维护工序分类及其在工序选择器中的显示顺序。|Maintain operation categories and their order in operation selectors.
新增分类|New category
分类编码|Category code
搜索分类|Search categories
搜索分类编码或名称|Search by category code or name
筛选分类状态|Filter category status
已停用|Disabled
没有符合条件的分类。|No matching categories.
删除分类|Delete category
删除工序分类|Delete operation category
工序分类已删除|Operation category deleted
确认删除以下工序分类？|Delete the following operation category?
删除后无法恢复。仅可删除没有工序且未被历史方案或工艺规则引用的分类。|This cannot be undone. Only empty categories with no saved-plan or process-rule references can be deleted.
分类记录已更新，请刷新后重新确认删除|The category has changed. Refresh and confirm deletion again
该分类下仍有工序，不能删除；请先调整工序所属分类或停用该分类。|This category still contains operations and cannot be deleted. Move its operations to another category or deactivate it.
该分类已被历史方案或工艺规则引用，不能删除；请使用停用。|This category is referenced by saved plans or process rules and cannot be deleted. Deactivate it instead.
显示名称|Display name
排序|Sort order
暂无工序分类。|No operation categories.
编辑工序分类|Edit operation category
新增工序分类|New operation category
保存分类|Save category
新增|New
更新|Update
跳过|Skip
错误|Error
导入完成 · 新增|Import complete · Added
条，更新|items, updated
下载标准工时导入模板|Download standard time import template
选择导入文件|Select import file
允许更新已存在的工序编号|Allow updates to existing operation codes
解析并预览|Parse and preview
确认导入|Confirm import
正在处理文件…|Processing file…
行号|Row
旧工时（秒）|Old time (s)
新工时（秒）|New time (s)
说明|Description
文件中没有数据行。|The file has no data rows.
批量维护标准工时。项目计算报告可在节拍分析中下载。|Maintain standard times in bulk. Download project reports from Cycle Time Analysis.
标准工时库导出|Standard time library export
全库 Excel|Complete library Excel
全库 CSV|Complete library CSV
空白导入模板|Blank import template
批量导入|Bulk import
导出已保存方案|Export saved plan
保存为方案|Save as plan
导入方案|Import plan
导入工艺配置方案|Import process configuration plan
保存方案|Save plan
方案名称|Plan name
还没有可导入的工艺配置方案。|There are no process configuration plans to import yet.
选择工艺配置方案|Choose a process configuration plan
请选择方案|Select a plan
导入将替换以下项目的工序、工位和资源配置，并保存为新版本。|Import replaces the operations, stations, and resources for the project below and saves a new version.
原配置可在保存记录查看。项目名称、编号和目标 CT 保持原值。|The previous configuration is available in saved versions. The project name, code, and target CT are preserved.
已保存工艺配置方案|Saved process configuration plan
保存记录|Saved versions
请先保存当前修改|Save current changes first
复制项目|Copy project
检查基础工时更新|Check standard time updates
保存项目|Save project
此项目已归档。恢复后即可编辑。|This project is archived. Restore it to enable editing.
项目参数|Project parameters
未保存|Unsaved
已保存|Saved
已保存 · V|Saved · V
正在重算…|Recalculating…
整线 CT 超出目标|Line CT exceeds the target by
最高负荷人员|Highest workload operators
最高负荷机器|Highest workload machines
实际与目标 CT 差值|Actual CT minus target CT
初步达成|Target met
待改善|Improvement needed
跨工位共享资源约束|Cross-station shared resource constraint
工序配置明细|Operation configuration
条工序 ·|operations ·
个工位 ·|stations ·
个资源|resources
工位管理|Station management
资源管理|Resource management
添加空白行|Add blank row
粘贴导入|Paste import
工时列为项目引用快照。|Times are snapshots referenced by this project.
机器人统一使用机器编号，例如 M1。|Use machine codes such as M1 for robots.
OP 编号用于人工，M 编号用于机器。|Use OP codes for operators and M codes for machines.
编号已存在。|This code already exists.
编号不能为空或重复。|Codes must be nonempty and unique.
该编号已被工序引用。请先调整对应工序分配。|This code is referenced by an operation. Update the operation assignment first.
确认移除|Confirm removal
完成|Done
资源类型|Resource type
人工（OP）|Operator (OP)
机器（M）|Machine (M)
新工位编号|New station code
新资源编号|New resource code
添加工位|Add station
添加资源|Add resource
工序数|Operation count
修改编号|Change code
确定|OK
改编号|Change code
移除|Remove
暂无|None
工位和资源的修改会随项目一起保存。|Station and resource changes are saved with the project.
工业化工程管理平台|Industrial Engineering Management Platform
待配置|Not configured
模块已建立|workspace created
具体功能和业务流程将在下一步配置。|Features and business workflows will be configured in the next step.
按目标站数合并相邻站，保持完整工艺段和当前人数。|Merge adjacent stations to the target count while retaining complete process segments and current staffing.
保持工序作业点，利用设备自动运行时间跨站调配人员。|Keep work points and reassign operators across stations during automatic machine runs.
综合优化|Combined optimization
一起比较站数、人数和调整后的节拍。|Compare station count, operator count, and the resulting cycle time.
在瓶颈及相邻点位内调整，优先降低整线 CT。|Adjust bottleneck and adjacent work points to reduce line CT first.
选择优化目标|Select optimization objective
目标工作站数|Target station count
工作站数设置|Station count setting
人员数量设置|Staff count setting
目标人员数量|Target staff count
自动求解|Solve automatically
手动指定|Set manually
综合优化策略|Combined optimization strategy
本次目标 CT（秒 / 件）|Trial target CT (s / unit)
人工线平衡率上限（%）|Labor balance limit (%)
人工线平衡率上限|Labor balance limit
开始优化|Start optimization
取消求解|Cancel optimization
正在求解并检查连续生产排程…|Optimizing and validating the continuous production schedule…
标准工时与产线优化|Standard Time & Line Balancing
包装方案设计|Packaging Design
工业化培训|Industrialization Training
报价|Quotation
平台导航|Platform navigation
平台首页|Platform home
使用说明|User guide
选择工作模块|Choose a workspace
进入模块|Open workspace
标准工时、包装设计、工业化培训与报价的统一入口。|One place for standard time, packaging design, industrialization training, and quotations.
维护标准工时、配置工艺路线，分析生产节拍并优化线平衡。|Maintain standard times, configure process routes, analyze cycle times, and balance production lines.
生成纸箱、围板箱和料架包装方案，查看三维装箱效果。|Generate carton, pallet box, and rack packaging plans and inspect the 3D loading preview.
培训课程、学习资料与实施流程。|Training courses, learning materials, and implementation workflows.
项目成本测算与报价流程。|Project cost estimation and quotation workflows.
包装方案设计暂不可用|Packaging Design is currently unavailable
请在项目根目录运行|From the project root, run
构建平台。|to build the platform.
载入方案并替换尚未保存的修改？|Load this plan and replace unsaved changes?
分支|Branch
连线会形成循环，请调整前置关系。|This link would create a cycle. Adjust the precedence relations.
历史草稿|Draft history
载入标准方案|Load standard plan
保存路线草稿|Save route draft
已移除工序（|Removed operations (
恢复为独立工序|Restore as independent operation
产品路线设置|Product route settings
组内工序共享前后关系。实际作业从工艺配置选择。|Operations in a group share predecessors and successors. Select actual work in Process Configuration.
添加分支组|Add branch group
分支名称|Branch name
组内工序|Group operations
· 工艺配置已选|· Selected in process configuration
标准路线可先保存。到工艺配置选择工序后即可试算节拍。|You can save the standard route now. Select operations in Process Configuration to calculate cycle time.
移除分支组|Remove branch group
自由工序规则|Free operation rules
自由工序池|Free Operation Pool
草稿试算|Draft preview
来源|Source
来源已变化|Source changed
待调整分配|Assignment adjustment needed
可试算|Ready for preview
查看草稿|View draft
道工序待分配，完成后可试算 CT。|operations need assignments before CT can be calculated.
应用路线后，下次优化将按这版优先级排程。|After applying this route, future optimization will use this precedence order.
工艺配置已选|Selected in process configuration
道工序参与试算|operations included in the preview
原草稿包含|The original draft contains
道工序。可加载到编辑器，按当前工艺配置重新保存。|operations. Load it into the editor and save against the current process configuration.
加载到编辑器|Load into editor
应用路线|Apply route
放回分支组|Return to branch group
从路线移除|Remove from route
标准工时|Standard time
当前工位 / 执行资源|Current station / resource
未选|Not selected
直接后置|Immediate successors
约束|Constraints
自由工序已确认|Free operation verified
自由工序待核实|Free operation needs verification
分支组工序|Branch group operation
按现有项目约束|Use current project constraints
项目能力要求|Project capability requirements
已核实|Verified
待核实|Needs verification
删除自由工序|Delete free operation
从路线移除工序|Remove operation from route
删除工序|Delete operation
移除工序|Remove operation
将|Move
从路线图移出，工艺配置中的作业清单单独维护。|out of the route diagram. Maintain the actual work list in Process Configuration.
确认发布工艺路线|Confirm process route publication
将工序优先级发布为 V|Publish operation precedence as V
。线平衡优化以工艺配置的工序清单为准。|. Line balancing uses the operations in Process Configuration.
从标准工时库添加自由工序|Add free operation from standard time library
从标准工时库新增工序|Add operation from standard time library
加入自由工序池|Add to free operation pool
加入路线草稿|Add to route draft
编号、名称或类别|Code, name, or category
刷新工时库|Refresh time library
正在读取工时库…|Loading time library…
没有匹配的工序|No matching operations
多个值用逗号分隔|Separate multiple values with commas
拖到流程图可加入路线草稿|Drag into the diagram to add to the route draft
未加入路线|Not in route
从自由工序池删除|Delete from free operation pool
当前路线|Current route
未使用|Not used
同级工序框|Peer operation box
同级|Peer
移到|Move
之前|before
之后|after
前|Before
后|After
工艺流程图|Process Flow Diagram
拖到另一个节点可建立连线，点击箭头可移除连线。|Drag to another node to create a link; click an arrow to remove it.
设置产品路线|Configure product route
撤销上一步|Undo last action
连线模式|Link mode
多选|Multi-select
拖入工序|Drag operations here
查看自由工序规则|View free operation rules
手动添加|Add manually
未连线工序|Unlinked Operations
拖入工艺链可指定顺序。|Drag into a process chain to set the order.
到|to
同级工序|Peer operations
新增工序并拖入路线建立先后关系。|Add operations and drag them into the route to set precedence.
添加规则|Add rule
移除此规则|Remove this rule
允许移动|Allow moves
项目编号|Project code
项目名称|Project name
目标 CT（秒 / 件）|Target CT (s / unit)
产品型号 / 描述|Product model / description
项目备注|Project notes
（工时更新）|(Time update)
（副本）|(Copy)
应用并新建方案|Apply and create plan
确认复制|Confirm copy
创建项目|Create project
创建方式|Creation method
从空白创建|Create blank project
复制已有项目|Copy existing project
来源项目|Source project
请选择来源项目|Select source project
旧值（秒）|Old value (s)
新值（秒）|New value (s)
差值（秒）|Difference (s)
可应用|Available
已停用|Inactive
当前项目引用的基础工时已是最新版本。|This project already references the latest standard times.
归档|Archive
项目已恢复|Project restored
项目已归档|Project archived
项目已删除|Project deleted
维护各项目的工艺配置、目标节拍和历史方案。|Manage process configurations, cycle time targets, and project history.
搜索项目|Search projects
搜索项目编号或名称|Search by project code or name
清空搜索|Clear search
个项目|projects
最后修改|Last modified
配置|Configure
编辑项目|Edit project
历史记录|History
恢复项目|Restore project
归档项目|Archive project
删除项目|Delete project
没有找到匹配的项目。|No matching projects.
暂无已归档项目。|No archived projects.
暂无进行中的项目。|No active projects.
确定删除|Delete
标准工时库及其他项目继续保留。|The standard time library and other projects are retained.
项目信息已保存|Project information saved
保存修改|Save changes
项目方案 V|Project plan V
项目保存记录|Project version history
返回记录|Back to history
历史计算口径。|Historical calculation model.
工时快照（秒）|Time snapshot (s)
引用版本|Referenced version
CT（秒）|CT (s)
查看快照|View snapshot
整线 UPH|Line UPH
件 / 小时|units / hour
工作站数|Station count
参与操作人员|Assigned operators
人员数量|Operator count
工位节拍|Station cycle times
各工位 CT（秒 / 件）|Station CT (s / unit)
工位节拍柱状图|Station cycle time chart
目标达成|Target achievement
实际与目标差值|Actual minus target
目标 UPH|Target UPH
操作员负荷|Operator workloads
按人员汇总各工位人工工时（秒）|Labor time summed across stations for each operator (s)
最高负荷|Highest workload
暂无人工负荷|No operator workload
操作员负荷图|Operator workload chart
工位节拍明细|Station cycle time details
瓶颈|Bottleneck
执行关系待确认|Execution relations need verification
暂无有效工位节拍|No valid station cycle times
操作员负荷明细|Operator workload details
操作员|Operator
暂无有效人工负荷|No valid operator workloads
机器负荷|Machine workloads
按机器汇总各工位工时|Time summed across stations for each machine
道工序|operations
设备负荷|Machine workloads
优化后最高负荷|Highest workload after optimization
数据|Data
优化前后对比|Before / After Comparison
明细|Details
优化前（秒）|Before (s)
优化后（秒）|After (s)
返回路线草稿|Back to route draft
保存分配并返回试算|Save assignments and return to preview
路线草稿工序分配|Route Draft Assignments
来源 V|Source V
· 分配结果保存到路线草稿|· Assignments are saved in the route draft
标准工时（秒）|Standard time (s)
该草稿没有新增工序。|This draft has no added operations.
操作失败，请重试|Operation failed. Try again.
操作失败，请检查连接并重试|Operation failed. Check the connection and try again.
正在加载…|Loading…
当前保存方案尚未通过连续生产排程校验，上方为现有计算结果。请核对工艺优先级和资源设置后运行优化。|The saved plan has not passed continuous production validation. The values above are its existing results. Check precedence and resource settings, then run optimization.
拖动卡片调整工序和人员分配，预览会校验连续生产排程。|Drag cards to adjust operation and operator assignments. The preview validates continuous production scheduling.
合并搜索基于当前保存版本。可先保存此人工草稿以保留调整。|Merging uses the current saved version. Save this manual draft first to retain adjustments.
按住 Ctrl 或 Command 多选。间接前置工序由系统推导。|Hold Ctrl or Command to select multiple items. Indirect predecessors are inferred automatically.
设备按安装点排程。人员可按资质跨站，资源占用和工序先后共同决定能否并行。|Machines are scheduled at their installed locations. Qualified operators may work across stations. Resource occupancy and precedence determine concurrency.
此入口沿用历史站内计算规则。连续生产排程请在首页选择优化目标。|This entry uses legacy within-station calculations. Select an objective on the main page for continuous production scheduling.
按实际发生顺序填写。每行一个资源和阶段秒数，阶段总和须等于原标准工时。自动优化会分别安排这些阶段的资源占用。|Enter phases in execution order, one resource and duration per line. The durations must sum to the original standard time. Optimization schedules resource occupancy for each phase.
已启用的规则可由相同标准工序版本的项目继承。项目规则优先。|Enabled rules can be inherited by projects using the same standard operation version. Project rules take priority.
确认导入？系统将写入预览中的新增和更新行，错误行将跳过。|Confirm import? New and updated preview rows will be saved; invalid rows will be skipped.
上传 Excel、UTF-8 CSV 或种子 JSON。预览后确认写入。|Upload Excel, UTF-8 CSV, or seed JSON. Review the preview before confirming the import.
工序编辑区支持 Ctrl+C 复制、Ctrl+V 粘贴、Delete 删除和 Ctrl+Z 撤销。|The operation editor supports Ctrl+C to copy, Ctrl+V to paste, Delete to remove, and Ctrl+Z to undo.
目标工序没有前后约束可共享。请选择工艺链上的节点设置同级。|The target operation has no precedence to share. Choose a node in a process chain to create peers.
可通过「撤销上一步」或「已移除工序」恢复，标准工时库中的工序仍保留。|Restore it with Undo last action or Removed operations. The operation remains in the standard time library.
道。拖动任一已选工序，放到「前」或「后」时按选择顺序插入。|operations. Drag any selected operation before or after a node to insert them in selection order.
拖动组名或工序名可调整前后或同级。池中工序可拖到一行右侧空白，接到该行末尾。|Drag a group or operation to change its order or make it a peer. Drop a pool operation in the space at a row's right edge to append it.
可应用的新版工时将写入新方案。已停用的工序沿用原快照。|Available updated times are saved in a new plan. Inactive operations retain their original snapshots.
归档会保留项目配置和历史方案，暂停编辑，之后可恢复。|Archiving retains configurations and history, disables editing, and can be reversed later.
项目配置、历史版本、路线草稿及优化记录将永久删除，无法恢复。|Project configurations, versions, route drafts, and optimization records will be permanently deleted. This cannot be undone.
路线草稿已应用或项目版本已有更新。请返回工艺路线配置，按当前版本重新保存草稿。|The route draft was applied or the project version changed. Return to Process Routing and save a new draft against the current version.
项目不存在|Project does not exist
项目已归档或已有更新，请刷新后重试|The project is archived or has changed. Refresh and try again.
项目已有更新，请刷新后重试|The project has changed. Refresh and try again.
编号重复或数据已被其他会话修改，请刷新后重试|The code already exists or another session changed the data. Refresh and try again.
请求缺少系统标识|The request is missing the application identifier
仅管理员可以执行此操作|Only administrators can perform this action
账号或密码错误|Incorrect username or password
当前工作区无需登录|This workspace does not require sign-in
目标 CT 必须大于 0 且最多三位小数。|Target CT must be positive and have at most three decimal places.
工序配置存在错误，请修正后再计算。|Correct the operation configuration before calculating.
尚未配置工序，请先添加工序及资源。|No operations configured. Add operations and resources first.
同站按前序排程，同资源顺序占用。需串行的工位按执行顺序完成各工序。|Operations follow precedence within each station and use each resource sequentially. Serial stations execute operations in order.
未通过|Failed
前序|Predecessor
后序|Successor
前置|Precedence
中间工序|Intermediate operations
堵头|Plugs
隔热板|Heat shield
绑带|Straps
标签|Label
装箱|Packing
挡头|Stopper
件|units
工作站数量优化|Optimize station count
暂无匹配项目|No matching projects
信息|Information
为必填项|is required
须大于 0|must be greater than 0
最多保留三位小数|allows at most three decimal places
请输入有效数值|enter a valid number
须为有限数值|must be a finite number
数值超出范围|value is out of range
整数位数超出范围|too many integer digits
不能为空|must not be empty
超出最大长度|exceeds the maximum length
数值低于允许范围|value is below the allowed minimum
格式不正确|has an invalid format
输入|Input
名称|Name
编号重复|Duplicate code
项目正在求解，请先取消或等待求解完成后再删除|Optimization is running. Cancel it or wait for completion before deleting the project
项目已有更新，请刷新后重新确认删除|The project has changed. Refresh and confirm deletion again
工艺依据已更新，请重新求解|Process rules updated. Run optimization again
删除标准工时|Delete standard time
标准工时已删除|Standard time deleted
确认删除以下标准工时？|Delete the following standard time record?
删除后无法恢复，其变更记录也会一并清理。|This cannot be undone. Its change history will also be deleted.
已被引用的工序不能删除，请使用「停用」。|Referenced operations cannot be deleted. Use Disable instead.
工时记录已更新，请刷新后重新确认删除|The standard time record has changed. Refresh and confirm deletion again
该工序已被项目、历史方案或工艺规则引用，不能删除；请使用停用。|This operation is referenced by a project, a saved plan or process rules and cannot be deleted. Use Disable instead.
`;

export const messages = new Map<string, string>(copy.trim().split('\n').map(line => {
  const separator = line.indexOf('|');
  return [line.slice(0, separator), line.slice(separator + 1)];
}));
