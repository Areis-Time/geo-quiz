# 地理小博士题库 · iOS PWA

这是“地理小博士题库”的 iOS/PWA 版本。题库、图片、校准数据全部内置，不需要后端，也不申请联网权限；首次在线加载后由 Service Worker 缓存到手机本地，之后可离线使用。

## 部署到 GitHub Pages

1. 在 GitHub 打开仓库 `Areis-Time/geo-quiz`。
2. 点 `Settings` → `Pages`。
3. Source 选择 `Deploy from a branch`。
4. Branch 选择 `main`，目录选择 `/ (root)`，点 `Save`。
5. 等 1–3 分钟，访问：

   `https://areis-time.github.io/geo-quiz/`

## iPhone 安装

1. 用 iPhone 的 **Safari** 打开上面的网址。
2. 点地址栏旁的分享按钮。
3. 选择 **添加到主屏幕**。
4. 从桌面图标打开一次，保持联网，等右上角从“缓存中”变成“离线可用”。
5. 之后断网可以搜索题目、看答案和原卷图片。

在微信/QQ 里直接打开时，先点右上角 `…` → `在 Safari 中打开`。

## 注意

- 首次打开需要联网下载约 32 MB 题库和图片，Service Worker 安装完成后才能完整离线。
- iPhone 如果长期不用这个网站，Safari 可能清理缓存；联网重新打开一次即可恢复。
- 这个仓库和 Pages 站点都是公开的；已在页面加了 `noindex` 和 `robots.txt`，但拿到链接的人仍可访问。
- 不要改动 `assets/` 目录名和文件路径，否则题库里的图片会找不到。
