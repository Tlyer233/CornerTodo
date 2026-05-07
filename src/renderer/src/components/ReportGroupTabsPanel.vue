<script setup lang="ts">
import { computed, onMounted, ref, watch, type CSSProperties } from 'vue'
import { formatTodoTaskTimeForDisplay } from '../types/todoEntity'

interface GroupTaskTimelineItem {
  taskLabel: string
  taskTime: string
  completedTime?: string
  finished: boolean
} // 任务时间线列表只保留当前渲染所需字段，避免把父组件的完整统计对象原样耦合进来

interface TaskGroupDailyStats {
  groupName: string
  color: string
  mainTaskCount: number
  completedMainTaskCount: number
  subtaskCount: number
  completedSubtaskCount: number
  taskTimelineItems: GroupTaskTimelineItem[]
} // 分组 tabs 组件只关心组名、颜色、计数和时间线列表，保持组件接口最小化

const props = defineProps<{
  groupStatsList: TaskGroupDailyStats[]
  activeGroupTabName: string
  activeTaskTimelineKey: string
}>() // 分组 tabs 组件只接收当前全部组别、当前激活组名和当前高亮任务 key，状态仍由父组件统一管理

const emit = defineEmits<{
  (e: 'update:activeGroupTabName', groupName: string): void
  (e: 'select-task', taskKey: string): void
}>() // tabs 切换和任务点击都只回传最小必要数据，让父组件继续维护唯一状态源

const pageSize = 10 // 当前分组详情区固定每页展示 10 条任务，布局上拆成左右两列且每列最多 5 条
const currentPage = ref(1) // 当前激活组的任务列表页码单独维护，切组后会回到第一页
const taskTimelineTooltipState = ref<Record<string, boolean>>({}) // 任务名的 tooltip 只在当前文本真实溢出时才开启，避免鼠标略过短文案也弹气泡
const visibleGroupTabTooltipGroupName = ref('') // 左侧分组 tab 名称也只在真实被省略时才显示 tooltip，避免短组名反复弹提示

const ensureGroupTabHiddenScrollStyle = () => {
  if (document.getElementById('report-group-tabs-hidden-scroll-style')) return // 隐藏滚动条样式只注入一次，避免热更新或重复挂载时插入重复节点
  const styleElement = document.createElement('style')
  styleElement.id = 'report-group-tabs-hidden-scroll-style'
  styleElement.textContent = `[data-report-group-list='true']::-webkit-scrollbar { display: none; }` // 自定义分组列表超出 4 项后允许滚动但隐藏滚动条，保证视觉保持干净
  document.head.appendChild(styleElement)
} // 自定义列表只需要补一条 WebKit 隐藏滚动条规则即可，其余样式都能内联控制

const activeGroupStats = computed(() => props.groupStatsList.find(groupStats => groupStats.groupName === props.activeGroupTabName) || props.groupStatsList[0] || null) // 当前组件内部也基于同一组名反查激活组，避免模板反复 find

const createTaskTimelineKey = (taskTimelineItem: GroupTaskTimelineItem) => `${taskTimelineItem.taskLabel}@@${taskTimelineItem.taskTime}` // 任务行的选中态继续统一按文案和创建时间拼出的稳定 key 判断

const activeGroupTotalPages = computed(() => {
  const taskTimelineItemsLength = activeGroupStats.value?.taskTimelineItems.length || 0 // 当前激活组分页只依赖该组的任务时间线长度，避免对其它组产生无关重算
  return Math.max(Math.ceil(taskTimelineItemsLength / pageSize), 1)
}) // 总页数至少保留 1，避免空组时分页区出现 0 页的异常状态

const pagedTaskTimelineItems = computed(() => {
  if (!activeGroupStats.value) return [] as GroupTaskTimelineItem[] // 当前没有激活组时直接返回空数组，模板层无需再做复杂判空
  const startIndex = (currentPage.value - 1) * pageSize
  return activeGroupStats.value.taskTimelineItems.slice(startIndex, startIndex + pageSize)
}) // 当前页任务列表统一在脚本层切片，模板层只负责直接渲染

const getColorDotStyle = (color: string, size: string): CSSProperties => ({
  width: size,
  height: size,
  background: color
}) // 色点动态样式只保留尺寸和颜色，静态展示属性改回模板内联写法

const getGroupTaskCount = (groupStats: TaskGroupDailyStats) => groupStats.mainTaskCount + groupStats.subtaskCount // 当前组别统一按主任务加子任务总量展示任务数，保持和父页面原口径一致

const getGroupCompletedTaskCount = (groupStats: TaskGroupDailyStats) => groupStats.completedMainTaskCount + groupStats.completedSubtaskCount // 当前组别完成任务数统一按全部已完成节点累计

const getGroupUnfinishedTaskCount = (groupStats: TaskGroupDailyStats) => Math.max(getGroupTaskCount(groupStats) - getGroupCompletedTaskCount(groupStats), 0) // 当前组别未完成任务数统一按总任务减已完成任务计算

const getGroupTabButtonStyle = (groupStats: TaskGroupDailyStats): CSSProperties => ({
  background: groupStats.color,
  border: props.activeGroupTabName === groupStats.groupName ? '2px solid rgba(64, 158, 255, 0.72)' : '1px solid rgba(31, 35, 41, 0.06)',
  boxShadow: props.activeGroupTabName === groupStats.groupName ? '0 0 0 2px rgba(64, 158, 255, 0.12)' : 'none',
  opacity: getGroupTaskCount(groupStats) ? 1 : 0.52,
  cursor: getGroupTaskCount(groupStats) ? 'pointer' : 'not-allowed'
}) // 分组按钮动态样式只保留和组数据或激活态相关的字段，静态盒模型改回模板内联写法

const getGroupPaneStyle = (groupStats: TaskGroupDailyStats): CSSProperties => ({
  background: groupStats.color
}) // 组内容面板动态样式只保留组色背景，静态布局改回模板内联写法

const getPagerBackground = (active: boolean) => `linear-gradient(0deg, ${active ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.38)'}, ${active ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.38)'}), ${activeGroupStats.value?.color || '#f5f7f8'}` // 手写分页直接叠一层白色蒙版在当前组色之上，用同色系做出激活与非激活层级

const getPagerButtonStyle = (targetPage: number, disabled = false): CSSProperties => ({
  border: targetPage === currentPage.value && !disabled ? '1px solid rgba(63, 71, 90, 0.22)' : '1px solid rgba(63, 71, 90, 0.12)',
  background: getPagerBackground(targetPage === currentPage.value && !disabled),
  color: disabled ? 'rgba(48, 49, 51, 0.32)' : '#3f475a',
  cursor: disabled ? 'not-allowed' : 'pointer',
  fontWeight: targetPage === currentPage.value && !disabled ? '600' : '500',
  boxShadow: targetPage === currentPage.value && !disabled ? '0 4px 10px rgba(87, 96, 125, 0.12)' : 'none'
}) // 分页按钮动态样式只保留页码状态相关字段，静态尺寸和排版统一回模板内联写法

const getVisiblePageNumbers = computed(() => {
  if (activeGroupTotalPages.value <= 5) return Array.from({ length: activeGroupTotalPages.value }, (_, index) => index + 1) // 总页数不多时直接全部展示，避免引入额外省略逻辑
  const startPage = Math.min(Math.max(currentPage.value - 2, 1), activeGroupTotalPages.value - 4)
  return Array.from({ length: 5 }, (_, index) => startPage + index)
}) // 分页按钮最多展示 5 个页码，保持视觉紧凑且不让底部控制区过长

const handleGroupTabClick = (groupStats: TaskGroupDailyStats) => {
  if (!getGroupTaskCount(groupStats)) return // 没有任务的组别只展示不允许切换，避免右侧内容区落到空组并打断主流程
  if (props.activeGroupTabName === groupStats.groupName) return // 点击当前激活组时不重复派发更新，避免产生无意义渲染
  emit('update:activeGroupTabName', groupStats.groupName) // 点击可用组时把组名回传给父组件，继续由父组件维护唯一激活状态
} // 自定义分组按钮点击入口统一收口到这里，避免模板里塞过多条件逻辑

const handlePageChange = (targetPage: number) => {
  if (targetPage < 1 || targetPage > activeGroupTotalPages.value) return // 目标页越界时直接跳过，避免手写分页产生非法页码
  if (targetPage === currentPage.value) return // 点击当前页时不重复更新，减少无意义重渲染
  currentPage.value = targetPage // 分页点击后只更新当前页码，任务列表由计算属性自动切换到对应切片
} // 自定义分页统一只维护页码切换，不引入额外副作用

const getTaskTimelineRowStyle = (taskTimelineItem: GroupTaskTimelineItem): CSSProperties => ({
  background: taskTimelineItem.finished ? 'rgba(246, 251, 233, 0.88)' : 'rgba(255, 247, 237, 0.92)',
  border: taskTimelineItem.finished ? '1px solid rgba(207, 229, 168, 0.9)' : '1px solid rgba(253, 186, 116, 0.65)'
}) // 任务行动态样式只保留完成态相关的背景和边框，静态卡片结构改回模板内联写法

const getTaskTimelineTextStyle = (taskTimelineItem: GroupTaskTimelineItem): CSSProperties => ({
  color: taskTimelineItem.finished ? '#4d7c0f' : '#c2410c'
}) // 任务名称和时间文案继续跟随完成状态切换颜色，保持原视觉反馈

const handleTaskTimelineRowClick = (taskTimelineItem: GroupTaskTimelineItem) => {
  emit('select-task', createTaskTimelineKey(taskTimelineItem)) // 点击任务行时只把稳定 key 回传给父组件，继续由父组件更新当前高亮任务
} // 任务列表点击只负责回传任务 key，不直接改动 tabs 或其它状态

const handleTaskTimelineLabelMouseenter = (taskTimelineItem: GroupTaskTimelineItem, event: MouseEvent) => {
  const targetElement = event.currentTarget as HTMLElement | null // 文案溢出判断直接基于当前文本节点本身，避免额外维护一组 ref 列表
  if (!targetElement) return
  taskTimelineTooltipState.value[createTaskTimelineKey(taskTimelineItem)] = targetElement.scrollWidth > targetElement.clientWidth // 只有真实被省略时才打开 tooltip，能完整显示的文案继续保持无气泡状态
} // 任务名 tooltip 只在鼠标进入时按当前真实宽度判断一次，避免页面初始化时做整页测量

const updateGroupTabTooltipState = (groupName: string, event: MouseEvent) => {
  const targetElement = event.currentTarget as HTMLElement | null // 左侧分组名 tooltip 继续直接测量当前文本节点，避免为每个 tab 额外维护 ref
  visibleGroupTabTooltipGroupName.value = targetElement && targetElement.scrollWidth > targetElement.clientWidth ? groupName : '' // 只有真实省略时才打开对应组名 tooltip，交互口径和任务节点保持一致
} // 分组名 tooltip 统一在鼠标进入时按当前宽度判断，避免短名称也无意义弹提示

const clearGroupTabTooltipState = () => {
  visibleGroupTabTooltipGroupName.value = '' // 鼠标离开分组名后立即清空 tooltip 目标，避免切换 hover 时残留旧提示
} // 左侧组名 tooltip 关闭逻辑单独收口，避免模板里重复写状态清理

const shouldEnableTaskTimelineTooltip = (taskTimelineItem: GroupTaskTimelineItem) => !!taskTimelineTooltipState.value[createTaskTimelineKey(taskTimelineItem)] // 模板层统一通过稳定 key 判断当前任务名是否需要启用 tooltip，避免重复写同样的取值逻辑

watch(() => props.activeGroupTabName, () => {
  currentPage.value = 1 // 切换分组后统一回到第一页，避免沿用上一组页码导致当前组出现空白页
  taskTimelineTooltipState.value = {} // 切组后把上一组的 tooltip 溢出结果清空，避免复用到另一组同位置但不同宽度的文案
  visibleGroupTabTooltipGroupName.value = '' // 切组后同步清掉左侧组名 tooltip 状态，避免高亮切换时残留旧提示
})

watch(activeGroupTotalPages, latestTotalPages => {
  if (currentPage.value > latestTotalPages) currentPage.value = latestTotalPages // 当前组任务数减少导致总页数变小时，页码自动回落到最后一页避免越界
}, { immediate: true })

onMounted(() => {
  ensureGroupTabHiddenScrollStyle() // 组件挂载时注入左侧 tab 的隐藏滚动条规则，并把可视数量限制在 4 个以内
})
</script>

<template>
  <!-- 底部组别面板 -->
  <div style="padding: 18px; border-radius: 18px; background: rgba(247, 249, 252, 0.9); border: 1px solid rgba(31, 35, 41, 0.06);">
    <div style="display: flex; align-items: stretch; gap: 14px; min-height: 176px;">
      <div data-report-group-list="true"
        style="flex: 0 0 100px; width: 90px; min-width: 100px; max-width: 100px; height: 176px; max-height: 176px; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; -ms-overflow-style: none; display: flex; flex-direction: column; gap: 8px; padding-right: 4px; box-sizing: border-box;">
        <div v-for="groupStats in groupStatsList" :key="groupStats.groupName"
          style="display: flex; align-items: center; gap: 8px; width: 100%; min-height: 38px; padding: 8px 10px; border-radius: 10px; color: #303133; box-sizing: border-box; transition: all 180ms ease;"
          :style="getGroupTabButtonStyle(groupStats)" @click="handleGroupTabClick(groupStats)">
          <div style="display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0;">
            <el-tooltip :disabled="visibleGroupTabTooltipGroupName !== groupStats.groupName" :content="groupStats.groupName" placement="left"
              effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
              <div @mouseenter="updateGroupTabTooltipState(groupStats.groupName, $event)" @mouseleave="clearGroupTabTooltipState"
                style="flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">{{ groupStats.groupName }}</div>
            </el-tooltip>
          </div>
        </div>
      </div>
      <div style="flex: 1; min-width: 0; height: 176px;">
        <div v-if="activeGroupStats"
          style="display: flex; flex-direction: column; gap: 2px; height: 176px; padding: 5px; border-radius: 14px; box-sizing: border-box;"
          :style="getGroupPaneStyle(activeGroupStats)">
          <div style="flex-shrink: 0; font-size: 16px; color: rgba(48, 49, 51, 0.72); white-space: nowrap;">{{
            `总数${getGroupTaskCount(activeGroupStats)} 完成 ${getGroupCompletedTaskCount(activeGroupStats)} 未完成
            ${getGroupUnfinishedTaskCount(activeGroupStats)}` }}
          </div>
          <!-- 组别详情继续按创建时间排序渲染任务清单，保持原先和时间条联动的结构 -->
          <template v-if="activeGroupStats.taskTimelineItems.length">
            <div style="flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: flex-start;">
              <div
                style="display: grid; grid-template-rows: repeat(5, minmax(0, auto)); grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-flow: column; column-gap: 8px; row-gap: 2px; align-items: start;">
                <div v-for="taskTimelineItem in pagedTaskTimelineItems" :key="`${taskTimelineItem.taskLabel}-${taskTimelineItem.taskTime}`"
                  style="display: flex; align-items: center; gap: 1px; padding: 2px 4px; border-radius: 6px; min-height: 0; box-sizing: border-box; transition: all 180ms ease;"
                  :style="{ ...getTaskTimelineRowStyle(taskTimelineItem), boxShadow: createTaskTimelineKey(taskTimelineItem) === activeTaskTimelineKey ? '0 0 0 2px rgba(64, 158, 255, 0.22)' : 'none', cursor: 'pointer' }"
                  @click="handleTaskTimelineRowClick(taskTimelineItem)">
                  <div style="display: flex; align-items: center; width: 100%; min-height: 0;">
                    <div
                      style="display: flex; align-items: center; justify-content: space-between; flex: 1; min-width: 0; min-height: 0; line-height: 14px;">
                      <div style="flex: 1; min-width: 0; overflow: hidden; line-height: 14px;">
                        <el-tooltip :disabled="!shouldEnableTaskTimelineTooltip(taskTimelineItem)" :content="taskTimelineItem.taskLabel"
                          placement="top" effect="light" :show-after="60" :hide-after="0">
                          <span @mouseenter="handleTaskTimelineLabelMouseenter(taskTimelineItem, $event)"
                            :style="{ ...getTaskTimelineTextStyle(taskTimelineItem), display: 'inline-block', maxWidth: '100%', fontSize: '12px', fontWeight: '600', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', verticalAlign: 'bottom', lineHeight: '14px', textDecorationLine: taskTimelineItem.finished ? 'line-through' : 'none', textDecorationThickness: taskTimelineItem.finished ? '1.5px' : '0', textDecorationColor: taskTimelineItem.finished ? 'rgba(63, 71, 90, 0.72)' : 'transparent' }">
                            {{ taskTimelineItem.taskLabel }}
                          </span>
                        </el-tooltip>
                      </div>
                      <div
                        style="display: flex; align-items: center; gap: 1px; margin-left: 2px; flex-shrink: 0; justify-content: flex-end; line-height: 14px;">
                        <el-tag size="small" effect="plain"
                          :style="{ margin: '0', width: '62px', height: '16px', lineHeight: '14px', padding: '0 2px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#60708a', borderColor: '#d7deea', backgroundColor: 'rgba(248, 250, 252, 0.2)' }">
                          {{ formatTodoTaskTimeForDisplay(taskTimelineItem.taskTime) }}
                        </el-tag>
                        <el-tag size="small" effect="plain"
                          :style="{ margin: '0', width: '62px', height: '16px', lineHeight: '14px', padding: '0 2px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: taskTimelineItem.finished ? '#4d7c0f' : '#8a94a6', borderColor: taskTimelineItem.finished ? '#cfe5a8' : '#d7deea', backgroundColor: taskTimelineItem.finished ? 'rgba(246, 251, 233, 0.2)' : 'rgba(248, 250, 252, 0.2)' }">
                          {{ taskTimelineItem.finished ? formatTodoTaskTimeForDisplay(taskTimelineItem.completedTime || taskTimelineItem.taskTime) :
                            '未完成' }}
                        </el-tag>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </template>
          <div v-else
            style="flex: 1; min-height: 0; display: flex; align-items: center; justify-content: flex-start; font-size: 13px; color: #c0c4cc; line-height: 1.7;">
            当前组别暂无任务</div>
          <div
            style="display: flex; align-items: center; justify-content: flex-end; gap: 4px; margin-top: auto; padding-top: 4px; border-top: 1px solid rgba(63, 71, 90, 0.08);">
            <div style="font-size: 12px; line-height: 1; color: #3f475a; padding: 0 4px; flex-shrink: 0;">{{ currentPage }} / {{ activeGroupTotalPages
              }}</div>
            <div
              style="min-width: 28px; height: 22px; padding: 0 7px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; font-size: 12px; line-height: 1; user-select: none; transition: all 180ms ease;"
              :style="getPagerButtonStyle(currentPage - 1, activeGroupTotalPages <= 1 || currentPage === 1)"
              @click="handlePageChange(currentPage - 1)">上一页
            </div>
            <div v-for="pageNumber in getVisiblePageNumbers" :key="`task-page-${pageNumber}`"
              style="min-width: 28px; height: 22px; padding: 0 7px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; font-size: 12px; line-height: 1; user-select: none; transition: all 180ms ease;"
              :style="getPagerButtonStyle(pageNumber, activeGroupTotalPages <= 1)" @click="handlePageChange(pageNumber)">{{ pageNumber }}</div>
            <div
              style="min-width: 28px; height: 22px; padding: 0 7px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; font-size: 12px; line-height: 1; user-select: none; transition: all 180ms ease;"
              :style="getPagerButtonStyle(currentPage + 1, activeGroupTotalPages <= 1 || currentPage === activeGroupTotalPages)"
              @click="handlePageChange(currentPage + 1)">下一页</div>
          </div>
        </div>
        <div v-else style="height: 176px; display: flex; align-items: center; font-size: 13px; color: #c0c4cc; line-height: 1.7;">当前暂无可展示的组别详情</div>
      </div>
    </div>
  </div>
</template>
