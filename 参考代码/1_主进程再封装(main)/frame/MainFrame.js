import { app, BrowserWindow, ipcMain } from 'electron'
import icon from '@build/icon.png?asset'
import { is } from '@electron-toolkit/utils'
import path from 'path'
import fs from 'fs'

export default class MainFrame {
  #frame = null
  #view = null
  #width = 900
  #height = 670
  #isReady = false

  create() {
    // 创建浏览器窗口。
    this.#frame = new BrowserWindow({
      width: this.#width,
      height: this.#height,
      show: false,
      frame: false,
      resizable: false,
      maximizable: false,
      autoHideMenuBar: true,
      icon,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        webSecurity: false
      }
    })

    this.#frame.on('ready-to-show', () => {
      this.#isReady = true
    })

    // 当主窗体关闭时，则清空所有存储
    this.#frame.on('close', () => {
      this.#frame.webContents.session.clearStorageData()
      if (process.platform !== 'darwin') {
        app.quit()
      }
    })

    // HMR for renderer base on electron-vite cli.
    // 根据 electron-vite cli 进行渲染器的 HMR。
    // 根据环境变量加载远程 URL 进行开发，或者加载本地 HTML 文件进行生产。
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      //打开浏览器调试
      this.#frame.webContents.openDevTools()
      this.#frame.loadURL(process.env['ELECTRON_RENDERER_URL'])
    } else {
      this.#frame.loadFile(path.join(__dirname, '../renderer/index.html'))
    }
  }

  getWindow(){
    return this.#frame
  }

  isReady(){
    return this.#isReady
  }

  show(){
    this.#frame.show()
  }

  close() {
    this.#frame.close();
  }

  hide() {
    this.#frame.hide()
  }

  destroy(){
    this.#frame.close()
    this.#frame.destroy()
  }

  isDestroyed(){
    if(!this.#frame || this.#frame.isDestroyed()) return true
    return false
  }

  // 判断窗口是否最小化
  isMinimized(){
    return this.#frame.isMinimized()
  }

  // 将窗口从最小化状态恢复到以前的状态。
  restore(){
    this.#frame.restore()
  }

  // 聚焦于窗口
  focus(){
    this.#frame.focus()
  }

  //设置用户是否可以手动最大化窗口。 在Linux上不起作用。
  setMaximizable(flag) {
    this.#frame.setMaximizable(flag)
  }

  //设置用户是否可以手动调整窗口大小。
  setResizable(flag) {
    this.#frame.setResizable(flag)
  }

  //设置窗口最小化的 width 和height.
  setMinimumSize(width, height){
    this.#frame.setMinimumSize(width, height)
  }

  //调整窗口的width和 height. 如果 width 或 height 低于任何设定的最小尺寸约束，窗口将对齐到约束的最小尺寸。
  setSize(width, height) {
    this.#frame.setSize(width, height)
  }

  //将窗口移动到 x 和 y。
  setPosition(x, y){
    this.#frame.setPosition(x, y)
  }

  reset(){
    this.setResizable(false)
    this.setMaximizable(false)
    this.setMinimumSize(this.#width, this.#height)
    this.setSize(this.#width, this.#height)
  }

  //最小化
  minimize(){
    this.#frame.minimize()
  }

  getSize(){
    return this.#frame.getSize()
  }

  addBrowserView(view){
    this.#view = view
    this.#frame.addBrowserView(view)
  }

  removeBrowserView(){
    this.#frame.removeBrowserView(this.#view)
  }
}
