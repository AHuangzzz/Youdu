# 有度 · 每日计划（PWA 网页版）

这是从你的「有度」APK 转换而来的纯静态网页应用（PWA）。

## 隐私与数据说明

- **GitHub 上只存放空白的网页代码文件，不包含你的任何个人记录或密钥。**
- 你的随手记、任务计划、花费、每日总结、戒烟记录以及 DeepSeek API Key **全部仅保存在你手机浏览器的本地存储（`localStorage`）中**，不会上传到 GitHub 或任何第三方服务器。
- 使用 AI 功能时，浏览器会直接请求官方接口 `https://api.deepseek.com/chat/completions`。
- 为避免清理浏览器缓存导致丢失数据，建议定期在「设置 → 数据带得走」中使用 **导出完整备份（JSON）** 保存副本。

## 目录文件说明

- `index.html`：主页面、样式与核心应用逻辑
- `web-bridges.js`：浏览器版适配层（DeepSeek 直连、拉起手机邮箱备份、完整 JSON 导出/导入、离线缓存注册）
- `ai-prompts.json`：AI 功能系统提示词
- `manifest.json`：PWA 桌面安装配置（图标、全屏模式、主题色）
- `sw.js`：离线缓存 Service Worker（断网也能打开记录）
- `icon.svg` / `icon-192.png` / `icon-512.png`：桌面应用图标
- `.nojekyll`：让 GitHub Pages 直接按静态文件托管

---

## 第一步：把这些文件放上 GitHub 并开启网页访问

### 方法 A：纯网页上传（最简单，适合零基础）

1. 登录 [GitHub](https://github.com)（没有账号先免费注册一个）。
2. 点击右上角 **`+`** → **`New repository`**，创建一个新仓库：
   - **Repository name** 填：`youdu`（或你喜欢的英文名）
   - 保持 **Public**（免费账号使用 GitHub Pages 需要公开仓库；记住：仓库里只有空白代码，没有你的个人数据）
   - 点击 **Create repository**
3. 在新仓库页面点击 **uploading an existing file**（或点击 **Add file → Upload files**）。
4. 打开电脑上的 `youdu-web` 文件夹，**全选里面的所有文件**（注意包含 `.nojekyll`），拖进上传框。
5. 等文件全部传完后，点击页面下方绿色的 **Commit changes**。
6. 开启 GitHub Pages：
   - 点击仓库顶部的 **Settings**
   - 左侧栏找到 **Pages**
   - 在 **Build and deployment → Source** 下选 **Deploy from a branch**
   - **Branch** 选 **`main`**，文件夹保持 **`/ (root)`**，点 **Save**
7. 等待 1–2 分钟后刷新该 Pages 页面，顶部会出现你的专属网址，格式为：
   `https://你的用户名.github.io/youdu/`

### 方法 B：用 Git 命令行上传（顺便练习 Git）

在 `youdu-web` 文件夹打开终端，依次执行（把地址换成你自己的仓库地址）：

```bash
git init
git add .
git commit -m "init youdu pwa"
git branch -M main
git remote add origin https://github.com/你的用户名/youdu.git
git push -u origin main
```

之后同样按方法 A 第 6 步在仓库 **Settings → Pages** 中启用 `main` 分支即可。

---

## 第二步：在三星 S23+ 上安装到手机桌面

1. 用手机上的 **三星浏览器**（或 Chrome）打开你的 GitHub Pages 网址：`https://你的用户名.github.io/youdu/`
2. 点浏览器菜单 → **添加页面至 → 主屏幕**（Chrome 中是 **添加到主屏幕 / 安装应用**）。
3. 桌面就会出现独立的 **「有度」** 图标，点开即全屏运行，而且支持离线打开。
4. 先确认原有记录已从旧版 APK 导出备份后，把手机上那两个旧版 APK 卸载掉——之后手机就**不会再有任何智能管理器风险提示或付款弹窗**了。

---

## 第三步：配置 GitHub 私密 Gist 一键云端覆盖备份

配置后，手机上**不会生成一堆本地备份文件**；每次点击备份都会直接覆盖你 GitHub 账号下同一个私密 Gist（`youdu-backup.json`，只有你登录自己账号可见），而且 GitHub 会自动保留历史版本，换手机也能一键拉回全部记录。

1. 在 GitHub 生成一个**仅能读写 Gist 的 Token**：
   - 点 GitHub 右上角头像 → **Settings** → 左侧最下方 **Developer settings**
   - 展开 **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
   - **Token name** 填：`youdu-backup`
   - **Expiration** 选一个有效期（比如 `90 days` 或 `Custom` 设更长；过期后重新生成填一下即可）
   - 下方 **Permissions** → 点开 **Account permissions** → 找到 **Gists**，改为 **Read and write**
   - 拉到最底部点 **Generate token**，立刻复制生成的 `github_pat_...` 字符串
   - *（如果用 Classic token：点 Tokens (classic) → Generate new token (classic) → 只勾选 `gist` 一项即可）*
2. 打开「有度」→ 底部 **设置** → **GitHub 设置**：
   - 把刚复制的 Token 粘贴进去，**Gist ID 留空**，点 **保存设置**。
3. 以后怎么用：
   - **平时备份**：在「随手记」右上角点 **一键云备份**，或在 **设置** 里点 **一键备份到 GitHub（覆盖旧备份）**，每次都会覆盖同一份云端文件。
   - **查看历史版本**：登录 `https://gist.github.com` 就能看到你自己的私密 `youdu-backup.json` 及每次覆盖记录。
   - **换机恢复**：在新手机打开网页，填入同一个 Token，点 **从云端恢复** 即可。

---

## 如何把更新同步到你的 GitHub 仓库

以后修改了 `youdu-web` 里的文件，只需把改动的文件覆盖传到 GitHub：
- **网页端**：打开你的 GitHub 仓库 → **Add file → Upload files** → 把更新过的文件（如 `index.html`、`web-bridges.js`、`sw.js`、`README.md`）拖进去覆盖 → **Commit changes**。
- **命令行**：`git add . && git commit -m "add gist backup" && git push`。
- 等约 1 分钟 GitHub Pages 部署完成后，在手机上关闭再重新打开「有度」PWA，即可自动更新。
