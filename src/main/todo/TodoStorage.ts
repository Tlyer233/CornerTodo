import { app } from 'electron'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { defaultTodoTasks } from './DefaultTodoTasks'
import { notifyTodoDataChanged } from './TodoDataChangeHook'

interface TaskGroupEntity {
  groupId: string
  taskGroup: string
  taskGroupColor: string
  groupType: 'normal' | 'counter'
  counterInitialValue: number
  counterUnit: string
} // 主进程在任务文件同步阶段同时维护任务组类型、累计基线值和单位，保证历史任务引用能完整跟上新结构

interface TodoTask {
  finished: boolean
  taskContext: string
  counterValue?: number
  taskGroupInfo?: {
    groupId: string
    taskGroup: string
    taskGroupColor: string
    groupType: 'normal' | 'counter'
    counterInitialValue: number
    counterUnit: string
  }
  taskTime: string
  completedTime?: string
  subtasks?: TodoTask[]
} // 主进程只保留当前正式任务结构定义，并补充计数值和完整任务组快照，负责把渲染进程传来的任务树稳定落盘

interface HistoricalPendingTaskItem {
  sourceDateKey: string
  sourceIndex: number
  task: TodoTask
  pendingSubtasks?: TodoTask[]
} // 历史未完成任务列表额外带上来源日期、顶层索引和未完成子任务，保证页面展示和拆分搬运都不需要再次扫描源文件

// C:\Users\xi\AppData\Roaming\electron-app\todo-data
const TODO_STORAGE_FOLDER_NAME = 'todo-data' // 所有每日任务文件默认存放在 userData 下的独立目录里，用户未自定义时继续沿用这个目录
const TODO_STORAGE_CONFIG_FILE_NAME = 'todo-storage-config.json' // 存储目录配置单独落在 userData 根目录，避免用户切换目录后把配置文件本身也一起切走

interface TodoStorageConfig {
  customStorageDir?: string
} // 当前只持久化一个自定义目录字段，保持配置文件结构最小可读

const normalizeTodoStorageDir = (storageDir: string) => storageDir.trim() // 所有存储目录输入统一裁剪首尾空白，避免配置文件里写入无意义空格路径

const getDefaultTodoStorageDir = () => path.join(app.getPath('userData'), TODO_STORAGE_FOLDER_NAME) // 默认目录继续固定指向 userData/todo-data，保证未配置时行为与旧版本完全一致

const getTodoStorageConfigPath = () => path.join(app.getPath('userData'), TODO_STORAGE_CONFIG_FILE_NAME) // 存储目录配置固定写在 userData 根目录，保证切换前后都能稳定找到同一份配置

const readTodoStorageConfig = async () => {
  const configPath = getTodoStorageConfigPath()
  try {
    const fileContent = await readFile(configPath, 'utf-8') // 每次读取当前生效目录前都先查配置文件，保证重启应用后仍能恢复用户上次选择
    const normalizedFileContent = fileContent.replace(/^\uFEFF/, '').trim() // Windows 下偶发 BOM 或首尾空白时先轻量清洗，避免 JSON.parse 被无意义字符打断
    if (!normalizedFileContent) return {} as TodoStorageConfig // 配置文件为空时直接回退默认目录，避免空文本把整个读取链路一起阻断
    return JSON.parse(normalizedFileContent) as TodoStorageConfig
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {} as TodoStorageConfig // 首次启动还没有配置文件时直接走默认目录，不额外制造异常噪音
    throw error
  }
} // 当前生效目录统一从这里读取配置，避免 TodoStorage 和其它调用方各自拼目录逻辑

const persistTodoStorageConfig = async (config: TodoStorageConfig) => {
  const configPath = getTodoStorageConfigPath()
  await writeFile(configPath, JSON.stringify(config, null, 2), 'utf-8') // 配置文件保留缩进格式，便于用户需要时直接打开核对当前自定义目录
  console.log(`[todo-storage] 已写入存储目录配置: ${configPath}, 自定义目录: ${config.customStorageDir || '未设置'}`) // 每次更新配置都打印真实配置文件路径和最终目录，方便控制台核对
} // 存储目录配置写盘单独收口，避免切换目录时散落多处重复写文件逻辑

export const getTodoStorageLocation = async () => {
  const todoStorageConfig = await readTodoStorageConfig()
  const customStorageDir = normalizeTodoStorageDir(todoStorageConfig.customStorageDir || '') // 自定义目录统一先裁剪空白，避免把只含空格的配置误判成有效目录
  const storageDir = customStorageDir || getDefaultTodoStorageDir()
  return {
    storageDir,
    usesDefault: !customStorageDir
  }
} // 对外统一暴露当前生效目录和是否仍使用默认目录，便于页面决定提示文案和按钮行为

export const setTodoStorageLocation = async (storageDir: string) => {
  const normalizedStorageDir = normalizeTodoStorageDir(storageDir)
  const currentLocation = await getTodoStorageLocation()
  if (!normalizedStorageDir) return { changed: false, storageDir: currentLocation.storageDir, usesDefault: currentLocation.usesDefault } // 空目录不执行切换，避免把配置文件写成不可用状态
  if (normalizedStorageDir === currentLocation.storageDir) return { changed: false, storageDir: currentLocation.storageDir, usesDefault: currentLocation.usesDefault } // 目标目录未变化时直接返回，避免重复触发目录创建和界面刷新
  await mkdir(normalizedStorageDir, { recursive: true }) // 新目录在写配置前先确保真实存在，避免用户切换后首次读取又命中路径不存在
  const defaultStorageDir = getDefaultTodoStorageDir()
  await persistTodoStorageConfig({
    customStorageDir: normalizedStorageDir === defaultStorageDir ? '' : normalizedStorageDir
  }) // 用户如果重新选回默认目录，则把配置清空而不是重复保存默认值，保持配置文件最简
  console.log(`[todo-storage] 已切换任务存储目录: ${currentLocation.storageDir} => ${normalizedStorageDir}`) // 切换成功后打印前后目录，便于用户在控制台确认这次修改真正生效
  return {
    changed: true,
    storageDir: normalizedStorageDir,
    usesDefault: normalizedStorageDir === defaultStorageDir
  }
} // 存储目录切换只负责写配置和建目录，不迁移旧数据，保持和页面确认文案一致

// 默认空数据
const createInitialTodoTasks = () => JSON.parse(JSON.stringify(defaultTodoTasks)) as TodoTask[]

// ============================= 归一化数据 =============================
const normalizeCounterInitialValue = (counterInitialValue: number) => Number.isFinite(counterInitialValue) ? counterInitialValue : 0 // 计数组累计基线值统一归一成有限数字，旧数据缺失时自动补 0

const normalizeCounterUnit = (counterUnit: string) => counterUnit.trim() // 计数单位统一裁剪前后空格，避免同一单位被保存出多种写法

const normalizeTaskGroupInfo = (taskGroupInfo?: TodoTask['taskGroupInfo']): TodoTask['taskGroupInfo'] => {
  const normalizedTaskGroup = taskGroupInfo?.taskGroup?.trim() || '' // 当前只处理新版聚合结构，统一裁剪组名前后空格避免同名分组写出多份
  if (!normalizedTaskGroup) return undefined // 空组名直接视为未分组，避免继续向磁盘写入无意义的空任务组对象
  return {
    groupId: taskGroupInfo?.groupId.trim() || '',
    taskGroup: normalizedTaskGroup,
    taskGroupColor: taskGroupInfo?.taskGroupColor || '#f5f7f8',
    groupType: taskGroupInfo?.groupType === 'counter' ? 'counter' : 'normal',
    counterInitialValue: normalizeCounterInitialValue(taskGroupInfo?.counterInitialValue ?? 0),
    counterUnit: normalizeCounterUnit(taskGroupInfo?.counterUnit || '')
  } // 当前结构统一整理成稳定字段形态，后续同步逻辑只认新格式里的 groupId 和计数组配置
} // 任务组对象统一先独立归一化，避免任务树递归里反复散落同样的空值和补默认值逻辑

const normalizeTaskTime = (taskTime: string) => taskTime.trim() // 任务创建时间统一裁剪空白，避免显示格式化和历史迁移时被前后空格干扰

const normalizeCounterValue = (counterValue: number | undefined, taskGroupInfo?: TodoTask['taskGroupInfo']) => {
  if (normalizeTaskGroupInfo(taskGroupInfo)?.groupType !== 'counter') return undefined // 非计数组任务不保留计数字段，避免普通任务文件被写入无意义数字
  return Number.isFinite(counterValue) ? counterValue : 0 // 计数组任务缺少数值时统一回填 0，保证新结构里字段稳定可读
} // 任务计数统一由任务组类型决定是否保留，避免普通组和计数组共用一套模糊字段口径

const getLatestCompletedTime = (tasks: TodoTask[]) => {
  const completedTimes = tasks.filter(task => task.finished).map(task => task.completedTime?.trim() || normalizeTaskTime(task.taskTime)).filter(Boolean)
  if (!completedTimes.length) return undefined
  return completedTimes.sort((leftTime, rightTime) => parseTodoTaskTimeToTime(rightTime) - parseTodoTaskTimeToTime(leftTime))[0]
} // 父任务完成时间统一取已完成子任务里最晚的那一个，保证每日完成统计能代表整组子任务真正收口的时间

const normalizeTaskStatusFromSubtasks = (task: TodoTask) => {
  const normalizedSubtasks = task.subtasks?.map(normalizeTodoTask) || [] // 父任务状态推导前先把全部子任务归一化，避免子任务脏数据把推导结果带偏
  if (!normalizedSubtasks.length) {
    const normalizedCompletedTime = task.finished ? task.completedTime?.trim() || normalizeTaskTime(task.taskTime) : undefined // 没有子任务的普通任务继续沿用自身完成状态，已完成但缺少时间时回填创建时间
    return { finished: task.finished, completedTime: normalizedCompletedTime, subtasks: normalizedSubtasks }
  }
  const finished = normalizedSubtasks.every(subtask => subtask.finished) // 只要存在一个未完成子任务，父任务就必须保持未完成，完成状态彻底由子任务决定
  const completedTime = finished ? getLatestCompletedTime(normalizedSubtasks) : undefined // 全部子任务完成后父任务才保留完成时间，并取最后完成的子任务时间作为父任务完成时间
  return { finished, completedTime, subtasks: normalizedSubtasks }
} // 父任务完成状态统一由子任务推导，避免界面勾选、历史搬运和持久化各自维护一套互相打架的 finished 规则

const normalizeCompletedTime = (task: TodoTask) => {
  if (!task.finished) return undefined // 未完成任务不保留完成时间，避免用户取消勾选后界面继续展示旧时间
  const normalizedCompletedTime = task.completedTime?.trim() || '' // 已完成任务优先复用真实完成时间，避免后续保存把有效时间抹掉
  if (normalizedCompletedTime) return normalizedCompletedTime
  return normalizeTaskTime(task.taskTime) // 历史已完成但缺少完成时间的数据统一回填创建时间，避免旧数据完成标签为空
} // 完成时间统一在主进程归一化阶段兜底，保证所有读写链路都拿到稳定字段

const normalizeTodoTask = (task: TodoTask): TodoTask => {
  const normalizedTaskStatus = normalizeTaskStatusFromSubtasks(task)
  const normalizedTaskGroupInfo = normalizeTaskGroupInfo(task.taskGroupInfo)
  return {
    finished: normalizedTaskStatus.finished,
    taskContext: task.taskContext,
    counterValue: normalizeCounterValue(task.counterValue, normalizedTaskGroupInfo),
    taskGroupInfo: normalizedTaskGroupInfo,
    taskTime: normalizeTaskTime(task.taskTime),
    completedTime: normalizedTaskStatus.subtasks.length ? normalizedTaskStatus.completedTime : normalizeCompletedTime(task),
    subtasks: normalizedTaskStatus.subtasks
  } // 所有读取到的任务在进入渲染层前统一规范成当前结构，降低页面对脏数据的处理复杂度并同步补齐计数组字段
}
const normalizeTodoTasks = (tasks: TodoTask[]) => tasks.map(normalizeTodoTask) // 每次读写前都统一跑一次归一化，确保磁盘上的任务结构始终保持一致

const createDateKeyFromDate = (date: Date) => `${date.getFullYear()}_${date.getMonth() + 1}_${date.getDate()}` // 主进程也统一使用 YYYY_M_D 作为每日任务文件日期键，避免跨进程各自拼接出不同格式

const createTodayDateKey = () => createDateKeyFromDate(new Date()) // 历史任务查询和移到今日都统一以主进程当前日期作为 today 基准

const parseDateKeyToTime = (dateKey: string) => {
  const matched = dateKey.match(/^(\d{4})_(\d{1,2})_(\d{1,2})$/) // 每日任务文件名固定来自 YYYY_M_D 形式，这里统一解析成可排序时间戳
  if (!matched) return Number.MAX_SAFE_INTEGER
  return new Date(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3])).getTime()
} // 来源日期排序统一走真实时间戳，避免字符串排序把 2026_10 排到 2026_2 前面

const parseTodoTaskTimeToTime = (taskTime: string) => {
  const normalizedTaskTime = taskTime.trim()
  const currentFormatMatched = normalizedTaskTime.match(/^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{2}):(\d{2})(?::(\d{2}))?$/) // 新格式统一解析成秒级时间戳，历史迁移后也继续走这一条主链路
  if (currentFormatMatched) return new Date(Number(currentFormatMatched[1]), Number(currentFormatMatched[2]) - 1, Number(currentFormatMatched[3]), Number(currentFormatMatched[4]), Number(currentFormatMatched[5]), Number(currentFormatMatched[6] || '0')).getTime()
  const legacyFormatMatched = normalizedTaskTime.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日(\d{2}):(\d{2})$/) // 残留旧格式继续兼容，避免历史脏数据导致排序直接失效
  if (legacyFormatMatched) return new Date(Number(legacyFormatMatched[1]), Number(legacyFormatMatched[2]) - 1, Number(legacyFormatMatched[3]), Number(legacyFormatMatched[4]), Number(legacyFormatMatched[5]), 0).getTime()
  return Number.MAX_SAFE_INTEGER
} // 历史未完成任务排序统一优先按任务创建时间升序，异常时间直接放到最后避免打断主流程

const compareHistoricalPendingTask = (leftTask: HistoricalPendingTaskItem, rightTask: HistoricalPendingTaskItem) => {
  const taskTimeDiff = parseTodoTaskTimeToTime(leftTask.task.taskTime) - parseTodoTaskTimeToTime(rightTask.task.taskTime)
  if (taskTimeDiff !== 0) return taskTimeDiff
  const sourceDateDiff = parseDateKeyToTime(leftTask.sourceDateKey) - parseDateKeyToTime(rightTask.sourceDateKey)
  if (sourceDateDiff !== 0) return sourceDateDiff
  return leftTask.sourceIndex - rightTask.sourceIndex
} // 创建时间相同的历史任务继续按来源文件日期和顶层索引稳定排序，避免列表刷新后顺序跳动

const createTaskGroupLookup = (taskGroups: TaskGroupEntity[]) => ({
  byId: new Map(taskGroups.map(taskGroup => [taskGroup.groupId, taskGroup]))
}) // 扫描任务文件时只按 groupId 建索引，主进程不再兼容旧格式的按组名兜底

const resolveTaskGroupReference = (taskGroupInfo: TodoTask['taskGroupInfo'], taskGroupLookup: ReturnType<typeof createTaskGroupLookup>) => {
  const normalizedTaskGroupInfo = normalizeTaskGroupInfo(taskGroupInfo)
  if (!normalizedTaskGroupInfo) return undefined
  if (normalizedTaskGroupInfo.groupId && taskGroupLookup.byId.has(normalizedTaskGroupInfo.groupId)) return taskGroupLookup.byId.get(normalizedTaskGroupInfo.groupId)
  return normalizedTaskGroupInfo
} // 任务文件同步时只按 groupId 对齐最新任务组，旧格式数据需要先直接修正本地 json

const syncTodoTaskGroupInfo = (task: TodoTask, taskGroupLookup: ReturnType<typeof createTaskGroupLookup>): TodoTask => {
  const normalizedTask = normalizeTodoTask(task)
  const resolvedTaskGroup = resolveTaskGroupReference(normalizedTask.taskGroupInfo, taskGroupLookup)
  return {
    ...normalizedTask,
    counterValue: normalizeCounterValue(normalizedTask.counterValue, resolvedTaskGroup),
    taskGroupInfo: resolvedTaskGroup ? {
      groupId: resolvedTaskGroup.groupId,
      taskGroup: resolvedTaskGroup.taskGroup,
      taskGroupColor: resolvedTaskGroup.taskGroupColor,
      groupType: resolvedTaskGroup.groupType,
      counterInitialValue: resolvedTaskGroup.counterInitialValue,
      counterUnit: resolvedTaskGroup.counterUnit
    } : undefined,
    subtasks: normalizedTask.subtasks?.map(subtask => syncTodoTaskGroupInfo(subtask, taskGroupLookup)) || []
  } // 每个任务在同步阶段都按最新任务组表刷新引用，保证改名、改色和计数组配置都能递归落到全部子任务
}

const walkTodoTasks = (tasks: TodoTask[], visit: (task: TodoTask) => void) => {
  tasks.forEach(task => {
    visit(task) // 遍历当前任务节点，便于统计当前文件里每个任务组的真实引用次数
    if (task.subtasks?.length) walkTodoTasks(task.subtasks, visit)
  })
} // 任务使用次数统计和任务组同步都需要递归走完整棵任务树，所以提成一个统一遍历工具

// 持久化数据的目录
export const getTodoStorageDir = async () => {
  const { storageDir } = await getTodoStorageLocation()
  // console.log(storageDir); // C:\Users\xi\AppData\Roaming\electron-app\todo-data
  await mkdir(storageDir, { recursive: true }) // 每次访问前确保目录存在，首次启动也能直接写入
  return storageDir
}
/** 获取指定日期的文件完整文件路径
 *
 * @param dateKey
 * return  = C:\Users\xi\AppData\Roaming\electron-app\todo-data\2026_5_1.json
 */
const getTodoFilePath = async (dateKey: string) => {
  const storageDir = await getTodoStorageDir()
  return path.join(storageDir, `${dateKey}.json`) // 每天一份 json 文件，文件名直接使用 YYYY_M_D 形式
}

const listTodoFilePaths = async () => {
  const storageDir = await getTodoStorageDir()
  const fileNames = await readdir(storageDir)
  return fileNames.filter(fileName => fileName.endsWith('.json') && fileName !== 'TaskGroup.json').map(fileName => path.join(storageDir, fileName))
} // 任务组引用同步和使用次数统计都需要扫描全部每日任务文件，因此统一收口到这里返回完整文件路径

const stripJsonTrailingCommas = (jsonText: string) => jsonText.replace(/,\s*([}\]])/g, '$1') // 每日任务文件如果因为异常中断留下尾逗号，这里统一做一次最小修复，避免整个任务组读取链被单个坏文件拖垮

const readAndRepairTodoTasksFromFile = async (filePath: string) => {
  const fileContent = await readFile(filePath, 'utf-8') // 每次读取每日任务文件时都统一走这一层，便于集中做 BOM 清洗和轻量损坏修复
  const normalizedFileContent = fileContent.replace(/^\uFEFF/, '').trim() // Windows 下偶发 BOM 或前后空白时先统一清洗，避免 JSON.parse 被无意义前缀直接打断
  if (!normalizedFileContent) throw new SyntaxError(`Todo file is empty: ${filePath}`) // 空文件继续交给上层决定是创建默认数据还是直接返回空，避免这里静默吞掉异常场景
  try {
    return JSON.parse(normalizedFileContent) as TodoTask[]
  }
  catch (error) {
    const repairedFileContent = stripJsonTrailingCommas(normalizedFileContent) // 当前已知坏文件是尾逗号导致的非法 JSON，这里先按最小范围尝试修复
    if (repairedFileContent === normalizedFileContent) throw error // 内容没有被修正时说明不是尾逗号问题，继续把原始异常抛给上层保留现场
    try {
      const repairedTasks = JSON.parse(repairedFileContent) as TodoTask[]
      await writeFile(filePath, JSON.stringify(repairedTasks, null, 2), 'utf-8') // 自动修复成功后立即回写成标准 JSON，避免后续每次读取都重复命中同一份坏文件
      notifyTodoDataChanged(`自动修复任务文件 JSON: ${path.basename(filePath)}`) // 自动修复同样属于真实数据文件变更，已配置 Git 同步后也应跟随写盘自动补推
      console.log(`[todo-storage] 已自动修复任务文件 JSON 尾逗号问题: ${filePath}`) // 自动修复后打印真实文件路径，便于用户在控制台核对这次修复命中了哪一份数据文件
      return repairedTasks
    }
    catch {
      throw error // 修复后的内容仍无法解析时继续抛出原始异常，避免把更复杂的损坏误伪装成已经处理成功
    }
  }
} // 每日任务文件读取统一先经过这里，保证轻量 JSON 损坏不会把任务组读取、历史扫描和使用次数统计整条链路一起打断

export const syncTodoTaskGroupReferences = async (taskGroups: TaskGroupEntity[]) => {
  const taskGroupLookup = createTaskGroupLookup(taskGroups)
  const todoFilePaths = await listTodoFilePaths()
  for (const filePath of todoFilePaths) {
    const normalizedTasks = normalizeTodoTasks(await readAndRepairTodoTasksFromFile(filePath))
    const syncedTasks = normalizedTasks.map(task => syncTodoTaskGroupInfo(task, taskGroupLookup))
    if (JSON.stringify(normalizedTasks) === JSON.stringify(syncedTasks)) continue // 文件内容没有实际变化时直接跳过写盘，避免无意义地刷磁盘和日志
    await writeFile(filePath, JSON.stringify(syncedTasks, null, 2), 'utf-8')
    notifyTodoDataChanged(`同步任务组引用到任务文件: ${path.basename(filePath)}`) // 任务组改名或改色会改写历史任务文件，已配置远程同步时也应把这类改动一并推上去
    console.log(`[todo-storage] 已同步任务组引用到任务文件: ${filePath}`) // 任务组改名或改色后打印真实文件路径，便于用户在控制台核对同步范围
  }
} // 任务组变更后统一刷新全部历史任务里的组快照，避免主界面后续保存时又把旧名字和旧颜色写回磁盘

export const countTaskGroupUsage = async (taskGroups: TaskGroupEntity[]) => {
  const taskGroupLookup = createTaskGroupLookup(taskGroups)
  const usageCountMap = Object.fromEntries(taskGroups.map(taskGroup => [taskGroup.groupId, 0])) as Record<string, number>
  const todoFilePaths = await listTodoFilePaths()
  for (const filePath of todoFilePaths) {
    const normalizedTasks = normalizeTodoTasks(await readAndRepairTodoTasksFromFile(filePath))
    walkTodoTasks(normalizedTasks, task => {
      const resolvedTaskGroup = resolveTaskGroupReference(task.taskGroupInfo, taskGroupLookup)
      if (!resolvedTaskGroup || !(resolvedTaskGroup.groupId in usageCountMap)) return
      usageCountMap[resolvedTaskGroup.groupId] += 1 // 每命中一个任务节点就累计一次使用次数，保证父任务和子任务都计入删除校验
    })
  }
  return usageCountMap
} // 删除按钮显示和主进程删除校验都统一依赖这份动态统计，避免把使用次数做成难维护的持久化字段

// =================== 持久化数据的增删改查 ==================================
export const readTodoTasksByDate = async (dateKey: string) => {
  const filePath = await getTodoFilePath(dateKey)
  try {
    const parsedTasks = await readAndRepairTodoTasksFromFile(filePath) // 已存在文件时统一走带自动修复的读取入口，避免单个坏文件直接阻断当天任务加载
    const normalizedTasks = normalizeTodoTasks(parsedTasks)
    if (JSON.stringify(parsedTasks) !== JSON.stringify(normalizedTasks)) {
      await writeFile(filePath, JSON.stringify(normalizedTasks, null, 2), 'utf-8') // 每日任务文件首次命中新结构时立即落盘迁移，确保 AppData 下现有 json 真实升级完成
      notifyTodoDataChanged(`迁移任务文件结构: ${path.basename(filePath)}`) // 旧任务文件被读取时如果触发结构迁移，也要视为真实数据写盘动作纳入自动同步范围
      console.log(`[todo-storage] 已迁移任务文件到计数组结构: ${filePath}, 当前任务数: ${normalizedTasks.length}`)
    }
    console.log(`[todo-storage] 已读取任务文件: ${filePath}`) // 主进程打印真实读取路径，便于确认当前页面读取的是哪一天的 json 文件
    return normalizedTasks
  }
  catch {
    const initialTasks = createInitialTodoTasks()
    await writeFile(filePath, JSON.stringify(initialTasks, null, 2), 'utf-8') // 当天文件不存在时直接创建首份 json，确保首次启动后本地真实能看到文件
    notifyTodoDataChanged(`创建默认任务文件: ${path.basename(filePath)}`) // 首次创建当天文件同样会改变数据目录内容，已配置远程同步后应立即跟随 push
    console.log(`[todo-storage] 已创建默认任务文件: ${filePath}`) // 首次启动建档时明确打印落盘位置，方便用户直接去本地查看
    return initialTasks
  }
}

const readExistingTodoTasksByDate = async (dateKey: string) => {
  const filePath = await getTodoFilePath(dateKey)
  try {
    const parsedTasks = await readAndRepairTodoTasksFromFile(filePath) // 历史任务搬运前也统一走自动修复读取入口，避免坏掉的源文件让“移到今日”直接失效
    const normalizedTasks = normalizeTodoTasks(parsedTasks)
    if (JSON.stringify(parsedTasks) !== JSON.stringify(normalizedTasks)) {
      await writeFile(filePath, JSON.stringify(normalizedTasks, null, 2), 'utf-8') // 历史任务搬运前也先升级旧文件，避免后续再把旧结构带回今天文件
      notifyTodoDataChanged(`迁移历史任务文件结构: ${path.basename(filePath)}`) // 历史文件读取阶段如果触发结构修正，也要纳入数据目录自动同步链路避免远程长期保留旧结构
      console.log(`[todo-storage] 已迁移历史任务文件到计数组结构: ${filePath}, 当前任务数: ${normalizedTasks.length}`)
    }
    return normalizedTasks
  }
  catch {
    return null // 源文件不存在时直接返回空结果，让上层明确告诉用户列表已经失效而不是悄悄补一份空文件
  }
}

export const saveTodoTasksByDate = async (dateKey: string, tasks: TodoTask[]) => {
  const filePath = await getTodoFilePath(dateKey)
  const normalizedTasks = normalizeTodoTasks(tasks)
  await writeFile(filePath, JSON.stringify(normalizedTasks, null, 2), 'utf-8') // 写入时保留缩进，方便后续直接查看每日任务文件
  notifyTodoDataChanged(`写入任务文件: ${path.basename(filePath)}`) // 每次任务树持久化落盘后都统一通知同步服务，保证已配置远程时自动 push 能完整覆盖日常增删改查
  console.log(`[todo-storage] 已写入任务文件: ${filePath}, 当前任务数: ${tasks.length}`) // 每次保存都打印真实文件路径和任务数量，便于实时确认写盘结果
  return filePath
}

export const deleteTodoTasksByDate = async (dateKey: string) => {
  const filePath = await getTodoFilePath(dateKey)
  await rm(filePath, { force: true }) // 删除当天文件时允许目标不存在，避免额外抛错
  notifyTodoDataChanged(`删除任务文件: ${path.basename(filePath)}`) // 删除每日任务文件也属于数据目录变更，已配置自动同步后同样需要补推到远程仓库
  console.log(`[todo-storage] 已删除任务文件: ${filePath}`) // 删除历史文件后打印真实路径，便于后续排查清理动作
}

export const listTodoDateFiles = async () => {
  const storageDir = await getTodoStorageDir()
  const fileNames = await readdir(storageDir) // 直接列出目录下全部每日任务文件，供渲染进程按需查询
  console.log(`[todo-storage] 已列出任务目录: ${storageDir}, 文件数: ${fileNames.length}`) // 查询历史文件列表时同步打印目录信息，便于核对持久化目录状态
  return fileNames.filter(fileName => fileName.endsWith('.json') && fileName !== 'TaskGroup.json').sort()
}

export const listHistoricalPendingTasks = async () => {
  const todayDateKey = createTodayDateKey()
  const historicalPendingTasks: HistoricalPendingTaskItem[] = []
  const dateFiles = await listTodoDateFiles()
  for (const dateFile of dateFiles) {
    const sourceDateKey = dateFile.replace(/\.json$/, '') // 每日任务文件名统一去掉后缀得到来源日期键，避免页面层再次自己拆文件名
    if (sourceDateKey === todayDateKey) continue // 历史未完成列表明确排除今天文件，避免“移到今日”按钮出现在今日任务上
    const sourceTasks = await readTodoTasksByDate(sourceDateKey)
    sourceTasks.forEach((task, sourceIndex) => {
      const pendingSubtasks = task.subtasks?.filter(subtask => !subtask.finished) || [] // 历史未完成任务列表只保留主任务下尚未完成的子任务，已完成子任务继续留在历史文件里不展示
      if (!task.subtasks?.length && task.finished) return // 没有子任务的普通任务沿用自身完成状态，已完成时不进入历史未完成列表
      if (task.subtasks?.length && !pendingSubtasks.length) return // 带子任务的主任务只有在仍有未完成子任务时才进入历史未完成列表，避免全部完成后继续出现在延期区
      if (task.subtasks?.length) historicalPendingTasks.push({ sourceDateKey, sourceIndex, task, pendingSubtasks })
      else historicalPendingTasks.push({ sourceDateKey, sourceIndex, task })
    })
  }
  const sortedHistoricalPendingTasks = historicalPendingTasks.sort(compareHistoricalPendingTask)
  console.log('[todo-storage] 已整理历史未完成任务列表, 当前任务数:', sortedHistoricalPendingTasks.length) // 历史未完成任务加载完成后打印总数，便于用户在控制台确认扫描结果
  return sortedHistoricalPendingTasks
}

const createSplitTaskSnapshot = (sourceTask: TodoTask, subtasks: TodoTask[], finished: boolean): TodoTask => ({
  finished,
  taskContext: sourceTask.taskContext,
  counterValue: sourceTask.counterValue,
  taskGroupInfo: sourceTask.taskGroupInfo ? { ...sourceTask.taskGroupInfo } : undefined,
  taskTime: sourceTask.taskTime,
  completedTime: finished ? getLatestCompletedTime(subtasks) : undefined,
  subtasks: subtasks.map(subtask => normalizeTodoTask(subtask))
}) // 带子任务的主任务移到今日时统一按同一份主任务快照拆成 old/today 两棵树，保证名称、分组、计数值和创建时间始终一致

export const moveHistoricalTaskToToday = async (sourceDateKey: string, sourceIndex: number) => {
  const todayDateKey = createTodayDateKey()
  if (sourceDateKey === todayDateKey) return { moved: false, message: '今日任务无需再次移到今日' } // 今天文件里的任务直接拦截，避免重复移动同一份数据
  const sourceTasks = await readExistingTodoTasksByDate(sourceDateKey)
  if (!sourceTasks) return { moved: false, message: '原任务文件不存在，列表已为你刷新' } // 来源文件被其它操作删掉时直接返回失败，避免主进程自动重建一份空文件
  const sourceTask = sourceTasks[sourceIndex]
  if (!sourceTask) return { moved: false, message: '原任务不存在，列表已为你刷新' } // 用户点击前任务已被其它操作删掉时直接返回失败，避免继续写错文件
  const targetTasks = await readTodoTasksByDate(todayDateKey)
  if (!sourceTask.subtasks?.length) {
    if (sourceTask.finished) return { moved: false, message: '已完成任务不能移到今日' } // 没有子任务的普通任务仍然只允许把未完成任务移到今日，避免已完成记录被误搬走
    const movedTask = normalizeTodoTask(sourceTask)
    sourceTasks.splice(sourceIndex, 1) // 普通任务沿用原来的整条搬运逻辑，直接从旧文件删掉并整体追加到今日文件末尾
    targetTasks.push(movedTask)
  }
  else {
    const completedSubtasks = sourceTask.subtasks.filter(subtask => subtask.finished) // 带子任务的主任务搬运时，旧文件只保留已经完成的子任务，方便后续日报和周报继续统计历史完成项
    const pendingSubtasks = sourceTask.subtasks.filter(subtask => !subtask.finished) // 今日文件只保留尚未完成的子任务，保证延期到今天后只继续处理真正还没做完的部分
    if (!pendingSubtasks.length) return { moved: false, message: '该主任务的子任务已全部完成' } // 所有子任务都完成时不再允许移到今日，避免把纯完成记录拆到今天文件里
    if (completedSubtasks.length) sourceTasks[sourceIndex] = createSplitTaskSnapshot(sourceTask, completedSubtasks, true) // 旧文件仍有已完成子任务时保留一份已完成主任务，方便按天追溯当天真实做完的部分
    else sourceTasks.splice(sourceIndex, 1) // 没有任何已完成子任务时旧文件直接删掉整条主任务，避免保留一个空主任务壳
    targetTasks.push(createSplitTaskSnapshot(sourceTask, pendingSubtasks, false)) // 今日文件只追加主任务和未完成子任务，主任务完成状态强制保持未完成
  }
  await saveTodoTasksByDate(sourceDateKey, sourceTasks)
  await saveTodoTasksByDate(todayDateKey, targetTasks)
  console.log('[todo-storage] 已将历史任务移到今日:', sourceDateKey, '=>', todayDateKey, '索引:', sourceIndex, '任务:', sourceTask.taskContext) // 跨文件搬运成功后打印来源、目标和任务名，便于用户在控制台核对真实写盘动作
  return { moved: true, message: '已移到今日' }
}
