import { BrowserWindow } from 'electron' // 新建任务窗口管理器只依赖窗口类型，用于声明父窗口回调的返回值
import { TaskCreateFrame } from './frame/TaskCreateFrame'

export class TaskCreateWindowManager {
  private readonly taskCreateFrame: TaskCreateFrame // 新建任务窗口完全交给独立管理器维护，避免继续和主窗口逻辑混在一个类里
  private readonly getParentWindow: () => BrowserWindow | null // 打开子窗口时通过回调按需获取当前主窗口实例，避免和主窗口管理器形成强耦合

  constructor(iconPath: string, getParentWindow: () => BrowserWindow | null) {
    this.taskCreateFrame = new TaskCreateFrame(iconPath) // 构造时初始化新建任务窗口封装类，后续所有打开和关闭动作都走这个实例
    this.getParentWindow = getParentWindow // 保存主窗口获取函数，便于首次打开时把弹窗挂到当前主窗口上
  }

  openWindow() {
    if (!this.taskCreateFrame.isDestroyed()) {
      console.log('[task-create-window] 复用已有新建任务窗口并聚焦')
      this.taskCreateFrame.focus() // 新建任务窗口已存在时直接聚焦，避免重复打开多个同类弹窗
      return this.taskCreateFrame.getWindow()
    }
    const parentWindow = this.getParentWindow() || undefined // 主窗口存在时把它作为父窗口传入，让子窗口居中且语义更清晰
    console.log('[task-create-window] 创建新的新建任务窗口')
    return this.taskCreateFrame.create(parentWindow)
  }

  closeWindow(): void {
    if (this.taskCreateFrame.isDestroyed()) return // 当前没有可关闭的新建任务窗口时直接跳过
    console.log('[task-create-window] 关闭新建任务窗口')
    this.taskCreateFrame.close() // 提交或取消后统一关闭弹窗窗口
  }

  isWindowVisible(): boolean {
    if (this.taskCreateFrame.isDestroyed()) return false // 无有效新建任务窗口时直接视为不可见，减少外层判空分支
    return this.taskCreateFrame.isVisible()
  }
}
