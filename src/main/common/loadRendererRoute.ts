import { BrowserWindow } from 'electron'
import { is } from '@electron-toolkit/utils'
import { join } from 'node:path'

export const loadRendererRoute = async (window: BrowserWindow, routePath: string) => {
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    await window.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${routePath}`) // 开发环境直接拼接 hash 路由，保证不同 Electron 窗口都能落到指定页面
    return
  }
  const rendererEntryFilePath = join(__dirname, '../renderer/index.html') // 打包后主进程入口位于 out/main，下一级同级目录才是真正的 out/renderer，这里统一改成稳定命中的生产包相对路径
  await window.loadFile(rendererEntryFilePath, { hash: routePath }) // 生产环境 hash 路由统一交给 loadFile 处理，让安装版应用和解压版应用都稳定命中对应页面
}
