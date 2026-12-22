# 《神墓》PC 重构版（BREW → Web/HTML5）

原版为 2008 年北京极品无限出品的 BREW 平台 RPG《神墓》（位于项目根目录 `prototype/`，只读未修改）。本目录 `work/` 包含全部逆向文档、解包脚本与纯原生 HTML5/JS 重构版本。

## 快速运行

双击 `work/run_server.bat`，或在命令行运行：

```bat
python work\tools\serve.py 18080 --bind 0.0.0.0
```

然后浏览器打开 `http://localhost:18080`；局域网/手机端可访问 `http://<本机IP>:18080`。

> 注意：因涉及 `fetch` 加载本地 JSON/PNG/MIDI 资源，请通过 HTTP 服务器打开，不要直接双击 `index.html`。

## 操作说明

- **移动（8方向）**：方向键 / `WASD` / 小键盘 `1-9`（斜向：`Q/E/Z/C`）
- **攻击 / 对话 / 确认**：`Enter` / `Space` / 小键盘 `5`
- **菜单 / 返回 / 取消**：`Esc` / `Backspace` / `X` / **鼠标右键** / **双指轻点（触屏）**
- **小地图**：`Tab` / `M`
- **快捷技能**：`1` ~ `6`
- **鼠标左键**：点击地图格子自动寻路（遇到对话、伤害、宝箱或按键自动打断），点击 NPC/敌人自动靠近并对话/攻击，点击主角开菜单；菜单中支持鼠标悬停吸附高亮与滚轮翻页
- **手机端**：自动检测并显示虚拟键盘，横屏分置两侧黑边，竖屏与画面上下排列，不遮挡画面（PC 端可用 `?mobile=1` 预览）
- **存档**：自动保存到浏览器 `localStorage`；顶部工具栏支持导入/导出原版 BREW 536 字节 `s` 存档文件，以及一键载入示例存档（LV.47）

## 目录结构

- `docs/re_spec.md` — 完整的二进制格式、43 条 SC 脚本指令集与核心数值逆向文档
- `tools/extract_assets.py` — 从 `prototype/1073742247` 解包并转码至 `web/assets/`
- `tools/verify_assets.py` — 资源与存档完整性校验
- `web/` — 完整可运行的 HTML5/Canvas/Web Audio 游戏源码与资源
  - `src/constants.js` — 常量、方向、属性索引、迷宫配置
  - `src/sf2.js` — 纯 JS SoundFont 2 (`sfbk`) 解析器（读取 `assets/sound/WindowsGM.sf2`）
  - `src/audio.js` — 离线 SMF Type 0/1 MIDI 解析 + `WindowsGM.sf2` 波表复音合成器（含 ADSR/弯音/踏板/混响）
  - `src/state.js` — 实体、背包/仓库、属性计算、localStorage 与 536B `s` 存档读写
  - `src/renderer.js` — 240×320 像素渲染器、SPRX 精灵、富文本对话框、HUD、小地图
  - `src/script_vm.js` — 43 条 SC 脚本指令虚拟机
  - `src/map_engine.js` — CMP0 地图加载与随机迷宫生成/刷怪
  - `src/combat.js` — 回合制战斗、6 大技能、道具/符箓/投掷、饱食度与 AI
  - `src/scenes.js` — 标题、主菜单、城镇、迷宫、过场、藏宝屋与全部游戏菜单
  - `src/main.js` — 启动、主循环、键鼠与虚拟键盘输入

## 重新解包

```bat
python work\tools\extract_assets.py
python work\tools\verify_assets.py
```
