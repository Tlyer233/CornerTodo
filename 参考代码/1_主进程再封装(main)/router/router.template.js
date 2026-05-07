import EventRoute from "./EventRoute"
import TaskFrame from "../frame/TaskFrame";
import os from 'os'
import fs from 'fs'
import path from 'path'
import https from 'https'
import {successIcon, errorIcon} from "../common/inc";
import ChatFrame from "../frame/ChatFrame";
import WechatFrame from "../frame/WechatFrame";
import {app} from "electron";


const routers = new Array();

let taskWindow = null, wechatWindow = null,chatWindow = null;
/**
 * 检查更新
 */
routers.push(
  new EventRoute('checking-for-update', 'event', (api, data = {}) => {
    console.log('checking-for-update')
  })
)

/**
 * 有可用更新
 */
routers.push(
  new EventRoute('update-available', 'event', (api, data = {}) => {
    console.log('update-available')
  })
)

/**
 * 无可用更新
 */
routers.push(
  new EventRoute('update-not-available', 'event', (api, data = {}) => {
    console.log('update-not-available')
    let interval = setInterval(() => {
      if (api.window.isReady()) {
        api.loadingWindow.destroy()
        api.window.show()
        clearInterval(interval)
      }
    }, 1000)
  })
)

/**
 * 下载更新
 */
routers.push(
  new EventRoute('download-progress', 'event', (api, data = {}) => {
    console.log('download-progress')
  })
)

/**
 * 下载更新完成
 */
routers.push(
  new EventRoute('update-downloaded', 'event', (api, data = {}) => {
    console.log('update-downloaded')
  })
)


/**
 *  记住我
 */
routers.push(
  new EventRoute('rememberme-init', 'event', (api, data = {}) => {
    const installDir =  path.dirname(app.getPath('exe'))
    const file = installDir + "/" + "data.db"
    if(!fs.existsSync(file)){
      return
    }
    const content = fs.readFileSync(file, {encoding: 'UTF-8'})
    const rememberMe = JSON.parse(content)


    const window = api.window.getWindow();
    window.webContents.send('main-to-renderer', {
      name: 'remember-me',
      event: 'event',
      data: rememberMe
    })
  })
)

/**
 *  记住我
 */
routers.push(
  new EventRoute('rememberme', 'event', (api, data = {}) => {
    const installDir =  path.dirname(api.app.getPath('exe'))
    const isRememberMe = data.data.rememberme
    const file = installDir + "/" + "data.db"
    const json = JSON.stringify(data.data)
    if(isRememberMe){// 记住我
      fs.writeFileSync(file, json)
    }else{// 取消记住我
      fs.unlinkSync(file)
    }
  })
)

/**
 *  登陆成功
 */
routers.push(
  new EventRoute('login-success', 'event', (api, data = {}) => {
    const {width, height} = api.screen.size
    const windowWidth = width * 0.9
    const windowHeight = height * 0.8
    api.window.setMaximizable(true)
    api.window.setResizable(true)
    api.window.setSize(Math.floor(windowWidth), Math.floor(windowHeight))
    api.window.setMinimumSize(Math.floor(windowWidth), Math.floor(windowHeight))
    api.window.setPosition(Math.floor((width - windowWidth) / 2), Math.floor((height - windowHeight) / 2))
  })
)
/**
 *  退出登录
 */
routers.push(
  new EventRoute('logout-success', 'event', (api, data = {}) => {
    const {width, height} = api.screen.size
    api.window.reset()
    const windowSize = api.window.getSize()
    const windowWidth = windowSize[0]
    const windowHeight = windowSize[1]
    api.window.setPosition(Math.floor((width - windowWidth) / 2), Math.floor((height - windowHeight) / 2))
  })
)

/**
 *  关闭窗口
 */
routers.push(
  new EventRoute('close-window', 'event', (api, data = {}) => {
    api.app.quit()
  })
)

/**
 * 窗口最小化
 */
routers.push(
  new EventRoute('mini-window', 'event', (api, data = {}) => {
    api.window.minimize()
  })
)

/**
 * 默认浏览器，打开URL
 */
routers.push(
  new EventRoute('open-browser-url', 'event', (api, data = {}) => {
    api.shell.openExternal(data.data)
  })
)

/**
 * 打开新的窗体
 */
routers.push(
  new EventRoute('open-window-frame', 'event', (api, data = {}) => {
    if (data.data.frame == 'taskFrame') {
      if (!taskWindow || taskWindow.isDestroyed()) {
        taskWindow = new TaskFrame(data.data.url)
        taskWindow.create()
      } else { // 判断taskWindow是否已经创建，有则显示，无则创建
        taskWindow.show()
      }
    } else if (data.data.frame == 'chatFrame') {
      if (!chatWindow || chatWindow.isDestroyed()) {
        chatWindow = new ChatFrame(data.data.url)
        chatWindow.create()
      } else { // 判断chatWindow是否已经创建，有则显示，无则创建
        chatWindow.show()
      }
    }
  })
)

/**
 * 关闭聊天窗口
 */
routers.push(
  new EventRoute('close-chat-window', 'event', (api, data = {}) => {
    chatWindow.destroy()
    chatWindow = null
  })
)

/**
 * 微信登录
 */
routers.push(
  new EventRoute('wechat-login', 'event', (api, data = {}) => {
    if (!wechatWindow || wechatWindow.isDestroyed()) {
      wechatWindow = new WechatFrame(api.window.getWindow());
      wechatWindow.setData(data.data)
      wechatWindow.create()
    } else {
      wechatWindow.show()
    }
  })
)

/**
 * 微信登录成功
 */
routers.push(
  new EventRoute('wechat-logined', 'event', (api, data = {}) => {
    if (wechatWindow && !wechatWindow.isDestroyed()) {
      wechatWindow.close()
      wechatWindow.destroy()
      wechatWindow = null
    }
  })
)

/**
 * 关闭任务窗口
 */
routers.push(
  new EventRoute('close-task-window', 'event', (api, data = {}) => {
    taskWindow.destroy()
    taskWindow = null
  })
)

/**
 * 下载网络文件
 */
routers.push(
  new EventRoute('download-http-file', 'event', (api, data = {}) => {
    const url = data.data.url
    const filename = url.substring(url.lastIndexOf('/') + 1)
    const extension = filename.substring(filename.lastIndexOf('.') + 1)
    https.get(url, (res) => {
      const frame = taskWindow ? taskWindow.getWindow() : null;
      api.dialog.showSaveDialog(frame, {
        title: "请选择保存位置...",
        defaultPath: path.format({dir: os.homedir() + "\\Downloads\\", base: filename}),
        filters: [
          {name: '文件', extensions: [extension]}
        ]
      }).then(result => {
        if (result.filePath) {
          const file = fs.createWriteStream(result.filePath)
          res.pipe(file)
          file.on('finish', () => {
            file.close()
            api.dialog.showMessageBox({
              title: '提示信息',
              message: '下载完成',
              icon: successIcon,
              type: 'info'
            })
          }).on('error', (err) => {
            api.dialog.showMessageBox({
              title: '提示信息',
              message: err,
              icon: errorIcon,
              type: 'error'
            })
          })
        }
      })
    })
  })
)
export default routers
