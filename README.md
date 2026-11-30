# System Informer Modern

[System Informer](https://github.com/winsiderss/systeminformer)(前 Process Hacker)的现代化前端:
**引擎不动,界面重写**。数据采集仍然由 System Informer 自己的 C 引擎(phlib)完成,界面换成一个
Tauri + Web 应用,并原生支持中文和英文。

| 概览(浅色) | 概览(深色) |
| --- | --- |
| ![overview-light](docs/screenshots/overview-light.png) | ![overview-dark](docs/screenshots/overview-dark.png) |

| 进程 | 服务 | 网络 |
| --- | --- | --- |
| ![processes](docs/screenshots/processes.png) | ![services](docs/screenshots/services.png) | ![network](docs/screenshots/network.png) |

截图来自界面的演示模式(模拟数据),所以不含任何真实机器上的信息。

## 为什么这样做

完整移植 System Informer 到另一门语言并不划算:它的价值在于十几年积累的 Windows 内部知识
(phnt 头文件、NT API 的各种版本差异、内核驱动),而不是 UI 框架。所以这里采取的做法是:

- **保留引擎**:`engine/` 是一个很薄的 C DLL(`si_engine.dll`),直接链接上游的 phlib 静态库,
  把枚举和操作封装成一个小而稳定的 C ABI,输出 JSON。上游代码零修改,以 git submodule 引入,
  可以随时跟进上游。
- **重写界面**:`src-tauri/`(Rust,Tauri 2)负责加载 DLL、暴露命令;`ui/`(React + TypeScript)
  负责所有界面。界面想怎么改都不会碰引擎。

## 功能

- **概览**:CPU / 内存 / 运行时间 / 进程数,一分钟历史的 CPU、内存、磁盘活动曲线,每个逻辑
  处理器的占用,CPU 与内存占用最高的进程。
- **进程**:全部进程的实时列表(CPU、内存、I/O 速率),搜索、排序、右键菜单;详情面板里有
  路径、命令行、文件版本、用户与完整性级别、线程、模块。操作:结束进程 / 进程树、挂起、恢复、
  优先级。
- **服务**:服务和驱动程序列表,启动类型、登录身份、依赖关系;启动、停止、重启、暂停、继续、删除。
- **网络**:TCP / UDP(IPv4 / IPv6)端点及归属进程,关闭 TCP 连接。
- **界面**:深色 / 浅色 / 跟随系统,Windows 11 Mica 背景(Windows 10 退回 Acrylic),中文 / English,
  0.5 ~ 5 秒刷新间隔。所有破坏性操作都有确认,失败原因用系统语言显示(例如"拒绝访问")。

实测(12 线程机器,约 350 个进程):进程快照 7~12 ms,系统概要 0.1 ms,网络 1 ms,服务 13 ms
(首次 170 ms,之后缓存)。

## 快速开始

### 只想使用

到 [Releases](https://github.com/BuFanJun-WF/systeminformer-modern/releases) 下载安装包。推荐
`System.Informer.Modern_0.1.0_x64-setup.exe`:安装界面为中文 / 英文,安装到当前用户,不需要管理员权限。
安装包没有数字签名,Windows 可能提示"已保护你的电脑",点"更多信息"再点"仍要运行"即可。要查看系统进程的
完整信息、结束其他用户的进程或控制服务,请以管理员身份运行(右键快捷方式 → 属性 → 高级)。

### 从源码构建

需要 64 位 Windows 10/11,以及:

- Visual Studio 2022 或更新版本,带"使用 C++ 的桌面开发"工作负载(自带 CMake 和 Ninja)
- Rust(MSVC 工具链)和 Node.js 20+
- WebView2 运行时(Windows 11 自带)

```bat
git clone --recursive https://github.com/BuFanJun-WF/systeminformer-modern.git
cd systeminformer-modern
npm install
npm --prefix ui install
npm run dev
```

`npm run dev` 会先检查引擎是否已编译,没有就自动调用 `scripts\build-engine.cmd`(首次约两分钟),
然后启动应用。要 **以管理员身份** 运行才能查看系统进程的完整信息、结束其他用户的进程和控制服务;
应用左下角有"以管理员身份重启"按钮。

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发模式(热更新) |
| `npm run build` | 发布构建,在 `src-tauri/target/release/bundle/` 生成安装包 |
| `npm run engine` | 只重新编译引擎 |
| `npm test` | Rust 测试(需要先编译引擎)和前端单元测试 |
| `npm run typecheck` | 前端类型检查 |
| `npm --prefix ui run dev` | 只在浏览器里启动界面(没有引擎时使用模拟数据) |

## 仓库结构

```
├── engine/                 C 引擎 → si_engine.dll
│   ├── include/si_engine.h 公共 C ABI(每个函数的契约都写在注释里)
│   ├── CMakeLists.txt      链接 phlib,输出 DLL
│   └── src/                进程 / 服务 / 网络 / 系统概要 / JSON 写入器
├── cmake/                  工具链(SI_SOURCE_DIR 可指向别处的 System Informer 源码)
├── src-tauri/              Rust + Tauri 2 外壳
│   ├── src/engine.rs       用 libloading 加载 DLL,类型化绑定,集成测试
│   ├── src/commands.rs     暴露给界面的 IPC 命令
│   └── src/platform.rs     Mica 背景、UAC 重启
├── ui/                     React 19 + TypeScript + Tailwind CSS 4
│   └── src/views/          概览 / 进程 / 服务 / 网络
├── scripts/                引擎构建脚本和开发辅助工具
└── third_party/systeminformer   上游源码(git submodule,未修改)
```

更多设计细节见 [docs/architecture.md](docs/architecture.md)。

## 跟进上游

`third_party/systeminformer` 是 [BuFanJun-WF/systeminformer](https://github.com/BuFanJun-WF/systeminformer)
(fork 自 [winsiderss/systeminformer](https://github.com/winsiderss/systeminformer))的 submodule。
更新到最新提交:

```bat
git -C third_party/systeminformer pull
git add third_party/systeminformer
npm run engine && npm test
```

引擎不修改上游源码,只通过 CMake 引用 `phlib`、`phnt`、`kphlib_um`、`thirdparty` 四个目标,并复用
上游的工具链文件。`cmake/SiPhlib.cmake` 里的 `si_add_library` 是上游 `cmake/commands.cmake` 的精简
副本,如果上游改了编译选项,需要同步一下。

## 现状与路线图

这是第一个可用版本,引擎只覆盖了 System Informer 功能的一小部分。计划中的方向:

- 句柄、模块、线程的全局视图;窗口列表
- 磁盘 / 网络活动、GPU、传感器等系统信息页
- 内核驱动(KSystemInformer)支持,以获得受保护进程的完整信息
- 服务与进程的搜索、列的显示 / 隐藏与宽度记忆
- 开机自启、托盘图标、系统托盘图表

## 许可证

MIT,见 [LICENSE](LICENSE)。`engine/` 链接的 System Informer(phlib)同样是 MIT 许可,
其版权归 Winsider Seminars & Solutions, Inc. 所有,见
`third_party/systeminformer/LICENSE.txt`。

---

### English

A modern front-end for [System Informer](https://github.com/winsiderss/systeminformer): the engine stays,
the UI is rewritten. `engine/` is a thin C DLL that links System Informer's own `phlib` and exposes it as
JSON over a small C ABI; `src-tauri/` (Rust, Tauri 2) loads it; `ui/` (React + TypeScript) draws it.
The upstream sources are a git submodule and are not modified. The UI is available in Chinese and English,
with dark and light themes and the Windows 11 Mica backdrop. See the table above for build commands;
run the app as administrator for full access.
