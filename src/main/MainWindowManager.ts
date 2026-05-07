import { BrowserWindow, screen } from 'electron' // 主进程这里只保留屏幕能力，窗口创建细节改由 frame 目录下的独立类负责
import { MainFrame } from './frame/MainFrame'

export class MainWindowManager {
  private readonly mainFrame: MainFrame // 主窗口单独拆到 MainFrame，管理器只保留编排职责
  private readonly isTaskCreateWindowVisible: () => boolean // 通过回调感知新建任务窗口可见性，避免把第二个窗口实例继续塞回主窗口管理器
  private readonly closeTaskCreateWindow: () => void // 主窗口关闭时只通过回调关闭新建任务窗口，避免两个窗口管理器相互持有实例
  private readonly isReportPanelWindowVisible: () => boolean // 通过回调感知报告窗口可见性，避免主窗口在报告弹窗期间被自动隐藏
  private readonly closeReportPanelWindow: () => void // 主窗口关闭时同步关闭报告窗口，避免遗留孤立弹窗
  private hasBoundMainWindowEvents = false // 主窗口事件只绑定一次，避免多次显示窗口后重复注册同一批监听器
  private keepVisibleAfterLeave = false // true 表示离开窗口后不自动隐藏
  private readonly hotZoneSize = 1 // 严格监听左上角 1x1 热区
  private readonly pollIntervalMs = 25 // 提升轮询频率以增强任意应用场景触发成功率
  private readonly hideDelayMs = 120 // 轻量延迟避免闪烁与突兀隐藏
  private pollTimer: NodeJS.Timeout | null = null // 鼠标轮询定时器
  private hideTimer: NodeJS.Timeout | null = null // 自动隐藏延迟定时器

  constructor(iconPath: string, isTaskCreateWindowVisible: () => boolean, closeTaskCreateWindow: () => void, isReportPanelWindowVisible: () => boolean, closeReportPanelWindow: () => void) {
    this.mainFrame = new MainFrame(iconPath) // 构造时初始化主窗口封装类，后续所有主窗口动作都走这个实例
    this.isTaskCreateWindowVisible = isTaskCreateWindowVisible // 保存新建任务窗口可见性判断函数，供自动隐藏逻辑跨管理器复用
    this.closeTaskCreateWindow = closeTaskCreateWindow // 保存关闭新建任务窗口的回调，供主窗口销毁时统一收尾
    this.isReportPanelWindowVisible = isReportPanelWindowVisible // 保存报告窗口可见性判断函数，供自动隐藏逻辑跨管理器复用
    this.closeReportPanelWindow = closeReportPanelWindow // 保存关闭报告窗口的回调，供主窗口销毁时统一收尾
  }

  createWindow() {
    if (!this.mainFrame.isDestroyed()) return this.mainFrame.getWindow()! // 主窗口已存在时直接复用，避免重复绑定生命周期事件
    const window = this.mainFrame.create() // 主窗口实例改由 MainFrame 负责创建，管理器这里只做生命周期编排
    console.log('[main-window] 已创建主窗口实例')
    this.applyAlwaysOnTop() // 主窗口创建完成后再统一设置置顶层级，避免窗口创建逻辑散在多个位置
    if (!this.hasBoundMainWindowEvents) {
      window.on('blur', () => this.scheduleHide()) // 失焦后触发自动隐藏判定，保持原有主窗口交互行为
      window.on('closed', () => {
        console.log('[main-window] 主窗口已关闭，开始清理关联子窗口与定时器')
        this.hasBoundMainWindowEvents = false // 主窗口销毁后重置绑定标记，方便下次重建时重新注册事件
        this.closeTaskCreateWindow() // 主窗口关闭时同步关闭新建任务窗口，避免孤立子窗口残留
        this.closeReportPanelWindow() // 主窗口关闭时同步关闭报告窗口，避免孤立子窗口残留
        this.stopAutoControl() // 主窗口关闭时清理热区和隐藏相关定时器
      })
      this.hasBoundMainWindowEvents = true // 主窗口首次创建后记录事件已绑定，后续直接复用已有监听器
    }
    this.startAutoControl() // 创建后立即启动热区与离开隐藏控制
    return window
  }

  getWindow(): BrowserWindow | null {
    return this.mainFrame.getWindow() // 对外暴露当前主窗口实例，供其他独立窗口管理器按需挂接父窗口
  }

  emitTaskCreated(taskPayload: { taskGroup: string; taskContext: string; counterValue?: number }): void {
    if (this.mainFrame.isDestroyed()) return // 主窗口不存在时不继续派发创建结果，避免消息丢给无效窗口
    console.log('[main-window] 向主窗口分发新建任务结果:', taskPayload)
    this.mainFrame.getWindow()!.webContents.send('task:create-submitted', taskPayload) // 把新建任务表单结果回发给主窗口，交给页面补齐颜色、计数值和时间
  }

  emitTaskGroupsChanged(): void {
    if (this.mainFrame.isDestroyed()) return // 主窗口不存在时不派发任务组刷新事件，避免消息丢给无效窗口
    console.log('[main-window] 向主窗口分发任务组变更事件') // 子窗口改名、删除或新增任务组后统一通知主窗口刷新内存数据，避免旧快照再写回磁盘
    this.mainFrame.getWindow()!.webContents.send('task-group:changed')
  }

  emitTodayTasksChanged(): void {
    if (this.mainFrame.isDestroyed()) return // 主窗口不存在时不派发今日任务刷新事件，避免消息丢给无效窗口
    console.log('[main-window] 向主窗口分发今日任务变更事件') // 历史任务移到今日后统一通知主窗口重载今天文件，避免当前界面停留在旧快照
    this.mainFrame.getWindow()!.webContents.send('todo:today-changed')
  }

  showAndFocus(): void {
    this.createWindow() // 每次显示前先确保主窗口实例存在，避免直接操作空窗口引用
    this.pinWindowToTopLeft() // 主窗口每次显示前都强制贴边，保持 CornerTODO 的固定位置习惯
    this.applyAlwaysOnTop() // 每次显示前再次确保置顶层级，避免被其他窗口层级打乱
    if (this.mainFrame.isMinimized()) this.mainFrame.restore() // 最小化状态先恢复，再继续显示和聚焦
    this.mainFrame.show() // 显示主窗口
    this.mainFrame.moveTop() // 强制提到最上层以覆盖当前活跃应用
    this.mainFrame.focus() // 聚焦主窗口，便于立即交互
    console.log('[main-window] 主窗口已显示并聚焦')
  }

  togglePinState(): boolean {
    this.keepVisibleAfterLeave = !this.keepVisibleAfterLeave // 简单切换：只控制离开后是否自动隐藏
    if (this.keepVisibleAfterLeave) this.clearHideTimer() // 关闭自动隐藏时立即取消已有隐藏任务
    if (!this.keepVisibleAfterLeave) this.scheduleHide() // 开启自动隐藏时立即恢复离开隐藏策略
    console.log(`[main-window] 已切换自动隐藏状态: ${this.keepVisibleAfterLeave ? '固定显示' : '离开自动隐藏'}`)
    return this.keepVisibleAfterLeave // 返回真实状态，供渲染进程同步按钮样式
  }

  getPinState(): boolean {
    return this.keepVisibleAfterLeave // 暴露“离开后保持显示”真实状态
  }

  private applyAlwaysOnTop(): void {
    if (this.mainFrame.isDestroyed()) return // 主窗口不可用时不再继续设置层级
    this.mainFrame.setAlwaysOnTop(true, 'screen-saver') // 使用更高层级保证任意应用之上也可唤起
  }

  private pinWindowToTopLeft(): void {
    if (this.mainFrame.isDestroyed()) return // 主窗口不可用时不执行贴边动作
    const primaryBounds = screen.getPrimaryDisplay().bounds // 主屏幕边界
    this.mainFrame.setPosition(primaryBounds.x, primaryBounds.y) // 强制贴到左上角
  }

  private isInHotZone(cursorX: number, cursorY: number): boolean {
    const primaryBounds = screen.getPrimaryDisplay().bounds // 只判断主屏热区
    const inX = cursorX >= primaryBounds.x && cursorX < primaryBounds.x + this.hotZoneSize // X 命中 1 像素
    const inY = cursorY >= primaryBounds.y && cursorY < primaryBounds.y + this.hotZoneSize // Y 命中 1 像素
    return inX && inY // 同时命中才算触发热区
  }

  private isCursorInWindow(): boolean {
    if (this.mainFrame.isDestroyed()) return false // 无窗口时直接视为不在窗口区域
    const point = screen.getCursorScreenPoint() // 获取当前鼠标坐标
    const bounds = this.mainFrame.getWindow()!.getBounds() // 获取主窗口矩形区域，用于判断鼠标是否仍停留在窗口内
    const inX = point.x >= bounds.x && point.x < bounds.x + bounds.width // 判断 X 是否在窗口内
    const inY = point.y >= bounds.y && point.y < bounds.y + bounds.height // 判断 Y 是否在窗口内
    return inX && inY // 同时满足 X/Y 才算在窗口内
  }

  private scheduleHide(): void {
    if (this.keepVisibleAfterLeave) return // 关闭自动隐藏时直接跳过
    if (this.isTaskCreateWindowVisible()) return // 新建任务子窗口打开期间不隐藏主窗口，避免用户录入时主界面突然消失
    if (this.isReportPanelWindowVisible()) return // 报告窗口打开期间不隐藏主窗口，避免查看报告时父窗口突然消失
    if (this.hideTimer) return // 已存在隐藏任务时不重复创建，避免轮询不断重置导致永远无法隐藏
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null // 定时器触发后立即清空引用，允许后续重新排程
      if (this.keepVisibleAfterLeave) return // 延迟到期后再次校验开关状态
      if (this.isTaskCreateWindowVisible()) return // 子窗口仍在显示时继续保持主窗口可见，避免弹窗交互中断
      if (this.isReportPanelWindowVisible()) return // 报告窗口仍在显示时继续保持主窗口可见，避免查看期间被收起
      if (this.isCursorInWindow()) return // 鼠标回到窗口内则取消隐藏
      if (this.mainFrame.isDestroyed()) return // 无有效窗口时不执行隐藏
      this.mainFrame.hide() // 满足条件后执行隐藏
      console.log('[main-window] 鼠标离开主窗口，已自动隐藏')
    }, this.hideDelayMs)
  }

  private clearHideTimer(): void {
    if (!this.hideTimer) return // 无定时器时无需处理
    clearTimeout(this.hideTimer) // 清理隐藏延迟任务
    this.hideTimer = null // 重置引用避免重复清理
  }

  private startAutoControl(): void {
    if (this.pollTimer) return // 已启动轮询时避免重复启动
    this.pollTimer = setInterval(() => {
      if (this.mainFrame.isDestroyed()) return // 窗口不可用时跳过本次轮询
      const cursor = screen.getCursorScreenPoint() // 读取当前鼠标位置
      if (this.isInHotZone(cursor.x, cursor.y)) {
        this.showAndFocus() // 命中热区时弹出应用
        return // 本轮命中后无需继续走隐藏判定
      }
      if (this.keepVisibleAfterLeave) {
        this.clearHideTimer() // 关闭自动隐藏期间持续取消隐藏任务
        return // 关闭自动隐藏期间跳过离开隐藏判定
      }
      if (this.isTaskCreateWindowVisible()) {
        this.clearHideTimer() // 新建任务子窗口显示期间始终取消隐藏任务，保持主窗口稳定
        return
      }
      if (this.isReportPanelWindowVisible()) {
        this.clearHideTimer() // 报告窗口显示期间始终取消隐藏任务，保持主窗口和报告窗口一起稳定可见
        return
      }
      if (!this.mainFrame.isVisible()) return // 已隐藏窗口不执行离开判定
      if (this.isCursorInWindow()) {
        this.clearHideTimer() // 鼠标仍在窗口内则取消隐藏任务
      } else {
        this.scheduleHide() // 鼠标离开窗口区域后启动隐藏倒计时
      }
    }, this.pollIntervalMs)
  }

  private stopAutoControl(): void {
    if (this.pollTimer) clearInterval(this.pollTimer) // 停止轮询避免泄漏
    this.pollTimer = null // 重置轮询定时器引用
    this.clearHideTimer() // 同步清理隐藏延迟任务
  }
}
