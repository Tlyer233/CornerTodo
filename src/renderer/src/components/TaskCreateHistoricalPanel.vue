<script setup lang="ts">
import { computed, onMounted, ref, watch, type CSSProperties } from 'vue'
import { formatTodoTaskTimeForDisplay, type HistoricalPendingTaskItem, type TodoTask } from '../types/todoEntity'

interface Props {
  historicalPendingTasks: HistoricalPendingTaskItem[]
  movingHistoricalTaskKey: string
  onMoveHistoricalTaskToToday: (historicalTask: HistoricalPendingTaskItem) => void | Promise<void>
} // 历史未完成面板只接收完整历史列表和搬运动作，分组分页都收口到组件内部处理

interface HistoricalPendingDisplayRow {
  rowKey: string
  mainTaskKey: string
  groupName: string
  groupColor: string
  taskContext: string
  taskTime: string
  sourceDateKey: string
  isSubtask: boolean
  historicalTask: HistoricalPendingTaskItem
} // 历史展示行统一拍平成主任务和子任务共用结构，方便按组分页且不改动原始搬运入参

interface HistoricalGroupTabItem {
  groupName: string
  color: string
  count: number
} // 左侧分组列表只保留组名、颜色和当前可翻页的展示条目数，避免模板层重复统计

const props = defineProps<Props>()

const HISTORICAL_GROUP_ALL_TAB_NAME = '全部' // 历史任务分组固定保留“全部”入口，方便用户跨组统一翻看所有待搬运条目
const HISTORICAL_GROUP_PAGE_SIZE = 4 // 每个分组内部固定每页 4 条，保证右侧列表和分页一起后仍能和左侧 tab 区完全等高
const HISTORICAL_GROUP_VISIBLE_TAB_COUNT = 4 // 左侧分组区固定只露出 4 个 tab，高出的组别交给内部滚动容器承接
const HISTORICAL_GROUP_TAB_HEIGHT = 38 // 左侧每个 tab 继续保持当前最小高度，方便按固定口径计算可视区域高度
const HISTORICAL_GROUP_TAB_GAP = 8 // 左侧 tab 之间继续保留 8px 间距，和当前卡片排版节奏保持一致
const HISTORICAL_GROUP_LIST_HEIGHT = HISTORICAL_GROUP_VISIBLE_TAB_COUNT * HISTORICAL_GROUP_TAB_HEIGHT + (HISTORICAL_GROUP_VISIBLE_TAB_COUNT - 1) * HISTORICAL_GROUP_TAB_GAP  // 左侧分组区总高度固定成恰好容纳 4 个 tab，右侧任务列表也复用同一高度口径
const HISTORICAL_GROUP_PANEL_EXTRA_HEIGHT = 12 // 外层盒子只额外补一点高度专门给底部分页留空间，避免分页按钮下半部分被裁切
const DEFAULT_GROUP_NAME = '未分组' // 缺少组别信息的历史条目统一归到“未分组”，保证所有条目都能落进某个分组
const DEFAULT_GROUP_COLOR = '#dcdfe6' // 未分组条目继续使用中性色点，避免和已有组色混淆
const activeHistoricalGroupTabName = ref(HISTORICAL_GROUP_ALL_TAB_NAME) // 当前激活的历史分组单独维护在组件内部，切组时不再依赖父层状态
const currentHistoricalGroupPage = ref(1) // 当前激活分组的页码单独维护，切换组别后统一回到第一页
const visibleHistoricalGroupTooltipKey = ref('') // 右侧列表里的组别标签只在真实省略时显示 tooltip，避免短文案反复弹出
const visibleHistoricalGroupTabTooltipName = ref('') // 左侧分组名 tooltip 同样只在真实被截断时显示，交互口径和参考面板保持一致
const visibleHistoricalTaskContextTooltipKey = ref('') // 右侧任务名只在固定宽度真实溢出时显示 tooltip，避免短文案也反复弹提示

const createHistoricalPendingTaskKey = (historicalTask: HistoricalPendingTaskItem) => `${historicalTask.sourceDateKey}:${historicalTask.sourceIndex}` // 每条历史主任务继续按来源日期和顶层索引生成稳定 key，保证搬运按钮 loading 不会串行

const createHistoricalPendingSubtaskKey = (historicalTask: HistoricalPendingTaskItem, subtaskIndex: number) => `${createHistoricalPendingTaskKey(historicalTask)}:${subtaskIndex}` // 子任务展示 key 继续基于所属主任务 key 扩展，保证拍平后列表仍然稳定

const createHistoricalPendingRowKey = (historicalTask: HistoricalPendingTaskItem, subtaskIndex?: number) => subtaskIndex === undefined ? `${createHistoricalPendingTaskKey(historicalTask)}:main` : `${createHistoricalPendingSubtaskKey(historicalTask, subtaskIndex)}:sub` // 主任务和子任务展示行统一生成独立 key，避免分页切换时复用错位

const getTodoTaskGroupName = (task: TodoTask, fallbackTask?: TodoTask) => task.taskGroupInfo?.taskGroup || fallbackTask?.taskGroupInfo?.taskGroup || DEFAULT_GROUP_NAME // 子任务优先使用自身组别，缺失时回退到所属主任务组别，保证分组归类稳定

const getTodoTaskGroupColor = (task: TodoTask, fallbackTask?: TodoTask) => task.taskGroupInfo?.taskGroupColor || fallbackTask?.taskGroupInfo?.taskGroupColor || DEFAULT_GROUP_COLOR // 子任务色点优先复用自身颜色，缺失时继承主任务颜色，避免同一条链路颜色突变

const formatHistoricalSourceDate = (sourceDateKey: string) => sourceDateKey.replace(/_/g, '-') // 来源日期只做轻量展示转换，避免模板里反复手写 replace

const ensureHistoricalGroupHiddenScrollStyle = () => {
  if (document.getElementById('task-create-historical-group-hidden-scroll-style')) return // 历史分组列表隐藏滚动条的样式只注入一次，避免热更新或重复挂载时插入重复节点
  const styleElement = document.createElement('style')
  styleElement.id = 'task-create-historical-group-hidden-scroll-style'
  styleElement.textContent = `[data-task-create-historical-group-list='true']::-webkit-scrollbar { display: none; }` // 左侧分组列表允许滚动但隐藏滚动条，视觉上尽量贴近参考面板
  document.head.appendChild(styleElement)
} // 历史分组区域只需要补一条 WebKit 隐藏滚动条规则，其余样式继续走模板内联写法

const historicalPendingDisplayRows = computed(() => props.historicalPendingTasks.flatMap(historicalTask => {
  const mainTaskKey = createHistoricalPendingTaskKey(historicalTask) // 每组拍平时先保留主任务 key，方便子任务行也能追溯到原始搬运目标
  const mainTaskRow: HistoricalPendingDisplayRow = {
    rowKey: createHistoricalPendingRowKey(historicalTask),
    mainTaskKey,
    groupName: getTodoTaskGroupName(historicalTask.task),
    groupColor: getTodoTaskGroupColor(historicalTask.task),
    taskContext: historicalTask.task.taskContext,
    taskTime: historicalTask.task.taskTime,
    sourceDateKey: historicalTask.sourceDateKey,
    isSubtask: false,
    historicalTask
  } // 主任务继续直接作为一条可搬运行参与分页和分组，保证原有“移到今日”行为不变
  const pendingSubtaskRows = (historicalTask.pendingSubtasks || []).map((subtask, subtaskIndex) => ({
    rowKey: createHistoricalPendingRowKey(historicalTask, subtaskIndex),
    mainTaskKey,
    groupName: getTodoTaskGroupName(subtask, historicalTask.task),
    groupColor: getTodoTaskGroupColor(subtask, historicalTask.task),
    taskContext: `${historicalTask.task.taskContext}/${subtask.taskContext}`,
    taskTime: subtask.taskTime,
    sourceDateKey: historicalTask.sourceDateKey,
    isSubtask: true,
    historicalTask
  })) // 未完成子任务改成独立条目参与同一套分页，让用户翻页时不再受树状展开影响
  return [mainTaskRow, ...pendingSubtaskRows]
})) // 历史面板统一先拍平主任务和未完成子任务，再在组件内做分组和分页

const historicalGroupTabs = computed(() => {
  const historicalGroupMap = new Map<string, HistoricalGroupTabItem>() // 分组统计统一按拍平后的展示行聚合，保证分页口径和左侧计数完全一致
  historicalPendingDisplayRows.value.forEach(displayRow => {
    const currentGroup = historicalGroupMap.get(displayRow.groupName)
    if (currentGroup) {
      currentGroup.count += 1
      return
    }
    historicalGroupMap.set(displayRow.groupName, {
      groupName: displayRow.groupName,
      color: displayRow.groupColor,
      count: 1
    })
  })
  return [{
    groupName: HISTORICAL_GROUP_ALL_TAB_NAME,
    color: '#eef4ff',
    count: historicalPendingDisplayRows.value.length
  }, ...Array.from(historicalGroupMap.values())]
}) // 左侧分组固定“全部”在首位，其余组按历史列表首次出现顺序展示且自动隐藏空组

const activeHistoricalGroupRows = computed(() => activeHistoricalGroupTabName.value === HISTORICAL_GROUP_ALL_TAB_NAME ? historicalPendingDisplayRows.value : historicalPendingDisplayRows.value.filter(displayRow => displayRow.groupName === activeHistoricalGroupTabName.value)) // 右侧列表统一根据当前激活分组切片，全部分组直接复用拍平后的完整列表

const shouldShowHistoricalRowGroupMeta = computed(() => activeHistoricalGroupTabName.value === HISTORICAL_GROUP_ALL_TAB_NAME) // 右侧列表里的颜色点和分组名只在“全部”分组下展示，切到具体组后直接收起避免重复信息

const activeHistoricalGroupSummary = computed(() => {
  const activeGroupTab = historicalGroupTabs.value.find(groupTab => groupTab.groupName === activeHistoricalGroupTabName.value)
  return activeGroupTab?.count || activeHistoricalGroupRows.value.length
}) // 当前激活分组摘要优先复用左侧计数，避免模板层重复 find 和兜底

const activeHistoricalGroupTotalPages = computed(() => Math.max(Math.ceil(activeHistoricalGroupRows.value.length / HISTORICAL_GROUP_PAGE_SIZE), 1)) // 每个分组总页数至少保留 1，避免刚搬空当前组时分页区落成 0 页

const pagedHistoricalGroupRows = computed(() => {
  const startIndex = (currentHistoricalGroupPage.value - 1) * HISTORICAL_GROUP_PAGE_SIZE // 当前激活分组的分页起始下标统一按固定页大小计算，避免模板层重复手写 slice
  return activeHistoricalGroupRows.value.slice(startIndex, startIndex + HISTORICAL_GROUP_PAGE_SIZE)
}) // 右侧列表只渲染当前分组当前页片段，保证翻页时列表高度和交互稳定

const visibleHistoricalGroupPageNumbers = computed(() => {
  if (activeHistoricalGroupTotalPages.value <= 5) return Array.from({ length: activeHistoricalGroupTotalPages.value }, (_, index) => index + 1) // 当前总页数不多时直接全部展示，避免手写省略号逻辑增加复杂度
  const startPage = Math.min(Math.max(currentHistoricalGroupPage.value - 2, 1), activeHistoricalGroupTotalPages.value - 4)
  return Array.from({ length: 5 }, (_, index) => startPage + index)
}) // 手写分页最多展示 5 个页码，和参考面板的节奏保持一致

const getHistoricalGroupTabButtonStyle = (groupTab: HistoricalGroupTabItem): CSSProperties => ({
  background: groupTab.groupName === HISTORICAL_GROUP_ALL_TAB_NAME ? 'rgba(238, 244, 255, 0.95)' : groupTab.color,
  border: activeHistoricalGroupTabName.value === groupTab.groupName ? '2px solid rgba(64, 158, 255, 0.72)' : '1px solid rgba(31, 35, 41, 0.06)',
  boxShadow: activeHistoricalGroupTabName.value === groupTab.groupName ? '0 0 0 2px rgba(64, 158, 255, 0.12)' : 'none',
  cursor: 'pointer'
}) // 左侧分组按钮动态样式只保留激活态和组色，静态排版仍然回到模板内联写法

const getHistoricalRowStyle = (displayRow: HistoricalPendingDisplayRow): CSSProperties => ({
  background: displayRow.isSubtask ? 'rgba(255, 255, 255, 0.78)' : 'rgba(248, 249, 252, 0.88)',
  border: displayRow.isSubtask ? '1px solid rgba(220, 223, 230, 0.82)' : '1px solid rgba(235, 238, 245, 1)'
}) // 主任务和子任务继续用轻量区分的卡片背景，既保留层次又不会把面板做得过重

const getHistoricalRowTextStyle = (displayRow: HistoricalPendingDisplayRow): CSSProperties => ({
  color: displayRow.isSubtask ? '#606266' : '#303133',
  fontWeight: displayRow.isSubtask ? '500' : '600'
}) // 子任务文案稍微降一级，方便用户在同组分页里快速区分真正可搬运的主任务

const getHistoricalPagerBackground = (active: boolean) => `linear-gradient(0deg, ${active ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.38)'}, ${active ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.38)'}), ${activeHistoricalGroupTabName.value === HISTORICAL_GROUP_ALL_TAB_NAME ? '#eef4ff' : (historicalGroupTabs.value.find(groupTab => groupTab.groupName === activeHistoricalGroupTabName.value)?.color || '#f5f7f8')}` // 历史分页按钮沿用参考面板的白色蒙版叠色做法，让不同组别切换时仍然保持统一层级

const getHistoricalPagerButtonStyle = (targetPage: number, disabled = false): CSSProperties => ({
  border: targetPage === currentHistoricalGroupPage.value && !disabled ? '1px solid rgba(63, 71, 90, 0.22)' : '1px solid rgba(63, 71, 90, 0.12)',
  background: getHistoricalPagerBackground(targetPage === currentHistoricalGroupPage.value && !disabled),
  color: disabled ? 'rgba(48, 49, 51, 0.32)' : '#3f475a',
  cursor: disabled ? 'not-allowed' : 'pointer',
  fontWeight: targetPage === currentHistoricalGroupPage.value && !disabled ? '600' : '500',
  boxShadow: targetPage === currentHistoricalGroupPage.value && !disabled ? '0 4px 10px rgba(87, 96, 125, 0.12)' : 'none'
}) // 历史分页按钮只跟随页码状态切换动态样式，静态尺寸继续放在模板里

const updateHistoricalGroupTooltipState = (event: MouseEvent, rowKey: string) => {
  const historicalGroupElement = event.currentTarget as HTMLElement | null // 右侧列表组别标签继续直接测量当前文本节点，避免额外维护一批 ref
  visibleHistoricalGroupTooltipKey.value = historicalGroupElement && historicalGroupElement.scrollWidth > historicalGroupElement.clientWidth ? rowKey : '' // 只有固定宽度组别文案真实被截断时才显示 tooltip
} // 右侧列表里的组别 tooltip 统一在鼠标进入时按真实宽度判断，避免短名称也出现提示

const clearHistoricalGroupTooltipState = () => {
  visibleHistoricalGroupTooltipKey.value = '' // 鼠标离开右侧组别标签后立即清空 tooltip 目标，避免切页或切组后残留旧提示
} // 右侧列表组别 tooltip 关闭逻辑单独收口，保证同一时刻只有一个提示

const updateHistoricalTaskContextTooltipState = (event: MouseEvent, rowKey: string) => {
  const historicalTaskContextElement = event.currentTarget as HTMLElement | null // 右侧任务名 tooltip 直接测量当前文本节点，避免为每一行额外维护 ref
  visibleHistoricalTaskContextTooltipKey.value = historicalTaskContextElement && historicalTaskContextElement.scrollWidth > historicalTaskContextElement.clientWidth ? rowKey : '' // 只有固定 220px 宽度下真实被截断的任务名才显示 tooltip
} // 右侧任务名 tooltip 统一按真实渲染宽度判断，保持和组别标签同一套交互口径

const clearHistoricalTaskContextTooltipState = () => {
  visibleHistoricalTaskContextTooltipKey.value = '' // 鼠标离开任务名或切换列表内容后立即关闭 tooltip，避免提示残留在旧行上
} // 右侧任务名 tooltip 关闭逻辑单独收口，避免模板里重复清理状态

const updateHistoricalGroupTabTooltipState = (groupName: string, event: MouseEvent) => {
  const historicalGroupTabElement = event.currentTarget as HTMLElement | null // 左侧分组名 tooltip 继续直接测量当前文本节点，避免为每个分组额外存 ref
  visibleHistoricalGroupTabTooltipName.value = historicalGroupTabElement && historicalGroupTabElement.scrollWidth > historicalGroupTabElement.clientWidth ? groupName : '' // 只有真实省略时才显示对应分组名提示
} // 左侧分组名 tooltip 统一在 hover 时动态判断，交互口径和参考面板保持一致

const clearHistoricalGroupTabTooltipState = () => {
  visibleHistoricalGroupTabTooltipName.value = '' // 鼠标离开分组名后立即关闭 tooltip，避免切组时残留旧提示
} // 左侧分组 tooltip 关闭统一收口，避免模板里重复写状态清理

const handleHistoricalGroupTabClick = (groupName: string) => {
  if (activeHistoricalGroupTabName.value === groupName) return // 点击当前激活分组时不重复更新，避免产生无意义重渲染
  activeHistoricalGroupTabName.value = groupName // 切组时只更新当前激活组名，右侧列表和分页都由计算属性自动联动
  currentHistoricalGroupPage.value = 1 // 每次切组后都回到第一页，避免沿用上一组页码导致当前组首屏为空
  clearHistoricalGroupTooltipState() // 切组时同步清掉右侧组别 tooltip，避免旧列表状态残留
  clearHistoricalTaskContextTooltipState() // 切组时同步清掉右侧任务名 tooltip，避免旧分页行的提示挂到新列表上
  clearHistoricalGroupTabTooltipState() // 切组后也清掉左侧分组 tooltip，保证 hover 状态和激活态同步刷新
  console.log('[task-create] 历史任务分组切换:', groupName) // 分组切换时打印日志，便于用户在控制台核对当前浏览上下文
} // 历史任务分组切换统一收口，避免模板里混入多处状态更新

const handleHistoricalGroupPageChange = (targetPage: number) => {
  if (targetPage < 1 || targetPage > activeHistoricalGroupTotalPages.value) return // 目标页越界时直接跳过，避免手写分页产生非法页码
  if (targetPage === currentHistoricalGroupPage.value) return // 点击当前页时不重复写入，减少无意义渲染和日志噪音
  currentHistoricalGroupPage.value = targetPage // 分页点击后只更新当前页码，右侧列表由计算属性自动切到对应片段
  clearHistoricalGroupTooltipState() // 翻页后清掉右侧组别 tooltip，避免提示挂在已经翻走的条目上
  clearHistoricalTaskContextTooltipState() // 翻页后同步清掉任务名 tooltip，避免 tooltip 继续指向已翻走的旧行
  console.log('[task-create] 历史任务分页切换:', activeHistoricalGroupTabName.value, targetPage) // 历史任务翻页时打印当前分组和页码，便于控制台核对用户操作轨迹
} // 历史任务分页统一只维护当前分组的页码，不再依赖父层全局分页状态

watch(historicalGroupTabs, latestHistoricalGroupTabs => {
  const currentActiveGroupExists = latestHistoricalGroupTabs.some(groupTab => groupTab.groupName === activeHistoricalGroupTabName.value) // 历史数据刷新后先判断当前激活分组是否仍然存在，避免搬运走最后一条后停留在失效组上
  if (!currentActiveGroupExists) activeHistoricalGroupTabName.value = HISTORICAL_GROUP_ALL_TAB_NAME // 当前分组被搬空或被删除后统一回退到“全部”，保证右侧仍能看到剩余数据
  if (!props.historicalPendingTasks.length) {
    activeHistoricalGroupTabName.value = HISTORICAL_GROUP_ALL_TAB_NAME // 历史列表清空时把激活分组重置回“全部”，为下次重新加载保留稳定初始态
    currentHistoricalGroupPage.value = 1 // 没有历史任务时页码统一回到第一页，避免后续重新出现数据时沿用旧页码
  }
  clearHistoricalGroupTooltipState() // 数据源变化后统一清掉右侧 tooltip，避免引用到旧行 key
  clearHistoricalTaskContextTooltipState() // 数据源变化后同步清掉任务名 tooltip，避免引用到已经失效的旧文本节点
  clearHistoricalGroupTabTooltipState() // 左侧分组列表重算后也同步清空 tooltip 状态，防止 hover 目标失效
}) // 历史分组列表每次重算后都同步校正分组和 tooltip 状态，保证搬运后界面不会挂住旧状态

watch(activeHistoricalGroupTotalPages, latestHistoricalGroupTotalPages => {
  if (currentHistoricalGroupPage.value > latestHistoricalGroupTotalPages) currentHistoricalGroupPage.value = latestHistoricalGroupTotalPages // 当前组在搬运后总页数缩小时，页码自动回退到最后一页避免出现空白页
}, { immediate: true })

onMounted(() => {
  ensureHistoricalGroupHiddenScrollStyle() // 历史分组面板挂载时注入隐藏滚动条规则，让左侧组列表超过可视高度时也保持视觉整洁
})
</script>

<template>
  <!-- 历史未完成任务列表固定放在新建区下方，方便用户直接把延期任务移到今天继续处理 -->
  <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 16px;">
    <!-- 历史任务标题和说明固定同一行展示，避免用户不清楚当前区域已改成按组分页查看 -->
    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
      <span style="font-size: 14px; font-weight: 600; color: #303133;">历史未完成</span>
      <span style="font-size: 12px; color: #909399;">按组别查看，组内每页 4 条，当前 {{ activeHistoricalGroupSummary }} 条</span>
    </div>

    <!-- 历史任务容器无论是否有数据都固定同一高度，避免页面因为空状态和列表状态来回跳动 -->
    <div
      :style="`height: ${HISTORICAL_GROUP_LIST_HEIGHT + HISTORICAL_GROUP_PANEL_EXTRA_HEIGHT}px; min-height: ${HISTORICAL_GROUP_LIST_HEIGHT + HISTORICAL_GROUP_PANEL_EXTRA_HEIGHT}px; max-height: ${HISTORICAL_GROUP_LIST_HEIGHT + HISTORICAL_GROUP_PANEL_EXTRA_HEIGHT}px; padding: 6px; border-radius: 16px; background: rgba(247, 249, 252, 0.9); border: 1px solid rgba(31, 35, 41, 0.06); box-sizing: border-box; overflow: hidden;`">
      <!-- 有历史任务时改成左侧分组右侧列表的布局，尽量对齐参考面板的浏览方式 -->
      <div v-if="props.historicalPendingTasks.length" style="display: flex; align-items: flex-start; gap: 12px;">
        <div data-task-create-historical-group-list="true"
          :style="`flex: 0 0 116px; width: 116px; min-width: 116px; max-width: 116px; height: ${HISTORICAL_GROUP_LIST_HEIGHT}px; max-height: ${HISTORICAL_GROUP_LIST_HEIGHT}px; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; -ms-overflow-style: none; display: flex; flex-direction: column; gap: 8px; padding-right: 4px; box-sizing: border-box;`">
          <div v-for="groupTab in historicalGroupTabs" :key="groupTab.groupName"
            style="display: flex; align-items: center; gap: 8px; width: 100%; min-height: 38px; padding: 8px 10px; border-radius: 10px; color: #303133; box-sizing: border-box; transition: all 180ms ease;"
            :style="getHistoricalGroupTabButtonStyle(groupTab)" @click="handleHistoricalGroupTabClick(groupTab.groupName)">
            <div style="display: flex; align-items: center; gap: 1px; flex: 1; min-width: 0;">
              <el-tooltip :disabled="visibleHistoricalGroupTabTooltipName !== groupTab.groupName" :content="groupTab.groupName" placement="left"
                effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
                <div @mouseenter="updateHistoricalGroupTabTooltipState(groupTab.groupName, $event)" @mouseleave="clearHistoricalGroupTabTooltipState"
                  style="flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">{{
                    `${groupTab.groupName} ` }}</div>
              </el-tooltip>
              <div style="font-weight: 700;">{{ groupTab.count }}</div>
            </div>
          </div>
        </div>

        <div style="flex: 1; min-width: 0;">
          <div
            :style="`display: flex; flex-direction: column; gap: 8px; height: ${HISTORICAL_GROUP_LIST_HEIGHT}px; min-height: ${HISTORICAL_GROUP_LIST_HEIGHT}px; max-height: ${HISTORICAL_GROUP_LIST_HEIGHT}px;  border-radius: 14px; background: rgba(255, 255, 255, 0.72); box-sizing: border-box; overflow: hidden;`">

            <!-- 当前分组列表只渲染当前页片段，主任务和子任务都保留时间与来源字段 -->
            <div style="flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 6px;">
              <div v-for="displayRow in pagedHistoricalGroupRows" :key="displayRow.rowKey"
                style="display: flex; align-items: center; gap: 8px; width: 100%; min-width: 100%; max-width: 100%; min-height: 30px; padding: 0 8px; border-radius: 10px; box-sizing: border-box; transition: all 180ms ease;"
                :style="getHistoricalRowStyle(displayRow)">
                <span v-if="shouldShowHistoricalRowGroupMeta"
                  :style="`display: inline-block; width: 8px; height: 8px; border-radius: 999px; flex-shrink: 0; background-color: ${displayRow.groupColor};`">
                </span>
                <el-tooltip v-if="shouldShowHistoricalRowGroupMeta" :visible="visibleHistoricalGroupTooltipKey === displayRow.rowKey"
                  :content="displayRow.groupName" placement="top" effect="light" manual>
                  <span @mouseenter="updateHistoricalGroupTooltipState($event, displayRow.rowKey)" @mouseleave="clearHistoricalGroupTooltipState"
                    style="display: inline-block; width: 48px; font-size: 12px; color: #606266; white-space: nowrap; flex-shrink: 0; overflow: hidden; text-overflow: ellipsis;">
                    {{ displayRow.groupName }}
                  </span>
                </el-tooltip>
                <el-tooltip :visible="visibleHistoricalTaskContextTooltipKey === displayRow.rowKey" :content="displayRow.taskContext" placement="top"
                  effect="light" manual>
                  <span @mouseenter="updateHistoricalTaskContextTooltipState($event, displayRow.rowKey)"
                    @mouseleave="clearHistoricalTaskContextTooltipState"
                    :style="[{ display: 'inline-block', width: `${shouldShowHistoricalRowGroupMeta ? 150 : 214}px`, minWidth: `${shouldShowHistoricalRowGroupMeta ? 150 : 214}px`, maxWidth: `${shouldShowHistoricalRowGroupMeta ? 150 : 214}px`, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, getHistoricalRowTextStyle(displayRow)]">{{
                      displayRow.taskContext }}</span>
                </el-tooltip>
                <span
                  style="display: inline-block; width: 64px; min-width: 64px; max-width: 64px; font-size: 12px; color: #909399; white-space: nowrap; flex-shrink: 0; text-align: left;">{{
                    formatTodoTaskTimeForDisplay(displayRow.taskTime) }}
                </span>
                <span
                  style="display: inline-block; width: 108px; min-width: 108px; max-width: 108px; font-size: 12px; color: #909399; white-space: nowrap; flex-shrink: 0; text-align: left; overflow: hidden; text-overflow: ellipsis;">{{
                    `来源 ${formatHistoricalSourceDate(displayRow.sourceDateKey)}` }}</span>
                <div
                  style="display: flex; align-items: center; justify-content: flex-end; width: 74px; min-width: 74px; max-width: 74px; flex-shrink: 0;">
                  <el-button v-if="!displayRow.isSubtask" type="primary" size="small" round
                    :loading="props.movingHistoricalTaskKey === displayRow.mainTaskKey"
                    @click="props.onMoveHistoricalTaskToToday(displayRow.historicalTask)">移到今日</el-button>
                  <span v-else
                    style="display: inline-flex; align-items: center; justify-content: center; width: 60px; min-width: 60px; max-width: 60px; height: 24px; padding: 0 8px; border-radius: 999px; background: rgba(144, 147, 153, 0.12); color: #909399; font-size: 12px; white-space: nowrap; box-sizing: border-box;">
                    子任务
                  </span>
                </div>
              </div>
            </div>

            <!-- 当前分组超过一页后展示手写分页，交互和参考面板保持一致 -->
            <div style="display: flex; align-items: center; justify-content: flex-end; gap: 4px;">
              <div style="font-size: 12px; line-height: 1; color: #3f475a; padding: 0 4px; flex-shrink: 0;">{{
                currentHistoricalGroupPage }} / {{ activeHistoricalGroupTotalPages }}</div>
              <div
                style="min-width: 28px; height: 22px; padding: 0 7px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; font-size: 12px; line-height: 1; user-select: none; transition: all 180ms ease;"
                :style="getHistoricalPagerButtonStyle(currentHistoricalGroupPage - 1, activeHistoricalGroupTotalPages <= 1 || currentHistoricalGroupPage === 1)"
                @click="handleHistoricalGroupPageChange(currentHistoricalGroupPage - 1)">上一页</div>
              <div v-for="pageNumber in visibleHistoricalGroupPageNumbers" :key="`historical-group-page-${pageNumber}`"
                style="min-width: 28px; height: 22px; padding: 0 7px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; font-size: 12px; line-height: 1; user-select: none; transition: all 180ms ease;"
                :style="getHistoricalPagerButtonStyle(pageNumber, activeHistoricalGroupTotalPages <= 1)"
                @click="handleHistoricalGroupPageChange(pageNumber)">{{ pageNumber }}</div>
              <div
                style="min-width: 28px; height: 22px; padding: 0 7px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; font-size: 12px; line-height: 1; user-select: none; transition: all 180ms ease;"
                :style="getHistoricalPagerButtonStyle(currentHistoricalGroupPage + 1, activeHistoricalGroupTotalPages <= 1 || currentHistoricalGroupPage === activeHistoricalGroupTotalPages)"
                @click="handleHistoricalGroupPageChange(currentHistoricalGroupPage + 1)">下一页</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 没有历史未完成任务时也保留同一面板高度，并用空状态组件占位避免视觉过空 -->
      <div v-else style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;">
        <el-empty description="暂无历史未完成任务" :image-size="72"></el-empty>
      </div>
    </div>
  </div>
</template>
