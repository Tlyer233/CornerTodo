import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { notifyTodoDataChanged } from './TodoDataChangeHook'
import { countTaskGroupUsage, getTodoStorageDir, syncTodoTaskGroupReferences } from './TodoStorage'

interface TaskGroupEntity {
  groupId: string
  taskGroup: string
  taskGroupColor: string
  groupType: 'normal' | 'counter'
  counterInitialValue: number
  counterUnit: string
  usageCount?: number // 它表示这个分组当前被多少个任务引用/使用过，用来做删除校验和删除按钮显示 
  // usageCount 是运行时附加字段，不会落盘到 TaskGroup.json ，
} // 主进程单独维护任务组完整结构，并在读取时附带动态使用次数供删除按钮和删除校验共用

const TASK_GROUP_FILE_NAME = 'TaskGroup.json' // 任务组配置固定写入这个文件名，和用户当前本地文件保持一致

const getTaskGroupFilePath = async () => {
  const storageDir = await getTodoStorageDir()
  return path.join(storageDir, TASK_GROUP_FILE_NAME) // 任务组文件固定映射到 todo-data/TaskGroup.json，便于和用户当前文件直接对上
}

const createTaskGroupId = () => randomUUID() // 每个任务组都生成稳定主键，后续改名和统计历史使用次数都统一基于这个主键处理

const normalizeCounterInitialValue = (counterInitialValue?: number) => Number.isFinite(counterInitialValue) ? Number(counterInitialValue) : 0 // 计数组累计基线值统一归一成有限数字，旧数据缺失时直接回退到 0

const normalizeCounterUnit = (counterUnit?: string) => (counterUnit || '').trim() // 计数单位统一裁剪空白，旧任务组还没有这个字段时直接补空字符串避免迁移阶段抛错

const stripTaskGroupRuntimeFields = (taskGroup: TaskGroupEntity): Omit<TaskGroupEntity, 'usageCount'> => ({
  groupId: taskGroup.groupId,
  taskGroup: taskGroup.taskGroup,
  taskGroupColor: taskGroup.taskGroupColor,
  groupType: taskGroup.groupType,
  counterInitialValue: taskGroup.counterInitialValue,
  counterUnit: taskGroup.counterUnit
}) // 持久化前只保留真正需要落盘的基础字段，避免 usageCount 这类派生数据被写进固定文件

const normalizeTaskGroupEntity = (taskGroup: TaskGroupEntity): TaskGroupEntity => ({
  groupId: taskGroup.groupId.trim(),
  taskGroup: taskGroup.taskGroup.trim(),
  taskGroupColor: taskGroup.taskGroupColor,
  groupType: taskGroup.groupType === 'counter' ? 'counter' : 'normal',
  counterInitialValue: normalizeCounterInitialValue(taskGroup.counterInitialValue),
  counterUnit: normalizeCounterUnit(taskGroup.counterUnit)
}) // 统一裁剪任务组主键和组名前后空格，并补齐计数组字段，保证主进程始终只处理当前新结构

const sortTaskGroups = (taskGroups: TaskGroupEntity[]) => [...taskGroups].sort((left, right) => {
  const leftGroupTypeOrder = left.groupType === 'counter' ? 1 : 0 // 普通组固定排在前面，计数组统一压到最后，避免界面和 json 排序每次波动
  const rightGroupTypeOrder = right.groupType === 'counter' ? 1 : 0 // 同类型再按组名排序，保证用户打开浮层和直接看文件时顺序一致
  if (leftGroupTypeOrder !== rightGroupTypeOrder) return leftGroupTypeOrder - rightGroupTypeOrder
  return left.taskGroup.localeCompare(right.taskGroup, 'zh-CN')
}) // 每次读写任务组都走同一份排序规则，保证普通组始终在前、计数组始终在后

const persistTaskGroups = async (taskGroups: TaskGroupEntity[]) => {
  const filePath = await getTaskGroupFilePath()
  const normalizedTaskGroups = sortTaskGroups(taskGroups.map(normalizeTaskGroupEntity).filter(taskGroup => taskGroup.taskGroup).map(stripTaskGroupRuntimeFields)) // 保存整份列表前统一规范化并过滤空组名，避免写入无意义脏数据和派生字段
  await writeFile(filePath, JSON.stringify(normalizedTaskGroups, null, 2), 'utf-8') // 任务组文件统一只落最小基础字段，后续使用次数在读取阶段动态统计
  notifyTodoDataChanged(`写入任务组文件: ${path.basename(filePath)}`) // TaskGroup.json 同样属于当前数据目录的一部分，更新后应与每日任务文件一起进入自动同步范围
  console.log(`[task-group-storage] 已写入任务组文件: ${filePath}, 当前任务组数: ${normalizedTaskGroups.length}`) // 每次保存后打印真实路径和数量，方便追踪任务组持久化是否立即生效
  return normalizedTaskGroups
} // 任务组底层写盘单独收口，避免读写和统计逻辑反复互相调用导致递归

const readStoredTaskGroups = async () => {
  const filePath = await getTaskGroupFilePath()
  try {
    const fileContent = await readFile(filePath, 'utf-8') // 用户已创建 TaskGroup.json 时直接读取当前配置，不额外覆盖原文件
    const normalizedFileContent = fileContent.replace(/^\uFEFF/, '').trim() // Windows 下偶发 BOM 或临时空白内容时先做轻量清洗，避免 JSON.parse 被无意义前缀直接打断
    if (!normalizedFileContent) {
      await writeFile(filePath, '[]', 'utf-8') // 任务组文件如果意外变成空文本，则立即回填空数组，避免读取阶段持续抛 Unexpected end of JSON input
      notifyTodoDataChanged(`回填空任务组文件: ${path.basename(filePath)}`) // 空文件自动修复后也要通知同步服务，避免远程仓库长期保留损坏版本
      console.log(`[task-group-storage] 检测到空任务组文件，已回填为空数组: ${filePath}`)
      return []
    }
    const taskGroups = JSON.parse(normalizedFileContent) as TaskGroupEntity[]
    const normalizedTaskGroups = taskGroups.map(normalizeTaskGroupEntity)
    if (JSON.stringify(taskGroups) !== JSON.stringify(normalizedTaskGroups)) {
      await writeFile(filePath, JSON.stringify(sortTaskGroups(normalizedTaskGroups.map(stripTaskGroupRuntimeFields)), null, 2), 'utf-8') // 旧结构任务组在首次读取时立即升级到新结构，确保固定文件本身就被迁移到正式契约
      notifyTodoDataChanged(`迁移任务组文件结构: ${path.basename(filePath)}`) // 旧任务组结构被修正后同样属于真实文件改动，已配置远程同步时应立即补推
      console.log(`[task-group-storage] 已迁移任务组文件到计数组结构: ${filePath}, 当前任务组数: ${normalizedTaskGroups.length}`)
    }
    const sortedTaskGroups = sortTaskGroups(normalizedTaskGroups) // 读取阶段也统一排序，避免旧文件或外部改动导致渲染层拿到未排序列表
    console.log(`[task-group-storage] 已读取任务组文件: ${filePath}, 当前任务组数: ${sortedTaskGroups.length}`) // 每次读取都打印真实路径和任务组数量，方便控制台实时核对
    return sortedTaskGroups
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error // 只有文件不存在时才允许创建空文件，旧结构迁移报错或非法 JSON 都必须保留现场避免把原文件直接抹成空数组
    await writeFile(filePath, '[]', 'utf-8') // 固定文件不存在时补一份空数组，保证后续 CRUD 始终基于同一个文件运行
    notifyTodoDataChanged(`创建任务组文件: ${path.basename(filePath)}`) // 首次创建 TaskGroup.json 后立即通知同步服务，保证远程仓库也能同步拿到基础文件
    console.log(`[task-group-storage] 已创建任务组文件: ${filePath}`) // 首次补文件时明确打印落盘位置，方便用户直接查看本地文件
    return []
  }
} // 读取固定文件时只负责拿到最小基础结构，动态使用次数和任务引用同步统一交给上层组合

const buildTaskGroupsWithUsage = async (taskGroups: TaskGroupEntity[]) => {
  await syncTodoTaskGroupReferences(taskGroups) // 每次输出任务组给界面前都先同步历史任务里的 groupId、组名和颜色，避免主窗口后续把旧快照再写回磁盘
  const usageCountMap = await countTaskGroupUsage(taskGroups)
  return taskGroups.map(taskGroup => ({ ...taskGroup, usageCount: usageCountMap[taskGroup.groupId] || 0 })) // usageCount 只在读取结果里动态附加，固定文件继续保持最小字段
} // 任务组读取结果统一在这里附加动态使用次数，供删除按钮显隐和主进程删除校验复用同一份数据源

// =================== 持久化数据的增删改查 ==================================
export const readTaskGroups = async () => {
  return buildTaskGroupsWithUsage(await readStoredTaskGroups()) // 读取任务组时统一附带动态使用次数，供渲染层直接决定哪些组允许显示删除按钮
}

export const saveTaskGroups = async (taskGroups: TaskGroupEntity[]) => {
  const savedTaskGroups = await persistTaskGroups(taskGroups)
  return buildTaskGroupsWithUsage(savedTaskGroups) // 整份保存后立即同步历史任务引用并返回最新使用次数，保证页面拿到的仍是完整视图数据
}

export const createTaskGroup = async (taskGroup: TaskGroupEntity) => {
  const normalizedTaskGroup = normalizeTaskGroupEntity({ ...taskGroup, groupId: taskGroup.groupId.trim() || createTaskGroupId() })
  const taskGroups = await readStoredTaskGroups()
  if (!normalizedTaskGroup.taskGroup) return buildTaskGroupsWithUsage(taskGroups) // 空组名不创建新配置，避免把“未分组”这种临时状态写进固定任务组文件
  if (taskGroups.some(item => item.taskGroup === normalizedTaskGroup.taskGroup)) return buildTaskGroupsWithUsage(taskGroups) // 已存在同名任务组时直接复用，避免重复写入同一份颜色配置
  const savedTaskGroups = await persistTaskGroups([...taskGroups, normalizedTaskGroup])
  return buildTaskGroupsWithUsage(savedTaskGroups)
}

export const updateTaskGroup = async (sourceGroupId: string, taskGroup: TaskGroupEntity) => {
  const normalizedSourceGroupId = sourceGroupId.trim()
  let normalizedTaskGroup = normalizeTaskGroupEntity({ ...taskGroup, groupId: taskGroup.groupId.trim() || normalizedSourceGroupId })
  const taskGroups = await readStoredTaskGroups()
  const taskGroupIndex = taskGroups.findIndex(item => item.groupId === normalizedSourceGroupId)
  if (taskGroupIndex === -1) return buildTaskGroupsWithUsage(taskGroups) // 更新目标不存在时直接返回当前列表，避免误把改名操作退化成一条无来源的新任务组
  if (taskGroups.some(item => item.groupId !== normalizedSourceGroupId && item.taskGroup === normalizedTaskGroup.taskGroup)) return buildTaskGroupsWithUsage(taskGroups) // 改名目标与其它现有组名冲突时直接返回当前列表，避免写出重复名字
  const currentTaskGroup = taskGroups[taskGroupIndex]
  if (currentTaskGroup.groupType !== normalizedTaskGroup.groupType) {
    normalizedTaskGroup = currentTaskGroup.groupType === 'counter'
      ? { ...normalizedTaskGroup, groupType: 'counter', counterInitialValue: normalizedTaskGroup.counterInitialValue, counterUnit: normalizedTaskGroup.counterUnit }
      : { ...normalizedTaskGroup, groupType: 'normal', counterInitialValue: 0, counterUnit: '' } // 既有任务组类型一旦创建后就固定不变，避免普通组和计数组互相切换后打乱累计统计口径
    console.log(`[task-group-storage] 已拦截任务组类型切换: ${currentTaskGroup.groupId} ${currentTaskGroup.taskGroup} ${currentTaskGroup.groupType} -> ${normalizedTaskGroup.groupType}`)
  }
  const nextTaskGroups = [...taskGroups]
  nextTaskGroups[taskGroupIndex] = normalizedTaskGroup
  const savedTaskGroups = await persistTaskGroups(nextTaskGroups)
  return buildTaskGroupsWithUsage(savedTaskGroups)
}

export const deleteTaskGroup = async (groupId: string) => {
  const normalizedGroupId = groupId.trim()
  const taskGroups = await readStoredTaskGroups()
  const nextTaskGroups = taskGroups.filter(item => item.groupId !== normalizedGroupId) // 删除动作统一按 groupId 过滤，避免改名后再靠组名定位产生误删
  const savedTaskGroups = await persistTaskGroups(nextTaskGroups)
  return buildTaskGroupsWithUsage(savedTaskGroups)
}
