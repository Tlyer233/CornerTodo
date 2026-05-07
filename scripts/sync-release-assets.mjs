import { cp, mkdir, readdir, rm } from 'node:fs/promises'
import path from 'node:path'

const projectRootDir = process.cwd() // 发布产物同步脚本始终从项目根目录执行，避免路径拼接误把 dist 或 updates 指向错误目录
const distDir = path.join(projectRootDir, 'dist') // electron-builder 默认把安装包和 latest.yml 生成到 dist，这里统一从这一处收集发布产物
const updateAssetsDir = path.join(projectRootDir, 'updates', 'win32', 'x64') // Gitee raw 更新目录固定放在仓库内 updates/win32/x64，方便应用内自动更新按平台和架构定位同一路径

const releaseAssetFileNames = (await readdir(distDir)).filter(fileName => /\.exe$|\.blockmap$|latest\.yml$/i.test(fileName)) // Windows 自动更新只需要安装包、blockmap 和 latest.yml，因此这里只同步这几类最小必需文件

if (!releaseAssetFileNames.length) {
  throw new Error('未在 dist 目录中找到可同步的 Windows 发布产物') // 构建没有成功产出安装包时直接抛错，避免把空 updates 目录误提交到仓库里
}

await mkdir(updateAssetsDir, { recursive: true }) // 更新目录不存在时先创建，保证首次发布也能直接把产物同步到仓库内固定位置

const existedUpdateAssetFileNames = await readdir(updateAssetsDir).catch(() => []) // 读取旧更新目录内容，便于在同步新产物前先清理掉上一版残留文件避免 latest.yml 指向旧包
await Promise.all(existedUpdateAssetFileNames.map(fileName => rm(path.join(updateAssetsDir, fileName), { force: true, recursive: true }))) // 同步前先清空旧产物，保证仓库里的 updates 目录始终只保留当前最新一版 Windows 更新文件

await Promise.all(releaseAssetFileNames.map(fileName => cp(path.join(distDir, fileName), path.join(updateAssetsDir, fileName)))) // 当前构建完成后的安装包和 latest.yml 全量复制进 updates 目录，让 Gitee raw 能直接作为 generic 更新源使用

console.log('[release-assets] 已同步 Windows 发布产物到更新目录:', updateAssetsDir, '文件:', releaseAssetFileNames.join(', ')) // 同步完成后打印真实目录和文件名，便于你在 VSCode 控制台确认哪些产物会被提交到仓库供自动更新使用
