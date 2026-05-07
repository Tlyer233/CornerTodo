import { app, dialog } from 'electron'
import logger from 'electron-log'
import { autoUpdater } from 'electron-updater'
import { is } from '@electron-toolkit/utils'
import path from 'path'
import { installIcon } from '../common/inc'

export default class AppUpdater {
  constructor(window) {
    if (is.dev) {
      Object.defineProperty(app, 'isPackaged', {
        get() {
          return true
        }
      })
      autoUpdater.updateConfigPath = path.join(__dirname, '../../dev-app-update.yml')
    }

    logger.transports.file.level = 'debug'
    autoUpdater.logger = logger
    autoUpdater.disableWebInstaller = true
    // 关掉自动下载，如果需要也可以打开，我这里不需要
    autoUpdater.autoDownload = true

    autoUpdater.on('checking-for-update', () => {
      window.webContents.send('main-to-renderer', {
        name: 'checking-for-update',
        event: 'event',
        msg: '检查是否有新版本',
        data: null
      })
    })

    autoUpdater.on('update-available', () => {
      window.webContents.send('main-to-renderer', {
        name: 'update-available',
        event: 'event',
        msg: '发现新版本，准备下载',
        data: null
      })
    })
    autoUpdater.on('update-not-available', () => {
      window.webContents.send('main-to-renderer', {
        name: 'update-not-available',
        event: 'event',
        msg: '当前版本已经是最新版本，无需更新',
        data: null
      })
    })

    autoUpdater.on('error', (e) => {})

    autoUpdater.on('download-progress', (progressInfo) => {
      window.webContents.send('main-to-renderer', {
        name: 'download-progress',
        event: 'event',
        msg: '正在下载',
        data: progressInfo.percent
      })
    })

    autoUpdater.on('update-downloaded', () => {
      window.webContents.send('main-to-renderer', {
        name: 'update-downloaded',
        event: 'event',
        msg: '下载完成，准备安装',
        data: null
      })
      dialog.showMessageBox(window, {
          title: '安装新版本',
          message: '新版本已下载完成，是否立即安装？',
          icon: installIcon,
          type: 'info',
          buttons: ['是，立即安装']
        }).then(() => {
          // 退出开始直接安装
          autoUpdater.quitAndInstall()
        })
    })

    // 非打包情况下，下面的函数不起作用，开发环境要用checkForUpdates()，但是这个函数有点烦。
    autoUpdater.checkForUpdatesAndNotify()
  }

  start() {
    autoUpdater.downloadUpdate()
  }
}
