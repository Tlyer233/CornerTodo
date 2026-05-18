import { app } from 'electron'
import { autoUpdater } from 'electron-updater'

const DEFAULT_UPDATE_BASE_URL = 'https://gitee.com/twilight-and-morning-mist/corner-todo/raw/master/updates/win32/x64' // Windows 自动更新统一从 Gitee 仓库 raw 静态目录读取 latest.yml 和安装包，避免额外搭建独立更新服务器

export interface AppUpdateStatus {
  phase: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'unsupported'
  message: string
  version: string
  percent: number
} // 自动更新状态统一收敛成一份最小快照，便于主进程广播给任意渲染窗口显示检查、下载和安装进度

const createInitialUpdateStatus = (): AppUpdateStatus => ({
  phase: 'idle',
  message: '尚未检查更新',
  version: '',
  percent: 0
}) // 初始状态统一收口，避免构造函数和重置流程各自维护一份默认值导致字段漂移

export class AppUpdaterService {
  private readonly updateBaseUrl = process.env.CORNER_TODO_UPDATE_BASE_URL?.trim() || DEFAULT_UPDATE_BASE_URL // 更新源默认指向当前 Gitee 仓库的 raw 更新目录，同时保留环境变量覆盖入口方便后续切换到其它更新源
  private readonly emitStatus: (status: AppUpdateStatus) => void // 主进程把更新状态广播给所有窗口的能力由外部注入，避免更新器直接耦合窗口管理细节
  private hasStarted = false // 自动更新器只需要在应用就绪后启动一次，避免重复监听事件导致同一轮更新弹出多次提示
  private latestStatus: AppUpdateStatus = createInitialUpdateStatus() // 当前最新更新状态单独缓存，便于按钮初始化和重复点击时直接复用同一份真实快照
  private isCheckingForUpdates = false // 手动检查进行中时单独加锁，避免用户连续点击后并发发起多次远程请求

  constructor(emitStatus: (status: AppUpdateStatus) => void) {
    this.emitStatus = emitStatus // 构造时记录统一的状态广播出口，后续所有事件回调都只改这一处
    autoUpdater.autoDownload = true // 检测到新版本后直接后台下载，保持用户更新流程尽量接近常见桌面应用体验
    autoUpdater.autoInstallOnAppQuit = false // 本次改成下载完成后立即安装并重启，因此不再依赖退出应用时再安装的兜底策略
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
      this.isCheckingForUpdates = true // 进入检查阶段时先锁住按钮对应的主进程检查入口，避免重复发起并发请求
      this.setStatus({
        phase: 'checking',
        message: '正在检查更新',
        version: '',
        percent: 0
      }) // 检查开始后立即广播“检查中”状态，让渲染层按钮和弹窗第一时间进入等待态
    })
    autoUpdater.on('update-available', updateInfo => {
      console.log('[app-updater] 检测到新版本，开始后台下载:', updateInfo.version) // 发现新版本后直接打印版本号，便于确认自动更新链路已经成功命中远程元数据
      this.setStatus({
        phase: 'available',
        message: `检测到新版本 ${updateInfo.version}，开始下载`,
        version: updateInfo.version || '',
        percent: 0
      }) // 检测到新版本后先广播可用状态，让渲染层及时切到“开始下载”的过渡文案
    })
    autoUpdater.on('update-not-available', updateInfo => {
      console.log('[app-updater] 当前已是最新版本:', updateInfo.version || app.getVersion()) // 没有新版本时明确打印当前版本，避免用户误解成更新检测没有执行
      this.isCheckingForUpdates = false // 没有新版本时立即释放检查锁，允许用户后续再次点击按钮重新检查
      this.setStatus({
        phase: 'not-available',
        message: `当前已是最新版本 ${updateInfo.version || app.getVersion()}`,
        version: updateInfo.version || app.getVersion(),
        percent: 100
      }) // 无更新时广播明确结果，让渲染层可直接给用户提示而不是停留在检查中
    })
    autoUpdater.on('download-progress', progressInfo => {
      console.log('[app-updater] 下载更新中, 进度:', `${progressInfo.percent.toFixed(2)}%`, '速度:', progressInfo.bytesPerSecond, '已下载:', progressInfo.transferred, '总大小:', progressInfo.total) // 下载过程中持续打印百分比和流量信息，满足你要求的 VSCode 控制台可见日志
      this.isCheckingForUpdates = false // 一旦进入下载阶段就释放“检查中”锁，后续按钮是否可点由下载态本身决定
      this.setStatus({
        phase: 'downloading',
        message: `正在下载更新 ${progressInfo.percent.toFixed(2)}%`,
        version: this.latestStatus.version,
        percent: Math.max(0, Math.min(100, Number(progressInfo.percent.toFixed(2))))
      }) // 下载进度统一广播精确百分比，供渲染层进度条直接复用而不再自行估算
    })
    autoUpdater.on('update-downloaded', updateInfo => {
      console.log('[app-updater] 更新已下载完成，即将自动安装并重启:', updateInfo.version) // 下载完成后明确打印即将安装，便于控制台确认链路已经走到最后一步
      this.isCheckingForUpdates = false // 下载完成后释放检查锁，后续应用会立即退出重启，不再需要保留锁状态
      this.setStatus({
        phase: 'downloaded',
        message: `更新 ${updateInfo.version} 已下载完成，应用即将重启安装`,
        version: updateInfo.version || this.latestStatus.version,
        percent: 100
      }) // 下载完成后先广播“即将安装”状态，让渲染层有机会展示最终提示和满进度条
      setTimeout(() => {
        autoUpdater.quitAndInstall(false, true) // 稍延迟一拍后立即退出并安装，让渲染层先把“即将重启安装”提示真正渲染出来
      }, 800)
    })
    autoUpdater.on('error', error => {
      console.log('[app-updater] 自动更新失败:', error == null ? '未知错误' : (error.stack || error.message)) // 自动更新异常统一打到控制台，便于后续排查 latest.yml、网络或安装包访问问题
      this.isCheckingForUpdates = false // 检查或下载出错后立即释放锁，避免后续按钮永远停在不可再次点击的状态
      this.setStatus({
        phase: 'error',
        message: error == null ? '自动更新失败: 未知错误' : `自动更新失败: ${error.message}`,
        version: this.latestStatus.version,
        percent: this.latestStatus.percent
      }) // 异常统一转换为可展示的错误状态，让渲染层能直接提示用户并允许再次重试
    })
  }

  getStatus(): AppUpdateStatus {
    return this.latestStatus // 渲染进程初始化时直接读取当前快照，避免窗口晚于主进程事件监听创建时错过状态
  }

  async checkForUpdates(): Promise<AppUpdateStatus> {
    if (!app.isPackaged) {
      console.log('[app-updater] 当前为开发环境，electron-updater 不支持直接检查安装包更新') // 开发模式下主动打印限制原因，避免用户误以为按钮逻辑没有执行
      this.setStatus({
        phase: 'unsupported',
        message: '开发环境不支持应用内更新，请使用安装包验证',
        version: app.getVersion(),
        percent: 0
      }) // 开发环境统一回传不可用状态，让渲染层给出明确说明
      return this.latestStatus
    }
    this.start() // 手动检查前先确保更新器事件已经完成绑定，避免首点按钮时漏掉状态回推
    if (this.isCheckingForUpdates) {
      console.log('[app-updater] 忽略重复检查更新请求，当前已有检查任务在执行') // 重复点击时明确打印复用日志，便于控制台确认主进程正在去重
      return this.latestStatus
    }
    if (this.latestStatus.phase === 'downloading' || this.latestStatus.phase === 'downloaded') {
      console.log('[app-updater] 当前已有下载中的更新任务，直接返回最新下载状态') // 下载中或即将安装时不再重新发起检查，避免覆盖掉当前有效下载进度
      return this.latestStatus
    }
    this.isCheckingForUpdates = true // 发起真正远程检查前先加锁，避免多次点击在事件抵达前穿透触发多次请求
    await autoUpdater.checkForUpdates() // 手动点击按钮时才真正向远程更新源发起检查，满足“点击后检查更新”的交互要求
    return this.latestStatus
  }

  private setStatus(status: AppUpdateStatus) {
    this.latestStatus = status // 主进程每次事件到达都只更新这一份状态快照，避免多个字段分散在不同属性里难以保持一致
    this.emitStatus(this.latestStatus) // 状态写入后立即广播给渲染层，让按钮、提示文案和进度条都实时跟上主进程真实进度
  }
}
