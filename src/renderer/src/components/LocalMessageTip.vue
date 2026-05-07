<script setup lang="ts">
import { ref } from 'vue'

type LocalMessageType = 'success' | 'warning' | 'info' // 本地轻提示只保留当前项目实际用到的三种语义，避免组件接口继续膨胀

const visible = ref(false) // 组件内部单独维护显隐状态，调用方只需要关心什么时候弹提示即可
const messageText = ref('') // 组件内部缓存当前提示文案，保证每次 showMessage 都能直接覆盖上一次内容
const messageType = ref<LocalMessageType>('info') // 组件内部缓存当前提示类型，便于统一切换颜色和边框样式
let messageTimer: ReturnType<typeof setTimeout> | null = null // 组件内部缓存自动关闭定时器，避免连续提示时旧定时器抢先关闭新提示

const hideMessage = () => {
    if (messageTimer) clearTimeout(messageTimer) // 主动关闭时先清掉旧定时器，避免隐藏后又被已过期回调重复操作
    messageTimer = null // 每次关闭后清空定时器引用，保证下一次 showMessage 能重新接管自动关闭时机
    visible.value = false // 组件只通过这一处切回隐藏态，减少不同分支维护同一状态带来的遗漏
} // 轻提示关闭逻辑集中到一个方法里，调用方和内部定时器都复用同一份收口

const showMessage = (type: LocalMessageType, message: string, duration = 500) => {
    hideMessage() // 新提示出现前先收掉上一条，保证顶部同时只显示一条明确反馈
    messageType.value = type // 每次显示前先更新语义类型，保证颜色和当前结果保持一致
    messageText.value = message // 每次显示前写入最新文案，保证用户看到的就是当前这次操作反馈
    visible.value = true // 轻提示直接在当前页面里显示，彻底规避 Electron 多窗口对全局弹层的影响
    messageTimer = setTimeout(() => {
        hideMessage() // 到时后统一走同一套关闭逻辑，避免显示状态和定时器状态不同步
    }, duration)
} // 组件对外暴露 showMessage，让调用方像原来调用消息方法一样简单触发提示

const getMessageStyle = () => {
    if (messageType.value === 'success') return 'position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 4000; display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-radius: 8px; border: 1px solid #c2e7b0; background-color: #f0f9eb; color: #67c23a; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);' // 成功提示沿用绿色语义，保证页面内提示和原有 Element Plus 成功提示认知一致
    if (messageType.value === 'warning') return 'position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 4000; display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-radius: 8px; border: 1px solid #f3d19e; background-color: #fdf6ec; color: #e6a23c; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);' // 警告提示用橙色语义，便于用户第一眼识别输入校验类问题
    return 'position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 4000; display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-radius: 8px; border: 1px solid #b3d8ff; background-color: #ecf5ff; color: #409eff; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);' // 普通信息提示用蓝色语义，区分于成功和警告两类结果
} // 轻提示样式统一按类型计算，避免模板里堆叠过多条件表达式

const getMessageDotStyle = () => {
    if (messageType.value === 'success') return 'display: inline-block; width: 8px; height: 8px; border-radius: 999px; background-color: #67c23a;' // 成功提示的小圆点和主体颜色保持一致，强化语义识别
    if (messageType.value === 'warning') return 'display: inline-block; width: 8px; height: 8px; border-radius: 999px; background-color: #e6a23c;' // 警告提示的小圆点使用橙色，帮助用户快速聚焦当前问题
    return 'display: inline-block; width: 8px; height: 8px; border-radius: 999px; background-color: #409eff;' // 普通信息提示的小圆点使用蓝色，保持组件视觉统一
} // 小圆点样式同样抽成函数，便于模板结构保持简洁

defineExpose({ showMessage, hideMessage }) // 调用方通过 ref 触发页面内提示，不再依赖全局消息服务
</script>

<template>
    <!-- 页面内轻提示固定挂在当前窗口顶部，彻底规避 Electron 子窗口里的全局弹层兼容问题 -->
    <div v-if="visible" :style="getMessageStyle()">
        <span :style="getMessageDotStyle()"></span>
        <span>{{ messageText }}</span>
    </div>
</template>
