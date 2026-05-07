<template>
  <!-- 统一任务节点，递归渲染当前任务及其子任务 -->
  <div>
    <div style="display: flex; align-items: center; width: 100%; min-height: 0;"
      @contextmenu.prevent.stop="props.onOpenTaskMenu(props.task, props.level, $event)">
      <el-checkbox
        :style="{ marginRight: '3px', height: '16px', display: 'inline-flex', alignItems: 'center', transform: 'scale(0.88)', transformOrigin: 'center' }"
        v-model="props.task.finished" :disabled="isTaskCheckboxDisabled" @change="handleFinishedChange"></el-checkbox>
      <div
        :style="{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flex: 1, minWidth: 0, minHeight: '0', lineHeight: '16px', textDecorationLine: props.task.finished ? 'line-through' : 'none', textDecorationThickness: props.task.finished ? '1.5px' : '0', textDecorationColor: props.task.finished ? 'rgba(63, 71, 90, 0.72)' : 'transparent' }">
        <div :style="{ flex: 1, minWidth: 0, overflow: 'hidden', lineHeight: '16px', textDecoration: 'inherit' }">
          <!-- 测量文本宽度，保证编辑输入框宽度跟随内容变化 -->
          <span ref="measureRef"
            style="position: absolute; visibility: hidden; white-space: pre; font-family: inherit; font-size: inherit; letter-spacing: inherit;">
            {{ editing ? editingText : props.task.taskContext }}
          </span>

          <!-- 编辑态时直接复用当前节点的输入逻辑 -->
          <input v-if="editing" ref="inputRef" v-model="editingText"
            :style="{ width: inputWidth + 'px', maxWidth: '100%', padding: '0', border: '0', outline: 'none', background: 'transparent', fontFamily: 'inherit', fontSize: 'inherit', letterSpacing: 'inherit' }"
            @keyup.enter="saveEdit" @keyup.esc="cancelEdit" @blur="saveEdit" />

          <!-- 非编辑态时双击进入当前节点编辑 -->
          <el-tooltip :disabled="!showTooltip" :content="props.task.taskContext" placement="top" effect="light" popper-class="todo-text-tooltip"
            :show-after="60" :hide-after="0">
            <span v-if="!editing" ref="textRef" @dblclick="startEdit" @mouseenter="updateTooltipState"
              :style="{ display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom', cursor: 'text', lineHeight: '16px', textDecoration: 'inherit' }">
              {{ props.task.taskContext }}
            </span>
          </el-tooltip>
        </div>

        <!-- 创建时间和完成时间标签都固定宽度并居中，避免不同任务的时间文案把右侧布局撑来撑去 -->
        <div style="display: flex; align-items: center; gap: 3px; margin-left: 4px; flex-shrink: 0; justify-content: flex-end; line-height: 16px;">
          <el-tag size="small" effect="plain"
            :style="{ margin: '0', width: '66px', height: '18px', lineHeight: '16px', padding: '0 4px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#60708a', borderColor: '#d7deea', backgroundColor: 'rgba(248, 250, 252, 0.2)' }">
            {{ `${displayTaskTime}` }}
          </el-tag>
          <el-tag size="small" effect="plain"
            :style="{ margin: '0', width: '66px', height: '18px', lineHeight: '16px', padding: '0 4px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: props.task.finished ? '#4d7c0f' : '#8a94a6', borderColor: props.task.finished ? '#cfe5a8' : '#d7deea', backgroundColor: props.task.finished ? 'rgba(246, 251, 233, 0.2)' : 'rgba(248, 250, 252, 0.2)' }">
            {{ `${displayCompletedTime}` }}
          </el-tag>
        </div>
      </div>
    </div>

    <!-- 子任务继续复用同一个节点组件递归渲染 -->
    <div v-if="props.task.subtasks?.length" :style="{ marginLeft: (props.level + 1) * 26 + 'px' }">
      <TODOItemNode v-for="(subTask, index) in props.task.subtasks" :key="index" :task="subTask" :level="props.level + 1"
        :on-add-subtask="props.onAddSubtask" :on-delete-task="props.onDeleteTask" :on-open-task-menu="props.onOpenTaskMenu" />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatTodoTaskTime, formatTodoTaskTimeForDisplay, type TodoTask } from '../types/todoEntity'

const props = defineProps<{
  task: TodoTask
  level: number
  onAddSubtask: (task: TodoTask) => void
  onDeleteTask: (task: TodoTask) => void
  onOpenTaskMenu: (task: TodoTask, level: number, event: MouseEvent) => void
}>() // 当前节点只接收一个任务对象和层级信息

const inputRef = ref<HTMLInputElement | null>(null) // 每个任务节点维护自己的输入框引用，避免多节点编辑时串焦点
const measureRef = ref<HTMLElement | null>(null) // 每个任务节点维护自己的测量元素，避免宽度计算串到其他节点
const textRef = ref<HTMLElement | null>(null) // 文本节点单独保留引用，用来判断当前文案是否真的被省略
const editing = ref(false) // 当前节点是否处于编辑态
const editingText = ref('') // 当前节点编辑中的文本
const inputWidth = ref(60) // 当前节点输入框宽度随文本实时更新
const showTooltip = ref(false) // 只有文本被省略时才打开气泡提示
const emptyTaskName = computed(() => props.level > 0 ? '未命名子任务' : '未命名任务') // 同一套保存逻辑里根据层级区分兜底文案
const isTaskCheckboxDisabled = computed(() => !!props.task.subtasks?.length) // 带子任务的主任务完成状态统一由子任务推导，因此直接禁用主任务复选框避免用户手动改乱状态
const displayTaskTime = computed(() => formatTodoTaskTimeForDisplay(props.task.taskTime)) // 创建时间标签只做显示格式转换，不改动真正持久化的秒级原始值
const displayCompletedTime = computed(() => props.task.finished ? formatTodoTaskTimeForDisplay(props.task.completedTime || props.task.taskTime) : '未完成') // 未完成任务直接展示未完成，已完成但缺少历史完成时间时回退到创建时间兜底
const measureCanvas = document.createElement('canvas') // 复用离屏 canvas 计算纯文本宽度，避免 input 默认内边距让结果偏大
const measureContext = measureCanvas.getContext('2d') // 只创建一次绘制上下文，减少重复测量开销

const parseTaskTimeToOrder = (taskTime: string) => {
  const matched = taskTime.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{2}):(\d{2})(?::(\d{2}))?$/) // 当前任务时间统一按秒级格式解析成时间戳，避免父任务完成时间直接按字符串排序得到错误结果
  if (!matched) return Number.MIN_SAFE_INTEGER
  return new Date(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3]), Number(matched[4]), Number(matched[5]), Number(matched[6] || '0')).getTime()
} // 父任务完成时间需要精确取最后完成的那个子任务，因此这里单独补一个本地排序辅助方法

const updateTooltipState = async () => {
  await nextTick() // 等待文本节点完成渲染后再判断是否出现省略
  showTooltip.value = !!textRef.value && textRef.value.scrollWidth > textRef.value.clientWidth // 仅在实际溢出时才允许显示气泡
}

const startEdit = () => {
  editing.value = true // 双击后只切换当前节点到编辑态
  showTooltip.value = false // 进入编辑态后关闭气泡，避免输入过程中遮挡
  editingText.value = props.task.taskContext // 编辑态初始值始终取当前任务文案
  void updateWidth() // 先同步一次输入框宽度，避免闪动
  nextTick(() => {
    inputRef.value?.focus() // 输入框渲染完成后立即聚焦
    inputRef.value?.select() // 同步选中文本，便于直接覆盖修改
  })
}
const saveEdit = () => {
  if (!editing.value) return // 只处理当前节点自己的保存动作
  props.task.taskContext = editingText.value.trim() || emptyTaskName.value // 直接回写传入任务对象，保持父层数据同步
  editing.value = false // 保存后关闭当前节点编辑态
}

const syncTaskStatusFromSubtasks = () => {
  if (!props.task.subtasks?.length) return // 没有子任务的普通任务继续沿用自身复选框状态，不参与父任务状态推导
  const finished = props.task.subtasks.every(subtask => subtask.finished) // 只要存在一个未完成子任务，父任务就必须保持未完成，保证父任务状态完全由子任务决定
  props.task.finished = finished // 子任务状态变化后立即回写父任务完成状态，保证当前界面和后续保存都看到同一结果
  props.task.completedTime = finished ? props.task.subtasks.map(subtask => subtask.completedTime || subtask.taskTime).sort((leftTime, rightTime) => parseTaskTimeToOrder(rightTime) - parseTaskTimeToOrder(leftTime))[0] : undefined // 全部子任务完成时父任务完成时间取最后完成的子任务，否则立即清空父任务完成时间
} // 父任务状态在渲染层也同步由子任务推导，避免用户刚勾选子任务时界面要等主进程归一化后才更新

const handleFinishedChange = (finished: string | number | boolean) => {
  if (isTaskCheckboxDisabled.value) return // 带子任务的主任务复选框已禁用，这里额外兜底避免异常事件仍把父任务状态手动改掉
  const normalizedFinished = Boolean(finished) // 复选框变更事件统一折叠成布尔值，避免组件事件类型差异影响后续写入
  props.task.completedTime = normalizedFinished ? formatTodoTaskTime() : undefined // 每次重新勾选都刷新成最新完成时间，取消勾选时则清空完成时间
  console.log('[todo-node] 任务完成状态已更新:', props.task.taskContext, '=>', normalizedFinished, '完成时间:', props.task.completedTime || '未完成') // 节点勾选行为在渲染层打印详细日志，便于用户在控制台核对每次勾选写入结果
}

const cancelEdit = () => {
  editing.value = false // 取消时只关闭当前节点编辑态，不改动原始文案
  void updateTooltipState() // 退出编辑态后重新判断当前文本是否需要气泡
}

const updateWidth = async () => {
  await nextTick() // 等待测量文本更新后再读取宽度
  if (!measureRef.value || !measureContext) return // 测量元素或 canvas 上下文不存在时直接跳过

  const currentText = editingText.value || emptyTaskName.value // 空字符串时也按兜底文案预留宽度，避免输入框塌陷
  const style = window.getComputedStyle(measureRef.value) // 使用展示文本的真实样式测量，保证宽度和最终文本一致
  const letterSpacing = style.letterSpacing === 'normal' ? 0 : parseFloat(style.letterSpacing || '0') // canvas 不会自动计入字间距，这里补回真实间隔
  measureContext.font = style.font // 直接复用浏览器解析后的 font 简写，避免手拼字体参数不一致
  inputWidth.value = Math.ceil(measureContext.measureText(currentText).width + Math.max(currentText.length - 1, 0) * letterSpacing + 1) // 只保留文字宽度和 1px 光标余量，去掉默认 input 盒模型带来的多余长度
}

watch(editingText, () => {
  if (!editing.value) return // 非编辑态时不重复触发宽度计算
  void updateWidth() // 编辑内容变化后实时刷新输入框宽度
})

watch(() => props.task.taskContext, () => {
  if (editing.value) return // 编辑态时不需要更新省略提示
  void updateTooltipState() // 文本变化后同步刷新是否显示气泡
})

watch(() => props.task.subtasks, () => {
  syncTaskStatusFromSubtasks() // 子任务数组或子任务完成状态变化后立即推导父任务状态，保证主任务 finished 和 completedTime 永远与子任务同频
}, { deep: true, immediate: true })

onMounted(() => {
  void updateTooltipState() // 初次渲染后先判断一次当前文本是否被省略
  window.addEventListener('resize', updateTooltipState) // 容器宽度变化时重新判断是否需要气泡
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateTooltipState) // 组件销毁前移除监听，避免残留无效回调
})
</script>

<style scoped>
:global(.todo-text-tooltip) {
  max-width: 320px;
  padding: 8px 12px;
  border: 1px solid rgba(255, 255, 255, 0.45);
  border-radius: 14px;
  background: rgba(248, 249, 252, 0.72);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
  box-shadow: 0 10px 30px rgba(87, 96, 125, 0.16);
  color: #3f475a;
  line-height: 1.5;
}

:global(.todo-text-tooltip .el-popper__arrow::before) {
  border-color: rgba(255, 255, 255, 0.45);
  background: rgba(248, 249, 252, 0.72);
}
</style>
