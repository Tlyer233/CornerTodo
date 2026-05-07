<script setup lang="ts">
import { computed, ref, type CSSProperties } from 'vue'

interface SummaryOverallStats {
    totalTaskCount: number
    completedTaskCount: number
    unfinishedTaskCount: number
    completionRate: number
} // 饼图中心文案只依赖整体完成率等基础统计字段，避免把父组件的其它展示状态一并耦合进来

interface SummaryGroupStats {
    groupName: string
    color: string
    mainTaskCount: number
    completedMainTaskCount: number
    subtaskCount: number
    completedSubtaskCount: number
} // 图例项只需要组名、颜色与任务计数，单独在子组件内声明可让接口边界更清晰

interface SummaryPieSegment {
    groupName: string
    color: string
    count: number
    percent: number
    startAngle: number
    endAngle: number
    midAngle: number
} // 饼图扇区只关心渲染路径和高亮动画所需的几何数据，避免子组件再去推导额外结构

const props = defineProps<{
    overallStats: SummaryOverallStats
    groupStatsList: SummaryGroupStats[]
    pieSegments: SummaryPieSegment[]
    activePieGroupName: string
}>() // 饼图+图例区域完全改成纯展示子组件，父层只负责把当前统计结果和高亮目标传进来

const emit = defineEmits<{
    (e: 'focus-group', groupName: string): void
}>() // 子组件内的点击动作仍只回传组名，保持和原父组件一致的交互协议

const pieCenterX = 120 // 饼图圆心 X 继续固定在 viewBox 中心，保证抽离前后的图形坐标不变
const pieCenterY = 120 // 饼图圆心 Y 继续固定在 viewBox 中心，避免抽离后扇区路径出现偏移
const pieRadius = 113 // 饼图半径保留当前 3px 安全边设置，保证阴影和外移效果不会贴边
const pieSliceOffset = 4 // 激活扇区外移距离继续保持紧凑值，避免放大后的圆盘被裁切
const showActivePieGroupTooltip = ref(false) // 饼图中心组名只在真实省略时才显示 tooltip，避免短文案悬浮噪音
const visiblePieLegendTooltipGroupName = ref('') // 图例区只允许当前 hover 且被截断的组名显示 tooltip，避免多个提示同时出现

const activePieSegment = computed(() => props.pieSegments.find(segment => segment.groupName === props.activePieGroupName) || null) // 当前高亮扇区在子组件内就地计算，方便中心文案直接复用

const getGroupTaskCount = (groupStats: SummaryGroupStats) => groupStats.mainTaskCount + groupStats.subtaskCount // 图例中的任务总数继续按主任务和子任务合并展示，保持原先口径不变

const getPieLegendItemStyle = (groupStats: SummaryGroupStats): CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 10px',
    borderRadius: '12px',
    border: props.activePieGroupName === groupStats.groupName ? `1px solid ${groupStats.color}` : '1px solid rgba(31, 35, 41, 0.08)',
    background: props.activePieGroupName === groupStats.groupName ? 'rgba(64, 158, 255, 0.08)' : '#ffffff',
    boxShadow: props.activePieGroupName === groupStats.groupName ? '0 6px 14px rgba(64, 158, 255, 0.14)' : 'none',
    cursor: 'pointer',
    transition: 'all 180ms ease'
}) // 图例高亮样式保留在子组件内部闭环，父层无需感知这些展示细节

const getColorDotStyle = (color: string, size: string): CSSProperties => ({
    display: 'inline-block',
    width: size,
    height: size,
    borderRadius: '999px',
    background: color,
    flexShrink: '0'
}) // 图例色点样式继续由子组件统一生成，避免父层为纯视觉逻辑暴露额外函数

const getPieSegmentPath = (segment: SummaryPieSegment) => {
    if (!segment.count) return '' // 零任务组别不渲染扇区路径，只在图例里保留入口即可
    if (segment.percent >= 100) return `M ${pieCenterX} ${pieCenterY} m 0 -${pieRadius} a ${pieRadius} ${pieRadius} 0 1 1 0 ${pieRadius * 2} a ${pieRadius} ${pieRadius} 0 1 1 0 -${pieRadius * 2}` // 单一分组占满全天时直接退化成整圆，避免起止角重合导致扇区不可见
    const startRadian = (Math.PI / 180) * segment.startAngle
    const endRadian = (Math.PI / 180) * segment.endAngle
    const startX = pieCenterX + pieRadius * Math.cos(startRadian)
    const startY = pieCenterY + pieRadius * Math.sin(startRadian)
    const endX = pieCenterX + pieRadius * Math.cos(endRadian)
    const endY = pieCenterY + pieRadius * Math.sin(endRadian)
    const largeArcFlag = segment.endAngle - segment.startAngle > 180 ? 1 : 0
    return `M ${pieCenterX} ${pieCenterY} L ${startX} ${startY} A ${pieRadius} ${pieRadius} 0 ${largeArcFlag} 1 ${endX} ${endY} Z` // 扇区路径公式直接沿用原实现，确保抽离前后视觉一致
}

const getPieSegmentStyle = (segment: SummaryPieSegment) => {
    const isActive = props.activePieGroupName === segment.groupName
    const translateX = isActive ? Math.cos((Math.PI / 180) * segment.midAngle) * pieSliceOffset : 0
    const translateY = isActive ? Math.sin((Math.PI / 180) * segment.midAngle) * pieSliceOffset : 0
    return {
        cursor: segment.count ? 'pointer' : 'default',
        transition: 'transform 180ms ease, filter 180ms ease',
        transform: `translate(${translateX}px, ${translateY}px)`,
        transformOrigin: 'center',
        filter: isActive ? 'drop-shadow(0 8px 12px rgba(31, 35, 41, 0.2))' : 'none'
    }
} // 扇区高亮和位移动画继续在子组件内部计算，父层无需维护这类纯展示派生逻辑

const isTextOverflow = (event: MouseEvent) => {
    const textElement = event.currentTarget as HTMLElement | null // tooltip 溢出判断统一直接测量当前文字节点，避免为不同文案分别维护 ref
    return !!textElement && textElement.scrollWidth > textElement.clientWidth // 只有真实被省略时才显示 tooltip，保持和项目里其它文本节点一致
}

const updateActivePieGroupTooltipState = (event: MouseEvent) => {
    showActivePieGroupTooltip.value = isTextOverflow(event) // 饼图中心组名 hover 时即时判断是否溢出，避免固定显示 tooltip
}

const clearActivePieGroupTooltipState = () => {
    showActivePieGroupTooltip.value = false // 鼠标离开中心组名后立即关闭 tooltip，避免提示残留在界面上
}

const updatePieLegendTooltipState = (event: MouseEvent, groupName: string) => {
    visiblePieLegendTooltipGroupName.value = isTextOverflow(event) ? groupName : '' // 图例仅在当前组名被截断时才打开对应 tooltip，避免短名字也弹提示
}

const clearPieLegendTooltipState = () => {
    visiblePieLegendTooltipGroupName.value = '' // 鼠标离开图例组名后立即清空 tooltip 目标，避免切换 hover 时状态串位
}

const handlePieSegmentClick = (groupName: string) => {
    emit('focus-group', groupName) // 点击饼图扇区时继续只回传组名，让父层统一维护高亮状态
}

const handlePieLegendClick = (groupName: string) => {
    emit('focus-group', groupName) // 点击图例时同样只回传组名，保持饼图与图例共用一条交互链路
}
</script>

<template>
    <!-- 饼状图 -->
    <div
        style="height: 216px; padding: 10px; border-radius: 18px; background: rgba(247, 249, 252, 0.9); border: 1px solid rgba(31, 35, 41, 0.06); display: flex; align-items: stretch; box-sizing: border-box;">
        <div style="font-size: 18px; font-weight: 600; color: #303133; margin-bottom: 10px;">普通组</div>
        <!-- 放大后的饼图改为在左侧预留独立安全宽度，避免再靠图例列自身偏移时出现遮挡 -->
        <div style="display: flex; align-items: center; justify-content: center; flex: 0 0 220px; min-width: 220px; margin-right: 8px;">
            <div style="position: relative; width: 202px; height: 202px;">
                <svg viewBox="0 0 240 240" width="202" height="202">
                    <circle cx="120" cy="120" r="113" fill="#f3f6fb"></circle>
                    <path v-for="segment in props.pieSegments.filter(item => item.count > 0)" :key="segment.groupName" :d="getPieSegmentPath(segment)"
                        :fill="segment.color" :style="getPieSegmentStyle(segment)" @click="handlePieSegmentClick(segment.groupName)"></path>
                    <circle cx="120" cy="120" r="52" fill="#ffffff"></circle>
                </svg>
                <div style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none;">
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 4px;">
                        <el-tooltip :disabled="!showActivePieGroupTooltip" :content="activePieSegment ? activePieSegment.groupName : '整体'"
                            placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
                            <div @mouseenter="updateActivePieGroupTooltipState($event)" @mouseleave="clearActivePieGroupTooltipState"
                                style="max-width: 74px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: #909399; pointer-events: auto;">
                                {{ activePieSegment ? activePieSegment.groupName : '整体' }}
                            </div>
                        </el-tooltip>
                        <div style="font-size: 22px; font-weight: 700; color: #303133;">{{ activePieSegment ?
                            `${activePieSegment.percent}%` :
                            `${props.overallStats.completionRate}%` }}</div>
                        <div style="font-size: 11px; color: #b1b8c2;">{{ activePieSegment ? `${activePieSegment.count} 个任务` : '完成率' }}
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <!-- 图例 -->
        <div style="display: flex; flex-direction: column; flex: 0 0 164px; min-width: 164px; max-width: 164px;">
            <div data-test-panel-scroll="true"
                style="flex: 1; min-height: 0; overflow: auto; scrollbar-width: none; -ms-overflow-style: none; display: flex; flex-direction: column; padding-right: 2px;">
                <div v-for="groupStats in props.groupStatsList" :key="groupStats.groupName" :style="getPieLegendItemStyle(groupStats)"
                    @click="handlePieLegendClick(groupStats.groupName)">
                    <span :style="getColorDotStyle(groupStats.color, '10px')"></span>
                    <!-- 图例项改成单行布局后，剩余宽度优先留给组名，右侧两个 tag 再走固定宽度避免数字长短抖动 -->
                    <div style="flex: 1; min-width: 0;">
                        <el-tooltip :disabled="visiblePieLegendTooltipGroupName !== groupStats.groupName" :content="groupStats.groupName"
                            placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
                            <div @mouseenter="updatePieLegendTooltipState($event, groupStats.groupName)" @mouseleave="clearPieLegendTooltipState"
                                style="height: 22px; line-height: 22px; font-size: 12px; font-weight: 600; color: #303133; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                                {{ groupStats.groupName }}
                            </div>
                        </el-tooltip>
                    </div>
                    <div
                        style="height: 22px; line-height: 22px; width: 28px; border-radius: 999px; background: rgba(144, 147, 153, 0.12); color: #606266; font-size: 12px; flex-shrink: 0; text-align: center;">
                        {{ `${getGroupTaskCount(groupStats)}` }}</div>
                    <div
                        style="height: 22px; line-height: 22px; width: 42px; border-radius: 999px; background: rgba(64, 158, 255, 0.12); color: #409eff; font-size: 12px; font-weight: 600; flex-shrink: 0; text-align: center;">
                        {{`${props.pieSegments.find(segment =>
                            segment.groupName ===
                            groupStats.groupName)?.percent || 0}%`}}</div>
                </div>
            </div>
        </div>
    </div>
</template>
