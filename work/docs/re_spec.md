# 《神墓》BREW → Web/HTML5 逆向与重构技术文档

本文件记录从 `prototype/1073742247/eg.mod` 及资源包中完整验证的二进制格式、脚本指令集与核心玩法公式，供后续会话恢复上下文与维护源码使用。

## 1. 目录结构

- `prototype/` — 原始 BREW 版文件（只读，不修改）
  - `1073742247/eg.mod` — 108,748B ARM/Thumb 二进制主程序
  - `1073742247/{dball,image,mapdata,script,sound,spr}` — `PAR\0` + GZIP 打包资源
  - `1073742247/s` — 536B 示例存档文件
- `work/` — 所有 PC 迁移工作文件
  - `docs/re_spec.md` — 本文档
  - `tools/extract_assets.py` — 资源解包/转码脚本
  - `tools/verify_assets.py` — 资源完整性校验脚本
  - `web/` — 可运行的纯静态 HTML5/JS 游戏
  - `run_server.bat` — 本地启动脚本（8080 端口）

## 2. 二进制资源格式

### 2.1 `PAR\0` 容器
- Header: `magic[4] = "PAR\0"`, `uint32 count`, `uint32 offsets[count]`
- 第 `i` 项位于 `[offsets[i], offsets[i+1])`（最后一项到 EOF），每项均为标准 GZIP（`1f 8b`）。

### 2.2 `image`（53 张 BMP → PNG）
- 标准 4bpp / 8bpp Windows BMP。
- 透明色键：纯品红 `#FF00FF` (`RGB(255, 0, 255)`，`eg.mod:0x18400 = 0xff00ff00`)。
- 解包时转为 RGBA PNG，精确 `(255, 0, 255)` 像素置 alpha = 0。
- `img[0,2,3,4,45,46]` 为 `64x96`（4x6=24 个 16x16 图块）的迷宫图块集；`img[35,47,48]` 为 240x320 全屏背景/CG。

### 2.3 `DBS0` 数据表（`dball`，8 张表）
- Header: `magic[4] = "DBS0"`, `uint32 rows`, `uint32 cols`。
- Cell 区：`12` 字节起，共 `rows * cols * 4` 字节。整数列为 `int32`；字符串列为 `(uint16 offset, uint16 len)`，指向 UTF-8 `\0` 结尾的字符串池。
- 表清单：
  - `0: dbitem` (71x7): `[id, name, buy_price, sell_price, flags, desc, script_id]`（flags: `1`关键物品, `3`消耗/材料, `7`武器, `11`防具）
  - `1: dbmap` (7x3): `[map_id, mapdata_idx, tileset_img_idx]`
  - `2: dbmaze` (70x7): `[id, dungeon_id, floor, is_item, entity_or_item_id, count, flag]`
  - `3: dbnpc` (24x4): `[npc_id, name, script_id, dbsi_id]`
  - `4: dbsi` (26x3): `[si_id, spr_idx, img_idx]`
  - `5: dbskill` (6x4): `[id, name, desc, unused]`
  - `6: dbstr` (28x2): `[id, text]`
  - `7: dbconfig` (2x3): `[id, key, val]`

### 2.4 `CMP0` 地图（`mapdata`，9 张地图）
- 16B Header: `"CMP0"`, `uint16 w`, `uint16 h`, `uint16 layers` (固定 3), 6B reserved。
- 数据区：`layer0`（地面）, `layer1`（装饰/叠加）, `layer2`（碰撞：`0` 可走，`1..99` 阻挡，`>=100` 实体占格 `id+100`）。
- 图块尺寸：`16x16` px。`tile == 0` 透明，`tile > 0` 绘制图块集中索引 `tile - 1`。

### 2.5 `SPRX` 精灵（`spr`，16 组，`eg.mod:0x17dd0`）
- `"SPRX"` + `uint16 version` (`0x0021`)
- `uint32 num_modules`, `num_modules * 16B`: `{x, y, w, h}`
- `uint32 num_frames`, 每帧：28B `{num_parts, num_rects, num_pts, bx, by, bw, bh}` + `parts(16B: mod_idx, dx, dy, flags)` + `rects(16B)` + `pts(8B)`
- `uint32 num_anims`, 每动画：`int32 num_aframes`, `uint8 has_delay`, `int32 loop_flag`，以及帧列表（`has_delay==1` 为 `(frame_idx, delay)` 对，否则 `frame_idx`）。

### 2.6 `SC` 脚本（`script`，139 个）
- `"SC"` + `uint16 num_instructions`
- 每条指令：`uint16 opcode`, `uint8 num_args`
- 每个参数：`uint8 type` (`0` int32 字面量, `1` int32 寄存器索引, `0x10` uint32 len + UTF-8 字符串)

### 2.7 `s` 存档文件（536 字节，`eg.mod:0x082e8`）
- `player.stats[26]` (104B)
- `player.flags[30]` (120B)
- `int32 inv_count` + `inv_count * (int32 item_id, int32 qty)`
- `int32 storage_count` + `storage_count * (int32 item_id, int32 qty)`
- 6 个技能：`6 * (int32 xp, int32 level)` (48B)
- 6 个全局 `int32`（`[r4+0x40..0x54]`）：`[cur_scene_state, cur_map_or_dungeon, cur_floor, extra_save_word, packed_cfg, packed_hidden_tomb]`
  - `packed_cfg`（`0x50`）：`(minimap_mode << 8) | (touch_pad_flag << 4) | sound_enabled`
  - `packed_hidden_tomb`（`0x54`）：`(cleared_today << 16) | today_code`

## 3. SC 脚本虚拟机（43 条指令，`eg.mod:0x066c4`）

| Opcode | 助记符 | 语义 |
|--------|--------|------|
| `0x00..0x03` | ADD/SUB/MUL/DIV | `regs[dst] = a op b`（DIV 为向零取整） |
| `0x04` | JEQ | `if (a == b) pc = target` |
| `0x05` | CMP | `regs[dst] = a>b ? 1 : (a==b ? 0 : -1)` |
| `0x64` | GET_TIME | `regs[dst] = Date.now() & 0x7fffffff` |
| `0x67` | WAIT | 暂停 `ticks` 帧 |
| `0x68` | JMP | `pc = target` |
| `0x69` | END | 结束脚本 |
| `0xc8` | DIALOG | `(text, speaker_npc_id, style)`，`%f`/`\f` 分页，`%n` 换行，`%C`/`%c` 颜色，`%RN`/`%SN` 插值，`style=5` 全屏滚动字幕 |
| `0xc9` | GET_STAT | `regs[dst] = entity.stats[idx]` |
| `0xca` | HAS_ITEM | `regs[dst] = inv.getQty(item_id)` |
| `0xcb` | GET_FLAG | `regs[dst] = player.flags[idx]` |
| `0xcc` | SET_STAT | `entity.stats[idx] = val`（玩家触发 `recalcStats`） |
| `0xcd` | ADD_STAT | `entity.stats[idx] += delta` |
| `0xce` | ADD_ITEM | 增加背包物品 |
| `0xcf` | REMOVE_ITEM | 移除背包物品 |
| `0xd0` | LOAD_MAP | 加载 `dbmap[id]`（`-2` 清空地图用于全屏 CG） |
| `0xd1` | SPAWN_NPC | 生成 NPC `(npc_id, tx, ty)` |
| `0xd2` | MOVE_NPC | 移动 NPC `(npc_id, dir, steps)` |
| `0xd3` | SET_DIR | 设置朝向 `0..7` |
| `0xd4` | SET_ANIM | 播放动画 |
| `0xd5` | PLAY_EFFECT | 播放头顶特效 |
| `0xd7` | GET_GAME_VAR | `0=curSceneState, 1=curDungeon, 2=curFloor` |
| `0xd8` | SET_FLAG | `player.flags[idx] = val` |
| `0xd9` | CHOICE | 按 `%f`/`\f` 拆分选项并写入 `regs[dst]` |
| `0xdc` | GET_ITEM_NAME | `strRegs[dst] = dbitem[id].name` |
| `0xdd` | REMOVE_NPC | 移除 NPC |
| `0xde` | CHANGE_SCENE | `0`标题 `1`主菜单 `2`菜单 `3`城镇 `4`迷宫 `5`过场 `6`状态 `7`技能 `8`系统 `10`背包 `11`买 `12`卖 `13`存 `14`取 `15`藏宝屋 |
| `0xdf` | RAND | `regs[dst] = floor(random() * max)` |
| `0xe2` | CALL_SCRIPT | 跳转执行脚本 `script_id` |
| `0xe4` | SET_GAME_VAR | `0=curSceneState, 1=curDungeon, 2=curFloor` |
| `0xe5` | SHOP_ADD_ITEM | 向当前商店添加商品 |
| `0xe6` | CLEAR_NPCS | 清除非玩家 NPC |
| `0xe7` | GET_ITEM_SELL_PRICE | `regs[dst] = dbitem[id].sell_price` |
| `0xe8` | LEARN_SKILL | 若未学会则设等级 |
| `0xe9` | TELEPORT_NPC | 瞬移实体到 `(tx, ty)` |
| `0xea` | GET_POS | 读取实体 `(tx, ty)` |
| `0xeb` | LAMP_SEARCH | 家传古灯在村外(Map 3)探测每日隐藏墓地 |
| `0xec` | SHOW_BG | 设置全屏背景图（`-1` 清除） |
| `0xed` | GET_DEVICE_STR | 写入 `"PC HTML5"` |
| `0xee` | PLAY_BGM | 播放 MIDI `sound[id]`（`-1` 停止） |

## 4. 核心数值公式

- **方向**: `0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW`
- **派生属性 (`RecalcStats`, `0x197d4`)**:
  - `maxHp = strength + level * 10`（`stats[6] + stats[16] * 10`）
  - `atk = trunc(stamina / 3) + weaponAtk + level * 2`（`trunc(stats[5]/3) + stats[9] + stats[16]*2`）
  - `def = trunc(strength / 5) + armorDef + level`（`trunc(stats[6]/5) + stats[10] + stats[16]`）
- **升级 (`GainXP`, `0x168b4`)**: 需 `exp >= level * 20`；升级后 `exp %= level * 20`、`level++`、回满 HP、`statPoints += 5`。
- **饱食度伤害倍率**: `>=70` 或 `==40` 为 `1.0`；`41..69` 为 `0.8`；`<40` 为 `0.6`。
- **迷宫生成 (`0x0b0a4`, `0x02a00`, `0x023b4`)**:
  - `max_floors = [1, 3, 5, 1, 6, 7, 1 + rand(floor(level/2))]`
  - `tileset_img = [4, 0, 2, 46, 3, 45, 4]`
  - `base_diff = [10, 15, 12, 13, 13, 14, 5 + rand(16)]`
  - 边长 `size = 15 + (floor + dungeon * 2) * 2`
- **Town 边界传送 (`0x10e8c`)**:
  - Map 2（无名村）`ty == 19` → `script[65]`（出村）
  - Map 3（村外）`ty == 0 && tx in 9..11` → `script[66]`（回村）
