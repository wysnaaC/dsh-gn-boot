# dsh-gn-boot · GN-0000 启动动画

给 **DeepSeek Harness 桌面端**用的白底机甲启动动画：打开 DSH 时先播放一段全屏 GN-0000 HUD 启动序列，等主窗口真正出现后淡出并交接。

[更新日志](CHANGELOG.md) · [English](README.en.md)

![GN-0000 启动序列](docs/screenshots/boot-01-online-crop.png)

## 它做什么

- 在 DSH 主窗口出现前，铺一层无边框、置顶的动画窗口（白底机甲 + 实时启动状态）。
- 动画读取的是**真实启动信号**：DSH 进程是否出现、主窗口是否创建、窗口是否可见、窗口标题是否就绪；不是固定时长的假动画。
- 主窗口可见且界面就绪后，把 DSH 窗口提到前台，动画 340ms 淡出，动画进程退出。
- 任何一步失败都会回落到“直接启动 DSH”，不会把 DSH 卡在启动阶段。

## 特性

- 无浏览器窗口、无标题栏、无 Edge 同步弹窗：动画由独立的 Electron 壳播放，壳通过**硬链接复用 DSH 自带的 Electron 运行时**，不重复下载/占用一份 Electron。
- 插件包本身约 6MB，**不携带任何二进制**；安装时才从本机 DSH 生成动画壳。
- 不改 `app.asar`、不注入 DSH 进程、不联网；所有协调都在 127.0.0.1 的临时端口上完成。
- 快捷方式改写前先备份，设置页可一键还原；卸载时自动还原。
- 设置页提供：安装/启用、预览、重建运行时、还原快捷方式、打开安装目录、卸载。
- 动画播放中按 `T` 触发 TRANS-AM：机甲本体转为红热状态（剪影渐变 + 胸口热核 + 外层辉光 + 红色线稿），HUD 强调色同步转红，约 1.2 秒后恢复；不触发时保持白底线稿。

## 截图

在线阶段（真实进程/窗口信号驱动）：

![在线阶段](docs/screenshots/boot-01-online-crop.png)

交接阶段（主窗口就绪后爆发横幅并淡出）：

![交接阶段](docs/screenshots/boot-02-ready-crop.png)

设置页（安装、预览、重建、还原与卸载）：

![设置页](docs/screenshots/settings.png)

## 安装

要求：**Windows 10/11 x64** + **DSH 桌面端 0.2.2-rc.3 及以上**。

从插件市场安装（收录后可在市场搜索 “GN-0000” / `dsh-gn-boot`），或使用 Release 包：

```powershell
dsh plugin --profile desktop add https://github.com/wysnaaC/dsh-gn-boot/releases/latest/download/dsh-gn-boot.tgz
```

安装插件后重启一次 DSH，在 **设置 → 启动动画** 中点击「安装并启用」。

> 这是桌面端插件：`dsh web` 没有可覆盖的桌面窗口，安装器会提示找不到 `DeepSeek Harness.exe`。

> **必须以 profile bundle 形式安装。** 市场安装或上面的 `dsh plugin` 命令会把 `dsh-gn-boot` 同时写进当前 profile 的 `dependencies` 和 `dsh.profile.bundles`。不要只用开发注入器（例如 dsh-super-injector）加载本插件：运行时注入的条目在启动时可能被 loader 对账标记为 `disabled`，设置页的「启动动画」卡片就会时有时无。若之前注入过，请删掉注入器 registry 里的同名条目再重启，避免注入实例与 bundle 实例双开（日志会报 `duplicate prefix route "/gn-boot"`）。

## 使用

设置页「启动动画」：

| 操作 | 说明 |
| --- | --- |
| 安装并启用 | 部署动画套件 + 生成动画壳 + 绑定启动入口 |
| 接管现有快捷方式 | 备份后把桌面/开始菜单中现有的 DSH 快捷方式指向动画启动器；可随时还原 |
| 桌面独立入口 | 另建 `DeepSeek Harness (GN-0000)` 快捷方式，不改动原快捷方式 |
| 预览动画 | 只播放一遍动画再淡出，不启动 DSH |
| 重建运行时 | DSH 升级/移动后重新生成动画壳 |
| 还原快捷方式 / 停用 | 还原所有已接管的快捷方式，保留安装文件 |
| 卸载 | 还原快捷方式并删除动画套件目录 |

快捷键：动画播放中按 `Space` / `Esc` 跳过，按 `T` 触发 TRANS-AM（见下文）。

### TRANS-AM 特效

动画播放中按 `T`，机甲进入 TRANS-AM：机身由白底线稿转为红色热化状态，HUD 强调色同步转红，画面轻微震动，约 1.2 秒后恢复。只在动画播放期间生效，不影响 DSH 启动。

普通状态：

![普通状态](docs/screenshots/transam-01-before.png)

按 `T` 后：

![TRANS-AM 机身发红](docs/screenshots/transam-02-after.png)

### 安装位置

- 首选：`<DSH 安装目录的父目录>\dsh-gn-boot-kit`（与 DSH 同卷，可直接硬链接其 Electron 运行时）。
- 回退：`%USERPROFILE%\.dsh\dsh-gn-boot-kit`。
- 状态文件：`%USERPROFILE%\.dsh\dsh-gn-boot\state.json`。

### 快捷方式改了什么

启用「接管现有快捷方式」时，安装器会扫描并改写以下位置中指向 `DeepSeek Harness.exe` 的 `.lnk`：

- 当前用户开始菜单：`%APPDATA%\Microsoft\Windows\Start Menu\Programs`
- 当前用户桌面：`%USERPROFILE%\Desktop`（以及 `OneDrive\Desktop`）
- 公共开始菜单 / 公共桌面（若存在）
- 任务栏固定项（若存在）

每个被改写的快捷方式先备份到 `<安装目录>\backup-shortcuts\manifest.json`，再把目标改为：

```
C:\Windows\System32\wscript.exe "<安装目录>\launch-deepseek-harness.vbs"
```

工作目录 = 安装目录，图标仍取 DSH 的 exe。设置页「还原快捷方式 / 停用」或卸载会按 manifest 原样恢复。

## 运行时与磁盘占用

动画壳需要一份 Electron 运行时（`anim-shell\AnimShell.exe` + 同目录资源）。安装器**优先硬链接** DSH 安装目录里的同名文件：

- 如果安装目录与 DSH 同卷：硬链接，不额外占用磁盘（显示大小约 370MB，实际只占目录项）。
- 如果跨卷：退化为复制，实际多占约 370MB。
- 动画运行时与 DSH 运行时是同一份字节，因此 DSH 升级后需要重建（插件会在启动 15 秒后检测源 exe 的 mtime/size，自动重建；也可手动点「重建运行时」）。

## 兼容性

- Windows 10/11 x64；依赖 Win32 窗口 API 与 `wscript.exe`。
- DSH Desktop `>=0.2.2-rc.3 <0.3.0`（`dsh.engines.dsh`）。
- 不支持 macOS / Linux；`dsh web` 仅能安装文件，无法播放桌面动画。
- DSH 必须是常规安装形态（能找到 `DeepSeek Harness.exe`）；可用环境变量 `DSH_GN_APP` 显式指定 exe 路径。

## 故障排查

- **点快捷方式没有动画，但 DSH 正常打开**：看 `<安装目录>\logs\boot-*.log`；启动器找不到 DSH 或动画壳起不来时会直接启动 DSH。
- **DSH 升级后动画消失**：设置页点「重建运行时」，或重启 DSH 等后台自动重建。
- **快捷方式被改回**：重新启用即可；如果 DSH 升级重装了快捷方式，也需要重新启用。
- **动画一直停在某个阶段**：确认 DSH 主窗口是否被其它置顶窗口挡住；日志里会记录 `proc / win / vis / ready` 各阶段时间。
- **与其它启动动画/主题插件冲突**：不要同时接管同一批快捷方式，先停用其中一个。
- **设置里找不到「启动动画」卡片**：确认当前 profile 的 `package.json` 中 `dsh.profile.bundles` 包含 `dsh-gn-boot`，且 `dependencies` 有对应条目（市场安装会自动写入）。如果之前用开发注入器装过，删除注入器 registry 的同名条目并重启；双实例会因 `/gn-boot` 路由重复而让其中一份激活失败。

## 卸载与残留

卸载会：还原所有已接管的快捷方式 → 删除新建的独立入口 → 删除动画套件目录。插件配置/状态文件位于 `%USERPROFILE%\.dsh\dsh-gn-boot\state.json`，删除该目录即可完全清理。

## 隐私

- 不发起任何网络请求，不上传任何数据。
- 只在 127.0.0.1 的随机端口上运行一个本地 HTTP 服务，用于动画壳与启动器之间的状态/淡出控制。
- 只枚举进程和窗口的标题/类名/矩形，不截屏、不读取窗口内容。
- 不修改 DSH 的 `app.asar`，不向 DSH 进程注入代码。

## 开发

仓库结构：

```
lib/index.js       宿主半：安装器、快捷方式绑定、HTTP 路由、运行时构建
lib/client.js      客户端半：设置页「启动动画」
lib/kit/           动画素材与启动器（boot-host.js、win32.js、web/、assets/、koffi）
lib/kit/shortcuts.ps1  快捷方式扫描/备份/改写/还原
test/host-test.mjs 无头安装器测试（伪 ctx + 伪 req/res）
```

- 宿主半是普通 ESM 插件（`export const name/apply/inject`），路由挂在 `/gn-boot`。
- 客户端半是 DSH 的 lazy-CJS 经典脚本（`window.__ModuleLoader__.load`），只 `require("react")`，无构建步骤。
- 动画壳由 `lib/kit/shell/app/main.js` 与 DSH 的 Electron 可执行文件组合而成；启动器用 `ELECTRON_RUN_AS_NODE=1` 运行 `boot-host.js`，因此不需要系统安装 Node.js。
- VBS 启动器必须保存为 UTF-16LE（带 BOM），否则 `wscript` 会按系统代码页解析失败。

本地测试：

```powershell
node test/host-test.mjs install   # 假 ctx 下跑安装/绑定
node test/host-test.mjs status
wscript "<安装目录>\launch-deepseek-harness.vbs" --simulate
```

## 更新日志

完整版本记录见 [CHANGELOG.md](CHANGELOG.md)。

### 0.1.5

- 按 `T` 触发 TRANS-AM：不再整张盖红色半透明层，只让机甲本体发红——按机甲剪影生成机身红热渐变，叠加胸口热核、外层辉光与红色线稿。
- 新增 `mech_mask` / `mech_glow` / `mech_cut` / `mech_red` 资产；移除旧的 `#tint` 层和 SVG 滤镜。
- 未触发 TRANS-AM 时画面与旧版一致。

### 0.1.4
- 文档：说明必须作为 profile bundle 安装，补充「设置页找不到启动动画卡片」的排查步骤（开发注入器与 bundle 双实例会导致 `/gn-boot` 路由冲突）。

### 0.1.3

- 深色主题下，卡片内的原生复选框也跟随变为深色（给插件区域加 `color-scheme`），不再出现白底小方块。

### 0.1.2

- 设置页卡片改为跟随 DSH 的明暗主题：颜色全部改用 `--dsw-alias-*` 主题令牌，深色主题下不再是白底黑字，浅色主题保持原样；按钮、提示条与错误态同步跟随。

### 0.1.1

- 修复冷启动失败的严重问题：启动器以 `ELECTRON_RUN_AS_NODE=1` 运行，该变量此前会随环境传给即将启动的 `DeepSeek Harness.exe`，导致 DSH 以 Node 模式启动、不创建窗口，动画超时退出后看起来像「闪退 / 打不开」。现在启动应用前会剥掉 `ELECTRON_RUN_AS_NODE` 与 `NODE_OPTIONS`。
- 无窗口等待从 16s 放宽到 60s、强制收场从 24s 放宽到 90s，慢机器冷启动不再误报超时。

### 0.1.0

- 首个版本：GN-0000 白底机甲启动动画插件。
- 无边框 Electron 壳播放动画，通过硬链接复用 DSH 自带的 Electron 运行时，不重复下载/占用一份运行时。
- 按真实启动信号推进：DSH 进程出现 → 主窗口创建 → 窗口可见 → 标题就绪；交接时把 DSH 提到前台，动画 340ms 淡出。
- 接管桌面 / 开始菜单快捷方式，改写前先备份，设置页可一键还原；设置页提供安装、预览、重建运行时、卸载。

## License

MIT
