# CornerTODO

CornerTODO 是一个桌面待办应用，适合把每日任务、历史未完成任务、分组任务和计数类任务集中管理在本地，并支持把数据同步到 Git 仓库。

## 软件说明

- 支持每日任务记录与本地 JSON 持久化
- 支持历史未完成任务查看与移到今日
- 支持普通分组与计数分组
- 支持自定义任务存储位置
- 支持数据同步到 Git
- 支持 Windows 安装包自动更新

## 下载地址

- Release 页面：
  [v0.1-beta.3](https://gitee.com/twilight-and-morning-mist/corner-todo/releases/tag/v0.1-beta.3)
- exe 直链下载：
  [CornerTODO-Setup-0.1.0-beta.3.exe](https://gitee.com/twilight-and-morning-mist/corner-todo/releases/download/v0.1-beta.3/CornerTODO-Setup-0.1.0-beta.3.exe)

## 使用说明

- 安装后首次启动会在本地创建默认数据目录
- 更新应用不会清空 `userData` 或你自定义的任务目录
- 如果你启用了 Git 数据同步，后续任务数据改动会自动 push 到远程仓库
- 在应用的“新建任务”窗口底部点击“检查更新”后，会主动检查 Gitee `updates/win32/x64` 更新源
- 检测到新版本后会在应用内显示下载进度，下载完成后会自动安装并重启应用
- `npm run dev` 开发环境不支持 `electron-updater` 安装包更新，请使用 Windows 安装包验证完整更新链路

## 开发命令

```bash
npm install
npm run dev
npm run release:win
```

## 仓库地址

- Gitee: [https://gitee.com/twilight-and-morning-mist/corner-todo](https://gitee.com/twilight-and-morning-mist/corner-todo)

## 如何更新下一个版本
#### STEP1: 修改版本号

```cmd
npm version 0.1.0-beta.3 --no-git-tag-version
```

* 验证: 确认版本号已经同步到 package.json 和 package-lock.json 。

```cmd
Get-Content .\package.json | Select-String '"version"'
Get-Content .\package-lock.json | Select-String '"version"' 
```

#### STEP2: 删除 `release-dist`

> 需要把程序关了, 手动删除; 

```cmd
Remove-Item .\release-dist -Recurse -Force
```

#### STEP3: 重新生成dist

> 这里不要改脚本源码，直接临时覆盖环境变量即可。

```cmd
$env:GITEE_RELEASE_TAG="v0.1-beta.3"
npm run release:win
```

* 验证: 检查构建产物是否生成(看看版本号是不是新的)

```cmd
Get-ChildItem .\release-dist
Get-ChildItem .\updates\win32\x64
```

#### STEP4: 推送到远端

```cmd
git add package.json package-lock.json release-dist updates\win32\x64
git commit -m "feat: release 0.1.0-beta.3"
git push origin master
```

#### STEP5: 在gitee手动上传Releas

1. 记得把md文档改下