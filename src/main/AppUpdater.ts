import { app, dialog } from 'electron'
import { autoUpdater } from 'electron-updater'

const DEFAULT_UPDATE_BASE_URL = 'https://gitee.com/twilight-and-morning-mist/corner-todo/raw/master/updates/win32/x64' // Windows 自动更新统一从 Gitee 仓库 raw 静态目录读取 latest.yml 和安装包，避免额外搭建独立更新服务器

export class AppUpdater {
  private readonly updateBaseUrl = process.env.CORNER_TODO_UPDATE_BASE_URL?.trim() || DEFAULT_UPDATE_BASE_URL // 更新源默认指向当前 Gitee 仓库的 raw 更新目录，同时保留环境变量覆盖入口方便后续切换到其它更新源
  private hasStarted = false // 自动更新器只需要在应用就绪后启动一次，避免重复监听事件导致同一轮更新弹出多次提示

  constructor() {
    autoUpdater.autoDownload = true // 检测到新版本后直接后台下载，保持用户更新流程尽量接近常见桌面应用体验
    autoUpdater.autoInstallOnAppQuit = true // 用户暂时不立即重启时，关闭应用后也会自动安装已下载更新，降低忘记更新的概率
  }

  start() {
    if (this.hasStarted) return // 自动更新器已经启动过时直接跳过，避免热更新或重复调用时再注册一轮事件监听
    this.hasStarted = true // 启动标记先置位，确保后续无论检测成功失败都不会再重复绑定同一批监听器
    autoUpdater.setFeedURL({
      provider: 'generic',
      url: this.updateBaseUrl
    }) // generic 更新源直接指向 latest.yml 所在目录，让打包后的 Windows 安装版能从 Gitee raw 静态文件目录检查更新
    autoUpdater.on('checking-for-update', () => {
      console.log('[app-updater] 正在检查更新, 更新源:', this.updateBaseUrl) // 应用启动后每次开始检查更新都打印更新源，便于控制台快速确认当前实际命中的更新目录
    })
    autoUpdater.on('update-available', updateInfo => {
      console.log('[app-updater] 检测到新版本，开始后台下载:', updateInfo.version) // 发现新版本后直接打印版本号，便于确认自动更新链路已经成功命中远程元数据
    })
    autoUpdater.on('update-not-available', updateInfo => {
      console.log('[app-updater] 当前已是最新版本:', updateInfo.version || app.getVersion()) // 没有新版本时明确打印当前版本，避免用户误解成更新检测没有执行
    })
    autoUpdater.on('download-progress', progressInfo => {
      console.log('[app-updater] 下载更新中, 进度:', `${progressInfo.percent.toFixed(2)}%`, '速度:', progressInfo.bytesPerSecond, '已下载:', progressInfo.transferred, '总大小:', progressInfo.total) // 下载过程中持续打印百分比和流量信息，满足你要求的 VSCode 控制台可见日志
    })
    autoUpdater.on('update-downloaded', async updateInfo => {
      console.log('[app-updater] 更新已下载完成，等待用户确认安装:', updateInfo.version) // 新版本下载完成后打印版本号，便于控制台确认应用已经具备重启安装条件
      const dialogResult = await dialog.showMessageBox({
        type: 'info',
        title: '发现新版本',
        message: `新版本 ${updateInfo.version} 已下载完成，是否现在重启并安装？`,
        buttons: ['立即更新', '稍后'],
        defaultId: 0,
        cancelId: 1
      }) // 下载完成后用原生对话框明确提示用户重启安装，避免静默安装打断当前录入操作
      if (dialogResult.response !== 0) return
      autoUpdater.quitAndInstall() // 用户确认后立即退出并安装新版本，安装完成后继续复用原 userData 数据目录保证数据不丢
    })
    autoUpdater.on('error', error => {
      console.log('[app-updater] 自动更新失败:', error == null ? '未知错误' : (error.stack || error.message)) // 自动更新异常统一打到控制台，便于后续排查 latest.yml、网络或安装包访问问题
    })
    void autoUpdater.checkForUpdates() // 应用启动后立即检查一次更新，满足“别人后续如何更新”中的应用内自动更新预期
  }
}
