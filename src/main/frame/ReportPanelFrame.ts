import { BrowserWindow, screen } from 'electron' // 报告窗口同样基于 BrowserWindow 创建，并复用 screen 计算居中坐标
import { join } from 'node:path' // 预加载脚本路径继续从打包后的主进程目录按相对路径拼接
import { loadRendererRoute } from '../common/loadRendererRoute' // 报告窗口只负责加载独立的 /report 路由页面

const DEFAULT_REPORT_PANEL_WINDOW_WIDTH = 1480 // 报告窗口默认宽度按日报面板的双栏布局预留更充足空间
const DEFAULT_REPORT_PANEL_WINDOW_HEIGHT = 800 // 报告窗口默认高度按日报面板的长内容滚动区预留更充足空间

const getReportPanelWindowPosition = (parentWindow?: BrowserWindow) => {
  const targetDisplay = parentWindow && !parentWindow.isDestroyed() ? screen.getDisplayMatching(parentWindow.getBounds()) : screen.getPrimaryDisplay() // 报告窗口优先在当前主窗口所在屏幕内居中，保证多屏场景仍然落在用户当前操作屏幕
  const { x, y, width, height } = targetDisplay.workArea // 居中计算继续基于可用工作区，避免窗口压到任务栏区域
  return {
    x: Math.round(x + (width - DEFAULT_REPORT_PANEL_WINDOW_WIDTH) / 2),
    y: Math.round(y + (height - DEFAULT_REPORT_PANEL_WINDOW_HEIGHT) / 2)
  } // 手动计算窗口左上角坐标，确保每次打开都稳定落在屏幕正中心
} // 报告窗口位置计算独立收口，后续如需调整尺寸只改这一处即可

export class ReportPanelFrame {
  private frame: BrowserWindow | null = null // 报告窗口实例单独维护，避免窗口创建细节散落到管理器里
  private readonly iconPath: string // Linux 平台图标路径由外部注入，和其它窗口保持一致

  constructor(iconPath: string) {
    this.iconPath = iconPath // 构造时记录图标路径，创建报告窗口时直接复用
  }

  create(parentWindow?: BrowserWindow): BrowserWindow {
    if (this.frame && !this.frame.isDestroyed()) return this.frame // 报告窗口已存在时直接复用，避免重复弹出多个相同窗口
    const reportPanelWindowPosition = getReportPanelWindowPosition(parentWindow) // 创建窗口前先计算当前屏幕上的居中坐标
    const window = new BrowserWindow({
      width: DEFAULT_REPORT_PANEL_WINDOW_WIDTH, // 报告窗口固定使用默认宽度，保持交互简单稳定
      height: DEFAULT_REPORT_PANEL_WINDOW_HEIGHT, // 报告窗口固定使用默认高度，保证迁移后的完整页面能直接展示
      x: reportPanelWindowPosition.x, // 显式传入水平居中坐标，避免不同平台对 center 的处理差异
      y: reportPanelWindowPosition.y, // 显式传入垂直居中坐标，满足“在屏幕正中心弹出”的要求
      show: false, // 等待页面准备完成后再显示，减少白屏闪动
      frame: true, // 报告窗口保留系统顶栏，方便用户直接使用系统关闭按钮关闭当前窗口
      autoHideMenuBar: true, // 报告窗口不需要菜单栏，保持轻量弹窗体验
      resizable: false, // 先保持固定尺寸，严格对齐现有子窗口实现模式
      maximizable: false, // 禁止最大化，避免脱离固定弹窗形态
      minimizable: false, // 禁止最小化，避免窗口跑到任务栏影响使用
      parent: parentWindow, // 有主窗口时把报告窗口挂成其子窗口，保持窗口关系清晰
      modal: true, // 报告窗口打开期间阻塞父窗口交互，行为上继续仿照现有弹窗窗口
      ...(process.platform === 'linux' ? { icon: this.iconPath } : {}), // Linux 平台补充窗口图标，和其它窗口保持一致
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'), // electron-vite 会把主进程打成 out/main/index.js，因此这里统一回到相对 out/main 的上一级同级 preload 目录，保证开发态和安装包都能命中
        sandbox: false // 与现有窗口保持一致，允许 preload 使用 Node 能力
      }
    })
    window.once('ready-to-show', () => {
      window.show() // 页面准备完成后再显示，保证用户一打开就能直接查看报告
      window.focus() // 显示后立即聚焦，减少额外点击
    })
    void loadRendererRoute(window, '/report') // 报告窗口只负责加载报告面板路由
    this.frame = window // 创建完成后缓存实例，供管理器复用和关闭
    return window
  }

  getWindow(): BrowserWindow | null {
    return this.frame // 管理器在少数场景需要直接访问 BrowserWindow 时通过这里获取实例
  }

  isDestroyed(): boolean {
    if (!this.frame || this.frame.isDestroyed()) return true // 无实例或实例已销毁时统一视为不可用
    return false
  }

  isVisible(): boolean {
    if (this.isDestroyed()) return false // 无有效窗口时直接视为不可见
    return this.frame!.isVisible()
  }

  focus(): void {
    if (this.isDestroyed()) return // 无有效窗口时不执行聚焦动作
    this.frame!.focus()
  }

  close(): void {
    if (this.isDestroyed()) return // 无有效窗口时无需重复关闭
    this.frame!.close()
  }
}
