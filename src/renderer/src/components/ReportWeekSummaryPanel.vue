<script setup lang="ts">
import ReportCounterGroupProgressPanel from './ReportCounterGroupProgressPanel.vue' // 周报计数组继续复用同一块展示卡，只把“今”文案切成“本周”
import ReportGroupPieLegendPanel from './ReportGroupPieLegendPanel.vue' // 周报普通组饼图结构和日报一致，因此继续复用现有图例组件
import ReportSummaryStatsPanel from './ReportSummaryStatsPanel.vue' // 周报左侧统计卡只切换文案范围，不再重复造一套完全相同的卡片组件

interface SummaryOverallStats {
    totalTaskCount: number
    completedTaskCount: number
    unfinishedTaskCount: number
    completionRate: number
} // 周报顶部总览仍然只需要任务总数、完成数、未完成数和整体完成率四项基础统计

interface SummaryGroupStats {
    groupName: string
    color: string
    mainTaskCount: number
    completedMainTaskCount: number
    subtaskCount: number
    completedSubtaskCount: number
} // 周报普通组图例和左侧排行仍然只需要组名、颜色与主子任务计数即可

interface SummaryPieSegment {
    groupName: string
    color: string
    count: number
    percent: number
    startAngle: number
    endAngle: number
    midAngle: number
} // 周报饼图继续沿用日报同一套几何数据结构，避免父组件再做二次转换

interface CounterGroupProgressItem {
    groupId: string
    groupName: string
    color: string
    counterUnit: string
    totalValue: number
    todayValue: number
} // 周报计数组也继续只关心组标识、名称、颜色、单位以及累计值和本周新增值

const props = defineProps<{
    selectedWeekLabel: string
    selectedWeekSummaryText: string
    isLoading: boolean
    overallStats: SummaryOverallStats
    groupStatsList: SummaryGroupStats[]
    pieSegments: SummaryPieSegment[]
    activePieGroupName: string
    counterGroupProgressList: CounterGroupProgressItem[]
}>() // 周报摘要组件只接收已经聚合好的周数据，保持和日报摘要组件同样的纯展示职责

const emit = defineEmits<{
    (e: 'focus-group', groupName: string): void
}>() // 周报摘要区点击普通组时同样只回传组名，让父层继续统一维护当前焦点组
</script>

<template>
    <!-- 周报顶部总结+饼状图面板 -->
    <div data-test-panel-scroll="true"
        style="flex: 1; min-height: 0; overflow: auto; scrollbar-width: none; -ms-overflow-style: none; display: flex; flex-direction: column; gap: 16px; padding-right: 4px;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px;">
            <div>
                <div style="font-size: 24px; font-weight: 700; color: #303133;">{{ `${selectedWeekLabel} 周报完成情况` }}</div>
                <div style="font-size: 13px; color: #909399; margin-top: 6px;">{{ isLoading ? '正在加载本周任务快照...' : selectedWeekSummaryText }}</div>
            </div>
            <el-tag :type="overallStats.totalTaskCount ? 'success' : 'info'" effect="plain">{{ overallStats.totalTaskCount ? `完成率
                ${overallStats.completionRate}%` : '暂无任务' }}</el-tag>
        </div>
        <!-- 周报统计 -->
        <div
            style="display: grid; grid-template-columns: 156px minmax(398px, 448px) minmax(248px, 1fr); gap: 10px; align-items: start; min-height: 216px;">
            <ReportSummaryStatsPanel :overall-stats="props.overallStats" :group-stats-list="props.groupStatsList"
                scope-label="本周"></ReportSummaryStatsPanel>

            <ReportGroupPieLegendPanel :overall-stats="props.overallStats" :group-stats-list="props.groupStatsList" :pie-segments="props.pieSegments"
                :active-pie-group-name="props.activePieGroupName" @focus-group="emit('focus-group', $event)"></ReportGroupPieLegendPanel>
            <ReportCounterGroupProgressPanel :counter-group-progress-list="props.counterGroupProgressList"
                current-value-label="本周"></ReportCounterGroupProgressPanel>
        </div>
    </div>
</template>
