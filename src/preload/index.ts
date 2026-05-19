import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

interface CreateTaskEntity {
  taskGroup: string
  taskContext: string
  counterValue?: number
} // preload 侧内联任务创建结构，避免 node 类型检查继续追到渲染层工具模块里的 window.api 调用

interface TaskGroupEntity {
  groupId: string
  taskGroup: string
  taskGroupColor: string
  groupType: 'normal' | 'counter'
  counterInitialValue: number
  counterUnit: string
  usageCount?: number
} // preload 侧只保留跨进程真正需要的任务组字段，避免引入渲染层运行时代码造成 node 编译链路污染

interface TodoTask {
  finished: boolean
  taskContext: string
  counterValue?: number
  taskGroupInfo?: TaskGroupEntity
  taskTime: string
  completedTime?: string
  subtasks?: TodoTask[]
} // preload 侧内联任务实体结构，保证主进程 IPC 返回类型仍然清晰可读且不依赖 renderer 模块

interface HistoricalPendingTaskItem {
  sourceDateKey: string
  sourceIndex: number
  task: TodoTask
  pendingSubtasks?: TodoTask[]
} // 历史未完成任务类型在 preload 内联定义，避免 node 侧类型检查再进入渲染层 helper 文件

interface MoveHistoricalTaskToTodayResult {
  moved: boolean
  message: string
} // 历史任务移动结果只保留当前 IPC 真实返回字段，保持 preload 类型依赖最小

interface AppUpdateStatus {
  phase: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'unsupported'
  message: string
  version: string
  percent: number
} // 自动更新状态在 preload 侧内联声明，保证渲染层能直接拿到检查、下载和安装进度所需的最小字段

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
} // 飞书认证状态在 preload 侧内联声明，便于渲染层直接驱动配置弹窗、提示文案和手动重授权交互

// 暴露给render的接口
const api = {
  getPinState: (): Promise<boolean> => ipcRenderer.invoke('window:get-pin-state'), // 读取主进程真实置顶状态
  togglePinState: (): Promise<boolean> => ipcRenderer.invoke('window:toggle-pin'), // 切换置顶并返回切换后的真实状态
  openTaskCreateWindow: (): Promise<void> => ipcRenderer.invoke('window:open-task-create'), // 主页面顶部新增按钮打开居中的新建任务子窗口
  openReportPanelWindow: (): Promise<void> => ipcRenderer.invoke('window:open-report-panel'), // 主页面顶部打开报告按钮打开居中的报告子窗口
  openTestPanelWindow: (): Promise<void> => ipcRenderer.invoke('window:open-test-panel'), // 测试按钮打开居中的测试面板子窗口
  submitCreateTask: (taskPayload: CreateTaskEntity): Promise<void> => ipcRenderer.invoke('todo:create-task-submit', taskPayload), // 新建任务窗口把组别和任务名称提交给主进程转发回主页面
  readTaskGroups: (): Promise<TaskGroupEntity[]> => ipcRenderer.invoke('task-group:read'), // 读取固定 TaskGroup.json 中的全部任务组配置
  saveTaskGroups: (taskGroups: TaskGroupEntity[]): Promise<TaskGroupEntity[]> => ipcRenderer.invoke('task-group:save', taskGroups), // 批量保存任务组配置时统一覆盖固定任务组文件
  createTaskGroup: (taskGroup: TaskGroupEntity): Promise<TaskGroupEntity[]> => ipcRenderer.invoke('task-group:create', taskGroup), // 新建任务组时立即写入固定任务组文件并返回最新列表
  updateTaskGroup: (sourceGroupId: string, taskGroup: TaskGroupEntity): Promise<TaskGroupEntity[]> => ipcRenderer.invoke('task-group:update', sourceGroupId, taskGroup), // 更新任务组时统一按 groupId 定位并写回固定文件
  deleteTaskGroup: (groupId: string): Promise<TaskGroupEntity[]> => ipcRenderer.invoke('task-group:delete', groupId), // 删除任务组时同步返回最新任务组列表，便于页面立即刷新
  readTodoTasksByDate: (dateKey: string): Promise<TodoTask[]> => ipcRenderer.invoke('todo:read-by-date', dateKey), // 按日期读取任务文件，渲染进程通过 preload 间接访问主进程文件能力
  saveTodoTasksByDate: (dateKey: string, tasks: TodoTask[]): Promise<string> => ipcRenderer.invoke('todo:save-by-date', dateKey, tasks), // 按日期写入任务文件，并返回实际落盘路径
  deleteTodoTasksByDate: (dateKey: string): Promise<void> => ipcRenderer.invoke('todo:delete-by-date', dateKey), // 按日期删除某一天的任务文件
  listTodoDateFiles: (): Promise<string[]> => ipcRenderer.invoke('todo:list-date-files'), // 列出当前已持久化的每日任务文件名
  listHistoricalPendingTasks: (): Promise<HistoricalPendingTaskItem[]> => ipcRenderer.invoke('todo:list-historical-pending'), // 新建任务窗口统一从主进程拿历史未完成任务列表，避免页面自己遍历多个日期文件
  moveHistoricalTaskToToday: (sourceDateKey: string, sourceIndex: number): Promise<MoveHistoricalTaskToTodayResult> => ipcRenderer.invoke('todo:move-historical-task-to-today', sourceDateKey, sourceIndex), // 把指定来源文件里的顶层任务移动到今日文件，并返回明确搬运结果
  getTodoStorageLocation: (): Promise<{ storageDir: string; usesDefault: boolean }> => ipcRenderer.invoke('todo:get-storage-location'), // 获取当前生效任务存储目录，页面用它显示提示和决定打开哪个文件夹
  selectTodoStorageLocation: (): Promise<{ changed: boolean; storageDir: string; usesDefault: boolean }> => ipcRenderer.invoke('todo:select-storage-location'), // 拉起系统目录选择器并切换全局任务存储目录，不做历史数据迁移
  openTodoStorageLocation: (): Promise<{ opened: boolean; storageDir: string; message: string }> => ipcRenderer.invoke('todo:open-storage-location'), // 打开当前生效任务存储目录，让用户直接查看当前实际落盘位置
  getGitSyncStatus: (): Promise<{ isConfigured: boolean; isSyncing: boolean; hasPendingSync: boolean; remoteUrl: string; branch: string; lastMessage: string; lastResult: 'idle' | 'success' | 'warning' | 'error' }> => ipcRenderer.invoke('git-sync:get-status'), // 读取 Git 同步当前状态，页面用它控制按钮 loading、禁用和首次配置交互
  configureGitSyncRemoteAndSync: (remoteUrl: string): Promise<{ success: boolean; message: string }> => ipcRenderer.invoke('git-sync:configure-and-sync', remoteUrl), // 首次保存 HTTPS 远程地址后立即执行首次同步，避免页面层拆成两次操作
  manualGitSync: (): Promise<{ success: boolean; message: string }> => ipcRenderer.invoke('git-sync:manual-sync'), // 已完成首次配置后手动点击数据同步按钮时立即执行一次完整 push
  getFeishuAuthStatus: (): Promise<FeishuAuthStatus> => ipcRenderer.invoke('feishu-auth:get-status'), // 读取飞书认证当前状态快照，页面用它决定弹配置框、展示说明和是否需要人工重授权
  saveFeishuAuthConfigAndAuthorize: (appId: string, appSecret: string): Promise<{ success: boolean; requiresConfig?: boolean; message: string }> => ipcRenderer.invoke('feishu-auth:save-config-and-authorize', appId, appSecret), // 首次补全或修改飞书 app 凭据后立即保存并自动打开浏览器授权页
  startFeishuAuthorizationFlow: (): Promise<{ success: boolean; requiresConfig?: boolean; message: string }> => ipcRenderer.invoke('feishu-auth:start-authorization'), // 已有配置但需要手动重新授权时统一让主进程拉起浏览器授权链路
  listFeishuPendingTasks: (): Promise<{ success: boolean; requiresConfig?: boolean; requiresAuthorization?: boolean; message: string; response?: unknown }> => ipcRenderer.invoke('feishu-auth:list-pending-tasks'), // 飞书按钮点击后让主进程确保 token 可用并读取全部未完成待办，返回原始响应给浏览器控制台打印
  listFeishuSections: (): Promise<{ success: boolean; requiresConfig?: boolean; requiresAuthorization?: boolean; message: string; sections?: { guid: string; name: string; is_default: boolean; [key: string]: unknown }[] }> => ipcRenderer.invoke('feishu-auth:list-sections'), // 测试面板查询 my_tasks 下所有分组
  listFeishuSectionTasks: (sectionGuid: string): Promise<{ success: boolean; message: string; tasks?: { guid: string; summary?: string; completed_at?: string; [key: string]: unknown }[] }> => ipcRenderer.invoke('feishu-auth:list-section-tasks', sectionGuid), // 测试面板查询指定分组的全部任务
  listFeishuTaskSubtasks: (taskGuid: string): Promise<{ success: boolean; message: string; subtasks?: { guid: string; summary?: string; completed_at?: string; [key: string]: unknown }[] }> => ipcRenderer.invoke('feishu-auth:list-task-subtasks', taskGuid), // 测试面板查询指定主任务的子任务
  getAppUpdateStatus: (): Promise<AppUpdateStatus> => ipcRenderer.invoke('app-updater:get-status'), // 页面打开时先读取当前自动更新状态快照，避免错过主进程已发生的检查或下载进度
  checkAppForUpdates: (): Promise<AppUpdateStatus> => ipcRenderer.invoke('app-updater:check-for-updates'), // “检查更新”按钮统一让主进程发起远程更新检查并返回最新状态
  onTaskCreated: (callback: (taskPayload: CreateTaskEntity) => void): (() => void) => {
    const listener = (_event, taskPayload: CreateTaskEntity) => callback(taskPayload) // 主窗口监听子窗口提交结果，并把纯任务表单结果交给页面处理
    ipcRenderer.on('task:create-submitted', listener)
    return () => ipcRenderer.removeListener('task:create-submitted', listener) // 页面卸载时提供解绑能力，避免重复监听同一事件
  },
  onTaskGroupsChanged: (callback: () => void): (() => void) => {
    const listener = () => callback() // 主窗口监听任务组变更事件，便于在子窗口改名或删除后立即刷新内存中的任务组和任务快照
    ipcRenderer.on('task-group:changed', listener)
    return () => ipcRenderer.removeListener('task-group:changed', listener) // 页面卸载时同步移除任务组变更监听，避免重复刷新和内存泄漏
  },
  onTodayTasksChanged: (callback: () => void): (() => void) => {
    const listener = () => callback() // 主窗口监听今日任务变更事件，便于历史任务移到今日后立即重载页面中的当天任务
    ipcRenderer.on('todo:today-changed', listener)
    return () => ipcRenderer.removeListener('todo:today-changed', listener) // 页面卸载时同步移除今日任务监听，避免重复刷新和内存泄漏
  },
  onGitSyncStatusChanged: (callback: (status: { isConfigured: boolean; isSyncing: boolean; hasPendingSync: boolean; remoteUrl: string; branch: string; lastMessage: string; lastResult: 'idle' | 'success' | 'warning' | 'error' }) => void): (() => void) => {
    const listener = (_event, status: { isConfigured: boolean; isSyncing: boolean; hasPendingSync: boolean; remoteUrl: string; branch: string; lastMessage: string; lastResult: 'idle' | 'success' | 'warning' | 'error' }) => callback(status) // 主进程同步状态变化后立即回推给页面，保证按钮 loading 和禁用状态实时跟上真实 push 进度
    ipcRenderer.on('git-sync:status-changed', listener)
    return () => ipcRenderer.removeListener('git-sync:status-changed', listener) // 页面卸载时同步解绑 Git 同步状态监听，避免窗口重复打开后叠加多份订阅
  },
  onFeishuAuthStatusChanged: (callback: (status: FeishuAuthStatus) => void): (() => void) => {
    const listener = (_event, status: FeishuAuthStatus) => callback(status) // 主进程飞书认证状态变化后立即回推给页面，保证配置框、按钮文案和授权说明始终跟随真实状态
    ipcRenderer.on('feishu-auth:status-changed', listener)
    return () => ipcRenderer.removeListener('feishu-auth:status-changed', listener) // 页面卸载时同步解绑飞书认证状态监听，避免窗口重复打开后叠加多份订阅
  },
  onFeishuManualAuthRequired: (callback: (payload: { reason: string }) => void): (() => void) => {
    const listener = (_event, payload: { reason: string }) => callback(payload) // 主进程判断 refresh_token 无法继续自动续期时，立即通知页面弹本地确认框让用户决定是否前往浏览器授权
    ipcRenderer.on('feishu-auth:manual-reauth-required', listener)
    return () => ipcRenderer.removeListener('feishu-auth:manual-reauth-required', listener) // 页面卸载时同步解绑飞书人工重授权监听，避免重复弹出确认框
  },
  onAppUpdateStatusChanged: (callback: (status: AppUpdateStatus) => void): (() => void) => {
    const listener = (_event, status: AppUpdateStatus) => callback(status) // 主进程自动更新状态一旦变化就立即回推给页面，保证进度条和按钮文案始终跟上真实下载进度
    ipcRenderer.on('app-updater:status-changed', listener)
    return () => ipcRenderer.removeListener('app-updater:status-changed', listener) // 页面卸载时同步解绑自动更新状态监听，避免重复打开窗口后叠加多份进度广播
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  window['electron'] = electronAPI
  window['api'] = api
}
