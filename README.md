# VS Code Scrcpy Enhanced

在 VS Code 中直接镜像 Android 设备屏幕，内置触控操作、文件管理、ADB Shell、自定义命令和 Logcat 工具。

> 本项目是基于 [Aradhya1905/vscode-scrcpy](https://github.com/Aradhya1905/vscode-scrcpy) 的增强 fork。扩展 ID 为 `scrcpy-fork.vscode-scrcpy-enhanced`，命令前缀为 `scrcpyEnhanced.*`，侧边栏为 `Android Screen Mirror (Enhanced)`，可以与原插件同时安装并在 VS Code 中区分。下方截图来自上游项目。

![VS Code Scrcpy Enhanced - 屏幕镜像](https://raw.githubusercontent.com/Aradhya1905/vscode-scrcpy/main/images/hero-screenshot.jpg)

---

## 截图

<p align="center">
  <img src="https://raw.githubusercontent.com/Aradhya1905/vscode-scrcpy/main/images/screen-mirror.jpg" alt="屏幕镜像" />
  <br />
  <b>屏幕镜像</b>
  <br />
  <sub>实时设备画面与触控操作</sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Aradhya1905/vscode-scrcpy/main/images/MoreOptions.jpg" alt="更多选项" />
  <br />
  <b>APK 安装器、ADB Logcat 与 Shell</b>
  <br />
  <sub>拖放安装 APK，查看 ADB 日志。</sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Aradhya1905/vscode-scrcpy/main/images/device-controls.jpg" alt="设备控制" />
  <br />
  <b>设备控制</b>
  <br />
  <sub>导航、音量与快捷操作</sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Aradhya1905/vscode-scrcpy/main/images/settings.jpg" alt="设置" />
  <br />
  <b>设置</b>
  <br />
  <sub>配置画质、帧率和码率</sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Aradhya1905/vscode-scrcpy/main/images/file-manager.jpg" alt="文件管理器" />
  <br />
  <b>文件管理器</b>
  <br />
  <sub>浏览和管理设备文件</sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Aradhya1905/vscode-scrcpy/main/images/adb-shell.jpg" alt="ADB Shell 与命令" />
  <br />
  <b>ADB Shell 与自定义命令</b>
  <br />
  <sub>运行命令、编辑 JSONC 指令并实时查看输出</sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Aradhya1905/vscode-scrcpy/main/images/logcat.jpg" alt="Logcat 查看器" />
  <br />
  <b>Logcat 查看器</b>
  <br />
  <sub>按包名和日志级别过滤</sub>
</p>

---

## 功能特性

### 实时屏幕镜像

在 VS Code 侧边栏或浮动面板中直接镜像 Android 设备屏幕，一边写代码一边实时查看应用渲染效果。

- H.264 视频流
- 帧率可自定义（1–240 FPS，受设备上限限制），分辨率和码率可调
- 支持鼠标触控操作设备
- WebGL 硬件加速渲染
- **多显示屏镜像**：自动检测已连接显示器，可同时镜像多个屏幕，并支持自适应网格布局和拆分方向
- 镜像窗口可移动到独立 VS Code 窗口；右键视频画面可向当前聚焦显示屏发送返回键
- 导航、电源和屏幕电源命令会跟随当前激活的显示屏
- **悬浮时钟**：可从「更多选项」开启，在投屏画面上显示一个可拖动的时钟
- 点击「设置」或「更多选项」面板外的空白区域即可关闭面板

### 悬浮时钟

开关位于镜像工具栏的 **更多选项** 中。开启后，投屏画面上会出现一个悬浮时钟；设置会随镜像状态一起保存，包括位置、字体大小和背景透明度。

- 时间默认显示到秒，可关闭秒数只显示“时:分”
- 日期默认关闭，可在「更多选项」中开启，日期显示在时间上方
- 字体大小可调，范围 12–48 px
- 背景透明度可调，范围 10%–100%
- 只有按住悬浮窗上的**拖动按钮**才能移动它；其他位置不会触发拖动
- 点击**关闭按钮**会立即关闭悬浮时钟，同时把“更多选项”中的开关切回关闭状态
- 位置会根据投屏区域大小自动约束，拖动后下次打开仍保持原来的位置

### 设备控制面板

- **导航按键**：Home、返回、最近任务
- **音量控制**：音量加、音量减
- **屏幕控制**：锁屏、开关屏幕
- **快捷操作**：启动相机、截图
- **开发者选项**：显示触摸点、显示布局边界

### 文件管理器

以类似 Windows 资源管理器的方式浏览并管理设备文件系统：

- **文件树侧栏**：默认只显示“根目录（/）”和“内部存储（/sdcard）”两个折叠节点，展开时才加载子目录；当前路径在列表中高亮，但不会自动展开或改变树的折叠状态
- **可调整分栏**：文件树与文件列表之间可拖动调整宽度，双击分隔条恢复默认，方向键可微调；宽度会持久保存
- **会话记忆**：切换编辑器标签或关闭后重新打开，都会恢复上次浏览的设备、路径、文件树展开状态、排序方式和前进/后退历史，不再回到 `/sdcard`
- **可编辑地址栏**：支持后退、前进、上一级和复制路径，按 Enter 直接跳转到输入路径
- **详细列表**：名称优先显示，其次为修改时间和大小，可按名称、修改时间、大小排序，文件夹始终排在前面；列表变窄时自动隐藏次要列
- **右键菜单**：文件和文件夹支持打开、复制路径、创建副本、重命名、导出和删除；也可用键盘菜单键或 `Shift+F10` 打开
- **重命名**：支持普通目录和 Root 目录；空名称、`.`、`..`、包含斜杠等非法名称会被拒绝，目标已存在时不会覆盖
- **Root 权限**：一键检测并启用 Root，兼容 toybox、Magisk 等不同 `su` 实现，可浏览、删除、导入导出仅 root 可访问的目录
- **快速导入 / 导出**：点击「导入」打开快速传输面板，直接粘贴本地路径与设备路径即可导入或导出，无需逐层选择；支持 Windows/POSIX 路径、带引号的路径和 `file://` URI，每行一个可批量处理
- **传输时重命名**：设备目标以 `/` 结尾表示导入到文件夹；不带 `/` 时该路径作为新的文件名，例如本地 `C:\Pictures\photo.jpg` + 目标 `/sdcard/renamed.jpg` 会直接推送为 `renamed.jpg`（单文件/文件夹）
- **路径自动清理**：自动移除从聊天、日志或浏览器复制路径时夹带的不可见方向控制字符（如 `U+202A`），避免“本地路径不存在”的误报
- **中文路径兼容**：自动规避 Windows 版 adb 在非 ASCII 本地路径下截断远端文件名、以及导出目录时报 `Illegal byte sequence` 的问题；目录使用逐文件安全传输
- **导入与导出**：支持文件或整个文件夹；root 目录会先暂存到 fork 专属的 `/data/local/tmp` 路径再传输；传输超过 10 分钟会明确超时，避免界面一直停留在“正在导入/导出”
- **创建副本**：文件和文件夹可原地复制，自动生成带“副本”后缀且不重名的名称
- **安全保护**：禁止删除或重命名 `/`、`/sdcard`、`/storage` 等系统根路径
- 导出目录时若部分文件无权限读取，会保留已复制的文件并给出提示，而不是整体失败

### ADB Shell 与自定义命令

执行命令并查看输出：

- **两种执行方式**：普通 `adb shell` 命令，以及“在 adb shell 内运行”模式。后者把命令文本写入一次性 `adb -s <device> shell -t` 进程的标准输入，避免 Windows cmd / PowerShell 改写引号、重定向和转义字符
- **命令历史**：跨会话保留
- **实时输出与手动停止**：长时间运行的命令（例如 `logcat`、`top`）会持续刷新 stdout/stderr；点击“停止”会通过 PTY 发送 Ctrl-C 并立即结束，不再等待设备进程退出，随后强制终止 adb 客户端作为兜底。实时输出按增量限速转发，避免高日志量阻塞按钮；停止前已捕获的全部输出会保留，结果标记为“已停止”，退出码为 `130`
- **一键复制输出**：正常成功时只复制标准输出；出现 stderr、非零退出码或命令被停止时，复制命令行、退出码/耗时、stdout 和 stderr 的完整内容。空 stderr 会自动隐藏，只有 stdout 时输出区自动铺满
- **自定义命令搜索**：搜索框和匹配项使用独立的琥珀色样式；按 Enter 会按顺序循环切换匹配项并自动滚动到对应命令
- **交互终端**：顶部“终端”按钮会在编辑器区域打开系统默认终端，并通过 `ANDROID_SERIAL` 绑定当前设备，PowerShell、cmd、Git Bash、zsh、bash 下 `adb` 命令都会作用于该设备，无需进入 `adb shell`
- **自定义命令**：原快捷指令已迁移为可编辑的 JSONC 命令，支持分类、导入导出、`{{变量}}` 输入提示、数组 argv + 设备端 POSIX 转义
- **历史记录与命令建议**：Shell 输入框支持上下键浏览历史，并按前缀给出命令建议

详细配置见下方 [自定义 Shell 命令](#自定义-shell-命令)。

### Logcat 查看器

通过独立的 ADB Logcat 工具监控日志（Shell 页面已移除 Logcat 流，避免高日志量导致页面卡住）：

- **包名/进程过滤**：可选择已安装应用或当前运行的系统进程（如 `system_server`、`com.android.systemui`）
- **级别过滤**：Verbose、Debug、Info、Warning、Error、Fatal，默认显示全部级别
- **崩溃检测**：自动分组并高亮堆栈
- **多缓冲区**：默认同时读取 Main、System、Crash（与 Android Studio 默认一致），系统应用/服务日志不再缺失
- 高频日志采用批处理与节流，并带有独立的上限缓冲和匹配计数
- 支持原始日志开关，可查看未经格式化的 adb 原始行
- 自动滚动由状态栏按钮单独控制，手动滚动不会被日志突发悄悄关闭

### 应用管理

- 查看已安装的第三方应用包
- 快速访问最近运行的应用

### APK 安装

- 拖放安装 APK
- 支持拆分 APK
- 显示安装进度
- 可选安装参数：`-r`、`-d`、`-t`、`-g`，默认全部勾选；只会传递实际勾选的开关

### 设备信息

- 电池电量和充电状态
- 网络连接类型和信号强度
- 存储空间使用情况
- 设备型号和 Android 版本

### 界面语言

界面跟随 `vscode.env.language`：`zh-*` 使用简体中文，其他语言使用英文。主机端字符串使用 `vscode.l10n.t()`，Webview 使用内置 i18n 模块。

---

## 自定义 Shell 命令

自定义命令保存在 JSONC 文件中。**第一次打开 ADB Shell 页面时**，扩展会把原有快捷指令写入该文件作为初始命令。

### 文件位置

- 打开了工作区文件夹：

    ```text
    <工作区根目录>\.vscode\scrcpy-enhanced-shell-commands.jsonc
    ```

- 没有打开工作区文件夹：

    ```text
    <VS Code 用户目录>\globalStorage\<publisher.extension>\scrcpy-enhanced-shell-commands.jsonc
    ```

    例如 Windows 上的 VS Code 通常为：

    ```text
    %APPDATA%\Code\User\globalStorage\scrcpy-fork.vscode-scrcpy-enhanced\scrcpy-enhanced-shell-commands.jsonc
    ```

工作区文件是项目里的普通文件，**卸载插件不会删除它**。globalStorage 中的文件由 VS Code 按扩展隔离管理，卸载行为取决于 VS Code 版本；重要配置请使用页面上的 **导出** 按钮备份。

删除配置文件后，文件监听会触发重新加载，并再次把内置快捷指令写入文件；JSONC 格式错误时页面会显示错误，但不会覆盖你的文件。

### 命令结构

```jsonc
{
    "commands": [
        {
            "id": "get-prop",
            "label": "读取系统属性",
            "description": "查询指定的 Android 系统属性",
            "category": "示例",
            "command": ["getprop", "{{property}}"],
            "variables": [
                {
                    "name": "property",
                    "prompt": "请输入属性名",
                    "placeHolder": "ro.product.model",
                },
            ],
        },
    ],
}
```

| 字段          | 说明                                                             |
| ------------- | ---------------------------------------------------------------- |
| `id`          | 命令唯一标识；导入时按该字段合并                                 |
| `label`       | 按钮显示名称                                                     |
| `description` | 按钮提示文字                                                     |
| `category`    | 自由填写的分类名称，页面按该字段分组                             |
| `command`     | 字符串或字符串数组，详见下方说明                                 |
| `variables`   | 可选；为 `{{name}}` 变量配置输入框提示、占位符、默认值和密码模式 |

### 两种命令形式

**数组形式（默认推荐）**：每个元素是一个独立 argv 参数，会在设备端逐个做 POSIX 单引号转义，避免空格、引号在 Windows cmd / PowerShell 或设备 shell 中被重新解释。

```jsonc
"command": ["input", "text", "{{message}}"]
```

注意：`"input text"` 必须拆成 `"input"` 和 `"text"` 两个元素，否则设备会尝试执行一个名为 `input text` 的程序。

**字符串形式**：原样交给设备 shell，适用于 `|`、`&&`、`;` 等 shell 操作符。

```jsonc
"command": "adb shell dumpsys package com.example.app | grep version"
```

`adb -s <id> shell ...` 前缀写不写都行，扩展会自动剥离。Android 设备没有 Windows 的 `findstr`，请使用设备自带的 `grep`，例如：

```jsonc
"command": "getprop | grep -i ro.product"
```

字符串形式不会做 POSIX 转义，适合包名、属性名等不含空格和引号的值。

### 变量输入

命令中的 `{{name}}` 会在点击按钮后按**从左到右首次出现的顺序**依次弹出 VS Code 输入框。取消任意一个输入框会中止整条命令，不会执行。

每个变量可以在 `variables` 中配置：

- `prompt`：输入框上方的说明文字
- `placeHolder`：占位提示
- `defaultValue`：默认值
- `password`：是否作为密码输入

### 页面操作

Shell 页面提供以下配置按钮：

- **+ 新建**：追加一条命令模板并打开 JSONC 文件
- **编辑 JSONC**：打开配置文件
- **导入**：从另一个 JSONC 文件合并命令（按 `id` 覆盖或新增）
- **导出**：把当前命令保存到指定文件

---

## 环境要求

- **VS Code** 1.85.0 或更高版本
- **ADB**（Android Debug Bridge）已加入 `PATH`
- **Android 设备**，已开启 USB 调试并授予必要权限

---

## 安装

### 从源码安装

```bash
# 克隆本 fork（仓库地址以你的 fork 为准）
git clone <你的仓库地址>
cd vscode-scrcpy-enhanced

# 安装全部依赖（扩展和 webview-ui 是两个独立的 npm 根目录）
npm run install:all

# 编译扩展和 Webview
npm run compile

# 在 VS Code 中按 F5 启动扩展开发宿主
```

也可以直接安装发布包：

```powershell
code --install-extension "vscode-scrcpy-enhanced-1.5.1.vsix" --force
```

---

## 使用

1. 通过 USB（或 ADB 无线方式）**连接 Android 设备**
2. 在设备的开发者选项中**开启 USB 调试**
3. 设备弹出提示时**允许 USB 调试**（建议勾选“始终允许使用这台计算机进行调试”）
4. 点击 VS Code 活动栏中的 **Scrcpy 增强版** 图标（侧边栏标题为 **Android Screen Mirror (Enhanced)**）
5. 在下拉列表中**选择设备**
6. **开始镜像** —— 设备画面会出现在 VS Code 中

### 命令面板

打开命令面板（`Ctrl+Shift+P` / `Cmd+Shift+P`）并输入：

| 命令                                         | 说明                        |
| -------------------------------------------- | --------------------------- |
| `Scrcpy Enhanced: Start Screen Mirror`       | 开始屏幕镜像                |
| `Scrcpy Enhanced: Stop Screen Mirror`        | 停止镜像会话                |
| `Scrcpy Enhanced: Open File Manager`         | 浏览设备文件系统            |
| `Scrcpy Enhanced: Open ADB Shell`            | 打开 Shell 和自定义命令页面 |
| `Scrcpy Enhanced: Open Logcat`               | 打开 Logcat 查看器          |
| `Scrcpy Enhanced: Open Mirror in New Window` | 在独立窗口打开镜像          |

---

## 常见问题

| 现象                                      | 原因                                     | 处理                                                                                  |
| ----------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------- |
| `adb devices` 中设备显示为 `unauthorized` | 设备尚未接受此电脑的调试密钥             | 解锁设备，在“允许 USB 调试”提示上点击**允许**，并勾选“始终允许使用这台计算机进行调试” |
| 完全没有设备列表                          | USB 调试未开启、数据线只能充电或驱动异常 | 开启**USB 调试**，换一根数据线或接口并重新插拔                                        |
| 找不到 `adb`                              | Android platform-tools 未加入 `PATH`     | 安装 platform-tools，并确认新开的终端中能运行 `adb`                                   |
| 设备已列出但镜像始终不启动                | adb server 状态异常，或其他工具占用设备  | 执行 `adb kill-server && adb start-server`，并关闭其他占用设备的工具                  |
| 画面运行一段时间后断开                    | 设备休眠或被拔下                         | 唤醒设备并重新开始镜像；更多面板中的 **Stay awake** 可在充电时保持唤醒                |
| Shell 命令一直运行不结束                  | 命令本身是长期任务，如 `logcat`、`top`   | 点击运行按钮旁的**停止**按钮；已输出的内容会保留                                      |
| `input text` 自定义命令不生效             | 数组里把 `"input text"` 写成了单个元素   | 拆成 `"input"` 和 `"text"` 两个元素                                                   |

常用命令：

```bash
adb devices -l          # 查看 adb server 实际能识别的设备
adb kill-server         # 重启主机端 adb 守护进程
adb start-server
```

---

## 开发

```bash
# 安装依赖
npm run install:all

# 类型检查（仅检查扩展 src/）
npm run typecheck

# 编译 Webview（会同时做类型检查和 Vite 构建）
npm run compile:webview

# 编译扩展 + Webview
npm run compile

# 监听变更（扩展）
npm run watch

# 监听变更（Webview UI）
npm run watch:webview

# 编译并启动扩展开发宿主
npm run dev

# 启动并附加调试器到 9229 端口
npm run debug

# Lint
npm run lint

# 格式检查 / 格式化
npm run format:check
npm run format

# 完整发布构建：清理产物、类型检查、压缩打包、构建 Webview、生成 VSIX
npm run build
```

`npm run build` 打包时会保留前三个历史 VSIX 版本，更早的包会被清理；本次生成的 VSIX 额外保留。

`npm run dev` 和 `npm run debug` 默认使用 `code` 命令；如需使用 Cursor，可设置 `VSCODE_CLI=cursor`。`npm run debug` 的调试端口可用 `DEBUG_PORT` 覆盖。

目前没有测试脚本，也没有 CI 配置；提交前请手动运行类型检查、Lint 和格式检查。

### 项目结构

```text
vscode-scrcpy-enhanced/
├── src/                       # 扩展源码
│   ├── extension.ts           # 扩展入口
│   ├── services/              # ADB、Scrcpy、设备管理和 Shell 命令配置服务
│   ├── panels/                # Shell、Logcat、文件管理等 Webview 面板
│   └── views/                 # 侧边栏视图
├── webview-ui/                # React Webview UI（独立 npm 根目录）
│   └── src/
│       ├── apps/              # 主要应用页面
│       ├── components/        # 可复用组件
│       ├── hooks/             # React hooks
│       ├── i18n/              # Webview 本地化
│       └── styles/            # 样式
├── media/build/               # Webview 构建产物
└── dist/extension.js          # 实际发布的扩展入口（由 esbuild 生成）
```

根目录 `tsconfig.json` 的 `out/` 目录不是发布产物；发布入口是 `dist/extension.js`。

---

## 技术栈

- **扩展**：TypeScript、VS Code Extension API
- **UI**：React 18、Vite、Lucide Icons
- **ADB 集成**：[@yume-chan/adb](https://github.com/yume-chan/ya-webadb)
- **Scrcpy 协议**：[@yume-chan/scrcpy](https://github.com/yume-chan/ya-webadb)
- **视频解码**：H.264、WebGL Canvas

---

## 致谢

- [Scrcpy](https://github.com/Genymobile/scrcpy) —— 让这一切成为可能的出色工具
- [@yume-chan](https://github.com/yume-chan/ya-webadb) —— ADB 与 Scrcpy 协议的 TypeScript 实现，使原生 Android 屏幕镜像得以直接进入 VS Code

---

## 许可证

MIT

---

## 贡献

欢迎贡献！你可以：

- 报告问题
- 提出功能建议
- 提交 Pull Request
