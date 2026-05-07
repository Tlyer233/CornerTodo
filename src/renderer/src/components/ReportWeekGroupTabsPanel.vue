<script setup lang="ts">
import ReportGroupTabsPanel from './ReportGroupTabsPanel.vue' // 周报分组面板当前布局和日报一致，因此先复用现有任务列表实现，只把父层数据源切到周聚合结果

interface GroupTaskTimelineItem {
    taskLabel: string
    taskTime: string
    completedTime?: string
    finished: boolean
} // 周报任务时间线同样只依赖任务文案、创建时间、完成时间和完成状态四个字段

interface TaskGroupDailyStats {
    groupName: string
    color: string
    mainTaskCount: number
    completedMainTaskCount: number
    subtaskCount: number
    completedSubtaskCount: number
    taskTimelineItems: GroupTaskTimelineItem[]
} // 周报组别列表沿用和日报相同的极简接口，避免在封装层再造一套平行类型

const props = defineProps<{
    groupStatsList: TaskGroupDailyStats[]
    activeGroupTabName: string
    activeTaskTimelineKey: string
}>() // 周报分组包装组件只负责转发周聚合后的组别数据，不再引入额外状态

const emit = defineEmits<{
    (e: 'update:active-group-tab-name', groupName: string): void
    (e: 'select-task', taskKey: string): void
}>() // 周报分组组件继续只向父层回传当前组名和当前任务 key，保持唯一状态源不变
</script>

<template>
    <!-- 周报分组面板当前直接复用日报列表结构，只把数据口径切成按周聚合 -->
    <ReportGroupTabsPanel :group-stats-list="props.groupStatsList" :active-group-tab-name="props.activeGroupTabName"
        :active-task-timeline-key="props.activeTaskTimelineKey" @update:active-group-tab-name="emit('update:active-group-tab-name', $event)"
        @select-task="emit('select-task', $event)"></ReportGroupTabsPanel>
</template>
