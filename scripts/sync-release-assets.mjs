import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const projectRootDir = process.cwd() // 发布产物同步脚本始终从项目根目录执行，避免路径拼接误把 dist 或 updates 指向错误目录
const distDir = path.join(projectRootDir, process.env.RELEASE_DIST_DIR || 'release-dist') // 发布产物目录允许通过环境变量覆盖，便于发版时切到独立输出目录绕开旧 win-unpacked 文件占用
const updateAssetsDir = path.join(projectRootDir, 'updates', 'win32', 'x64') // Gitee raw 更新目录固定放在仓库内 updates/win32/x64，方便应用内自动更新按平台和架构定位同一路径
const giteeOwner = process.env.GITEE_RELEASE_OWNER || 'twilight-and-morning-mist' // Release 资源默认发布到当前 Gitee 仓库，可按需通过环境变量覆盖仓库 owner
const giteeRepo = process.env.GITEE_RELEASE_REPO || 'corner-todo' // Release 资源默认发布到当前 Gitee 仓库，可按需通过环境变量覆盖仓库名
const giteeReleaseTag = process.env.GITEE_RELEASE_TAG || 'v0.1-beta.2' // 当前 beta 版本按用户要求固定发布到 v0.1-beta.2，后续新版本也可用环境变量覆写
const giteeReleaseAssetBaseUrl = `https://gitee.com/${giteeOwner}/${giteeRepo}/releases/download/${giteeReleaseTag}` // 自动更新元数据里的安装包下载地址统一改成 Release 附件直链，绕开 Gitee raw 下载大文件 403

const rewriteUpdateManifestAssetUrl = async (manifestFilePath) => {
    const manifestContent = await readFile(manifestFilePath, 'utf8')
    const rewrittenContent = manifestContent.replace(/^(\s*-\s+url:\s+)(.+)$/m, (_, prefix, assetFileName) => `${prefix}${giteeReleaseAssetBaseUrl}/${assetFileName.trim()}`).replace(/^(path:\s+)(.+)$/m, (_, prefix, assetFileName) => `${prefix}${giteeReleaseAssetBaseUrl}/${assetFileName.trim()}`)
    await writeFile(manifestFilePath, rewrittenContent, 'utf8')
    console.log('[release-assets] 已重写更新清单中的 Release 附件地址:', manifestFilePath, '=>', giteeReleaseAssetBaseUrl) // 每次重写 latest/beta 清单时都打印目标 Release 地址，便于你在控制台确认自动更新最终下载源
}

const releaseAssetFileNames = (await readdir(distDir)).filter(fileName => /\.exe$|\.blockmap$|latest\.yml$|beta\.yml$/i.test(fileName)) // beta 版本会生成 beta.yml，这里一并纳入同步范围，后续再按需要复制成 latest.yml 兼容当前更新地址

if (!releaseAssetFileNames.length) {
    throw new Error('未在 dist 目录中找到可同步的 Windows 发布产物') // 构建没有成功产出安装包时直接抛错，避免把空 updates 目录误提交到仓库里
}

await mkdir(updateAssetsDir, { recursive: true }) // 更新目录不存在时先创建，保证首次发布也能直接把产物同步到仓库内固定位置

const existedUpdateAssetFileNames = await readdir(updateAssetsDir).catch(() => []) // 读取旧更新目录内容，便于在同步新产物前先清理掉上一版残留文件避免 latest.yml 指向旧包
await Promise.all(existedUpdateAssetFileNames.map(fileName => rm(path.join(updateAssetsDir, fileName), { force: true, recursive: true }))) // 同步前先清空旧产物，保证仓库里的 updates 目录始终只保留当前最新一版 Windows 更新文件

await Promise.all(releaseAssetFileNames.map(fileName => cp(path.join(distDir, fileName), path.join(updateAssetsDir, fileName)))) // 当前构建完成后的安装包和 latest.yml 全量复制进 updates 目录，让 Gitee raw 能直接作为 generic 更新源使用

if (releaseAssetFileNames.includes('beta.yml')) {
    await cp(path.join(distDir, 'beta.yml'), path.join(updateAssetsDir, 'latest.yml')) // 当前更新通道仍沿用 latest 地址，因此 beta 版本发布后额外把 beta.yml 复制成 latest.yml 兼容现有自动更新配置
} // beta 版本额外补一份 latest.yml，避免应用仍访问 latest 时因为只生成 beta.yml 导致更新元数据 404

const manifestFileNames = releaseAssetFileNames.filter(fileName => /latest\.yml$|beta\.yml$/i.test(fileName))
if (releaseAssetFileNames.includes('beta.yml') && !manifestFileNames.includes('latest.yml')) {
    manifestFileNames.push('latest.yml')
} // 当 beta.yml 被复制成 latest.yml 时，这里额外补进 latest 清单，确保两个通道文件都被统一改成 Release 附件直链

await Promise.all(manifestFileNames.map(fileName => rewriteUpdateManifestAssetUrl(path.join(updateAssetsDir, fileName)))) // 自动更新仍从 raw 读取 yml，但真正下载 exe 时统一跳转到 Release 资产地址，兼容现有 latest 通道并规避 raw 403

console.log('[release-assets] 已同步 Windows 发布产物到更新目录:', updateAssetsDir, '文件:', releaseAssetFileNames.join(', ')) // 同步完成后打印真实目录和文件名，便于你在 VSCode 控制台确认哪些产物会被提交到仓库供自动更新使用
