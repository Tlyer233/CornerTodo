<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'

interface SummaryOverallStats {
    totalTaskCount: number
    completedTaskCount: number
    unfinishedTaskCount: number
    completionRate: number
} // 左侧统计卡只关心总数、完成数和未完成数，保持和父层总览口径一致

interface SummaryGroupStats {
    groupName: string
    color: string
    mainTaskCount: number
    completedMainTaskCount: number
    subtaskCount: number
    completedSubtaskCount: number
} // 左侧统计卡只需要组名和主子任务计数来推导新增、完成、遗留三个排行

const props = defineProps<{
    overallStats: SummaryOverallStats
    groupStatsList: SummaryGroupStats[]
    scopeLabel?: string
}>() // 左侧统计区域抽成独立组件后只接收展示所需的最小数据集，避免继续耦合其它面板状态

const scopeLabel = computed(() => props.scopeLabel || '今日') // 统计卡默认仍然沿用“今日”口径，周报只在显式传参时切成“本周”

const getGroupTaskCount = (groupStats: SummaryGroupStats) => groupStats.mainTaskCount + groupStats.subtaskCount // “新增最多”继续按主任务和子任务总和计算，和饼图统计口径保持一致

const getGroupCompletedTaskCount = (groupStats: SummaryGroupStats) => groupStats.completedMainTaskCount + groupStats.completedSubtaskCount // “完成最多”继续按已完成节点总数计算，避免主子任务拆开后展示口径不一致

const getGroupUnfinishedTaskCount = (groupStats: SummaryGroupStats) => Math.max(getGroupTaskCount(groupStats) - getGroupCompletedTaskCount(groupStats), 0) // “遗留最多”直接用总量减完成量，保证和顶部整体进度一致

const rankedTotalGroupStatsList = computed(() => [...props.groupStatsList].sort((leftGroupStats, rightGroupStats) => getGroupTaskCount(rightGroupStats) - getGroupTaskCount(leftGroupStats) || leftGroupStats.groupName.localeCompare(rightGroupStats.groupName, 'zh-CN'))) // 新增排行优先按任务总量降序，再用组名兜底保证并列时顺序稳定

const rankedCompletedGroupStatsList = computed(() => [...props.groupStatsList].sort((leftGroupStats, rightGroupStats) => getGroupCompletedTaskCount(rightGroupStats) - getGroupCompletedTaskCount(leftGroupStats) || getGroupTaskCount(rightGroupStats) - getGroupTaskCount(leftGroupStats) || leftGroupStats.groupName.localeCompare(rightGroupStats.groupName, 'zh-CN'))) // 完成排行先比完成数，再比总任务量，尽量让更“重”的组排在前面

const rankedUnfinishedGroupStatsList = computed(() => [...props.groupStatsList].sort((leftGroupStats, rightGroupStats) => getGroupUnfinishedTaskCount(rightGroupStats) - getGroupUnfinishedTaskCount(leftGroupStats) || getGroupTaskCount(rightGroupStats) - getGroupTaskCount(leftGroupStats) || leftGroupStats.groupName.localeCompare(rightGroupStats.groupName, 'zh-CN'))) // 遗留排行先比未完成数，再比总任务量，保证 tooltip 和行内主展示顺序一致

const displayTotalRankedGroupStatsList = computed(() => rankedTotalGroupStatsList.value.filter(groupStats => getGroupTaskCount(groupStats) > 0)) // 新增 tooltip 只展示当天真实出现过任务的组，避免零任务占位组混进说明

const displayCompletedRankedGroupStatsList = computed(() => rankedCompletedGroupStatsList.value.filter(groupStats => getGroupTaskCount(groupStats) > 0)) // 完成 tooltip 保留所有有任务的组，即使完成数为 0 也继续展示，和示例口径保持一致

const displayUnfinishedRankedGroupStatsList = computed(() => rankedUnfinishedGroupStatsList.value.filter(groupStats => getGroupTaskCount(groupStats) > 0)) // 遗留 tooltip 同样展示所有有任务的组，让排序说明覆盖完整任务分布

const topTotalGroupStats = computed(() => rankedTotalGroupStatsList.value.find(groupStats => getGroupTaskCount(groupStats) > 0) || null) // 新增主展示没有正向数据时直接回退为空，避免把零任务组误显示成第一名

const topCompletedGroupStats = computed(() => rankedCompletedGroupStatsList.value.find(groupStats => getGroupCompletedTaskCount(groupStats) > 0) || null) // 完成主展示只显示真实有完成量的组，没人完成时回退成暂无

const topUnfinishedGroupStats = computed(() => rankedUnfinishedGroupStatsList.value.find(groupStats => getGroupUnfinishedTaskCount(groupStats) > 0) || null) // 遗留主展示只显示真实有遗留量的组，避免零任务组进入主卡

const getTooltipWatermarkStyle = (watermarkText: '↑' | '↓'): CSSProperties => ({ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%) scale(1.45, 1.7)', width: '100%', textAlign: 'center', fontSize: '108px', fontWeight: '700', lineHeight: '1', color: watermarkText === '↑' ? 'rgba(64, 158, 255, 0.08)' : 'rgba(217, 123, 123, 0.08)', pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }) // tooltip 背景统一复用更宽更高的淡水印箭头，既能表达排序方向又不会抢正文内容
</script>

<template>
    <!-- 左侧统计摘要卡 -->
    <div
        style="height: 216px; padding: 10px; border-radius: 18px; background: rgba(247, 249, 252, 0.9); border: 1px solid rgba(31, 35, 41, 0.06); box-sizing: border-box; display: flex; flex-direction: column; ">
        <!-- 整体进度 -->
        <el-tooltip placement="left" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
            <template #content>
                <div style="position: relative; min-width: 232px; padding: 10px 12px; overflow: hidden;">
                    <div style="position: relative; display: flex; flex-direction: column; gap: 4px;">
                        <div style="font-size: 12px; font-weight: 600; color: #303133;">整体进度</div>
                        <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; color: #606266;">
                            <span>{{ `${scopeLabel}总任务数` }}</span>
                            <span style="color: #303133; font-weight: 700;">{{ props.overallStats.totalTaskCount }}</span>
                        </div>
                        <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; color: #606266;">
                            <span>已完成</span>
                            <span style="color: #67c23a; font-weight: 700;">{{ props.overallStats.completedTaskCount }}</span>
                        </div>
                        <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; color: #606266;">
                            <span>未完成</span>
                            <span style="color: #d97b7b; font-weight: 700;">{{ props.overallStats.unfinishedTaskCount }}</span>
                        </div>
                    </div>
                </div>
            </template>
            <div
                style="display: flex; flex: 1; min-height: 0; flex-direction: column; justify-content: center; padding: 6px 10px; border-radius: 12px; border: 1px solid rgba(31, 35, 41, 0.08); background: #ffffff; box-sizing: border-box; cursor: default;">
                <div
                    style="height: 16px; line-height: 16px; font-size: 11px; font-weight: 500; color: #909399; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                    整体情况
                </div>
                <div style="display: flex; align-items: center; justify-content: center; width: 100%; margin-top: 0;">
                    <div
                        style="display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; column-gap: 6px; width: 100%; height: 20px; padding: 0 8px; border-radius: 999px; background: linear-gradient(90deg, rgba(144, 147, 153, 0.12) 0%, rgba(103, 194, 58, 0.08) 52%, rgba(217, 123, 123, 0.08) 100%); border: 1px solid rgba(31, 35, 41, 0.06); box-sizing: border-box;">
                        <span style="color: #303133; font-size: 12px; font-weight: 700; text-align: center;">{{ `${props.overallStats.totalTaskCount}`
                        }}</span>
                        <span style="color: rgba(144, 147, 153, 0.68); font-size: 11px; font-weight: 600; text-align: center;">|</span>
                        <span style="color: #67c23a; font-size: 12px; font-weight: 700; text-align: center;">{{
                            `${props.overallStats.completedTaskCount}`
                        }}</span>
                        <span style="color: rgba(144, 147, 153, 0.68); font-size: 11px; font-weight: 600; text-align: center;">|</span>
                        <span style="color: #d97b7b; font-size: 12px; font-weight: 700; text-align: center;">{{
                            `${props.overallStats.unfinishedTaskCount}`
                        }}</span>
                    </div>
                </div>
            </div>
        </el-tooltip>
        <!-- 新增最多 -->
        <el-tooltip placement="left" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
            <template #content>
                <div style="position: relative; min-width: 244px; padding: 10px 12px; overflow: hidden;">
                    <div :style="getTooltipWatermarkStyle('↑')">↑</div>
                    <div v-if="topTotalGroupStats" style="position: relative; display: flex; flex-direction: column; gap: 4px;">
                        <div style="font-size: 12px; font-weight: 600; color: #303133;">{{ `${scopeLabel}新增数排序` }}</div>
                        <div v-for="groupStats in displayTotalRankedGroupStatsList" :key="`total-${groupStats.groupName}`"
                            style="display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; color: #606266;">
                            <span style="min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">{{ groupStats.groupName
                                }}</span>
                            <span style="color: #409eff; font-weight: 700; flex-shrink: 0;">{{ getGroupTaskCount(groupStats) }}</span>
                        </div>
                    </div>
                    <div v-else style="position: relative; font-size: 12px; color: #909399; line-height: 1.6; white-space: nowrap;">{{ `${scopeLabel}暂无任务` }}</div>
                </div>
            </template>
            <div
                style="display: flex; flex: 1; min-height: 0; flex-direction: column; justify-content: center; padding: 6px 10px; border-radius: 12px; border: 1px solid rgba(31, 35, 41, 0.08); background: #ffffff; box-sizing: border-box; cursor: default;">
                <div style="height: 16px; line-height: 16px; font-size: 11px; font-weight: 500; color: #909399;">
                    新增最多
                </div>
                <div style="display: flex; align-items: center; gap: 8px; margin-top: 1px;">
                    <div
                        style="flex: 1; min-width: 0; height: 20px; line-height: 20px; font-size: 12px; font-weight: 600; color: #303133; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        {{ topTotalGroupStats ? topTotalGroupStats.groupName : '暂无' }}
                    </div>
                    <div
                        style="height: 22px; line-height: 22px; min-width: 28px; padding: 0 8px; border-radius: 999px; background: rgba(64, 158, 255, 0.12); color: #409eff; font-size: 12px; font-weight: 600; flex-shrink: 0; text-align: center; box-sizing: border-box;">
                        {{ `${topTotalGroupStats ? getGroupTaskCount(topTotalGroupStats) : 0}` }}
                    </div>
                </div>
            </div>
        </el-tooltip>
        <!-- 完成最多 -->
        <el-tooltip placement="left" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
            <template #content>
                <div style="position: relative; min-width: 244px; padding: 10px 12px; overflow: hidden;">
                    <div :style="getTooltipWatermarkStyle('↑')">↑</div>
                    <div v-if="topCompletedGroupStats" style="position: relative; display: flex; flex-direction: column; gap: 4px;">
                        <div style="font-size: 12px; font-weight: 600; color: #303133;">{{ `${scopeLabel}完成数排序` }}</div>
                        <div v-for="groupStats in displayCompletedRankedGroupStatsList" :key="`completed-${groupStats.groupName}`"
                            style="display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; color: #606266;">
                            <span style="min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">{{ groupStats.groupName
                                }}</span>
                            <span style="color: #67c23a; font-weight: 700; flex-shrink: 0;">{{
                                `${getGroupCompletedTaskCount(groupStats)}/${getGroupTaskCount(groupStats)}` }}</span>
                        </div>
                    </div>
                    <div v-else style="position: relative; font-size: 12px; color: #909399; line-height: 1.6; white-space: nowrap;">{{ `${scopeLabel}暂无已完成任务` }}</div>
                </div>
            </template>
            <div
                style="display: flex; flex: 1; min-height: 0; flex-direction: column; justify-content: center; padding: 6px 10px; border-radius: 12px; border: 1px solid rgba(31, 35, 41, 0.08); background: #ffffff; box-sizing: border-box; cursor: default;">
                <div style="height: 16px; line-height: 16px; font-size: 11px; font-weight: 500; color: #909399;">
                    完成最多
                </div>
                <div style="display: flex; align-items: center; gap: 8px; margin-top: 1px;">
                    <div
                        style="flex: 1; min-width: 0; height: 20px; line-height: 20px; font-size: 12px; font-weight: 600; color: #303133; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        {{ topCompletedGroupStats ? topCompletedGroupStats.groupName : '暂无' }}
                    </div>
                    <div
                        style="height: 22px; line-height: 22px; min-width: 28px; padding: 0 8px; border-radius: 999px; background: rgba(103, 194, 58, 0.12); color: #67c23a; font-size: 12px; font-weight: 600; flex-shrink: 0; text-align: center; box-sizing: border-box;">
                        {{ `${topCompletedGroupStats ? getGroupCompletedTaskCount(topCompletedGroupStats) : 0}` }}
                    </div>
                </div>
            </div>
        </el-tooltip>
        <!-- 遗留最多 -->
        <el-tooltip placement="left" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
            <template #content>
                <div style="position: relative; min-width: 244px; padding: 10px 12px; overflow: hidden;">
                    <div :style="getTooltipWatermarkStyle('↓')">↓</div>
                    <div v-if="topUnfinishedGroupStats" style="position: relative; display: flex; flex-direction: column; gap: 4px;">
                        <div style="font-size: 12px; font-weight: 600; color: #303133;">{{ `${scopeLabel}未完成数排序` }}</div>
                        <div v-for="groupStats in displayUnfinishedRankedGroupStatsList" :key="`unfinished-${groupStats.groupName}`"
                            style="display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; color: #606266;">
                            <span style="min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">{{ groupStats.groupName
                                }}</span>
                            <span style="color: #d97b7b; font-weight: 700; flex-shrink: 0;">{{
                                `${getGroupUnfinishedTaskCount(groupStats)}/${getGroupTaskCount(groupStats)}` }}</span>
                        </div>
                    </div>
                    <div v-else style="position: relative; font-size: 12px; color: #909399; line-height: 1.6; white-space: nowrap;">{{ `${scopeLabel}暂无遗留任务` }}</div>
                </div>
            </template>
            <div
                style="display: flex; flex: 1; min-height: 0; flex-direction: column; justify-content: center; padding: 6px 10px; border-radius: 12px; border: 1px solid rgba(31, 35, 41, 0.08); background: #ffffff; box-sizing: border-box; cursor: default;">
                <div style="height: 16px; line-height: 16px; font-size: 11px; font-weight: 500; color: #909399;">
                    遗留最多
                </div>
                <div style="display: flex; align-items: center; gap: 8px; margin-top: 1px;">
                    <div
                        style="flex: 1; min-width: 0; height: 20px; line-height: 20px; font-size: 12px; font-weight: 600; color: #303133; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        {{ topUnfinishedGroupStats ? topUnfinishedGroupStats.groupName : '暂无' }}
                    </div>
                    <div
                        style="height: 22px; line-height: 22px; min-width: 28px; padding: 0 8px; border-radius: 999px; background: rgba(217, 123, 123, 0.12); color: #d97b7b; font-size: 12px; font-weight: 600; flex-shrink: 0; text-align: center; box-sizing: border-box;">
                        {{ `${topUnfinishedGroupStats ? getGroupUnfinishedTaskCount(topUnfinishedGroupStats) : 0}` }}
                    </div>
                </div>
            </div>
        </el-tooltip>
    </div>
</template>
