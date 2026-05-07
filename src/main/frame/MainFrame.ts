import { BrowserWindow, shell, screen } from 'electron'
import { join } from 'node:path'
import { loadRendererRoute } from '../common/loadRendererRoute'

export class MainFrame {
  private frame: BrowserWindow | null = null // 主窗口实例只在这个类里维护，避免窗口创建细节继续散落在管理器中
  private readonly iconPath: string // Linux 图标路径由外部注入，和原有主进程入口保持一致

  constructor(iconPath: string) {
    this.iconPath = iconPath // 构造时记录图标路径，创建主窗口时直接复用
  }

  create(): BrowserWindow {
    if (this.frame && !this.frame.isDestroyed()) return this.frame // 已存在可用主窗口时直接复用，避免重复创建
    const primaryBounds = screen.getPrimaryDisplay().bounds // 主窗口继续固定在主屏左上角，保持原有交互习惯
    const window = new BrowserWindow({
      width: 320, // 主窗口宽度保持原有尺寸，避免这次拆分类改动视觉布局
      height: 320, // 主窗口高度保持原有尺寸，避免这次拆分类改动视觉布局
      x: primaryBounds.x, // 主窗口继续贴在主屏左上角
      y: primaryBounds.y, // 主窗口继续贴在主屏左上角
      show: false, // 仍然默认隐藏，等待热区触发显示
      frame: false, // 保持无边框样式，和当前 CornerTODO 展示形态一致
      autoHideMenuBar: true, // 主窗口继续隐藏系统菜单栏
      skipTaskbar: true, // 主窗口继续不占任务栏，只保留托盘入口
      ...(process.platform === 'linux' ? { icon: this.iconPath } : {}), // Linux 平台补充应用图标，和原有逻辑一致
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'), // electron-vite 会把主进程打成 out/main/index.js，因此这里统一回到相对 out/main 的上一级同级 preload 目录，保证开发态和安装包都能命中
        sandbox: false // 与项目当前模板保持一致，允许 preload 使用 Node 能力
      }
    })
    window.webContents.setWindowOpenHandler((details) => {
      shell.openExternal(details.url) // 外链仍然交给系统默认浏览器打开，不在应用内额外开窗口
      return { action: 'deny' }
    })
    void loadRendererRoute(window, '/') // 主窗口只负责加载主页路由，页面细节统一交给渲染进程处理
    this.frame = window // 创建完成后缓存窗口实例，供管理器后续反复调用
    return window
  }

  getWindow(): BrowserWindow | null {
    return this.frame // 管理器需要在少数场景直接访问 BrowserWindow 能力时通过这个方法获取实例
  }

  isDestroyed(): boolean {
    if (!this.frame || this.frame.isDestroyed()) return true // 无实例或实例已销毁时统一视为不可用
    return false
  }

  isVisible(): boolean {
    if (this.isDestroyed()) return false // 无有效窗口时直接视为不可见，减少外部判空分支
    return this.frame!.isVisible()
  }

  isMinimized(): boolean {
    if (this.isDestroyed()) return false // 无有效窗口时无需继续判断最小化状态
    return this.frame!.isMinimized()
  }

  restore(): void {
    if (this.isDestroyed()) return // 无有效窗口时直接跳过恢复动作
    this.frame!.restore()
  }

  show(): void {
    if (this.isDestroyed()) return // 无有效窗口时不执行显示动作
    this.frame!.show()
  }

  hide(): void {
    if (this.isDestroyed()) return // 无有效窗口时不执行隐藏动作
    this.frame!.hide()
  }

  focus(): void {
    if (this.isDestroyed()) return // 无有效窗口时不执行聚焦动作
    this.frame!.focus()
  }

  moveTop(): void {
    if (this.isDestroyed()) return // 无有效窗口时不执行置顶动作
    this.frame!.moveTop()
  }

  setAlwaysOnTop(flag: boolean, level?: Parameters<BrowserWindow['setAlwaysOnTop']>[1]): void {
    if (this.isDestroyed()) return // 无有效窗口时不执行置顶层级变更
    this.frame!.setAlwaysOnTop(flag, level)
  }

  setPosition(x: number, y: number): void {
    if (this.isDestroyed()) return // 无有效窗口时不执行位置调整
    this.frame!.setPosition(x, y)
  }

  close(): void {
    if (this.isDestroyed()) return // 无有效窗口时无需重复关闭
    this.frame!.close()
  }
}
