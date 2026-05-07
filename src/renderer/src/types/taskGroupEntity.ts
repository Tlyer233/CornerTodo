export type TaskGroupType = 'normal' | 'counter' // 任务组类型统一只保留普通组和计数组两种，避免后续界面和持久化再出现多套口径

export interface TaskGroupEntity {
  groupId: string
  taskGroup: string
  taskGroupColor: string
  groupType: TaskGroupType
  counterInitialValue: number
  counterUnit: string
  usageCount?: number
} // 任务组实体在原有主键、组名和颜色之外，继续补齐组类型、累计基线值和计数单位，读取阶段再附带动态使用次数供删除按钮显隐判断复用

const normalizeCounterInitialValue = (counterInitialValue: number) => Number.isFinite(counterInitialValue) ? counterInitialValue : 0 // 任务组累计基线值统一按有限数字落盘，旧数据或非法输入都回退成 0

const normalizeCounterUnit = (counterUnit: string) => counterUnit.trim() // 计数单位统一裁掉前后空格，避免“km”和“ km ”被写成两种口径

const normalizeTaskGroupEntity = (taskGroup: TaskGroupEntity): TaskGroupEntity => ({
  groupId: taskGroup.groupId.trim(),
  taskGroup: taskGroup.taskGroup.trim(),
  taskGroupColor: taskGroup.taskGroupColor,
  groupType: taskGroup.groupType === 'counter' ? 'counter' : 'normal',
  counterInitialValue: normalizeCounterInitialValue(taskGroup.counterInitialValue),
  counterUnit: normalizeCounterUnit(taskGroup.counterUnit)
}) // 渲染进程发起持久化前统一规范任务组新结构，避免计数组字段以空值或非法数字落盘

export const readTaskGroups = () => window.api.readTaskGroups() // 读取固定 TaskGroup.json 中的全部任务组配置

export const saveTaskGroups = (taskGroups: TaskGroupEntity[]) => window.api.saveTaskGroups(taskGroups.map(normalizeTaskGroupEntity)) // 直接保存整份任务组配置，供后续页面做集中维护

export const createTaskGroup = (taskGroup: TaskGroupEntity) => window.api.createTaskGroup(normalizeTaskGroupEntity(taskGroup)) // 新建任务组时立即写入固定 TaskGroup.json，并返回最新任务组列表

export const updateTaskGroup = (sourceGroupId: string, taskGroup: TaskGroupEntity) => window.api.updateTaskGroup(sourceGroupId.trim(), normalizeTaskGroupEntity(taskGroup)) // 更新任务组时统一以 groupId 定位，避免改名后再靠组名匹配产生歧义

export const deleteTaskGroup = (groupId: string) => window.api.deleteTaskGroup(groupId.trim()) // 删除任务组时统一按 groupId 定位，避免改名后误删同名或旧名任务组
