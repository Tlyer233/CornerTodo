import type { TaskGroupEntity } from './taskGroupEntity'

export interface TodoTask {
  finished: boolean
  taskContext: string
  counterValue?: number
  taskGroupInfo?: TaskGroupEntity
  taskTime: string
  completedTime?: string
  subtasks?: TodoTask[]
} // 任务实体直接聚合任务组实体，并额外记录计数值与完成时间，避免界面展示和持久化再维护分散字段

export interface HistoricalPendingTaskItem {
  sourceDateKey: string
  sourceIndex: number
  task: TodoTask
  pendingSubtasks?: TodoTask[]
} // 历史未完成任务列表额外记录来源日期、顶层索引和未完成子任务，保证页面展示和“移到今日”都不需要反推来源文件

export interface MoveHistoricalTaskToTodayResult {
  moved: boolean
  message: string
} // 历史任务移到今日统一返回明确结果，便于子窗口直接提示成功或失败原因

export const createTodoDateKey = (date: Date = new Date()) => `${date.getFullYear()}_${date.getMonth() + 1}_${date.getDate()}` // 每天一个 json 文件，统一把日期转换成 YYYY_M_D 文件名片段

export const createTodoFileName = (date: Date = new Date()) => `${createTodoDateKey(date)}.json` // 对外暴露完整文件名生成方法，方便界面或日志直接复用

export const formatTodoTaskTime = (date: Date = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, '0') // 时分秒统一补零，保证主任务和子任务都写成同一份秒级时间格式
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` // 日期保持年月日不补零，时间补齐到秒，统一输出成 2026-5-2 13:39:11 形式
}

export const formatTodoTaskTimeForDisplay = (taskTime: string) => {
  const normalizedTaskTime = taskTime.trim() // 展示前统一裁剪空白，避免脏数据导致正则判断失效
  const newFormatMatch = normalizedTaskTime.match(/^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{2}):(\d{2})(?::\d{2})?$/) // 当前主流程写入的新格式统一优先按 YYYY-M-D HH:mm:ss 解析
  if (newFormatMatch) return `${newFormatMatch[2]}-${newFormatMatch[3]} ${newFormatMatch[4]}:${newFormatMatch[5]}` // 任务列表里只展示月日和时分，减少横向占位
  const legacyFormatMatch = normalizedTaskTime.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日(\d{2}):(\d{2})$/) // 历史数据或迁移前残留数据继续兼容旧格式，避免页面直接显示异常原文
  if (legacyFormatMatch) return `${legacyFormatMatch[2]}-${legacyFormatMatch[3]} ${legacyFormatMatch[4]}:${legacyFormatMatch[5]}` // 旧格式只用于展示兜底，不改动原始字符串内容
  return normalizedTaskTime
}
// ====================== ipc持久化的 ================================
export const readTodoTasksByDate = (date: Date | string = new Date()) => {
  const dateKey = typeof date === 'string' ? date : createTodoDateKey(date)
  return window.api.readTodoTasksByDate(dateKey) // 渲染进程统一通过 preload 调用主进程读取对应日期的任务文件
}

export const saveTodoTasksByDate = (tasks: TodoTask[], date: Date | string = new Date()) => {
  const dateKey = typeof date === 'string' ? date : createTodoDateKey(date)
  return window.api.saveTodoTasksByDate(dateKey, tasks) // 保存任务列表时统一按日期落到对应 json 文件里
}

export const deleteTodoTasksByDate = (date: Date | string) => {
  const dateKey = typeof date === 'string' ? date : createTodoDateKey(date)
  return window.api.deleteTodoTasksByDate(dateKey) // 删除某一天的持久化文件时直接复用统一日期键格式
}

export const listTodoDateFiles = () => window.api.listTodoDateFiles() // 返回全部每日任务文件名，供外部按需查询历史数据
