<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import TaskCreateColorPickerPanel from './TaskCreateColorPickerPanel.vue'
import type { TaskGroupEntity } from '../types/taskGroupEntity'

interface Props {
  taskGroup: string
  taskGroups: TaskGroupEntity[]
  taskContext: string
  taskCounterValue?: number
  isSelectedCounterGroup: boolean
  selectedTaskGroupCounterUnit: string
  isTaskGroupPopoverVisible: boolean
  newTaskGroup: string
  newTaskGroupIsCounter: boolean
  newTaskGroupCounterInitialValue: number
  newTaskGroupCounterUnit: string
  editingTaskGroupId: string
  editingTaskGroupName: string
  editingTaskGroupIsCounter: boolean
  editingTaskGroupCounterInitialValue: number
  editingTaskGroupCounterUnit: string
  onResetTaskGroupEditingState: () => void
  onSubmitTaskGroup: (taskGroupColor: string) => void
  onQueueSelectTaskGroup: (taskGroupItem: TaskGroupEntity) => void
  onStartRenameTaskGroup: (taskGroupItem: TaskGroupEntity) => void
  onSubmitRenameTaskGroup: (taskGroupItem: TaskGroupEntity, taskGroupColor: string) => void
  onCancelRenameTaskGroup: () => void
  onRemoveTaskGroup: (taskGroupItem: TaskGroupEntity) => void
  onShowTaskGroupDeleteBlockedMessage: () => void
  onSubmitTask: () => void
  onCloseTaskCreateWindow: () => void
} // 任务录入区组件只负责承接父层状态和动作，真正的数据读写仍统一留在页面层

const props = defineProps<Props>()

const emit = defineEmits<{
  'update:taskGroup': [value: string]
  'update:taskContext': [value: string]
  'update:taskCounterValue': [value: number | undefined]
  'update:isTaskGroupPopoverVisible': [value: boolean]
  'update:newTaskGroup': [value: string]
  'update:newTaskGroupIsCounter': [value: boolean]
  'update:newTaskGroupCounterInitialValue': [value: number]
  'update:newTaskGroupCounterUnit': [value: string]
  'update:editingTaskGroupName': [value: string]
  'update:editingTaskGroupIsCounter': [value: boolean]
  'update:editingTaskGroupCounterInitialValue': [value: number]
  'update:editingTaskGroupCounterUnit': [value: string]
}>()

const TASK_GROUP_POPOVER_WIDTH = 560 // 组别浮层宽度回收到更紧凑的尺寸，避免在新建任务窗口里横向占用过多空间
const taskGroupModel = computed({
  get: () => props.taskGroup,
  set: value => emit('update:taskGroup', value)
}) // 组别选择继续由父层持有真实值，这里只做输入桥接

const taskContextModel = computed({
  get: () => props.taskContext,
  set: value => emit('update:taskContext', value)
}) // 任务内容输入只在组件内展示，真正提交仍交给父层统一校验

const taskCounterValueModel = computed({
  get: () => props.taskCounterValue,
  set: value => emit('update:taskCounterValue', value)
}) // 计数组任务的本次数值继续和父层共享，避免拆组件后计数状态断开

const isTaskGroupPopoverVisibleModel = computed({
  get: () => props.isTaskGroupPopoverVisible,
  set: value => emit('update:isTaskGroupPopoverVisible', value)
}) // 外层组别浮层显隐仍由父层统一维护，子组件只负责双向映射

const newTaskGroupModel = computed({
  get: () => props.newTaskGroup,
  set: value => emit('update:newTaskGroup', value)
}) // 新增组名输入草稿仍放在父层，保证创建成功或关闭浮层时能统一重置

const newTaskGroupIsCounterModel = computed({
  get: () => props.newTaskGroupIsCounter,
  set: value => emit('update:newTaskGroupIsCounter', value)
}) // 新增计数组开关仍由父层持有，便于关闭浮层时整体恢复默认态

const newTaskGroupCounterInitialValueModel = computed({
  get: () => props.newTaskGroupCounterInitialValue,
  set: value => emit('update:newTaskGroupCounterInitialValue', Number.isFinite(value) ? value : 0)
}) // 新增组别基线值在组件内直接映射成数值输入，非法值统一回退为 0

const newTaskGroupCounterUnitModel = computed({
  get: () => props.newTaskGroupCounterUnit,
  set: value => emit('update:newTaskGroupCounterUnit', value)
}) // 新增计数组单位继续由父层统一持有，避免切换显隐时丢值

const editingTaskGroupNameModel = computed({
  get: () => props.editingTaskGroupName,
  set: value => emit('update:editingTaskGroupName', value)
}) // 当前编辑组名草稿继续交给父层，保存和取消仍复用原页面逻辑

const editingTaskGroupCounterInitialValueModel = computed({
  get: () => props.editingTaskGroupCounterInitialValue,
  set: value => emit('update:editingTaskGroupCounterInitialValue', Number.isFinite(value) ? value : 0)
}) // 编辑态累计基线值继续通过父层统一提交，避免局部状态和保存 payload 脱节

const editingTaskGroupCounterUnitModel = computed({
  get: () => props.editingTaskGroupCounterUnit,
  set: value => emit('update:editingTaskGroupCounterUnit', value)
}) // 编辑态单位草稿继续和父层共享，取消编辑时仍由父层统一清理

const newTaskGroupColor = ref('') // 新增组别颜色草稿下沉到当前组件内部，避免父层继续透传纯颜色 UI 状态
const isTaskGroupColorPopoverVisible = ref(false) // 新增组别颜色弹层显隐只影响当前组件展示，直接在组件内维护即可
const editingTaskGroupColor = ref('') // 编辑组别颜色草稿也下沉到当前组件内部，只在用户点击保存时再回传给父层
const isEditingTaskGroupColorPopoverVisible = ref(false) // 编辑态颜色选择继续走二级弹出框，避免把所有颜色直接铺开挤占编辑区宽度
const visibleTaskGroupTooltipId = ref('') // 组别列表里当前真正显示 tooltip 的按钮主键单独缓存，保证只有 hover 到且被截断的那一项会弹提示
const showSelectedTaskGroupTooltip = ref(false) // 顶部最终显示的当前组别也只在真实被截断时才允许显示 tooltip，避免短文案悬浮噪音

const handleSelectNewTaskGroupColor = (taskGroupColor: string) => {
  newTaskGroupColor.value = taskGroupColor // 新增态颜色选择改为只更新当前组件内部草稿，提交时再把最终颜色参数回传给父层
  isTaskGroupColorPopoverVisible.value = false // 选完新增颜色后立即收起颜色弹层，避免继续遮挡新增组别输入区
} // 新增态颜色选择统一收口，避免模板里重复写两条本地状态更新

const selectEditingTaskGroupColor = (taskGroupColor: string) => {
  editingTaskGroupColor.value = taskGroupColor // 编辑态颜色选择改为只更新当前组件内部草稿，真正落盘继续等用户点保存统一提交
  isEditingTaskGroupColorPopoverVisible.value = false // 选完颜色后立即收起二级弹层，保持编辑区视觉紧凑
} // 编辑态颜色选择单独收口，保证新增态和编辑态的交互节奏一致

const handleSubmitTaskGroup = () => {
  props.onSubmitTaskGroup(newTaskGroupColor.value) // 新增组别时把组件内部颜色草稿作为参数一并回传，父层无需再额外维护颜色 ref
} // 新增组别提交统一收口，保证点击按钮和回车都走同一份颜色入参

const handleSubmitRenameTaskGroup = (taskGroupItem: TaskGroupEntity) => {
  props.onSubmitRenameTaskGroup(taskGroupItem, editingTaskGroupColor.value || taskGroupItem.taskGroupColor) // 编辑组别保存时把当前颜色草稿或原始颜色一起回传，避免父层再接收单独颜色双向绑定
} // 编辑组别提交统一收口，保证按钮保存和回车提交都使用同一份最终颜色

const isTaskGroupRemoveDisabled = (taskGroupItem: TaskGroupEntity) => (taskGroupItem.usageCount || 0) > 0 // 删除按钮直接按当前组别动态 usageCount 是否大于 0 判定禁用，避免删掉仍被任务引用的组别造成孤儿记录

const handleRemoveTaskGroup = (taskGroupItem: TaskGroupEntity) => {
  if (isTaskGroupRemoveDisabled(taskGroupItem)) {
    props.onShowTaskGroupDeleteBlockedMessage() // 当前组别仍被任务引用时不继续执行删除，而是统一通过父层 LocalMessageTip 提示用户
    return
  }
  props.onRemoveTaskGroup(taskGroupItem) // 只有当前组别没有任何任务引用时才真正执行删除动作，保持删除链路和原逻辑一致
} // 删除按钮点击统一收口，保证禁用态拦截和真实删除共用同一入口

const updateTaskGroupTooltipState = (event: MouseEvent, groupId: string) => {
  const taskGroupButtonElement = event.currentTarget as HTMLElement | null // tooltip 改为整颗组别按钮都能触发，因此这里统一从当前按钮节点向内查找真正承载组名的文本元素
  const taskGroupTextElement = taskGroupButtonElement?.querySelector<HTMLElement>('[data-task-group-name="true"]') || null // 每个按钮内部固定找组名文本节点，避免 hover 到颜色点或空白区域时无法判断是否被省略
  visibleTaskGroupTooltipId.value = taskGroupTextElement && taskGroupTextElement.scrollWidth > taskGroupTextElement.clientWidth ? groupId : '' // 只有按钮里的组名文本确实被省略时才显示 tooltip，否则保持关闭
} // 组别列表 tooltip 统一按按钮内部真实文本宽度判断，保证每个组别按钮 hover 时都有机会正确触发

const clearTaskGroupTooltipState = () => {
  visibleTaskGroupTooltipId.value = '' // 鼠标离开组别按钮后立即关闭当前 tooltip，避免用户移到别的按钮时旧提示残留
} // 组别列表 tooltip 离开态单独收口，避免多个按钮之间切换 hover 时状态串在一起

const updateSelectedTaskGroupTooltipState = (event: MouseEvent) => {
  const selectedTaskGroupButtonElement = event.currentTarget as HTMLElement | null // 顶部最终显示改成整颗按钮都能触发，因此这里统一从当前按钮节点向内查找组名文本
  const selectedTaskGroupTextElement = selectedTaskGroupButtonElement?.querySelector<HTMLElement>('[data-selected-task-group-name="true"]') || null // 顶部按钮内部固定找当前组名文本节点，避免 hover 到色点时测量错对象
  showSelectedTaskGroupTooltip.value = !!selectedTaskGroupTextElement && selectedTaskGroupTextElement.scrollWidth > selectedTaskGroupTextElement.clientWidth // 只有顶部当前组别真的被截断时才开启 tooltip，未截断则保持关闭
} // 顶部最终显示和组别列表保持同一套溢出判定口径，避免一个弹一个不弹

const clearSelectedTaskGroupTooltipState = () => {
  showSelectedTaskGroupTooltip.value = false // 鼠标离开顶部当前组别按钮后立即关闭 tooltip，避免悬浮提示停留在页面上
} // 顶部当前组别 tooltip 离开态单独收口，保证提示只跟随当前 hover

watch(() => props.editingTaskGroupId, () => {
  editingTaskGroupColor.value = '' // 切换编辑目标或退出编辑态时同步清掉本地颜色草稿，保证下一次进入编辑态重新以当前组真实颜色为准
  isEditingTaskGroupColorPopoverVisible.value = false // 切换编辑目标或退出编辑态时同步关闭颜色弹层，避免旧弹层残留
  visibleTaskGroupTooltipId.value = '' // 切换编辑目标时同步清掉旧组名 tooltip 状态，避免上一个 hover 结果残留到新组项
  showSelectedTaskGroupTooltip.value = false // 编辑态变化时同步清掉顶部当前组别 tooltip 状态，避免浮层交互后保留旧悬浮结果
}) // 编辑目标变化时统一重置编辑态颜色弹层，避免双击切组后仍停留在旧弹层状态

watch(() => props.isTaskGroupPopoverVisible, latestIsTaskGroupPopoverVisible => {
  if (latestIsTaskGroupPopoverVisible) return
  newTaskGroupColor.value = '' // 外层组别浮层关闭后同步清掉新增态颜色草稿，避免下次打开误用上次颜色
  isTaskGroupColorPopoverVisible.value = false // 外层浮层关闭时也同步关闭新增颜色弹层，避免残留二级弹层继续停留在页面上
}) // 新增态颜色显隐完全跟随外层组别浮层生命周期，避免局部 UI 状态在关闭后残留

const getTaskGroupColor = (taskGroupName: string) => {
  return props.taskGroups.find(item => item.taskGroup === taskGroupName)?.taskGroupColor || '#dcdfe6'
} // 当前选中组别的色点直接从已加载组列表里回查，避免父层额外再传一个展示专用字段

const formatCounterGroupMeta = (taskGroupItem: TaskGroupEntity) => {
  return taskGroupItem.groupType === 'counter' ? `计数组 初始值 ${taskGroupItem.counterInitialValue}${taskGroupItem.counterUnit || ''}` : '普通组'
} // 组别胶囊下方继续用一条紧凑文案展示当前类型和计数组配置，保证拆组件后信息密度不变
</script>

<template>
  <div style="display: flex; flex-direction: column; gap: 8px;">
    <div style="display: flex; align-items: center; gap: 8px;">
      <!-- 组别改成下拉选择，直接复用固定任务组配置里的已有组别 -->
      <div style="display: flex; align-items: center; gap: 8px; white-space: nowrap; flex-shrink: 0;">
        <span>组别</span>
        <el-popover v-model:visible="isTaskGroupPopoverVisibleModel" placement="bottom-start" :width="TASK_GROUP_POPOVER_WIDTH" trigger="click"
          @hide="props.onResetTaskGroupEditingState()">
          <div style="display: flex; flex-direction: column; gap: 8px; max-width: 100%;">
            <!-- 1_新增组别 -->
            <div style="display: flex; align-items: center; gap: 6px; white-space: nowrap;">
              <el-switch v-model="newTaskGroupIsCounterModel" inline-prompt active-text="计数组" inactive-text="普通组">
              </el-switch>
              <el-input v-model="newTaskGroupModel" placeholder="组名" size="small" @keyup.enter="handleSubmitTaskGroup()"
                :style="{ width: newTaskGroupIsCounterModel ? '108px' : '176px', flexShrink: '0' }"></el-input>
              <!-- 计数组的弹框 -->
              <template v-if="newTaskGroupIsCounterModel">
                <el-input-number v-model="newTaskGroupCounterInitialValueModel" :controls="false" size="small" style="width: 55px; flex-shrink: 0;">
                </el-input-number>
                <el-input v-model="newTaskGroupCounterUnitModel" size="small" placeholder="单位" style="width: 50px; flex-shrink: 0;"></el-input>
              </template>
              <!-- 颜色选择按钮 -->
              <el-popover v-model:visible="isTaskGroupColorPopoverVisible" placement="bottom" :width="180" trigger="click" :teleported="false">
                <TaskCreateColorPickerPanel :selected-color="newTaskGroupColor" @update:selected-color="handleSelectNewTaskGroupColor($event)">
                </TaskCreateColorPickerPanel>
                <template #reference>
                  <!-- 新建组别颜色通过二级弹层选择，避免把所有颜色直接铺开占用主浮层宽度 -->
                  <el-button circle size="small" @click.stop
                    :style="`margin: 0; width: 24px; min-width: 24px; height: 24px; padding: 0; border-radius: 999px; border: ${newTaskGroupColor ? '2px solid #303133' : '1px solid #dcdfe6'}; background-color: ${newTaskGroupColor || '#ffffff'};`">
                  </el-button>
                </template>
              </el-popover>
              <el-button type="primary" size="small" @click="handleSubmitTaskGroup()">新增组别</el-button>
            </div>

            <!-- 2_选择组别 -->
            <div style="display: flex; flex-wrap: wrap; align-items: flex-start; gap: 6px;">
              <div v-for="item in props.taskGroups" :key="item.groupId" @click.stop="props.onQueueSelectTaskGroup(item)"
                @dblclick.stop="props.onStartRenameTaskGroup(item)" @mouseenter="updateTaskGroupTooltipState($event, item.groupId)"
                @mouseleave="clearTaskGroupTooltipState"
                :style="`display: flex; align-items: center; gap: 6px; width: auto; min-width: 0; max-width: ${props.editingTaskGroupId === item.groupId ? 'none' : '90px'}; padding: 6px 10px; border-radius: 14px; border: 1px solid ${props.taskGroup === item.taskGroup ? '#409eff' : '#dcdfe6'}; background-color: ${props.taskGroup === item.taskGroup ? '#ecf5ff' : '#ffffff'}; color: ${props.taskGroup === item.taskGroup ? '#409eff' : '#303133'}; cursor: pointer; box-sizing: border-box; flex: 0 0 auto;`">
                <div :style="`display: flex; align-items: center; min-width: 0; max-width: 100%; flex: 0 1 auto;`">


                  <!-- 编辑态这整项只按内容自适应变宽且保持单行展示，让其它未编辑按钮继续留在同一流式布局里 -->
                  <div v-if="props.editingTaskGroupId === item.groupId"
                    style="display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; width: auto; min-width: 0;">
                    <el-input v-model="editingTaskGroupNameModel" size="small" @click.stop @keyup.enter="handleSubmitRenameTaskGroup(item)"
                      @keyup.esc="props.onCancelRenameTaskGroup()" style="width: 116px; min-width: 116px; flex-shrink: 0;">
                    </el-input>

                    <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
                      <!-- <span style="font-size: 12px; color: #606266;">颜色</span> -->
                      <el-popover v-model:visible="isEditingTaskGroupColorPopoverVisible" placement="bottom" :width="180" trigger="click"
                        :teleported="false">
                        <TaskCreateColorPickerPanel :selected-color="editingTaskGroupColor || item.taskGroupColor"
                          @update:selected-color="selectEditingTaskGroupColor($event)"></TaskCreateColorPickerPanel>


                        <template #reference>
                          <!-- 编辑组别颜色继续通过二级弹层选择，避免把所有颜色直接铺开占用编辑区宽度 -->
                          <el-button circle size="small" @click.stop
                            :style="`margin: 0; width: 24px; min-width: 24px; height: 24px; padding: 0; border-radius: 999px; border: ${(editingTaskGroupColor || item.taskGroupColor) ? '2px solid #303133' : '1px solid #dcdfe6'}; background-color: ${editingTaskGroupColor || item.taskGroupColor || '#ffffff'};`">
                          </el-button>
                        </template>
                      </el-popover>
                    </div>
                    <template v-if="item.groupType === 'counter'">
                      <!-- <span style="font-size: 12px; color: #606266;">计数组</span> -->
                      <span style="font-size: 12px; color: #606266; white-space: nowrap; flex-shrink: 0;">初始值</span>
                      <el-input-number v-model="editingTaskGroupCounterInitialValueModel" :controls="false" size="small" @click.stop
                        style="width: 52px; min-width: 52px; flex-shrink: 0;"></el-input-number>
                      <!-- <span style="font-size: 12px; color: #606266;">单位</span> -->
                      <el-input v-model="editingTaskGroupCounterUnitModel" size="small" placeholder="如 km / 篇" @click.stop
                        style="width: 38px; min-width: 38px; flex-shrink: 0;"></el-input>
                    </template>
                  </div>

                  <div v-else style="display: flex; flex-direction: column; min-width: 0; max-width: 100%; gap: 2px;">
                    <el-tooltip :visible="visibleTaskGroupTooltipId === item.groupId" :content="item.taskGroup" placement="top" effect="light" manual>
                      <span data-task-group-name="true"
                        style="display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">{{
                          item.taskGroup
                        }}</span>
                    </el-tooltip>
                  </div>
                  <!-- <span style="font-size: 11px; color: #909399; line-height: 1;">{{ formatCounterGroupMeta(item) }}</span> -->
                </div>

                <div v-if="props.editingTaskGroupId === item.groupId" style="display: flex; align-items: center; gap: 4px; flex-shrink: 0;">
                  <el-button type="primary" size="small" @click.stop="handleSubmitRenameTaskGroup(item)">保存</el-button>
                  <el-button size="small" @click.stop="props.onCancelRenameTaskGroup()">取消</el-button>
                  <span @click.stop="handleRemoveTaskGroup(item)" style="display: inline-flex; align-items: center;">
                    <el-button type="danger" size="small" :disabled="isTaskGroupRemoveDisabled(item)">删除</el-button>
                  </span>
                </div>
              </div>
            </div>

            <!-- 当前没有任何组别时给出空状态提示，避免用户误以为浮层内容没有渲染 -->
            <div v-if="!props.taskGroups.length" style="font-size: 12px; color: #909399;">
              暂无组别，请先在上方新增普通组或计数组
            </div>
          </div>

          <!-- 最终展示界面 -->
          <template #reference>
            <span @mouseenter="updateSelectedTaskGroupTooltipState($event)" @mouseleave="clearSelectedTaskGroupTooltipState"
              style="display: inline-flex; align-items: center; width: 100px; min-width: 50px; max-width: 100px; height: 32px; padding-left: 8px; padding-right: 8px; border: 1px solid #dcdfe6; border-radius: 6px; background-color: #ffffff; color: #606266; cursor: pointer; box-sizing: border-box; overflow: hidden; vertical-align: middle;">
              <el-tooltip :disabled="!showSelectedTaskGroupTooltip" :content="props.taskGroup || '请选择组别'" placement="top" effect="light"
                :show-after="60" :hide-after="0">
                <span style="display: flex; align-items: center; width: 100%; min-width: 0; overflow: hidden;">
                  <span v-if="props.taskGroup"
                    :style="`display: inline-block; width: 8px; height: 8px; border-radius: 999px; margin-right: 6px; background-color: ${getTaskGroupColor(props.taskGroup)}; flex-shrink: 0;`">
                  </span>
                  <span data-selected-task-group-name="true"
                    style="display: block; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1;">{{
                      props.taskGroup ||
                      '选择' }}</span>
                </span>
              </el-tooltip>
            </span>
          </template>
        </el-popover>
      </div>

      <!-- 任务名称输入框继续占满剩余空间，并保留最小宽度避免被窗口两侧内容挤没 -->
      <span>任务</span>
      <el-input v-model="taskContextModel" placeholder="请输入任务名称" @keyup.enter="props.onSubmitTask" style=" width:150px; flex-shrink: 0;">
      </el-input>

      <!-- 当前组是计数组时，任务文案继续自由填写，但数量单独走数值输入避免再塞进 taskContext -->
      <div v-if="props.isSelectedCounterGroup" style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
        <!-- <span>计数</span> -->
        <el-input-number v-model="taskCounterValueModel" :controls="false" @keyup.enter="props.onSubmitTask" style="width: 50px;"></el-input-number>
        <span style="min-width: 24px; color: #606266;">{{ props.selectedTaskGroupCounterUnit || '-' }}</span>
      </div>

      <div style="display: flex; justify-content: flex-end; gap: 8px; flex-shrink: 0; margin-left: auto;">
        <el-button type="primary" @click="props.onSubmitTask()">新增</el-button>
        <!-- 无系统标题栏后补一个页面内退出按钮，保证用户仍能显式关闭当前子窗口 -->
        <el-button type="danger" @click="props.onCloseTaskCreateWindow()">退出</el-button>
      </div>
    </div>
  </div>
</template>
