import { shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import path from 'node:path'
import { getTodoStorageDir } from '../../todo/TodoStorage'

const FEISHU_SYNC_CONFIG_FILE_NAME = 'config.json' // 飞书同步配置文件固定命名为 config.json，便于后续直接在数据目录里定位
const FEISHU_SYNC_DIRECTORY_NAME = 'feishu_sync' // 飞书同步相关配置和授权状态独立放进单独子目录，避免和每日任务文件混在一起
const FEISHU_AUTH_CALLBACK_HOST = '127.0.0.1' // 本地 OAuth 回调服务固定只监听本机回环地址，避免暴露到局域网
const FEISHU_AUTH_CALLBACK_PORT = 17863 // 本地 OAuth 回调服务端口固定使用用户已在飞书后台放行的端口，避免回调地址不一致
const FEISHU_AUTH_CALLBACK_PATH = '/feishu/auth/callback' // 本地 OAuth 回调服务路径固定收口，保证授权回跳和服务端路由完全一致
const FEISHU_AUTH_CALLBACK_URL = `http://${FEISHU_AUTH_CALLBACK_HOST}:${FEISHU_AUTH_CALLBACK_PORT}${FEISHU_AUTH_CALLBACK_PATH}` // 授权页和换 token 都统一使用同一份回调地址，避免 redirect_uri 不匹配
const FEISHU_AUTHORIZE_URL = 'https://accounts.feishu.cn/open-apis/authen/v1/authorize' // 飞书获取授权码页面地址固定来自官方 OAuth 文档
const FEISHU_TOKEN_URL = 'https://open.feishu.cn/open-apis/authen/v2/oauth/token' // 飞书获取和刷新 user_access_token 共用同一个 token 端点
const FEISHU_TASK_LIST_URL = 'https://open.feishu.cn/open-apis/task/v2/tasks' // 飞书待办列表接口固定来自官方 task/list 文档，后续所有待办读取统一走这个端点
const FEISHU_SECTIONS_URL = 'https://open.feishu.cn/open-apis/task/v2/sections' // 飞书任务分组列表接口，查询 my_tasks 所有分组
const FEISHU_REQUIRED_SCOPE = 'offline_access task:task:read task:section:read task:section:write' // 离线刷新+任务读写+分组读取，覆盖待办列表和分组/子任务查询场景
const FEISHU_REFRESH_LEAD_TIME_MS = 10 * 60 * 1000 // access_token 提前 10 分钟刷新，尽量避免用户操作时才撞到过期窗口
const FEISHU_REFRESH_RETRY_DELAY_MS = 60 * 1000 // 网络抖动或飞书临时错误时 1 分钟后自动重试，避免短暂异常直接打断整条授权链路
const FEISHU_MIN_REFRESH_DELAY_MS = 15 * 1000 // 定时器最小等待时间保留 15 秒，避免立即递归触发刷新造成日志风暴
const FEISHU_TASK_LIST_PAGE_SIZE = 100 // 飞书待办列表单次最多允许 100 条，这里直接取上限减少分页请求次数

// 写入config.json文件的格式
interface FeishuAuthConfig {
    appId: string
    appSecret: string  // https://open.feishu.cn/app/cli_aa83718dc9f8dcde/baseinfo 
    accessToken?: string  // 访问 用户待办 需要的用户Token
    accessTokenExpiresAt?: number
    refreshToken?: string  // 获取 accessToken 需要的Token
    refreshTokenExpiresAt?: number
    // 如下为请求成功时返回的字段 https://open.feishu.cn/document/authentication-management/access-token/get-user-access-token#362449eb
    tokenType?: string
    scope?: string
    // 如下为显示给用户的提示内容字段
    lastMessage?: string
    pendingAuthState?: string
    pendingAuthOpenedAt?: number
    lastAuthorizedAt?: number
    lastRefreshAt?: number
    manualAuthRequired?: boolean
}

export interface FeishuAuthStatus {
    hasAppConfig: boolean
    hasAccessToken: boolean
    hasRefreshToken: boolean
    isAccessTokenValid: boolean
    isRefreshing: boolean
    isManualAuthRequired: boolean
    appId: string
    appSecret: string
    scope: string
    message: string
    accessTokenExpiresAt: number | null
    refreshTokenExpiresAt: number | null
} // 渲染层只拿最小认证状态快照，用于决定是否弹配置框、展示提示文案以及触发手动重授权

interface FeishuTokenResponse {
    code: number
    access_token?: string
    expires_in?: number
    refresh_token?: string
    refresh_token_expires_in?: number
    token_type?: string
    scope?: string
    error?: string
    error_description?: string
} // 飞书 token 端点成功和失败都返回同一份 JSON 结构，这里只保留当前链路真正要用的字段

interface FeishuAuthorizeResult {
    success: boolean
    requiresConfig?: boolean
    message: string
} // 渲染层触发飞书授权时只需要知道是否成功发起、是否缺少配置和最终提示文案

interface FeishuTaskListItem {
    guid: string
    summary?: string
    [key: string]: unknown
} // 待办项当前只约束最小 guid 和 summary 字段，其余原始响应字段完整保留便于浏览器控制台继续对照官方文档

interface FeishuTaskListResponse {
    code: number
    msg: string
    data?: {
        items?: FeishuTaskListItem[]
        page_token?: string
        has_more?: boolean
        [key: string]: unknown
    }
    [key: string]: unknown
} // 飞书 task/list 响应结构只声明当前聚合分页真正需要的字段，同时保留原始扩展字段不做裁剪

interface FeishuSectionItem {
    guid: string
    name: string
    is_default: boolean
    [key: string]: unknown
} // 飞书分组项当前只约束 guid、name 和 is_default，其余原始字段完整保留便于后续展示

interface FeishuSectionListResponse {
    code: number
    msg: string
    data?: {
        items?: FeishuSectionItem[]
        page_token?: string
        has_more?: boolean
        [key: string]: unknown
    }
    [key: string]: unknown
} // 飞书 section/list 响应结构，保留原始扩展字段不做裁剪

interface FeishuSectionTaskItem {
    guid: string
    summary?: string
    completed_at?: string
    [key: string]: unknown
} // 分组任务项约束最小必要字段，其余原始字段完整保留

interface FeishuSectionTaskListResponse {
    code: number
    msg: string
    data?: {
        items?: FeishuSectionTaskItem[]
        page_token?: string
        has_more?: boolean
        [key: string]: unknown
    }
    [key: string]: unknown
} // 飞书 section/tasks 响应结构，保留原始扩展字段

interface FeishuSubtaskItem {
    guid: string
    summary?: string
    completed_at?: string
    [key: string]: unknown
} // 子任务项约束最小必要字段，其余原始字段完整保留

interface FeishuSubtaskListResponse {
    code: number
    msg: string
    data?: {
        items?: FeishuSubtaskItem[]
        page_token?: string
        has_more?: boolean
        [key: string]: unknown
    }
    [key: string]: unknown
} // 飞书 subtask/list 响应结构，保留原始扩展字段

interface FeishuSectionListResult {
    success: boolean
    requiresConfig?: boolean
    requiresAuthorization?: boolean
    message: string
    sections?: FeishuSectionItem[]
} // 分组列表查询结果统一返回成功标记和分组数组，授权问题走 requiresConfig/requiresAuthorization 标记

interface FeishuSectionTaskListResult {
    success: boolean
    message: string
    tasks?: FeishuSectionTaskItem[]
} // 分组任务查询结果只关注成功与否和任务数组，授权已由外层统一校验

interface FeishuSubtaskListResult {
    success: boolean
    message: string
    subtasks?: FeishuSubtaskItem[]
} // 子任务查询结果只关注成功与否和子任务数组

type FeishuStatusChangedCallback = (status: FeishuAuthStatus) => void
type FeishuManualAuthRequiredCallback = (payload: { reason: string }) => void

const createEmptyFeishuAuthConfig = (): FeishuAuthConfig => ({ appId: '', appSecret: '', scope: FEISHU_REQUIRED_SCOPE, lastMessage: '尚未配置飞书认证信息', manualAuthRequired: false }) // 首次启动或配置文件不存在时统一回退到稳定空配置，避免各分支反复手写默认值

const normalizeFeishuCredential = (value: string) => value.trim() // appId 和 appSecret 统一裁剪前后空白，避免复制粘贴时残留空格导致飞书鉴权失败

const createFeishuCallbackHtml = (title: string, description: string) => `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>${title}</title></head><body style="font-family: Arial, sans-serif; padding: 24px; color: #303133;"><h2 style="margin: 0 0 12px 0;">${title}</h2><div style="line-height: 1.8;">${description}</div><div style="margin-top: 12px; color: #909399;">你可以关闭当前浏览器页面，回到 CornerTODO 查看结果。</div></body></html>` // 本地回调页统一返回极简 HTML，明确告诉用户授权结果并提示可以回到桌面应用

export class AuthenticateService {
    private readonly onStatusChanged: FeishuStatusChangedCallback // 主进程认证状态变化时统一通过这个回调广播给渲染层，避免服务直接依赖窗口实现
    private readonly onManualAuthRequired: FeishuManualAuthRequiredCallback // 只有明确需要人工重新授权时才通过这个回调唤起界面层确认框，避免临时网络异常也反复打扰用户
    private authConfigCache: FeishuAuthConfig = createEmptyFeishuAuthConfig() // 服务内部常驻缓存当前飞书认证配置，减少每次按钮点击或定时刷新都重复读磁盘
    private callbackServer: Server | null = null // 本地 OAuth 回调服务只启动一份，避免重复监听同一端口导致 EADDRINUSE
    private refreshTimer: NodeJS.Timeout | null = null // access_token 自动刷新定时器单独缓存，便于每次拿到新 token 后重排下一次刷新
    private refreshPromise: Promise<boolean> | null = null // 正在执行中的刷新请求单独缓存，避免多条链路同时并发刷新导致 refresh_token 被重复消费
    private isRefreshing = false // 当前是否处于刷新流程由服务内部统一维护，渲染层只消费状态快照不参与并发控制
    private hasPendingManualAuthPrompt = false // 手动重授权提示只在每轮失效场景里触发一次，避免网络恢复前不断重复弹确认框

    constructor(onStatusChanged: FeishuStatusChangedCallback, onManualAuthRequired: FeishuManualAuthRequiredCallback) {
        this.onStatusChanged = onStatusChanged // 状态广播回调在构造时注入，保持服务本身专注于认证逻辑
        this.onManualAuthRequired = onManualAuthRequired // 人工重授权提示回调同样在构造时注入，便于主入口决定弹窗显示到哪个窗口
    }

    private async getFeishuAuthConfigDir() {
        const todoStorageDir = await getTodoStorageDir()
        const feishuAuthConfigDir = path.join(todoStorageDir, FEISHU_SYNC_DIRECTORY_NAME) // 飞书同步配置跟随当前数据存储目录走，满足“数据存储位置里缺少 appId / appSecret 就要补全”的要求
        await mkdir(feishuAuthConfigDir, { recursive: true }) // 每次访问配置目录前都确保目录存在，避免首次授权时因为目录不存在而写盘失败
        return feishuAuthConfigDir
    } // 飞书同步目录统一收口到这里，避免读取配置、回调换 token 和未来任务同步各自重复拼路径

    private async getFeishuAuthConfigPath() {
        return path.join(await this.getFeishuAuthConfigDir(), FEISHU_SYNC_CONFIG_FILE_NAME) // 配置文件真实路径统一在这里生成，后续日志里也直接打印这份路径便于排查
    } // 配置文件路径单独收口，避免后续更换目录结构时漏改多处

    private normalizeFeishuAuthConfig(config: Partial<FeishuAuthConfig>): FeishuAuthConfig {
        return {
            appId: normalizeFeishuCredential(config.appId || ''),
            appSecret: normalizeFeishuCredential(config.appSecret || ''),
            accessToken: config.accessToken || '',
            accessTokenExpiresAt: Number.isFinite(config.accessTokenExpiresAt) ? Number(config.accessTokenExpiresAt) : undefined,
            refreshToken: config.refreshToken || '',
            refreshTokenExpiresAt: Number.isFinite(config.refreshTokenExpiresAt) ? Number(config.refreshTokenExpiresAt) : undefined,
            tokenType: config.tokenType || 'Bearer',
            scope: config.scope || FEISHU_REQUIRED_SCOPE,
            lastMessage: config.lastMessage || '尚未配置飞书认证信息',
            pendingAuthState: config.pendingAuthState || '',
            pendingAuthOpenedAt: Number.isFinite(config.pendingAuthOpenedAt) ? Number(config.pendingAuthOpenedAt) : undefined,
            lastAuthorizedAt: Number.isFinite(config.lastAuthorizedAt) ? Number(config.lastAuthorizedAt) : undefined,
            lastRefreshAt: Number.isFinite(config.lastRefreshAt) ? Number(config.lastRefreshAt) : undefined,
            manualAuthRequired: !!config.manualAuthRequired
        }
    } // 配置文件读写前统一跑归一化，保证空值、数字时间戳和默认 scope 始终稳定

    private buildStatus(config: FeishuAuthConfig = this.authConfigCache): FeishuAuthStatus {
        const now = Date.now()
        return {
            hasAppConfig: !!(config.appId && config.appSecret),
            hasAccessToken: !!config.accessToken,
            hasRefreshToken: !!config.refreshToken,
            isAccessTokenValid: !!config.accessToken && !!config.accessTokenExpiresAt && config.accessTokenExpiresAt > now,
            isRefreshing: this.isRefreshing,
            isManualAuthRequired: !!config.manualAuthRequired,
            appId: config.appId,
            appSecret: config.appSecret,
            scope: config.scope || FEISHU_REQUIRED_SCOPE,
            message: config.lastMessage || '尚未配置飞书认证信息',
            accessTokenExpiresAt: config.accessTokenExpiresAt || null,
            refreshTokenExpiresAt: config.refreshTokenExpiresAt || null
        }
    } // 对外统一只暴露最小状态快照，避免把内部 pendingState 等实现细节透传给渲染层

    private emitStatusChanged() {
        this.onStatusChanged(this.buildStatus()) // 每次配置、token 或刷新状态变化后都立即广播最新快照，保证不同窗口看到的是同一份真实状态
    } // 状态广播统一收口，避免保存配置、刷新成功和失败分支各自漏掉一次通知

    private async readConfigFromDisk() {
        const configPath = await this.getFeishuAuthConfigPath()
        try {
            const fileContent = await readFile(configPath, 'utf-8')
            const normalizedFileContent = fileContent.replace(/^\uFEFF/, '').trim() // Windows 下可能带 BOM 或空白，先统一清洗再解析 JSON 提高容错性
            const parsedConfig = normalizedFileContent ? JSON.parse(normalizedFileContent) as Partial<FeishuAuthConfig> : createEmptyFeishuAuthConfig()
            this.authConfigCache = this.normalizeFeishuAuthConfig(parsedConfig)
            console.log('[feishu-auth] 已读取飞书认证配置:', configPath, '已配置 appId=', !!this.authConfigCache.appId, '已配置 refresh_token=', !!this.authConfigCache.refreshToken) // 每次读配置都把关键状态打印出来，便于控制台确认当前授权缓存基线
        }
        catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                this.authConfigCache = createEmptyFeishuAuthConfig() // 首次启动没有配置文件时直接回退空配置，避免无意义异常噪音
                console.log('[feishu-auth] 飞书认证配置文件不存在，已回退默认空配置') // 首次运行明确打印一条日志，便于确认当前为什么会弹配置框
                return
            }
            throw error
        }
    } // 磁盘配置读取统一收口，保证启动初始化和手动刷新前都走同一份数据修正逻辑

    private async persistConfigToDisk(nextConfig: Partial<FeishuAuthConfig>) {
        const configPath = await this.getFeishuAuthConfigPath()
        this.authConfigCache = this.normalizeFeishuAuthConfig({ ...this.authConfigCache, ...nextConfig }) // 写盘前先把增量补丁合并进内存快照，避免不同链路覆盖掉彼此刚写入的 token 字段
        await writeFile(configPath, JSON.stringify(this.authConfigCache, null, 2), 'utf-8')
        console.log('[feishu-auth] 已写入飞书认证配置:', configPath, '已配置 appId=', !!this.authConfigCache.appId, '已配置 refresh_token=', !!this.authConfigCache.refreshToken, '需要人工重授权=', !!this.authConfigCache.manualAuthRequired) // 每次写盘都打印关键标记，便于在控制台核对授权状态真正落盘
        this.emitStatusChanged()
    } // 配置写盘统一收口，避免多条业务链路各自维护缓存和广播逻辑

    private clearRefreshTimer() {
        if (!this.refreshTimer) return // 当前没有待执行刷新定时器时直接跳过，避免重复 clearTimeout
        clearTimeout(this.refreshTimer)
        this.refreshTimer = null
    } // access_token 自动刷新定时器统一在这里回收，避免每次刷新成功后遗留旧定时器

    private scheduleRefreshFromConfig(config: FeishuAuthConfig = this.authConfigCache) {
        this.clearRefreshTimer() // 新定时器生效前先取消旧定时器，避免同一轮 token 存在多份刷新任务竞争同一个 refresh_token
        if (!config.appId || !config.appSecret || !config.refreshToken || config.manualAuthRequired) return // 缺少基础配置、缺少 refresh_token 或已进入人工重授权态时不再安排后台自动刷新
        const accessTokenExpiresAt = config.accessTokenExpiresAt || 0
        const delay = Math.max(accessTokenExpiresAt - Date.now() - FEISHU_REFRESH_LEAD_TIME_MS, FEISHU_MIN_REFRESH_DELAY_MS)
        this.refreshTimer = setTimeout(() => {
            void this.ensureValidUserAccessToken('timer') // 到达刷新窗口后统一再走一次兜底校验，保证启动恢复和定时刷新共享同一条主逻辑
        }, delay)
        console.log('[feishu-auth] 已安排下一次 access_token 自动刷新, 延迟毫秒:', delay) // 每次重新排定刷新时间都打印延迟，便于控制台核对自动守护是否在正常运作
    } // access_token 自动刷新定时器统一按过期前 10 分钟重排，尽量减少运行时撞上过期窗口

    private async startCallbackServer() {
        if (this.callbackServer) return // 本地回调服务已启动时直接复用，避免重复监听端口
        this.callbackServer = createServer((request, response) => {
            void this.handleCallbackRequest(request, response) // 回调请求统一异步交给服务内部处理，避免把授权码交换逻辑散落到主入口
        })
        await new Promise<void>((resolve, reject) => {
            this.callbackServer?.once('error', reject)
            this.callbackServer?.listen(FEISHU_AUTH_CALLBACK_PORT, FEISHU_AUTH_CALLBACK_HOST, () => {
                this.callbackServer?.removeListener('error', reject)
                resolve()
            })
        })
        console.log('[feishu-auth] 本地 OAuth 回调服务已启动:', FEISHU_AUTH_CALLBACK_URL) // 本地回调服务启动成功后打印完整地址，便于确认飞书回调入口已经就绪
    } // OAuth 本地回调服务只在应用生命周期里启动一份，保证浏览器回跳后能稳定把授权码送回主进程

    private buildCallbackServerErrorMessage(error: unknown) {
        if ((error as NodeJS.ErrnoException)?.code === 'EADDRINUSE') return `本地飞书回调地址 ${FEISHU_AUTH_CALLBACK_URL} 已被占用，请先释放端口 ${FEISHU_AUTH_CALLBACK_PORT} 后再授权` // 回调端口被占用时给出明确提示，避免只看到底层 listen 异常却不知道该处理什么
        return `启动飞书本地回调服务失败: ${(error as Error).message}` // 其它异常统一回退为通用启动失败提示，便于后续在控制台继续排查
    } // 本地回调服务启动错误统一转成人类可读文案，避免初始化和手动授权分支各自拼接错误消息

    private async respondCallbackHtml(response: ServerResponse, html: string) {
        response.statusCode = 200
        response.setHeader('Content-Type', 'text/html; charset=utf-8')
        response.end(html) // 浏览器回调页统一返回 UTF-8 HTML，确保中文结果文案不会乱码
    } // 回调响应输出统一收口，避免成功和失败分支重复写响应头

    private async handleCallbackRequest(request: IncomingMessage, response: ServerResponse) {
        const requestUrl = new URL(request.url || '/', FEISHU_AUTH_CALLBACK_URL)
        if (requestUrl.pathname !== FEISHU_AUTH_CALLBACK_PATH) {
            response.statusCode = 404
            response.end('Not Found')
            return
        }
        const deniedError = requestUrl.searchParams.get('error')
        if (deniedError) {
            await this.persistConfigToDisk({
                lastMessage: deniedError === 'access_denied' ? '用户取消了飞书授权' : `飞书授权回调失败: ${deniedError}`,
                pendingAuthState: '',
                pendingAuthOpenedAt: undefined,
                manualAuthRequired: false
            }) // 用户在浏览器里显式拒绝授权时只更新状态文案，不立即再弹新一轮确认打扰用户
            await this.respondCallbackHtml(response, createFeishuCallbackHtml('飞书授权未完成', '你刚刚取消了飞书授权，请回到应用重新发起授权。'))
            console.log('[feishu-auth] 浏览器回调显示用户取消授权:', deniedError) // 用户拒绝授权时打印日志，便于区分是真失败还是主动取消
            return
        }
        const authorizationCode = requestUrl.searchParams.get('code') || ''
        const state = requestUrl.searchParams.get('state') || ''
        if (!authorizationCode) {
            await this.persistConfigToDisk({ lastMessage: '飞书授权回调缺少 code，无法完成授权', pendingAuthState: '', pendingAuthOpenedAt: undefined }) // 回调里缺少 code 时直接记录失败原因，便于用户后续排查 redirect_uri 或控制台配置问题
            await this.respondCallbackHtml(response, createFeishuCallbackHtml('飞书授权失败', '回调地址里缺少授权码，请回到应用重新发起授权。'))
            console.log('[feishu-auth] 浏览器回调缺少授权码，无法继续换取 user_access_token') // 缺少 code 直接打印日志，便于排查飞书 OAuth 配置
            return
        }
        if (this.authConfigCache.pendingAuthState && state !== this.authConfigCache.pendingAuthState) {
            await this.persistConfigToDisk({ lastMessage: '飞书授权回调 state 不匹配，已拒绝本次回调', pendingAuthState: '', pendingAuthOpenedAt: undefined }) // state 不匹配时直接拒绝处理，避免浏览器旧回调或伪造请求污染当前授权状态
            await this.respondCallbackHtml(response, createFeishuCallbackHtml('飞书授权失败', '本次授权状态校验失败，请回到应用重新发起授权。'))
            console.log('[feishu-auth] 浏览器回调 state 校验失败, 预期=', this.authConfigCache.pendingAuthState, '实际=', state) // state 校验失败时打印预期和实际值，便于排查重复打开浏览器或旧回调问题
            return
        }
        const exchangeResult = await this.exchangeAuthorizationCode(authorizationCode)
        await this.respondCallbackHtml(response, createFeishuCallbackHtml(exchangeResult.success ? '飞书授权成功' : '飞书授权失败', exchangeResult.message))
    } // 浏览器回调统一在主进程完成授权码校验和换 token，避免渲染层接触 appSecret 或 refresh_token

    private buildAuthorizeUrl(appId: string) {
        const authorizeUrl = new URL(FEISHU_AUTHORIZE_URL)
        const pendingState = randomUUID()
        authorizeUrl.searchParams.set('client_id', appId)
        authorizeUrl.searchParams.set('response_type', 'code')
        authorizeUrl.searchParams.set('redirect_uri', FEISHU_AUTH_CALLBACK_URL)
        authorizeUrl.searchParams.set('scope', FEISHU_REQUIRED_SCOPE)
        authorizeUrl.searchParams.set('state', pendingState)
        authorizeUrl.searchParams.set('prompt', 'consent') // 授权页显式要求走 consent，确保用户在浏览器里能明确完成授权而不是依赖隐式状态
        return { authorizeUrl: authorizeUrl.toString(), pendingState }
    } // 飞书授权页地址统一使用 URL API 构建并自动编码，避免手写字符串拼接引入 redirect_uri 编码错误

    private async requestToken(body: Record<string, string>) {
        const response = await fetch(FEISHU_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify(body)
        }) // 飞书获取和刷新 user_access_token 都统一走 token 端点，主进程直接使用 fetch 发起 JSON 请求
        const responseText = await response.text()
        try {
            return JSON.parse(responseText) as FeishuTokenResponse
        }
        catch {
            throw new Error(`飞书 token 接口返回了无法解析的响应: ${responseText}`)
        }
    } // token 接口请求统一收口，确保成功和失败都能保留原始错误内容用于日志排查

    private async requestTaskList(pageToken?: string) {
        const requestUrl = new URL(FEISHU_TASK_LIST_URL)
        requestUrl.searchParams.set('type', 'my_tasks')
        requestUrl.searchParams.set('completed', 'false')
        requestUrl.searchParams.set('page_size', String(FEISHU_TASK_LIST_PAGE_SIZE))
        if (pageToken) requestUrl.searchParams.set('page_token', pageToken) // 只有后续分页时才补 page_token，首屏请求保持和官方文档示例一致
        const response = await fetch(requestUrl.toString(), {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${this.authConfigCache.accessToken || ''}`,
                'Content-Type': 'application/json; charset=utf-8'
            }
        }) // 飞书待办列表接口要求使用 user_access_token 作为 Bearer 头，这里统一复用当前认证缓存里的 access_token
        const responseText = await response.text()
        try {
            return JSON.parse(responseText) as FeishuTaskListResponse
        }
        catch {
            throw new Error(`飞书 task/list 接口返回了无法解析的响应: ${responseText}`)
        }
    } // task/list 请求统一收口，保证分页读取和错误排查都走同一份解析逻辑

    private isManualReauthError(errorCode: number) {
        return [20024, 20026, 20037, 20064, 20073, 20074].includes(errorCode) // 这些错误都意味着 refresh_token 已失效或当前应用已不允许继续刷新，必须人工重新授权才能恢复
    } // 需要人工重新授权的错误码统一单独收口，避免网络抖动等临时错误也误触发确认框

    private async updateStatusMessage(message: string) {
        await this.persistConfigToDisk({ lastMessage: message }) // 所有可见状态文案都统一落盘，保证应用重启后仍能恢复到最近一次真实状态描述
    } // 状态文案更新单独收口，避免不同链路直接写 lastMessage 时漏掉广播

    private async markManualAuthRequired(reason: string) {
        const shouldNotifyRenderer = !this.hasPendingManualAuthPrompt // 当前这轮失效场景只在首次进入人工授权态时弹确认框，避免 refresh 定时器后续重试再反复打扰用户
        this.hasPendingManualAuthPrompt = true
        await this.persistConfigToDisk({
            accessToken: '',
            accessTokenExpiresAt: undefined,
            refreshToken: '',
            refreshTokenExpiresAt: undefined,
            pendingAuthState: '',
            pendingAuthOpenedAt: undefined,
            manualAuthRequired: true,
            lastMessage: reason
        })
        this.clearRefreshTimer() // 进入人工重授权态后不再保留旧刷新定时器，避免继续消费已经无效的 token
        console.log('[feishu-auth] 需要人工重新授权:', reason) // 进入人工重授权态时明确打印日志，便于用户在控制台看到触发原因
        if (shouldNotifyRenderer) this.onManualAuthRequired({ reason })
    } // token 无法再自动续期时统一切到人工重授权态，并只触发一次确认提示

    private async applyTokenSuccess(tokenResponse: FeishuTokenResponse, message: string) {
        const now = Date.now()
        this.hasPendingManualAuthPrompt = false // 一旦成功拿到新的 access_token 和 refresh_token，就清掉本轮人工重授权待处理状态
        await this.persistConfigToDisk({
            accessToken: tokenResponse.access_token || '',
            accessTokenExpiresAt: tokenResponse.expires_in ? now + tokenResponse.expires_in * 1000 : undefined,
            refreshToken: tokenResponse.refresh_token || '',
            refreshTokenExpiresAt: tokenResponse.refresh_token_expires_in ? now + tokenResponse.refresh_token_expires_in * 1000 : undefined,
            tokenType: tokenResponse.token_type || 'Bearer',
            scope: tokenResponse.scope || FEISHU_REQUIRED_SCOPE,
            pendingAuthState: '',
            pendingAuthOpenedAt: undefined,
            lastAuthorizedAt: now,
            lastRefreshAt: now,
            manualAuthRequired: false,
            lastMessage: message
        })
        this.scheduleRefreshFromConfig() // 成功拿到新 token 后立刻重排下一次自动刷新，确保 refresh_token 单次消费后续继续接上新链路
    } // 成功获取或刷新 token 后统一走同一份保存逻辑，避免 code 换 token 和 refresh token 两条链路写出不一致状态

    private async exchangeAuthorizationCode(authorizationCode: string) {
        if (!this.authConfigCache.appId || !this.authConfigCache.appSecret) {
            const message = '飞书授权码回调已收到，但当前缺少 appId 或 appSecret'
            await this.updateStatusMessage(message)
            console.log('[feishu-auth] 授权码回调被拦截: 当前未配置 appId 或 appSecret') // 用户回调回来时如果本地配置已被清空，直接拦截避免用空凭据换 token
            return { success: false, message }
        }
        console.log('[feishu-auth] 已收到浏览器授权码，开始向飞书换取 user_access_token') // 浏览器成功跳回本地后立即打印日志，便于核对回调链路已经打通
        try {
            const tokenResponse = await this.requestToken({
                grant_type: 'authorization_code',
                client_id: this.authConfigCache.appId,
                client_secret: this.authConfigCache.appSecret,
                code: authorizationCode,
                redirect_uri: FEISHU_AUTH_CALLBACK_URL
            })
            if (tokenResponse.code !== 0 || !tokenResponse.access_token) {
                const message = tokenResponse.error_description || tokenResponse.error || `飞书授权失败，错误码: ${tokenResponse.code}`
                await this.persistConfigToDisk({ lastMessage: message, pendingAuthState: '', pendingAuthOpenedAt: undefined, manualAuthRequired: false })
                console.log('[feishu-auth] 浏览器授权码换取 user_access_token 失败:', tokenResponse.code, message) // 授权码换 token 失败时打印飞书返回错误，便于快速定位配置或权限问题
                return { success: false, message }
            }
            await this.applyTokenSuccess(tokenResponse, '飞书授权成功，主进程已接管 user_access_token 自动刷新')
            console.log('[feishu-auth] 浏览器授权成功，已拿到新的 user_access_token 和 refresh_token') // 首次授权成功后明确打印结果，便于确认自动刷新链路已经就绪
            return { success: true, message: '飞书授权成功，已经接管 token 自动刷新' }
        }
        catch (error) {
            const message = `飞书授权码换 token 失败: ${(error as Error).message}`
            await this.persistConfigToDisk({ lastMessage: message, pendingAuthState: '', pendingAuthOpenedAt: undefined, manualAuthRequired: false })
            console.log('[feishu-auth] 浏览器授权码换 token 请求异常:', error) // 请求异常通常是网络或飞书服务暂时异常，这里保留完整错误对象便于控制台排查
            return { success: false, message }
        }
    } // 浏览器授权回调统一在这里完成 code 换 token，确保 refresh_token 从一开始就落到本地配置里

    private async refreshAccessToken(reason: 'startup' | 'timer' | 'manual-check') {
        if (this.refreshPromise) return this.refreshPromise // 已经有刷新请求在进行时直接复用同一份 Promise，避免并发刷新把 refresh_token 用废
        if (!this.authConfigCache.refreshToken) {
            await this.markManualAuthRequired('缺少 refresh_token，无法自动刷新，请前往浏览器重新授权飞书')
            return false
        }
        this.refreshPromise = (async () => {
            this.isRefreshing = true
            this.emitStatusChanged()
            console.log('[feishu-auth] 开始刷新 user_access_token, 触发原因:', reason) // 每次自动刷新都打印触发原因，便于区分启动恢复、定时守护还是手动检查
            try {
                const tokenResponse = await this.requestToken({
                    grant_type: 'refresh_token',
                    client_id: this.authConfigCache.appId,
                    client_secret: this.authConfigCache.appSecret,
                    refresh_token: this.authConfigCache.refreshToken || ''
                })
                if (tokenResponse.code !== 0 || !tokenResponse.access_token || !tokenResponse.refresh_token) {
                    const message = tokenResponse.error_description || tokenResponse.error || `刷新 user_access_token 失败，错误码: ${tokenResponse.code}`
                    console.log('[feishu-auth] 刷新 user_access_token 失败:', tokenResponse.code, message) // refresh 失败时打印飞书原始错误信息，便于判断是否需要用户重新授权
                    if (this.isManualReauthError(tokenResponse.code)) {
                        await this.markManualAuthRequired(`${message}，请前往浏览器重新授权飞书`)
                        return false
                    }
                    await this.updateStatusMessage(`${message}，主进程稍后会自动重试`)
                    this.scheduleRetryRefresh() // 网络抖动或飞书临时错误时只安排自动重试，不立刻要求用户重新认证
                    return false
                }
                await this.applyTokenSuccess(tokenResponse, '飞书 user_access_token 已自动刷新')
                console.log('[feishu-auth] user_access_token 自动刷新成功，新的 refresh_token 已同步写盘') // refresh 成功后明确打印 refresh_token 已轮转，便于控制台核对自动守护确实在工作
                return true
            }
            catch (error) {
                const message = `刷新 user_access_token 请求异常: ${(error as Error).message}`
                console.log('[feishu-auth] 刷新 user_access_token 请求异常:', error) // 请求异常多半是断网或服务暂时不可用，这里保留完整错误对象便于排查
                await this.updateStatusMessage(`${message}，主进程稍后会自动重试`)
                this.scheduleRetryRefresh() // 断网或服务异常时自动重试即可，不应该第一时间要求用户重新授权
                return false
            }
            finally {
                this.isRefreshing = false
                this.refreshPromise = null
                this.emitStatusChanged()
            }
        })()
        return this.refreshPromise
    } // refresh_token 自动续期统一从这里执行，保证单次消费的新 refresh_token 始终能及时回写本地配置

    private scheduleRetryRefresh() {
        this.clearRefreshTimer()
        this.refreshTimer = setTimeout(() => {
            void this.ensureValidUserAccessToken('timer') // 临时异常后的重试继续走统一兜底入口，避免和正常定时刷新分成两套实现
        }, FEISHU_REFRESH_RETRY_DELAY_MS)
        console.log('[feishu-auth] 已安排 refresh 失败后的自动重试, 延迟毫秒:', FEISHU_REFRESH_RETRY_DELAY_MS) // 自动重试排好后立即打印日志，便于确认当前不会要求用户反复手动授权
    } // 网络异常和飞书临时错误统一走短延迟重试，尽可能把问题留在主进程自愈而不是打断用户

    private shouldRefreshSoon() {
        const accessTokenExpiresAt = this.authConfigCache.accessTokenExpiresAt || 0
        return !this.authConfigCache.accessToken || !accessTokenExpiresAt || accessTokenExpiresAt - Date.now() <= FEISHU_REFRESH_LEAD_TIME_MS
    } // access_token 是否进入刷新窗口统一按过期前 10 分钟判定，避免操作时才发现 token 已过期

    async initialize() {
        try {
            await this.startCallbackServer()
        }
        catch (error) {
            const message = this.buildCallbackServerErrorMessage(error)
            this.authConfigCache = this.normalizeFeishuAuthConfig({ ...this.authConfigCache, lastMessage: message }) // 初始化阶段如果回调端口被占用，先把状态文案写回内存快照避免继续抛未处理异常
            console.log('[feishu-auth] 初始化飞书回调服务失败:', error) // 启动阶段保留完整错误对象到控制台，便于确认究竟是端口占用还是其它系统异常
            this.emitStatusChanged()
            return
        }
        await this.readConfigFromDisk()
        if (!this.authConfigCache.appId || !this.authConfigCache.appSecret) {
            this.emitStatusChanged()
            return
        }
        await this.ensureValidUserAccessToken('startup') // 应用启动后只要已有 app 配置，就立刻尝试恢复 access_token 守护链路避免重启后丢刷新时机
    } // 主进程启动时统一先启动本地回调服务并恢复现有 token 守护状态，减少后续按钮点击时才初始化的竞态

    getStatus() {
        return this.buildStatus() // 渲染层读取状态时直接返回当前内存快照，避免每次按钮 hover 或窗口打开都重新读磁盘
    } // 当前状态对外统一通过内存快照暴露，保证不同窗口看到的是同一份实时状态

    async ensureValidUserAccessToken(reason: 'startup' | 'timer' | 'manual-check') {
        if (!this.authConfigCache.appId || !this.authConfigCache.appSecret) {
            await this.updateStatusMessage('尚未配置飞书 App ID 和 App Secret') // 缺少 app 配置时只更新状态文案，不直接触发人工重授权确认框
            return false
        }
        const requiredScopes = FEISHU_REQUIRED_SCOPE.split(' ').filter(Boolean) // 将当前代码要求的权限拆成独立项便于逐项校验
        const storedScopes = (this.authConfigCache.scope || '').split(' ').filter(Boolean) // 已授权 scope 同样拆成集合便于对比
        const hasMissingScope = requiredScopes.some(required => !storedScopes.includes(required)) // 只要任一项缺失就说明旧 token 权限不足以覆盖当前需求
        if (hasMissingScope && this.authConfigCache.accessToken) {
            console.log('[feishu-auth] scope 不匹配，已授权:', this.authConfigCache.scope, '当前要求:', FEISHU_REQUIRED_SCOPE) // scope 变更时打印新旧值便于排查
            await this.persistConfigToDisk({
                accessToken: '',
                accessTokenExpiresAt: undefined,
                refreshToken: '',
                refreshTokenExpiresAt: undefined,
                scope: FEISHU_REQUIRED_SCOPE,
                manualAuthRequired: true,
                lastMessage: '飞书授权 scope 已更新，需要重新授权以获取新权限'
            }) // scope 不匹配时清空旧 token 并标记需重授权，确保下次调用时走 markManualAuthRequired
            await this.markManualAuthRequired('飞书授权 scope 已更新，需要重新授权以获取新权限')
            return false
        }
        if (!this.authConfigCache.refreshToken) {
            if (this.authConfigCache.accessToken && this.authConfigCache.accessTokenExpiresAt && this.authConfigCache.accessTokenExpiresAt > Date.now()) {
                await this.updateStatusMessage('当前飞书 access_token 仍有效，但缺少 refresh_token，过期后需要重新授权') // 旧 token 还可用但无法自动续期时先明确记一条状态，方便用户理解为什么后续会被要求重新授权
                return true
            }
            await this.markManualAuthRequired('当前缺少 refresh_token，无法自动刷新，请前往浏览器重新授权飞书')
            return false
        }
        if (!this.shouldRefreshSoon()) {
            this.scheduleRefreshFromConfig()
            this.emitStatusChanged()
            return true
        }
        return await this.refreshAccessToken(reason)
    } // 对外统一暴露“确保 access_token 可用”的兜底入口，让启动恢复、定时守护和未来手动校验都复用同一条逻辑

    async saveAppConfigAndAuthorize(appId: string, appSecret: string): Promise<FeishuAuthorizeResult> {
        const normalizedAppId = normalizeFeishuCredential(appId)
        const normalizedAppSecret = normalizeFeishuCredential(appSecret)
        if (!normalizedAppId || !normalizedAppSecret) return { success: false, requiresConfig: true, message: '请先填写飞书 App ID 和 App Secret' } // 缺少必填配置时直接拦截，避免写出不完整配置再去拉起浏览器授权
        const credentialChanged = normalizedAppId !== this.authConfigCache.appId || normalizedAppSecret !== this.authConfigCache.appSecret
        await this.persistConfigToDisk({
            appId: normalizedAppId,
            appSecret: normalizedAppSecret,
            accessToken: credentialChanged ? '' : this.authConfigCache.accessToken,
            accessTokenExpiresAt: credentialChanged ? undefined : this.authConfigCache.accessTokenExpiresAt,
            refreshToken: credentialChanged ? '' : this.authConfigCache.refreshToken,
            refreshTokenExpiresAt: credentialChanged ? undefined : this.authConfigCache.refreshTokenExpiresAt,
            pendingAuthState: '',
            pendingAuthOpenedAt: undefined,
            manualAuthRequired: false,
            lastMessage: credentialChanged ? '飞书 App ID / App Secret 已更新，准备重新发起授权' : '飞书 App ID / App Secret 已确认，准备发起授权'
        }) // app 凭据一旦改动就必须把旧 token 全部清空，避免混用不同应用下发的 refresh_token
        this.hasPendingManualAuthPrompt = false
        return await this.startAuthorizationFlow()
    } // 首次补全或修改 app 配置后统一从这里写盘并自动打开浏览器授权，满足用户少点一步的要求

    async startAuthorizationFlow(): Promise<FeishuAuthorizeResult> {
        if (!this.authConfigCache.appId || !this.authConfigCache.appSecret) return { success: false, requiresConfig: true, message: '当前缺少飞书 App ID 或 App Secret，请先补全后再授权' } // 没有 app 凭据时直接告诉渲染层弹配置框，避免打开一个无效授权页
        try {
            await this.startCallbackServer()
        }
        catch (error) {
            const message = this.buildCallbackServerErrorMessage(error)
            await this.updateStatusMessage(message) // 手动授权前如果回调服务启动失败，先把清晰提示落盘，避免用户只看到浏览器没有拉起却不知道原因
            console.log('[feishu-auth] 手动拉起飞书授权前启动回调服务失败:', error) // 授权入口失败时保留完整错误对象到控制台，便于继续排查端口占用问题
            return { success: false, message }
        }
        const { authorizeUrl, pendingState } = this.buildAuthorizeUrl(this.authConfigCache.appId)
        await this.persistConfigToDisk({
            pendingAuthState: pendingState,
            pendingAuthOpenedAt: Date.now(),
            manualAuthRequired: false,
            lastMessage: `已打开飞书浏览器授权页，回调地址: ${FEISHU_AUTH_CALLBACK_URL}`
        }) // 每次拉起浏览器前都先记录 pendingState 和打开时间，保证回调回来时能做最小状态校验
        this.hasPendingManualAuthPrompt = false
        await shell.openExternal(authorizeUrl)
        console.log('[feishu-auth] 已自动打开飞书授权页:', authorizeUrl) // 浏览器授权页自动打开后把完整地址打到日志里，便于核对 client_id、scope 和 redirect_uri
        return { success: true, message: '已自动打开浏览器，请在飞书页面完成授权' }
    } // 手动授权入口统一从这里发起，保证首次配置和 token 过期后的人工重授权始终走同一条浏览器链路

    async listPendingTasks() {
        const hasValidAccessToken = await this.ensureValidUserAccessToken('manual-check')
        if (!hasValidAccessToken || !this.authConfigCache.accessToken) {
            if (!this.authConfigCache.appId || !this.authConfigCache.appSecret) return { success: false, requiresConfig: true, message: '当前缺少飞书 App ID 或 App Secret，请先补全后再读取待办' } // 缺少 app 配置时直接告诉渲染层继续弹配置框，避免发起无效读取
            if (this.authConfigCache.manualAuthRequired || !this.authConfigCache.refreshToken) return { success: false, requiresAuthorization: true, message: this.authConfigCache.lastMessage || '当前需要先完成飞书浏览器授权后才能读取待办' } // refresh_token 已失效或缺失时直接回退到手动授权流程，避免误导用户以为已经读过待办
            return { success: false, message: this.authConfigCache.lastMessage || '当前飞书 access_token 尚未就绪，请先完成认证' } // 其它 access_token 尚未就绪场景直接把最近状态文案透出给渲染层
        }
        const allItems: FeishuTaskListItem[] = []
        let nextPageToken = ''
        let latestResponse: FeishuTaskListResponse | null = null
        do {
            latestResponse = await this.requestTaskList(nextPageToken || undefined)
            if (latestResponse.code !== 0) {
                const errorMessage = latestResponse.msg || `飞书待办列表读取失败，错误码: ${latestResponse.code}`
                console.log('[feishu-auth] 读取飞书待办列表失败:', latestResponse.code, errorMessage) // task/list 失败时把飞书原始错误码和消息完整打印出来，便于继续对照官方文档排查
                await this.updateStatusMessage(errorMessage)
                return { success: false, message: errorMessage, response: latestResponse }
            }
            const currentItems = latestResponse.data?.items || []
            allItems.push(...currentItems) // 每一页返回的待办项都顺序追加进同一个数组，保证最终打印的是“所有待办”的聚合结果
            nextPageToken = latestResponse.data?.has_more ? (latestResponse.data?.page_token || '') : ''
        } while (nextPageToken)
        const aggregatedResponse = {
            ...(latestResponse || { code: 0, msg: 'Success' }),
            data: {
                ...(latestResponse?.data || {}),
                items: allItems,
                has_more: false,
                page_token: ''
            }
        } // 最终返回给渲染层的是和飞书原始结构保持一致的聚合结果，只把分页后的 items 收口成一份完整数组
        console.log('[feishu-auth] 已读取飞书全部未完成待办数量:', allItems.length) // 成功拉完所有分页后打印总数，便于控制台快速确认这次读到了多少条待办
        await this.updateStatusMessage(`已读取 ${allItems.length} 条飞书未完成待办`)
        return { success: true, message: `已读取 ${allItems.length} 条飞书未完成待办`, response: aggregatedResponse }
    } // 待办列表读取统一复用当前认证守护链路，确保点击按钮时优先保证 access_token 可用后再分页拉取所有未完成待办

    async listSections(): Promise<FeishuSectionListResult> {
        const hasValidAccessToken = await this.ensureValidUserAccessToken('manual-check') // 复用现有 token 校验链路，确保 access_token 可用后再发起分组查询
        if (!hasValidAccessToken || !this.authConfigCache.accessToken) {
            if (!this.authConfigCache.appId || !this.authConfigCache.appSecret) return { success: false, requiresConfig: true, message: '当前缺少飞书 App ID 或 App Secret，请先补全后再读取分组' } // 缺少 app 配置时直接返回，让渲染层引导用户去配置
            if (this.authConfigCache.manualAuthRequired || !this.authConfigCache.refreshToken) return { success: false, requiresAuthorization: true, message: this.authConfigCache.lastMessage || '当前需要先完成飞书浏览器授权后才能读取分组' } // refresh_token 已失效时引导用户重新授权
            return { success: false, message: this.authConfigCache.lastMessage || '当前飞书 access_token 尚未就绪，请先完成认证' }
        }
        const allSections: FeishuSectionItem[] = []
        let nextPageToken = ''
        do {
            const requestUrl = new URL(FEISHU_SECTIONS_URL) // 分组列表接口固定走 sections 端点
            requestUrl.searchParams.set('resource_type', 'my_tasks') // 查询我的任务下的所有分组
            requestUrl.searchParams.set('page_size', '100') // 单次最多取 100 条分组，足够覆盖绝大多数场景
            if (nextPageToken) requestUrl.searchParams.set('page_token', nextPageToken)
            const response = await fetch(requestUrl.toString(), {
                method: 'GET',
                headers: { Authorization: `Bearer ${this.authConfigCache.accessToken}`, 'Content-Type': 'application/json; charset=utf-8' }
            })
            const responseText = await response.text()
            let parsedResponse: FeishuSectionListResponse
            try { parsedResponse = JSON.parse(responseText) as FeishuSectionListResponse }
            catch { return { success: false, message: `飞书分组列表接口返回了无法解析的响应: ${responseText}` } }
            if (parsedResponse.code !== 0) {
                const errorMessage = parsedResponse.msg || `飞书分组列表读取失败，错误码: ${parsedResponse.code}`
                console.log('[feishu-auth] 读取飞书分组列表失败:', parsedResponse.code, errorMessage) // 分组查询失败时打印完整错误便于排查
                return { success: false, message: errorMessage }
            }
            allSections.push(...(parsedResponse.data?.items || [])) // 分页结果统一追加到同一数组
            nextPageToken = parsedResponse.data?.has_more ? (parsedResponse.data?.page_token || '') : ''
        } while (nextPageToken)
        console.log('[feishu-auth] 已读取飞书全部分组数量:', allSections.length) // 成功拉完后打印总数
        return { success: true, message: `已读取 ${allSections.length} 个飞书分组`, sections: allSections }
    } // 分组列表查询复用 token 校验链路，分页拉取 my_tasks 下所有分组并返回聚合结果

    async listSectionTasks(sectionGuid: string): Promise<FeishuSectionTaskListResult> {
        const hasValidAccessToken = await this.ensureValidUserAccessToken('manual-check') // 分组任务查询前先确保 access_token 可用
        if (!hasValidAccessToken || !this.authConfigCache.accessToken) return { success: false, message: '当前飞书 access_token 尚未就绪，请先完成认证' }
        const allTasks: FeishuSectionTaskItem[] = []
        let nextPageToken = ''
        do {
            const requestUrl = new URL(`${FEISHU_SECTIONS_URL}/${encodeURIComponent(sectionGuid)}/tasks`) // 查询指定分组的全部任务
            requestUrl.searchParams.set('page_size', '100') // 单次取 100 条
            if (nextPageToken) requestUrl.searchParams.set('page_token', nextPageToken)
            const response = await fetch(requestUrl.toString(), {
                method: 'GET',
                headers: { Authorization: `Bearer ${this.authConfigCache.accessToken}`, 'Content-Type': 'application/json; charset=utf-8' }
            })
            const responseText = await response.text()
            let parsedResponse: FeishuSectionTaskListResponse
            try { parsedResponse = JSON.parse(responseText) as FeishuSectionTaskListResponse }
            catch { return { success: false, message: `飞书分组任务接口返回了无法解析的响应: ${responseText}` } }
            if (parsedResponse.code !== 0) {
                const errorMessage = parsedResponse.msg || `飞书分组任务读取失败，错误码: ${parsedResponse.code}`
                console.log('[feishu-auth] 读取飞书分组任务失败:', sectionGuid, parsedResponse.code, errorMessage) // 打印分组 guid 和错误便于排查
                return { success: false, message: errorMessage }
            }
            allTasks.push(...(parsedResponse.data?.items || [])) // 分页追加到聚合数组
            nextPageToken = parsedResponse.data?.has_more ? (parsedResponse.data?.page_token || '') : ''
        } while (nextPageToken)
        console.log('[feishu-auth] 已读取飞书分组任务数量:', sectionGuid, allTasks.length) // 成功拉完后打印分组 guid 和任务总数
        return { success: true, message: `已读取 ${allTasks.length} 条分组任务`, tasks: allTasks }
    } // 分组任务查询统一按 section_guid 分页拉取所有任务，返回聚合结果

    async listTaskSubtasks(taskGuid: string): Promise<FeishuSubtaskListResult> {
        const hasValidAccessToken = await this.ensureValidUserAccessToken('manual-check') // 子任务查询前先确保 access_token 可用
        if (!hasValidAccessToken || !this.authConfigCache.accessToken) return { success: false, message: '当前飞书 access_token 尚未就绪，请先完成认证' }
        const allSubtasks: FeishuSubtaskItem[] = []
        let nextPageToken = ''
        do {
            const requestUrl = new URL(`${FEISHU_TASK_LIST_URL}/${encodeURIComponent(taskGuid)}/subtasks`) // 查询指定主任务的全部子任务
            requestUrl.searchParams.set('page_size', '100') // 单次取 100 条
            if (nextPageToken) requestUrl.searchParams.set('page_token', nextPageToken)
            const response = await fetch(requestUrl.toString(), {
                method: 'GET',
                headers: { Authorization: `Bearer ${this.authConfigCache.accessToken}`, 'Content-Type': 'application/json; charset=utf-8' }
            })
            const responseText = await response.text()
            let parsedResponse: FeishuSubtaskListResponse
            try { parsedResponse = JSON.parse(responseText) as FeishuSubtaskListResponse }
            catch { return { success: false, message: `飞书子任务接口返回了无法解析的响应: ${responseText}` } }
            if (parsedResponse.code !== 0) {
                const errorMessage = parsedResponse.msg || `飞书子任务读取失败，错误码: ${parsedResponse.code}`
                console.log('[feishu-auth] 读取飞书子任务失败:', taskGuid, parsedResponse.code, errorMessage) // 打印父任务 guid 和错误便于排查
                return { success: false, message: errorMessage }
            }
            allSubtasks.push(...(parsedResponse.data?.items || [])) // 分页追加到聚合数组
            nextPageToken = parsedResponse.data?.has_more ? (parsedResponse.data?.page_token || '') : ''
        } while (nextPageToken)
        console.log('[feishu-auth] 已读取飞书子任务数量:', taskGuid, allSubtasks.length) // 成功拉完后打印父任务 guid 和子任务总数
        return { success: true, message: `已读取 ${allSubtasks.length} 条子任务`, subtasks: allSubtasks }
    } // 子任务查询统一按 task_guid 分页拉取所有子任务，返回聚合结果
}
