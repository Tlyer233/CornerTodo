import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { loadRendererRoute } from '../common/loadRendererRoute'

const DEFAULT_TEST_PANEL_WINDOW_WIDTH = 800
const DEFAULT_TEST_PANEL_WINDOW_HEIGHT = 600

const getTestPanelWindowPosition = (parentWindow?: BrowserWindow) => {
  const targetDisplay = parentWindow && !parentWindow.isDestroyed() ? screen.getDisplayMatching(parentWindow.getBounds()) : screen.getPrimaryDisplay()
  const { x, y, width, height } = targetDisplay.workArea
  return {
    x: Math.round(x + (width - DEFAULT_TEST_PANEL_WINDOW_WIDTH) / 2),
    y: Math.round(y + (height - DEFAULT_TEST_PANEL_WINDOW_HEIGHT) / 2)
  }
}

export class TestPanelFrame {
  private frame: BrowserWindow | null = null
  private readonly iconPath: string

  constructor(iconPath: string) {
    this.iconPath = iconPath
  }

  create(parentWindow?: BrowserWindow): BrowserWindow {
    if (this.frame && !this.frame.isDestroyed()) return this.frame
    const testPanelWindowPosition = getTestPanelWindowPosition(parentWindow)
    const window = new BrowserWindow({
      width: DEFAULT_TEST_PANEL_WINDOW_WIDTH,
      height: DEFAULT_TEST_PANEL_WINDOW_HEIGHT,
      x: testPanelWindowPosition.x,
      y: testPanelWindowPosition.y,
      show: false,
      frame: true,
      autoHideMenuBar: true,
      resizable: true,
      maximizable: false,
      minimizable: false,
      parent: parentWindow,
      modal: false,
      ...(process.platform === 'linux' ? { icon: this.iconPath } : {}),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: false
      }
    })
    window.once('ready-to-show', () => {
      window.show()
      window.focus()
    })
    void loadRendererRoute(window, '/test-panel')
    this.frame = window
    return window
  }

  getWindow(): BrowserWindow | null {
    return this.frame
  }

  isDestroyed(): boolean {
    if (!this.frame || this.frame.isDestroyed()) return true
    return false
  }

  isVisible(): boolean {
    if (this.isDestroyed()) return false
    return this.frame!.isVisible()
  }

  focus(): void {
    if (this.isDestroyed()) return
    this.frame!.focus()
  }

  close(): void {
    if (this.isDestroyed()) return
    this.frame!.close()
  }
}
