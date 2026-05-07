<script setup lang="ts">
import type { CSSProperties } from 'vue'

interface WeekHeatDayCell {
    dayIndex: number
    watermarkText: string
    taskCount: number
} // 星期热力条固定只展示 7 个星期块，每格只依赖索引、水印文案和当天任务量

interface ActiveWeekTagItem {
    key: string
    text: string
    mode: 'left' | 'right' | 'day'
    dayIndex?: number
    layer: 'upper' | 'lower'
    color: string
    borderColor: string
    backgroundColor: string
} // 周报开始和结束标签继续保持纯展示结构，组件内部只负责定位和渲染

const props = defineProps<{
    weekHeatDayCells: WeekHeatDayCell[]
    maxWeekHeatDayTaskCount: number
    activeGroupDayIndexes: number[]
    activeWeekTagItems: ActiveWeekTagItem[]
}>() // 星期热力条只接收热力格和标签数据，避免继续依赖父页面其它状态

const getWeekHeatDayIntensity = (dayCell: WeekHeatDayCell) => {
    if (!props.maxWeekHeatDayTaskCount || !dayCell.taskCount) return 0 // 当前周没有任务热度时直接返回 0，避免出现无意义的颜色梯度
    return dayCell.taskCount / props.maxWeekHeatDayTaskCount
} // 每个星期块统一按当天任务量占本周最热日的比例计算热度强弱

const getWeekHeatDayBackgroundColor = (dayCell: WeekHeatDayCell) => {
    const intensity = getWeekHeatDayIntensity(dayCell)
    if (!intensity) return 'rgba(255, 247, 237, 0.32)' // 没有任务时使用极浅橙色底，保留整条周带的完整感
    const opacity = 0.22 + intensity * 0.58
    return `rgba(251, 191, 114, ${opacity.toFixed(3)})`
} // 星期块背景色继续沿用橙色系热力层级，和日报时间热力条维持同一视觉语义

const getWeekHeatDayCellStyle = (dayCell: WeekHeatDayCell): CSSProperties => {
    const containsActiveGroup = props.activeGroupDayIndexes.includes(dayCell.dayIndex) // 当前选中组只要在这一天有创建或完成事件，就给对应星期块加一层组别高亮边框
    const containsActiveTag = props.activeWeekTagItems.some(activeWeekTagItem => activeWeekTagItem.mode === 'day' && activeWeekTagItem.dayIndex === dayCell.dayIndex) // 当前选中任务的开始或结束标签命中这一天时，优先使用更明显的蓝色边框
    const border = containsActiveTag ? '2px solid rgba(64, 158, 255, 0.72)' : containsActiveGroup ? '2px solid rgba(136, 84, 208, 0.92)' : '1px solid rgba(31, 35, 41, 0.06)'
    return {
        position: 'relative',
        display: 'block',
        width: '100%',
        height: '30px',
        padding: '3px',
        borderRadius: '8px',
        border,
        background: getWeekHeatDayBackgroundColor(dayCell),
        boxShadow: 'none',
        overflow: 'hidden',
        boxSizing: 'border-box',
        transition: 'all 180ms ease'
    }
} // 星期块高亮优先级继续收口在组件内部，避免父层传入过多纯样式逻辑

const getWeekHeatDayWatermarkStyle = (): CSSProperties => ({
    position: 'absolute',
    left: '50%',
    top: '50%',
    transform: 'translate(-50%, -50%)',
    width: '100%',
    textAlign: 'center',
    fontSize: '14px',
    fontWeight: '700',
    letterSpacing: '0.5px',
    color: 'rgba(146, 98, 42, 0.38)',
    pointerEvents: 'none',
    userSelect: 'none',
    whiteSpace: 'nowrap',
    overflow: 'hidden'
}) // 星期块默认只展示中文星期水印，尺寸压到和时间热力条更接近

const getActiveWeekTagStyle = (activeWeekTagItem: ActiveWeekTagItem): CSSProperties => {
    const baseStyle = {
        position: 'absolute',
        zIndex: '2',
        color: activeWeekTagItem.color,
        borderColor: activeWeekTagItem.borderColor,
        backgroundColor: activeWeekTagItem.backgroundColor,
        top: activeWeekTagItem.layer === 'upper' ? '0' : '52px'
    } as CSSProperties
    if (activeWeekTagItem.mode === 'left') return { ...baseStyle, left: '0' } // 创建时间不在本周时继续固定贴在左端，表达“本周之前开始”
    if (activeWeekTagItem.mode === 'right') return { ...baseStyle, right: '0' } // 右端结束标签固定贴住热力条最右边缘，同时顶边紧贴“日”这一格的底边，和时间热力条右端口径保持一致
    return { ...baseStyle, left: `${((activeWeekTagItem.dayIndex ?? 0) + 0.5) / 7 * 100}%`, transform: 'translateX(-50%)' } // 星期块改成 7 等宽长方形后，中间标签直接按整行七等分的中心点定位即可
} // 星期热力条标签定位统一在组件内部收口，父层只负责给出 dayIndex 或左右端模式
</script>

<template>
    <!-- 星期热力条面板 -->
    <div style="padding: 14px 16px; border-radius: 18px; background: rgba(247, 249, 252, 0.9); border: 1px solid rgba(31, 35, 41, 0.06);">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px;">
            <div style="font-size: 16px; font-weight: 600; color: #303133;">星期热力条</div>
        </div>
        <div style="position: relative; display: flex; flex-direction: column; gap: 6px; padding-top: 22px; padding-bottom: 26px;">
            <el-tag v-for="activeWeekTagItem in activeWeekTagItems" :key="activeWeekTagItem.key" size="small" effect="plain"
                :style="getActiveWeekTagStyle(activeWeekTagItem)">
                {{ activeWeekTagItem.text }}
            </el-tag>
            <div style="display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; width: 100%;">
                <div v-for="dayCell in weekHeatDayCells" :key="`week-heat-day-${dayCell.dayIndex}`" :style="getWeekHeatDayCellStyle(dayCell)">
                    <div :style="getWeekHeatDayWatermarkStyle()">{{ dayCell.watermarkText }}</div>
                </div>
            </div>
        </div>
    </div>
</template>
