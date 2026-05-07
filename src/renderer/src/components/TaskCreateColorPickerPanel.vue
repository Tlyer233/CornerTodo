<script setup lang="ts">
import { onMounted } from 'vue'

interface Props {
  selectedColor: string
} // 颜色面板组件只接收当前选中颜色，候选颜色列表直接内聚在组件内部避免父层继续透传纯展示常量

const props = defineProps<Props>()

const emit = defineEmits<{
  'update:selectedColor': [value: string]
}>() // 颜色面板只回传用户当前点击的颜色值，让外层决定如何保存草稿和何时关闭 popover

const TASK_GROUP_COLORS = [
  '#a8d5ba', '#97c9ad', '#86bda0', '#8cccaa', '#79c49c',
  '#a3c4f3', '#93b8f0', '#83aced', '#8eb2e8', '#7ea6e3',
  '#d9b99b', '#cdb28f', '#c1ab83', '#c9a88a', '#bd9d7e',
  '#cdb4db', '#c2a6d5', '#b798cf', '#bfa3d9', '#b697d4',
  '#a3d9cc', '#96cfc1', '#89c5b6', '#91ccc2', '#84c2b8',
  '#f2a6a6', '#ef9898', '#ec8a8a', '#f19a9a', '#ee8e8e',
  '#ffcfd2', '#fbc7c9', '#f7bfc0', '#ffc1c5', '#fbb9bc',
  '#b5e48c', '#add982', '#a5cf78', '#a8e07d', '#a0dc73',
  '#e2d1f9', '#d8c4f5', '#ceb7f1', '#d9c4f4', '#cfb7ef',
  '#d9d1c7', '#d1c9bf', '#c9c1b7', '#d0c8be', '#c8c0b6'
] // 任务组颜色常量直接沉到颜色面板组件内部，避免 TaskCreateView 和 TaskCreateComposerPanel 继续为了纯展示数据做多层传递

const TASK_GROUP_COLOR_PICKER_COLUMN_COUNT = 5 // 颜色面板固定每行展示 5 个色块，保证新增态和编辑态的布局完全一致
const TASK_GROUP_COLOR_PICKER_VISIBLE_ROW_COUNT = 4 // 颜色面板最多只露出 4 行，超过部分统一走内部滚动容器承接
const TASK_GROUP_COLOR_PICKER_ITEM_SIZE = 24 // 每个颜色色块继续保持 24px 圆点尺寸，避免影响既有点击热区和视觉比例
const TASK_GROUP_COLOR_PICKER_GAP = 8 // 色块之间继续保留 8px 间距，和现有任务创建面板的间隔节奏保持一致
const TASK_GROUP_COLOR_PICKER_MAX_HEIGHT = TASK_GROUP_COLOR_PICKER_VISIBLE_ROW_COUNT * TASK_GROUP_COLOR_PICKER_ITEM_SIZE + (TASK_GROUP_COLOR_PICKER_VISIBLE_ROW_COUNT - 1) * TASK_GROUP_COLOR_PICKER_GAP // 可视高度固定成正好 4 行，让超出的颜色继续能滚动查看但不会把 popover 无限撑高

const ensureTaskCreateColorPickerHiddenScrollStyle = () => {
  if (document.getElementById('task-create-color-picker-hidden-scroll-style')) return // 隐藏滚动条样式只注入一次，避免热更新或重复挂载时反复插入重复节点
  const styleElement = document.createElement('style')
  styleElement.id = 'task-create-color-picker-hidden-scroll-style'
  styleElement.textContent = `[data-task-create-color-picker='true']::-webkit-scrollbar { display: none; }` // 颜色面板允许滚动但隐藏滚动条，保证超出 4 行时视觉仍保持干净
  document.head.appendChild(styleElement)
} // 颜色面板只需要补一条 WebKit 隐藏滚动条规则，其余布局继续走模板内联样式

const selectTaskGroupColor = (taskGroupColor: string) => {
  emit('update:selectedColor', taskGroupColor) // 点击色块时只回传当前颜色值，具体保存到新增态还是编辑态由外层自己决定
} // 颜色选择入口统一收口，避免模板里重复写 emit 细节

onMounted(() => {
  ensureTaskCreateColorPickerHiddenScrollStyle() // 组件挂载时补上隐藏滚动条规则，保证所有复用场景都能无滚动条滚动
})
</script>

<template>
  <!-- 颜色面板统一固定 5 列 4 行可视区，新增和编辑两处都复用这一套滚动布局 -->
  <div data-task-create-color-picker="true"
    :style="`display: grid; grid-template-columns: repeat(${TASK_GROUP_COLOR_PICKER_COLUMN_COUNT}, ${TASK_GROUP_COLOR_PICKER_ITEM_SIZE}px); gap: ${TASK_GROUP_COLOR_PICKER_GAP}px; max-height: ${TASK_GROUP_COLOR_PICKER_MAX_HEIGHT}px; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; -ms-overflow-style: none; justify-content: flex-start;`">
    <el-button v-for="taskGroupColor in TASK_GROUP_COLORS" :key="taskGroupColor" circle @click.stop="selectTaskGroupColor(taskGroupColor)"
      :style="`margin: 0; width: 24px; min-width: 24px; height: 24px; padding: 0; border-radius: 999px; border: ${props.selectedColor === taskGroupColor ? '2px solid #303133' : '1px solid #dcdfe6'}; background-color: ${taskGroupColor};`">
    </el-button>
  </div>
</template>
