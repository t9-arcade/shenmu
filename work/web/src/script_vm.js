// 《神墓》 Web/HTML5 Port — Exact 43-opcode SC Bytecode VM (eg.mod:0x066c4)
(function (global) {
  'use strict';
  const C = global.ShenmuConst;

  class ScriptVM {
    constructor(game) {
      this.game = game;
      this.state = game.state;
      this.regs = new Int32Array(16);
      this.strRegs = new Array(16).fill('');
      this.scriptId = -1;
      this.insts = [];
      this.pc = 0;
      this.callStack = [];
      this.running = false;
      this.waitTimer = 0;

      // Active UI overlays owned by VM
      this.dialog = null; // { speaker, pages: string[], pageIdx, style, scrollY, scrollMax }
      this.choice = null; // { options: string[], selected, dstReg }
      this.pendingHaggleRand = null;
    }

    isBusy() {
      return this.running || this.dialog !== null || this.choice !== null;
    }

    start(scriptId, onDone) {
      const sc = this.state.data.scripts[scriptId];
      if (!sc || !sc.insts.length) {
        if (onDone) onDone();
        return;
      }
      this.scriptId = scriptId;
      this.insts = sc.insts;
      this.pc = 0;
      this.callStack = [];
      this.running = true;
      this.waitTimer = 0;
      this.dialog = null;
      this.choice = null;
      this.pendingHaggleRand = null;
      this.onDone = onDone || null;
      this.step();
    }

    stop() {
      this.running = false;
      this.callStack = [];
      this.dialog = null;
      this.choice = null;
      this.pendingHaggleRand = null;
      this.waitTimer = 0;
      if (this.state && this.state.entities) {
        for (const e of this.state.entities) {
          e.scriptWalking = false;
          e.scriptPath = null;
          e.scriptWalkWait = 0;
        }
      }
    }

    hasActiveScriptWalk() {
      if (!this.state || !this.state.entities) return false;
      for (const e of this.state.entities) {
        if (e && e.alive && e.scriptWalking) return true;
      }
      return false;
    }

    val(arg) {
      if (!arg) return 0;
      if (arg[0] === 1) {
        const idx = arg[1];
        return idx >= 0 && idx < this.regs.length ? this.regs[idx] : 0;
      }
      return arg[1];
    }

    setReg(arg, value) {
      if (!arg) return;
      const idx = arg[1];
      if (idx >= 0 && idx < this.regs.length) {
        this.regs[idx] = value | 0;
      }
    }

    setRegIndirect(arg, value) {
      if (!arg) return;
      const idx = arg[0] === 1 ? this.val(arg) : arg[1];
      if (idx >= 0 && idx < this.regs.length) {
        this.regs[idx] = value | 0;
      }
    }

    interpolateText(raw) {
      let s = String(raw);
      s = s.replace(/%R(\d+)/g, (_, n) => {
        const idx = parseInt(n, 10);
        return idx >= 0 && idx < this.regs.length ? String(this.regs[idx]) : '0';
      });
      s = s.replace(/%S(\d+)/g, (_, n) => {
        const idx = parseInt(n, 10);
        return idx >= 0 && idx < this.strRegs.length ? String(this.strRegs[idx] || '') : '';
      });
      return s;
    }

    splitPages(raw) {
      const s = this.interpolateText(raw);
      // Split on %f/%F/\f and bare %p/%P (preserving %pNN/%PNN pause tags for parseRichText to strip cleanly)
      const parts = s.split(/(?:%[fF]|\f|%[pP](?!\d))/).map((p) => p.replace(/^[\r\n]+/, '').replace(/[\r\n]+$/, ''));
      const nonEmpty = parts.filter((p) => p.length > 0);
      if (!nonEmpty.length) return [''];
      const r = this.game && this.game.renderer;
      if (!r || !r.paginateRichText) return nonEmpty;
      const out = [];
      for (const seg of nonEmpty) {
        const subPages = r.paginateRichText(seg, C.SCREEN_W - 40, '11px "Microsoft YaHei", SimSun, sans-serif', 4);
        for (const pg of subPages) out.push(pg);
      }
      return out.length ? out : [''];
    }

    update() {
      if (this.dialog && this.dialog.style === 5) {
        this.dialog.scrollY += 0.9;
        if (this.dialog.scrollMax > 0 && this.dialog.scrollY > this.dialog.scrollMax + 10) {
          this.dialog = null;
          this.step();
        }
        return;
      }
      if (this.waitTimer > 0) {
        this.waitTimer--;
        if (this.waitTimer === 0 && this.running && !this.dialog && !this.choice) {
          this.step();
        }
        return;
      }
      if (this.running && !this.dialog && !this.choice) {
        this.step();
      }
    }

    handleAction(action) {
      if (this.dialog) {
        if (action === 'ok' || action === 'cancel') {
          this.game.audio.playSfx('select');
          if (this.dialog.style === 5) {
            this.dialog = null;
            this.step();
            return true;
          }
          if (this.dialog.pageIdx + 1 < this.dialog.pages.length) {
            this.dialog.pageIdx++;
          } else {
            this.dialog = null;
            this.step();
          }
          return true;
        }
        return true;
      }
      if (this.choice) {
        if (action === 'up') {
          this.choice.selected = (this.choice.selected - 1 + this.choice.options.length) % this.choice.options.length;
          this.game.audio.playSfx('select');
          return true;
        }
        if (action === 'down') {
          this.choice.selected = (this.choice.selected + 1) % this.choice.options.length;
          this.game.audio.playSfx('select');
          return true;
        }
        if (action === 'ok') {
          const picked = this.choice.selected;
          const dst = this.choice.dstArg;
          this.choice = null;
          this.game.audio.playSfx('select');
          this.setReg(dst, picked);
          this.step();
          return true;
        }
        if (action === 'cancel') {
          const dst = this.choice.dstArg;
          const cancelVal = this.choice.style === 2 ? this.choice.options.length - 1 : -1;
          this.choice = null;
          this.game.audio.playSfx('select');
          this.setReg(dst, cancelVal);
          this.step();
          return true;
        }
        return true;
      }
      return false;
    }

    step() {
      let guard = 0;
      while (this.running && !this.dialog && !this.choice && this.waitTimer === 0) {
        if (++guard > 2000) {
          console.warn('Script VM step guard tripped in script', this.scriptId, 'pc', this.pc);
          this.running = false;
          break;
        }
        if (this.pc < 0 || this.pc >= this.insts.length) {
          if (this.callStack.length > 0) {
            const ret = this.callStack.pop();
            this.scriptId = ret.scriptId;
            this.insts = ret.insts;
            this.pc = ret.pc;
            continue;
          }
          this.running = false;
          break;
        }
        const [op, args] = this.insts[this.pc];
        const st = this.state;

        // Yield until concurrent 0xd2 cutscene walks finish before barrier opcodes
        if (
          this.hasActiveScriptWalk() &&
          (op === 0x67 || op === 0x69 || op === 0xc8 || op === 0xd0 ||
           op === 0xd9 || op === 0xdd || op === 0xde || op === 0xe6 || op === 0xe9)
        ) {
          return;
        }

        switch (op) {
          case 0x00: // ADD a, b, dst
            this.setReg(args[2], this.val(args[0]) + this.val(args[1]));
            this.pc++;
            break;
          case 0x01: // SUB a, b, dst
            this.setReg(args[2], this.val(args[0]) - this.val(args[1]));
            this.pc++;
            break;
          case 0x02: // MUL a, b, dst
            this.setReg(args[2], this.val(args[0]) * this.val(args[1]));
            this.pc++;
            break;
          case 0x03: { // DIV a, b, dst
            const b = this.val(args[1]);
            this.setReg(args[2], b === 0 ? 0 : Math.trunc(this.val(args[0]) / b));
            this.pc++;
            break;
          }
          case 0x04: // JEQ a, b, target
            if (this.val(args[0]) === this.val(args[1])) {
              this.pc = this.val(args[2]);
            } else {
              this.pc++;
            }
            break;
          case 0x05: { // CMP a, b, dst
            const a = this.val(args[0]);
            const b = this.val(args[1]);
            this.setReg(args[2], a > b ? 1 : (a === b ? 0 : -1));
            this.pc++;
            break;
          }
          case 0x64: // GET_TIME dst
            this.setReg(args[0], Date.now() & 0x7fffffff);
            this.pc++;
            break;
          case 0x67: // WAIT ticks (eg.mod BREW ticks -> 60fps frames)
            this.waitTimer = Math.max(1, this.val(args[0]) * 5);
            this.pc++;
            return;
          case 0x68: // JMP target
            this.pc = this.val(args[0]);
            break;
          case 0x69: // END / RETURN
            if (this.callStack.length > 0) {
              const ret = this.callStack.pop();
              this.scriptId = ret.scriptId;
              this.insts = ret.insts;
              this.pc = ret.pc;
            } else {
              // Start 10.mid only after script[20] runaway dialog closes
              if (this.scriptId === 20 && this.pc === 9) {
                st.bgmId = 10;
                this.game.audio.play(10, true);
              }
              this.running = false;
            }
            break;
          case 0xc8: { // DIALOG text, speaker_npc_id, style
            const raw = args[0] && args[0][0] === 0x10 ? args[0][1] : '';
            const speakerId = this.val(args[1]);
            const style = this.val(args[2]);
            const speakerInfo = speakerId >= 0 ? st.getDbNpc(speakerId) : null;
            const speaker = speakerInfo ? speakerInfo.name : '';
            if (style === 5) {
              this.dialog = {
                speaker: '',
                pages: [this.interpolateText(raw)],
                pageIdx: 0,
                style: 5,
                scrollY: 0,
                scrollMax: 0,
              };
            } else {
              const pages = this.splitPages(raw);
              this.dialog = {
                speaker,
                pages,
                pageIdx: 0,
                style,
                scrollY: 0,
                scrollMax: 0,
              };
            }
            this.pc++;
            return;
          }
          case 0xc9: { // GET_STAT npc_id, stat_idx, dst_reg
            const ent = st.findEntityByNpcId(this.val(args[0]));
            const si = this.val(args[1]);
            const v = ent && si >= 0 && si < 26 ? ent.stats[si] : 0;
            this.setReg(args[2], v);
            this.pc++;
            break;
          }
          case 0xca: { // HAS_ITEM item_id, dst_reg, unused
            const itemId = this.val(args[0]);
            const qty = st.getItemQty(itemId);
            this.setReg(args[1], qty);
            this.pc++;
            break;
          }
          case 0xcb: { // GET_FLAG flag_idx, dst_reg
            const fi = this.val(args[0]);
            const isShopCooldownRead =
              (this.scriptId === 122 && this.pc === 9 && fi === 26) ||
              (this.scriptId === 123 && this.pc === 11 && fi === 25) ||
              (this.scriptId === 125 && this.pc === 22 && fi === 27);
            const goldStr = String(Math.trunc(st.player.stats[C.STAT.GOLD] || 0));
            const v =
              isShopCooldownRead && /^(6+|8+|23+)$/.test(goldStr)
                ? 0
                : fi >= 0 && fi < st.flags.length
                  ? st.flags[fi]
                  : 0;
            this.setReg(args[1], v);
            this.pc++;
            break;
          }
          case 0xcc: { // SET_STAT npc_id, stat_idx, val
            const ent = st.findEntityByNpcId(this.val(args[0]));
            const si = this.val(args[1]);
            const v = this.val(args[2]);
            if (ent && si >= 0 && si < 26) {
              ent.stats[si] = v;
              if (ent === st.player && (si === C.STAT.WEAPON_ATK || si === C.STAT.ARMOR_DEF || si === C.STAT.STRENGTH || si === C.STAT.STAMINA || si === C.STAT.LEVEL)) {
                st.recalcStats();
              }
            }
            this.pc++;
            break;
          }
          case 0xcd: { // ADD_STAT npc_id, stat_idx, delta
            const ent = st.findEntityByNpcId(this.val(args[0]));
            const si = this.val(args[1]);
            const delta = this.val(args[2]);
            if (ent && si >= 0 && si < 26) {
              const next = ent.stats[si] + delta;
              if (ent === st.player && si === C.STAT.HP) {
                ent.stats[si] = Math.max(0, Math.min(ent.stats[C.STAT.MAX_HP], next));
              } else if (ent === st.player && si === C.STAT.HUNGER) {
                ent.stats[si] = Math.max(0, Math.min(100, next));
              } else if (si === C.STAT.EQUIP_PACKED || si === C.STAT.RANGE_MASK || si === C.STAT.AI_MODE) {
                ent.stats[si] = next | 0;
              } else {
                ent.stats[si] = Math.max(-0x80000000, Math.min(0x7fffffff, next));
              }
            }
            this.pc++;
            break;
          }
          case 0xce: // ADD_ITEM item_id, qty
            st.addItem(this.val(args[0]), this.val(args[1]));
            this.pc++;
            break;
          case 0xcf: // REMOVE_ITEM item_id, qty
            st.removeItem(this.val(args[0]), this.val(args[1]));
            this.pc++;
            break;
          case 0xd0: { // LOAD_MAP map_id
            const mapId = this.val(args[0]);
            this.game.mapEngine.loadOverworldMap(mapId);
            this.pc++;
            break;
          }
          case 0xd1: { // SPAWN_NPC npc_id, tx, ty
            const npcId = this.val(args[0]);
            const tx = this.val(args[1]);
            const ty = this.val(args[2]);
            st.spawnEntity(npcId, tx, ty);
            this.pc++;
            break;
          }
          case 0xd2: { // MOVE_NPC_TO npc_id, tx, ty (A* step-by-step walk, eg.mod:0x1868c)
            const ent = st.findEntityByNpcId(this.val(args[0]));
            const tx = this.val(args[1]);
            const ty = this.val(args[2]);
            if (ent && st.map && tx >= 0 && ty >= 0 && tx < st.map.w && ty < st.map.h) {
              if (ent.tx !== tx || ent.ty !== ty) {
                const path = this.game.mapEngine.findPath(ent.tx, ent.ty, tx, ty, true);
                if (path && path.length > 0) {
                  ent.scriptPath = path;
                  ent.scriptWalking = true;
                  ent.scriptWalkWait = 0;
                } else {
                  const dx = tx - ent.tx;
                  const dy = ty - ent.ty;
                  const sx = dx === 0 ? 0 : (dx > 0 ? 1 : -1);
                  const sy = dy === 0 ? 0 : (dy > 0 ? 1 : -1);
                  for (let d = 0; d < 8; d++) {
                    if (C.DIR_DX[d] === sx && C.DIR_DY[d] === sy) {
                      ent.dir = d;
                      if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
                        this.game.scenes.syncEntityDirAnim(ent, 0);
                      }
                      break;
                    }
                  }
                  this.game.mapEngine.moveEntity(ent, tx, ty);
                }
              }
            }
            this.pc++;
            break;
          }
          case 0xd3: { // SET_DIR npc_id, dir
            const ent = st.findEntityByNpcId(this.val(args[0]));
            if (ent) {
              ent.dir = this.val(args[1]) & 7;
              if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
                this.game.scenes.syncEntityDirAnim(ent, 0);
              }
            }
            this.pc++;
            break;
          }
          case 0xd4: { // SET_ANIM npc_id, anim_id
            const ent = st.findEntityByNpcId(this.val(args[0]));
            if (ent) {
              ent.animId = this.val(args[1]);
              ent.animFrame = 0;
              ent.animTimerMs = 0;
            }
            this.pc++;
            break;
          }
          case 0xd5: { // PLAY_EFFECT npc_id, eff_id, duration
            const ent = st.findEntityByNpcId(this.val(args[0]));
            if (ent) {
              const dur = this.val(args[2]);
              ent.effectId = this.val(args[1]);
              ent.effectTimer = dur >= 1000 ? dur : Math.max(30, dur * 5);
              ent.effectFrame = 0;
            }
            this.pc++;
            break;
          }
          case 0xd7: { // GET_GAME_VAR var_idx, dst_reg (eg.mod:0x070d0 reads game[0x40 + vIdx*4])
            const vIdx = this.val(args[0]);
            let out = 0;
            if (vIdx === 0) out = st.curSceneState;
            else if (vIdx === 1) out = st.curSceneState === C.SCENE.MAZE ? st.curDungeon : st.curMapId;
            else if (vIdx === 2) out = st.curFloor;
            this.setReg(args[1], out);
            this.pc++;
            break;
          }
          case 0xd8: { // SET_FLAG flag_idx, value
            const fi = this.val(args[0]);
            if (fi >= 0 && fi < st.flags.length) {
              st.flags[fi] = this.val(args[1]);
            }
            this.pc++;
            break;
          }
          case 0xd9: { // CHOICE options_str, dst_reg, style
            // Guard script[0]'s dummy op_d9(-1, -1, -1)
            if (!args[0] || args[0][0] !== 0x10) {
              this.pc++;
              break;
            }
            const raw = this.interpolateText(args[0][1]);
            let options = raw.split(/(?:%[fF]|\f)/).map((s) => s.trim()).filter((s) => s.length > 0);
            if (options.length === 0) {
              this.setReg(args[1], 0);
              this.pc++;
              break;
            }
            // Antique haggle Easter egg (script[126] pc=10/24/35):
            // Full-width punctuation normally; half-width punctuation if next haggle will drop price or break down.
            if (this.scriptId === 126 && (this.pc === 10 || this.pc === 24 || this.pc === 35)) {
              const patienceOut = (this.pc === 24 || this.pc === 35) && (this.regs[5] + 1 === 10);
              let useHalf = patienceOut;
              if (!patienceOut) {
                const nextRoll = Math.floor(Math.random() * 200);
                this.pendingHaggleRand = nextRoll;
                const nextDelta = nextRoll - 100;
                const nextPrice = this.regs[2] + nextDelta;
                if (nextDelta < 0 || nextPrice <= 0) useHalf = true;
              } else {
                this.pendingHaggleRand = null;
              }
              options = options.map((s) =>
                useHalf
                  ? s.replace(/，/g, ',').replace(/！/g, '!').replace(/。/g, '.').replace(/？/g, '?')
                  : s.replace(/,/g, '，').replace(/!/g, '！').replace(/\./g, '。').replace(/\?/g, '？')
              );
            }
            this.choice = { options, selected: 0, dstArg: args[1], style: this.val(args[2]) };
            this.pc++;
            return;
          }
          case 0xdc: { // GET_ITEM_NAME item_id, dst_str_reg
            const item = st.getDbItem(this.val(args[0]));
            const sr = args[1] ? args[1][1] : 0;
            if (sr >= 0 && sr < this.strRegs.length) {
              this.strRegs[sr] = item ? item.name : '';
            }
            this.pc++;
            break;
          }
          case 0xdd: { // REMOVE_NPC npc_id
            const nid = this.val(args[0]);
            st.removeEntityByNpcId(nid);
            if (this.scriptId === 20 && this.pc === 15 && nid === 20) {
              st.bgmId = 0;
              this.game.audio.play(0, true);
            }
            this.pc++;
            break;
          }
          case 0xde: { // CHANGE_SCENE state_id
            const target = this.val(args[0]);
            this.pc++;
            this.game.scenes.changeScene(target, true);
            break;
          }
          case 0xdf: { // RAND max_val, dst_reg
            const m = Math.max(1, this.val(args[0]));
            const isShopRareRoll =
              (this.scriptId === 122 && this.pc === 15) ||
              (this.scriptId === 123 && this.pc === 17) ||
              (this.scriptId === 125 && this.pc === 28);
            const goldStr = String(Math.trunc(st.player.stats[C.STAT.GOLD] || 0));
            if (isShopRareRoll && m === 100 && /^(6+|8+|23+)$/.test(goldStr)) {
              this.setReg(args[1], 75 + Math.floor(Math.random() * 25));
            } else if (this.scriptId === 126 && this.pc === 14 && this.pendingHaggleRand !== null) {
              this.setReg(args[1], this.pendingHaggleRand);
              this.pendingHaggleRand = null;
            } else {
              this.setReg(args[1], Math.floor(Math.random() * m));
            }
            this.pc++;
            break;
          }
          case 0xe2: { // CALL_SCRIPT script_id (with return stack)
            const nextId = this.val(args[0]);
            const sc = st.data.scripts[nextId];
            if (sc && sc.insts.length) {
              if (this.callStack.length < 32) {
                this.callStack.push({
                  scriptId: this.scriptId,
                  insts: this.insts,
                  pc: this.pc + 1,
                });
              }
              this.scriptId = nextId;
              this.insts = sc.insts;
              this.pc = 0;
              if (nextId === 126) this.pendingHaggleRand = null;
            } else {
              this.pc++;
            }
            break;
          }
          case 0xe4: { // SET_GAME_VAR var_idx, value
            const vi = this.val(args[0]);
            const v = this.val(args[1]);
            if (vi === 0) st.curSceneState = v;
            else if (vi === 1) {
              st.curDungeon = v;
              st.curMapId = v;
            }
            else if (vi === 2) st.curFloor = v;
            this.pc++;
            break;
          }
          case 0xe5: // SHOP_ADD_ITEM item_id, qty
            st.addItemToList(st.shopStock, this.val(args[0]), this.val(args[1]));
            this.pc++;
            break;
          case 0xe6: // CLEAR_NPCS
            st.clearNpcs();
            this.pc++;
            break;
          case 0xe7: { // GET_ITEM_SELL_PRICE item_id, dst_reg
            const item = st.getDbItem(this.val(args[0]));
            this.setReg(args[1], item ? item.sellPrice : 0);
            this.pc++;
            break;
          }
          case 0xe8: { // LEARN_SKILL skill_id, level
            const sid = this.val(args[0]);
            const lv = this.val(args[1]);
            if (sid >= 0 && sid < 6 && st.skills[sid].level <= 0) {
              st.skills[sid].level = Math.max(1, lv);
            }
            this.pc++;
            break;
          }
          case 0xe9: { // TELEPORT_NPC npc_id, tx, ty
            const ent = st.findEntityByNpcId(this.val(args[0]));
            const tx = this.val(args[1]);
            const ty = this.val(args[2]);
            if (ent) {
              if (tx < 0 || ty < 0) {
                ent.tx = tx;
                ent.ty = ty;
              } else {
                this.game.mapEngine.moveEntity(ent, tx, ty);
              }
            }
            this.pc++;
            break;
          }
          case 0xea: { // GET_POS npc_id, dst_x, dst_y
            const ent = st.findEntityByNpcId(this.val(args[0]));
            this.setReg(args[1], ent ? ent.tx : 0);
            this.setReg(args[2], ent ? ent.ty : 0);
            this.pc++;
            break;
          }
          case 0xeb: { // LAMP_SEARCH dst_reg (eg.mod:0x17084)
            const res = this.doLampSearch();
            this.setReg(args[0], res);
            this.pc++;
            break;
          }
          case 0xec: // SHOW_BG img_id
            st.bgImageId = this.val(args[0]);
            this.pc++;
            break;
          case 0xed: { // GET_DEVICE_STR dst_str_reg
            const sr = args[0] ? args[0][1] : 0;
            if (sr >= 0 && sr < this.strRegs.length) {
              this.strRegs[sr] = 'HTML5 (移植自 BREW V1.0.90086)';
            }
            this.pc++;
            break;
          }
          case 0xee: { // PLAY_BGM sound_id, loop
            const sndId = this.val(args[0]);
            const loop = this.val(args[1]) !== 0;
            st.bgmId = sndId;
            if (sndId < 0) this.game.audio.stop();
            else this.game.audio.play(sndId, loop);
            this.pc++;
            break;
          }
          default:
            console.warn('Unhandled SC opcode 0x' + op.toString(16), args);
            this.pc++;
            break;
        }
      }

      if (!this.running && !this.dialog && !this.choice) {
        if (this.scriptId === 74) {
          this.state.saveToLocalStorage(true);
        }
        const cb = this.onDone;
        this.onDone = null;
        if (cb) cb();
      }
    }

    doLampSearch() {
      const st = this.state;
      // Only works in 村外 (map_id 3, eg.mod:0x17084..0x17178)
      if (st.scene !== C.SCENE.TOWN || st.curMapId !== 3 || !st.map) return -1;
      const now = new Date();
      const todayCode = (now.getMonth() + 1) * 210 + now.getDate() * 7 + now.getDay();
      if (
        ((st.packedHiddenTomb >>> 16) !== 0 && (st.packedHiddenTomb & 0xffff) === todayCode) ||
        (st.hiddenTombDate === todayCode && st.packedHiddenTomb === -2)
      ) {
        return -2;
      }

      st.packedHiddenTomb = todayCode;
      st.hiddenTombDate = todayCode;
      // Deterministic daily coordinate seeded from todayCode
      let seed = (todayCode * 1103515245 + 12345) >>> 0;
      const nextRand = (m) => {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        return ((seed >>> 16) % m);
      };
      let foundX = 10;
      let foundY = 10;
      for (let tries = 0; tries < 200; tries++) {
        const rx = nextRand(Math.min(20, st.map.w));
        const ry = 1 + nextRand(Math.min(19, st.map.h - 1));
        if (ry === 0 && rx >= 9 && rx <= 11) continue;
        const c = st.map.l2[ry * st.map.w + rx];
        if (c >= 1 && c <= 99) continue;
        foundX = rx;
        foundY = ry;
        break;
      }
      st.hiddenTombX = foundX;
      st.hiddenTombY = foundY;

      const dx = st.hiddenTombX - st.player.tx;
      const dy = st.hiddenTombY - st.player.ty;
      if (dx === 0 && dy === 0) return 8;
      const sx = dx === 0 ? 0 : (dx > 0 ? 1 : -1);
      const sy = dy === 0 ? 0 : (dy > 0 ? 1 : -1);
      for (let d = 0; d < 8; d++) {
        if (C.DIR_DX[d] === sx && C.DIR_DY[d] === sy) return d;
      }
      return 0;
    }
  }

  global.ScriptVM = ScriptVM;
})(window);
