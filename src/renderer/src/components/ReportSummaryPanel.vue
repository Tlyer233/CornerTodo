<script setup lang="ts">
import ReportCounterGroupProgressPanel from './ReportCounterGroupProgressPanel.vue' // 计数组累计条区域单独拆成子组件，父层这里只保留数据透传
import ReportGroupPieLegendPanel from './ReportGroupPieLegendPanel.vue' // 饼图和图例区域已经独立拆成子组件，父层这里只保留数据传递和事件转发
import ReportSummaryStatsPanel from './ReportSummaryStatsPanel.vue' // 左侧统计摘要单独拆成子组件，父层只负责布局和数据下发

interface SummaryOverallStats {
    totalTaskCount: number
    completedTaskCount: number
    unfinishedTaskCount: number
    completionRate: number
} // 顶部总览只关心任务总数、完成数、未完成数和整体完成率，避免把父页面的完整统计结构全量传入

interface SummaryGroupStats {
    groupName: string
    color: string
    mainTaskCount: number
    completedMainTaskCount: number
    subtaskCount: number
    completedSubtaskCount: number
} // 图例区只需要组名、颜色和主子任务计数，最小化组件依赖的数据范围

interface SummaryPieSegment {
    groupName: string
    color: string
    count: number
    percent: number
    startAngle: number
    endAngle: number
    midAngle: number
} // 饼图只保留当前渲染所需的几何字段，避免子组件再推导角度

interface CounterGroupProgressItem {
    groupId: string
    groupName: string
    color: string
    counterUnit: string
    totalValue: number
    todayValue: number
} // 计数组累计条只需要组标识、名称、颜色、单位以及累计总量和今日新增量，保持和父层统计结果一一对应

const props = defineProps<{
    selectedDateLabel: string
    selectedDateSummaryText: string
    isLoading: boolean
    overallStats: SummaryOverallStats
    groupStatsList: SummaryGroupStats[]
    pieSegments: SummaryPieSegment[]
    activePieGroupName: string
    counterGroupProgressList: CounterGroupProgressItem[]
}>() // 总览区统一由父组件下发所有只读数据，子组件只负责渲染和点击回传

const emit = defineEmits<{
    (e: 'focus-group', groupName: string): void
}>() // 总览区点击饼图或图例时只回传组名，让父组件继续统一维护高亮和轻提示逻辑
</script>

<template>
    <!-- 顶部总结+饼状图面板 -->
    <div data-test-panel-scroll="true"
        style="flex: 1; min-height: 0; overflow: auto; scrollbar-width: none; -ms-overflow-style: none; display: flex; flex-direction: column; gap: 16px; padding-right: 4px;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px;">
            <div>
                <div style="font-size: 24px; font-weight: 700; color: #303133;">{{ `${selectedDateLabel} 完成情况` }}</div>
                <div style="font-size: 13px; color: #909399; margin-top: 6px;">{{ isLoading ? '正在加载当天任务快照...' : selectedDateSummaryText }}</div>
            </div>
            <el-tag :type="overallStats.totalTaskCount ? 'success' : 'info'" effect="plain">{{ overallStats.totalTaskCount ? `完成率
                ${overallStats.completionRate}%` : '暂无任务' }}</el-tag>
        </div>
        <!-- 统计 -->
        <div
            style="display: grid; grid-template-columns: 156px minmax(398px, 448px) minmax(248px, 1fr); gap: 10px; align-items: start; min-height: 216px;">
            <ReportSummaryStatsPanel :overall-stats="props.overallStats" :group-stats-list="props.groupStatsList"></ReportSummaryStatsPanel>

            <ReportGroupPieLegendPanel :overall-stats="props.overallStats" :group-stats-list="props.groupStatsList" :pie-segments="props.pieSegments"
                :active-pie-group-name="props.activePieGroupName" @focus-group="emit('focus-group', $event)"></ReportGroupPieLegendPanel>
            <ReportCounterGroupProgressPanel :counter-group-progress-list="props.counterGroupProgressList"></ReportCounterGroupProgressPanel>
        </div>
    </div>
</template>
