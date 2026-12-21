# ScreenLight —— 摄像头触发的全屏白光补光板

摄像头被调用时，把**所有显示器**变成一块白光，用摄像头录东西时当补光板 / 干净背景。Windows 小程序，零依赖、免安装。

- **只在摄像头被调用时亮** —— 启动只弹出设置界面，不亮白屏
- **手动启动，不写开机自启**
- 带**多分辨率图标**（嵌入 exe）+ **简易设置界面**
- 点「关闭白屏」（或右上角按钮 / Esc / 右键）后熄灭，**直到摄像头释放后再次被调用才重亮**

## 文件

| 文件 | 作用 |
| --- | --- |
| `ScreenLight.cs` | 全部源码（单文件，约 900 行，C# 5 语法） |
| `ScreenLight.ico` | 应用/托盘图标（6 档分辨率，编译时不嵌入会报错） |
| `BuildScreenLight.bat` | 一键编译出 `ScreenLight.exe`（用 Windows 自带 csc.exe） |
| `ScreenLight_README.md` | 本说明 |

编译得到 `ScreenLight.exe`（约 57 KB，图标已内嵌），双击运行。

## 设置界面

启动即显示，包含：

| 项 | 说明 |
| --- | --- |
| 启用摄像头检测 | 总开关；关掉则不亮、不检测 |
| 屏蔽 EasiCamera | 勾选后 EasiCamera 用摄像头**不亮**，其它程序照常触发 |
| 亮度 | 25–100%，即时生效 |
| 色温 | -100（偏冷）~ +100（偏暖），即时生效 |
| 检测间隔 | 300–10000 ms，默认 1200 |
| 状态 / 日志 | 显示摄像头是否在使用、触发记录 |
| 立即点亮 / 关闭白屏 | 手动控制（验证效果用） |

配置自动存 `HKCU\Software\ScreenLight`，下次启动自动恢复。关掉设置窗口只是隐藏到托盘，程序继续检测。

## 触发规则（重点）

```
摄像头 未使用 → 正在使用    ⇒ 白屏亮起
白屏亮着 → 点「关闭白屏」   ⇒ 熄灭，并保持熄灭
摄像头 用完 → 再次被调用    ⇒ 再次亮起
```

同一轮摄像头使用期间，关掉后不会再自己弹出来。

## 白屏上的操作

| 操作 | 效果 |
| --- | --- |
| 右上角「关闭白屏」/ `Esc` / 鼠标右键 | 熄灭（抑制到摄像头下一轮调用） |
| 鼠标滚轮 | 亮度 25%–100% |
| `Ctrl` + 鼠标滚轮 | 色温偏冷 ↔ 偏暖 |

托盘：双击开设置界面；右键「设置 / 点亮·关闭白屏 / 退出」。

## 命令行参数

```
ScreenLight.exe /b:80 /w:20 /poll:800 /blockeasi
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `/b:N` | 100 | 初始亮度 25–100 |
| `/w:N` | 0 | 初始色温 -100~+100 |
| `/poll:N` | 1200 | 检测间隔毫秒（最小 300） |
| `/blockeasi` | 关 | 屏蔽 EasiCamera（它调摄像头不亮，其它程序照常） |

命令行只覆盖本次运行，不写入注册表。

## 摄像头检测原理

读系统摄像头使用记录（与 Guard_Light 同一套）：

```
HKCU / HKLM
  \Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\webcam
```

判定“正在使用”覆盖三种情况：
- `LastUsedTimeStop = 0`（标准约定）
- `LastUsedTimeStop = -1`（Win11 上部分程序）
- `LastUsedTimeStart > LastUsedTimeStop`（刚开始用、还没写停止时间）

并兼容 `REG_QWORD` / `REG_DWORD` / `REG_BINARY`。

## 关于 EasiCamera

用 `/blockeasi` 或设置界面勾选后，程序**忽略 EasiCamera 的摄像头调用**（其它程序照常触发）。白屏只是覆盖屏幕内容 —— **不阻止摄像头工作、不修改 EasiCamera 数据**。真正禁用摄像头是另一回事，这个程序做不到；在被管理的设备上绕过监控有法律风险。

## 其他细节

- **多屏**：每个显示器一个全屏置顶窗口，插拔显示器自动重排
- **防息屏**：仅白屏亮起时阻止显示器休眠，熄灭/退出即恢复
- **DPI 感知**：按系统缩放手动缩放像素，高分屏不变形
- **异常**：写 `%TEMP%\ScreenLight_error.log`，不弹框

## 编译

Windows 上双击 `BuildScreenLight.bat`：

```
[1/4] locate csc.exe
[2/4] check icon
[3/4] stop a running instance
[4/4] compiling (1-3 seconds)
[OK] built: ...\ScreenLight.exe
      57856 bytes
```

缺 `ScreenLight.ico` 会直接报错（防止编出没图标的 exe）。编译日志写 `build.log`；远程/自动化加 `/nopause`。

## 状态

源码用 Mono 6.12 编译验证：`-langversion:5 -warn:4`，0 错误 0 警告，图标资源嵌入成功。
**未在 Windows 上实机运行** —— 虚拟机已卸载。编译后在 Windows 上先点「立即点亮」验证白屏，再开摄像头验证自动触发。


---

## 更新记录（2026-12-21 v1.2）

### 修"一直提示调用中"
`CameraInUse` 原顺序先判 `IsZero(Stop)`，把注册表里 `Start=0/Stop=0` 的**初始化记录**误判成"正在使用"——
这类记录长期存在，状态栏就一直显示"正在使用"。改为**先判 `Start<=0`（从未使用）**再判 Stop。

触发也从"有无边沿"改成 Guard_Light 1.9.0 的**差集触发**：只有"新出现的程序"才算一次调用。
否则某个记录卡在使用中时，真正的调用再也不会被当作"新一轮"，白屏永不亮。

### EasiCamera 开关方向
v1.1 是"只响应 EasiCamera"（白名单），v1.2 改为**"屏蔽 EasiCamera"（黑名单）**：
默认响应所有程序；勾选后只有 EasiCamera 被忽略。配置键 `EasiOnly` → `BlockEasi`。
