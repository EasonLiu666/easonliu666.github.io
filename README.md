# easonliu666.github.io —— Windows 工具下载站（GitHub Pages 镜像）

`https://easonliu666.github.io/tools/` —— 与 WorkBuddy 应用（`https://pptx-video-extractor.app.workbuddy.host/?sharecode=JFA7DF6NF6`）**布局 100% 一致**的下载站镜像。

## 内容

三个 bundle：PPTX 视频提取器 / Guard_Light / ScreenLight。30 个文件，1.1 MB。

## 维护方式（重要）

**不要手动改 `tools/` 里的文件**——它是自动生成的镜像。

源：`/Users/eason/WorkBuddy/2026-09-30-21-29-18/build_share.py`
源目录：`2026-09-25-11-13-25/PPTXVideoExtractor`、`2026-09-12-18-14-24/guard_light`、`2026-09-12-18-14-24/screen_light`

重建（macOS，需 `-S` 绕开 WorkBuddy 的 Python shim）：

```bash
cd /Users/eason/WorkBuddy/2026-09-30-21-29-18
/Users/eason/.workbuddy/binaries/python/versions/3.13.12/bin/python3 -S build_share.py
```

该脚本一次生成两处：
- WorkBuddy 应用：`pptx-extractor-share/`（由「上传」自动化发布）
- 本仓库：`tools/`（本目录）

`tools/index.html` 与 WorkBuddy 版唯一差异：非 `workbuddy.host` 域时跳过云端下载统计（避免跨域 CORS 报错），下载功能完全一致。

## 发布到 GitHub Pages

本环境 GitHub 被墙（github.com / api.github.com 均不可达），推送需在有网络的机器上执行：

```bash
cd /Users/eason/WorkBuddy/easonliu666.github.io
git add -A
git commit -m "tools: sync download site"
git remote add origin https://github.com/easonliu666/easonliu666.github.io.git  # 首次
git push -u origin main
```

仓库设置 → Pages → Source 选 `main` / root，访问 `https://easonliu666.github.io/tools/`。

`tools/.nojekyll` 已生成，禁用 Jekyll 处理。

## /videos —— 2027 元旦联欢会直播回放

`https://easonliu666.github.io/videos/` —— 飞杨八班 2027 元旦联欢会直播回放页面（在线预览 / 自定义起止时间剪取片段 / 15 段原画截片下载 / 48 张截图 + ZIP）。

- 页面与截图、30 秒速览、`shots.zip` 在 `videos/`；**原画视频（1080p/30fps/3 Mbps，3.38 GB）不在仓库里**（Pages 单站上限 1 GB），放在 GitHub Releases：tag `videos-2027` 的 `part-00.mp4` … `part-14.mp4`（OBS 本地录像 stream-copy 无损转封装 + 关键帧切段）
- **自定义片段（浏览器内现剪）**：母带按关键帧无损再切成 144 个约 1 分钟的小段 `c000.mp4` … `c143.mp4`（3.38 GB），放在 Release `clips-2027`；页面 `videos/trim.js` 在浏览器里用 ffmpeg.wasm（单线程 core 0.12.10，@ffmpeg/ffmpeg 0.12.15 的 worker 源码已内嵌进 trim.js，用 blob URL 起 Worker；`videos/ffmpeg/` 只放 ffmpeg-core.js/.wasm 作兜底，引擎资源优先从 npmmirror 拉，国内快）拉取覆盖区间的小段（经 gh-proxy.com / ghproxy.cfd 等带 CORS 的 GitHub 中转，Release 资产本身无 CORS 头）→ concat 解复用器 `inpoint/outpoint` + `-c copy` 无损剪出 `out.mp4`（不重编码，起点按关键帧对齐、最多提前约 8 秒）→ Blob 下载。最长 5 分钟，会话内缓存最近 3 个小段；下载 60 秒无新数据自动换通道重试
- `videos/manifest.json` 记录 15 段起止时间/大小、48 张截图时间点、`customClip.chunks`（144 个小段起止/大小）
- 重新生成页面：`/tmp/videos_build/build_page3.py`（不保留，长期以 `videos/index.html` 为准）
