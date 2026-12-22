# 《神墓》PC 重构版（BREW → Web/HTML5）

原版为 2008 年北京极品无限出品的 BREW 平台 RPG《神墓》（`V1.0.90086`，位于项目根目录 `prototype/`，只读未修改）。全部逆向文档、解包脚本与纯原生 HTML5/JS 重构版本位于 `work/` 目录下。

## 在线试玩

> **直接打开游玩（PC / 手机浏览器均可）**：<https://t9-arcade.github.io/shenmu/>

## 快速运行

双击 `work/run_server.bat`，或在项目根目录运行：

```bat
python work\tools\serve.py 18080 --bind 0.0.0.0
```

然后浏览器打开 `http://localhost:18080`；局域网/手机端可访问 `http://<本机IP>:18080`。

> 注意：因涉及 `fetch` 加载本地 JSON/PNG/MIDI/SF2 资源，请通过 HTTP 服务器打开，不要直接双击 `index.html`。`work/tools/serve.py` 为多线程静态服务器（监听任意 IP、连接队列 128、兼容 Python 3.6+）。

## IIS / 静态服务器部署

`work/web/` 为纯静态目录（所有资源均使用相对路径），可直接作为虚拟目录挂载到 IIS / Nginx / Apache。

- 已附带 `work/web/web.config`，自动配置默认文档 `index.html` 与所需 MIME 类型（`.sf2` / `.bin` → `application/octet-stream`、`.mid` → `audio/midi`、`.json` → `application/json`）。
- 在 IIS 上使用本机目录时，确认站点/应用程序池对 `work/web/` 具有读取与执行权限（已授予 `IIS_IUSRS` 与 `IUSR` 的 `(OI)(CI)(RX)`；若使用自定义应用程序池遇 `401.3`，请再授予 `IIS AppPool\<池名>`）。
- **GitHub Pages 在线部署**：已配置 `.github/workflows/pages.yml`（仅发布 `work/web/`）。在仓库 **Settings → Pages → Source** 中选择 **GitHub Actions**，推送到 `main` 或 `master` 后即可自动部署至 <https://t9-arcade.github.io/shenmu/>。

## 操作说明

- **移动（8方向）**：方向键 / `WASD` / 小键盘 `1-9`（斜向：`Q/E/Z/C`）
- **攻击 / 对话 / 确认**：`Enter` / `Space` / 小键盘 `5`
- **菜单 / 返回 / 取消**：`Esc` / `Backspace` / `X` / **鼠标右键** / **双指轻点（触屏）**
- **小地图**：`Tab` / `M`
- **快捷技能**：数字键 `1` ~ `6`（`微步` / `拈花` / `狂斩` / `玄奘` / `舍命` / `如来`）
- **鼠标左键**：点击地图格子自动寻路（遇到对话、伤害、宝箱或按键自动打断），点击 NPC/敌人自动靠近并对话/攻击，点击主角开菜单；菜单中支持鼠标悬停吸附高亮、滚轮翻页，弹窗支持右上角 `[×]` 与点击外部关闭
- **全屏**：顶部工具栏支持 **`全屏` / `退出全屏`**（PC 与手机浏览器通用）
- **手机端**：
  - 自动检测并显示半透明虚拟键盘（PC 端可用 `?mobile=1` 预览），默认横屏分置两侧黑边、竖屏与画面上下排列（适配 `visualViewport` 与矮横屏），不遮挡画面
  - 技能按键显示简称（`微步/拈花/狂斩/玄奘/舍命/如来` + 左上角快捷键 `1-6`），未习得、非迷宫或生命不足时自动置灰
  - 顶部 **`排布` / `完成排布`** 可开启拖动模式（显示 **`✥ 拖动`** 图标与 **`重置`**），支持自由摆放并与画面重叠（重叠区域触控优先小键盘，不穿透到画面）
  - **横竖屏位置分开保存**在浏览器 Cookie 中（`shenmu_vpad_portrait` 与 `shenmu_vpad_landscape`），`重置` 仅恢复当前方向
- **存档**：自动保存到浏览器 `localStorage`，顶部工具栏支持导入/导出原版 BREW 536 字节 `s` 存档文件；**「载入示例存档」（LV.47）** 默认隐藏，在游戏内或主界面依次输入 **`↑ ↓ ↑ ↓ ← → ← →`**（键盘或虚拟方向键）即可解锁
- **音画与机制**：HiDPI 混合渲染保持清晰文字且不改变原字体与字号；长对话自动按 4 行分页并显示页码（如 `1/3`）；内置纯 JS `WindowsGM.sf2` 波表 MIDI 合成器；保留原版聚元丹/大力丸/神力符叠加与存档机制

## 目录结构

- `prototype/` — 原版 BREW 游戏文件（只读参考，未修改）
- `work/run_server.bat` — Windows 一键启动本地多线程 HTTP 服务器（`0.0.0.0:18080`）
- `work/docs/re_spec.md` — 二进制格式、43 条 SC 脚本指令集与核心数值逆向文档
- `work/tools/`
  - `extract_assets.py` — 从 `prototype/1073742247` 解包并转码至 `work/web/assets/`
  - `verify_assets.py` — 资源与存档完整性校验
  - `serve.py` — 多线程静态 HTTP 服务器（兼容 Python 3.6+，`/favicon.ico` 返回 `204`）
- `work/web/` — 完整可运行的 HTML5/Canvas/Web Audio 游戏源码与资源
  - `index.html`、`style.css` — 页面入口、工具栏、自适应与手机端悬浮虚拟键盘样式
  - `web.config` — IIS 静态 MIME 与默认文档配置
  - `assets/` — 解包后的图像（53 PNG）、MIDI（12 `.mid`）、`WindowsGM.sf2`、JSON 数据与示例存档 `sample_save.bin`
  - `src/constants.js` — 常量、方向、属性索引、迷宫配置
  - `src/sf2.js` — 纯 JS SoundFont 2 (`sfbk`) 解析器（读取 `assets/sound/WindowsGM.sf2`）
  - `src/audio.js` — 离线 SMF Type 0/1 MIDI 解析 + `WindowsGM.sf2` 波表复音合成器（含 ADSR/弯音/踏板/混响）
  - `src/state.js` — 实体、背包/仓库、属性计算、`localStorage` 与 536B `s` 存档读写
  - `src/renderer.js` — HiDPI 混合像素+矢量渲染器、SPRX 精灵、自动分页富文本对话框、HUD、小地图
  - `src/script_vm.js` — 43 条 SC 脚本指令虚拟机
  - `src/map_engine.js` — CMP0 地图加载、8 方向 A* 寻路与随机迷宫生成/刷怪
  - `src/combat.js` — 回合制战斗、6 大技能、道具/符箓/投掷、饱食度与 AI
  - `src/scenes.js` — 标题、主菜单、城镇、迷宫、过场、藏宝屋与全部多级菜单
  - `src/main.js` — 启动、并发限流与重试加载、键鼠/双指触控、全屏与可拖动虚拟键盘布局

## 重新解包

在项目根目录运行：

```bat
python work\tools\extract_assets.py
python work\tools\verify_assets.py
```
