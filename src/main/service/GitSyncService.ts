import { BrowserWindow, app } from 'electron'
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { getTodoStorageDir } from '../todo/TodoStorage'

interface GitSyncConfig {
  remoteUrl?: string
  branch?: string
} // Git 同步配置只保留远程 HTTPS 地址和分支，避免为当前单一需求提前扩展多余字段

export interface GitSyncStatus {
  isConfigured: boolean
  isSyncing: boolean
  hasPendingSync: boolean
  remoteUrl: string
  branch: string
  lastMessage: string
  lastResult: 'idle' | 'success' | 'warning' | 'error'
} // 渲染进程按钮状态只依赖这几个最小字段，保证手动同步、自动同步和错误提示都能共用同一份状态快照

interface GitSyncResult {
  success: boolean
  message: string
} // 手动同步和首次配置后立即同步都统一返回成功状态和提示文案，便于页面直接决定本地轻提示内容

const GIT_SYNC_CONFIG_FILE_NAME = 'git-sync-config.json' // Git 同步配置固定放在 userData 根目录，避免用户切换数据目录后把配置文件一起移走
const DEFAULT_GIT_BRANCH = 'master' // 当前需求明确默认推送到 master，后续全部初始化和 push 都统一使用这个分支
const DEFAULT_GIT_USER_NAME = 'CornerTODO' // 仓库初次提交时如果用户本机没有 Git 身份配置，则给当前数据仓库写入一个最小本地身份保证 commit 不被拦住
const DEFAULT_GIT_USER_EMAIL = 'corner-todo@local' // 本地仓库默认邮箱只作为仓库级兜底配置使用，避免因为全局 Git identity 缺失导致首次提交失败

export class GitSyncService {
  private isSyncing = false // 当前是否正在执行 git add/commit/push，供按钮 loading 和自动同步队列共用同一份状态
  private hasPendingSync = false // push 期间如果又有新写盘，则只额外补推一次，避免连续写盘把队列膨胀成大量重复 push
  private lastMessage = '尚未配置数据同步' // 最近一次同步说明文案统一保存在主进程，便于新打开窗口也能立刻拿到当前状态
  private lastResult: GitSyncStatus['lastResult'] = 'idle' // 最近一次同步结果统一存成轻量枚举，渲染进程只需要拿它决定提示语义

  private getConfigFilePath() {
    return path.join(app.getPath('userData'), GIT_SYNC_CONFIG_FILE_NAME) // 配置文件路径固定收口，避免多个方法各自重复拼 userData 路径
  }

  private normalizeRemoteUrl(remoteUrl: string) {
    return remoteUrl.trim() // 用户输入的 Git 地址统一裁剪首尾空白，避免因为复制带空格导致后续 git remote set-url 失败
  }

  private async readConfig() {
    const configFilePath = this.getConfigFilePath()
    try {
      const fileContent = await readFile(configFilePath, 'utf-8') // 每次判断是否已配置自动同步前都统一从配置文件读取，保证重启应用后仍能恢复远程地址
      const normalizedFileContent = fileContent.replace(/^\uFEFF/, '').trim() // Windows 下偶发 BOM 或空白时先做轻量清洗，避免 JSON.parse 被无意义字符打断
      if (!normalizedFileContent) return { remoteUrl: '', branch: DEFAULT_GIT_BRANCH } as Required<GitSyncConfig> // 配置文件意外为空时直接视为未配置，避免把异常状态继续向下游传递
      const config = JSON.parse(normalizedFileContent) as GitSyncConfig
      return {
        remoteUrl: this.normalizeRemoteUrl(config.remoteUrl || ''),
        branch: config.branch || DEFAULT_GIT_BRANCH
      }
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { remoteUrl: '', branch: DEFAULT_GIT_BRANCH } as Required<GitSyncConfig> // 首次还未配置远程地址时直接返回默认状态，不把“未配置”视为异常
      throw error
    }
  } // Git 同步配置读取统一收口，避免手动同步、自动同步和状态查询各自维护一套口径

  private async saveConfig(config: GitSyncConfig) {
    const normalizedRemoteUrl = this.normalizeRemoteUrl(config.remoteUrl || '')
    const nextConfig = {
      remoteUrl: normalizedRemoteUrl,
      branch: config.branch || DEFAULT_GIT_BRANCH
    }
    const configFilePath = this.getConfigFilePath()
    await writeFile(configFilePath, JSON.stringify(nextConfig, null, 2), 'utf-8') // Git 同步配置保留缩进格式，便于用户需要时直接查看当前远程地址
    console.log('[git-sync] 已写入同步配置:', configFilePath, '远程地址:', normalizedRemoteUrl || '未设置', '分支:', nextConfig.branch) // 每次配置更新后都打印真实配置和路径，便于控制台核对是否真正落盘
    return nextConfig
  } // 配置写盘单独收口，避免首次配置、后续改地址和状态查询时散落重复逻辑

  private async emitStatusChanged() {
    const latestStatus = await this.getStatus()
    BrowserWindow.getAllWindows().forEach(window => {
      if (window.isDestroyed()) return // 已销毁窗口不再发送状态事件，避免主进程广播时往无效 webContents 写消息
      window.webContents.send('git-sync:status-changed', latestStatus) // 所有窗口统一广播当前同步状态，保证按钮 loading 和提示能立即跟上主进程真实状态
    })
  } // 同步状态广播集中放在这里，保证手动触发、自动触发和失败回退都复用同一条通知链

  private runGitCommand(args: string[], cwd?: string) {
    console.log('[git-sync] 执行命令:', 'git', args.join(' '), cwd ? `cwd=${cwd}` : '') // 每个 Git 子命令都打印到控制台，便于用户实时看到初始化、提交和推送流程
    return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      const childProcess = spawn('git', args, { cwd, windowsHide: true }) // Git 命令统一在目标数据目录中执行，避免误把源码仓库当成当前同步仓库
      let stdoutText = ''
      let stderrText = ''
      childProcess.stdout.on('data', chunk => {
        const latestText = String(chunk)
        stdoutText += latestText
        latestText.trim().split(/\r?\n/).filter(Boolean).forEach(line => console.log('[git-sync][stdout]', line)) // 标准输出逐行打印，便于用户在 VSCode 控制台实时看到 Git 返回信息
      })
      childProcess.stderr.on('data', chunk => {
        const latestText = String(chunk)
        stderrText += latestText
        latestText.trim().split(/\r?\n/).filter(Boolean).forEach(line => console.log('[git-sync][stderr]', line)) // 标准错误也逐行打印，便于定位认证失败、远程拒绝等问题
      })
      childProcess.on('error', error => reject(error)) // Git 不存在或子进程启动失败时直接把原始异常抛出去，便于上层做“未安装 Git”提示
      childProcess.on('close', exitCode => {
        if (exitCode === 0) {
          resolve({ stdout: stdoutText, stderr: stderrText }) // 只有命令真正成功退出才继续后续流程，避免把失败结果伪装成可用输出
          return
        }
        reject(new Error((stderrText || stdoutText || `git ${args.join(' ')} 执行失败`).trim())) // 非 0 退出时优先保留 Git 原始输出，便于页面拿到更接近真实原因的错误消息
      })
    })
  } // Git 命令执行统一从这里走，避免不同步骤各自处理日志和错误格式导致定位困难

  private async ensureGitInstalled() {
    try {
      await this.runGitCommand(['--version']) // 每次真正开始同步前都先确认 Git 在当前用户环境里可用，避免后续流程在 init/commit 阶段才暴露基础环境问题
      return true
    }
    catch {
      return false // 环境中找不到 Git 时统一返回 false，让上层决定是只记录日志还是同时提示用户安装 Git
    }
  } // Git 可用性检查单独收口，保证首次配置、手动同步和自动同步都复用同一判断逻辑

  private async ensureRepoIdentity(storageDir: string) {
    const userNameResult = await this.runGitCommand(['config', '--get', 'user.name'], storageDir).catch(() => ({ stdout: '', stderr: '' })) // 先尝试读取当前仓库有效用户名称，避免每次同步都无意义重复写配置
    if (!userNameResult.stdout.trim()) await this.runGitCommand(['config', 'user.name', DEFAULT_GIT_USER_NAME], storageDir) // 仓库级 user.name 缺失时补一个最小兜底值，保证首次 commit 不因 identity 缺失而失败
    const userEmailResult = await this.runGitCommand(['config', '--get', 'user.email'], storageDir).catch(() => ({ stdout: '', stderr: '' })) // 同样优先读取当前仓库有效邮箱，尽量不覆盖用户已有 Git 配置
    if (!userEmailResult.stdout.trim()) await this.runGitCommand(['config', 'user.email', DEFAULT_GIT_USER_EMAIL], storageDir) // 仓库级 user.email 缺失时补本地兜底值，让纯数据仓库能直接完成首次提交
  } // 当前数据仓库 identity 准备单独收口，避免首次 commit 失败后再让页面额外引导用户配置全局 Git 信息

  private async ensureRepoInitialized(storageDir: string, remoteUrl: string, branch: string) {
    const hasGitRepo = await this.runGitCommand(['rev-parse', '--is-inside-work-tree'], storageDir).then(() => true).catch(() => false) // 先判断当前数据目录是否已是 Git 仓库，避免每次同步都重复执行 init
    if (!hasGitRepo) {
      await this.runGitCommand(['init'], storageDir) // 数据目录第一次同步时自动初始化本地 Git 仓库，满足“目录里没有 .git 也要最终能 push”的要求
      await this.runGitCommand(['branch', '-M', branch], storageDir).catch(async () => {
        await this.runGitCommand(['checkout', '-B', branch], storageDir) // 老版本 Git 如果 branch -M 不可用，则回退到 checkout -B 保证最终仍能切到目标分支
      })
      console.log('[git-sync] 已完成数据目录 Git 初始化:', storageDir, '分支:', branch) // 首次 init 成功后打印目录和分支，便于用户确认当前哪一个数据目录被初始化成仓库
    }
    await this.ensureRepoIdentity(storageDir) // 仓库存在或新初始化后都统一补齐仓库级 identity，避免首次 commit 因身份信息缺失失败
    const currentOriginUrl = await this.runGitCommand(['remote', 'get-url', 'origin'], storageDir).then(result => result.stdout.trim()).catch(() => '') // 远程地址读取失败时直接视为当前还没有 origin，避免为不存在远程额外抛错
    if (!currentOriginUrl) {
      await this.runGitCommand(['remote', 'add', 'origin', remoteUrl], storageDir) // 第一次配置远程地址时直接创建 origin，让后续 push 统一走固定远程名
      console.log('[git-sync] 已新增 origin 远程地址:', remoteUrl) // 远程地址创建后打印最终 URL，便于用户在控制台确认没有写错仓库
      return
    }
    if (currentOriginUrl !== remoteUrl) {
      await this.runGitCommand(['remote', 'set-url', 'origin', remoteUrl], storageDir) // 用户后续改了 HTTPS 地址时直接更新 origin，避免残留旧仓库地址继续推错位置
      console.log('[git-sync] 已更新 origin 远程地址:', currentOriginUrl, '=>', remoteUrl) // 远程地址切换后打印前后 URL，便于用户核对是否已经指向新仓库
    }
  } // 数据目录仓库初始化和 origin 远程校准统一收口，避免手动同步与自动同步各自重复处理 .git 状态

  private async commitAndPush(storageDir: string, branch: string) {
    await this.runGitCommand(['add', '-A'], storageDir) // 当前需求要求整个数据目录统一同步，因此每次都直接 add 全量变更而不是只选个别文件
    const changedFiles = await this.runGitCommand(['status', '--porcelain'], storageDir) // commit 前先检查当前工作区是否真的有变化，避免“nothing to commit”被当成异常打断流程
    if (changedFiles.stdout.trim()) {
      const commitMessage = `sync todo data ${new Date().toISOString()}` // 提交信息统一带上精确时间戳，方便远程仓库后续追溯每次自动同步对应的本地写盘时刻
      await this.runGitCommand(['commit', '-m', commitMessage], storageDir) // 工作区有变化时立即生成一次最小提交，保持远程仓库提交历史清晰可追踪
    } else {
      console.log('[git-sync] 当前数据目录没有待提交变更，本次跳过 commit 直接执行 push') // 手动点击同步但没有新变更时明确打印原因，避免用户误以为按钮没有生效
    }
    await this.runGitCommand(['push', '-u', 'origin', branch], storageDir) // push 统一显式指定 origin 和固定分支，保证首次推送也能自动建立 upstream
  } // add/commit/push 主流程统一收口，避免手动同步和自动同步在提交策略上出现不一致

  private async executeSync(syncReason: string): Promise<GitSyncResult> {
    const syncConfig = await this.readConfig()
    if (!syncConfig.remoteUrl) {
      this.lastResult = 'warning'
      this.lastMessage = '尚未配置 Git 同步地址'
      await this.emitStatusChanged()
      return { success: false, message: this.lastMessage } // 用户还没先手动配置远程地址时，自动同步和手动同步都统一拦截，避免误把“未配置”当成失败重试
    }
    const hasGitInstalled = await this.ensureGitInstalled()
    if (!hasGitInstalled) {
      this.lastResult = 'warning'
      this.lastMessage = '未检测到 Git，请先安装 Git 后再同步'
      await this.emitStatusChanged()
      return { success: false, message: this.lastMessage } // 环境中没有 Git 时直接返回警告，让页面用本地轻提示明确告诉用户先安装环境
    }
    const storageDir = await getTodoStorageDir()
    this.isSyncing = true
    this.lastResult = 'idle'
    this.lastMessage = `正在同步数据到远程仓库: ${syncReason}`
    await this.emitStatusChanged()
    console.log('[git-sync] 开始同步数据目录:', storageDir, '触发原因:', syncReason) // 每次进入真正同步前都打印当前数据目录和触发原因，方便追踪自动触发与手动触发来源
    try {
      await this.ensureRepoInitialized(storageDir, syncConfig.remoteUrl, syncConfig.branch) // 当前数据目录无论有没有 .git 都统一先整理成可 push 的稳定仓库状态
      await this.commitAndPush(storageDir, syncConfig.branch) // 仓库准备完成后再执行 add/commit/push，保证手动与自动同步最终都走完全同一条主链路
      this.lastResult = 'success'
      this.lastMessage = '数据已同步到远程仓库'
      console.log('[git-sync] 数据同步成功, 远程地址:', syncConfig.remoteUrl, '分支:', syncConfig.branch) // 推送成功后打印远程地址和分支，便于用户核对真实目标仓库
      return { success: true, message: this.lastMessage }
    }
    catch (error) {
      const failureMessage = (error as Error).message || '数据同步失败，请检查 Git 地址和认证状态'
      this.lastResult = 'error'
      this.lastMessage = failureMessage
      console.log('[git-sync] 数据同步失败:', failureMessage) // 推送失败时把 Git 原始错误尽量原样打到控制台，方便定位认证、远程冲突或网络问题
      return { success: false, message: failureMessage }
    }
    finally {
      this.isSyncing = false
      const shouldRunPendingSync = this.hasPendingSync
      this.hasPendingSync = false // 当前这一轮同步结束后先清掉补推标记，避免下一轮执行前继续带着旧标志重复重入
      await this.emitStatusChanged()
      if (shouldRunPendingSync) {
        console.log('[git-sync] 检测到同步期间仍有新写盘，准备补推一次') // push 期间又发生写盘时只额外补推一次，便于用户在控制台看到队列收敛过程
        void this.executeSync('push期间检测到新的数据写入') // 补推动作异步续跑，避免当前调用栈继续被第二轮网络同步阻塞
      }
    }
  } // 单轮同步流程统一从这里执行，确保状态切换、日志、错误处理和补推逻辑始终一致

  async getStatus(): Promise<GitSyncStatus> {
    const syncConfig = await this.readConfig()
    return {
      isConfigured: Boolean(syncConfig.remoteUrl),
      isSyncing: this.isSyncing,
      hasPendingSync: this.hasPendingSync,
      remoteUrl: syncConfig.remoteUrl,
      branch: syncConfig.branch,
      lastMessage: this.lastMessage,
      lastResult: this.lastResult
    }
  } // 页面初始化时统一从这里拉同步状态，避免 TaskCreateView 自己拼接“是否已配置”和“是否正在同步”判断逻辑

  async configureRemoteAndSync(remoteUrl: string): Promise<GitSyncResult> {
    const normalizedRemoteUrl = this.normalizeRemoteUrl(remoteUrl)
    if (!/^https:\/\//.test(normalizedRemoteUrl)) {
      this.lastResult = 'warning'
      this.lastMessage = '请输入 HTTPS 的 Git 地址'
      await this.emitStatusChanged()
      return { success: false, message: this.lastMessage } // 当前需求明确只接受 HTTPS 地址，因此首次配置时先做最小格式校验避免把 ssh 地址写进配置
    }
    const hasGitInstalled = await this.ensureGitInstalled()
    if (!hasGitInstalled) {
      this.lastResult = 'warning'
      this.lastMessage = '未检测到 Git，请先安装 Git 后再同步'
      await this.emitStatusChanged()
      return { success: false, message: this.lastMessage } // 用户机器没有 Git 时不保存远程地址，避免后续自动同步始终处于一个已配置但不可执行的坏状态
    }
    await this.saveConfig({ remoteUrl: normalizedRemoteUrl, branch: DEFAULT_GIT_BRANCH }) // 首次确认地址后立即落盘保存，保证后续每次数据写入都能自动复用这份远程地址
    return this.executeSync('首次配置数据同步') // 首次配置成功后立刻执行一次完整同步，满足“最终就要帮用户把数据 push 上去”的要求
  } // 首次配置远程地址和立即同步统一收口，避免页面层先保存再手动调同步时把按钮状态拆成两段难以维护

  async manualSync(): Promise<GitSyncResult> {
    if (this.isSyncing) return { success: false, message: '正在同步中，请稍后再试' } // 按钮在同步中会禁用，这里仍额外兜底一次防止极端情况下重复触发并发 push
    return this.executeSync('用户手动点击数据同步')
  } // 已配置远程地址后的手动同步统一走同一套执行链，避免和自动同步出现不同的 Git 行为

  async scheduleAutoSync(syncReason: string) {
    const syncConfig = await this.readConfig()
    if (!syncConfig.remoteUrl) {
      console.log('[git-sync] 当前尚未完成首次同步配置，本次自动同步跳过，触发原因:', syncReason) // 用户还没先点过“数据同步”按钮前，写盘动作只写本地不 push，完全符合当前交互约束
      return
    }
    if (this.isSyncing) {
      this.hasPendingSync = true
      this.lastResult = 'idle'
      this.lastMessage = '当前正在同步，已为最新改动排队补推一次'
      await this.emitStatusChanged()
      console.log('[git-sync] 当前已有同步任务执行中，已记录补推标记，触发原因:', syncReason) // push 期间发生新的写盘时不并发开第二个 push，而是合并成下一轮补推
      return
    }
    void this.executeSync(syncReason) // 自动同步不阻塞当前文件写盘链路，保持任务保存体验和之前一样直接
  } // 数据文件写盘后的自动同步入口单独收口，便于存储层只负责通知而不需要理解 Git 细节
}
