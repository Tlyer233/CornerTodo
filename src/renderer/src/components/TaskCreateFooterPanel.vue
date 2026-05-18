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

interface Props {
  onShowTaskCreateMessage: (type: 'success' | 'warning' | 'info', message: string) => void
  onConfirmChangeTodoStorageLocation: () => Promise<boolean>
  onTodoStorageLocationChanged: () => void | Promise<void>
} // 底部组件只向父层请求轻提示、确认框和切换目录后的联动刷新，避免直接依赖父层其它状态

const props = defineProps<Props>()

const todoStorageDir = ref('') // 当前生效任务存储目录单独缓存到底部组件内部，保证按钮 tooltip 和目录动作共享同一份真实路径
const gitSyncStatus = ref<GitSyncStatus>({ isConfigured: false, isSyncing: false, hasPendingSync: false, remoteUrl: '', branch: 'master', lastMessage: '尚未配置数据同步', lastResult: 'idle' }) // Git 同步状态下沉到底部组件内部，避免父层继续为底部按钮维护无关状态
const gitRemoteUrlDialogVisible = ref(false) // Git 远程地址输入弹框显隐只影响底部同步流程，直接在当前组件内维护即可
const gitRemoteUrlInput = ref('') // Git 远程地址输入草稿只在当前组件里使用，避免父层保留一次性表单状态
const appUpdateStatus = ref<AppUpdateStatus>({ phase: 'idle', message: '尚未检查更新', version: '', percent: 0 }) // 应用更新状态统一缓存主进程快照，保证按钮文案和下载进度始终同步
const appUpdateDialogVisible = ref(false) // 应用更新进度弹窗显隐只和底部更新流程有关，因此直接下沉到当前组件内部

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

const openGitRemoteUrlDialog = () => {
  gitRemoteUrlInput.value = gitSyncStatus.value.remoteUrl // 打开输入弹框前优先带上已保存地址，减少用户修改仓库地址时的重复输入
  gitRemoteUrlDialogVisible.value = true // 只有首次配置或用户准备修改地址时才显示输入弹框，保持主同步流程足够直接
} // Git 地址输入弹框打开逻辑单独收口，避免按钮点击分支里混入过多表单处理

const closeGitRemoteUrlDialog = () => {
  if (gitSyncStatus.value.isSyncing) return // push 进行中时不允许关闭弹框，避免用户误以为同步已经结束
  gitRemoteUrlDialogVisible.value = false // 用户取消或同步成功后统一关闭输入弹框，保持交互出口一致
} // Git 地址输入弹框关闭逻辑集中在这里，避免取消和成功分支重复写状态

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

const todoStorageLocationTooltipContent = computed(() => `当前存储位置: ${todoStorageDir.value || '读取中...'}`) // 打开存储位置按钮悬停时统一显示当前真实目录，替代常驻路径文案

const selectTodoStorageLocationTooltipContent = computed(() => `当前存储位置: ${todoStorageDir.value || '读取中...'}`) // 选择存储位置按钮悬停时也复用同一路径提示，帮助用户先确认当前目录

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

onMounted(() => {
  void loadTodoStorageLocation() // 底部组件挂载后立即读取当前存储目录，保证底部两个目录按钮从首次显示起就指向真实路径
  void loadGitSyncStatus() // 底部组件挂载后同步读取 Git 同步状态，保证“数据同步”按钮首次渲染就和真实状态对齐
  void loadAppUpdateStatus() // 底部组件挂载后同步读取应用更新状态，保证按钮和进度弹窗能恢复主进程真实进度
})

onBeforeUnmount(() => {
  stopGitSyncStatusChangedListening() // 当前组件卸载前及时解绑 Git 同步状态监听，避免窗口重复打开后叠加多份订阅
  stopAppUpdateStatusChangedListening() // 当前组件卸载前同步解绑应用更新状态监听，避免重复广播导致界面状态抖动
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
</template>
