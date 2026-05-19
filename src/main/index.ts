import { app, BrowserWindow, dialog, ipcMain, Menu, shell, Tray } from 'electron'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { AppUpdaterService } from './service/AppUpdaterService'
import { AuthenticateService } from './service/feishu_service/AuthenticateService'
import { GitSyncService } from './service/GitSyncService'
import { MainWindowManager } from './MainWindowManager'
import { ReportPanelWindowManager } from './ReportPanelWindowManager'
import { TaskCreateWindowManager } from './TaskCreateWindowManager'
import { TestPanelWindowManager } from './TestPanelWindowManager'
import { createTaskGroup, deleteTaskGroup, readTaskGroups, saveTaskGroups, updateTaskGroup } from './todo/TaskGroupStorage'
import { registerTodoDataChangeListener } from './todo/TodoDataChangeHook'
import { deleteTodoTasksByDate, getTodoStorageLocation, listHistoricalPendingTasks, listTodoDateFiles, moveHistoricalTaskToToday, readTodoTasksByDate, saveTodoTasksByDate, setTodoStorageLocation } from './todo/TodoStorage'

const hasSingleInstanceLock = is.dev ? true : app.requestSingleInstanceLock() // 开发环境跳过单实例锁，生产环境保持单实例

if (!hasSingleInstanceLock) {
  app.quit() // 已存在实例时直接退出当前进程
} else {
  let taskCreateWindowManager: TaskCreateWindowManager | null = null // 新建任务窗口单独拆成独立管理器，避免继续塞回主窗口管理器
  let reportPanelWindowManager: ReportPanelWindowManager | null = null // 报告窗口单独拆成独立管理器，避免和其它窗口状态耦合
  let testPanelWindowManager: TestPanelWindowManager | null = null // 测试面板窗口单独拆成独立管理器
  const mainWindowManager = new MainWindowManager(
    icon,
    () => taskCreateWindowManager?.isWindowVisible() ?? false,
    () => taskCreateWindowManager?.closeWindow(),
    () => reportPanelWindowManager?.isWindowVisible() ?? false,
    () => reportPanelWindowManager?.closeWindow()
  ) // 主窗口管理器只协调主窗口与自动隐藏逻辑
  const appUpdater = new AppUpdaterService(status => {
    BrowserWindow.getAllWindows().forEach(window => {
      if (window.isDestroyed()) return // 广播更新状态前先过滤已销毁窗口，避免窗口关闭后继续向无效 webContents 发消息
      window.webContents.send('app-updater:status-changed', status) // 更新状态统一广播给所有窗口，让新建任务窗口也能实时显示检查、下载和安装进度
    })
  }) // 应用内自动更新单独交给独立服务，避免把更新检测和业务 IPC 混杂在主入口里难以维护
  const gitSyncService = new GitSyncService() // Git 数据同步统一交给独立主进程服务，避免把 Git 初始化、push 队列和 IPC 细节散落到各个存储模块
  const feishuAuthService = new AuthenticateService(status => {
    BrowserWindow.getAllWindows().forEach(window => {
      if (window.isDestroyed()) return // 飞书认证状态广播前先过滤已销毁窗口，避免窗口关闭后继续向无效 webContents 发消息
      window.webContents.send('feishu-auth:status-changed', status) // 飞书认证状态统一广播给全部窗口，保证主窗口和新建任务窗口看到同一份实时状态
    })
  }, payload => {
    mainWindowManager.showAndFocus() // 一旦必须人工重新授权，就立即拉起主窗口让用户能第一时间看到确认提示并继续授权
    BrowserWindow.getAllWindows().forEach(window => {
      if (window.isDestroyed()) return // 人工重授权提示只发给当前仍有效的窗口，避免关闭窗口后继续收到旧事件
      window.webContents.send('feishu-auth:manual-reauth-required', payload) // 需要人工重授权时统一广播事件给渲染层，由本地确认框决定是否打开浏览器
    })
  }) // 飞书授权服务统一托管配置、OAuth 回调和 token 自动刷新，避免把飞书认证细节继续塞进主入口
  taskCreateWindowManager = new TaskCreateWindowManager(icon, () => mainWindowManager.getWindow() ?? mainWindowManager.createWindow()) // 新建任务窗口管理器独立负责创建与关闭逻辑
  reportPanelWindowManager = new ReportPanelWindowManager(icon, () => mainWindowManager.getWindow() ?? mainWindowManager.createWindow()) // 报告窗口管理器独立负责创建与关闭逻辑
  testPanelWindowManager = new TestPanelWindowManager(icon, () => mainWindowManager.getWindow() ?? mainWindowManager.createWindow()) // 测试面板窗口管理器独立负责创建与关闭逻辑
  let appTray: Tray | null = null // 托盘实例引用，避免被 GC 回收导致图标消失

  registerTodoDataChangeListener(reason => gitSyncService.scheduleAutoSync(reason)) // 所有数据文件写盘完成后统一通知 Git 同步服务，只有完成首次配置后才真正自动 push

  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  // Some APIs can only be used after this event occurs.
  app.whenReady().then(() => {
    // Set app user model id for windows
    electronApp.setAppUserModelId('com.electron')

    // Default open or close DevTools by F12 in development
    // and ignore CommandOrControl + R in production.
    // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    // ==================================== IPC ====================================
    ipcMain.handle('window:toggle-pin', () => mainWindowManager.togglePinState()) // 点击按钮时仅切换“离开后是否自动隐藏”状态
    ipcMain.handle('window:get-pin-state', () => mainWindowManager.getPinState()) // 初始化时读取“离开后是否自动隐藏”真实状态


    ipcMain.handle('window:open-task-create', () => {
      console.log('[ipc] 收到打开新建任务窗口请求')
      taskCreateWindowManager?.openWindow() // 顶部新增按钮点击后由独立窗口管理器打开居中的新建任务窗口
    })
    ipcMain.handle('window:open-report-panel', () => {
      console.log('[ipc] 收到打开报告窗口请求')
      reportPanelWindowManager?.openWindow() // 顶部打开报告按钮点击后由独立窗口管理器打开居中的报告窗口
    })
    ipcMain.handle('window:open-test-panel', () => {
      console.log('[ipc] 收到打开测试面板窗口请求')
      testPanelWindowManager?.openWindow()
    })
    ipcMain.handle('todo:create-task-submit', (_, taskPayload: { taskGroup: string; taskContext: string; counterValue?: number }) => {
      console.log('[ipc] 收到新建任务提交:', taskPayload)
      mainWindowManager.emitTaskCreated(taskPayload) // 子窗口提交表单后把结果发回主窗口，让主页面统一补齐任务颜色、计数值和时间
      taskCreateWindowManager?.closeWindow() // 提交完成后立即关闭新建任务窗口
    })
    ipcMain.handle('task-group:read', () => readTaskGroups()) // 渲染进程读取固定 TaskGroup.json 时统一走主进程，避免直接接触文件系统
    ipcMain.handle('task-group:save', async (_, taskGroups) => {
      const latestTaskGroups = await saveTaskGroups(taskGroups)
      mainWindowManager.emitTaskGroupsChanged() // 任务组整份保存后通知主窗口刷新，避免主窗口内存里的旧快照覆盖掉刚刚写盘的新配置
      return latestTaskGroups
    })
    ipcMain.handle('task-group:create', async (_, taskGroup) => {
      const latestTaskGroups = await createTaskGroup(taskGroup)
      mainWindowManager.emitTaskGroupsChanged() // 新建任务组后统一通知主窗口刷新任务组缓存和今日任务快照
      return latestTaskGroups
    })
    ipcMain.handle('task-group:update', async (_, sourceGroupId: string, taskGroup) => {
      const latestTaskGroups = await updateTaskGroup(sourceGroupId, taskGroup)
      mainWindowManager.emitTaskGroupsChanged() // 任务组改名或改色后通知主窗口重载，避免旧名字和旧颜色再被写回今日文件
      return latestTaskGroups
    })
    ipcMain.handle('task-group:delete', async (_, groupId: string) => {
      const latestTaskGroups = await deleteTaskGroup(groupId)
      mainWindowManager.emitTaskGroupsChanged() // 删除任务组后通知主窗口刷新任务组缓存，保证界面立即反映最新配置
      return latestTaskGroups
    })
    ipcMain.handle('todo:read-by-date', (_, dateKey: string) => readTodoTasksByDate(dateKey)) // 渲染进程按天读取任务列表，主进程统一负责文件访问
    ipcMain.handle('todo:save-by-date', (_, dateKey: string, tasks) => saveTodoTasksByDate(dateKey, tasks)) // 渲染进程保存任务时只传日期和数据，不直接接触文件系统
    ipcMain.handle('todo:delete-by-date', (_, dateKey: string) => deleteTodoTasksByDate(dateKey)) // 支持按天删除历史任务文件，便于后续扩展清理能力
    ipcMain.handle('todo:list-date-files', () => listTodoDateFiles()) // 返回全部每日任务文件，供渲染进程查询已有日期数据
    ipcMain.handle('todo:list-historical-pending', () => listHistoricalPendingTasks()) // 新建任务窗口读取历史未完成任务时统一走主进程扫描，避免页面层自己拼装跨文件读取逻辑
    ipcMain.handle('todo:move-historical-task-to-today', async (_, sourceDateKey: string, sourceIndex: number) => {
      const moveResult = await moveHistoricalTaskToToday(sourceDateKey, sourceIndex)
      if (moveResult.moved) mainWindowManager.emitTodayTasksChanged() // 历史任务成功移到今日后立即通知主窗口刷新当天任务列表
      return moveResult
    })
    ipcMain.handle('todo:get-storage-location', () => getTodoStorageLocation()) // 渲染进程读取当前生效存储目录时统一走主进程，保证默认目录和自定义目录口径一致
    ipcMain.handle('todo:select-storage-location', async () => {
      const currentLocation = await getTodoStorageLocation()
      const selectedResult = await dialog.showOpenDialog({
        title: '选择任务存储位置',
        defaultPath: currentLocation.storageDir,
        properties: ['openDirectory', 'createDirectory']
      }) // 目录选择器默认定位到当前生效目录，减少用户反复跳转层级的成本
      if (selectedResult.canceled || !selectedResult.filePaths[0]) {
        console.log('[ipc] 用户取消选择任务存储位置') // 用户取消目录选择时明确打印日志，便于控制台区分“未选择”和“切换失败”
        return { changed: false, storageDir: currentLocation.storageDir, usesDefault: currentLocation.usesDefault }
      }
      const switchResult = await setTodoStorageLocation(selectedResult.filePaths[0])
      if (switchResult.changed) {
        mainWindowManager.emitTodayTasksChanged() // 切换目录后立即通知主窗口重载今天数据，保证主界面马上读到新目录里的文件
        mainWindowManager.emitTaskGroupsChanged() // 切换目录后同步通知主窗口重载任务组，保证固定任务组文件也跟着切到新目录读取
      }
      return switchResult
    })
    ipcMain.handle('todo:open-storage-location', async () => {
      const currentLocation = await getTodoStorageLocation()
      const openResult = await shell.openPath(currentLocation.storageDir) // 打开按钮统一打开当前生效目录，用户自定义后也不用再手动回忆新路径
      const opened = !openResult
      console.log(`[ipc] 打开任务存储目录${opened ? '成功' : '失败'}: ${currentLocation.storageDir}${openResult ? `, 原因: ${openResult}` : ''}`) // 打开目录结果统一打日志，便于用户在控制台直接确认操作是否落地
      return {
        opened,
        storageDir: currentLocation.storageDir,
        message: openResult || '已打开存储位置'
      }
    })
    ipcMain.handle('git-sync:get-status', () => gitSyncService.getStatus()) // 页面打开时统一读取 Git 同步当前状态，保证按钮 loading 和是否已配置直接对齐主进程真实值
    ipcMain.handle('git-sync:configure-and-sync', (_, remoteUrl: string) => gitSyncService.configureRemoteAndSync(remoteUrl)) // 首次配置 HTTPS 远程地址后立即执行首次同步，满足用户只点一次按钮就把数据推上去的要求
    ipcMain.handle('git-sync:manual-sync', () => gitSyncService.manualSync()) // 已配置远程地址后手动点击“数据同步”统一走这一条主进程同步入口
    ipcMain.handle('feishu-auth:get-status', () => feishuAuthService.getStatus()) // 渲染层读取飞书认证状态快照时统一走主进程服务，保证按钮、配置框和确认框都只认这一份真实状态
    ipcMain.handle('feishu-auth:save-config-and-authorize', (_, appId: string, appSecret: string) => feishuAuthService.saveAppConfigAndAuthorize(appId, appSecret)) // 首次补全或修改飞书 app 凭据后立即保存并自动打开浏览器授权，减少用户多一步点击
    ipcMain.handle('feishu-auth:start-authorization', () => feishuAuthService.startAuthorizationFlow()) // 已有配置但需要再次人工授权时统一走主进程浏览器授权入口，避免渲染层自己拼授权地址
    ipcMain.handle('feishu-auth:list-pending-tasks', () => feishuAuthService.listPendingTasks()) // 飞书按钮点击后统一由主进程先确保 access_token 可用，再分页读取全部未完成待办并把原始结果返回给渲染层
    ipcMain.handle('feishu-auth:list-sections', () => feishuAuthService.listSections()) // 测试面板查询 my_tasks 下所有任务分组，统一走主进程确保 access_token 可用
    ipcMain.handle('feishu-auth:list-section-tasks', (_, sectionGuid: string) => feishuAuthService.listSectionTasks(sectionGuid)) // 测试面板查询指定分组下的所有任务
    ipcMain.handle('feishu-auth:list-task-subtasks', (_, taskGuid: string) => feishuAuthService.listTaskSubtasks(taskGuid)) // 测试面板查询指定主任务下的所有子任务
    ipcMain.handle('app-updater:get-status', () => appUpdater.getStatus()) // 新建任务窗口打开时先读取当前更新状态快照，避免晚于主进程创建窗口时丢失最近一次进度
    ipcMain.handle('app-updater:check-for-updates', () => appUpdater.checkForUpdates()) // “检查更新”按钮统一走主进程自动更新服务，保证远程请求和安装动作都在主进程执行

    // ======================== 托盘 ====================================
    mainWindowManager.createWindow() // 启动时先创建隐藏窗口，保持托盘常驻后台
    void feishuAuthService.initialize() // 应用启动后立即恢复飞书 OAuth 回调服务和 token 自动刷新守护，尽量避免因为重启错过 refresh_token 轮换时机
    if (!is.dev) appUpdater.start() // 正式打包环境启动时先绑定自动更新监听，但不主动检查，改成由按钮显式触发
    appTray = new Tray(icon) // 创建托盘图标入口
    appTray.setToolTip('CornerTODO') // 托盘悬浮提示文案
    appTray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '显示', click: () => mainWindowManager.showAndFocus() }, // 托盘菜单：显示主窗口
        { label: '退出', click: () => app.quit() } // 托盘菜单：主动退出应用
      ])
    ) // 绑定托盘右键菜单
    appTray.on('click', () => mainWindowManager.showAndFocus()) // 单击托盘图标快速显示主窗口

    app.on('activate', function () {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      mainWindowManager.showAndFocus() // 激活应用时统一显示并聚焦主窗口
    })

    app.on('second-instance', () => {
      mainWindowManager.showAndFocus() // 第二实例启动时拉起首个实例窗口
    })
  })

  app.on('window-all-closed', () => {
    return // 关闭全部窗口后保持应用在托盘区常驻，避免任务栏图标闪现
  }) // 托盘常驻模式下不在该事件里退出应用
}
