# 书签备份到 GitHub（Chrome 扩展）

一键把 Chrome 书签备份到指定 GitHub 仓库，自动生成可通过 GitHub Pages 访问的可搜索书签页。

## 安装

1. 从 [Releases](https://github.com/AdrianAndroid/bookmark-backup-extension/releases) 下载最新 `bookmark-backup-extension-vX.Y.Z.zip` 并解压
2. 打开 `chrome://extensions`，右上角开启「开发者模式」
3. 点击「加载已打包的扩展程序」，选择解压出来的 `bookmark-backup-extension` 文件夹

也可以直接 `git clone` 本仓库后加载仓库目录。

## 配置（一次性）

1. 生成 GitHub Token：Settings → Developer settings → Personal access tokens (classic) → Generate new token，勾选 `repo` 权限
2. 点击插件图标 → 设置，粘贴 Token、填写备份仓库名（须为已存在的公开或私有仓库，插件不自动建仓），保存并验证
3. 点「立即备份」即可；可选开启每天自动备份

## 功能

- 备份书签到指定仓库（仅写入 `bookmarks.json` / `archive.json` / `index.html` / `README.md`）
- 累积档案：按 URL 去重合并全部历史书签，删除的书签永久保留并标记「已删除」
- 在线书签页（GitHub Pages）：搜索全部历史、按「当前 / 历史」筛选
- 书签无变化时不产生新提交（指纹比对）
- 大档案超过 1MB 自动切换 Git Data API 提交
- 支持私有仓库：备份正常，免费账号无法为私有仓库开启 Pages 时如实提示
- 提交冲突（并发 / 接口缓存窗口）自动重试，兜底 force 推送

## 本地开发

```bash
node test/build-test.mjs   # 生成器测试
node test/github-test.mjs  # GitHub API 全流程 mock 测试
```
