import { BrowserWindow } from 'electron'
import { is } from '@electron-toolkit/utils'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const loadRendererRoute = async (window: BrowserWindow, routePath: string) => {
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    await window.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${routePath}`) // 开发环境直接拼接 hash 路由，保证不同 Electron 窗口都能落到指定页面
    return
  }
  const rendererEntryUrl = pathToFileURL(join(__dirname, '../../renderer/index.html')).toString() // 生产环境把本地 html 转成 file url，再追加 hash 路由
  await window.loadURL(`${rendererEntryUrl}#${routePath}`)
}
