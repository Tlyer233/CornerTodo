<script setup lang="ts">
import { computed, ref } from 'vue'

interface CalendarGroupTag {
    groupName: string
    color: string
    taskCount: number
} // 月历未来如果需要恢复统计展示，继续沿用当前极简分组结构即可

interface CalendarDayStats {
    totalTaskCount: number
    completionRate: number
    topGroups: CalendarGroupTag[]
} // 当前父层仍会下发日统计，因此这里保留接口定义保证组件契约不变

interface CalendarWeekStats {
    isoWeekKey: string
    weekNumber: number
    totalTaskCount: number
    completionRate: number
    topGroups: CalendarGroupTag[]
} // 周报列仍需要周序号，因此这里继续保留周统计接口

interface CalendarDayCell {
    date: Date
    dateKey: string
    dayNumber: number
    isCurrentMonth: boolean
    dayStats: CalendarDayStats
} // 日期格当前只展示日期本身，因此单元格结构缩到只保留日期和“是否本月”标记

interface CalendarWeekRow {
    rowKey: string
    weekKey: string
    weekStats: CalendarWeekStats
    dayCells: CalendarDayCell[]
    firstDayTime: number
} // 月历仍按周输出，每行固定 7 个日期格加 1 个周次按钮

const props = defineProps<{
    displayedMonth: Date
    selectedDate: Date
    reportViewMode: 'day' | 'week'
    selectedWeekKey: string
    dayStatsMap: Record<string, CalendarDayStats>
    weekStatsMap: Record<string, CalendarWeekStats>
    existingDateKeys: string[]
}>() // 组件继续只做展示和交互透传，父层状态结构无需跟着本轮需求再改

const emit = defineEmits<{
    (event: 'navigate-month', offset: number): void
    (event: 'go-today'): void
    (event: 'select-day', date: Date): void
    (event: 'select-week', weekKey: string): void
}>() // 所有业务动作依旧只往上抛，避免月历组件内部偷偷改父层状态

const hoveredWeekKey = ref('') // 整周边框高亮只在周次按钮悬停时生效，因此 hover 状态单独由周次按钮维护

const weekdayHeaders = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'] // 周表头继续固定为周一到周日

const normalizeDate = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()) // 所有日期比较都统一去掉时分秒，避免时间部分影响选中态

const addDays = (date: Date, offset: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset) // 月历网格需要按天平移日期，因此这里保留一个最小工具函数

const createDateKey = (date: Date) => `${date.getFullYear()}_${date.getMonth() + 1}_${date.getDate()}` // 日期键继续沿用项目既有的 YYYY_M_D 口径

const getWeekdayIndex = (date: Date) => (date.getDay() + 6) % 7 // 将原生周日开头改成周一开头，和当前月历列顺序保持一致

const getWeekStart = (date: Date) => addDays(normalizeDate(date), -getWeekdayIndex(date)) // 任意日期都统一回落到该周周一，便于生成完整周行

const getISOWeekInfo = (date: Date) => {
    const normalizedDate = normalizeDate(date) // ISO 周计算统一只按自然日进行，避免时间部分造成跨天误差
    const targetDate = addDays(normalizedDate, 3 - getWeekdayIndex(normalizedDate)) // ISO 周按周四归属年份判定，因此先平移到本周周四
    const firstThursday = new Date(targetDate.getFullYear(), 0, 4)
    const normalizedFirstThursday = addDays(firstThursday, 3 - getWeekdayIndex(firstThursday))
    const weekNumber = 1 + Math.round((targetDate.getTime() - normalizedFirstThursday.getTime()) / 604800000)
    const isoYear = targetDate.getFullYear()
    return {
        isoWeekKey: `${isoYear}-W${String(weekNumber).padStart(2, '0')}`,
        weekNumber
    }
} // 周次按钮继续使用 ISO 周数，和父层周报占位态保持同一口径

const getMonthLabel = computed(() => `${props.displayedMonth.getFullYear()}年${props.displayedMonth.getMonth() + 1}月`) // 月份标题继续使用中文格式

const isSameDate = (leftDate: Date, rightDate: Date) => leftDate.getFullYear() === rightDate.getFullYear() && leftDate.getMonth() === rightDate.getMonth() && leftDate.getDate() === rightDate.getDate() // 当前选中日期仍然只按年月日比对

const existingDateKeySet = computed(() => new Set(props.existingDateKeys)) // 日期格是否显示统计 tag 必须以真实日报文件是否存在为准，因此这里先转成 Set 便于快速判断

const createEmptyWeekStats = (weekKey: string, weekNumber: number): CalendarWeekStats => ({
    isoWeekKey: weekKey,
    weekNumber,
    totalTaskCount: 0,
    completionRate: 0,
    topGroups: []
}) // 当前周如果父层没有周统计，也继续展示可点击的周次按钮

const weekRows = computed(() => {
    const monthStartDate = new Date(props.displayedMonth.getFullYear(), props.displayedMonth.getMonth(), 1) // 当前月从 1 号开始
    const monthEndDate = new Date(props.displayedMonth.getFullYear(), props.displayedMonth.getMonth() + 1, 0) // 当前月结束日期
    const calendarStartDate = getWeekStart(monthStartDate) // 为了显示上下月日期并维持整周高亮，这里把网格起点扩展到首周周一
    const calendarEndDate = addDays(monthEndDate, 6 - getWeekdayIndex(monthEndDate)) // 网格终点扩展到末周周日，保证每行都是完整 7 天
    const weekRowMap = new Map<string, CalendarWeekRow>()
    for (let cursorDate = calendarStartDate; cursorDate.getTime() <= calendarEndDate.getTime(); cursorDate = addDays(cursorDate, 1)) {
        const currentDate = normalizeDate(cursorDate)
        const dateKey = createDateKey(currentDate)
        const weekInfo = getISOWeekInfo(currentDate)
        const weekStartDate = getWeekStart(currentDate)
        if (!weekRowMap.has(weekInfo.isoWeekKey)) {
            weekRowMap.set(weekInfo.isoWeekKey, {
                rowKey: weekInfo.isoWeekKey,
                weekKey: weekInfo.isoWeekKey,
                weekStats: props.weekStatsMap[weekInfo.isoWeekKey] || createEmptyWeekStats(weekInfo.isoWeekKey, weekInfo.weekNumber),
                dayCells: [],
                firstDayTime: weekStartDate.getTime()
            })
        }
        weekRowMap.get(weekInfo.isoWeekKey)!.dayCells.push({
            date: currentDate,
            dateKey,
            dayNumber: currentDate.getDate(),
            isCurrentMonth: currentDate.getMonth() === props.displayedMonth.getMonth() && currentDate.getFullYear() === props.displayedMonth.getFullYear(),
            dayStats: props.dayStatsMap[dateKey] || { totalTaskCount: 0, completionRate: 0, topGroups: [] }
        })
    }
    return Array.from(weekRowMap.values()).sort((leftWeekRow, rightWeekRow) => leftWeekRow.firstDayTime - rightWeekRow.firstDayTime)
}) // 月历主体现在总是输出完整周行，因此上下月日期会显示出来，但会用禁用态处理

const isSelectedDay = (dayCell: CalendarDayCell) => dayCell.isCurrentMonth && props.reportViewMode === 'day' && isSameDate(props.selectedDate, dayCell.date) // 只有本月日期格才允许进入日报选中态

const isSelectedWeek = (weekKey: string) => props.reportViewMode === 'week' && props.selectedWeekKey === weekKey // 周报模式下只高亮右侧周次按钮，不再让整行常驻高亮

const isHoveredWeek = (weekKey: string) => hoveredWeekKey.value === weekKey // 整周边框只由周次按钮悬停触发

const shouldShowWeekStats = (weekRow: CalendarWeekRow) => weekRow.dayCells.some(dayCell => existingDateKeySet.value.has(dayCell.dateKey)) // 只要这一周任意一天存在日报文件，就显示整周累计任务数和完成率

const getWeekTaskCountText = (weekRow: CalendarWeekRow) => `${weekRow.weekStats.totalTaskCount}` // 周格右上角只显示整周累计任务总数，保持和日期格相同的极简口径

const getWeekStatsTagText = (weekRow: CalendarWeekRow) => `${weekRow.weekStats.completionRate.toFixed(1)}%` // 周格底部 tag 固定显示整周完成率，便于和日期格视觉对齐

const shouldShowDayStatsTag = (dayCell: CalendarDayCell) => existingDateKeySet.value.has(dayCell.dateKey) && dayCell.dayStats.totalTaskCount > 0 // 只有真实存在日报且当天任务数大于 0 时，才显示右上角任务数和底部完成率

const getDayTaskCountText = (dayCell: CalendarDayCell) => `${dayCell.dayStats.totalTaskCount}` // 右上角只显示总数本身，避免在狭窄空间里重复出现冗余文案

const getDayStatsTagText = (dayCell: CalendarDayCell) => `${dayCell.dayStats.completionRate.toFixed(1)}%` // 底部 tag 固定输出一位小数完成率，和这轮确认后的展示口径保持一致

const handleDayClick = (dayCell: CalendarDayCell) => {
    if (!dayCell.isCurrentMonth) return // 上下月日期现在只展示不允许点击，避免误切日报
    emit('select-day', dayCell.date)
} // 点击入口统一收口到这里，保证禁用态日期不会触发父层状态变化
</script>

<template>
    <div style="display: flex; flex-direction: column; gap: 10px; height: 100%; min-height: 0;">
        <!-- 月份头部保留前一个月、今天和后一个月按钮，同时将月份标题改成中文 -->
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
            <button
                style="height: 32px; padding: 0 12px; border: 1px solid rgba(31, 35, 41, 0.12); border-radius: 999px; background: #ffffff; color: #303133; font-size: 12px; font-weight: 600; cursor: pointer;"
                @click="emit('navigate-month', -1)">
                上个月
            </button>
            <div style="display: flex; align-items: center; gap: 8px; min-width: 0;">
                <!-- 日历顶部每个月的名称 -->
                <div style="font-size: 18px; font-weight: 700; color: #303133; white-space: nowrap;">{{ getMonthLabel }}</div>
                <button
                    style="height: 28px; padding: 0 10px; border: 1px solid rgba(64, 158, 255, 0.22); border-radius: 999px; background: rgba(64, 158, 255, 0.08); color: #409eff; font-size: 12px; font-weight: 600; cursor: pointer;"
                    @click="emit('go-today')">
                    今天
                </button>
            </div>
            <button
                style="height: 32px; padding: 0 12px; border: 1px solid rgba(31, 35, 41, 0.12); border-radius: 999px; background: #ffffff; color: #303133; font-size: 12px; font-weight: 600; cursor: pointer;"
                @click="emit('navigate-month', 1)">
                下个月
            </button>
        </div>

        <!-- 表头固定从周一到周日，最右侧额外增加一列周次入口 -->
        <div style="display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 3px;">
            <div v-for="weekdayHeader in weekdayHeaders" :key="weekdayHeader"
                style="height: 22px; border-radius: 8px; background: rgba(247, 249, 252, 0.96); color: #606266; font-size: 10px; font-weight: 600; display: flex; align-items: center; justify-content: center;">
                {{ weekdayHeader }}
            </div>
            <div
                style="height: 22px; border-radius: 8px; background: rgba(255, 245, 230, 0.9); color: #c17b12; font-size: 10px; font-weight: 700; display: flex; align-items: center; justify-content: center;">
                周
            </div>
        </div>

        <!-- 日期单元格改成左上日期、右上任务总数、底部居中完成率 -->
        <div data-test-panel-scroll="true"
            style="flex: 1; min-height: 0; overflow-y: auto; padding-right: 2px; display: flex; flex-direction: column; gap: 3px;">
            <div v-for="weekRow in weekRows" :key="weekRow.rowKey"
                :style="{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: '3px', alignItems: 'stretch', boxSizing: 'border-box' }">
                <div v-for="dayCell in weekRow.dayCells" :key="dayCell.dateKey"
                    :style="{ aspectRatio: '1 / 1', minHeight: '0', padding: '6px', borderRadius: '10px', border: isHoveredWeek(weekRow.weekKey) ? '1.5px solid rgba(250, 173, 20, 0.72)' : isSelectedDay(dayCell) ? '1.5px solid rgba(64, 158, 255, 0.9)' : '1px solid rgba(31, 35, 41, 0.08)', background: !dayCell.isCurrentMonth ? 'rgba(247, 249, 252, 0.92)' : isSelectedDay(dayCell) ? 'linear-gradient(180deg, rgba(64, 158, 255, 0.14) 0%, rgba(64, 158, 255, 0.06) 100%)' : '#ffffff', boxShadow: dayCell.isCurrentMonth && isSelectedDay(dayCell) ? '0 10px 22px rgba(64, 158, 255, 0.14)' : '0 6px 16px rgba(31, 35, 41, 0.04)', color: dayCell.isCurrentMonth ? '#303133' : '#c0c4cc', cursor: dayCell.isCurrentMonth ? 'pointer' : 'not-allowed', display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'space-between', overflow: 'hidden', transition: 'all 180ms ease', boxSizing: 'border-box' }"
                    @click="handleDayClick(dayCell)">
                    <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 4px;">
                        <div style="font-size: 15px; font-weight: 1000; line-height: 1;">{{ dayCell.dayNumber }}</div>
                        <div v-if="shouldShowDayStatsTag(dayCell)"
                            :style="{ fontSize: '11px', fontWeight: 700, lineHeight: '1', color: dayCell.isCurrentMonth ? '#67c23a' : '#c0c4cc', whiteSpace: 'nowrap' }">
                            {{ getDayTaskCountText(dayCell) }}
                        </div>
                    </div>
                    <div v-if="shouldShowDayStatsTag(dayCell)"
                        :style="{ alignSelf: 'center', height: '18px', lineHeight: '18px', borderRadius: '999px', background: dayCell.isCurrentMonth ? 'rgba(103, 194, 58, 0.12)' : 'rgba(144, 147, 153, 0.12)', color: dayCell.isCurrentMonth ? '#4d7c0f' : '#909399', fontSize: '10px', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', boxSizing: 'border-box' }">
                        {{ getDayStatsTagText(dayCell) }}
                    </div>
                </div>

                <!-- 周单元格 -->
                <div :style="{ aspectRatio: '1 / 1', minHeight: '0', padding: '6px', borderRadius: '10px', border: isHoveredWeek(weekRow.weekKey) ? '1.5px solid rgba(250, 173, 20, 0.82)' : isSelectedWeek(weekRow.weekKey) ? '1.5px solid rgba(230, 162, 60, 0.92)' : '1px solid rgba(31, 35, 41, 0.08)', background: isSelectedWeek(weekRow.weekKey) ? 'linear-gradient(180deg, rgba(230, 162, 60, 0.16) 0%, rgba(230, 162, 60, 0.08) 100%)' : 'rgba(255, 248, 238, 0.92)', boxShadow: isSelectedWeek(weekRow.weekKey) ? '0 10px 24px rgba(230, 162, 60, 0.18)' : '0 6px 16px rgba(31, 35, 41, 0.04)', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'space-between', overflow: 'hidden', transition: 'all 180ms ease', boxSizing: 'border-box' }"
                    @mouseenter="hoveredWeekKey = weekRow.weekKey" @mouseleave="hoveredWeekKey = ''" @click="emit('select-week', weekRow.weekKey)">
                    <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 4px;">
                        <div style="font-size: 15px; font-weight: 1000; line-height: 1; color: #c17b12;">{{ weekRow.weekStats.weekNumber }}</div>
                        <div v-if="shouldShowWeekStats(weekRow)"
                            style="font-size: 11px; font-weight: 700; line-height: 1; color: #e6a23c; white-space: nowrap;">
                            {{ getWeekTaskCountText(weekRow) }}
                        </div>
                    </div>
                    <div v-if="shouldShowWeekStats(weekRow)"
                        style="align-self: center; height: 18px; line-height: 18px; border-radius: 999px; background: rgba(230, 162, 60, 0.14); color: #c17b12; font-size: 10px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-sizing: border-box;">
                        {{ getWeekStatsTagText(weekRow) }}
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
