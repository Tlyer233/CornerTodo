<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import LocalConfirmDialog from '../components/LocalConfirmDialog.vue'
import LocalMessageTip from '../components/LocalMessageTip.vue'
import TaskCreateComposerPanel from '../components/TaskCreateComposerPanel.vue'
import TaskCreateHistoricalPanel from '../components/TaskCreateHistoricalPanel.vue'
import { createTaskGroup, deleteTaskGroup, readTaskGroups, updateTaskGroup, type TaskGroupEntity } from '../types/taskGroupEntity'
import { type HistoricalPendingTaskItem } from '../types/todoEntity'

interface GitSyncStatus {
  isConfigured: boolean
  isSyncing: boolean
  hasPendingSync: boolean
  remoteUrl: string
  branch: string
  lastMessage: string
  lastResult: 'idle' | 'success' | 'warning' | 'error'
} // 新建任务窗口只关心按钮显隐、loading 和提示文案所需的最小 Git 同步状态字段，避免页面继续感知主进程更多实现细节

interface AppUpdateStatus {
  phase: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'unsupported'
  message: string
  version: string
  percent: number
} // 新建任务窗口只保留应用更新流程最小状态字段，便于按钮、进度条和轻提示统一复用同一份主进程快照

const taskGroup = ref('') // 新建任务窗口单独维护组别输入，提交后由主页面决定实际分组颜色
const newTaskGroup = ref('') // 第二行单独维护新增组别输入，避免和任务提交选择框互相覆盖
const newTaskGroupIsCounter = ref(false) // 新增组别时单独记录是否计数组，避免普通组和计数组共用一套模糊表单
const newTaskGroupCounterInitialValue = ref(0) // 新增计数组时单独记录累计初始值值，用户可直接从 10、100 这类初始值开始累计
const newTaskGroupCounterUnit = ref('') // 新增计数组时单独维护单位文案，比如 km、篇、次
const taskGroups = ref<TaskGroupEntity[]>([]) // 新建任务窗口单独缓存固定任务组配置，供组别下拉框直接复用已有分组
const taskContext = ref('') // 新建任务窗口单独维护任务名称输入，提交时只回传最核心表单字段
const taskCounterValue = ref<number | undefined>(undefined) // 当前选中计数组时单独维护这条任务的计数值，普通组保持为空
const isTaskGroupPopoverVisible = ref(false) // 组别浮层单独维护显隐状态，便于用户选择或新增完成后自动收起
const taskCreateMessageRef = ref<InstanceType<typeof LocalMessageTip> | null>(null) // 页面内轻提示组件实例单独缓存，便于当前窗口随时触发稳定提示
const taskGroupConfirmRef = ref<InstanceType<typeof LocalConfirmDialog> | null>(null) // 任务组删除确认框实例单独缓存，避免在 Electron 子窗口里继续依赖全局确认框
const taskCreateScrollContainerRef = ref<HTMLDivElement | null>(null) // 新建任务窗口滚动容器实例单独缓存，便于挂载后定向隐藏当前窗口的滚动条
const todoStorageDir = ref('') // 当前生效任务存储目录单独缓存，便于按钮提示、打开目录和切换后即时回显同一份真实路径
const gitSyncStatus = ref<GitSyncStatus>({ isConfigured: false, isSyncing: false, hasPendingSync: false, remoteUrl: '', branch: 'master', lastMessage: '尚未配置数据同步', lastResult: 'idle' }) // Git 同步状态统一缓存主进程快照，保证按钮 loading、禁用和远程地址展示都只认这一份真实状态
const gitRemoteUrlDialogVisible = ref(false) // 首次点击数据同步按钮时单独控制 HTTPS 地址输入弹框显隐，避免把输入流程和普通手动同步按钮逻辑混在一起
const gitRemoteUrlInput = ref('') // 首次配置同步地址时单独维护输入框草稿，避免关闭弹框后残留旧地址影响下一次输入
const appUpdateStatus = ref<AppUpdateStatus>({ phase: 'idle', message: '尚未检查更新', version: '', percent: 0 }) // 应用更新状态统一缓存主进程快照，保证按钮文案、弹窗说明和进度条只认这一份真实进度
const appUpdateDialogVisible = ref(false) // 检测到更新或下载过程中单独控制进度弹窗显隐，避免把短提示和长流程进度混在一起
const editingTaskGroupId = ref('') // 当前进入改名态的任务组主键单独缓存，保证同一时间只编辑一个任务组
const editingTaskGroupName = ref('') // 当前改名输入框草稿单独缓存，避免直接改动原任务组列表导致界面闪动
const editingTaskGroupIsCounter = ref(false) // 当前编辑态同时维护是否计数组，避免用户想改组配置时还要退出当前编辑态再找别的入口
const editingTaskGroupCounterInitialValue = ref(0) // 当前编辑态单独维护累计初始值值草稿，保存前不直接改动原列表
const editingTaskGroupCounterUnit = ref('') // 当前编辑态单独维护计数单位草稿，避免取消编辑时把原数据提前污染
const pendingTaskGroupClickTimer = ref<number | null>(null) // 单击选择与双击编辑共用同一个延迟计时器，避免第一次 click 提前把浮层关掉






const TASK_GROUP_DOUBLE_CLICK_DELAY = 220 // 组名和颜色圆点统一使用短延迟分流单击与双击，尽量贴近原生双击节奏又不至于明显迟滞
const historicalPendingTasks = ref<HistoricalPendingTaskItem[]>([]) // 历史未完成任务列表单独缓存，保证子窗口可以直接展示每条任务真实来源文件和顶层索引
const movingHistoricalTaskKey = ref('') // 当前正在执行“移到今日”的任务唯一键单独缓存，避免用户重复点击同一行按钮

const showTaskCreateMessage = (type: 'success' | 'warning' | 'info', message: string) => {
  taskCreateMessageRef.value?.showMessage(type, message) // 当前窗口统一通过本地轻提示组件显示结果，彻底规避 Electron 子窗口里全局弹层问题
} // 新建任务窗口保留同一个消息出口，调用方无需关心底层消息实现细节

const createHistoricalPendingTaskKey = (historicalTask: HistoricalPendingTaskItem) => `${historicalTask.sourceDateKey}:${historicalTask.sourceIndex}` // 历史任务按钮状态统一按来源日期和顶层索引生成唯一键，避免同名任务互相串 loading

const loadHistoricalPendingTasks = async () => {
  historicalPendingTasks.value = await window.api.listHistoricalPendingTasks() // 子窗口打开后立即从主进程读取历史未完成顶层任务，避免页面层自己拼接跨文件扫描逻辑
  console.log('[task-create] 已加载历史未完成任务列表, 当前任务数:', historicalPendingTasks.value.length) // 历史未完成任务加载完成后打印总数，便于用户在控制台核对扫描结果
}

const loadTodoStorageLocation = async () => {
  const storageLocation = await window.api.getTodoStorageLocation()
  todoStorageDir.value = storageLocation.storageDir // 页面挂载和切换目录后都统一刷新当前生效目录，保证按钮打开的就是主进程真实使用的那一份路径
  console.log('[task-create] 已加载当前任务存储目录:', todoStorageDir.value, '是否默认目录:', storageLocation.usesDefault) // 每次读取当前目录都打印真实路径，便于用户在控制台核对当前文件到底落在哪
} // 存储目录读取单独收口，避免页面多个按钮各自重复请求主进程

const applyGitSyncStatus = (latestStatus: GitSyncStatus) => {
  gitSyncStatus.value = latestStatus // Git 同步状态统一只认主进程返回快照，避免页面本地猜测 loading 和配置状态导致按钮展示漂移
  if (latestStatus.isConfigured && latestStatus.remoteUrl && !gitRemoteUrlDialogVisible.value) gitRemoteUrlInput.value = latestStatus.remoteUrl // 已配置远程地址时顺手同步到输入框草稿，方便用户后续再次打开弹框时直接看到当前配置
  console.log('[task-create] 已刷新 Git 同步状态:', '已配置=', latestStatus.isConfigured, '同步中=', latestStatus.isSyncing, '待补推=', latestStatus.hasPendingSync, '分支=', latestStatus.branch, '最近结果=', latestStatus.lastResult, '消息=', latestStatus.lastMessage) // 每次同步状态变化都完整打印，便于用户在控制台核对自动 push 的实时进度
} // Git 同步状态写入页面的入口单独收口，避免初始化读取和事件监听各自维护重复赋值逻辑

const loadGitSyncStatus = async () => {
  applyGitSyncStatus(await window.api.getGitSyncStatus()) // 页面挂载后立即读取一次主进程同步状态，保证按钮从首次显示开始就和真实 push 状态一致
} // Git 同步状态初始化读取单独收口，便于后续手动同步完成后继续复用

const isAppUpdateBusy = computed(() => ['checking', 'available', 'downloading', 'downloaded'].includes(appUpdateStatus.value.phase)) // 检查中、开始下载、下载中和即将安装都统一视为更新流程进行中，避免按钮被重复点击

const appUpdateButtonText = computed(() => {
  if (appUpdateStatus.value.phase === 'checking') return '检查中' // 主进程还在请求远程元数据时按钮只提示当前正在检查，避免用户误以为无响应
  if (appUpdateStatus.value.phase === 'available' || appUpdateStatus.value.phase === 'downloading') return `下载中 ${Math.round(appUpdateStatus.value.percent)}%` // 检测到新版本后按钮直接回显下载进度，方便用户即使关闭弹窗也能看到当前状态
  if (appUpdateStatus.value.phase === 'downloaded') return '安装中' // 下载完成后按钮切到安装中，明确告知应用即将退出并安装新版本
  return '检查更新' // 空闲、失败、已最新和开发环境不支持时按钮统一回到基础文案，允许用户后续再次发起检查
}) // 更新按钮文案统一按主进程状态快照推导，避免模板里直接写多层条件表达式

const appUpdateDialogTitle = computed(() => {
  if (appUpdateStatus.value.phase === 'checking') return '检查更新中' // 检查阶段弹窗标题只强调当前正在向远程更新源发起检测
  if (appUpdateStatus.value.phase === 'downloaded') return '准备安装更新' // 下载完成后标题改成准备安装，便于用户理解下一步会自动重启
  return '应用更新' // 检测到更新和下载中阶段统一保留通用标题，减少文案切换带来的认知跳跃
}) // 更新进度弹窗标题集中推导，避免模板里继续拼复杂条件判断

const appUpdateProgressStatus = computed(() => appUpdateStatus.value.phase === 'downloaded' ? 'success' : '') // 下载完成后把进度条切成成功态，直观提示用户下一步就是自动安装和重启

const applyAppUpdateStatus = (latestStatus: AppUpdateStatus, shouldNotifyTerminalState = false) => {
  appUpdateStatus.value = latestStatus // 页面所有更新相关展示统一只认主进程返回的最新快照，避免本地自行猜测进度或版本号
  console.log('[task-create] 已刷新应用更新状态:', '阶段=', latestStatus.phase, '版本=', latestStatus.version || '未返回', '进度=', latestStatus.percent, '消息=', latestStatus.message) // 每次更新状态变化都完整打印到控制台，便于你实时查看检查、下载和安装链路
  appUpdateDialogVisible.value = ['checking', 'available', 'downloading', 'downloaded'].includes(latestStatus.phase) // 只有更新长流程进行中时才显示进度弹窗，避免“已是最新版本”这类轻结果打断当前录入
  if (!shouldNotifyTerminalState) return
  if (latestStatus.phase === 'not-available') showTaskCreateMessage('info', latestStatus.message) // 没有新版本时直接给轻提示即可，不需要继续保留进度弹窗
  if (latestStatus.phase === 'error' || latestStatus.phase === 'unsupported') showTaskCreateMessage('warning', latestStatus.message) // 检查失败或开发环境不支持时统一给警告提示，便于用户立即知道原因
  if (latestStatus.phase === 'downloaded') showTaskCreateMessage('success', latestStatus.message) // 下载完成后在自动重启前补一条成功提示，让用户明确知道应用会马上安装新版本
} // 应用更新状态写入页面的入口单独收口，避免初始化读取、按钮触发和事件广播各自维护不同展示逻辑

const loadAppUpdateStatus = async () => {
  applyAppUpdateStatus(await window.api.getAppUpdateStatus()) // 页面挂载后立即读取一次当前更新状态，保证窗口晚于主进程创建时也能恢复真实进度展示
} // 自动更新状态初始化读取单独收口，便于后续窗口重新打开时继续复用

const openGitRemoteUrlDialog = () => {
  gitRemoteUrlInput.value = gitSyncStatus.value.remoteUrl // 打开输入弹框前优先带上当前已保存地址，方便用户修改远程仓库时不必从头重输
  gitRemoteUrlDialogVisible.value = true // 只有首次未配置或用户需要改地址时才显示输入弹框，保持手动同步主流程足够直接
} // 首次配置 HTTPS 地址的弹框打开逻辑单独收口，避免按钮点击分支里夹杂过多表单状态处理

const closeGitRemoteUrlDialog = () => {
  if (gitSyncStatus.value.isSyncing) return // push 进行中时不允许关闭弹框，避免用户误以为同步已经结束
  gitRemoteUrlDialogVisible.value = false // 用户取消首次配置或配置成功后统一关闭输入弹框，保持交互出口一致
} // Git 地址输入弹框关闭逻辑集中放在一个方法里，避免取消和成功分支重复维护同一状态

const submitGitRemoteUrl = async () => {
  const normalizedGitRemoteUrl = gitRemoteUrlInput.value.trim() // 用户输入的 HTTPS 地址先统一裁剪空白，避免复制时多出空格导致主进程校验失败
  if (!normalizedGitRemoteUrl) {
    showTaskCreateMessage('warning', '请输入 HTTPS 的 Git 地址') // 空地址时直接在当前窗口提示，避免发起一次无意义主进程同步请求
    return
  }
  const syncResult = await window.api.configureGitSyncRemoteAndSync(normalizedGitRemoteUrl) // 首次配置地址后立即交给主进程保存并执行首次同步，避免页面层拆成“先保存再同步”两段流程
  await loadGitSyncStatus() // 首次配置成功或失败后都立即重拉最新状态，保证按钮和弹框的 loading/禁用状态与主进程真实结果重新对齐
  showTaskCreateMessage(syncResult.success ? 'success' : 'warning', syncResult.message) // 首次配置后的结果统一走本地轻提示，满足未安装 Git 或认证失败时在当前窗口即时反馈
  if (syncResult.success) gitRemoteUrlDialogVisible.value = false // 首次同步成功后再关闭弹框，避免失败时用户还要重新打开弹框继续修改地址
} // 首次配置 Git 地址后的提交流程统一收口，保证保存地址、首次 push 和页面提示始终走同一条主链路

const triggerGitSync = async () => {
  if (gitSyncStatus.value.isSyncing) return // push 进行中时按钮已经禁用，这里仍额外兜底一次避免极端情况下重复触发并发同步
  if (!gitSyncStatus.value.isConfigured) {
    openGitRemoteUrlDialog() // 用户还没配置过远程地址时，点击按钮直接进入 HTTPS 地址输入弹框而不是发起无意义同步
    return
  }
  const syncResult = await window.api.manualGitSync() // 已配置远程地址后手动点击按钮就直接执行一次完整同步，保持交互足够直接
  await loadGitSyncStatus() // 手动同步结束后立即刷新主进程状态快照，保证按钮 loading、最近结果和提示文案与真实执行结果一致
  showTaskCreateMessage(syncResult.success ? 'success' : 'warning', syncResult.message) // 手动同步成功失败都统一走本地轻提示，让用户即时知道这次 push 的真实结果
} // 数据同步按钮统一走这里分流首次配置和后续手动同步，避免模板里直接写复杂条件判断

const triggerAppUpdateCheck = async () => {
  if (isAppUpdateBusy.value) return // 更新流程进行中时按钮已经禁用，这里额外兜底一次避免极端情况下重复点击
  console.log('[task-create] 用户点击检查更新按钮，开始请求主进程检查更新') // 手动检查更新入口统一打印日志，便于控制台确认按钮点击已经真正落到 IPC 链路
  applyAppUpdateStatus(await window.api.checkAppForUpdates()) // 点击按钮后立即让主进程发起更新检查，并先同步一次返回快照减少界面等待感
} // “检查更新”按钮统一走这里发起主进程自动更新链路，避免模板里直接调用 IPC 细节

const todoStorageLocationTooltipContent = computed(() => `当前存储位置: ${todoStorageDir.value || '读取中...'}`) // 打开存储位置按钮悬停时统一显示当前真实目录，替代底部常驻路径文案

const selectTodoStorageLocationTooltipContent = computed(() => `当前存储位置: ${todoStorageDir.value || '读取中...'}`) // 选择存储位置按钮悬停时也复用同一路径提示，避免用户切换目录前不知道当前目录

const gitSyncTooltipContent = computed(() => `同步状态: ${gitSyncStatus.value.lastMessage || (gitSyncStatus.value.isConfigured ? '已配置自动同步' : '尚未配置数据同步')}${gitSyncStatus.value.remoteUrl ? `\n远程仓库: ${gitSyncStatus.value.remoteUrl}` : ''}`) // 数据同步按钮悬停时把最近结果和远程地址合并展示，替代底部两行状态说明

const appUpdateTooltipContent = computed(() => `更新状态: ${appUpdateStatus.value.message}`) // 检查更新按钮悬停时只显示最近一次更新结论，替代底部更新状态常驻文案

const openTodoStorageLocation = async () => {
  const openResult = await window.api.openTodoStorageLocation()
  todoStorageDir.value = openResult.storageDir // 打开目录成功或失败都同步最新路径，避免页面停留在旧目录提示
  console.log('[task-create] 打开任务存储目录结果:', openResult.storageDir, '是否成功:', openResult.opened, '消息:', openResult.message) // 打开目录动作统一打印结果，便于用户在控制台确认系统资源管理器是否真正被拉起
  showTaskCreateMessage(openResult.opened ? 'success' : 'warning', openResult.opened ? '已打开存储位置' : openResult.message)
} // “打开存储位置”按钮只负责打开当前生效目录，避免页面层自己拼接路径或猜测默认目录

const selectTodoStorageLocation = async () => {
  const confirmed = await taskGroupConfirmRef.value?.openConfirm({
    title: '修改存储位置',
    message: '修改后历史数据将会丢失，确认继续吗？',
    confirmButtonText: '继续修改',
    cancelButtonText: '取消'
  }) || false // 修改存储目录前统一先做二次确认，明确告诉用户切换后不会迁移旧目录里的历史数据
  if (!confirmed) return
  const selectResult = await window.api.selectTodoStorageLocation()
  todoStorageDir.value = selectResult.storageDir // 不论用户是否真的切换成功，都同步主进程返回的当前真实目录避免页面状态漂移
  console.log('[task-create] 选择任务存储目录结果:', selectResult.storageDir, '是否发生变化:', selectResult.changed, '是否默认目录:', selectResult.usesDefault) // 切换目录后把结果完整打到日志，便于用户在控制台确认是否生效
  if (!selectResult.changed) {
    showTaskCreateMessage('info', '存储位置未变化')
    return
  }
  await loadTaskGroups() // 存储目录切换后立即重载任务组，保证当前页面后续操作读取的是新目录下的固定文件
  await loadHistoricalPendingTasks() // 存储目录切换后同步重载历史未完成任务，避免界面继续展示旧目录的历史数据快照
  showTaskCreateMessage('success', '存储位置修改成功')
} // “选择存储位置”按钮在确认后才真正拉起系统目录选择器，并在切换后刷新当前页面依赖的新目录数据

const moveHistoricalTaskToToday = async (historicalTask: HistoricalPendingTaskItem) => {
  const historicalTaskKey = createHistoricalPendingTaskKey(historicalTask) // 当前点击行统一先计算唯一键，保证按钮 loading 和重复点击保护使用同一份标识
  if (movingHistoricalTaskKey.value === historicalTaskKey) return // 同一条历史任务正在搬运时直接跳过，避免重复触发两次跨文件写盘
  movingHistoricalTaskKey.value = historicalTaskKey // 发起跨文件搬运前先锁定当前行按钮，防止用户在主进程写盘完成前重复点击
  try {
    const moveResult = await window.api.moveHistoricalTaskToToday(historicalTask.sourceDateKey, historicalTask.sourceIndex) // “移到今日”统一交给主进程按来源文件日期和顶层索引搬运，避免页面层误用创建时间反推来源文件
    showTaskCreateMessage(moveResult.moved ? 'success' : 'info', moveResult.message) // 搬运结果统一走当前窗口轻提示，成功失败都让用户即时知道真实状态
    await loadHistoricalPendingTasks() // 每次搬运后都重新拉一遍历史列表，避免旧索引和旧来源文件状态继续留在界面上
  }
  finally {
    movingHistoricalTaskKey.value = '' // 不论成功还是失败都释放当前行 loading 状态，保证用户后续还能继续操作其它历史任务
  }
}

const loadTaskGroups = async () => {
  taskGroups.value = await readTaskGroups() // 窗口打开后立即读取固定任务组配置，保证下拉框展示最新组别
  console.log('[task-create] 已加载任务组下拉数据, 当前任务组数:', taskGroups.value.length) // 渲染进程打印任务组加载结果，便于用户在控制台核对下拉数据来源
}

const normalizeFiniteNumber = (value: number | undefined | null) => Number.isFinite(value) ? Number(value) : 0 // 计数组相关数字输入统一按有限数字处理，输入为空或非法时回退成 0 避免落盘脏值

const selectedTaskGroupEntity = computed(() => taskGroups.value.find(item => item.taskGroup === taskGroup.value.trim()) || null) // 当前任务录入区统一按已选组名回查完整组配置，便于判断是否展示计数输入和显示单位

const isSelectedCounterGroup = computed(() => selectedTaskGroupEntity.value?.groupType === 'counter') // 只有当前选中组是计数组时才展示任务计数输入框，普通组保持原表单体验

const selectedTaskGroupCounterUnit = computed(() => selectedTaskGroupEntity.value?.counterUnit || '') // 任务录入区计数输入旁边直接展示当前组单位，避免用户在输入时忘记当前数字的语义

watch(selectedTaskGroupEntity, latestSelectedTaskGroupEntity => {
  if (latestSelectedTaskGroupEntity?.groupType === 'counter') {
    if (!Number.isFinite(taskCounterValue.value)) taskCounterValue.value = 0 // 当前切到计数组且任务计数还未填写时，先补一个 0 作为可编辑初值减少额外点击
    return
  }
  taskCounterValue.value = undefined // 当前切回普通组时立即清掉计数值，避免普通任务误把上一个计数组的数字一起提交
}) // 任务计数输入框显隐完全跟随当前组配置，切组时同步重置对应草稿避免跨组串值

const createTaskGroupDraft = (taskGroupName: string, taskGroupColor: string): TaskGroupEntity => ({
  groupId: '',
  taskGroup: taskGroupName,
  taskGroupColor,
  groupType: newTaskGroupIsCounter.value ? 'counter' : 'normal',
  counterInitialValue: normalizeFiniteNumber(newTaskGroupCounterInitialValue.value),
  counterUnit: newTaskGroupCounterUnit.value.trim()
}) // 子窗口新增组别时直接使用组件回传的最终颜色和其它草稿创建任务组，避免父层继续维护颜色 UI 状态

const getTaskGroupById = (groupId: string) => taskGroups.value.find(item => item.groupId === groupId) // 组别编辑和删除都统一按 groupId 找目标项，避免改名后再靠组名匹配产生歧义

const clearPendingTaskGroupClick = () => {
  if (pendingTaskGroupClickTimer.value === null) return // 当前没有待执行的单击选择时直接跳过，避免重复 clearTimeout
  window.clearTimeout(pendingTaskGroupClickTimer.value) // 双击命中或浮层关闭时统一取消尚未执行的单击选择，避免误触发关闭浮层
  pendingTaskGroupClickTimer.value = null // 计时器清空后下次点击才能重新进入新的判定周期
} // 单击延迟计时器集中收口，避免组名和颜色圆点各自维护导致状态漂移

const resetTaskGroupEditingState = () => {
  clearPendingTaskGroupClick() // 浮层关闭或切换编辑态前先取消尚未执行的单击逻辑，避免延迟 click 在新状态里误触发
  cancelRenameTaskGroup() // 清掉组名编辑态，保证浮层再次打开时回到稳定的选择视图
} // 所有组别内联编辑态统一从这里复位，减少多个分支各自遗漏某个状态字段

const queueSelectTaskGroup = (taskGroupItem: TaskGroupEntity) => {
  clearPendingTaskGroupClick() // 每次新的单击都先取消上一次待执行任务，保证只保留最后一次点击意图
  pendingTaskGroupClickTimer.value = window.setTimeout(() => {
    pendingTaskGroupClickTimer.value = null // 延迟任务开始执行时先清空计时器，避免后续双击逻辑继续误判为仍有待执行 click
    console.log('[task-create] 任务组单击判定生效, 即将选择组别:', taskGroupItem.taskGroup) // 单击真正落到选择逻辑时再打印日志，便于区分和双击编辑分流结果
    selectTaskGroup(taskGroupItem.taskGroup)
  }, TASK_GROUP_DOUBLE_CLICK_DELAY) // 单击选择稍微延迟，给同一位置的双击编辑留出取消首个 click 的时间窗
} // 整个组胶囊统一复用同一套单击判定逻辑，保证后续体验一致

const startRenameTaskGroup = (taskGroupItem: TaskGroupEntity) => {
  clearPendingTaskGroupClick() // 双击改名命中后立即取消待执行的单击选择，避免先选中再把浮层关掉
  editingTaskGroupId.value = taskGroupItem.groupId // 双击组名时只切到当前任务组的输入态，保持其它任务组仍可继续点击选择
  editingTaskGroupName.value = taskGroupItem.taskGroup // 进入改名态时先带上旧组名，减少用户额外重新输入成本
  editingTaskGroupIsCounter.value = taskGroupItem.groupType === 'counter' // 进入编辑态时同步带入当前任务组类型，保证计数组配置修改基于真实旧值展开
  editingTaskGroupCounterInitialValue.value = taskGroupItem.counterInitialValue // 进入编辑态时同步带入当前累计初始值值，避免用户需要重新手动抄旧值
  editingTaskGroupCounterUnit.value = taskGroupItem.counterUnit // 进入编辑态时同步带入当前单位文案，方便用户只改其中一个字段
  isTaskGroupPopoverVisible.value = true // 双击改名时强制保持外层浮层打开，避免原生 click 链路把编辑态提前打断
  console.log('[task-create] 已进入任务组改名态:', taskGroupItem.groupId, taskGroupItem.taskGroup) // 用户进入改名态时打印主键和旧组名，便于控制台核对当前编辑目标
} // 改名入口统一负责处理单击分流和互斥编辑态，真正落盘仍由提交方法处理

const cancelRenameTaskGroup = () => {
  editingTaskGroupId.value = '' // 取消改名时立即退出当前输入态，避免组别浮层里残留半编辑状态
  editingTaskGroupName.value = '' // 退出改名态时同步清空草稿，避免下一次双击沿用旧输入
  editingTaskGroupIsCounter.value = false // 退出编辑态时同步清掉组类型草稿，避免下次双击沿用上一组配置
  editingTaskGroupCounterInitialValue.value = 0 // 退出编辑态时同步清掉累计初始值值草稿，保证每次进入编辑态都从真实组配置重新取值
  editingTaskGroupCounterUnit.value = '' // 退出编辑态时同步清掉单位草稿，避免不同组之间串值
} // 改名取消逻辑单独收口，避免确认、取消和删除分支重复维护同一组状态

const submitRenameTaskGroup = async (taskGroupItem: TaskGroupEntity, taskGroupColor: string) => {
  const normalizedTaskGroupName = editingTaskGroupName.value.trim() // 改名前先统一裁剪空白，避免同名任务组因为空格差异被写成多份
  const normalizedEditingGroupType = taskGroupItem.groupType === 'normal' ? 'normal' : (editingTaskGroupIsCounter.value ? 'counter' : 'normal') // 普通组编辑时强制维持普通组，避免用户把既有普通组切成计数组后打乱累计统计口径
  const normalizedEditingCounterInitialValue = normalizedEditingGroupType === 'counter' ? normalizeFiniteNumber(editingTaskGroupCounterInitialValue.value) : 0 // 只有当前仍是计数组时才保留基线值，普通组统一回退成 0 避免残留旧草稿
  const normalizedEditingCounterUnit = normalizedEditingGroupType === 'counter' ? editingTaskGroupCounterUnit.value.trim() : '' // 只有计数组才保留单位，普通组编辑保存时统一清空避免落盘无意义字段
  const normalizedEditingTaskGroupColor = taskGroupColor || taskGroupItem.taskGroupColor // 编辑颜色统一改成直接接收组件回传值，避免父层继续维护独立颜色草稿状态
  if (!normalizedTaskGroupName) {
    showTaskCreateMessage('warning', '组名不能为空') // 空组名时直接提示并保留输入态，便于用户立刻继续修正
    return
  }
  if (taskGroups.value.some(item => item.groupId !== taskGroupItem.groupId && item.taskGroup === normalizedTaskGroupName)) {
    showTaskCreateMessage('warning', '组名已存在') // 目标组名已被其它任务组占用时直接拦截，避免改名后写出重复配置
    return
  }
  if (normalizedTaskGroupName === taskGroupItem.taskGroup) {
    const isSameTaskGroupConfig = taskGroupItem.groupType === normalizedEditingGroupType && taskGroupItem.counterInitialValue === normalizedEditingCounterInitialValue && taskGroupItem.counterUnit === normalizedEditingCounterUnit && taskGroupItem.taskGroupColor === normalizedEditingTaskGroupColor // 组名没变时要把颜色也纳入同一份配置比较，避免只改颜色时被误判成无变化
    if (isSameTaskGroupConfig) {
      cancelRenameTaskGroup() // 用户未实际修改任何字段时直接退出输入态，避免再发一次无意义更新请求
      return
    }
  }
  taskGroups.value = await updateTaskGroup(taskGroupItem.groupId, {
    ...taskGroupItem,
    taskGroup: normalizedTaskGroupName,
    taskGroupColor: normalizedEditingTaskGroupColor,
    groupType: normalizedEditingGroupType,
    counterInitialValue: normalizedEditingCounterInitialValue,
    counterUnit: normalizedEditingCounterUnit
  }) // 任务组编辑统一按 groupId 更新，并让主进程同步历史任务里的组快照和计数组配置
  if (taskGroup.value === taskGroupItem.taskGroup) taskGroup.value = normalizedTaskGroupName // 当前窗口已选中的任务组若正好被改名，则同步切换为新名字避免提交旧值
  console.log('[task-create] 已完成任务组编辑:', taskGroupItem.groupId, '=>', normalizedTaskGroupName, '颜色:', normalizedEditingTaskGroupColor, '计数组:', normalizedEditingGroupType === 'counter', '初始值值:', normalizedEditingCounterInitialValue, '单位:', normalizedEditingCounterUnit || '无') // 编辑成功后把最终提交颜色也打到日志里，便于用户在控制台直接核对这次颜色修改是否生效
  cancelRenameTaskGroup()
  showTaskCreateMessage('success', '组别配置修改成功')
} // 编辑成功后刷新当前任务组列表并同步当前选择，避免浮层和提交值继续保留旧配置

const removeTaskGroup = async (taskGroupItem: TaskGroupEntity) => {
  const confirmed = await taskGroupConfirmRef.value?.openConfirm({
    title: '删除组别',
    message: `确认删除组别“${taskGroupItem.taskGroup}”吗？`,
    confirmButtonText: '删除',
    cancelButtonText: '取消'
  }) || false // 删除组别统一走本地确认框，避免 Electron 子窗口里全局确认框位置异常
  if (!confirmed) return
  taskGroups.value = await deleteTaskGroup(taskGroupItem.groupId) // 删除组别统一按 groupId 执行，避免改名后再按旧名字定位产生误删
  if (taskGroup.value === taskGroupItem.taskGroup) taskGroup.value = '' // 当前已选中的组别被删掉时同步清空选择，避免用户继续提交一个已不存在的组别
  cancelRenameTaskGroup()
  showTaskCreateMessage('success', '组别删除成功')
} // 删除完成后立即刷新任务组缓存并清掉潜在的当前选择，保证浮层和提交值同步回到最新状态

const showTaskGroupDeleteBlockedMessage = () => {
  showTaskCreateMessage('warning', '当前分组存在任务, 无法删除') // 删除被 usageCount 拦截时统一走当前窗口轻提示，明确告诉用户该分组仍然被任务引用
} // 删除禁用原因提示单独收口，避免子组件直接依赖 LocalMessageTip 细节

const closeTaskGroupPopover = () => {
  newTaskGroup.value = '' // 关闭组别浮层时顺手清掉新增组别草稿，避免旧输入残留到下一次操作
  newTaskGroupIsCounter.value = false // 关闭浮层时同步清掉新增计数组开关，保证下次打开仍从普通组默认态开始
  newTaskGroupCounterInitialValue.value = 0 // 关闭浮层时同步重置累计初始值值草稿，避免下次新增误用上次输入
  newTaskGroupCounterUnit.value = '' // 关闭浮层时同步清掉计数单位草稿，避免下次新增沿用旧单位
  resetTaskGroupEditingState() // 关闭浮层时统一清掉所有内联编辑态，保证再次打开时回到干净的基础视图
  isTaskGroupPopoverVisible.value = false // 选择完成或用户主动关闭后统一收起浮层，保持主界面横向布局干净
} // 组别浮层关闭逻辑集中放在一个方法里，避免不同操作分支重复维护相同状态

const selectTaskGroup = (selectedTaskGroup: string) => {
  taskGroup.value = selectedTaskGroup.trim() // 点击组别按钮时直接把当前组别切成目标值，保持交互和标签选择一致
  console.log('[task-create] 已从组别浮层选择任务组:', taskGroup.value) // 用户点选组别时立即打印结果，便于控制台核对当前实际选中项
  closeTaskGroupPopover()
} // 组别网格按钮只负责选中当前组别并关闭浮层，保持行为足够直接

const submitTaskGroup = async (taskGroupColor: string) => {
  const normalizedTaskGroup = newTaskGroup.value.trim() // 新增组别前先统一裁剪空白，避免同名组别被写成多份
  const normalizedTaskGroupColor = taskGroupColor.trim() // 新增组别颜色统一直接用组件回传值，避免父层继续维护额外颜色 ref
  if (!normalizedTaskGroup) {
    console.log('[task-create] 新增组别被拦截: 组别为空') // 空组别时打印拦截日志，便于用户在控制台核对为何没有创建
    showTaskCreateMessage('warning', '组别不能为空')
    return
  }
  const existedTaskGroup = taskGroups.value.find(item => item.taskGroup === normalizedTaskGroup)
  if (existedTaskGroup) {
    taskGroup.value = existedTaskGroup.taskGroup // 已存在同名组别时直接选中，减少用户重复回到第一行再选择
    console.log('[task-create] 任务组已存在, 直接选中现有组别:', normalizedTaskGroup) // 已存在组别时打印复用日志，便于核对没有重复写入固定文件
    closeTaskGroupPopover()
    showTaskCreateMessage('info', '组别已存在，已为你选中')
    return
  }
  if (!normalizedTaskGroupColor) {
    console.log('[task-create] 新增组别被拦截: 颜色未选择') // 用户未选颜色时直接拦截创建，保证每个任务组都带明确颜色配置
    showTaskCreateMessage('warning', '请选择组别颜色')
    return
  }
  taskGroups.value = await createTaskGroup(createTaskGroupDraft(normalizedTaskGroup, normalizedTaskGroupColor)) // 新组别通过固定任务组接口立即落盘，并把组件回传的颜色一并写入固定文件
  taskGroup.value = normalizedTaskGroup // 新增成功后立即把第一行选中项切到新组别，减少用户重复选择
  closeTaskGroupPopover()
  console.log('[task-create] 已新增任务组并刷新下拉数据, 当前任务组数:', taskGroups.value.length) // 创建成功后打印最新数量，便于核对新增组别是否已经生效
  showTaskCreateMessage('success', '组别新增成功')
}

const submitTask = async () => {
  const normalizedTaskGroup = taskGroup.value.trim() // 提交前统一裁剪组别空白，避免把只有空格的选择值当成有效组别
  const normalizedTaskContext = taskContext.value.trim() // 提交前统一裁剪任务内容空白，避免写入纯空格任务
  if (!normalizedTaskGroup) {
    console.log('[task-create] 提交任务被拦截: 组别为空') // 缺少组别时打印拦截日志，便于控制台排查提交失败原因
    showTaskCreateMessage('warning', '请选择组别')
    return
  }
  if (!normalizedTaskContext) {
    console.log('[task-create] 提交任务被拦截: 任务内容为空') // 缺少任务内容时打印拦截日志，便于控制台排查提交失败原因
    showTaskCreateMessage('warning', '任务内容不能为空')
    return
  }
  if (isSelectedCounterGroup.value && !Number.isFinite(taskCounterValue.value)) {
    console.log('[task-create] 提交任务被拦截: 计数组任务缺少计数值') // 当前组是计数组时必须显式填写本次任务计数，避免把任务描述和数量混在 taskContext 里
    showTaskCreateMessage('warning', '请填写计数值')
    return
  }
  await window.api.submitCreateTask({
    taskGroup: normalizedTaskGroup,
    taskContext: normalizedTaskContext,
    counterValue: isSelectedCounterGroup.value ? normalizeFiniteNumber(taskCounterValue.value) : undefined
  }) // 点击新增后把组别、任务名称和计数值交给主进程，再回传主页面统一创建任务
}

const closeTaskCreateWindow = () => {
  console.log('[task-create] 用户点击退出按钮, 即将关闭当前新建任务窗口') // 页面内退出按钮统一直接关闭当前 Electron 子窗口，替代系统标题栏关闭入口
  window.close() // 当前页面只运行在独立的新建任务子窗口里，因此直接关闭浏览器窗口即可结束当前录入流程
} // 无标题栏后保留页面内显式退出入口，避免用户只能依赖系统快捷键关闭窗口

const ensureHiddenTaskCreateScrollbarStyle = () => {
  if (document.getElementById('task-create-hidden-scrollbar-style')) return // 同一窗口热更新或重复挂载时直接复用已有样式节点，避免重复注入同一份滚动条规则
  const styleElement = document.createElement('style') // 通过脚本注入伪元素规则，避免依赖 style 标签同时满足真正隐藏滚动条的要求
  styleElement.id = 'task-create-hidden-scrollbar-style' // 给样式节点固定 id，便于后续判断是否已注入
  styleElement.textContent = `
[data-task-create-scroll='true'] {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
[data-task-create-scroll='true']::-webkit-scrollbar {
  display: none;
}
` // WebKit 浏览器直接隐藏滚动条，Firefox 和旧版 Edge 也同步走对应属性保证当前窗口内统一无滚动条
  document.head.appendChild(styleElement) // 样式只注入当前渲染窗口的 head，不会影响主窗口或其它页面
} // 新建任务窗口滚动条隐藏规则单独收口，避免模板和挂载逻辑重复拼接同一份样式

const markTaskCreateScrollContainer = () => {
  if (!taskCreateScrollContainerRef.value) return // 滚动容器尚未挂载完成时直接跳过，避免给空引用写属性
  taskCreateScrollContainerRef.value.setAttribute('data-task-create-scroll', 'true') // 只给当前窗口滚动容器打标记，让隐藏滚动条规则精确命中目标节点
} // 滚动容器属性标记单独收口，便于后续结构调整时继续复用同一入口

const stopGitSyncStatusChangedListening = window.api.onGitSyncStatusChanged(status => {
  applyGitSyncStatus(status) // 主进程同步状态一旦变化就立即回写当前页面，保证按钮 loading 和禁用状态能够实时跟上自动 push 进度
})

const stopAppUpdateStatusChangedListening = window.api.onAppUpdateStatusChanged(status => {
  applyAppUpdateStatus(status, true) // 主进程自动更新状态变化后立即回写当前页面，保证按钮文案、进度弹窗和安装提示实时刷新
})

onMounted(() => {
  ensureHiddenTaskCreateScrollbarStyle() // 页面挂载后先注入隐藏滚动条规则，确保当前 Electron 子窗口滚动区域从首次渲染开始就不显示滚动条
  markTaskCreateScrollContainer() // 给当前滚动容器补上专用标记，确保隐藏滚动条规则只影响这个页面的滚动区域
  void loadTaskGroups() // 新建任务窗口挂载后立即准备组选项，避免用户手动输入组别
  void loadHistoricalPendingTasks() // 新建任务窗口挂载后立即准备历史未完成任务列表，方便用户直接把延期任务移到今天继续处理
  void loadTodoStorageLocation() // 新建任务窗口挂载后同步读取当前生效目录，保证底部两个按钮从首次显示起就指向真实路径
  void loadGitSyncStatus() // 新建任务窗口挂载后同步读取 Git 同步状态，保证“数据同步”按钮从首次显示开始就反映真实配置和 loading 状态
  void loadAppUpdateStatus() // 新建任务窗口挂载后同步读取当前应用更新状态，保证按钮和进度弹窗能恢复主进程真实进度
})

onBeforeUnmount(() => {
  stopGitSyncStatusChangedListening() // 当前窗口关闭前及时解绑 Git 同步状态监听，避免窗口重复打开后叠加多份广播订阅
  stopAppUpdateStatusChangedListening() // 当前窗口关闭前同步解绑自动更新状态监听，避免重复打开窗口后叠加多份进度广播
})
</script>

<template>
  <div ref="taskCreateScrollContainerRef" style=" padding: 20px; ">
    <!-- 本地轻提示组件固定挂在当前窗口页面里，避免 Electron 子窗口里的全局消息兼容问题 -->
    <LocalMessageTip ref="taskCreateMessageRef"></LocalMessageTip>
    <!-- 本地确认框固定挂在当前窗口页面里，供任务组删除时稳定复用 -->
    <LocalConfirmDialog ref="taskGroupConfirmRef"></LocalConfirmDialog>

    <TaskCreateComposerPanel :task-group="taskGroup" :task-groups="taskGroups" :task-context="taskContext" :task-counter-value="taskCounterValue"
      :is-selected-counter-group="isSelectedCounterGroup" :selected-task-group-counter-unit="selectedTaskGroupCounterUnit"
      :is-task-group-popover-visible="isTaskGroupPopoverVisible" :new-task-group="newTaskGroup" :new-task-group-is-counter="newTaskGroupIsCounter"
      :new-task-group-counter-initial-value="newTaskGroupCounterInitialValue" :new-task-group-counter-unit="newTaskGroupCounterUnit"
      :editing-task-group-id="editingTaskGroupId" :editing-task-group-name="editingTaskGroupName"
      :editing-task-group-is-counter="editingTaskGroupIsCounter" :editing-task-group-counter-initial-value="editingTaskGroupCounterInitialValue"
      :editing-task-group-counter-unit="editingTaskGroupCounterUnit" :on-reset-task-group-editing-state="resetTaskGroupEditingState"
      :on-submit-task-group="submitTaskGroup" :on-queue-select-task-group="queueSelectTaskGroup" :on-start-rename-task-group="startRenameTaskGroup"
      :on-submit-rename-task-group="submitRenameTaskGroup" :on-cancel-rename-task-group="cancelRenameTaskGroup"
      :on-remove-task-group="removeTaskGroup" :on-show-task-group-delete-blocked-message="showTaskGroupDeleteBlockedMessage"
      :on-submit-task="submitTask" :on-close-task-create-window="closeTaskCreateWindow" @update:task-group="taskGroup = $event"
      @update:task-context="taskContext = $event" @update:task-counter-value="taskCounterValue = $event"
      @update:is-task-group-popover-visible="isTaskGroupPopoverVisible = $event" @update:new-task-group="newTaskGroup = $event"
      @update:new-task-group-is-counter="newTaskGroupIsCounter = $event"
      @update:new-task-group-counter-initial-value="newTaskGroupCounterInitialValue = $event"
      @update:new-task-group-counter-unit="newTaskGroupCounterUnit = $event" @update:editing-task-group-name="editingTaskGroupName = $event"
      @update:editing-task-group-is-counter="editingTaskGroupIsCounter = $event"
      @update:editing-task-group-counter-initial-value="editingTaskGroupCounterInitialValue = $event"
      @update:editing-task-group-counter-unit="editingTaskGroupCounterUnit = $event"></TaskCreateComposerPanel>

    <TaskCreateHistoricalPanel :historical-pending-tasks="historicalPendingTasks" :moving-historical-task-key="movingHistoricalTaskKey"
      :on-move-historical-task-to-today="moveHistoricalTaskToToday">
    </TaskCreateHistoricalPanel>


    <!-- 底部按钮区 -->
    <div style="margin-top: 10px;">
      <el-tooltip :content="todoStorageLocationTooltipContent" placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60"
        :hide-after="0">
        <el-button round @click="openTodoStorageLocation">打开存储位置</el-button>
      </el-tooltip>
      <el-tooltip :content="selectTodoStorageLocationTooltipContent" placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60"
        :hide-after="0">
        <el-button round @click="selectTodoStorageLocation">选择存储位置</el-button>
      </el-tooltip>
      <el-tooltip :content="gitSyncTooltipContent" placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
        <el-button round :loading="gitSyncStatus.isSyncing" :disabled="gitSyncStatus.isSyncing" @click="triggerGitSync">{{ gitSyncStatus.isSyncing ?
          '数据同步中' : '数据同步' }}</el-button>
      </el-tooltip>
      <el-tooltip :content="appUpdateTooltipContent" placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
        <el-button round :loading="isAppUpdateBusy" :disabled="isAppUpdateBusy" @click="triggerAppUpdateCheck">{{ appUpdateButtonText }}</el-button>
      </el-tooltip>
    </div>

    <el-dialog v-model="gitRemoteUrlDialogVisible" title="配置数据同步" width="640px" :close-on-click-modal="false"
      :close-on-press-escape="!gitSyncStatus.isSyncing" :show-close="!gitSyncStatus.isSyncing" style="max-width: calc(100vw - 32px);">
      <!-- 首次配置时只保留一个输入框和最小提示文案，避免把简单的 HTTPS 地址录入做成复杂表单 -->
      <div style="display: flex; flex-direction: column; gap: 12px;">
        <div style="color: #606266; line-height: 1.6;">请输入 HTTPS 的 Git 地址，例如: https://gitee.com/twilight-and-morning-mist/corner-todo_data</div>
        <el-input v-model="gitRemoteUrlInput" placeholder="请输入 HTTPS 的 Git 地址" :disabled="gitSyncStatus.isSyncing"></el-input>
      </div>
      <template #footer>
        <div style="display: flex; justify-content: flex-end; gap: 8px;">
          <el-button :disabled="gitSyncStatus.isSyncing" @click="closeGitRemoteUrlDialog">取消</el-button>
          <el-button type="primary" :loading="gitSyncStatus.isSyncing" :disabled="gitSyncStatus.isSyncing"
            @click="submitGitRemoteUrl">确认并同步</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog v-model="appUpdateDialogVisible" :title="appUpdateDialogTitle" width="520px" :close-on-click-modal="false"
      :close-on-press-escape="false" :show-close="false" style="max-width: calc(100vw - 32px);">
      <!-- 应用更新长流程统一在当前弹窗里展示，避免下载过程中只靠按钮文案变化导致用户感知不明显 -->
      <div style="display: flex; flex-direction: column; gap: 12px;">
        <div style="color: #606266; line-height: 1.6;">{{ appUpdateStatus.message }}</div>
        <el-progress :percentage="Math.round(appUpdateStatus.percent)" :status="appUpdateProgressStatus"></el-progress>
        <div style="color: #909399; font-size: 12px; line-height: 1.6;">当前版本: {{ appUpdateStatus.version || '未返回版本号' }}</div>
        <div style="color: #909399; font-size: 12px; line-height: 1.6;">下载完成后将自动安装并重启应用</div>
      </div>
    </el-dialog>

  </div>
</template>
