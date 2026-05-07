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
  [v0.1-beta.1](https://gitee.com/twilight-and-morning-mist/corner-todo/releases/tag/v0.1-beta.1)
- exe 直链下载：
  [CornerTODO-Setup-0.1.0-beta.1.exe](https://gitee.com/twilight-and-morning-mist/corner-todo/releases/download/v0.1-beta.1/CornerTODO-Setup-0.1.0-beta.1.exe)

## 使用说明

- 安装后首次启动会在本地创建默认数据目录
- 更新应用不会清空 `userData` 或你自定义的任务目录
- 如果你启用了 Git 数据同步，后续任务数据改动会自动 push 到远程仓库

## 开发命令

```bash
npm install
npm run dev
npm run release:win
```

## 仓库地址

- Gitee: [https://gitee.com/twilight-and-morning-mist/corner-todo](https://gitee.com/twilight-and-morning-mist/corner-todo)
