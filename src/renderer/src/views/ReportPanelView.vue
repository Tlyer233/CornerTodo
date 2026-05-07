<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import LocalMessageTip from '../components/LocalMessageTip.vue'
import ReportGroupTabsPanel from '../components/ReportGroupTabsPanel.vue'
import ReportMonthCalendarPanel from '../components/ReportMonthCalendarPanel.vue'
import ReportSummaryPanel from '../components/ReportSummaryPanel.vue'
import ReportTimeHeatbar from '../components/ReportTimeHeatbar.vue'
import ReportWeekGroupTabsPanel from '../components/ReportWeekGroupTabsPanel.vue'
import ReportWeekHeatbar from '../components/ReportWeekHeatbar.vue'
import ReportWeekSummaryPanel from '../components/ReportWeekSummaryPanel.vue'
import { readTaskGroups, type TaskGroupEntity } from '../types/taskGroupEntity'
import { createTodoDateKey, formatTodoTaskTimeForDisplay, listTodoDateFiles, readTodoTasksByDate, type TodoTask } from '../types/todoEntity'

interface GroupTaskTimelineItem {
  taskLabel: string
  taskTime: string
  completedTime?: string
  finished: boolean
} // 组别详情区统一改成任务时间线列表后，每一行只保留展示所需的任务文案、创建时间、完成时间和完成状态

interface TimeHeatHourCell {
  hour: number
  creationCount: number
  completionCount: number
  totalCount: number
} // 时间热力条固定也是 24 格，每格同时统计创建事件和完成事件，便于在同一条时间带里同时看出两类热度

interface ActiveTimeTagItem {
  key: string
  text: string
  mode: 'left' | 'right' | 'hour'
  hour?: number
  layer: 'upper' | 'lower'
  color: string
  borderColor: string
  backgroundColor: string
} // 时间热力条上的开始/结束标记统一抽成独立 tag 描述，便于根据同小时碰撞结果切换上下层布局

interface WeekHeatDayCell {
  dayIndex: number
  watermarkText: string
  taskCount: number
} // 星期热力条固定只展示 7 个星期块，因此每格只保留序号水印和当天任务量即可

interface ActiveWeekTagItem {
  key: string
  text: string
  mode: 'left' | 'right' | 'day'
  dayIndex?: number
  layer: 'upper' | 'lower'
  color: string
  borderColor: string
  backgroundColor: string
} // 星期热力条沿用开始/结束 tag 机制，只是把定位粒度从小时换成星期格

interface TaskGroupDailyStats {
  groupName: string
  color: string
  mainTaskCount: number
  completedMainTaskCount: number
  subtaskCount: number
  completedSubtaskCount: number
  unfinishedSubtaskCount: number
  completedItems: string[]
  progressedItems: string[]
  unfinishedItems: string[]
  taskTimelineItems: GroupTaskTimelineItem[]
} // 测试面板直接把当天任务整理成组别维度统计，后续替换成真实日报时也能复用这套展示结构

interface PieSegment {
  groupName: string
  color: string
  count: number
  percent: number
  startAngle: number
  endAngle: number
  midAngle: number
} // 饼图每个扇区只保留当前渲染必须的几何信息，避免模板里重复计算角度和百分比

interface CounterGroupProgressItem {
  groupId: string
  groupName: string
  color: string
  counterUnit: string
  totalValue: number
  todayValue: number
} // 计数组进度条只需要组标识、名称、颜色、单位以及累计总量和今日新增量，避免把整份任务树直接透传到展示组件

interface CalendarGroupRankItem {
  groupName: string
  color: string
  taskCount: number
} // 左侧月历和周报列只关心任务量最高的分组，因此这里单独收成极简分组统计结构

interface CalendarDaySummary {
  totalTaskCount: number
  completionRate: number
  topGroups: CalendarGroupRankItem[]
} // 单日格子展示只需要任务总数、完成率和前三分组，避免把右侧完整日报统计结构硬塞进月历组件

interface CalendarWeekSummary {
  isoWeekKey: string
  weekNumber: number
  totalTaskCount: number
  completionRate: number
  topGroups: CalendarGroupRankItem[]
} // 周报列当前只做占位入口，因此周级统计先保持和日期格同口径的最小结构

interface WeeklyMergedSubtask {
  taskContext: string
  taskTime: string
  completedTime?: string
  finished: boolean
  counterValue?: number
} // 周报聚合后的子任务只保留展示与统计所需字段，避免把原始快照结构继续往下透传

interface WeeklyMergedMainTask {
  taskContext: string
  taskTime: string
  completedTime?: string
  finished: boolean
  counterValue?: number
  taskGroupInfo?: TaskGroupEntity
  subtasks: WeeklyMergedSubtask[]
} // 周报里的主任务按“任务名 + 创建时间”唯一聚合，确保跨天子任务仍然能紧跟在同一主任务下面

const selectedDate = ref(new Date()) // 左侧日历只维护当前选中的日期，右侧全部统计都跟随这个日期切换
const calendarDisplayMonth = ref(new Date(selectedDate.value.getFullYear(), selectedDate.value.getMonth(), 1)) // 手写月历需要独立维护“当前展示月份”，避免切月份时强制改动右侧当前日报
const reportViewMode = ref<'day' | 'week'>('day') // 右侧先拆成日报真实面板和周报占位两态，方便后续用户再替换成两个独立组件
const selectedWeekKey = ref('') // 点击最右侧周报列后单独记录当前周键，便于左侧保持高亮和后续接真实周报组件
const selectedWeekNumber = ref<number | null>(null) // 周报占位标题只需要周序号，因此单独缓存一个周数即可避免模板里重复查表
const selectedWeekStartDate = ref<Date | null>(null) // 周报所有聚合都要落到同一周周一，因此这里额外缓存当前选中周的起始日期
const selectedDateTasks = ref<TodoTask[]>([]) // 当前日期对应的任务树单独缓存，避免多个计算属性重复触发读文件
const historicalTodoTasksByDate = ref<Record<string, TodoTask[]>>({}) // 计数组累计值需要扫描全部历史任务文件，因此把历史任务快照单独缓存避免重复读取同一日期
const taskGroups = ref<TaskGroupEntity[]>([]) // 固定任务组单独缓存，保证当日没有任务的组别也能在图例中展示出来
const existingTodoDateKeys = ref<string[]>([]) // 当前已存在的任务日期键单独缓存，避免点击空日期时额外创建空文件
const isLoading = ref(false) // 面板内统一维护加载状态，便于右侧在切日期时给出明确反馈
const activePieGroupName = ref('') // 当前高亮的饼图图例单独缓存，点击图例时只放大对应分组扇区
const activeGroupTabName = ref('') // 下方组别明细统一改成 tab 查看，当前激活组别单独缓存便于切换不同组别内容
const activeTaskTimelineKey = ref('') // 时间热力条不直接点击，因此当前高亮任务统一由任务清单驱动，后续所有时间高亮都基于这一个任务主键
const activeWeekPieGroupName = ref('') // 周报饼图单独维护自己的高亮组别，避免日报和周报来回切换时互相污染选中态
const activeWeekGroupTabName = ref('') // 周报分组 tabs 也单独维护激活组别，保证和日报 tabs 状态完全解耦
const activeWeekTaskTimelineKey = ref('') // 星期热力条只响应周报任务点击，因此周报任务高亮也单独维护一份稳定 key
const messageRef = ref<InstanceType<typeof LocalMessageTip> | null>(null) // 本地轻提示实例单独缓存，零任务组点击时直接在当前页面内提示

const showLocalMessage = (type: 'success' | 'warning' | 'info', message: string) => {
  messageRef.value?.showMessage(type, message, 1200) // 测试面板统一复用本地轻提示组件，避免为零任务组再引入额外弹层依赖
}

const formatDateLabel = (date: Date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}` // 页面标题统一显示成简洁日期文案，方便用户确认当前查看的是哪一天

const normalizeDate = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()) // 月历和周报切换只需要自然日粒度，因此这里统一去掉时分秒避免比较结果被时间部分干扰

const addDays = (date: Date, offset: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset) // 月历周行和 ISO 周统计都依赖按天偏移，这里单独抽出最小工具函数减少重复

const parseTodoDateKey = (dateKey: string) => {
  const matched = dateKey.match(/^(\d{4})_(\d{1,2})_(\d{1,2})$/) // 历史任务文件统一按 YYYY_M_D 命名，因此这里直接按现有口径回转成 Date
  if (!matched) return null
  return new Date(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3]))
} // 周级统计需要从文件名反推自然日，因此这里单独补一个轻量解析函数

const getWeekdayIndex = (date: Date) => (date.getDay() + 6) % 7 // 原生日序以周日开头，这里统一换成周一为 0 以匹配手写月历的列顺序

const getWeekStart = (date: Date) => addDays(normalizeDate(date), -getWeekdayIndex(date)) // 周报列和整周 hover 都按周一到周日分段，因此这里统一把任意日期落到该周周一

const getISOWeekInfo = (date: Date) => {
  const normalizedDate = normalizeDate(date) // ISO 周只看自然日，因此这里先统一归一化成零点时间
  const targetDate = addDays(normalizedDate, 3 - getWeekdayIndex(normalizedDate)) // ISO 周按周四归属年份判断，因此先把当前日期平移到本周周四
  const firstThursday = new Date(targetDate.getFullYear(), 0, 4)
  const normalizedFirstThursday = addDays(firstThursday, 3 - getWeekdayIndex(firstThursday))
  const weekNumber = 1 + Math.round((targetDate.getTime() - normalizedFirstThursday.getTime()) / 604800000)
  const isoYear = targetDate.getFullYear()
  return {
    isoWeekKey: `${isoYear}-W${String(weekNumber).padStart(2, '0')}`,
    weekNumber
  }
} // 用户已确认周列使用 ISO 周，因此这里在父层统一产出周键和周序号，子组件只负责展示

const getWeekStartDateFromISOWeekKey = (weekKey: string) => {
  const matched = weekKey.match(/^(\d{4})-W(\d{2})$/) // 左侧周格点击后只会回传 ISO 周键，因此这里直接按既有格式回推该周周一日期
  if (!matched) return null
  const isoYear = Number(matched[1])
  const weekNumber = Number(matched[2])
  const januaryFourth = new Date(isoYear, 0, 4)
  const firstWeekStartDate = getWeekStart(januaryFourth)
  return addDays(firstWeekStartDate, (weekNumber - 1) * 7)
} // 周报页所有周级统计都需要知道周一日期，因此这里单独补一个 ISO 周键反解函数

const createEmptyGroupStats = (groupName: string, color: string): TaskGroupDailyStats => ({
  groupName,
  color,
  mainTaskCount: 0,
  completedMainTaskCount: 0,
  subtaskCount: 0,
  completedSubtaskCount: 0,
  unfinishedSubtaskCount: 0,
  completedItems: [],
  progressedItems: [],
  unfinishedItems: [],
  taskTimelineItems: []
}) // 固定任务组和未分组都统一先创建空统计对象，保证没有任务的组别也能稳定参与图例和明细展示

const ensureGroupStats = (groupStatsMap: Map<string, TaskGroupDailyStats>, groupName: string, color: string) => {
  if (!groupStatsMap.has(groupName)) groupStatsMap.set(groupName, createEmptyGroupStats(groupName, color)) // 分组统计统一只在缺失时创建，避免同组任务重复覆盖前面已经累加的计数
  return groupStatsMap.get(groupName)!
}

const parseTaskTimeToOrder = (taskTime: string) => {
  const normalizedTaskTime = taskTime.trim() // 任务清单排序统一先裁剪空白，避免历史脏数据前后空格影响排序结果
  const currentFormatMatched = normalizedTaskTime.match(/^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{2}):(\d{2})(?::(\d{2}))?$/) // 当前任务主链路写入的新格式统一按秒级时间戳解析
  if (currentFormatMatched) return new Date(Number(currentFormatMatched[1]), Number(currentFormatMatched[2]) - 1, Number(currentFormatMatched[3]), Number(currentFormatMatched[4]), Number(currentFormatMatched[5]), Number(currentFormatMatched[6] || '0')).getTime()
  const legacyFormatMatched = normalizedTaskTime.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日(\d{2}):(\d{2})$/) // 历史旧格式继续兼容，避免测试面板遇到迁移前残留数据时直接失序
  if (legacyFormatMatched) return new Date(Number(legacyFormatMatched[1]), Number(legacyFormatMatched[2]) - 1, Number(legacyFormatMatched[3]), Number(legacyFormatMatched[4]), Number(legacyFormatMatched[5]), 0).getTime()
  return Number.MAX_SAFE_INTEGER
} // 组别任务清单要求严格按创建时间升序展示，因此这里单独收口一个稳定排序方法

const createGroupTaskTimelineItem = (taskLabel: string, taskTime: string, finished: boolean, completedTime?: string): GroupTaskTimelineItem => ({
  taskLabel,
  taskTime,
  completedTime,
  finished
}) // 组别详情中的每一行任务统一走同一构造函数，避免主任务和子任务在展示字段上出现不一致

const sortTasksByTaskTime = <T extends { taskTime: string }>(tasks: T[]) => [...tasks].sort((leftTask, rightTask) => parseTaskTimeToOrder(leftTask.taskTime) - parseTaskTimeToOrder(rightTask.taskTime)) // 分组详情里的主任务和子任务都统一按创建时间升序排，但真正入列表时仍保持“主任务后面紧跟自己的子任务”

const createTaskTimelineKey = (taskTimelineItem: GroupTaskTimelineItem) => `${taskTimelineItem.taskLabel}@@${taskTimelineItem.taskTime}` // 任务清单和时间热力条统一用任务文案加创建时间拼出稳定 key，便于在不新增字段的前提下维持选中态

const walkTodoTasks = (tasks: TodoTask[], visit: (task: TodoTask) => void) => {
  tasks.forEach(task => {
    visit(task) // 计数组累计统计也需要递归遍历整棵任务树，因此这里把主任务和子任务统一走同一套访问逻辑
    if (task.subtasks?.length) walkTodoTasks(task.subtasks, visit)
  })
} // 报表页内只要涉及任务树全量统计都统一复用这一递归入口，避免多处各写一套子任务遍历

const createCounterGroupProgressItem = (taskGroup: TaskGroupEntity): CounterGroupProgressItem => ({
  groupId: taskGroup.groupId,
  groupName: taskGroup.taskGroup,
  color: taskGroup.taskGroupColor,
  counterUnit: taskGroup.counterUnit,
  totalValue: taskGroup.counterInitialValue,
  todayValue: 0
}) // 计数组累计条先以任务组基线值初始化，后续再叠加历史任务节点里的 counterValue

const createCalendarGroupRankItem = (groupName: string, color: string): CalendarGroupRankItem => ({
  groupName,
  color,
  taskCount: 0
}) // 月历格子只需要非常轻量的分组计数结构，因此这里单独用一个小构造函数保持口径稳定

const buildCalendarTopGroups = (groupTaskCountMap: Map<string, CalendarGroupRankItem>) => Array.from(groupTaskCountMap.values()).sort((leftGroup, rightGroup) => rightGroup.taskCount - leftGroup.taskCount || leftGroup.groupName.localeCompare(rightGroup.groupName, 'zh-CN')).slice(0, 3) // 左侧日期格和周报列都只展示前三分组，因此这里统一按任务量降序并裁到前三个

const appendCalendarSummaryFromTasks = (tasks: TodoTask[], groupTaskCountMap: Map<string, CalendarGroupRankItem>) => {
  let totalTaskCount = 0
  let completedTaskCount = 0
  walkTodoTasks(tasks, task => {
    totalTaskCount += 1 // 月历里的任务量口径继续和右侧保持一致，主任务和子任务都按节点数统计
    if (task.finished) completedTaskCount += 1
    const groupName = task.taskGroupInfo?.taskGroup || '未分组'
    const color = task.taskGroupInfo?.taskGroupColor || '#909399'
    if (!groupTaskCountMap.has(groupName)) groupTaskCountMap.set(groupName, createCalendarGroupRankItem(groupName, color))
    groupTaskCountMap.get(groupName)!.taskCount += 1
  })
  return { totalTaskCount, completedTaskCount }
} // 左侧月历和周报列都只需要“任务量 + 完成率 + 前三分组”，因此这里统一复用同一套追加统计逻辑

const buildCalendarDaySummary = (tasks: TodoTask[]): CalendarDaySummary => {
  const groupTaskCountMap = new Map<string, CalendarGroupRankItem>()
  const { totalTaskCount, completedTaskCount } = appendCalendarSummaryFromTasks(tasks, groupTaskCountMap)
  return {
    totalTaskCount,
    completionRate: totalTaskCount ? Number(((completedTaskCount / totalTaskCount) * 100).toFixed(1)) : 0,
    topGroups: buildCalendarTopGroups(groupTaskCountMap)
  }
} // 单日卡片统计直接在父层整理好，子组件只负责摆版，避免手写月历里再掺杂业务统计逻辑

const buildCalendarWeekSummary = (weekStartDate: Date): CalendarWeekSummary => {
  const weekInfo = getISOWeekInfo(weekStartDate)
  const groupTaskCountMap = new Map<string, CalendarGroupRankItem>()
  let totalTaskCount = 0
  let completedTaskCount = 0
  for (let offset = 0; offset < 7; offset += 1) {
    const currentDateKey = createTodoDateKey(addDays(weekStartDate, offset))
    const currentDateTasks = historicalTodoTasksByDate.value[currentDateKey] || []
    const currentDateSummary = appendCalendarSummaryFromTasks(currentDateTasks, groupTaskCountMap)
    totalTaskCount += currentDateSummary.totalTaskCount
    completedTaskCount += currentDateSummary.completedTaskCount
  }
  return {
    isoWeekKey: weekInfo.isoWeekKey,
    weekNumber: weekInfo.weekNumber,
    totalTaskCount,
    completionRate: totalTaskCount ? Number(((completedTaskCount / totalTaskCount) * 100).toFixed(1)) : 0,
    topGroups: buildCalendarTopGroups(groupTaskCountMap)
  }
} // 周报列虽然当前只显示占位，但统计口径已经提前按整周准备好，后续切真实周报组件时可以直接复用

const ensureCounterGroupProgressItem = (counterGroupProgressMap: Map<string, CounterGroupProgressItem>, taskGroupInfo: TaskGroupEntity) => {
  const counterGroupKey = taskGroupInfo.groupId || taskGroupInfo.taskGroup // 计数组优先按 groupId 聚合，只有极端缺失主键时才退回组名避免统计直接丢组
  if (!counterGroupProgressMap.has(counterGroupKey)) {
    counterGroupProgressMap.set(counterGroupKey, {
      groupId: counterGroupKey,
      groupName: taskGroupInfo.taskGroup,
      color: taskGroupInfo.taskGroupColor,
      counterUnit: taskGroupInfo.counterUnit,
      totalValue: taskGroupInfo.counterInitialValue,
      todayValue: 0
    })
  }
  return counterGroupProgressMap.get(counterGroupKey)!
} // 历史任务里如果出现当前任务组列表外的计数组，也继续临时补进统计结果里，避免累计条因为旧数据而直接缺项

const collectTaskStatisticsByGroup = (tasks: TodoTask[]) => {
  const groupStatsMap = new Map<string, TaskGroupDailyStats>() // 当天的组别统计统一先放进 Map，便于同时合并固定组别和任务里实际出现的组别
  taskGroups.value.forEach(taskGroup => {
    ensureGroupStats(groupStatsMap, taskGroup.taskGroup, taskGroup.taskGroupColor) // 固定任务组先全部占位，保证当天没有任务的组别仍然出现在饼图图例中
  })
  const visitTask = (task: TodoTask) => {
    const groupName = task.taskGroupInfo?.taskGroup || '未分组' // 没有任务组信息的任务统一归到未分组，避免统计阶段直接丢失节点
    const groupColor = task.taskGroupInfo?.taskGroupColor || '#dcdfe6' // 未分组或缺色任务统一用灰色，保证饼图和图例仍有稳定颜色
    const groupStats = ensureGroupStats(groupStatsMap, groupName, groupColor)
    groupStats.mainTaskCount += 1 // 顶层任务按主任务维度累计，用来展示当天每个组别实际承载了多少主任务
    groupStats.taskTimelineItems.push(createGroupTaskTimelineItem(task.taskContext, task.taskTime, task.finished, task.completedTime)) // 主任务本身也进入组别任务清单，保证组别详情区能完整看到当天全部任务节点
    if (task.finished) {
      groupStats.completedMainTaskCount += 1 // 主任务完成数单独统计，方便右侧头部直接显示当天主任务完成情况
      groupStats.completedItems.push(task.taskContext)
    } else {
      groupStats.unfinishedItems.push(task.taskContext)
    }
    if (!task.subtasks?.length) return // 没有子任务的普通任务到这里即可结束，不再继续产生子任务层统计
    const completedSubtaskCount = task.subtasks.filter(subtask => subtask.finished).length
    if (completedSubtaskCount > 0 && completedSubtaskCount < task.subtasks.length) groupStats.progressedItems.push(`${task.taskContext}（已完成 ${completedSubtaskCount}/${task.subtasks.length} 个子任务）`) // 存在部分完成子任务时，把这个主任务视作“今日推进”更符合日报阅读习惯
    sortTasksByTaskTime(task.subtasks).forEach(subtask => {
      groupStats.subtaskCount += 1 // 子任务总数单独累计，供右侧统计卡和饼图共同复用
      groupStats.taskTimelineItems.push(createGroupTaskTimelineItem(`${task.taskContext} / ${subtask.taskContext}`, subtask.taskTime, subtask.finished, subtask.completedTime)) // 子任务继续保留“主任务 / 子任务”命名，但这里直接紧跟在对应主任务后面插入，避免全局时间排序把父子拆散
      if (subtask.finished) {
        groupStats.completedSubtaskCount += 1
        groupStats.completedItems.push(`${task.taskContext} / ${subtask.taskContext}`) // 已完成子任务保留主任务上下文，避免日报明细里只看到孤立子任务名称
      } else {
        groupStats.unfinishedSubtaskCount += 1
        groupStats.unfinishedItems.push(`${task.taskContext} / ${subtask.taskContext}`)
      }
    })
  }
  sortTasksByTaskTime(tasks).forEach(task => visitTask(task)) // 顶层任务先按自己的创建时间排序，再逐个把子任务紧挨着挂到后面，保证组别列表阅读顺序稳定且父子关系清晰
  return Array.from(groupStatsMap.values()).sort((leftGroup, rightGroup) => rightGroup.mainTaskCount + rightGroup.subtaskCount - (leftGroup.mainTaskCount + leftGroup.subtaskCount) || leftGroup.groupName.localeCompare(rightGroup.groupName, 'zh-CN')) // 组别明细优先按任务量降序展示，让真正有内容的组别排在前面
}

const selectedDateKey = computed(() => createTodoDateKey(selectedDate.value)) // 当前选择日期统一转成 YYYY_M_D，用来读取对应的每日任务文件

const selectedDateLabel = computed(() => formatDateLabel(selectedDate.value)) // 页面右侧标题和空状态统一复用同一份日期文案，避免多处各自格式化

const calendarDayStatsMap = computed<Record<string, CalendarDaySummary>>(() => {
  const displayedMonthStartDate = new Date(calendarDisplayMonth.value.getFullYear(), calendarDisplayMonth.value.getMonth(), 1) // 左侧月历的统计仍然只围绕当前可见月份展开，避免无边界扫描历史数据
  const displayedMonthEndDate = new Date(calendarDisplayMonth.value.getFullYear(), calendarDisplayMonth.value.getMonth() + 1, 0)
  const calendarStartDate = getWeekStart(displayedMonthStartDate) // 月历实际渲染的是完整周网格，因此首周前面露出的灰色日期也要一起补统计
  const calendarEndDate = addDays(displayedMonthEndDate, 6 - getWeekdayIndex(displayedMonthEndDate)) // 末周后面露出的灰色日期同样要补齐，保证可见格子和统计范围完全一致
  const dayStatsMap: Record<string, CalendarDaySummary> = {}
  for (let cursorDate = calendarStartDate; cursorDate.getTime() <= calendarEndDate.getTime(); cursorDate = addDays(cursorDate, 1)) {
    const currentDate = normalizeDate(cursorDate)
    const dateKey = createTodoDateKey(currentDate)
    dayStatsMap[dateKey] = buildCalendarDaySummary(historicalTodoTasksByDate.value[dateKey] || [])
  }
  return dayStatsMap
}) // 当前可见月历网格内的所有日期块都需要稳定的 0 值兜底，因此这里按整块可见网格一次性补齐

const calendarWeekStatsMap = computed<Record<string, CalendarWeekSummary>>(() => {
  const displayedMonthStartDate = new Date(calendarDisplayMonth.value.getFullYear(), calendarDisplayMonth.value.getMonth(), 1)
  const displayedMonthEndDate = new Date(calendarDisplayMonth.value.getFullYear(), calendarDisplayMonth.value.getMonth() + 1, 0)
  const firstWeekStartDate = getWeekStart(displayedMonthStartDate)
  const weekStatsMap: Record<string, CalendarWeekSummary> = {}
  for (let cursorDate = firstWeekStartDate; cursorDate.getTime() <= displayedMonthEndDate.getTime(); cursorDate = addDays(cursorDate, 7)) {
    const weekSummary = buildCalendarWeekSummary(cursorDate)
    weekStatsMap[weekSummary.isoWeekKey] = weekSummary
  }
  return weekStatsMap
}) // 最右侧周报列只按当前展示月份涉及到的周生成统计，避免把整份历史数据都渲染进左侧日历

const selectedWeekDateKeys = computed(() => {
  if (!selectedWeekStartDate.value) return [] as string[] // 当前没有选中周时直接返回空数组，避免周报链路误参与日报计算
  return Array.from({ length: 7 }, (_, index) => createTodoDateKey(addDays(selectedWeekStartDate.value!, index)))
}) // 周报所有统计都固定围绕当前周一到周日的 7 个日期键展开，避免各处重复计算

const selectedWeekExistingDateKeys = computed(() => selectedWeekDateKeys.value.filter(dateKey => existingTodoDateKeys.value.includes(dateKey))) // 周报口径只统计真实存在 json 的日期，因此这里先收敛出本周实际有文件的日期列表

const selectedWeekLabel = computed(() => {
  if (!selectedWeekStartDate.value) return '本周'
  const weekEndDate = addDays(selectedWeekStartDate.value, 6)
  return `${selectedWeekNumber.value ? `第${selectedWeekNumber.value}周（` : ''}${formatDateLabel(selectedWeekStartDate.value)} ~ ${formatDateLabel(weekEndDate)}${selectedWeekNumber.value ? '）' : ''}`
}) // 周报标题和摘要说明统一复用同一份周区间文案，避免多个组件各自拼接日期

const createWeeklyMainTaskKey = (task: TodoTask) => `${task.taskContext}@@${task.taskTime}` // 周报按主任务名称和创建时间聚合时，用稳定键保证跨天子任务都能归到同一主任务下面

const mergeWeeklySubtasks = (existingSubtasks: WeeklyMergedSubtask[], incomingSubtasks: TodoTask[]) => {
  const mergedSubtaskMap = new Map(existingSubtasks.map(subtask => [`${subtask.taskContext}@@${subtask.taskTime}`, subtask] as const)) // 同一主任务下的子任务也继续按名称加创建时间去重，避免重复快照导致子任务翻倍
  incomingSubtasks.forEach(subtask => {
    const subtaskKey = `${subtask.taskContext}@@${subtask.taskTime}`
    if (!mergedSubtaskMap.has(subtaskKey)) {
      mergedSubtaskMap.set(subtaskKey, {
        taskContext: subtask.taskContext,
        taskTime: subtask.taskTime,
        completedTime: subtask.completedTime,
        finished: subtask.finished,
        counterValue: subtask.counterValue
      })
      return
    }
    const existingSubtask = mergedSubtaskMap.get(subtaskKey)!
    existingSubtask.finished = existingSubtask.finished || subtask.finished
    if (!existingSubtask.completedTime && subtask.completedTime) existingSubtask.completedTime = subtask.completedTime
    if (!Number.isFinite(existingSubtask.counterValue) && Number.isFinite(subtask.counterValue)) existingSubtask.counterValue = subtask.counterValue
  })
  return sortTasksByTaskTime(Array.from(mergedSubtaskMap.values()))
} // 周聚合时同一主任务可能跨多天再次出现，因此子任务也必须同步去重合并并保持创建时间顺序

const selectedWeekMergedTasks = computed(() => {
  const mergedMainTaskMap = new Map<string, WeeklyMergedMainTask>() // 周报里的主任务先按唯一键聚合，确保跨天拆分的子任务仍然贴在同一主任务下面
  selectedWeekExistingDateKeys.value.forEach(dateKey => {
    const currentDateTasks = historicalTodoTasksByDate.value[dateKey] || []
    sortTasksByTaskTime(currentDateTasks).forEach(task => {
      const mainTaskKey = createWeeklyMainTaskKey(task)
      if (!mergedMainTaskMap.has(mainTaskKey)) {
        mergedMainTaskMap.set(mainTaskKey, {
          taskContext: task.taskContext,
          taskTime: task.taskTime,
          completedTime: task.completedTime,
          finished: task.finished,
          counterValue: task.counterValue,
          taskGroupInfo: task.taskGroupInfo,
          subtasks: mergeWeeklySubtasks([], sortTasksByTaskTime(task.subtasks || []))
        })
        return
      }
      const existingMainTask = mergedMainTaskMap.get(mainTaskKey)!
      existingMainTask.finished = existingMainTask.finished || task.finished
      if (!existingMainTask.completedTime && task.completedTime) existingMainTask.completedTime = task.completedTime
      if (!existingMainTask.taskGroupInfo && task.taskGroupInfo) existingMainTask.taskGroupInfo = task.taskGroupInfo
      if (!Number.isFinite(existingMainTask.counterValue) && Number.isFinite(task.counterValue)) existingMainTask.counterValue = task.counterValue
      existingMainTask.subtasks = mergeWeeklySubtasks(existingMainTask.subtasks, sortTasksByTaskTime(task.subtasks || []))
    })
  })
  return sortTasksByTaskTime(Array.from(mergedMainTaskMap.values()))
}) // 周报真正展示和统计都统一基于周聚合后的任务树，避免同一主任务跨天后被拆散成多段

const selectedWeekGroupStatsList = computed(() => {
  const groupStatsMap = new Map<string, TaskGroupDailyStats>() // 周报组别统计继续沿用日报同一结构，减少新组件接口数量
  taskGroups.value.forEach(taskGroup => {
    ensureGroupStats(groupStatsMap, taskGroup.taskGroup, taskGroup.taskGroupColor) // 固定组别先占位，保证整周无数据的组也能稳定显示在左侧 tabs 里
  })
  selectedWeekMergedTasks.value.forEach(task => {
    const groupName = task.taskGroupInfo?.taskGroup || '未分组'
    const groupColor = task.taskGroupInfo?.taskGroupColor || '#dcdfe6'
    const groupStats = ensureGroupStats(groupStatsMap, groupName, groupColor)
    groupStats.mainTaskCount += 1 // 周报主任务总数改成按聚合后的主任务累计，避免跨天重复出现的同一主任务被重复记数
    groupStats.taskTimelineItems.push(createGroupTaskTimelineItem(task.taskContext, task.taskTime, task.finished, task.completedTime))
    if (task.finished) groupStats.completedMainTaskCount += 1
    else groupStats.unfinishedItems.push(task.taskContext)
    const completedSubtaskCount = task.subtasks.filter(subtask => subtask.finished).length
    if (completedSubtaskCount > 0 && completedSubtaskCount < task.subtasks.length) groupStats.progressedItems.push(`${task.taskContext}（已完成 ${completedSubtaskCount}/${task.subtasks.length} 个子任务）`)
    task.subtasks.forEach(subtask => {
      groupStats.subtaskCount += 1 // 周报子任务继续逐条累计，保证任务量和完成率都真实反映一周内被拆开的工作节点
      groupStats.taskTimelineItems.push(createGroupTaskTimelineItem(`${task.taskContext} / ${subtask.taskContext}`, subtask.taskTime, subtask.finished, subtask.completedTime))
      if (subtask.finished) groupStats.completedSubtaskCount += 1
      else groupStats.unfinishedSubtaskCount += 1
    })
  })
  return Array.from(groupStatsMap.values()).sort((leftGroup, rightGroup) => rightGroup.mainTaskCount + rightGroup.subtaskCount - (leftGroup.mainTaskCount + leftGroup.subtaskCount) || leftGroup.groupName.localeCompare(rightGroup.groupName, 'zh-CN'))
}) // 周报组别清单仍按工作量降序排列，但主任务的累计口径已切换成按聚合后唯一主任务计算

const selectedWeekOverallStats = computed(() => {
  const mainTaskCount = selectedWeekGroupStatsList.value.reduce((total, groupStats) => total + groupStats.mainTaskCount, 0)
  const completedMainTaskCount = selectedWeekGroupStatsList.value.reduce((total, groupStats) => total + groupStats.completedMainTaskCount, 0)
  const subtaskCount = selectedWeekGroupStatsList.value.reduce((total, groupStats) => total + groupStats.subtaskCount, 0)
  const completedSubtaskCount = selectedWeekGroupStatsList.value.reduce((total, groupStats) => total + groupStats.completedSubtaskCount, 0)
  const totalNodeCount = mainTaskCount + subtaskCount
  const finishedNodeCount = completedMainTaskCount + completedSubtaskCount
  return {
    totalTaskCount: totalNodeCount,
    completedTaskCount: finishedNodeCount,
    unfinishedTaskCount: Math.max(totalNodeCount - finishedNodeCount, 0),
    completionRate: totalNodeCount ? Math.round((finishedNodeCount / totalNodeCount) * 100) : 0
  }
}) // 周报顶部整体统计口径和日报保持一致，但底层数据源切成“本周存在 json 的日期 + 聚合后的主任务树”

const selectedWeekSummaryText = computed(() => {
  if (!selectedWeekExistingDateKeys.value.length) return '本周暂无日报文件，可点击其它周查看完成情况。'
  if (!selectedWeekOverallStats.value.totalTaskCount) return `本周已记录 ${selectedWeekExistingDateKeys.value.length} 天日报，但暂无任务节点。`
  return `本周共覆盖 ${selectedWeekExistingDateKeys.value.length} 天日报，累计 ${selectedWeekOverallStats.value.totalTaskCount} 个任务，已完成 ${selectedWeekOverallStats.value.completedTaskCount} 个，整体完成率 ${selectedWeekOverallStats.value.completionRate}%。`
}) // 周报头部概览明确告诉用户这一周实际统计了几天，避免把没有 json 的日期误解为 0 任务

const selectedWeekPieSegments = computed(() => {
  const totalTaskCount = selectedWeekGroupStatsList.value.reduce((total, groupStats) => total + groupStats.mainTaskCount + groupStats.subtaskCount, 0)
  let currentAngle = -90
  return selectedWeekGroupStatsList.value.map(groupStats => {
    const count = groupStats.mainTaskCount + groupStats.subtaskCount
    const angle = totalTaskCount ? (count / totalTaskCount) * 360 : 0
    const segment = {
      groupName: groupStats.groupName,
      color: groupStats.color,
      count,
      percent: totalTaskCount ? Number(((count / totalTaskCount) * 100).toFixed(1)) : 0,
      startAngle: currentAngle,
      endAngle: currentAngle + angle,
      midAngle: currentAngle + angle / 2
    }
    currentAngle += angle
    return segment
  })
}) // 周报饼图继续沿用日报同一套几何结构，后续摘要组件就能直接复用普通组图例组件

const selectedWeekCounterGroupProgressList = computed(() => {
  const counterGroupProgressMap = new Map<string, CounterGroupProgressItem>() // 周报计数组仍然按全部历史累计加上本周新增展示，和日报保持同一阅读口径
  taskGroups.value.filter(taskGroup => taskGroup.groupType === 'counter').forEach(taskGroup => {
    counterGroupProgressMap.set(taskGroup.groupId, createCounterGroupProgressItem(taskGroup))
  })
  Object.values(historicalTodoTasksByDate.value).forEach(tasks => {
    walkTodoTasks(tasks, task => {
      if (task.taskGroupInfo?.groupType !== 'counter') return
      if (!task.finished) return
      const counterGroupProgressItem = ensureCounterGroupProgressItem(counterGroupProgressMap, task.taskGroupInfo)
      counterGroupProgressItem.totalValue += Number.isFinite(task.counterValue) ? Number(task.counterValue) : 0
    })
  })
  selectedWeekMergedTasks.value.forEach(task => {
    if (task.taskGroupInfo?.groupType === 'counter' && task.finished) {
      const counterGroupProgressItem = ensureCounterGroupProgressItem(counterGroupProgressMap, task.taskGroupInfo)
      counterGroupProgressItem.todayValue += Number.isFinite(task.counterValue) ? Number(task.counterValue) : 0
    }
    task.subtasks.forEach(subtask => {
      if (task.taskGroupInfo?.groupType !== 'counter') return
      if (!subtask.finished) return
      const counterGroupProgressItem = ensureCounterGroupProgressItem(counterGroupProgressMap, task.taskGroupInfo)
      counterGroupProgressItem.todayValue += Number.isFinite(subtask.counterValue) ? Number(subtask.counterValue) : 0
    })
  })
  return Array.from(counterGroupProgressMap.values()).sort((leftItem, rightItem) => rightItem.totalValue - leftItem.totalValue || leftItem.groupName.localeCompare(rightItem.groupName, 'zh-CN'))
}) // 周报计数组右上“今”改成“本周新增”，但仍复用同一条数据结构避免再建一套平行组件协议

const selectedWeekHeatDayCells = computed(() => Array.from({ length: 7 }, (_, index) => {
  const dateKey = selectedWeekDateKeys.value[index]
  const currentDateTasks = historicalTodoTasksByDate.value[dateKey] || []
  const currentDateSummary = buildCalendarDaySummary(currentDateTasks)
  return {
    dayIndex: index,
    watermarkText: ['一', '二', '三', '四', '五', '六', '日'][index],
    taskCount: existingTodoDateKeys.value.includes(dateKey) ? currentDateSummary.totalTaskCount : 0
  }
})) // 星期热力条固定输出 7 格，默认只按当天任务量深浅着色并展示一二三四五六日水印

const maxSelectedWeekHeatDayTaskCount = computed(() => selectedWeekHeatDayCells.value.reduce((maxCount, dayCell) => Math.max(maxCount, dayCell.taskCount), 0)) // 星期热力条同样需要知道最热一天，便于按比例渲染背景深浅

const getWeekDayIndexFromTaskTime = (taskTime?: string) => {
  if (!taskTime || !selectedWeekStartDate.value) return null // 任务没有时间或还没选中周时，星期热力条不做命中定位
  const timeParts = parseTaskTimeToDateParts(taskTime)
  if (!timeParts) return null
  const weekStartTime = selectedWeekStartDate.value.getTime()
  const dayIndex = Math.round((normalizeDate(timeParts.date).getTime() - weekStartTime) / 86400000)
  return dayIndex >= 0 && dayIndex < 7 ? dayIndex : null
} // 星期热力条只需要把创建/完成时间落到周内 7 格之一，因此这里统一收口日期到周内索引的映射

const selectedWeekActiveGroupStats = computed(() => selectedWeekGroupStatsList.value.find(groupStats => groupStats.groupName === activeWeekGroupTabName.value) || selectedWeekGroupStatsList.value[0] || null) // 周报当前激活组别继续在父层集中反查，避免模板层重复 find

const selectedWeekActiveTaskTimelineItem = computed(() => {
  if (!activeWeekTaskTimelineKey.value) return null // 星期热力条只在用户显式点击周报任务后才进入聚焦态，默认保持纯热力展示
  return selectedWeekActiveGroupStats.value?.taskTimelineItems.find(taskTimelineItem => createTaskTimelineKey(taskTimelineItem) === activeWeekTaskTimelineKey.value) || null
}) // 周报当前选中任务仍然沿用稳定 key 反查，保证和日报任务选中协议保持一致

const selectedWeekActiveGroupDayIndexes = computed(() => {
  const dayIndexSet = new Set<number>() // 周报当前选中组只需要知道在哪些星期格活跃，因此这里统一收口成唯一索引集合
  if (!activeWeekGroupTabName.value) return [] as number[]
  const appendActiveGroupDayIndex = (groupName: string, taskTime?: string) => {
    if (!taskTime || groupName !== activeWeekGroupTabName.value) return // 只有命中当前周报组选中项且存在时间时才参与星期块高亮
    const dayIndex = getWeekDayIndexFromTaskTime(taskTime)
    if (dayIndex === null) return
    dayIndexSet.add(dayIndex)
  }
  selectedWeekMergedTasks.value.forEach(task => {
    const groupName = task.taskGroupInfo?.taskGroup || '未分组'
    appendActiveGroupDayIndex(groupName, task.taskTime)
    if (task.finished) appendActiveGroupDayIndex(groupName, task.completedTime || task.taskTime)
    task.subtasks.forEach(subtask => {
      appendActiveGroupDayIndex(groupName, subtask.taskTime)
      if (subtask.finished) appendActiveGroupDayIndex(groupName, subtask.completedTime || subtask.taskTime)
    })
  })
  return Array.from(dayIndexSet.values())
}) // 周报选中组的星期块高亮继续同时覆盖创建与完成事件，帮助用户快速看出一周内主要活跃在哪几天

const selectedWeekActiveTaskCreationTimeParts = computed(() => selectedWeekActiveTaskTimelineItem.value ? parseTaskTimeToDateParts(selectedWeekActiveTaskTimelineItem.value.taskTime) : null) // 周报当前选中任务的创建时间统一先拆成日期结构，便于判断是否落在本周 7 格内

const selectedWeekActiveTaskCompletedTimeParts = computed(() => selectedWeekActiveTaskTimelineItem.value?.finished && selectedWeekActiveTaskTimelineItem.value.completedTime ? parseTaskTimeToDateParts(selectedWeekActiveTaskTimelineItem.value.completedTime) : null) // 周报当前选中任务已完成时，再单独解析完成时间供下方 tag 定位或跨周文案使用

const selectedWeekActiveCreationDayIndex = computed(() => getWeekDayIndexFromTaskTime(selectedWeekActiveTaskTimelineItem.value?.taskTime)) // 创建事件如果属于本周，就把它定位到对应的星期格

const selectedWeekActiveCompletionDayIndex = computed(() => getWeekDayIndexFromTaskTime(selectedWeekActiveTaskTimelineItem.value?.completedTime || selectedWeekActiveTaskTimelineItem.value?.taskTime)) // 完成事件如果属于本周，同样定位到对应的星期格；未完成任务则后续直接走右端 tag

const selectedWeekActiveTagItems = computed(() => {
  if (!selectedWeekActiveTaskTimelineItem.value) return [] as ActiveWeekTagItem[] // 周报没有选中任务时不渲染任何开始/结束标签，让星期热力条保持纯展示态
  const creationTagItem: ActiveWeekTagItem = selectedWeekActiveCreationDayIndex.value === null ? {
    key: 'week-creation-left',
    text: `开始于 ${selectedWeekActiveTaskCreationTimeParts.value?.dateLabel || selectedWeekActiveTaskTimelineItem.value.taskTime}`,
    mode: 'left',
    layer: 'upper',
    color: '#409eff',
    borderColor: 'rgba(64, 158, 255, 0.28)',
    backgroundColor: 'rgba(64, 158, 255, 0.08)'
  } : {
    key: 'week-creation-day',
    text: `开始 ${formatTodoTaskTimeForDisplay(selectedWeekActiveTaskTimelineItem.value.taskTime)}`,
    mode: 'day',
    dayIndex: selectedWeekActiveCreationDayIndex.value,
    layer: 'upper',
    color: '#409eff',
    borderColor: 'rgba(64, 158, 255, 0.28)',
    backgroundColor: 'rgba(64, 158, 255, 0.08)'
  } // 周报开始 tag 统一在上方，若创建时间不在本周则回退到左端完整日期文案
  const endTagItem: ActiveWeekTagItem = !selectedWeekActiveTaskTimelineItem.value.finished ? {
    key: 'week-end-right',
    text: '本周未完成',
    mode: 'right',
    layer: 'lower',
    color: '#c2410c',
    borderColor: 'rgba(230, 162, 60, 0.32)',
    backgroundColor: 'rgba(230, 162, 60, 0.08)'
  } : selectedWeekActiveCompletionDayIndex.value === null ? {
    key: 'week-end-right',
    text: `完成于 ${selectedWeekActiveTaskCompletedTimeParts.value?.dateLabel || selectedWeekActiveTaskTimelineItem.value.completedTime || ''}`,
    mode: 'right',
    layer: 'lower',
    color: '#4d7c0f',
    borderColor: 'rgba(103, 194, 58, 0.28)',
    backgroundColor: 'rgba(103, 194, 58, 0.08)'
  } : {
    key: 'week-end-day',
    text: `结束 ${formatTodoTaskTimeForDisplay(selectedWeekActiveTaskTimelineItem.value.completedTime || selectedWeekActiveTaskTimelineItem.value.taskTime)}`,
    mode: 'day',
    dayIndex: selectedWeekActiveCompletionDayIndex.value,
    layer: 'lower',
    color: '#4d7c0f',
    borderColor: 'rgba(103, 194, 58, 0.28)',
    backgroundColor: 'rgba(103, 194, 58, 0.08)'
  } // 周报结束 tag 统一在下方；已完成但完成时间不在本周时显示完成日期，未完成则固定显示“本周未完成”
  return [creationTagItem, endTagItem]
}) // 星期热力条最终也只输出两枚 tag：开始在上，结束在下，保持和日报时间条同一认知模型

const groupStatsList = computed(() => collectTaskStatisticsByGroup(selectedDateTasks.value)) // 右侧所有明细卡和饼图图例都从同一份组别统计派生，保证数字完全一致

const overallStats = computed(() => {
  const mainTaskCount = groupStatsList.value.reduce((total, groupStats) => total + groupStats.mainTaskCount, 0)
  const completedMainTaskCount = groupStatsList.value.reduce((total, groupStats) => total + groupStats.completedMainTaskCount, 0)
  const subtaskCount = groupStatsList.value.reduce((total, groupStats) => total + groupStats.subtaskCount, 0)
  const completedSubtaskCount = groupStatsList.value.reduce((total, groupStats) => total + groupStats.completedSubtaskCount, 0)
  const unfinishedMainTaskCount = Math.max(mainTaskCount - completedMainTaskCount, 0)
  const unfinishedSubtaskCount = Math.max(subtaskCount - completedSubtaskCount, 0)
  const totalNodeCount = mainTaskCount + subtaskCount
  const finishedNodeCount = completedMainTaskCount + completedSubtaskCount
  const completionRate = totalNodeCount ? Math.round((finishedNodeCount / totalNodeCount) * 100) : 0
  return {
    totalTaskCount: totalNodeCount,
    completedTaskCount: finishedNodeCount,
    unfinishedTaskCount: Math.max(totalNodeCount - finishedNodeCount, 0),
    completionRate
  } // 顶部统计统一收敛成任务数、完成任务数、未完成任务数三项，避免主子任务拆开后阅读负担过重
})

const pieSegments = computed(() => {
  const totalTaskCount = groupStatsList.value.reduce((total, groupStats) => total + groupStats.mainTaskCount + groupStats.subtaskCount, 0)
  let currentAngle = -90
  return groupStatsList.value.map(groupStats => {
    const count = groupStats.mainTaskCount + groupStats.subtaskCount
    const angle = totalTaskCount ? (count / totalTaskCount) * 360 : 0
    const segment = {
      groupName: groupStats.groupName,
      color: groupStats.color,
      count,
      percent: totalTaskCount ? Number(((count / totalTaskCount) * 100).toFixed(1)) : 0,
      startAngle: currentAngle,
      endAngle: currentAngle + angle,
      midAngle: currentAngle + angle / 2
    }
    currentAngle += angle
    return segment
  })
}) // 饼图按主任务加子任务总量占比渲染，能够直接体现当天各组别真实工作量分布

const counterGroupProgressList = computed(() => {
  const counterGroupProgressMap = new Map<string, CounterGroupProgressItem>() // 计数组进度条统一先按组聚合，便于同时累加初始值、历史总量与今日新增量
  taskGroups.value.filter(taskGroup => taskGroup.groupType === 'counter').forEach(taskGroup => {
    counterGroupProgressMap.set(taskGroup.groupId, createCounterGroupProgressItem(taskGroup)) // 当前任务组表中的全部计数组先占位，保证当天无记录的计数组也能展示基线值
  })
  Object.values(historicalTodoTasksByDate.value).forEach(tasks => {
    walkTodoTasks(tasks, task => {
      if (task.taskGroupInfo?.groupType !== 'counter') return // 只有计数组任务节点才参与累计值统计，普通组继续直接跳过
      if (!task.finished) return // 累计总值明确只统计已完成的计数组任务节点，未完成任务不能提前计入历史累计
      const counterGroupProgressItem = ensureCounterGroupProgressItem(counterGroupProgressMap, task.taskGroupInfo)
      counterGroupProgressItem.totalValue += Number.isFinite(task.counterValue) ? Number(task.counterValue) : 0 // 累计总量按“初始值 + 全历史已完成任务节点 counterValue”口径汇总，主任务和子任务都一起计入
    })
  })
  walkTodoTasks(selectedDateTasks.value, task => {
    if (task.taskGroupInfo?.groupType !== 'counter') return // 今日新增量只统计当前选中日期里的计数组任务节点，普通组继续直接跳过
    if (!task.finished) return // 今日蓝段和今日本文案都只统计今天已经完成的计数组任务节点，避免未完成也给用户成就感
    const counterGroupProgressItem = ensureCounterGroupProgressItem(counterGroupProgressMap, task.taskGroupInfo)
    counterGroupProgressItem.todayValue += Number.isFinite(task.counterValue) ? Number(task.counterValue) : 0 // 今日右上角数值只看当天已完成任务节点累计值，便于和下方蓝段保持完全同一口径
  })
  return Array.from(counterGroupProgressMap.values()).sort((leftItem, rightItem) => rightItem.totalValue - leftItem.totalValue || leftItem.groupName.localeCompare(rightItem.groupName, 'zh-CN')) // 计数组按累计总量降序排列，让真正累计值大的组条更靠前也更符合阅读预期
}) // 计数组进度条组件最终只接收已经整理好的展示数据，避免子组件自己再扫描历史任务文件

const activeGroupStats = computed(() => groupStatsList.value.find(groupStats => groupStats.groupName === activeGroupTabName.value) || groupStatsList.value[0] || null) // 当前 tab 对应的组别明细统一集中获取，避免模板层反复 find

const activeTaskTimelineItem = computed(() => {
  if (!activeTaskTimelineKey.value) return null // 时间热力条只响应用户显式点击的任务，没有选中任务时就保持纯展示态，避免被组别联动误触发
  return activeGroupStats.value?.taskTimelineItems.find(taskTimelineItem => createTaskTimelineKey(taskTimelineItem) === activeTaskTimelineKey.value) || null
}) // 当前时间热力条需要聚焦单个任务，但不能再因为切组别自动指向第一条任务，否则会和组别联动串起来

const selectedDateSummaryText = computed(() => {
  if (!overallStats.value.totalTaskCount) return '当天暂无任务记录，可继续点击其它日期查看完成情况。'
  return `当天共记录 ${overallStats.value.totalTaskCount} 个任务，已完成 ${overallStats.value.completedTaskCount} 个，整体完成率 ${overallStats.value.completionRate}%。`
}) // 右侧头部先给用户一句话概览，不依赖 AI 也能直接看懂当天完成情况

const getGroupTaskCount = (groupStats: TaskGroupDailyStats) => groupStats.mainTaskCount + groupStats.subtaskCount // 当前组别统一按主任务加子任务总量展示“任务数”，避免界面再区分主子任务

const getGroupCompletedTaskCount = (groupStats: TaskGroupDailyStats) => groupStats.completedMainTaskCount + groupStats.completedSubtaskCount // 当前组别完成任务数统一按所有已完成节点累计，和顶部统计口径保持一致

const getGroupUnfinishedTaskCount = (groupStats: TaskGroupDailyStats) => Math.max(getGroupTaskCount(groupStats) - getGroupCompletedTaskCount(groupStats), 0) // 当前组别未完成任务数统一按总任务减已完成任务计算，避免模板里重复写同样公式

const parseTaskTimeToDateParts = (taskTime: string) => {
  const normalizedTaskTime = taskTime.trim() // 时间热力图和分组热力图都依赖日期与小时，因此这里统一把任务时间拆成稳定结构
  const currentFormatMatched = normalizedTaskTime.match(/^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{2}):(\d{2})(?::(\d{2}))?$/) // 当前主流程写入的新格式优先按秒级时间解析
  if (currentFormatMatched) return {
    dateLabel: `${currentFormatMatched[1]}-${Number(currentFormatMatched[2])}-${Number(currentFormatMatched[3])}`,
    hour: Number(currentFormatMatched[4]),
    date: new Date(Number(currentFormatMatched[1]), Number(currentFormatMatched[2]) - 1, Number(currentFormatMatched[3]))
  }
  const legacyFormatMatched = normalizedTaskTime.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日(\d{2}):(\d{2})$/) // 历史残留旧格式继续兼容，避免热力图直接丢失这些时间点
  if (legacyFormatMatched) return {
    dateLabel: `${legacyFormatMatched[1]}-${Number(legacyFormatMatched[2])}-${Number(legacyFormatMatched[3])}`,
    hour: Number(legacyFormatMatched[4]),
    date: new Date(Number(legacyFormatMatched[1]), Number(legacyFormatMatched[2]) - 1, Number(legacyFormatMatched[3]))
  }
  return null
} // 热力图需要严格判断事件是否发生在当前日期，因此这里统一产出日期标签和小时数供后续复用

const selectedDateTaskLabel = computed(() => `${selectedDate.value.getFullYear()}-${selectedDate.value.getMonth() + 1}-${selectedDate.value.getDate()}`) // 当前选中日期统一转成和任务时间同口径的年月日标签，便于判断创建或完成事件是否属于当天

const activeGroupHours = computed(() => {
  const hourSet = new Set<number>() // 当前只需要知道选中组在哪些小时活跃，因此统一收口成小时集合即可
  if (!activeGroupTabName.value) return [] as number[] // 当前没有选中组时直接返回空数组，时间条不再额外绘制组别边框
  const appendActiveGroupHour = (groupName: string, taskTime?: string) => {
    if (!taskTime || groupName !== activeGroupTabName.value) return // 只有命中当前选中组且存在时间值时才把对应小时加入集合
    const timeParts = parseTaskTimeToDateParts(taskTime)
    if (!timeParts || timeParts.dateLabel !== selectedDateTaskLabel.value) return // 只有发生在当前选中日期内的创建或完成事件才进入时间条组别高亮
    hourSet.add(timeParts.hour)
  }
  selectedDateTasks.value.forEach(task => {
    const groupName = task.taskGroupInfo?.taskGroup || '未分组'
    appendActiveGroupHour(groupName, task.taskTime) // 主任务创建事件命中当前组别时高亮对应小时
    if (task.finished) appendActiveGroupHour(groupName, task.completedTime || task.taskTime) // 主任务完成事件命中当前组别时也高亮对应小时
    task.subtasks?.forEach(subtask => {
      appendActiveGroupHour(groupName, subtask.taskTime) // 子任务创建事件继续沿用父任务所属组别，统一高亮到同一条时间带
      if (subtask.finished) appendActiveGroupHour(groupName, subtask.completedTime || subtask.taskTime) // 子任务完成事件也进入当前组的小时高亮集合
    })
  })
  return Array.from(hourSet.values())
}) // 选中组的小时高亮最终只输出唯一小时列表，供时间条直接按小时加边框

const timeHeatHourCells = computed(() => {
  const hourCells = Array.from({ length: 24 }, (_, hour) => ({ hour, creationCount: 0, completionCount: 0, totalCount: 0 })) // 时间热力条固定生成 24 个小时格，避免模板层每次渲染时自己动态补齐缺失小时
  const appendTimeHeatEvent = (taskTime: string | undefined, eventType: 'creation' | 'completion') => {
    if (!taskTime) return // 没有对应时间就不进入热力条，避免未完成任务因为缺少完成时间产生错误统计
    const timeParts = parseTaskTimeToDateParts(taskTime)
    if (!timeParts || timeParts.dateLabel !== selectedDateTaskLabel.value) return // 时间热力条只统计发生在当前选中日期内的事件，保持和日报日期语义一致
    if (eventType === 'creation') hourCells[timeParts.hour].creationCount += 1
    else hourCells[timeParts.hour].completionCount += 1
    hourCells[timeParts.hour].totalCount += 1
  }
  selectedDateTasks.value.forEach(task => {
    appendTimeHeatEvent(task.taskTime, 'creation') // 主任务创建事件先计入热力条，便于看到当天任务产生的时间分布
    if (task.finished) appendTimeHeatEvent(task.completedTime || task.taskTime, 'completion') // 主任务完成后再补充完成事件，保证同一条热力带里同时能看到收尾时段
    task.subtasks?.forEach(subtask => {
      appendTimeHeatEvent(subtask.taskTime, 'creation') // 子任务也同步纳入热力统计，避免当天大量拆分子任务时热力条失真
      if (subtask.finished) appendTimeHeatEvent(subtask.completedTime || subtask.taskTime, 'completion')
    })
  })
  return hourCells
}) // 时间热力条统一返回包含创建与完成双通道统计的 24 小时数组，后续渲染和高亮都复用这份数据

const maxTimeHeatHourCount = computed(() => timeHeatHourCells.value.reduce((maxCount, hourCell) => Math.max(maxCount, hourCell.totalCount), 0)) // 时间热力条也要知道最热小时，便于把结果直接交给独立组件展示

const activeTaskCreationTimeParts = computed(() => activeTaskTimelineItem.value ? parseTaskTimeToDateParts(activeTaskTimelineItem.value.taskTime) : null) // 当前选中任务的创建时间统一先拆成日期和小时，便于判断是否属于当天并高亮对应格子

const activeTaskCompletedTimeParts = computed(() => activeTaskTimelineItem.value?.finished && activeTaskTimelineItem.value.completedTime ? parseTaskTimeToDateParts(activeTaskTimelineItem.value.completedTime) : null) // 当前选中任务如果已完成，则把完成时间拆成日期和小时供完成段高亮使用

const activeTaskCreationHourForToday = computed(() => activeTaskCreationTimeParts.value?.dateLabel === selectedDateTaskLabel.value ? activeTaskCreationTimeParts.value.hour : null) // 创建时间如果属于当天，就返回真实小时用于 tag 和热力条同步定位，否则交给左端完整时间 tag 展示

const activeTaskEndHourForToday = computed(() => {
  if (activeTaskTimelineItem.value?.finished && activeTaskCompletedTimeParts.value?.dateLabel === selectedDateTaskLabel.value) return activeTaskCompletedTimeParts.value.hour // 已完成任务只有在完成时间属于当天时才在对应小时展示结束 tag
  return null
}) // 结束时段优先取当天完成时间对应小时，未完成任务不占小时格而是走右端“今日未完成” tag

const shouldShowActiveTaskCreationTagAtLeft = computed(() => !!activeTaskCreationTimeParts.value && activeTaskCreationTimeParts.value.dateLabel !== selectedDateTaskLabel.value) // 当前选中任务如果不是当天创建，就不占当天创建小时段，而是在左端悬浮展示完整创建时间

const shouldShowActiveTaskCompletionTagAtRight = computed(() => !!activeTaskTimelineItem.value && !activeTaskTimelineItem.value.finished) // 当前选中任务如果还未完成，则右端固定展示“今日未完成”而不是完成时间段

const activeTimeTagItems = computed(() => {
  if (!activeTaskTimelineItem.value) return [] as ActiveTimeTagItem[] // 没有选中任务时不渲染任何开始/结束 tag，时间热力条保持纯展示态
  const creationTagItem: ActiveTimeTagItem = shouldShowActiveTaskCreationTagAtLeft.value ? {
    key: 'creation-left',
    text: `开始 ${activeTaskTimelineItem.value.taskTime}`,
    mode: 'left',
    layer: 'upper',
    color: '#409eff',
    borderColor: 'rgba(64, 158, 255, 0.28)',
    backgroundColor: 'rgba(64, 158, 255, 0.08)'
  } : {
    key: 'creation-hour',
    text: `开始 ${formatTodoTaskTimeForDisplay(activeTaskTimelineItem.value.taskTime)}`,
    mode: 'hour',
    hour: activeTaskCreationHourForToday.value ?? 0,
    layer: 'upper',
    color: '#409eff',
    borderColor: 'rgba(64, 158, 255, 0.28)',
    backgroundColor: 'rgba(64, 158, 255, 0.08)'
  } // 开始 tag 默认放上方，若创建时间不属于当天则改为左端完整时间 tag
  const endTagItem: ActiveTimeTagItem = shouldShowActiveTaskCompletionTagAtRight.value ? {
    key: 'end-right',
    text: '今日未完成',
    mode: 'right',
    layer: 'lower',
    color: '#c2410c',
    borderColor: 'rgba(230, 162, 60, 0.32)',
    backgroundColor: 'rgba(230, 162, 60, 0.08)'
  } : {
    key: 'end-hour',
    text: `结束 ${formatTodoTaskTimeForDisplay(activeTaskTimelineItem.value.completedTime || activeTaskTimelineItem.value.taskTime)}`,
    mode: 'hour',
    hour: activeTaskEndHourForToday.value ?? 0,
    layer: 'lower',
    color: '#4d7c0f',
    borderColor: 'rgba(103, 194, 58, 0.28)',
    backgroundColor: 'rgba(103, 194, 58, 0.08)'
  } // 结束 tag 默认也放上方，只有同小时完成时才拆到下层；未完成任务则固定放到右端
  return [creationTagItem, endTagItem]
}) // 时间热力条最终统一输出两个 tag：开始 tag 永远在时间条上方，结束 tag 永远在时间条下方，彻底避免相邻时段时互相遮挡

const focusGroupStats = (groupStats: TaskGroupDailyStats, shouldShowEmptyMessage = false) => {
  const totalCount = getGroupTaskCount(groupStats)
  if (!totalCount) {
    activeGroupTabName.value = groupStats.groupName // 即使是空组别也允许切到对应 tab，保证图例、tab 和后续热力图都遵守同一套当前组别状态
    activePieGroupName.value = '' // 空组别没有对应扇区，因此统一清空当前饼图高亮状态避免残留上一组高亮
    if (shouldShowEmptyMessage) showLocalMessage('info', `当前日期没有“${groupStats.groupName}”组别的任务`) // 图例点击空组别时才提示，避免程序内部同步状态时频繁打断用户
    return
  }
  activeGroupTabName.value = groupStats.groupName // 统一先切换当前组别 tab，让下方详情区始终和图例、饼图查看的是同一组数据
  activePieGroupName.value = groupStats.groupName // 只要当前组别有数据就始终保持同一块扇区高亮，不再做点击同组清空的 toggle 行为
} // 饼图、图例、tab 后续都统一复用这一入口切换组别，避免三个区域各自维护状态造成联动漂移

const handleSummaryGroupFocus = (groupName: string) => {
  const matchedGroupStats = groupStatsList.value.find(groupStats => groupStats.groupName === groupName) // 顶部总览区点击后统一根据组名回查真实组别统计，保持父组件仍然掌控状态切换
  if (!matchedGroupStats) return // 当前组别不存在时直接跳过，避免旧点击状态或异步切换导致空引用
  focusGroupStats(matchedGroupStats, true) // 顶部饼图和图例点击后统一走父组件的组别聚焦入口，保留空组别提示能力
} // 总览区拆成独立组件后，只保留这一条最小交互桥接函数

const focusWeekGroupStats = (groupStats: TaskGroupDailyStats, shouldShowEmptyMessage = false) => {
  const totalCount = getGroupTaskCount(groupStats)
  if (!totalCount) {
    activeWeekGroupTabName.value = groupStats.groupName // 周报空组也允许切换，保证上方图例、左侧 tabs 和星期热力条都遵守同一当前组状态
    activeWeekPieGroupName.value = '' // 当前周空组没有对应扇区，因此周报饼图高亮要同步清空避免残留旧状态
    if (shouldShowEmptyMessage) showLocalMessage('info', `当前周没有“${groupStats.groupName}”组别的任务`)
    return
  }
  activeWeekGroupTabName.value = groupStats.groupName // 周报聚焦入口和日报保持一致，同步切换当前组 tab
  activeWeekPieGroupName.value = groupStats.groupName // 周报饼图高亮始终跟随当前组，不再单独维护 toggle 行为
} // 周报饼图、图例和 tabs 也统一共用一个组别聚焦入口，避免不同区域之间出现联动漂移

const handleWeekSummaryGroupFocus = (groupName: string) => {
  const matchedGroupStats = selectedWeekGroupStatsList.value.find(groupStats => groupStats.groupName === groupName) // 周报摘要组件点击后同样先在父层按组名回查真实统计结果
  if (!matchedGroupStats) return
  focusWeekGroupStats(matchedGroupStats, true) // 周报顶部普通组点击后统一走周报聚焦入口，保留零任务提示
} // 周报摘要区对父层只暴露组名回传，最大限度和日报摘要保持同构

const ensureHiddenScrollStyle = () => {
  if (document.getElementById('test-panel-hidden-scroll-style')) return // 隐藏滚动条样式只注入一次，避免热更新时重复插入相同样式节点
  const styleElement = document.createElement('style')
  styleElement.id = 'test-panel-hidden-scroll-style'
  styleElement.textContent = `[data-test-panel-scroll='true']::-webkit-scrollbar { display: none; }` // WebKit 下通过伪元素隐藏滚动条，同时保留滚轮和触控板滚动能力
  document.head.appendChild(styleElement)
} // 当前场景要求可滚动但不展示滚动条，因此这里单独注入最小必要样式规则

watch(groupStatsList, latestGroupStatsList => {
  const firstGroup = latestGroupStatsList[0]
  const firstNonEmptyGroup = latestGroupStatsList.find(groupStats => getGroupTaskCount(groupStats) > 0) || firstGroup
  if (!latestGroupStatsList.some(groupStats => groupStats.groupName === activeGroupTabName.value)) activeGroupTabName.value = firstNonEmptyGroup?.groupName || '' // 当前 tab 对应组别失效时，自动切回第一个有数据或第一个存在的组别
  if (!latestGroupStatsList.some(groupStats => groupStats.groupName === activePieGroupName.value && getGroupTaskCount(groupStats) > 0)) activePieGroupName.value = firstNonEmptyGroup && getGroupTaskCount(firstNonEmptyGroup) > 0 ? firstNonEmptyGroup.groupName : '' // 当前高亮饼图组别失效时，同步回落到第一个有任务的组别
}, { immediate: true }) // 日期切换后立即校正 tab 和饼图焦点，避免保留上一天已不存在的组别状态

watch(selectedWeekGroupStatsList, latestWeekGroupStatsList => {
  const firstGroup = latestWeekGroupStatsList[0]
  const firstNonEmptyGroup = latestWeekGroupStatsList.find(groupStats => getGroupTaskCount(groupStats) > 0) || firstGroup
  if (!latestWeekGroupStatsList.some(groupStats => groupStats.groupName === activeWeekGroupTabName.value)) activeWeekGroupTabName.value = firstNonEmptyGroup?.groupName || '' // 周切换后如果原先周报激活组不存在，就自动回退到本周第一个有任务或第一个存在的组别
  if (!latestWeekGroupStatsList.some(groupStats => groupStats.groupName === activeWeekPieGroupName.value && getGroupTaskCount(groupStats) > 0)) activeWeekPieGroupName.value = firstNonEmptyGroup && getGroupTaskCount(firstNonEmptyGroup) > 0 ? firstNonEmptyGroup.groupName : '' // 周报饼图高亮组同样在周切换后立即校正，避免残留到上一周
}, { immediate: true }) // 周报组别状态和日报状态分开维护，因此这里单独监听周报组列表做状态校正

watch(activeGroupTabName, latestGroupTabName => {
  const matchedGroupStats = groupStatsList.value.find(groupStats => groupStats.groupName === latestGroupTabName) // tab 手动切换后统一反查当前组别统计，确保后续饼图和图例高亮跟着一起走
  if (!matchedGroupStats) return
  activePieGroupName.value = getGroupTaskCount(matchedGroupStats) ? matchedGroupStats.groupName : '' // 当前 tab 组别有任务时同步高亮对应扇区，没有任务时清空饼图高亮避免指向错误组别
}) // Tab 点击也要打通到饼图与图例，因此这里单独监听当前 tab 名称做反向同步

watch(activeWeekGroupTabName, latestGroupTabName => {
  const matchedGroupStats = selectedWeekGroupStatsList.value.find(groupStats => groupStats.groupName === latestGroupTabName) // 周报 tabs 切换后也统一把饼图高亮同步到同一组，保证周报三块视图状态一致
  if (!matchedGroupStats) return
  activeWeekPieGroupName.value = getGroupTaskCount(matchedGroupStats) ? matchedGroupStats.groupName : '' // 当前周报组有任务时同步高亮对应扇区，没有任务时清空饼图高亮
}) // 周报 tabs 与饼图同样要双向打通，因此这里补一条周报专用监听

watch(activeGroupStats, latestActiveGroupStats => {
  const hasMatchedActiveTask = latestActiveGroupStats?.taskTimelineItems.some(taskTimelineItem => createTaskTimelineKey(taskTimelineItem) === activeTaskTimelineKey.value)
  if (!hasMatchedActiveTask) activeTaskTimelineKey.value = '' // 当前组别切换后如果原来的任务不在当前组别里，就直接清空时间热力条选中态，彻底切断组别联动对时间联动的影响
}, { immediate: true }) // 时间热力条只保留当前组别内仍然存在的那条任务，失效时清空而不是自动补选新任务

watch(selectedWeekActiveGroupStats, latestActiveGroupStats => {
  const hasMatchedActiveTask = latestActiveGroupStats?.taskTimelineItems.some(taskTimelineItem => createTaskTimelineKey(taskTimelineItem) === activeWeekTaskTimelineKey.value)
  if (!hasMatchedActiveTask) activeWeekTaskTimelineKey.value = '' // 周报切组后如果原来的任务不在当前组内，就直接清空星期热力条聚焦任务避免串到别的组
}, { immediate: true }) // 星期热力条同样只保留当前周报激活组中仍然有效的任务选中态

const loadTaskGroupsForPanel = async () => {
  taskGroups.value = await readTaskGroups() // 测试面板也直接复用固定任务组配置，这样当日没有任务的组别仍然能参与图例展示
  console.log('[test-panel] 已加载固定任务组, 当前任务组数:', taskGroups.value.length)
}

const loadExistingTodoDateKeys = async () => {
  existingTodoDateKeys.value = (await listTodoDateFiles()).map(fileName => fileName.replace(/\.json$/, '')) // 每次切日期前先拿到真实存在的日期文件，避免点到空日期时无意间创建空任务文件
  console.log('[test-panel] 已刷新任务日期文件列表, 当前文件数:', existingTodoDateKeys.value.length)
}

const loadHistoricalTodoTaskSnapshots = async () => {
  if (!existingTodoDateKeys.value.length) {
    historicalTodoTasksByDate.value = {} // 当前没有任何日报文件时直接清空历史快照，保证计数组累计条稳定回到只看初始值的状态
    console.log('[test-panel] 当前没有历史任务文件, 已清空历史计数组快照')
    return
  }
  const historicalTodoTaskEntries = await Promise.all(existingTodoDateKeys.value.map(async dateKey => [dateKey, await readTodoTasksByDate(dateKey)] as const)) // 计数组累计值需要覆盖全部历史日期，因此这里一次性读取现有日报文件快照
  historicalTodoTasksByDate.value = Object.fromEntries(historicalTodoTaskEntries)
  console.log('[test-panel] 已加载历史任务快照, 覆盖日期数:', historicalTodoTaskEntries.length)
} // 报表页把全历史任务快照单独缓存后，顶部计数组累计条就可以在切日期时直接复用同一份数据源

const refreshHistoricalTodoTaskSnapshots = async () => {
  await loadExistingTodoDateKeys() // 手写月历和周报列都依赖全历史任务快照，因此这里把“日期文件列表 + 历史快照”刷新收成统一入口
  await loadHistoricalTodoTaskSnapshots()
  console.log('[test-panel] 已刷新左侧月历所需的历史快照')
} // 月份切换不会触发 selectedDate 变化，因此这里单独补一个刷新入口保证左侧月历数据也能更新

const loadSelectedDateTasks = async () => {
  isLoading.value = true // 切日期时统一进入加载态，避免右侧短时间内展示上一天的统计结果
  try {
    await refreshHistoricalTodoTaskSnapshots()
    if (!existingTodoDateKeys.value.includes(selectedDateKey.value)) {
      selectedDateTasks.value = [] // 当前日期没有对应任务文件时直接视为空日报，保证测试面板只读展示而不主动创建文件
      activePieGroupName.value = ''
      activeTaskTimelineKey.value = '' // 切到没有任务文件的日期时同步清空当前任务高亮，避免时间热力条继续保留上一天的任务状态
      console.log('[test-panel] 当前日期没有任务文件, 使用空数据:', selectedDateKey.value)
      return
    }
    selectedDateTasks.value = historicalTodoTasksByDate.value[selectedDateKey.value] || [] // 当前日期真实有日报文件时直接复用刚读取好的历史快照，避免同一天文件重复读两遍
    activeTaskTimelineKey.value = '' // 日期切换后先清空任务选中态，让时间热力条回到纯展示模式，避免用户误以为组别联动自动选中了某条任务
    console.log('[test-panel] 已加载日期任务快照:', selectedDateKey.value, '任务数:', selectedDateTasks.value.length)
  } finally {
    isLoading.value = false
  }
}

watch(selectedDate, () => {
  void loadSelectedDateTasks() // 日历日期变化后立即重载当天任务快照，右侧完成情况和饼图都同步刷新
})

const handleTaskTimelineKeyChange = (taskKey: string) => {
  activeTaskTimelineKey.value = taskKey // 分组组件点击任务行后统一把稳定 key 回传给父组件，继续由父组件维护当前高亮任务
} // 任务选择状态仍然集中收口在父组件，避免和时间条联动状态分散到多个组件里

const handleWeekTaskTimelineKeyChange = (taskKey: string) => {
  activeWeekTaskTimelineKey.value = taskKey // 周报任务点击后同样只更新父层稳定 key，让星期热力条复用同一套“父层单一状态源”模式
} // 周报任务选中态和日报分开维护，避免切换日报时意外带入上一周的任务定位

const handleCalendarNavigateMonth = async (offset: number) => {
  calendarDisplayMonth.value = new Date(calendarDisplayMonth.value.getFullYear(), calendarDisplayMonth.value.getMonth() + offset, 1) // 左侧月历切月份时只切当前展示月份，不强制打断右侧当前日报或周报内容
  await refreshHistoricalTodoTaskSnapshots()
  console.log('[test-panel] 已切换左侧月历展示月份:', formatDateLabel(calendarDisplayMonth.value))
} // 手写月历的月份切换和日期点击解耦，避免仅仅浏览月份也让右侧内容不断跳变

const handleCalendarGoToday = () => {
  const today = normalizeDate(new Date())
  calendarDisplayMonth.value = new Date(today.getFullYear(), today.getMonth(), 1) // “今天”按钮语义仍然保持 Element Plus 的直觉行为：回到今天所在月份并选中今天
  selectedWeekKey.value = ''
  selectedWeekNumber.value = null
  selectedWeekStartDate.value = null
  reportViewMode.value = 'day'
  selectedDate.value = today
  console.log('[test-panel] 已跳转到今天的日报:', selectedDateKey.value)
} // 今天按钮直接切回日报态，满足用户“点击日期看日报”的主路径预期

const handleCalendarDaySelect = (date: Date) => {
  const normalizedSelectedDate = normalizeDate(date)
  calendarDisplayMonth.value = new Date(normalizedSelectedDate.getFullYear(), normalizedSelectedDate.getMonth(), 1) // 点击某一天后，如果这一日来自当前展示月份，左侧月份标题继续和当前格子保持一致
  selectedWeekKey.value = ''
  selectedWeekNumber.value = null
  selectedWeekStartDate.value = null
  reportViewMode.value = 'day'
  selectedDate.value = normalizedSelectedDate
  console.log('[test-panel] 已从左侧手写月历切到日报:', createTodoDateKey(normalizedSelectedDate))
} // 日期点击永远立即切回日报态，严格按照用户确认过的交互执行

const handleCalendarWeekSelect = (weekKey: string) => {
  const matchedWeekSummary = calendarWeekStatsMap.value[weekKey]
  const matchedWeekStartDate = getWeekStartDateFromISOWeekKey(weekKey)
  if (!matchedWeekSummary) return
  if (!matchedWeekStartDate) return
  reportViewMode.value = 'week'
  selectedWeekKey.value = weekKey
  selectedWeekNumber.value = matchedWeekSummary.weekNumber
  selectedWeekStartDate.value = matchedWeekStartDate
  console.log('[test-panel] 已从左侧周报列切到周报:', weekKey)
} // 周报列点击只切右侧周报态，不改动 selectedDate，方便用户再点任意日期时立即回到原日报链路

onMounted(async () => {
  ensureHiddenScrollStyle() // 右侧面板需要可滚动但不显示滚动条，因此页面挂载时先注入隐藏滚动条样式
  await loadTaskGroupsForPanel() // 页面首次进入时先加载固定任务组，保证空日期也能展示完整图例
  await loadSelectedDateTasks() // 固定任务组就绪后再读取当前选中日期的任务快照，保证组别占位和真实任务可以一起渲染
})
</script>

<template>
  <div
    style="display: flex; gap: 16px; height: 100%; padding: 16px; box-sizing: border-box; background: linear-gradient(180deg, #f7f9fc 0%, #eef3fb 100%);">
    <LocalMessageTip ref="messageRef"></LocalMessageTip>
    <!-- 左侧改成手写月历，支持日报点击、周报列点击、中文月份头和 ISO 周列 -->
    <div
      style="width: 30%; height: 100%; flex-shrink: 0; padding: 14px; border-radius: 18px; background: rgba(255, 255, 255, 0.96); box-shadow: 0 12px 30px rgba(31, 35, 41, 0.08); box-sizing: border-box; overflow: hidden; display: flex; flex-direction: column; gap: 10px;">
      <div style="font-size: 18px; font-weight: 600; color: #303133;">日报 / 周报日历</div>

      <div style="flex: 1; min-height: 0;">
        <ReportMonthCalendarPanel :displayed-month="calendarDisplayMonth" :selected-date="selectedDate" :report-view-mode="reportViewMode"
          :selected-week-key="selectedWeekKey" :day-stats-map="calendarDayStatsMap" :week-stats-map="calendarWeekStatsMap"
          :existing-date-keys="existingTodoDateKeys" @navigate-month="handleCalendarNavigateMonth" @go-today="handleCalendarGoToday"
          @select-day="handleCalendarDaySelect" @select-week="handleCalendarWeekSelect"></ReportMonthCalendarPanel>
      </div>

      <!-- AI日/周报生成区-->
      <div style="font-size: 18px; font-weight: 600; color: #303133;">AI日报生成</div>

    </div>

    <!-- 右侧先保留原日报链路，同时补一个周报占位态，方便后续用户直接拆成两个独立组件 -->
    <div
      style="flex: 1; min-width: 0; height: 100%; padding: 18px; border-radius: 18px; background: rgba(255, 255, 255, 0.96); box-shadow: 0 12px 30px rgba(31, 35, 41, 0.08); box-sizing: border-box; overflow: hidden; display: flex; flex-direction: column; gap: 16px;">
      <template v-if="reportViewMode === 'day'">
        <ReportSummaryPanel :selected-date-label="selectedDateLabel" :selected-date-summary-text="selectedDateSummaryText" :is-loading="isLoading"
          :overall-stats="overallStats" :group-stats-list="groupStatsList" :pie-segments="pieSegments" :active-pie-group-name="activePieGroupName"
          :counter-group-progress-list="counterGroupProgressList" @focus-group="handleSummaryGroupFocus"></ReportSummaryPanel>
        <ReportTimeHeatbar :time-heat-hour-cells="timeHeatHourCells" :max-time-heat-hour-count="maxTimeHeatHourCount"
          :active-group-hours="activeGroupHours" :active-time-tag-items="activeTimeTagItems" :selected-date-task-label="selectedDateTaskLabel"
          :active-task-creation-date-label="activeTaskCreationTimeParts?.dateLabel || null"
          :active-task-creation-hour="activeTaskCreationHourForToday"
          :active-task-completed-date-label="activeTaskCompletedTimeParts?.dateLabel || null" :active-task-completed-hour="activeTaskEndHourForToday">
        </ReportTimeHeatbar>
        <ReportGroupTabsPanel :group-stats-list="groupStatsList" :active-group-tab-name="activeGroupTabName"
          :active-task-timeline-key="activeTaskTimelineKey" @update:active-group-tab-name="activeGroupTabName = $event"
          @select-task="handleTaskTimelineKeyChange"></ReportGroupTabsPanel>
      </template>
      <template v-else>
        <ReportWeekSummaryPanel :selected-week-label="selectedWeekLabel" :selected-week-summary-text="selectedWeekSummaryText" :is-loading="isLoading"
          :overall-stats="selectedWeekOverallStats" :group-stats-list="selectedWeekGroupStatsList" :pie-segments="selectedWeekPieSegments"
          :active-pie-group-name="activeWeekPieGroupName" :counter-group-progress-list="selectedWeekCounterGroupProgressList"
          @focus-group="handleWeekSummaryGroupFocus"></ReportWeekSummaryPanel>
        <ReportWeekHeatbar :week-heat-day-cells="selectedWeekHeatDayCells" :max-week-heat-day-task-count="maxSelectedWeekHeatDayTaskCount"
          :active-group-day-indexes="selectedWeekActiveGroupDayIndexes" :active-week-tag-items="selectedWeekActiveTagItems">
        </ReportWeekHeatbar>
        <ReportWeekGroupTabsPanel :group-stats-list="selectedWeekGroupStatsList" :active-group-tab-name="activeWeekGroupTabName"
          :active-task-timeline-key="activeWeekTaskTimelineKey" @update:active-group-tab-name="activeWeekGroupTabName = $event"
          @select-task="handleWeekTaskTimelineKeyChange"></ReportWeekGroupTabsPanel>
      </template>
    </div>
  </div>
</template>
