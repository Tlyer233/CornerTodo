<script setup lang="ts">
import { onMounted, ref } from 'vue'

interface FeishuSectionItem {
  guid: string
  name: string
  is_default: boolean
  [key: string]: unknown
} // 飞书分组项，保留原始扩展字段

interface FeishuSectionTaskItem {
  guid: string
  summary?: string
  completed_at?: string
  [key: string]: unknown
} // 分组任务项，保留原始扩展字段

interface FeishuSubtaskItem {
  guid: string
  summary?: string
  completed_at?: string
  [key: string]: unknown
} // 子任务项，保留原始扩展字段

interface SectionTableRow {
  section: FeishuSectionItem
  tasks: SectionTableTaskRow[]
  tasksLoaded: boolean
  tasksLoading: boolean
} // 分组行聚合分组自身数据和其下任务列表，控制展开时的加载状态

interface SectionTableTaskRow {
  task: FeishuSectionTaskItem
  subtasks: FeishuSubtaskItem[]
  subtasksLoaded: boolean
  subtasksLoading: boolean
} // 任务行聚合任务自身数据和其下子任务列表，控制展开时的加载状态

const feishuAuthStatus = ref<{ hasAppConfig: boolean; isAccessTokenValid: boolean; isManualAuthRequired: boolean; message: string }>({ hasAppConfig: false, isAccessTokenValid: false, isManualAuthRequired: false, message: '尚未检查飞书认证状态' }) // 测试面板本地缓存飞书认证快照
const isAuthorized = ref(false) // 是否已完成飞书认证，控制表格区和未授权提示的显示切换
const isLoading = ref(false) // 整表数据加载中标记
const sectionRows = ref<SectionTableRow[]>([]) // 全部分组行数据
const expandedSectionRows = ref<Set<string>>(new Set()) // 记录当前展开的分组 guid，用于惰性加载任务
const expandedTaskRows = ref<Set<string>>(new Set()) // 记录当前展开的任务 guid，用于惰性加载子任务
const statusMessage = ref('') // 当前状态提示文案

const sectionColumns = ref<string[]>(['name', 'guid', 'is_default']) // 分组表格默认列
const taskColumns = ref<string[]>(['summary', 'guid', 'completed_at']) // 任务表格默认列
const subtaskColumns = ref<string[]>(['summary', 'guid', 'completed_at']) // 子任务表格默认列

const extractAllKeys = (item: Record<string, unknown>): string[] => Object.keys(item).filter(key => key !== 'tasks' && key !== 'subtasks') // 从对象中提取所有 key 用于动态列生成

const formatCellValue = (value: unknown): string => {
  if (value === null || value === undefined) return '-' // 空值统一显示横线
  if (typeof value === 'boolean') return value ? '是' : '否' // 布尔值转中文
  if (typeof value === 'object') return JSON.stringify(value) // 对象转 JSON 字符串缩略展示
  return String(value) // 其它类型直接转字符串
} // 表格单元格值统一格式化，避免直接展示 [object Object]

const loadFeishuAuthStatus = async () => {
  const status = await window.api.getFeishuAuthStatus() // 从主进程获取飞书认证最新状态快照
  feishuAuthStatus.value = status
  isAuthorized.value = status.hasAppConfig && status.isAccessTokenValid && !status.isManualAuthRequired // 有配置、token 有效且不需要人工重授权才算已认证
  statusMessage.value = status.message
  console.log('[test-panel] 飞书认证状态:', status) // 打印完整状态到控制台便于排查
} // 初始化时读取飞书认证状态，决定显示表格还是未授权提示

const loadSectionTasks = async (row: SectionTableRow) => {
  if (row.tasksLoaded || row.tasksLoading) return // 已加载或加载中时跳过，避免重复请求
  row.tasksLoading = true
  console.log('[test-panel] 开始加载分组任务:', row.section.guid, row.section.name) // 记录开始加载
  const result = await window.api.listFeishuSectionTasks(row.section.guid) // 调用主进程查询指定分组的全部任务
  if (result.success && result.tasks) {
    row.tasks = result.tasks.map(task => ({ task, subtasks: [], subtasksLoaded: false, subtasksLoading: false })) // 将原始任务数组转为内层表格行结构
    const firstTask = result.tasks[0] // 用第一条任务动态推导列
    if (firstTask) taskColumns.value = extractAllKeys(firstTask as Record<string, unknown>) // 动态生成任务列
  }
  row.tasksLoaded = true
  row.tasksLoading = false
  console.log('[test-panel] 分组任务加载完成:', row.section.guid, result.message) // 打印加载结果
} // 惰性加载分组下的任务数据，仅在用户展开分组时触发

const loadTaskSubtasks = async (taskRow: SectionTableTaskRow) => {
  if (taskRow.subtasksLoaded || taskRow.subtasksLoading) return // 已加载或加载中时跳过
  taskRow.subtasksLoading = true
  console.log('[test-panel] 开始加载子任务:', taskRow.task.guid) // 记录开始加载
  const result = await window.api.listFeishuTaskSubtasks(taskRow.task.guid) // 调用主进程查询指定主任务的子任务
  if (result.success && result.subtasks) {
    taskRow.subtasks = result.subtasks // 直接赋值子任务数组
    const firstSubtask = result.subtasks[0] // 用第一条子任务动态推导列
    if (firstSubtask) subtaskColumns.value = extractAllKeys(firstSubtask as Record<string, unknown>) // 动态生成子任务列
  }
  taskRow.subtasksLoaded = true
  taskRow.subtasksLoading = false
  console.log('[test-panel] 子任务加载完成:', taskRow.task.guid, result.message) // 打印加载结果
} // 惰性加载主任务下的子任务，仅在用户展开任务时触发

const handleSectionExpand = (row: SectionTableRow, expandedRows: SectionTableRow[]) => {
  const isExpanded = expandedRows.some(r => r.section.guid === row.section.guid) // 判断当前行是否在展开集合中
  if (isExpanded) {
    expandedSectionRows.value.add(row.section.guid) // 记录展开状态
    void loadSectionTasks(row) // 展开时惰性加载任务
  } else {
    expandedSectionRows.value.delete(row.section.guid) // 移除展开状态
  }
} // 分组展开/折叠时统一处理，展开时触发惰性任务加载

const handleTaskExpand = (taskRow: SectionTableTaskRow, expandedRows: SectionTableTaskRow[]) => {
  const isExpanded = expandedRows.some(r => r.task.guid === taskRow.task.guid) // 判断当前行是否在展开集合中
  if (isExpanded) {
    expandedTaskRows.value.add(taskRow.task.guid) // 记录展开状态，expandedTaskRows 是外层 ref，不再被参数遮蔽
    void loadTaskSubtasks(taskRow) // 展开时惰性加载子任务
  } else {
    expandedTaskRows.value.delete(taskRow.task.guid) // 移除展开状态
  }
} // 任务展开/折叠时统一处理，展开时触发惰性子任务加载

const refreshAllData = async () => {
  isLoading.value = true
  statusMessage.value = '正在加载飞书数据...'
  sectionRows.value = []
  expandedSectionRows.value.clear()
  expandedTaskRows.value.clear()
  console.log('[test-panel] 开始刷新全部飞书数据') // 记录刷新开始

  await loadFeishuAuthStatus() // 每次刷新前先确认认证状态
  if (!isAuthorized.value) {
    isLoading.value = false
    statusMessage.value = feishuAuthStatus.value.message || '当前飞书未认证，请前往主窗口完成飞书认证'
    console.log('[test-panel] 飞书未认证，停止刷新') // 未认证时打印日志并提前返回
    return
  }

  const sectionsResult = await window.api.listFeishuSections() // 查询 my_tasks 下所有分组
  if (!sectionsResult.success) {
    statusMessage.value = sectionsResult.message
    isLoading.value = false
    console.log('[test-panel] 查询分组失败:', sectionsResult.message) // 分组查询失败时打印错误
    return
  }
  const sections = sectionsResult.sections || []
  sectionRows.value = sections.map(section => ({ section, tasks: [], tasksLoaded: false, tasksLoading: false })) // 转为表格行结构
  const firstSection = sections[0] // 用第一个分组推导列
  if (firstSection) sectionColumns.value = extractAllKeys(firstSection as Record<string, unknown>) // 动态生成分组列

  statusMessage.value = `已加载 ${sections.length} 个飞书分组，点击展开查看任务`
  isLoading.value = false
  console.log('[test-panel] 飞书数据刷新完成, 分组数:', sections.length) // 打印刷新结果
} // 刷新按钮统一入口，先校验认证状态再查询分组，展开时惰性加载任务和子任务

onMounted(() => {
  void loadFeishuAuthStatus() // 页面挂载时先读取认证状态
  console.log('[test-panel] 测试面板已挂载') // 挂载日志
}) // 页面初始化时读取飞书认证状态决定初始界面
</script>

<template>
  <!-- 测试面板：展示飞书分组/任务/子任务三层嵌套表格 -->
  <div style="padding: 20px; height: 100vh; display: flex; flex-direction: column; box-sizing: border-box;">
    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px;">
      <h2 style="margin: 0; font-size: 18px; color: #303133;">飞书任务数据浏览</h2>
      <!-- 未授权时隐藏刷新按钮，只显示提示 -->
      <div style="display: flex; align-items: center; gap: 12px;">
        <span style="color: #909399; font-size: 13px;">{{ statusMessage }}</span>
        <el-button v-if="isAuthorized" type="primary" round :loading="isLoading" @click="refreshAllData">刷新数据</el-button>
      </div>
    </div>

    <!-- 未授权提示区 -->
    <div v-if="!isAuthorized" style="flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #606266;">
      <div style="font-size: 48px; margin-bottom: 16px;">🔒</div>
      <div style="font-size: 16px; font-weight: 500; margin-bottom: 8px;">飞书未认证</div>
      <div style="font-size: 13px; color: #909399; text-align: center; line-height: 1.8; max-width: 400px;">
        {{ feishuAuthStatus.message || '当前飞书尚未完成认证，无法查询任务数据。' }}
        <br />
        请前往主窗口底部工具栏，点击
        <span style="color: #409EFF; font-weight: 500;">「飞书去认证」</span>
        或
        <span style="color: #409EFF; font-weight: 500;">「配置飞书认证」</span>
        按钮完成飞书授权后再刷新本页面。
      </div>
    </div>

    <!-- 分组表格（第一层） -->
    <div v-else style="flex: 1; overflow: auto;">
      <el-table :data="sectionRows" border stripe style="width: 100%;" row-key="section.guid" @expand-change="handleSectionExpand">
        <!-- 分组展开列 -->
        <el-table-column type="expand">
          <template #default="{ row: sectionRow }">
            <div style="padding: 8px 20px;">
              <div v-if="sectionRow.tasksLoading" style="text-align: center; color: #909399; padding: 20px;">加载中...</div>
              <!-- 任务表格（第二层） -->
              <el-table v-else :data="sectionRow.tasks" border stripe style="width: 100%;" row-key="task.guid"
                @expand-change="(row: SectionTableTaskRow, expandedRows: SectionTableTaskRow[]) => handleTaskExpand(row, expandedRows)">
                <el-table-column type="expand">
                  <template #default="{ row: taskRow }">
                    <div style="padding: 8px 20px;">
                      <div v-if="taskRow.subtasksLoading" style="text-align: center; color: #909399; padding: 20px;">加载中...</div>
                      <!-- 子任务表格（第三层） -->
                      <el-table v-else :data="taskRow.subtasks" border stripe style="width: 100%;" row-key="guid">
                        <el-table-column v-for="col in subtaskColumns" :key="col" :prop="col" :label="col" min-width="120">
                          <template #default="{ row: subtaskRow }">
                            <span style="font-size: 12px;">{{ formatCellValue(subtaskRow[col]) }}</span>
                          </template>
                        </el-table-column>
                      </el-table>
                      <div v-if="!taskRow.subtasksLoading && taskRow.subtasks.length === 0 && taskRow.subtasksLoaded"
                        style="text-align: center; color: #909399; padding: 12px; font-size: 13px;">暂无子任务</div>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column v-for="col in taskColumns" :key="col" :prop="col" :label="col" min-width="120">
                  <template #default="{ row: taskRow }">
                    <span style="font-size: 12px;">{{ formatCellValue(taskRow.task[col]) }}</span>
                  </template>
                </el-table-column>
              </el-table>
              <div v-if="!sectionRow.tasksLoading && sectionRow.tasks.length === 0 && sectionRow.tasksLoaded"
                style="text-align: center; color: #909399; padding: 12px; font-size: 13px;">暂无任务</div>
            </div>
          </template>
        </el-table-column>
        <el-table-column v-for="col in sectionColumns" :key="col" :prop="col" :label="col" min-width="120">
          <template #default="{ row }">
            <span style="font-size: 12px;">{{ formatCellValue(row.section[col]) }}</span>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>
