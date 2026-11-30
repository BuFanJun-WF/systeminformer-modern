# 架构

## 数据流

```
┌──────────────────── ui/ (WebView2) ────────────────────┐
│ React 视图 ── 每秒轮询 ──► api.ts ── invoke ──► Tauri IPC │
└───────────────────────────────┬───────────────────────────┘
                                │ 原始字节(JSON)
┌──────────────────── src-tauri/ (Rust) ───────────────────┐
│ commands.rs ── 阻塞线程池 ──► engine.rs(libloading 绑定)   │
└───────────────────────────────┬───────────────────────────┘
                                │ C ABI
┌──────────────────── engine/ (C, si_engine.dll) ──────────┐
│ JSON 写入器 ◄── 进程 / 服务 / 网络 / 系统概要             │
│                     │                                    │
│              phlib(上游静态库,未修改)                     │
└───────────────────────────────────────────────────────────┘
```

每一层只依赖下一层:界面只认 JSON 文档的形状,Rust 只认 `engine/include/si_engine.h`,
引擎只认 phlib。换掉任何一层都不影响其它两层。

## 引擎(engine/)

`si_engine.dll` 是一个纯 C 的 DLL,用上游自己的工具链编译(`cmake/toolchain/msvc-amd64.cmake`
复用 `third_party/systeminformer/cmake/toolchain/`),因此 phlib 的编译方式与 System Informer
本体完全一致。上游根目录的 CMake 会拉入整个应用并要求先编译一个 .NET 工具;引擎不需要这些,
`cmake/SiPhlib.cmake` 只添加 phlib 依赖的四个静态库目标,全部 `EXCLUDE_FROM_ALL`。

### 约定

- 返回 `char *` 的函数都返回一份调用方拥有的 UTF-8 JSON 文档,用 `sie_free()` 释放。
- 失败时仍然返回文档:`{"error":{"code":N,"message":"..."}}`。
- 返回 `int32_t` 的是操作函数,结果是 Win32 错误码,`0` 表示成功;`sie_status_message()`
  把错误码翻译成用户 Windows 显示语言的文字。
- 所有函数线程安全:内部用一把 SRW 锁串行化。

### 性能设计

- 进程快照只调用一次 `NtQuerySystemInformation(SystemProcessInformation)`,它已经包含所有
  经常变化的计数(CPU 时间、I/O、内存、线程和句柄数)。速率是与上一次快照的差值。
- 需要打开进程句柄、且很少变化的字段(映像路径、令牌用户、完整性、WoW64、保护级别)
  只在进程首次出现时读取,之后每 10 秒刷新一次。
- 服务的启动类型和可执行路径来自每个服务一次的 RPC,缓存 60 秒。
- SID → 用户名的 LSA 查找按 SID 缓存,引擎生命周期内只查一次。

### 两条来自实际 bug 的规则

1. **共享状态只能在锁内读取。** C 的局部变量初始化发生在函数入口,也就是 `SIE_ENTER()`
   之前。曾经 `previous = SieRecords` 写在声明处,并发调用者拿到锁时用的是过期快照。
   所有对静态状态的读取都必须在加锁之后。
2. **操作函数不持有锁。** 锁只保护引擎自己的状态(记录数组、缓存)。结束进程、控制服务、
   关闭连接在释放锁之后执行,这样一次耗时 30 秒的服务重启不会卡住其它查询。

另外 `HeapReAlloc` 不接受 `NULL`(不像 `realloc`),统一用 `SieResizeMemory()`。

## 外壳(src-tauri/)

- DLL 用 `libloading` 在运行时加载,而不是链接时链接:缺 DLL 时应用仍能启动并说明原因,
  而不是直接打不开。查找顺序:环境变量 `SI_ENGINE_DLL` → 可执行文件目录 →
  `resources/` 子目录 → 源码里的 `src-tauri/resources/`。
- 加载时限制 DLL 搜索路径为 System32 和 DLL 自身目录,避免从 `PATH` 加载同名的系统库。
- 查询命令直接把引擎的 JSON 作为原始字节(`tauri::ipc::Response`)回传,前端只解析一次。
- 所有命令都在阻塞线程池上执行,主线程从不等待引擎。
- Mica 背景需要窗口是透明的(`"transparent": true`),且切换主题后要重新应用一次背景,
  否则背景不跟随明暗。

## 界面(ui/)

- `types.ts` 与引擎的 JSON 一一对应;`api.ts` 在没有 Tauri 的浏览器里自动改用 `mock.ts`
  的模拟数据,所以界面可以脱离引擎预览和调试。
- 表格(`components/DataTable.tsx`)用 `@tanstack/react-virtual` 只渲染可见行;列可以声明
  `minWidth`,窗口变窄(例如详情面板打开)时自动隐藏次要列。排序作用于所有列,隐藏列不影响顺序。
- 表格每一行的 React key 由 `components/rowKeys.ts` 保证唯一。真实数据里会有多行返回同一个 key
  (很多进程同时绑定 UDP 5353 端口),重复的 key 会让 React 复制、残留行,表现为行叠在一起。
- 纯逻辑(行 key、排序)放在不依赖 React 的模块里,用 vitest 测试(`npm --prefix ui test`)。
- 每个视图用 `usePolling` 轮询,窗口隐藏时降到 5 秒一次,请求不会重叠。
- 文案全部在 `i18n/zh-CN.ts`(键的主表)和 `i18n/en.ts`,类型系统保证两边键一致。
- 主题是 `index.css` 里的一组 CSS 变量,`<html>` 上的 `dark` 和 `backdrop` 两个类切换
  深色与系统背景。

### 新增一个视图

1. 引擎:在 `engine/src/` 加函数,声明到 `engine/include/si_engine.h`,需要时在 `engine/CMakeLists.txt`
   加源文件;在 `src-tauri/src/engine.rs` 加绑定和测试。
2. 外壳:在 `src-tauri/src/commands.rs` 加一个 `#[tauri::command]`,并在 `main.rs` 注册。
3. 界面:在 `ui/src/types.ts` 描述 JSON,在 `api.ts` 加调用,在 `ui/src/views/` 写视图,
   在 `App.tsx` 的 `VIEWS` 里登记,补全两份文案。

## 开发辅助

| 工具 | 用途 |
| --- | --- |
| `scripts/engine-smoke.py` | 用 ctypes 调用每个导出函数,打印耗时(需要 Python) |
| `scripts/engine-crash-probe.py` | 循环调用某函数,崩溃时打印出错模块、偏移和调用栈,用 MAP 文件解析符号 |
| `scripts/cdp.mjs` | 通过 WebView2 远程调试端口在运行中的应用里执行 JS、截图、采集控制台 |
| `scripts/backdrop-report.ps1` | 读取窗口的 DWM 背景类型并截图 |
| `scripts/capture-window.ps1` | 把应用窗口渲染成 PNG(窗口被遮挡也能截) |
| `scripts/install-smoke.ps1` | 静默安装 NSIS 安装包、列出装了哪些文件,加 `-Uninstall` 卸载(只装到当前用户) |
| `scripts/last-crash.ps1` | 从事件日志读最近的应用崩溃记录 |

启用远程调试:`set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` 后
`npm run dev`,然后 `node scripts/cdp.mjs 9222 eval "document.title"`。
