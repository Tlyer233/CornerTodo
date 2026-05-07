<script setup lang="ts">
import type { CSSProperties } from 'vue'

interface TimeHeatHourCell {
  hour: number
  creationCount: number
  completionCount: number
  totalCount: number
} // 时间热力条固定按 24 个小时格展示，每格同时包含创建和完成两类事件计数

interface ActiveTimeTagItem {
  key: string
  text: string
  mode: 'left' | 'right' | 'hour'
  hour?: number
  layer: 'upper' | 'lower'
  color: string
  borderColor: string
  backgroundColor: string
} // 开始和结束标签只保留当前渲染所需字段，子组件不再关心任务实体本身

const props = defineProps<{
  timeHeatHourCells: TimeHeatHourCell[]
  maxTimeHeatHourCount: number
  activeGroupHours: number[]
  activeTimeTagItems: ActiveTimeTagItem[]
  selectedDateTaskLabel: string
  activeTaskCreationDateLabel: string | null
  activeTaskCreationHour: number | null
  activeTaskCompletedDateLabel: string | null
  activeTaskCompletedHour: number | null
}>() // 时间热力条只接收展示所需的热力数据和当前高亮时间点，避免组件继续依赖父页面其它状态

const getTimeHeatHourIntensity = (hourCell: TimeHeatHourCell) => {
  if (!props.maxTimeHeatHourCount || !hourCell.totalCount) return 0 // 当前没有任务热度时直接返回 0，避免出现无意义的颜色计算
  return hourCell.totalCount / props.maxTimeHeatHourCount
} // 每个小时格统一按该小时任务数占当天最热小时的比例计算热度强弱

const getTimeHeatHourBackgroundColor = (hourCell: TimeHeatHourCell) => {
  const intensity = getTimeHeatHourIntensity(hourCell)
  if (!intensity) return 'rgba(255, 247, 237, 0.32)' // 没有任务时使用极浅橙色底，保证整条时间带仍然完整但不抢视觉
  const opacity = 0.22 + intensity * 0.58
  return `rgba(251, 191, 114, ${opacity.toFixed(3)})` // 任务越多背景越深，统一使用橙色系小清新热度层级
} // 小时格背景色单独收口，后续如需微调配色只改这一处

const getTimeHeatHourCellStyle = (hourCell: TimeHeatHourCell): CSSProperties => {
  const containsActiveGroup = props.activeGroupHours.includes(hourCell.hour) // 当前选中组只要在这个小时有创建或完成事件，就给该小时格加一层组别高亮边框
  const containsActiveCreation = !!props.activeTaskCreationDateLabel && props.activeTaskCreationDateLabel === props.selectedDateTaskLabel && props.activeTaskCreationHour === hourCell.hour
  const containsActiveCompletion = !!props.activeTaskCompletedDateLabel && props.activeTaskCompletedDateLabel === props.selectedDateTaskLabel && props.activeTaskCompletedHour === hourCell.hour
  const border = containsActiveCreation || containsActiveCompletion ? '2px solid rgba(64, 158, 255, 0.72)' : containsActiveGroup ? '2px solid rgba(136, 84, 208, 0.92)' : '1px solid rgba(31, 35, 41, 0.06)' // 当前任务开始结束时段继续优先使用更明显的蓝色边框，其余选中组活跃小时改用紫色边框，避免和橙色背景混在一起
  return {
    position: 'relative',
    display: 'block',
    width: '100%',
    height: '30px',
    padding: '3px',
    borderRadius: '8px',
    border,
    background: getTimeHeatHourBackgroundColor(hourCell),
    boxShadow: 'none',
    overflow: 'hidden',
    boxSizing: 'border-box',
    transition: 'all 180ms ease'
  }
} // 小时格高亮逻辑继续由组件内部根据当前选中任务时间点计算，避免父组件传入展示函数

const getTimeHeatHourWatermarkStyle = (): CSSProperties => ({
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
}) // 小时水印样式保持原样，拆分组件后仍然直接内联到当前视图里

const getActiveTimeTagStyle = (activeTimeTagItem: ActiveTimeTagItem): CSSProperties => {
  const baseStyle = {
    position: 'absolute',
    zIndex: '2',
    color: activeTimeTagItem.color,
    borderColor: activeTimeTagItem.borderColor,
    backgroundColor: activeTimeTagItem.backgroundColor,
    top: activeTimeTagItem.layer === 'upper' ? '0' : '52px'
  } as CSSProperties
  if (activeTimeTagItem.mode === 'left') return { ...baseStyle, left: '0' } // 非当天开始时间继续固定贴在热力条左端，保持旧交互表现
  if (activeTimeTagItem.mode === 'right') return { ...baseStyle, right: '0' } // 未完成结束标签继续固定贴在右端，表达“今天结束时仍未完成”
  return { ...baseStyle, left: `${((activeTimeTagItem.hour ?? 0) + 0.5) / 24 * 100}%`, transform: 'translateX(-50%)' } // 命中当天小时的标签继续挂在时间条上下两层的对应位置
} // 开始和结束标签的定位样式继续在组件内部收口，避免父组件保留纯展示逻辑
</script>

<template>
  <!-- 时间条面板 -->
  <div style="padding: 14px 16px; border-radius: 18px; background: rgba(247, 249, 252, 0.9); border: 1px solid rgba(31, 35, 41, 0.06);">
    <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px;">
      <div style="font-size: 16px; font-weight: 600; color: #303133;">时间热力条</div>
    </div>
    <div style="position: relative; display: flex; flex-direction: column; gap: 6px; padding-top: 22px; padding-bottom: 24px;">
      <el-tag v-for="activeTimeTagItem in activeTimeTagItems" :key="activeTimeTagItem.key" size="small" effect="plain"
        :style="getActiveTimeTagStyle(activeTimeTagItem)">
        {{ activeTimeTagItem.text }}
      </el-tag>
      <div style="display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 3px;">
        <div v-for="hourCell in timeHeatHourCells" :key="`time-heat-hour-${hourCell.hour}`" :style="getTimeHeatHourCellStyle(hourCell)">
          <div :style="getTimeHeatHourWatermarkStyle()">{{ String(hourCell.hour).padStart(2, '0') }}</div>
        </div>
      </div>
    </div>
  </div>
</template>
