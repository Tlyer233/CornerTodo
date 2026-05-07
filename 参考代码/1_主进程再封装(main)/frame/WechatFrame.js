import {BrowserWindow} from "electron";
import icon from '@build/icon.png?asset'
import {join} from "path";

export default class WechatFrame {
  #frame = null
  #parent = null
  #data = null

  constructor(parent) {
    this.#parent = parent
  }

  create() {
    // 创建浏览器窗口。
    this.#frame = new BrowserWindow({
      width: 450,
      height: 550,
      show: false,
      frame: true,
      resizable: false,
      maximizable: false,
      parent: this.#parent,
      modal: true,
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

    this.#frame.webContents.on('will-navigate', (e) => {
      const webContents = this.#frame.webContents
      // // 过滤url地址，只监听需要的url
      const filter = {urls: ['*://crm.xuexiluxian.cn/oauth/*']}

      webContents.session.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
        details.url = details.url.replace("crm.xuexiluxian.cn")
        details.requestHeaders['WechatOauthType'] = 'login'
        if (this.#data && this.#data.token) {
          details.requestHeaders['WechatOauthType'] = 'bind'
          details.requestHeaders['Authorization'] = this.#data.token
        }
        callback({requestHeaders: details.requestHeaders})
      })
      webContents.session.webRequest.onCompleted(filter, (details) => {
        const params = new URLSearchParams(new URL(details.url).search)
        const code = params.get("code")
        // 1. 通知渲染进程
        // a.绑定：调接口
        if (this.#data && this.#data.token) {
          this.#parent.webContents.send('main-to-renderer', {
            name: 'wechat-bind',
            event: 'event',
            data: code
          })
        } else {
          // b.登录：调接口
          this.#parent.webContents.send('main-to-renderer', {
            name: 'wechat-login',
            event: 'event',
            data: code
          })
        }
      })
    })

    this.#frame.loadURL(import.meta.env.RENDERER_VUE_APP_API_BASEURL + "/oauth/wechat")

    // 窗口关闭时，将其设置为null
    this.#frame.on('closed', () => {
      this.#frame = null
    })
  }

  setData(data) {
    this.#data = data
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

  destroy() {
    this.#frame.destroy()
  }

  isDestroyed() {
    if (!this.#frame || this.#frame.isDestroyed()) return true
    return false
  }
}
