import {BrowserWindow} from 'electron'
import icon from '@build/icon.png?asset'
import {is} from '@electron-toolkit/utils'
import {join} from 'path'

export default class ChatFrame {
  #frame = null
  #width = 1000
  #height = 500
  #url = ""

  constructor(url) {
    this.#url = url
  }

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
        preload: join(__dirname, '../preload/index.js'),
        webSecurity: false
      }
    })


    this.#frame.on('ready-to-show', () => {
      this.#frame.show()
    })

    // 根据环境变量加载远程 URL 进行开发，或者加载本地 HTML 文件进行生产。
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      //打开浏览器调试
      this.#frame.webContents.openDevTools()
      this.#frame.loadURL(process.env['ELECTRON_RENDERER_URL'] + "/#" + this.#url)
    } else {
      this.#frame.loadFile(join(__dirname, '../renderer/index.html'), {
        hash: this.#url
      })
    }

  }

  show() {
    this.#frame.show()
  }

  close() {
    this.#frame.close();
  }

  hide() {
    this.#frame.hide()
  }

  isDestroyed(){
    if(!this.#frame || this.#frame.isDestroyed()) return true
    return false
  }
  destroy() {
    this.#frame.close()
    this.#frame.destroy()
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
  setMinimumSize(width, height) {
    this.#frame.setMinimumSize(width, height)
  }

  //调整窗口的width和 height. 如果 width 或 height 低于任何设定的最小尺寸约束，窗口将对齐到约束的最小尺寸。
  setSize(width, height) {
    this.#frame.setSize(width, height)
  }

  //将窗口移动到 x 和 y。
  setPosition(x, y) {
    this.#frame.setPosition(x, y)
  }

  reset() {
    this.setResizable(false)
    this.setMaximizable(false)
    this.setMinimumSize(this.#width, this.#height)
    this.setSize(this.#width, this.#height)
  }

  //最小化
  minimize() {
    this.#frame.minimize()
  }

  getSize() {
    return this.#frame.getSize()
  }

  getWindow() {
    return this.#frame
  }
}


// #frame: BrowserWindow 类型的私有属性，用于存储浏览器窗口。
// #width: number 类型的私有属性，用于存储窗口的宽度。
// #height: number 类型的私有属性，用于存储窗口的高度。
// #url: string 类型的私有属性，用于存储窗口的 URL。

// constructor(url: string): 构造函数，用于初始化 #url 属性。
// create(): 创建浏览器窗口的方法。
// show(): 显示窗口的方法。
// hide(): 隐藏窗口的方法。
// destroy(): 销毁窗口的方法。
// setMaximizable(flag: boolean): 设置用户是否可以手动最大化窗口的方法，在 Linux 上不起作用。
// setResizable(flag: boolean): 设置用户是否可以手动调整窗口大小的方法。
// setMinimumSize(width: number, height: number): 设置窗口最小化的 width 和 height 的方法。
// setSize(width: number, height: number): 调整窗口的 width 和 height 的方法。如果 width 或 height 低于任何设定的最小尺寸约束，窗口将对齐到约束的最小尺寸。
// setPosition(x: number, y: number): 将窗口移动到 x 和 y 的方法。
// reset(): 重置窗口大小和位置的方法。
// minimize(): 最小化窗口的方法。
// getSize(): 获取窗口大小的方法。
// getWindow(): 获取浏览器窗口的方法。
