import { BrowserWindow } from 'electron'
import { TestPanelFrame } from './frame/TestPanelFrame'

export class TestPanelWindowManager {
  private readonly testPanelFrame: TestPanelFrame
  private readonly getParentWindow: () => BrowserWindow | null

  constructor(iconPath: string, getParentWindow: () => BrowserWindow | null) {
    this.testPanelFrame = new TestPanelFrame(iconPath)
    this.getParentWindow = getParentWindow
  }

  openWindow() {
    if (!this.testPanelFrame.isDestroyed()) {
      console.log('[test-panel-window] 复用已有测试面板窗口并聚焦')
      this.testPanelFrame.focus()
      return this.testPanelFrame.getWindow()
    }
    const parentWindow = this.getParentWindow() || undefined
    console.log('[test-panel-window] 创建新的测试面板窗口')
    return this.testPanelFrame.create(parentWindow)
  }

  closeWindow(): void {
    if (this.testPanelFrame.isDestroyed()) return
    console.log('[test-panel-window] 关闭测试面板窗口')
    this.testPanelFrame.close()
  }

  isWindowVisible(): boolean {
    if (this.testPanelFrame.isDestroyed()) return false
    return this.testPanelFrame.isVisible()
  }
}
