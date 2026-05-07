import { BrowserWindow } from 'electron' // 报告窗口管理器只依赖窗口类型，用于声明父窗口回调返回值
import { ReportPanelFrame } from './frame/ReportPanelFrame' // 报告窗口的创建与复用细节统一下沉到独立 frame 类里

export class ReportPanelWindowManager {
  private readonly reportPanelFrame: ReportPanelFrame // 报告窗口完全交给独立管理器维护，避免继续和主窗口逻辑混在一起
  private readonly getParentWindow: () => BrowserWindow | null // 打开报告窗口时通过回调按需获取当前主窗口实例，避免形成双向强耦合

  constructor(iconPath: string, getParentWindow: () => BrowserWindow | null) {
    this.reportPanelFrame = new ReportPanelFrame(iconPath) // 构造时初始化报告窗口封装类，后续所有打开和关闭动作都走这个实例
    this.getParentWindow = getParentWindow // 保存主窗口获取函数，便于首次打开时把报告窗口挂到当前主窗口上
  }

  openWindow() {
    if (!this.reportPanelFrame.isDestroyed()) {
      console.log('[report-panel-window] 复用已有报告窗口并聚焦')
      this.reportPanelFrame.focus() // 报告窗口已存在时直接聚焦，避免重复打开多个同类窗口
      return this.reportPanelFrame.getWindow()
    }
    const parentWindow = this.getParentWindow() || undefined // 主窗口存在时把它作为父窗口传入，让报告窗口居中且窗口关系更清晰
    console.log('[report-panel-window] 创建新的报告窗口')
    return this.reportPanelFrame.create(parentWindow)
  }

  closeWindow(): void {
    if (this.reportPanelFrame.isDestroyed()) return // 当前没有可关闭的报告窗口时直接跳过
    console.log('[report-panel-window] 关闭报告窗口')
    this.reportPanelFrame.close() // 关闭时统一走 frame 封装，保持和其它窗口一致
  }

  isWindowVisible(): boolean {
    if (this.reportPanelFrame.isDestroyed()) return false // 无有效报告窗口时直接视为不可见，减少外层判空分支
    return this.reportPanelFrame.isVisible()
  }
}
