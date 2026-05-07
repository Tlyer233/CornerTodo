import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { loadRendererRoute } from '../common/loadRendererRoute'

const DEFAULT_TASK_CREATE_WINDOW_WIDTH = 720 // 新建任务窗口默认宽度继续保持当前双行表单可完整显示的尺寸
const DEFAULT_TASK_CREATE_WINDOW_HEIGHT = 390 // 新建任务窗口默认高度继续保持当前录入区域可完整显示的尺寸

const getTaskCreateWindowPosition = (parentWindow?: BrowserWindow) => {
  const targetDisplay = parentWindow && !parentWindow.isDestroyed() ? screen.getDisplayMatching(parentWindow.getBounds()) : screen.getPrimaryDisplay() // 新建任务窗口优先以当前主窗口所在屏幕为准，保证多屏场景也固定弹在用户当前操作屏幕中央
  const { x, y, width, height } = targetDisplay.workArea // 居中计算基于可用工作区，避免窗口中心点落到任务栏等不可用区域
  return {
    x: Math.round(x + (width - DEFAULT_TASK_CREATE_WINDOW_WIDTH) / 2),
    y: Math.round(y + (height - DEFAULT_TASK_CREATE_WINDOW_HEIGHT) / 2)
  } // 手动计算窗口左上角坐标，替代 BrowserWindow 的自动 center 行为以满足“自行计算”的要求
} // 新建任务窗口位置计算单独收口，便于后续窗口尺寸变更时继续复用同一套居中规则

export class TaskCreateFrame {
  private frame: BrowserWindow | null = null // 新建任务窗口实例单独维护，避免和主窗口状态缠在同一个类里
  private readonly iconPath: string // Linux 图标路径由外部注入，保持窗口创建参数一致

  constructor(iconPath: string) {
    this.iconPath = iconPath // 构造时记录图标路径，创建子窗口时直接使用
  }

  create(parentWindow?: BrowserWindow): BrowserWindow {
    if (this.frame && !this.frame.isDestroyed()) return this.frame // 新建任务窗口已存在时直接复用，避免重复弹多个录入窗口
    const taskCreateWindowPosition = getTaskCreateWindowPosition(parentWindow) // 创建窗口前先手动算出中心坐标，保证每次打开都固定落在屏幕正中间
    const window = new BrowserWindow({
      width: DEFAULT_TASK_CREATE_WINDOW_WIDTH, // 新建任务窗口每次都从固定默认宽度打开，去掉尺寸持久化后保持行为简单稳定
      height: DEFAULT_TASK_CREATE_WINDOW_HEIGHT, // 新建任务窗口每次都从固定默认高度打开，避免再依赖额外状态文件
      x: taskCreateWindowPosition.x, // 新建任务窗口显式使用手动计算出的水平居中坐标，避免不同平台对 center 处理不一致
      y: taskCreateWindowPosition.y, // 新建任务窗口显式使用手动计算出的垂直居中坐标，保证窗口固定弹在屏幕中央
      show: false, // 等待页面准备完成后再显示，减少白屏闪动
      frame: true, // !!! 临时恢复系统标题栏后窗口即可直接拖动，先用系统原生拖拽能力满足“可移动”的诉求
      autoHideMenuBar: true, // 子窗口不需要菜单栏，保持轻量弹窗体验
      resizable: false, // 当前窗口尺寸固定，避免用户拖动缩放后破坏紧凑录入布局
      maximizable: false, // 禁止最大化，让它始终是居中的录入弹窗
      minimizable: false, // 禁止最小化，避免录入中的子窗口跑到任务栏
      parent: parentWindow, // 有主窗口时挂成其子窗口，方便用户理解这是主窗口派生操作
      modal: true, // 新建任务窗口存在期间阻塞父主窗口交互，满足打开后不能继续操作主窗口的要求
      ...(process.platform === 'linux' ? { icon: this.iconPath } : {}), // Linux 平台补充应用图标，和主窗口逻辑一致
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'), // electron-vite 会把主进程打成 out/main/index.js，因此这里统一回到相对 out/main 的上一级同级 preload 目录，保证开发态和安装包都能命中
        sandbox: false // 与主窗口保持一致，允许 preload 使用 Node 能力
      }
    })
    window.once('ready-to-show', () => {
      window.show() // 页面准备完成后再显示，保证用户一打开就能直接录入
      window.focus() // 显示后立即聚焦，减少额外点击
    })
    void loadRendererRoute(window, '/task-create') // 子窗口只负责加载新建任务路由页面
    this.frame = window // 创建完成后缓存实例，供管理器复用或关闭
    return window
  }

  getWindow(): BrowserWindow | null {
    return this.frame // 管理器需要在少数场景直接访问 BrowserWindow 能力时通过这里获取实例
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
