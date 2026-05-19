<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

interface GitSyncStatus {
  isConfigured: boolean
  isSyncing: boolean
  hasPendingSync: boolean
  remoteUrl: string
  branch: string
  lastMessage: string
  lastResult: 'idle' | 'success' | 'warning' | 'error'
} // 底部同步区只保留按钮、弹窗和提示文案所需的最小 Git 状态字段，避免把主进程实现细节继续向外扩散

interface AppUpdateStatus {
  phase: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'unsupported'
  message: string
  version: string
  percent: number
} // 底部更新区只保留按钮和进度弹窗需要的状态字段，保证组件职责聚焦在展示和触发流程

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
} // 底部飞书区只保留配置弹窗、授权按钮和状态提示真正需要的最小字段，避免页面继续感知主进程 token 实现细节

interface ConfirmDialogOptions {
  title: string
  message: string
  confirmButtonText?: string
  cancelButtonText?: string
} // 底部组件通过父层确认框弹不同文案的二次确认，因此这里补一个最小确认框入参结构

interface Props {
  onShowTaskCreateMessage: (type: 'success' | 'warning' | 'info', message: string) => void
  onConfirmChangeTodoStorageLocation: (options?: ConfirmDialogOptions) => Promise<boolean>
  onTodoStorageLocationChanged: () => void | Promise<void>
} // 底部组件只向父层请求轻提示、确认框和切换目录后的联动刷新，避免直接依赖父层其它状态

const props = defineProps<Props>()

const todoStorageDir = ref('') // 当前生效任务存储目录单独缓存到底部组件内部，保证按钮 tooltip 和目录动作共享同一份真实路径
const gitSyncStatus = ref<GitSyncStatus>({
  isConfigured: false,
  isSyncing: false,
  hasPendingSync: false,
  remoteUrl: '',
  branch: 'master',
  lastMessage: '尚未配置数据同步',
  lastResult: 'idle'
}) // Git 同步状态下沉到底部组件内部，避免父层继续为底部按钮维护无关状态
const gitRemoteUrlDialogVisible = ref(false) // Git 远程地址输入弹框显隐只影响底部同步流程，直接在当前组件内维护即可
const gitRemoteUrlInput = ref('') // Git 远程地址输入草稿只在当前组件里使用，避免父层保留一次性表单状态
const appUpdateStatus = ref<AppUpdateStatus>({ phase: 'idle', message: '尚未检查更新', version: '', percent: 0 }) // 应用更新状态统一缓存主进程快照，保证按钮文案和下载进度始终同步
const appUpdateDialogVisible = ref(false) // 应用更新进度弹窗显隐只和底部更新流程有关，因此直接下沉到当前组件内部
const feishuAuthStatus = ref<FeishuAuthStatus>({ hasAppConfig: false, hasAccessToken: false, hasRefreshToken: false, isAccessTokenValid: false, isRefreshing: false, isManualAuthRequired: false, appId: '', appSecret: '', scope: 'offline_access task:task:read task:section:read', message: '尚未配置飞书认证信息', accessTokenExpiresAt: null, refreshTokenExpiresAt: null }) // 飞书认证状态统一缓存主进程快照，保证按钮文案、配置框和人工重授权提示都只认这一份真实状态
const feishuConfigDialogVisible = ref(false) // 飞书 App ID 和 App Secret 配置弹窗显隐直接放在底部组件内部维护，满足用户要求写在当前组件里
const feishuAppIdInput = ref('') // 飞书 App ID 输入草稿只在当前组件内部使用，避免父层继续保存一次性表单状态
const feishuAppSecretInput = ref('') // 飞书 App Secret 输入草稿只在当前组件内部使用，避免父层接触敏感信息输入过程
const shouldListFeishuPendingTasksAfterAuthorize = ref(false) // 当前这次点击如果是为了拉待办而触发授权，就先记住意图，等浏览器授权成功后自动继续读取一次待办

const formatExpireTime = (expiresAt: number | null) => {
  if (!expiresAt) return '未获取' // 当前没有拿到对应 token 时统一回显未获取，避免 tooltip 展示空白时间
  const expireDate = new Date(expiresAt)
  if (Number.isNaN(expireDate.getTime())) return '未获取' // 时间戳非法时统一回退未获取，避免界面出现 Invalid Date
  return `${expireDate.getFullYear()}-${String(expireDate.getMonth() + 1).padStart(2, '0')}-${String(expireDate.getDate()).padStart(2, '0')} ${String(expireDate.getHours()).padStart(2, '0')}:${String(expireDate.getMinutes()).padStart(2, '0')}:${String(expireDate.getSeconds()).padStart(2, '0')}`
} // token 过期时间统一在组件里格式化成固定文案，避免模板里继续堆复杂日期拼接

const loadTodoStorageLocation = async () => {
  const storageLocation = await window.api.getTodoStorageLocation()
  todoStorageDir.value = storageLocation.storageDir // 组件挂载和目录切换后都统一刷新当前真实目录，保证按钮始终指向主进程正在使用的路径
  console.log('[task-create-footer] 已加载当前任务存储目录:', todoStorageDir.value, '是否默认目录:', storageLocation.usesDefault) // 每次读取目录都完整打印结果，便于用户在控制台核对当前生效路径
} // 存储目录读取单独收口，避免打开目录和切换目录后各自重复请求主进程

const applyGitSyncStatus = (latestStatus: GitSyncStatus) => {
  gitSyncStatus.value = latestStatus // Git 同步状态统一只认主进程快照，避免组件本地猜测 loading 或配置状态
  if (latestStatus.isConfigured && latestStatus.remoteUrl && !gitRemoteUrlDialogVisible.value) gitRemoteUrlInput.value = latestStatus.remoteUrl // 已配置远程地址时顺手同步到输入框草稿，方便用户后续修改地址时直接复用
  console.log('[task-create-footer] 已刷新 Git 同步状态:', '已配置=', latestStatus.isConfigured, '同步中=', latestStatus.isSyncing, '待补推=', latestStatus.hasPendingSync, '分支=', latestStatus.branch, '最近结果=', latestStatus.lastResult, '消息=', latestStatus.lastMessage) // 每次状态变化都打印完整日志，便于控制台追踪同步链路
} // Git 同步状态写入组件状态的入口单独收口，避免初始化读取和事件监听各自维护不同逻辑

const loadGitSyncStatus = async () => {
  applyGitSyncStatus(await window.api.getGitSyncStatus()) // 底部组件挂载后立即读取一次同步状态，保证按钮首次渲染就和主进程真实状态对齐
} // Git 同步状态初始化读取单独收口，便于首次配置和手动同步后继续复用

const isAppUpdateBusy = computed(() => ['checking', 'available', 'downloading', 'downloaded'].includes(appUpdateStatus.value.phase)) // 检查中、下载中和安装前统一视为更新流程进行中，避免用户重复触发

const appUpdateButtonText = computed(() => {
  if (appUpdateStatus.value.phase === 'checking') return '检查中' // 主进程正在检测远程版本时按钮直接回显检查中，减少用户等待焦虑
  if (appUpdateStatus.value.phase === 'available' || appUpdateStatus.value.phase === 'downloading') return `下载中 ${Math.round(appUpdateStatus.value.percent)}%` // 检测到新版本或下载中时按钮直接显示进度，关闭弹窗后仍能感知当前进度
  if (appUpdateStatus.value.phase === 'downloaded') return '安装中' // 下载完成后按钮切到安装中，明确告诉用户下一步会自动安装并重启
  return '检查更新' // 空闲、失败、已最新和不支持时统一回到基础文案，允许用户再次发起检查
}) // 更新按钮文案统一按主进程状态推导，避免模板里继续堆叠条件表达式

const appUpdateDialogTitle = computed(() => {
  if (appUpdateStatus.value.phase === 'checking') return '检查更新中' // 检查阶段弹窗标题只强调当前正在检测，避免额外文案切换干扰
  if (appUpdateStatus.value.phase === 'downloaded') return '准备安装更新' // 下载完成后标题切成准备安装，帮助用户理解接下来会自动重启
  return '应用更新' // 检测到更新和下载中阶段统一保留通用标题，减少认知跳跃
}) // 更新进度弹窗标题集中在这里推导，保证模板层保持简单

const appUpdateProgressStatus = computed(() => appUpdateStatus.value.phase === 'downloaded' ? 'success' : '') // 下载完成后把进度条切成成功态，让用户更直观看到安装前的最终状态

const feishuButtonText = computed(() => {
  if (feishuAuthStatus.value.isRefreshing) return '飞书认证刷新中' // 主进程正在刷新 token 时按钮直接回显刷新中，避免用户误以为没有动作
  if (!feishuAuthStatus.value.hasAppConfig) return '配置飞书认证' // 缺少 appId 或 appSecret 时按钮明确引导用户先补全认证配置
  if (feishuAuthStatus.value.isManualAuthRequired) return '飞书重新授权' // refresh_token 已失效需要人工授权时按钮直接提示重新授权，减少用户理解成本
  if (feishuAuthStatus.value.isAccessTokenValid) return '飞书已认证' // token 当前可用时按钮回显已认证，让用户知道主进程已接管自动刷新
  return '飞书去认证' // 已有 app 配置但当前尚未拿到有效 token 时按钮统一提示去认证，保持动作语义直接
}) // 飞书按钮文案统一按主进程认证状态推导，避免模板里继续堆叠条件表达式

const applyAppUpdateStatus = (latestStatus: AppUpdateStatus, shouldNotifyTerminalState = false) => {
  appUpdateStatus.value = latestStatus // 底部更新展示统一只认主进程返回的最新快照，避免本地自行推测进度
  console.log('[task-create-footer] 已刷新应用更新状态:', '阶段=', latestStatus.phase, '版本=', latestStatus.version || '未返回', '进度=', latestStatus.percent, '消息=', latestStatus.message) // 每次更新状态变化都完整打印日志，便于控制台追踪检查和下载过程
  appUpdateDialogVisible.value = ['checking', 'available', 'downloading', 'downloaded'].includes(latestStatus.phase) // 只有长流程进行中时才显示进度弹窗，轻结果继续走消息提示即可
  if (!shouldNotifyTerminalState) return
  if (latestStatus.phase === 'not-available') props.onShowTaskCreateMessage('info', latestStatus.message) // 没有新版本时直接给轻提示，避免用进度弹窗打断用户录入
  if (latestStatus.phase === 'error' || latestStatus.phase === 'unsupported') props.onShowTaskCreateMessage('warning', latestStatus.message) // 检查失败或开发环境不支持时统一走警告提示，让用户立即知道原因
  if (latestStatus.phase === 'downloaded') props.onShowTaskCreateMessage('success', latestStatus.message) // 下载完成后在自动安装前补一条成功提示，帮助用户理解应用即将重启
} // 应用更新状态写入组件状态的入口单独收口，避免初始化读取和事件广播各自维护重复逻辑

const loadAppUpdateStatus = async () => {
  applyAppUpdateStatus(await window.api.getAppUpdateStatus()) // 底部组件挂载后立即同步当前更新状态，保证窗口晚于下载流程打开时也能恢复真实进度
} // 自动更新状态初始化读取单独收口，便于按钮触发和窗口重开时继续复用

const applyFeishuAuthStatus = (latestStatus: FeishuAuthStatus) => {
  feishuAuthStatus.value = latestStatus // 飞书认证状态统一只认主进程返回快照，避免组件本地猜测 token 是否仍有效
  if (!feishuConfigDialogVisible.value) {
    feishuAppIdInput.value = latestStatus.appId // 配置弹窗未打开时顺手同步现有 appId 到输入草稿，便于下次打开直接看到当前配置
    feishuAppSecretInput.value = latestStatus.appSecret // 配置弹窗未打开时同步 appSecret 草稿，方便用户只修改其中一项
  }
  console.log('[task-create-footer] 已刷新飞书认证状态:', '已配置=', latestStatus.hasAppConfig, 'access_token有效=', latestStatus.isAccessTokenValid, 'refresh中=', latestStatus.isRefreshing, '需要人工授权=', latestStatus.isManualAuthRequired, '消息=', latestStatus.message) // 每次飞书认证状态变化都完整打印日志，便于控制台追踪授权和自动刷新链路
} // 飞书认证状态写入组件状态的入口单独收口，避免初始化读取和事件监听各自维护不同逻辑

const loadFeishuAuthStatus = async () => {
  applyFeishuAuthStatus(await window.api.getFeishuAuthStatus()) // 底部组件挂载后立即读取一次飞书认证状态，保证按钮和配置框从首次渲染开始就和主进程对齐
} // 飞书认证状态初始化读取单独收口，便于首次配置和后续人工重授权后继续复用

const openGitRemoteUrlDialog = () => {
  gitRemoteUrlInput.value = gitSyncStatus.value.remoteUrl // 打开输入弹框前优先带上已保存地址，减少用户修改仓库地址时的重复输入
  gitRemoteUrlDialogVisible.value = true // 只有首次配置或用户准备修改地址时才显示输入弹框，保持主同步流程足够直接
} // Git 地址输入弹框打开逻辑单独收口，避免按钮点击分支里混入过多表单处理

const closeGitRemoteUrlDialog = () => {
  if (gitSyncStatus.value.isSyncing) return // push 进行中时不允许关闭弹框，避免用户误以为同步已经结束
  gitRemoteUrlDialogVisible.value = false // 用户取消或同步成功后统一关闭输入弹框，保持交互出口一致
} // Git 地址输入弹框关闭逻辑集中在这里，避免取消和成功分支重复写状态

const openFeishuConfigDialog = () => {
  feishuAppIdInput.value = feishuAuthStatus.value.appId // 打开飞书配置弹窗前先带上当前已保存 appId，减少用户重复输入成本
  feishuAppSecretInput.value = feishuAuthStatus.value.appSecret // 打开飞书配置弹窗前顺手带上当前已保存 appSecret，方便仅修改其中一项
  feishuConfigDialogVisible.value = true // 飞书配置弹窗统一由当前组件内部控制显隐，满足用户要求直接写在 TaskCreateFooterPanel 里
} // 飞书配置弹窗打开逻辑集中在这里，避免按钮点击分支混入过多表单状态处理

const closeFeishuConfigDialog = () => {
  if (feishuAuthStatus.value.isRefreshing) return // 主进程正在刷新 token 时不允许关闭弹窗，避免用户误以为认证流程已经结束
  feishuConfigDialogVisible.value = false // 用户取消配置或保存完成后统一关闭飞书配置弹窗，保持交互出口一致
} // 飞书配置弹窗关闭逻辑集中放在一个方法里，避免取消和保存分支重复维护同一状态

const submitGitRemoteUrl = async () => {
  const normalizedGitRemoteUrl = gitRemoteUrlInput.value.trim() // 用户输入的 Git 地址先统一裁剪空白，避免复制时多出空格导致校验失败
  if (!normalizedGitRemoteUrl) {
    props.onShowTaskCreateMessage('warning', '请输入 HTTPS 的 Git 地址') // 空地址时直接提示，避免发起一次无意义的主进程同步请求
    return
  }
  const syncResult = await window.api.configureGitSyncRemoteAndSync(normalizedGitRemoteUrl) // 首次配置地址后立即交给主进程保存并执行首次同步，减少页面层拆成两段流程
  await loadGitSyncStatus() // 首次配置后立即重拉同步状态，保证 loading、禁用态和最近结果回到主进程真实快照
  props.onShowTaskCreateMessage(syncResult.success ? 'success' : 'warning', syncResult.message) // 首次配置后的成功失败统一走父层轻提示，保持窗口内反馈一致
  if (syncResult.success) gitRemoteUrlDialogVisible.value = false // 首次同步成功后再关闭弹框，失败时保留当前输入方便用户继续修正
} // Git 地址提交流程统一收口，保证保存地址、首次同步和结果提示始终走同一条链路

const triggerGitSync = async () => {
  if (gitSyncStatus.value.isSyncing) return // push 进行中时按钮已禁用，这里继续兜底一次避免极端情况下重复触发并发同步
  if (!gitSyncStatus.value.isConfigured) {
    openGitRemoteUrlDialog() // 用户还没配置过远程地址时直接进入地址输入弹框，而不是发起无意义同步
    return
  }
  const syncResult = await window.api.manualGitSync() // 已配置远程地址后点击按钮就直接执行一次完整同步，保持交互足够直接
  await loadGitSyncStatus() // 手动同步结束后立即刷新状态快照，保证按钮 loading 和提示文案与真实结果一致
  props.onShowTaskCreateMessage(syncResult.success ? 'success' : 'warning', syncResult.message) // 手动同步结果统一走父层轻提示，让用户即时知道执行结果
} // 数据同步按钮统一走这里分流首次配置和后续手动同步，避免模板里堆叠分支判断

const triggerAppUpdateCheck = async () => {
  if (isAppUpdateBusy.value) return // 更新流程进行中时按钮已禁用，这里再兜底一次避免重复点击
  console.log('[task-create-footer] 用户点击检查更新按钮，开始请求主进程检查更新') // 手动检查更新入口统一打印日志，便于控制台确认按钮点击已落到 IPC 链路
  applyAppUpdateStatus(await window.api.checkAppForUpdates()) // 点击按钮后立即让主进程发起检查，并先同步一次返回快照减少界面等待感
} // 检查更新按钮统一走这里发起主进程自动更新链路，避免模板里直接调用 IPC 细节

const submitFeishuConfigAndAuthorize = async () => {
  const normalizedAppId = feishuAppIdInput.value.trim() // 飞书 App ID 提交前统一裁剪空白，避免复制时残留空格导致鉴权失败
  const normalizedAppSecret = feishuAppSecretInput.value.trim() // 飞书 App Secret 提交前同样统一裁剪空白，避免复制粘贴时混入无意义空格
  if (!normalizedAppId || !normalizedAppSecret) {
    props.onShowTaskCreateMessage('warning', '请先填写飞书 App ID 和 App Secret') // 缺少必填凭据时直接提示并保留弹窗，便于用户立刻补全
    return
  }
  shouldListFeishuPendingTasksAfterAuthorize.value = true // 首次缺配置时用户保存并授权的目的也是继续读取待办，因此这里提前记住授权成功后的续执行意图
  const saveResult = await window.api.saveFeishuAuthConfigAndAuthorize(normalizedAppId, normalizedAppSecret)
  await loadFeishuAuthStatus() // 保存配置并打开浏览器后立即回拉最新状态，保证按钮文案和 tooltip 与主进程真实状态重新对齐
  props.onShowTaskCreateMessage(saveResult.success ? 'success' : 'warning', saveResult.message) // 配置提交结果统一走父层轻提示，让用户在当前窗口即时知道浏览器是否已成功拉起
  if (!saveResult.success) shouldListFeishuPendingTasksAfterAuthorize.value = false // 保存配置或拉起浏览器失败时清掉这次续执行标记，避免后续旧状态广播误触发拉待办
  if (saveResult.success) feishuConfigDialogVisible.value = false // 只有真正成功保存并打开浏览器时才关闭配置弹窗，失败时保留输入便于继续修正
} // 飞书配置保存和自动打开浏览器授权统一收口，保证写配置和授权始终走同一条主链路

const startFeishuManualAuthorization = async () => {
  shouldListFeishuPendingTasksAfterAuthorize.value = true // 当前主动点击按钮是为了后续打印待办，因此一旦开始浏览器授权就记录下来等待授权成功后继续执行
  const authorizeResult = await window.api.startFeishuAuthorizationFlow()
  await loadFeishuAuthStatus() // 人工重授权触发后也立即回拉一次状态，保证按钮和 tooltip 及时反映主进程最新状态
  props.onShowTaskCreateMessage(authorizeResult.success ? 'success' : 'warning', authorizeResult.message) // 浏览器授权页是否成功拉起统一给轻提示，避免用户点击后没有明显反馈
  if (!authorizeResult.success) shouldListFeishuPendingTasksAfterAuthorize.value = false // 授权页都没有拉起成功时清掉这次待办读取意图，避免后续误触发自动拉取
  if (authorizeResult.requiresConfig) openFeishuConfigDialog() // 当前缺少 app 配置时直接回到配置弹窗，而不是静默失败
} // 已有配置但需要再次授权时统一从这里拉起浏览器授权，避免模板直接调用 IPC 细节

const listFeishuPendingTasksAndPrintToBrowserConsole = async () => {
  const listResult = await window.api.listFeishuPendingTasks()
  if (listResult.requiresConfig) {
    props.onShowTaskCreateMessage('warning', listResult.message) // 缺少 app 配置时先提示用户，再打开配置框继续走后续授权流程
    openFeishuConfigDialog()
    return
  }
  if (listResult.requiresAuthorization) {
    props.onShowTaskCreateMessage('warning', listResult.message) // refresh_token 已失效必须重新授权时先提示当前原因，再自动走浏览器授权链路
    await startFeishuManualAuthorization()
    return
  }
  if (!listResult.success) {
    props.onShowTaskCreateMessage('warning', listResult.message) // 读取待办失败时只给轻提示并保留控制台日志，避免用户误以为按钮无响应
    return
  }
  console.log('[task-create-footer] 飞书待办原始响应:', listResult.response) // 用户要求在浏览器控制台里直接打印 task/list 原始响应，这里在 renderer 控制台按原样输出结果
  props.onShowTaskCreateMessage('success', listResult.message) // 成功拉到待办后补一条轻提示，让用户知道原始结果已经打印到浏览器控制台
} // 飞书待办读取和浏览器控制台打印统一收口，保证按钮点击和授权成功后的自动续执行走同一条链路

const triggerFeiShu = async () => {
  if (!feishuAuthStatus.value.hasAppConfig) {
    openFeishuConfigDialog() // 缺少 app 配置时优先弹配置框，满足首次缺少 appId 或 appSecret 就要让用户补全的要求
    return
  }
  if (feishuAuthStatus.value.isManualAuthRequired || !feishuAuthStatus.value.isAccessTokenValid) {
    await startFeishuManualAuthorization() // 当前需要人工授权或尚未拿到有效 token 时，直接走浏览器 OAuth 授权链路
    return
  }
  shouldListFeishuPendingTasksAfterAuthorize.value = false // 当前 access_token 已有效时不需要等授权回调，直接执行待办读取即可
  await listFeishuPendingTasksAndPrintToBrowserConsole() // 当前已经认证完成时，点击按钮就直接读取所有未完成待办并打印到浏览器控制台
} // 飞书按钮统一从这里分流配置、手动授权和已认证提示，避免模板里直接堆复杂条件判断

const todoStorageLocationTooltipContent = computed(() => `当前存储位置: ${todoStorageDir.value || '读取中...'}`) // 打开存储位置按钮悬停时统一显示当前真实目录，替代常驻路径文案

const selectTodoStorageLocationTooltipContent = computed(() => `当前存储位置: ${todoStorageDir.value || '读取中...'}`) // 选择存储位置按钮悬停时也复用同一路径提示，帮助用户先确认当前目录

const feishuTooltipContent = computed(() => `飞书状态: ${feishuAuthStatus.value.message}\nApp ID: ${feishuAuthStatus.value.appId || '未配置'}\nAccessToken 过期: ${formatExpireTime(feishuAuthStatus.value.accessTokenExpiresAt)}\nRefreshToken 过期: ${formatExpireTime(feishuAuthStatus.value.refreshTokenExpiresAt)}`) // 飞书按钮悬停时合并展示当前状态、App ID 和 token 过期时间，方便用户不用额外打开弹窗就能看到主进程真实状态

const gitSyncTooltipContent = computed(() => `同步状态: ${gitSyncStatus.value.lastMessage || (gitSyncStatus.value.isConfigured ? '已配置自动同步' : '尚未配置数据同步')}${gitSyncStatus.value.remoteUrl ? `\n远程仓库: ${gitSyncStatus.value.remoteUrl}` : ''}`) // 数据同步按钮悬停时合并展示最近结果和远程地址，替代常驻说明文案

const appUpdateTooltipContent = computed(() => `更新状态: ${appUpdateStatus.value.message}`) // 检查更新按钮悬停时只显示最近一次更新结论，让底部区域保持紧凑

const openTodoStorageLocation = async () => {
  const openResult = await window.api.openTodoStorageLocation()
  todoStorageDir.value = openResult.storageDir // 打开目录成功或失败都同步最新路径，避免 tooltip 停留在旧目录
  console.log('[task-create-footer] 打开任务存储目录结果:', openResult.storageDir, '是否成功:', openResult.opened, '消息:', openResult.message) // 打开目录动作统一打印结果，便于控制台确认系统资源管理器是否真正拉起
  props.onShowTaskCreateMessage(openResult.opened ? 'success' : 'warning', openResult.opened ? '已打开存储位置' : openResult.message)
} // 打开存储位置按钮只负责打开当前真实目录，避免组件自己拼接路径或猜测默认目录

const selectTodoStorageLocation = async () => {
  const confirmed = await props.onConfirmChangeTodoStorageLocation() // 修改存储目录前统一通过父层确认框做二次确认，保持当前窗口提示样式一致
  if (!confirmed) return
  const selectResult = await window.api.selectTodoStorageLocation()
  todoStorageDir.value = selectResult.storageDir // 不论用户是否真的切换成功，都同步主进程返回的真实目录避免提示文案漂移
  console.log('[task-create-footer] 选择任务存储目录结果:', selectResult.storageDir, '是否发生变化:', selectResult.changed, '是否默认目录:', selectResult.usesDefault) // 切换目录后把结果完整打印到日志，便于控制台核对是否生效
  if (!selectResult.changed) {
    props.onShowTaskCreateMessage('info', '存储位置未变化') // 用户取消或最终目录未变时直接给轻提示，避免继续触发额外刷新
    return
  }
  await props.onTodoStorageLocationChanged() // 真正切换目录后再交给父层刷新任务组和历史数据，保证页面其它区域同步到新目录
  props.onShowTaskCreateMessage('success', '存储位置修改成功') // 切换成功后补一条轻提示，让用户明确知道新目录已经生效
} // 选择存储位置按钮在确认后才拉起目录选择器，并在变更成功后通知父层联动刷新

const stopGitSyncStatusChangedListening = window.api.onGitSyncStatusChanged(status => {
  applyGitSyncStatus(status) // 主进程同步状态变化后立即回写组件状态，保证按钮 loading 和禁用态实时更新
})

const stopAppUpdateStatusChangedListening = window.api.onAppUpdateStatusChanged(status => {
  applyAppUpdateStatus(status, true) // 主进程自动更新状态变化后立即回写组件状态，保证按钮文案和进度弹窗持续同步
})

const stopFeishuAuthStatusChangedListening = window.api.onFeishuAuthStatusChanged(status => {
  applyFeishuAuthStatus(status) // 主进程飞书认证状态变化后立即回写组件状态，保证配置框、按钮文案和 tooltip 实时刷新
  if (!shouldListFeishuPendingTasksAfterAuthorize.value || !status.isAccessTokenValid) return // 只有本次点击明确要求“认证成功后继续拉待办”，并且 access_token 已真正就绪时才继续自动执行
  shouldListFeishuPendingTasksAfterAuthorize.value = false // 一旦准备进入待办读取链路就立即清掉标记，避免状态广播重复触发同一次打印
  void listFeishuPendingTasksAndPrintToBrowserConsole() // 浏览器授权成功并回到应用后，自动继续拉取飞书未完成待办并打印到浏览器控制台
})

onMounted(() => {
  void loadTodoStorageLocation() // 底部组件挂载后立即读取当前存储目录，保证底部两个目录按钮从首次显示起就指向真实路径
  void loadGitSyncStatus() // 底部组件挂载后同步读取 Git 同步状态，保证“数据同步”按钮首次渲染就和真实状态对齐
  void loadAppUpdateStatus() // 底部组件挂载后同步读取应用更新状态，保证按钮和进度弹窗能恢复主进程真实进度
  void loadFeishuAuthStatus() // 底部组件挂载后同步读取飞书认证状态，保证飞书按钮和配置弹窗从首次渲染开始就和主进程真实状态对齐
})

onBeforeUnmount(() => {
  stopGitSyncStatusChangedListening() // 当前组件卸载前及时解绑 Git 同步状态监听，避免窗口重复打开后叠加多份订阅
  stopAppUpdateStatusChangedListening() // 当前组件卸载前同步解绑应用更新状态监听，避免重复广播导致界面状态抖动
  stopFeishuAuthStatusChangedListening() // 当前组件卸载前同步解绑飞书认证状态监听，避免窗口重复打开后叠加多份订阅
})
</script>

<template>
  <!-- 底部按钮区和两个弹窗统一收敛到独立组件里，避免页面层继续堆叠底部流程细节 -->
  <div style="margin-top: 10px;">
    <el-tooltip :content="todoStorageLocationTooltipContent" placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60"
      :hide-after="0">
      <el-button round @click="openTodoStorageLocation">打开存储位置</el-button>
    </el-tooltip>
    <el-tooltip :content="selectTodoStorageLocationTooltipContent" placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60"
      :hide-after="0">
      <el-button round @click="selectTodoStorageLocation">选择存储位置</el-button>
    </el-tooltip>
    <!-- 飞书认证按钮统一承接首次补配置、浏览器授权和主进程自动刷新状态提示 -->
    <el-tooltip :content="feishuTooltipContent" placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
      <el-button round :loading="feishuAuthStatus.isRefreshing" @click="triggerFeiShu">{{ feishuButtonText }}</el-button>
    </el-tooltip>

    <el-tooltip :content="gitSyncTooltipContent" placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
      <el-button round :loading="gitSyncStatus.isSyncing" :disabled="gitSyncStatus.isSyncing" @click="triggerGitSync">
        {{ gitSyncStatus.isSyncing ?
          '数据同步中' : '数据同步' }}
      </el-button>
    </el-tooltip>
    <el-tooltip :content="appUpdateTooltipContent" placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
      <el-button round :loading="isAppUpdateBusy" :disabled="isAppUpdateBusy" @click="triggerAppUpdateCheck">
        {{ appUpdateButtonText }}
      </el-button>
    </el-tooltip>
  </div>

  <el-dialog v-model="gitRemoteUrlDialogVisible" title="配置数据同步" width="640px" :close-on-click-modal="false"
    :close-on-press-escape="!gitSyncStatus.isSyncing" :show-close="!gitSyncStatus.isSyncing" style="max-width: calc(100vw - 32px);">
    <!-- 首次配置时只保留一个输入框和最小提示文案，避免把简单的 HTTPS 地址录入做成复杂表单 -->
    <div style="display: flex; flex-direction: column; gap: 12px;">
      <div style="color: #606266; line-height: 1.6;">请输入 HTTPS 的 Git 地址，例如:
        https://gitee.com/twilight-and-morning-mist/corner-todo_data
      </div>
      <el-input v-model="gitRemoteUrlInput" placeholder="请输入 HTTPS 的 Git 地址" :disabled="gitSyncStatus.isSyncing"></el-input>
    </div>
    <template #footer>
      <div style="display: flex; justify-content: flex-end; gap: 8px;">
        <el-button :disabled="gitSyncStatus.isSyncing" @click="closeGitRemoteUrlDialog">取消</el-button>
        <el-button type="primary" :loading="gitSyncStatus.isSyncing" :disabled="gitSyncStatus.isSyncing" @click="submitGitRemoteUrl">确认并同步
        </el-button>
      </div>
    </template>
  </el-dialog>

  <el-dialog v-model="feishuConfigDialogVisible" title="配置飞书认证" width="640px" :close-on-click-modal="false"
    :close-on-press-escape="!feishuAuthStatus.isRefreshing" :show-close="!feishuAuthStatus.isRefreshing" style="max-width: calc(100vw - 32px);">
    <!-- 首次缺少 appId 或 appSecret 时只要求补齐两个凭据，保存后由主进程自动打开浏览器并监听本地回调 -->
    <div style="display: flex; flex-direction: column; gap: 12px;">
      <div style="color: #606266; line-height: 1.6;">当前会使用 http://127.0.0.1:17863/feishu/auth/callback 作为授权回调地址，保存后将自动打开浏览器。</div>
      <el-input v-model="feishuAppIdInput" placeholder="请输入飞书 App ID" :disabled="feishuAuthStatus.isRefreshing"></el-input>
      <el-input v-model="feishuAppSecretInput" placeholder="请输入飞书 App Secret" :disabled="feishuAuthStatus.isRefreshing" show-password></el-input>
      <div style="color: #909399; font-size: 12px; line-height: 1.6;">授权范围: {{ feishuAuthStatus.scope || 'offline_access task:task:read task:section:read' }}</div>
      <div style="color: #909399; font-size: 12px; line-height: 1.6;">当前状态: {{ feishuAuthStatus.message }}</div>
    </div>
    <template #footer>
      <div style="display: flex; justify-content: flex-end; gap: 8px;">
        <el-button :disabled="feishuAuthStatus.isRefreshing" @click="closeFeishuConfigDialog">取消</el-button>
        <el-button type="primary" :loading="feishuAuthStatus.isRefreshing" :disabled="feishuAuthStatus.isRefreshing"
          @click="submitFeishuConfigAndAuthorize">保存并授权
        </el-button>
      </div>
    </template>
  </el-dialog>

  <el-dialog v-model="appUpdateDialogVisible" :title="appUpdateDialogTitle" width="520px" :close-on-click-modal="false" :close-on-press-escape="false"
    :show-close="false" style="max-width: calc(100vw - 32px);">
    <!-- 应用更新长流程统一在当前弹窗里展示，避免下载过程中只靠按钮文案变化导致用户感知不明显 -->
    <div style="display: flex; flex-direction: column; gap: 12px;">
      <div style="color: #606266; line-height: 1.6;">{{ appUpdateStatus.message }}</div>
      <el-progress :percentage="Math.round(appUpdateStatus.percent)" :status="appUpdateProgressStatus"></el-progress>
      <div style="color: #909399; font-size: 12px; line-height: 1.6;">当前版本: {{ appUpdateStatus.version || '未返回版本号'
        }}
      </div>
      <div style="color: #909399; font-size: 12px; line-height: 1.6;">下载完成后将自动安装并重启应用</div>
    </div>
  </el-dialog>
</template>
