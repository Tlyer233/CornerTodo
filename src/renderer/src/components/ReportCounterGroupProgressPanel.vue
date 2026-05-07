<script setup lang="ts">
import { computed, ref, type CSSProperties } from 'vue'

interface CounterGroupProgressItem {
  groupId: string
  groupName: string
  color: string
  counterUnit: string
  totalValue: number
  todayValue: number
} // 计数组累计条只接收已经整理好的展示数据，避免子组件自己再去扫描历史任务树

const props = defineProps<{
  counterGroupProgressList: CounterGroupProgressItem[]
  currentValueLabel?: string
}>() // 计数组面板完全改成纯展示组件，父层只负责把累计值和今日值透传进来

const currentValueLabel = computed(() => props.currentValueLabel || '今') // 计数组默认仍展示“今”，周报仅在显式传参时切换成“本周”

const sortedCounterGroupProgressList = computed(() => [...props.counterGroupProgressList].sort((leftItem, rightItem) => rightItem.totalValue - leftItem.totalValue || leftItem.groupName.localeCompare(rightItem.groupName, 'zh-CN'))) // 计数组列表统一按累计总量降序显示，让更大的累计条自然排在前面

const maxCounterGroupTotalValue = computed(() => sortedCounterGroupProgressList.value.reduce((maxValue, counterGroupProgressItem) => Math.max(maxValue, counterGroupProgressItem.totalValue), 0)) // 所有计数组共享同一套最大累计值，保证每条进度条长度能直接反映相对比例
const visibleCounterGroupTooltipId = ref('') // 计数组名称只在真实被截断时显示 tooltip，避免短组名也反复弹提示

const formatCounterNumber = (counterValue: number) => {
  if (!Number.isFinite(counterValue)) return '0' // 非法数字统一回退成 0，避免面板上直接出现 NaN 破坏阅读
  return Number.isInteger(counterValue) ? `${counterValue}` : `${Number(counterValue.toFixed(1))}` // 计数值优先按整数展示，只有存在小数时才保留一位，保证 km 和篇数都保持紧凑
} // 计数组数值统一收口成简洁格式，避免不同位置各自格式化导致小数位不一致

const getCounterBarLabel = (counterGroupProgressItem: CounterGroupProgressItem) => `${formatCounterNumber(counterGroupProgressItem.totalValue)}${counterGroupProgressItem.counterUnit}/${currentValueLabel.value}:${formatCounterNumber(counterGroupProgressItem.todayValue)}${counterGroupProgressItem.counterUnit}` // 进度条内统一显示“累计/当前周期增量”，并保留单位，便于日报周报共用同一套结构

const getCounterTotalBarStyle = (counterGroupProgressItem: CounterGroupProgressItem): CSSProperties => ({
  width: `${maxCounterGroupTotalValue.value > 0 ? (counterGroupProgressItem.totalValue / maxCounterGroupTotalValue.value) * 100 : 0}%`,
  background: `linear-gradient(90deg, ${counterGroupProgressItem.color} 0%, ${counterGroupProgressItem.color} 100%)`
}) // 总量条宽度统一按“当前累计 / 最大累计”计算，让不同计数组的条长具备直观比例关系

const getCounterTodayBarStyle = (counterGroupProgressItem: CounterGroupProgressItem): CSSProperties => ({
  width: `${counterGroupProgressItem.todayValue > 0 && counterGroupProgressItem.totalValue > 0 ? Math.min(Math.max((counterGroupProgressItem.todayValue / counterGroupProgressItem.totalValue) * 100, 22), 100) : 0}%`,
  background: 'linear-gradient(90deg, rgba(132, 197, 255, 0) 0%, rgba(132, 197, 255, 0.18) 28%, rgba(132, 197, 255, 0.78) 78%, rgba(94, 176, 255, 0.96) 100%)'
}) // 今日新增段只有在今天确实有计数时才显示，并给一个更有成就感的最小展示宽度，避免真实占比太小时几乎看不见

const updateCounterGroupTooltipState = (event: MouseEvent, groupId: string) => {
  const counterGroupNameElement = event.currentTarget as HTMLElement | null // 计数组名 tooltip 直接测量当前名称节点，避免再为每一项单独维护 ref
  visibleCounterGroupTooltipId.value = counterGroupNameElement && counterGroupNameElement.scrollWidth > counterGroupNameElement.clientWidth ? groupId : '' // 只有真实省略时才给当前组打开 tooltip，交互口径和任务列表保持一致
}

const clearCounterGroupTooltipState = () => {
  visibleCounterGroupTooltipId.value = '' // 鼠标离开组名后立即关闭 tooltip，避免切换到下一项时残留旧提示
}
</script>

<template>
  <!-- 计数组 -->
  <div
    style="padding: 12px; border-radius: 18px; background: rgba(247, 249, 252, 0.9); border: 1px solid rgba(31, 35, 41, 0.06); box-sizing: border-box; min-height: 216px;">
    <div style="font-size: 18px; font-weight: 600; color: #303133; margin-bottom: 10px;">计数组</div>
    <!-- 没有计数组时直接展示空状态，避免右侧区域只剩一个空白卡片 -->
    <div v-if="!sortedCounterGroupProgressList.length" style="font-size: 12px; color: #909399; line-height: 1.7;">
      当前还没有计数组
    </div>
    <!-- 计数组列表最多展示 3 条，超出后允许滚轮滚动但继续隐藏滚动条，避免右侧卡片被无限撑高 -->
    <div v-else data-test-panel-scroll="true"
      style="display: flex; flex-direction: column;  max-height: 157px; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; -ms-overflow-style: none;">
      <div v-for="counterGroupProgressItem in sortedCounterGroupProgressList" :key="counterGroupProgressItem.groupId"
        style="display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 14px; background: #ffffff; border: 1px solid rgba(31, 35, 41, 0.06); box-sizing: border-box;">
        <div style="display: flex; align-items: center; gap: 6px; flex: 0 0 33.3333%; min-width: 0; max-width: 33.3333%;">
          <div style="display: flex; align-items: center; gap: 6px; min-width: 0; width: 100%;">
            <span style="display: inline-block; width: 8px; height: 8px; border-radius: 999px; flex-shrink: 0;"
              :style="{ background: counterGroupProgressItem.color }"></span>
            <el-tooltip :disabled="visibleCounterGroupTooltipId !== counterGroupProgressItem.groupId" :content="counterGroupProgressItem.groupName"
              placement="top" effect="light" popper-class="todo-text-tooltip" :show-after="60" :hide-after="0">
              <div @mouseenter="updateCounterGroupTooltipState($event, counterGroupProgressItem.groupId)" @mouseleave="clearCounterGroupTooltipState"
                style="display: inline-block; width: 100%; font-size: 13px; font-weight: 600; color: #303133; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                {{ counterGroupProgressItem.groupName }}
              </div>
            </el-tooltip>
          </div>
        </div>
        <div style="position: relative; flex: 0 0 66.6667%; min-width: 0; max-width: 66.6667%; height: 24px; overflow: visible;">
          <div style="position: relative; height: 100%; border-radius: 999px; min-width: 0; overflow: hidden; background: rgba(31, 35, 41, 0.06);"
            :style="getCounterTotalBarStyle(counterGroupProgressItem)">
            <div style="position: absolute; top: 0; right: 0; height: 100%; border-radius: 999px;"
              :style="getCounterTodayBarStyle(counterGroupProgressItem)"></div>
          </div>
          <div
            style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: flex-end; padding-left: 8px; padding-right: 8px; font-size: 12px; font-weight: 600; color: #3f475a; box-sizing: border-box; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
            {{ getCounterBarLabel(counterGroupProgressItem) }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
