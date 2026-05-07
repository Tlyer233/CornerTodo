<script setup lang="ts">
import { ref } from 'vue'

interface ConfirmDialogOptions {
  title: string
  message: string
  confirmButtonText?: string
  cancelButtonText?: string
} // 本地确认框只保留当前项目删除确认需要的最小字段，避免组件接口为未用能力提前膨胀

const visible = ref(false) // 组件内部单独维护显隐状态，让调用方只通过 openConfirm 打开确认框
const dialogTitle = ref('确认操作') // 组件内部缓存标题文案，保证每次打开都能带上调用方传入的语义标题
const dialogMessage = ref('') // 组件内部缓存确认内容，避免删除确认等场景继续依赖全局消息框
const confirmButtonText = ref('确定') // 组件内部缓存确认按钮文案，便于不同调用场景复用同一组件
const cancelButtonText = ref('取消') // 组件内部缓存取消按钮文案，保持确认框在不同场景下仍可读
let resolveConfirmResult: ((confirmed: boolean) => void) | null = null // 组件内部保留 Promise 的 resolve，便于继续沿用 await 式调用体验

const closeDialog = (confirmed: boolean) => {
  visible.value = false // 无论确认还是取消都先关闭弹层，避免后续页面点击继续被遮罩拦截
  if (resolveConfirmResult) resolveConfirmResult(confirmed) // 关闭时把当前选择结果回传给调用方，保持逻辑出口统一
  resolveConfirmResult = null // 每次完成一轮确认后清掉 resolve 引用，避免下次调用串用旧 Promise
} // 确认框关闭逻辑集中到一处，避免确认和取消分支重复维护同一批状态

const openConfirm = (options: ConfirmDialogOptions) => {
  dialogTitle.value = options.title // 打开前先写入标题，保证弹层显示的就是当前这次操作语义
  dialogMessage.value = options.message // 打开前先写入正文，保证用户看到的确认内容和当前操作完全对应
  confirmButtonText.value = options.confirmButtonText || '确定' // 未传确认文案时回退默认值，避免组件调用方每次重复传同样配置
  cancelButtonText.value = options.cancelButtonText || '取消' // 未传取消文案时回退默认值，保持确认框接口足够轻量
  visible.value = true // 数据准备完成后再显示弹层，避免用户看到标题和内容切换闪动
  return new Promise<boolean>(resolve => {
    resolveConfirmResult = resolve // 当前这一轮确认的 Promise 只交给组件内部按钮点击结果统一回传
  })
} // 对外暴露 await 式确认入口，让调用方可以像原来使用 MessageBox 一样顺序编排业务代码

defineExpose({ openConfirm }) // 调用方通过 ref 调 openConfirm，避免在 Electron 子窗口里继续依赖全局确认框服务
</script>

<template>
  <!--二次确认-->
  <div v-if="visible" style="position: fixed; inset: 0; z-index: 4000; display: flex; align-items: center; justify-content: center;
       background-color: rgba(15, 23, 42, 0.28); " @click="closeDialog(false)">
    <!-- 点击遮罩只表示取消当前确认，弹层主体内部继续阻止冒泡防止误关 -->
    <div
      style="display: flex; flex-direction: column; gap: 12px; width: min(420px, 78vw); min-width: min(320px, 78vw); max-width: 78vw; max-height: calc(100vh - 48px); padding: clamp(14px, 2vw, 18px); border-radius: 14px; border: 1px solid rgba(255, 255, 255, 0.48); background: rgba(248, 249, 252, 0.96); box-shadow: 0 16px 36px rgba(15, 23, 42, 0.18); overflow: auto;"
      @click.stop>
      <!-- 标题区域直接展示本次确认动作的语义，避免用户误解当前操作的影响 -->
      <div style="display: flex; align-items: center; gap: 8px; color: #303133; font-size: 16px; font-weight: 600;">
        <span style="display: inline-block; width: 8px; height: 8px; border-radius: 999px; background-color: #e6a23c;"></span>
        <span>{{ dialogTitle }}</span>
      </div>
      <!-- 正文区域只展示当前确认内容，保持对删除等高风险动作的提示清晰明确 -->
      <div style="color: #606266; line-height: 1.6;">
        {{ dialogMessage }}
      </div>
      <!-- 按钮区域维持右对齐，保持和常见确认框操作习惯一致 -->
      <div style="display: flex; justify-content: flex-end; gap: 8px;">
        <el-button @click="closeDialog(false)">{{ cancelButtonText }}</el-button>
        <el-button type="primary" @click="closeDialog(true)">{{ confirmButtonText }}</el-button>
      </div>
    </div>
  </div>
</template>
