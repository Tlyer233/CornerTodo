import { ElectronAPI } from '@electron-toolkit/preload'

interface CreateTaskEntity {
  taskGroup: string
  taskContext: string
  counterValue?: number
} // preload 声明文件内联最小任务创建结构，避免 node 侧类型检查再去加载渲染层带运行时代码的模块

interface TaskGroupEntity {
  groupId: string
  taskGroup: string
  taskGroupColor: string
  groupType: 'normal' | 'counter'
  counterInitialValue: number
  counterUnit: string
  usageCount?: number
} // preload 声明文件只保留任务组跨进程通信真正需要的字段，避免把渲染层工具函数一起卷进 node typecheck

interface TodoTask {
  finished: boolean
  taskContext: string
  counterValue?: number
  taskGroupInfo?: TaskGroupEntity
  taskTime: string
  completedTime?: string
  subtasks?: TodoTask[]
} // preload 声明文件内联任务实体结构，让主进程和渲染层在类型层面继续共享同一份核心字段语义

interface HistoricalPendingTaskItem {
  sourceDateKey: string
  sourceIndex: number
  task: TodoTask
  pendingSubtasks?: TodoTask[]
} // 历史未完成任务列表声明同样在 preload 侧独立内联，避免把渲染层运行时代码引入 node 编译链路

interface MoveHistoricalTaskToTodayResult {
  moved: boolean
  message: string
} // 历史任务移动结果只保留成功标记和提示文案，足够支撑当前跨进程返回类型

interface AppUpdateStatus {
  phase: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'unsupported'
  message: string
  version: string
  percent: number
} // 自动更新状态声明在 preload 类型文件内联维护，保证渲染层调用更新桥接时能拿到完整状态提示和进度字段

interface FeishuAuthStatus {
  hasAppConfig: boolean
  hasAccessToken: boolean
  hasRefreshToken: boolean
  isAccessTokenValid: boolean
  isRefreshing: boolean
  isManualAuthRequired: boolean
  appId: string
  appSecret: string
  scope: string
  message: string
  accessTokenExpiresAt: number | null
  refreshTokenExpiresAt: number | null
} // 飞书认证状态声明单独在 preload 类型文件内联维护，保证渲染层能拿到配置、token 和人工重授权所需的最小快照

interface WindowApi {
  // ======================= 置顶窗口 ==============================
  getPinState: () => Promise<boolean> // 获取主进程真实置顶状态
  togglePinState: () => Promise<boolean> // 切换置顶并返回最新状态

  // ======================= 打开新增任务窗口 ==============================
  openTaskCreateWindow: () => Promise<void> // 打开居中的新建任务 Electron 子窗口
  openReportPanelWindow: () => Promise<void> // 打开居中的报告面板 Electron 子窗口
  openTestPanelWindow: () => Promise<void> // 打开居中的测试面板 Electron 子窗口
  submitCreateTask: (taskPayload: CreateTaskEntity) => Promise<void> // 提交新建任务窗口采集到的组别和任务名称


  readTaskGroups: () => Promise<TaskGroupEntity[]> // 读取固定 TaskGroup.json 中的全部任务组配置
  saveTaskGroups: (taskGroups: TaskGroupEntity[]) => Promise<TaskGroupEntity[]> // 批量保存固定任务组文件并返回最新任务组列表
  createTaskGroup: (taskGroup: TaskGroupEntity) => Promise<TaskGroupEntity[]> // 新建单个任务组并返回最新任务组列表
  updateTaskGroup: (sourceGroupId: string, taskGroup: TaskGroupEntity) => Promise<TaskGroupEntity[]> // 按 groupId 更新任务组配置并返回最新任务组列表
  deleteTaskGroup: (groupId: string) => Promise<TaskGroupEntity[]> // 删除指定任务组并返回最新任务组列表
  readTodoTasksByDate: (dateKey: string) => Promise<TodoTask[]> // 读取指定日期的任务列表
  saveTodoTasksByDate: (dateKey: string, tasks: TodoTask[]) => Promise<string> // 保存指定日期的任务列表并返回落盘路径
  deleteTodoTasksByDate: (dateKey: string) => Promise<void> // 删除指定日期的任务文件
  listTodoDateFiles: () => Promise<string[]> // 获取当前全部已持久化的每日任务文件
  listHistoricalPendingTasks: () => Promise<HistoricalPendingTaskItem[]> // 获取历史未完成顶层任务列表，并保留来源日期和顶层索引
  moveHistoricalTaskToToday: (sourceDateKey: string, sourceIndex: number) => Promise<MoveHistoricalTaskToTodayResult> // 把指定来源文件里的顶层任务移动到今天文件
  getTodoStorageLocation: () => Promise<{ storageDir: string; usesDefault: boolean }> // 获取当前生效任务存储目录，便于页面显示当前路径语义
  selectTodoStorageLocation: () => Promise<{ changed: boolean; storageDir: string; usesDefault: boolean }> // 打开系统目录选择器并切换全局任务存储目录
  openTodoStorageLocation: () => Promise<{ opened: boolean; storageDir: string; message: string }> // 打开当前生效任务存储目录，便于用户直接查看文件
  getGitSyncStatus: () => Promise<{ isConfigured: boolean; isSyncing: boolean; hasPendingSync: boolean; remoteUrl: string; branch: string; lastMessage: string; lastResult: 'idle' | 'success' | 'warning' | 'error' }> // 获取 Git 同步当前状态，便于页面控制按钮 loading 和首配交互
  configureGitSyncRemoteAndSync: (remoteUrl: string) => Promise<{ success: boolean; message: string }> // 首次保存 HTTPS 远程地址后立即执行首次同步
  manualGitSync: () => Promise<{ success: boolean; message: string }> // 已配置远程地址后手动执行一次完整 Git push
  getFeishuAuthStatus: () => Promise<FeishuAuthStatus> // 获取飞书认证当前状态快照，便于页面决定是否弹配置框和是否需要人工重授权
  saveFeishuAuthConfigAndAuthorize: (appId: string, appSecret: string) => Promise<{ success: boolean; requiresConfig?: boolean; message: string }> // 保存飞书 App ID / App Secret 后立即自动打开浏览器授权页
  startFeishuAuthorizationFlow: () => Promise<{ success: boolean; requiresConfig?: boolean; message: string }> // 已有配置时手动重新拉起浏览器飞书授权流程
  listFeishuPendingTasks: () => Promise<{ success: boolean; requiresConfig?: boolean; requiresAuthorization?: boolean; message: string; response?: unknown }> // 读取飞书全部未完成待办并返回聚合后的原始响应，供浏览器控制台直接打印
  listFeishuSections: () => Promise<{ success: boolean; requiresConfig?: boolean; requiresAuthorization?: boolean; message: string; sections?: { guid: string; name: string; is_default: boolean; [key: string]: unknown }[] }> // 查询 my_tasks 下所有任务分组
  listFeishuSectionTasks: (sectionGuid: string) => Promise<{ success: boolean; message: string; tasks?: { guid: string; summary?: string; completed_at?: string; [key: string]: unknown }[] }> // 查询指定分组的全部任务
  listFeishuTaskSubtasks: (taskGuid: string) => Promise<{ success: boolean; message: string; subtasks?: { guid: string; summary?: string; completed_at?: string; [key: string]: unknown }[] }> // 查询指定主任务的子任务
  getAppUpdateStatus: () => Promise<AppUpdateStatus> // 获取当前自动更新状态快照，便于页面初始化时恢复最近一次检查或下载进度
  checkAppForUpdates: () => Promise<AppUpdateStatus> // 手动发起应用更新检查，并返回主进程当前最新状态
  onTaskCreated: (callback: (taskPayload: CreateTaskEntity) => void) => () => void // 监听新建任务子窗口提交结果，并返回解绑函数
  onTaskGroupsChanged: (callback: () => void) => () => void // 监听任务组新增、改名、删除后的统一刷新事件，并返回解绑函数
  onTodayTasksChanged: (callback: () => void) => () => void // 监听历史任务移到今日后的统一刷新事件，并返回解绑函数
  onGitSyncStatusChanged: (callback: (status: { isConfigured: boolean; isSyncing: boolean; hasPendingSync: boolean; remoteUrl: string; branch: string; lastMessage: string; lastResult: 'idle' | 'success' | 'warning' | 'error' }) => void) => () => void // 监听 Git 同步状态变化，保证按钮 loading 和禁用状态实时刷新
  onFeishuAuthStatusChanged: (callback: (status: FeishuAuthStatus) => void) => () => void // 监听飞书认证状态变化，保证配置框和按钮说明实时回显主进程真实状态
  onFeishuManualAuthRequired: (callback: (payload: { reason: string }) => void) => () => void // 监听飞书 refresh_token 失效后的人工重授权提示事件，并返回解绑函数
  onAppUpdateStatusChanged: (callback: (status: AppUpdateStatus) => void) => () => void // 监听自动更新状态变化，保证检查中、下载中和即将安装等状态能实时回显到页面
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: WindowApi
  }
}
