<script setup lang="ts">
import { Top, CirclePlus, Histogram ,SemiSelect} from '@element-plus/icons-vue'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import LocalConfirmDialog from '../components/LocalConfirmDialog.vue'
import TODOItemComponent from '../components/TODOItemComponent.vue'
import type { CreateTaskEntity } from '../types/createTaskEntity'
import { createTaskGroup, readTaskGroups, type TaskGroupEntity } from '../types/taskGroupEntity'
import { formatTodoTaskTime, readTodoTasksByDate, saveTodoTasksByDate, type TodoTask } from '../types/todoEntity'

const mainConfirmDialogRef = ref<InstanceType<typeof LocalConfirmDialog> | null>(null) // 主窗口单独挂一份本地确认框实例，保证应用启动后即使新建窗口没开也能弹飞书重授权确认

// =================  置顶 ===========================
const topType = ref('') // 按钮样式始终映射主进程的真实置顶状态
const syncTopType = async function () {
  const keepVisibleAfterLeave = await window.api.getPinState() // 初次渲染时读取主进程“离开后是否保持显示”状态
  topType.value = keepVisibleAfterLeave ? 'primary' : '' // 根据真实状态刷新按钮高亮
}
const switchTopApp = async function () {
  const keepVisibleAfterLeave = await window.api.togglePinState() // 点击时只做一次 IPC，切换“离开后是否自动隐藏”
  topType.value = keepVisibleAfterLeave ? 'primary' : '' // 使用主进程返回值更新 UI，保证每次切换都和真实状态一致
}

// =================  任务数据 ===========================
const tasks = ref<TodoTask[]>([]) // 页面统一持有当天的任务源数据，再传给通用任务组件使用
const taskGroups = ref<TaskGroupEntity[]>([]) // 页面单独缓存固定任务组配置，新增任务时优先从 TaskGroup.json 里读取已有颜色
const hasLoadedTodayTasks = ref(false) // 只有当天文件完成初始化后，才允许后续 watch 把改动回写到磁盘
const taskGroupColors = ['#e9f7ef', '#eef4ff', '#fff4e8', '#f7eefc', '#eefbf8'] // 新建任务时优先复用现有分组色，不存在时按顺序分配一组小清新颜色

const createFallbackTaskGroup = (taskGroup: string): TaskGroupEntity => ({
  groupId: '',
  taskGroup,
  taskGroupColor: taskGroupColors[taskGroups.value.length % taskGroupColors.length],
  groupType: 'normal',
  counterInitialValue: 0,
  counterUnit: ''
}) // 固定任务组文件里还没有目标组别时，先按预设顺序分配一组小清新颜色，并默认当作普通组创建

const resolveTaskGroupInfo = (taskGroup: string) => {
  const normalizedTaskGroup = taskGroup.trim() // 空组别不写入固定任务组文件，也不挂任务组聚合信息
  if (!normalizedTaskGroup) return undefined
  const existedTaskGroup = taskGroups.value.find(item => item.taskGroup === normalizedTaskGroup)
  if (existedTaskGroup) return existedTaskGroup // 任务组文件里已存在配置时直接复用固定颜色，保证同组任务长期一致
  const existedTask = tasks.value.find(task => task.taskGroupInfo?.taskGroup === normalizedTaskGroup)
  if (existedTask?.taskGroupInfo) return existedTask.taskGroupInfo // 当天任务里已有同组任务但任务组缓存尚未同步时，继续复用现有任务上的组信息
  return createFallbackTaskGroup(normalizedTaskGroup)
}

const ensureTaskGroup = async (taskGroup: string) => {
  const normalizedTaskGroup = taskGroup.trim()
  if (!normalizedTaskGroup) return undefined // 未分组任务不落固定任务组文件，避免把空组名持久化成一条配置
  const existedTaskGroup = taskGroups.value.find(item => item.taskGroup === normalizedTaskGroup)
  if (existedTaskGroup) return existedTaskGroup
  const createdTaskGroups = await createTaskGroup(resolveTaskGroupInfo(normalizedTaskGroup)!)
  taskGroups.value = createdTaskGroups
  console.log('[task-group] 已创建任务组并写入固定文件, 当前任务组数:', taskGroups.value.length) // 新组别首次出现时立刻记录到 TaskGroup.json，便于后续颜色复用
  return taskGroups.value.find(item => item.taskGroup === normalizedTaskGroup) || resolveTaskGroupInfo(normalizedTaskGroup)
}

const appendTaskFromWindow = async (taskPayload: CreateTaskEntity) => {
  const normalizedTaskGroup = taskPayload.taskGroup.trim() // 新建窗口不填组别时按未分组展示，但不向固定任务组文件写入空名称
  const normalizedTaskContext = taskPayload.taskContext.trim()
  if (!normalizedTaskContext) return // 任务名为空时直接拦截，避免主页面插入无意义空任务
  const taskGroupInfo = await ensureTaskGroup(normalizedTaskGroup)
  const normalizedCounterValue = taskGroupInfo?.groupType === 'counter' && Number.isFinite(taskPayload.counterValue) ? taskPayload.counterValue : undefined // 只有计数组任务才真正落盘计数值，普通组继续保持无该字段
  tasks.value.push({
    finished: false,
    taskContext: normalizedTaskContext,
    counterValue: normalizedCounterValue,
    taskGroupInfo,
    taskTime: formatTodoTaskTime(),
    subtasks: []
  }) // 子窗口提交成功后由主页面统一补齐颜色、计数值和统一秒级时间，再把新任务插入今天的任务列表
}

const loadTaskGroups = async function () {
  taskGroups.value = await readTaskGroups() // 页面启动时先读取固定 TaskGroup.json，保证新增任务优先复用已有组色配置
  console.log('[task-group] 已加载固定任务组文件, 当前任务组数:', taskGroups.value.length) // 渲染进程打印任务组加载结果，便于核对固定分组配置是否已生效
}

const initializeTaskData = async () => {
  await loadTaskGroups() // 先确保任务组表完成 groupId 补齐和历史任务同步，再去读取今日任务避免把旧快照抢先读进内存
  await loadTodayTasks()
} // 主窗口启动时把任务组和今日任务初始化串成顺序流程，减少并发读取带来的竞态覆盖

// 加载今天的JSON文件
const loadTodayTasks = async function () {
  tasks.value = await readTodoTasksByDate() // 页面启动时优先读取今天对应的 json 文件，首次启动时主进程会自动创建当天文件
  console.log('[todo] 已加载今日任务文件, 当前任务数:', tasks.value.length) // 渲染进程打印加载结果，便于在控制台确认今天的数据是否已成功进入页面
  hasLoadedTodayTasks.value = true // 读完今天的文件后再开启自动保存，避免初始化阶段重复覆盖
}

// 写入JSON文件
const persistTasksImmediately = (latestTasks: TodoTask[]) => {
  console.log('[todo] 检测到任务变更, 立即写入今日文件, 当前任务数:', latestTasks.length) // 任何任务树变更发生时立刻打印保存日志，方便用户实时观察持久化触发时机
  void saveTodoTasksByDate(JSON.parse(JSON.stringify(latestTasks)) as TodoTask[]) // 任何增删改查后都立刻把当前任务树转成纯数据并写回当天 json 文件
}
// =================  新增任务弹窗 ===========================
const openTaskCreateWindow = () => {
  void window.api.openTaskCreateWindow() // 顶部新增按钮点击后打开居中的 Electron 新建任务窗口
}

const openReportPanelWindow = () => {
  void window.api.openReportPanelWindow() // 顶部打开报告按钮点击后打开居中的 Electron 报告窗口
}

const openTestWindow = () => {
  void window.api.openTestPanelWindow()
}

const stopTaskCreatedListening = window.api.onTaskCreated(taskPayload => {
  console.log('[todo] 收到新建任务窗口提交结果:', taskPayload) // 子窗口提交完成后在主页面打印表单结果，便于核对新任务是否已正确回传
  void appendTaskFromWindow(taskPayload) // 接收到子窗口的组别和任务名称后立即插入主列表，后续由同步监听立刻写盘
})

const stopTaskGroupsChangedListening = window.api.onTaskGroupsChanged(() => {
  console.log('[task-group] 收到任务组变更事件，开始刷新任务组缓存和今日任务快照') // 子窗口改组名或删组后主窗口立即重载内存数据，避免后续保存把旧快照写回磁盘
  void initializeTaskData()
})

const stopTodayTasksChangedListening = window.api.onTodayTasksChanged(() => {
  console.log('[todo] 收到今日任务变更事件，开始刷新今日任务快照') // 历史任务移到今日后主窗口立即重载当天文件，保证界面和磁盘保持一致
  void loadTodayTasks()
})

const stopFeishuManualAuthRequiredListening = window.api.onFeishuManualAuthRequired(payload => {
  void (async () => {
    console.log('[feishu-auth] 主窗口收到人工重授权提示:', payload.reason) // 主进程判断 refresh_token 无法继续自动续期时，主窗口立即打印原因便于控制台核对触发源
    const confirmed = await mainConfirmDialogRef.value?.openConfirm({
      title: '飞书需要重新授权',
      message: `${payload.reason}\n\n是否立即前往浏览器重新授权？`,
      confirmButtonText: '立即前往',
      cancelButtonText: '稍后再说'
    }) || false // 主窗口统一复用本地确认框承接飞书手动重授权确认，避免应用启动时只能依赖新建窗口接收提示
    if (!confirmed) return
    const authorizeResult = await window.api.startFeishuAuthorizationFlow()
    console.log('[feishu-auth] 主窗口触发浏览器重新授权结果:', authorizeResult) // 用户确认后把主进程返回结果打到日志里，便于核对浏览器授权页是否已成功拉起
  })()
}) // 应用运行期间只要必须人工重授权，就让主窗口也能稳定接住提示，避免只在新建窗口里处理导致漏弹

onMounted(() => {
  void syncTopType() // 页面挂载后立即同步一次离开隐藏开关状态
  void initializeTaskData() // 页面挂载后先串行初始化任务组和今日任务，避免并发读取导致 groupId 和组快照状态不一致
})

onBeforeUnmount(() => {
  stopTaskCreatedListening() // 页面卸载前取消子窗口提交监听，避免重复注册导致同一任务被插入多次
  stopTaskGroupsChangedListening() // 页面卸载前取消任务组变更监听，避免主窗口重建后重复触发同一轮刷新
  stopTodayTasksChangedListening() // 页面卸载前取消今日任务变更监听，避免历史任务搬运后触发多次重复刷新
  stopFeishuManualAuthRequiredListening() // 页面卸载前取消飞书人工重授权监听，避免主窗口重建后重复弹出同一轮确认框
})

watch(tasks, latestTasks => {
  if (!hasLoadedTodayTasks.value) return // 初始化未完成前不自动保存，避免把空数组写回当天文件
  persistTasksImmediately(latestTasks) // 任务树有任何增删改查后都立即回写到今天对应的 json 文件
}, { deep: true, flush: 'sync' })
</script>

<template>
  <LocalConfirmDialog ref="mainConfirmDialogRef"></LocalConfirmDialog>
  <!--顶部导航栏-->
  <!-- 顶部区域统一放置窗口控制和新建任务入口 -->
  <div style="display: flex; align-items: center; ; margin-bottom: 5px;">
    <!-- 高亮时表示离开窗口后保持显示，不高亮时表示离开自动隐藏 -->
    <el-button :icon="Top" circle @click="switchTopApp" :type="topType"></el-button>
    <!-- 点击后打开独立 Electron 新窗口录入组别和任务名称 -->
    <el-button :icon="CirclePlus" round @click="openTaskCreateWindow">新增任务</el-button>

    <el-button :icon="Histogram" round @click="openReportPanelWindow">打开报告</el-button>
    <el-button :icon="SemiSelect" circle @click ="openTestWindow"></el-button>
  </div>
  <!--滚动列表-->
  <!-- 任务列表由页面提供数据，组件只负责直接渲染和编辑 -->
  <TODOItemComponent :tasks="tasks"></TODOItemComponent>
  <!--右键弹窗-->


</template>
