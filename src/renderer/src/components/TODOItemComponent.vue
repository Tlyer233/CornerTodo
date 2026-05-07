<template>
  <div>
    <!-- 本地确认框固定挂在当前页面里，避免 Electron 子窗口中的全局确认框出现层级和焦点异常 -->
    <LocalConfirmDialog ref="taskDeleteConfirmRef"></LocalConfirmDialog>
    <!-- 统一右键菜单由父组件托管，确保主任务和子任务拿到完全一致的菜单项 -->
    <div v-if="contextMenu.visible"
      :style="{ position: 'fixed', left: contextMenu.x + 'px', top: contextMenu.y + 'px', zIndex: 3000, minWidth: '132px', padding: '6px', borderRadius: '14px', background: 'rgba(248, 249, 252, 0.82)', border: '1px solid rgba(255, 255, 255, 0.45)', backdropFilter: 'blur(18px) saturate(140%)', boxShadow: '0 10px 30px rgba(87, 96, 125, 0.16)' }"
      @click.stop>
      <button v-if="contextMenu.allowAddSubtask" type="button" @click="handleContextMenuCommand('add-subtask')"
        :style="{ width: '100%', border: 'none', background: 'transparent', borderRadius: '10px', padding: '8px 10px', textAlign: 'left', color: '#3f475a', cursor: 'pointer' }">新增子任务</button>
      <button type="button" @click="handleContextMenuCommand('delete-task')"
        :style="{ width: '100%', border: 'none', background: 'transparent', borderRadius: '10px', padding: '8px 10px', textAlign: 'left', color: '#d15b5b', cursor: 'pointer' }">删除任务</button>
    </div>

    <div v-for="(group, gIndex) in groupedList" :key="gIndex">
      <div
        :style="{ position: 'relative', background: group.color, borderRadius: '8px', padding: '4px 6px', marginBottom: '2px', overflow: 'hidden' }">
        <!-- 每个分组只放一个居中的背景组名，像水印一样弱化存在感但仍能帮助识别当前颜色块 -->
        <div
          :style="{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: '80%', textAlign: 'center', fontSize: '28px', fontWeight: '700', letterSpacing: '4px', color: 'rgba(63, 71, 90, 0.12)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none', userSelect: 'none' }">
          {{ group.name }}</div>
        <div :style="{ position: 'relative', zIndex: 1 }">
          <!-- 分组后的每个根任务都交给统一节点组件递归处理，内容层始终盖在背景组名之上避免影响点击 -->
          <TODOItemNode v-for="(item, index) in group.tasks" :key="index" :task="item" :level="0" :on-add-subtask="addSubtaskToTask"
            :on-delete-task="deleteTask" :on-open-task-menu="openTaskMenu" />
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, reactive } from 'vue'
import { ref } from 'vue'
import LocalConfirmDialog from './LocalConfirmDialog.vue'
import TODOItemNode from './TODOItemNode.vue'
import { formatTodoTaskTime, type TodoTask } from '../types/todoEntity'

const props = defineProps<{
  tasks: TodoTask[]
}>() // 分组展示和新增逻辑都直接基于父组件传入的任务数组工作

interface TodoGroup {
  name: string
  color: string
  tasks: TodoTask[]
} // 分组容器补齐组名字段，便于模板在背景层单独渲染一次水印式分组名

const contextMenu = reactive({
  visible: false,
  x: 0,
  y: 0,
  task: null as TodoTask | null,
  allowAddSubtask: false
}) // 右键菜单统一放在父组件，并根据层级控制子任务是否展示新增子任务项
const taskDeleteConfirmRef = ref<InstanceType<typeof LocalConfirmDialog> | null>(null) // 本地确认框组件实例单独缓存，便于删除任务时沿用 await 式调用体验

const groupedList = computed(() => {
  const map = new Map<string, TodoGroup>() // 分组结果统一保留组名、颜色和任务集合，避免模板层再回头推导水印文案
  for (const t of props.tasks) {
    const g = t.taskGroupInfo?.taskGroup || '未分组'
    const color = t.taskGroupInfo?.taskGroupColor || '#f5f7f8'
    if (!map.has(g)) map.set(g, { name: g, color, tasks: [] })
    map.get(g)!.tasks.push(t)
  }
  return Array.from(map.values())
}) // 分组逻辑仍留在入口组件，避免递归节点再承担列表组织职责

const addSubtaskToTask = (task: TodoTask) => {
  if (!task.subtasks) task.subtasks = []
  task.subtasks.push({
    finished: false,
    taskContext: '新子任务',
    taskGroupInfo: task.taskGroupInfo ? { ...task.taskGroupInfo } : undefined,
    taskTime: formatTodoTaskTime(),
    subtasks: []
  }) // 右键菜单新增子任务时直接补齐默认字段并写入和主任务一致的秒级时间格式
  closeTaskMenu() // 菜单命令执行后立即关闭右键菜单，避免悬停残留
}

const removeTaskFromList = (tasks: TodoTask[], targetTask: TodoTask) => {
  const targetIndex = tasks.findIndex(task => task === targetTask) // 先尝试在当前层级直接删除，命中时不再继续递归
  if (targetIndex !== -1) {
    tasks.splice(targetIndex, 1)
    return true
  }
  for (const task of tasks) {
    if (!task.subtasks?.length) continue
    if (removeTaskFromList(task.subtasks, targetTask)) return true
  }
  return false // 没找到目标任务时返回 false，供上层继续向下查找
}

const deleteTask = async (task: TodoTask) => {
  const confirmMessage = task.subtasks?.length ? '确认删除该主任务吗？此操作会同时删除其全部子任务。' : '确认删除该任务吗？删除后将无法恢复。' // 主任务带子任务时明确提示会级联删除
  const confirmed = await taskDeleteConfirmRef.value?.openConfirm({
    title: '删除确认',
    message: confirmMessage,
    confirmButtonText: '删除',
    cancelButtonText: '取消'
  }) || false // 删除确认现在统一走页面内本地确认框，避免 Electron 子窗口中全局确认框出现异常
  if (!confirmed) {
    closeTaskMenu() // 用户取消确认时也要同步收起右键菜单，避免菜单继续停留在原位置
    return // 用户取消确认时直接结束，不触发任何删除动作
  }
  removeTaskFromList(props.tasks, task) // 删除动作始终落在 props.tasks 这棵源任务树上，避免误删 groupedList 的计算结果
  closeTaskMenu() // 删除完成后同步关闭菜单，避免菜单还停在旧位置
}

const closeTaskMenu = () => {
  contextMenu.visible = false // 统一收起右键菜单，供点击空白和命令执行后复用
  contextMenu.task = null
  contextMenu.allowAddSubtask = false // 菜单关闭后同步重置可新增子任务状态，避免下次复用旧值
}

const openTaskMenu = (task: TodoTask, level: number, event: MouseEvent) => {
  contextMenu.visible = true // 任意任务右键时都只打开这一份菜单，保证菜单项完全一致
  contextMenu.task = task
  contextMenu.allowAddSubtask = level === 0 // 只有主任务允许继续新增子任务，子任务右键时隐藏该菜单项
  contextMenu.x = event.clientX
  contextMenu.y = event.clientY
}

const handleContextMenuCommand = (command: 'add-subtask' | 'delete-task') => {
  if (!contextMenu.task) return // 没有目标任务时直接跳过，避免点击空菜单报错
  if (command === 'add-subtask' && !contextMenu.allowAddSubtask) return // 子任务菜单不允许触发新增子任务，额外做一层保护
  if (command === 'add-subtask') addSubtaskToTask(contextMenu.task)
  else void deleteTask(contextMenu.task)
}

const handleWindowClick = () => {
  if (!contextMenu.visible) return // 菜单未打开时不做额外处理
  closeTaskMenu() // 点击空白区域后关闭菜单，避免菜单长期停留
}

const handleWindowContextMenu = () => {
  if (!contextMenu.visible) return // 非菜单打开态时不拦截全局右键收起
  closeTaskMenu() // 再次右键其他区域时先关闭旧菜单，下一次节点右键会重新打开正确菜单
}

onMounted(() => {
  window.addEventListener('click', handleWindowClick) // 统一监听空白点击，保证右键菜单行为和系统菜单一致
  window.addEventListener('contextmenu', handleWindowContextMenu) // 其他区域再次右键时先收起旧菜单
})

onBeforeUnmount(() => {
  window.removeEventListener('click', handleWindowClick) // 组件销毁前移除窗口监听，避免遗留无效回调
  window.removeEventListener('contextmenu', handleWindowContextMenu)
})
</script>
