// 《神墓》 Web/HTML5 Port — Roguelike Combat, Skills, Items, Buffs, Hunger & Enemy AI
(function (global) {
  'use strict';
  const C = global.ShenmuConst;

  class CombatEngine {
    constructor(game) {
      this.game = game;
      this.state = game.state;
    }

    rand(n) {
      return n <= 0 ? 0 : Math.floor(Math.random() * n);
    }

    getHungerMult() {
      const h = this.state.player.stats[C.STAT.HUNGER];
      if (h < 40) return 6;
      if (h >= 41 && h <= 69) return 8;
      return 10;
    }

    isWallCell(x, y) {
      const st = this.state;
      if (!st.map || x < 0 || y < 0 || x >= st.map.w || y >= st.map.h) return true;
      const c = st.map.l2[y * st.map.w + x];
      return c >= 1 && c <= 99;
    }

    // Check 1-tile step/attack corner clearance (eg.mod:0x13de8)
    canStepFromTo(ax, ay, tx, ty) {
      const st = this.state;
      if (!st.map || tx < 0 || ty < 0 || tx >= st.map.w || ty >= st.map.h) return false;
      const dest = st.map.l2[ty * st.map.w + tx];
      if (dest >= 1 && dest <= 99) return false;
      if (Math.abs(ax - tx) === 1 && this.isWallCell(tx, ay)) return false;
      if (Math.abs(ay - ty) === 1 && this.isWallCell(ax, ty)) return false;
      return true;
    }

    // Return ray direction 0..7 if target is reachable with wall/corner LOS, else -1 (eg.mod:0x17448)
    checkAttackRay(attacker, target, maskOverride = null) {
      const st = this.state;
      if (!st.map) return -1;
      const mask = maskOverride !== null ? maskOverride : (attacker.stats[C.STAT.RANGE_MASK] || 0);
      const dx = target.tx - attacker.tx;
      const dy = target.ty - attacker.ty;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);
      if (adx === 0 && ady === 0) return -1;
      const sx = dx === 0 ? 0 : (dx > 0 ? 1 : -1);
      const sy = dy === 0 ? 0 : (dy > 0 ? 1 : -1);
      let targetDir = -1;
      for (let d = 0; d < 8; d++) {
        if (C.DIR_DX[d] === sx && C.DIR_DY[d] === sy) {
          targetDir = d;
          break;
        }
      }
      if (targetDir === -1) return -1;

      // Branch 1: Thrown items (RANGE_MASK & 1), up to 5 tiles along 8-dir ray
      if (mask & 1) {
        if (dx !== 0 && dy !== 0 && adx !== ady) return -1;
        const dist = Math.max(adx, ady);
        if (dist > 5) return -1;
        let pierce = (mask & 16) ? 1 : 0;
        for (let s = 1; s <= dist; s++) {
          const cx = attacker.tx + sx * s;
          const cy = attacker.ty + sy * s;
          if (cx < 0 || cy < 0 || cx >= st.map.w || cy >= st.map.h) return -1;
          const cell = st.map.l2[cy * st.map.w + cx];
          if (cell >= 1 && cell <= 99) return -1;
          if (cell === 100 + target.idx) return targetDir;
          if (cell >= 100) {
            if (pierce > 0) pierce--;
            else return -1;
          }
        }
        return -1;
      }

      // Branch 2: Melee distance 1 (blocks diagonal across wall corners)
      if (adx <= 1 && ady <= 1) {
        if (this.canStepFromTo(attacker.tx, attacker.ty, target.tx, target.ty)) {
          return targetDir;
        }
      }

      // Branch 3: Melee distance 2 (RANGE_MASK & 16), blocks if middle tile is a wall
      if (!(mask & 16)) return -1;
      if (dx !== 0 && dy !== 0 && adx !== ady) return -1;
      if (Math.max(adx, ady) > 2) return -1;
      if (this.isWallCell(attacker.tx + sx, attacker.ty + sy)) return -1;
      return targetDir;
    }

    // Check if target is within attacker's weapon range/direction (eg.mod:0x173d4)
    inAttackRange(attacker, target, dirOverride = null, maskOverride = null) {
      const targetDir = this.checkAttackRay(attacker, target, maskOverride);
      if (targetDir < 0) return false;
      const dir = (dirOverride !== null ? dirOverride : attacker.dir) & 7;
      const mask = maskOverride !== null ? maskOverride : (attacker.stats[C.STAT.RANGE_MASK] || 0);
      if (targetDir === dir) return true;
      if (mask & 8) {
        const diff = Math.abs(targetDir - dir);
        if (diff === 1 || diff === 7) return true;
      }
      return false;
    }

    getAttackPreviewTiles(dir, maskOverride = null) {
      const st = this.state;
      if (!st.map) return [];
      const p = st.player;
      const mask = maskOverride !== null ? maskOverride : (p.stats[C.STAT.RANGE_MASK] || 0);
      const baseDir = dir & 7;
      const dirs = [baseDir];
      if ((mask & 8) && !(mask & 1)) {
        dirs.push((baseDir + 7) & 7, (baseDir + 1) & 7);
      }
      const seen = new Set();
      const out = [];
      const pushTile = (tx, ty) => {
        if (tx < 0 || ty < 0 || tx >= st.map.w || ty >= st.map.h) return;
        const key = `${tx},${ty}`;
        if (seen.has(key)) return;
        seen.add(key);
        const cell = st.map.l2[ty * st.map.w + tx];
        out.push({ tx, ty, hasEnemy: cell >= 101 });
      };

      for (const d of dirs) {
        const sx = C.DIR_DX[d];
        const sy = C.DIR_DY[d];
        if (mask & 1) {
          for (let s = 1; s <= 5; s++) {
            const tx = p.tx + sx * s;
            const ty = p.ty + sy * s;
            if (this.isWallCell(tx, ty)) break;
            pushTile(tx, ty);
            if (st.map.l2[ty * st.map.w + tx] >= 101) break;
          }
        } else {
          const x1 = p.tx + sx;
          const y1 = p.ty + sy;
          const midWall = this.isWallCell(x1, y1);
          if (this.canStepFromTo(p.tx, p.ty, x1, y1) || ((mask & 16) && !midWall)) {
            pushTile(x1, y1);
          }
          if ((mask & 16) && !midWall) {
            const x2 = p.tx + sx * 2;
            const y2 = p.ty + sy * 2;
            if (x2 >= 0 && y2 >= 0 && x2 < st.map.w && y2 < st.map.h && !this.isWallCell(x2, y2)) {
              pushTile(x2, y2);
            }
          }
        }
      }
      return out;
    }

    breakDisguise() {
      if (this.state.disguiseDbsiId >= 0 || this.state.disguiseNpcId >= 0) {
        this.state.disguiseNpcId = -1;
        this.state.disguiseDbsiId = -1;
        this.state.addToast('鬼画符效果解除');
      }
    }

    // Player tries to step in direction d (0..7)
    playerMove(dir) {
      const st = this.state;
      const p = st.player;
      p.dir = dir & 7;
      const nx = p.tx + C.DIR_DX[p.dir];
      const ny = p.ty + C.DIR_DY[p.dir];
      if (!st.map || nx < 0 || ny < 0 || nx >= st.map.w || ny >= st.map.h) {
        p.walkAnimFrames = 0;
        if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
          this.game.scenes.syncEntityDirAnim(p, 0);
          p.animFrame = 0;
          p.animTimerMs = 0;
        }
        return false;
      }

      const cell = st.map.l2[ny * st.map.w + nx];
      if (cell >= 101) {
        p.walkAnimFrames = 0;
        if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
          this.game.scenes.syncEntityDirAnim(p, 0);
          p.animFrame = 0;
          p.animTimerMs = 0;
        }
        // Bump into enemy -> normal melee attack (unless blocked by diagonal wall corner)
        if (st.scene === C.SCENE.MAZE) {
          const target = st.findEntityByIdx(cell - 100);
          if (!target || this.checkAttackRay(p, target) < 0) {
            return false;
          }
          this.playerNormalAttack();
          return true;
        }
        // In town bump -> talk to NPC
        const npc = st.findEntityByIdx(cell - 100);
        if (npc) {
          npc.dir = (p.dir + 4) & 7;
          if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
            this.game.scenes.syncEntityDirAnim(npc, 0);
          }
          const info = st.getDbNpc(npc.npcId);
          if (info && info.scriptId > 0) this.game.vm.start(info.scriptId);
        }
        return false;
      }
      if (cell !== 0 || !this.canStepFromTo(p.tx, p.ty, nx, ny)) {
        p.walkAnimFrames = 0;
        if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
          this.game.scenes.syncEntityDirAnim(p, 0);
          p.animFrame = 0;
          p.animTimerMs = 0;
        }
        return false;
      }

      this.game.mapEngine.moveEntity(p, nx, ny);
      if (st.scene === C.SCENE.MAZE) {
        this.game.mapEngine.revealMazeAround(nx, ny);
      }
      p.walkAnimFrames = 12;
      if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
        this.game.scenes.syncEntityDirAnim(p, 4);
      }
      this.game.audio.playSfx('step');
      if (st.scene === C.SCENE.MAZE) {
        this.endPlayerTurn(0, true);
      }
      return true;
    }

    playerNormalAttack() {
      const st = this.state;
      const p = st.player;
      p.walkAnimFrames = 0;
      if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
        this.game.scenes.syncEntityDirAnim(p, 8);
      }
      this.breakDisguise();
      const mult = this.getHungerMult();
      let hitAny = false;

      for (let i = 1; i < st.entities.length; i++) {
        const e = st.entities[i];
        if (!e.alive) continue;
        if (!this.inAttackRange(p, e)) continue;
        hitAny = true;
        let base = p.stats[C.STAT.ATK] - e.stats[C.STAT.DEF];
        if (base <= 0) base = 1;
        const spread = Math.trunc(base / 5);
        let dmg = base + this.rand(spread) * 2 - spread;
        dmg = Math.max(1, Math.trunc((dmg * mult) / 10));
        if (e.buffs[C.BUFF.SLEEP] > 0) {
          e.buffs[C.BUFF.SLEEP] = 0;
          e.effectId = 0;
          e.effectTimer = 0;
        }
        this.dealDamageToEnemy(e, dmg);
      }

      if (!hitAny) {
        st.addFloatingText(p.tx + C.DIR_DX[p.dir], p.ty + C.DIR_DY[p.dir], '空', '#bbb');
      } else {
        this.game.audio.playSfx('hit');
      }
      this.endPlayerTurn(0);
    }

    dealDamageToEnemy(e, dmg) {
      const st = this.state;
      e.stats[C.STAT.HP] = Math.max(0, e.stats[C.STAT.HP] - dmg);
      e.hitFlash = 8;
      st.addFloatingText(e.tx, e.ty, `-${dmg}`, '#ff6b6b');
    }

    getSkillHpCost(skillId, lv) {
      if (skillId <= 2) return lv * 2;
      if (skillId === 3) return Math.max(1, 10 - lv);
      if (skillId === 4) return lv * 10;
      if (skillId === 5) return 20 + lv * 10;
      return 0;
    }

    addSkillXp(skillId) {
      const st = this.state;
      const sk = st.skills[skillId];
      if (!sk || sk.level >= 5) return;
      sk.xp++;
      if (sk.xp >= 10 + sk.level * 5) {
        sk.level++;
        sk.xp = 0;
        const info = st.getDbSkill(skillId);
        st.addToast(`${info ? info.name : '技能'} 提升至等级${sk.level}!`);
      }
    }

    useSkill(skillId) {
      const st = this.state;
      if (st.scene !== C.SCENE.MAZE) {
        st.addToast('只能在迷宫中使用技能');
        return false;
      }
      if (skillId < 0 || skillId >= 6) return false;
      const sk = st.skills[skillId];
      if (!sk || sk.level <= 0) {
        st.addToast('尚未学会该技能');
        return false;
      }
      const lv = sk.level;
      const cost = this.getSkillHpCost(skillId, lv);
      const p = st.player;
      if (p.stats[C.STAT.HP] <= cost) {
        st.addToast('生命值不足，无法使用');
        return false;
      }
      this.breakDisguise();
      const mult = this.getHungerMult();

      let hitCount = 0;
      if (skillId === 0) {
        // 凌波微步: teleport to random walkable floor tile
        for (let tries = 0; tries < 200; tries++) {
          const rx = 1 + this.rand(st.map.w - 2);
          const ry = 1 + this.rand(st.map.h - 2);
          if (this.game.mapEngine.isWalkable(rx, ry)) {
            this.game.mapEngine.moveEntity(p, rx, ry);
            this.game.mapEngine.revealMazeAround(rx, ry);
            break;
          }
        }
        st.addFloatingText(p.tx, p.ty, '瞬移!', '#70e1f5');
        this.addSkillXp(0);
      } else {
        if (skillId !== 3 && this.game.scenes && this.game.scenes.syncEntityDirAnim) {
          p.walkAnimFrames = 0;
          this.game.scenes.syncEntityDirAnim(p, 8);
        }
        for (let i = 1; i < st.entities.length; i++) {
          const e = st.entities[i];
          if (!e.alive) continue;
          if (skillId === 3) {
            // 玄奘经: AoE Chebyshev <= 2 sleep (eg.mod:0x0f5f8..0x0f7b4 + 0x0f9f8..0x0fa04)
            if (Math.abs(p.tx - e.tx) <= 2 && Math.abs(p.ty - e.ty) <= 2) {
              hitCount++;
              if (e.buffs[C.BUFF.SLEEP] > 0) {
                e.buffs[C.BUFF.SLEEP] = 0;
                e.effectId = 0;
                e.effectTimer = 0;
              }
              if (this.rand(100) < 80) {
                e.buffs[C.BUFF.SLEEP] = lv + 1;
                e.effectId = 8;
                e.effectTimer = 180;
                st.addFloatingText(e.tx, e.ty, '昏睡!', '#a0c4ff');
              }
              this.addSkillXp(3);
            }
          } else if (this.inAttackRange(p, e, null, 0)) {
            hitCount++;
            if (e.buffs[C.BUFF.SLEEP] > 0) {
              e.buffs[C.BUFF.SLEEP] = 0;
              e.effectId = 0;
              e.effectTimer = 0;
            }
            if (skillId === 1) {
              // 拈花指
              const dmg = Math.max(1, Math.trunc((lv * 3 * mult) / 10));
              this.dealDamageToEnemy(e, dmg);
              if (this.rand(100) < 30 + lv * 4) {
                e.buffs[C.BUFF.STUN] = 1 + Math.trunc(lv / 3);
                e.effectId = 2;
                e.effectTimer = 180;
                st.addFloatingText(e.tx, e.ty, '定身!', '#ffd166');
              }
            } else if (skillId === 2) {
              // 狂斩
              const base = Math.max(1, p.stats[C.STAT.ATK] - e.stats[C.STAT.DEF]);
              const raw = base + lv * 2 + this.rand(lv * lv * 2);
              const dmg = Math.max(1, Math.trunc((raw * mult) / 10));
              this.dealDamageToEnemy(e, dmg);
            } else if (skillId === 4) {
              // 舍命一击 (ignores DEF)
              const raw = p.stats[C.STAT.ATK] + lv * 10;
              const dmg = Math.max(1, Math.trunc((raw * mult) / 10));
              this.dealDamageToEnemy(e, dmg);
            } else if (skillId === 5) {
              // 如来神掌 (knockback up to lv tiles + massive dmg)
              const d = p.dir & 7;
              let kx = e.tx;
              let ky = e.ty;
              for (let s = 1; s <= lv; s++) {
                const tx = e.tx + C.DIR_DX[d] * s;
                const ty = e.ty + C.DIR_DY[d] * s;
                if (this.game.mapEngine.isWalkable(tx, ty)) {
                  kx = tx;
                  ky = ty;
                } else break;
              }
              if (kx !== e.tx || ky !== e.ty) {
                this.game.mapEngine.moveEntity(e, kx, ky);
              }
              const raw = 40 + lv * 20;
              const dmg = Math.max(1, Math.trunc((raw * mult) / 10));
              this.dealDamageToEnemy(e, dmg);
            }
            this.addSkillXp(skillId);
          }
        }
        if (hitCount === 0) {
          st.addFloatingText(p.tx + C.DIR_DX[p.dir & 7], p.ty + C.DIR_DY[p.dir & 7], '空', '#bbb');
        } else {
          this.game.audio.playSfx('hit');
        }
      }

      this.endPlayerTurn(skillId === 0 || hitCount > 0 ? cost : 0);
      return true;
    }

    executeThrownItem(itemId, dir) {
      const st = this.state;
      const p = st.player;
      if (st.scene !== C.SCENE.MAZE || st.getItemQty(itemId) <= 0) return false;
      p.dir = dir & 7;
      p.walkAnimFrames = 0;
      if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
        this.game.scenes.syncEntityDirAnim(p, 8);
      }
      this.breakDisguise();
      const targets = [];
      for (let i = 1; i < st.entities.length; i++) {
        const e = st.entities[i];
        if (e.alive && this.inAttackRange(p, e, null, 1)) {
          targets.push(e);
        }
      }
      st.removeItem(itemId, 1);
      if (!targets.length) {
        st.addToast('没有击中怪物');
      } else {
        for (const target of targets) {
          if (itemId === 11) {
            target.buffs[C.BUFF.BURN] = 3;
            st.addFloatingText(target.tx, target.ty, '灼烧!', '#ff922b');
          } else if (itemId === 15) {
            const roll = 1 + this.rand(5);
            const eAtk = Math.max(1, target.stats[C.STAT.ATK]);
            const dmg = roll < 4 ? Math.max(1, Math.trunc(eAtk / roll)) : Math.max(1, eAtk * (roll - 2));
            this.dealDamageToEnemy(target, dmg);
          } else if (itemId === 18) {
            const dmg = 10 + (target.buffs[C.BUFF.BURN] > 0 ? 25 : 0);
            this.dealDamageToEnemy(target, dmg);
          } else if (itemId === 19) {
            const dmg = 20 + (target.buffs[C.BUFF.BURN] > 0 ? 50 : 0);
            this.dealDamageToEnemy(target, dmg);
          }
        }
      }
      this.endPlayerTurn(0);
      return true;
    }

    // Use item from bag (handles equipment, consumables, talismans, key items)
    useItem(itemId) {
      const st = this.state;
      const worldScene = st.scene === C.SCENE.BAG ? st.prevScene : st.scene;
      const item = st.getDbItem(itemId);
      if (!item || st.getItemQty(itemId) <= 0) return false;

      // Weapon (flags == 7) or Armor (flags == 11) -> equip (eg.mod:0x16260..0x1629c)
      if (item.flags === 7) {
        const oldW = st.getEquippedWeaponId();
        st.removeItem(item.id, 1);
        if (oldW > 0) st.addItem(oldW, 1);
        st.setEquipped(item.id, st.getEquippedArmorId());
        if (item.scriptId > 0) this.game.vm.start(item.scriptId);
        st.recalcStats();
        st.addToast(`已装备 ${item.name}`);
        return true;
      }
      if (item.flags === 11) {
        const oldA = st.getEquippedArmorId();
        st.removeItem(item.id, 1);
        if (oldA > 0) st.addItem(oldA, 1);
        st.setEquipped(st.getEquippedWeaponId(), item.id);
        if (item.scriptId > 0) this.game.vm.start(item.scriptId);
        st.recalcStats();
        st.addToast(`已装备 ${item.name}`);
        return true;
      }

      if (itemId !== 13) {
        st.lampBackdoorCount = 0;
      }

      // Key item: 家传古灯 (13)
      if (itemId === 13) {
        if (worldScene !== C.SCENE.TOWN || st.curMapId !== 3) {
          st.lampBackdoorCount = 0;
          st.addToast('只能在村外使用家传古灯');
          return false;
        }
        const onSeal = st.player.tx === 10 && st.player.ty === 13;
        if (onSeal) {
          st.lampBackdoorCount = (st.lampBackdoorCount || 0) + 1;
          if (st.lampBackdoorCount >= 10) {
            st.lampBackdoorCount = 0;
            if (this.game.scenes) {
              if (this.game.scenes.cancelAutoPath) this.game.scenes.cancelAutoPath();
              this.game.scenes.aimMode = false;
              this.game.scenes.pendingThrownItem = 0;
            }
            st.debugShopActive = true;
            const rows = (st.data && st.data.db && st.data.db.dbitem && st.data.db.dbitem.data) || [];
            st.shopStock = rows.filter((r) => r && r[0] > 0).map((r) => ({ id: r[0], qty: 99 }));
            st.prevScene = C.SCENE.TOWN;
            st.scene = C.SCENE.SHOP_BUY;
            st.menuCursor = 0;
            st.menuScroll = 0;
            st.menuSub = null;
            if (this.game.audio && this.game.audio.playSfx) this.game.audio.playSfx('select');
            return true;
          }
        } else {
          st.lampBackdoorCount = 0;
        }
        if (st.scene === C.SCENE.BAG) st.scene = worldScene;
        this.game.vm.start(item.scriptId);
        return true;
      }

      // Return talisman: 救急符 (70)
      if (itemId === 70) {
        if (worldScene !== C.SCENE.MAZE) {
          st.addToast('现在不能使用');
          return false;
        }
        st.removeItem(itemId, 1);
        this.game.vm.start(63);
        return true;
      }

      // Teleport scrolls (20, 21, 22, 25) — Town only, consume when standing on purple seal (10,13) in 村外
      if (itemId === 20 || itemId === 21 || itemId === 22 || itemId === 25) {
        if (worldScene !== C.SCENE.TOWN) {
          st.addToast('现在不能使用');
          return false;
        }
        const onSeal = st.curMapId === 3 && st.player.tx === 10 && st.player.ty === 13;
        if (st.scene === C.SCENE.BAG) st.scene = worldScene;
        if (onSeal) st.removeItem(itemId, 1);
        this.game.vm.start(item.scriptId);
        return true;
      }

      // Combat / Buff items
      const p = st.player;
      const inMaze = worldScene === C.SCENE.MAZE;
      if (itemId === 6) {
        // 聚元丹: +20% stamina for 10 turns (Maze only)
        if (!inMaze) { st.addToast('只能在迷宫中使用'); return false; }
        const MAX_INT32 = 0x7fffffff;
        const curSta = p.stats[C.STAT.STAMINA];
        const rawBonus = Math.trunc((curSta * 20) / 100);
        const bonus = Math.max(0, Math.min(rawBonus, MAX_INT32 - curSta));
        p.buffs[C.BUFF.STA_UP] = 10;
        p.stats[C.STAT.STAMINA] = Math.min(MAX_INT32, curSta + bonus);
        st.staPillBonus = Math.min(MAX_INT32, st.staPillBonus + bonus);
        st.recalcStats();
        st.addToast(`体力上升 ${bonus}`);
        if (st.staPillBonus > Math.trunc((p.stats[C.STAT.STAMINA] * 4) / 10)) {
          p.stats[C.STAT.HP] = Math.max(1, p.stats[C.STAT.HP] - Math.trunc(p.stats[C.STAT.HP] / 2));
          st.addToast('补药多吃对身体有害');
        }
        st.removeItem(itemId, 1);
        this.endPlayerTurn(0);
        return true;
      }
      if (itemId === 7) {
        // 大力丸: +20% strength for 10 turns (Maze only)
        if (!inMaze) { st.addToast('只能在迷宫中使用'); return false; }
        const MAX_INT32 = 0x7fffffff;
        const curStr = p.stats[C.STAT.STRENGTH];
        const rawBonus = Math.trunc((curStr * 20) / 100);
        const bonus = Math.max(0, Math.min(rawBonus, MAX_INT32 - curStr));
        p.buffs[C.BUFF.STR_UP] = 10;
        p.stats[C.STAT.STRENGTH] = Math.min(MAX_INT32, curStr + bonus);
        st.strPillBonus = Math.min(MAX_INT32, st.strPillBonus + bonus);
        st.recalcStats();
        st.addToast(`力量上升 ${bonus}`);
        if (st.strPillBonus > Math.trunc((p.stats[C.STAT.STRENGTH] * 4) / 10)) {
          p.stats[C.STAT.HP] = Math.max(1, p.stats[C.STAT.HP] - Math.trunc(p.stats[C.STAT.HP] / 2));
          st.addToast('补药多吃对身体有害');
        }
        st.removeItem(itemId, 1);
        this.endPlayerTurn(0);
        return true;
      }
      if (itemId === 8) {
        // 太极符 (10 turns, eg.mod:0x0f050..0x0f058)
        if (!inMaze) { st.addToast('现在不能使用'); return false; }
        p.buffs[C.BUFF.TAIJI] = 10;
        st.taijiHits = 0;
        st.addToast('太极图案环绕周身! (10回合)');
        st.removeItem(itemId, 1);
        this.endPlayerTurn(0);
        return true;
      }
      if (itemId === 9) {
        // 招魂符 (same room lure for 20 turns, no teleport; eg.mod:0x0f284..0x0f300)
        if (!inMaze || !this.game.mapEngine.isInRoom(p.tx, p.ty)) {
          st.addToast('只能在房间中使用');
          return false;
        }
        const enemy = st.entities.find(
          (e, idx) => idx > 0 && e.alive && this.game.mapEngine.isInSameRoom(p.tx, p.ty, e.tx, e.ty)
        );
        if (enemy) {
          enemy.buffs[C.BUFF.LURE] = 20;
          enemy.hitFlash = 8;
          st.addToast('一个妖怪被吸引了');
        } else {
          st.addToast('房间内没有怪物');
        }
        st.removeItem(itemId, 1);
        this.endPlayerTurn(0);
        return true;
      }
      if (itemId === 10) {
        // 神力符 (Maze only)
        if (!inMaze) { st.addToast('只能在迷宫中使用'); return false; }
        if (p.buffs[C.BUFF.STR_UP] > 0) {
          st.addToast('灵符不灵了');
          return false;
        }
        const MAX_INT32 = 0x7fffffff;
        const curStr = p.stats[C.STAT.STRENGTH];
        const rawBonus = Math.trunc(curStr / 2);
        const bonus = Math.max(0, Math.min(rawBonus, MAX_INT32 - curStr));
        p.buffs[C.BUFF.STR_UP] = 10;
        p.stats[C.STAT.STRENGTH] = Math.min(MAX_INT32, curStr + bonus);
        st.strPillBonus = Math.min(MAX_INT32, st.strPillBonus + bonus);
        st.recalcStats();
        st.addToast(`力量上升 ${bonus}`);
        st.removeItem(itemId, 1);
        this.endPlayerTurn(0);
        return true;
      }
      if (itemId === 11 || itemId === 15 || itemId === 18 || itemId === 19) {
        if (!inMaze) { st.addToast('现在不能使用'); return false; }
        if (st.scene === C.SCENE.BAG) st.scene = C.SCENE.MAZE;
        return this.executeThrownItem(itemId, p.dir);
      }
      if (itemId === 16) {
        // 傀儡娃娃 (3 turns, eg.mod:0x0f16c..0x0f178)
        if (!inMaze) { st.addToast('现在不能使用'); return false; }
        p.buffs[C.BUFF.PUPPET] = 3;
        st.puppetHits = 0;
        st.addToast('傀儡娃娃护体 (3回合反弹)');
        st.removeItem(itemId, 1);
        this.endPlayerTurn(0);
        return true;
      }
      if (itemId === 17) {
        // 鬼画符 (fixed 7-entry disguise table, eg.mod:0x0f17c..0x0f1dc & 0x1a2f0)
        if (!inMaze) { st.addToast('现在不能使用'); return false; }
        const pool = C.DISGUISE_DBSI_POOL;
        const dbsiId = pool[this.rand(pool.length)];
        st.disguiseDbsiId = dbsiId;
        const match = st.data.db.dbnpc.data.find((r) => r[3] === dbsiId);
        st.disguiseNpcId = match ? match[0] : -1;
        st.addToast(`伪装成了 ${match ? match[1] : '妖怪'}`);
        st.removeItem(itemId, 1);
        this.endPlayerTurn(0);
        return true;
      }

      // Standard healing/food/scroll items with SC script (1..5, 14, etc.)
      if (item.scriptId > 0) {
        if (worldScene === C.SCENE.TOWN && itemId !== 14) {
          st.addToast('现在不能使用');
          return false;
        }
        const sc = st.data.scripts[item.scriptId];
        const scriptRemoves = Boolean(sc && sc.insts && sc.insts.some(([op]) => op === 0xcf));
        if (!scriptRemoves) st.removeItem(itemId, 1);
        if (st.scene === C.SCENE.BAG && worldScene === C.SCENE.TOWN) {
          st.scene = worldScene;
        }
        this.game.vm.start(item.scriptId, () => {
          if (inMaze) this.endPlayerTurn(0);
        });
        return true;
      }

      st.addToast('现在不能使用');
      return false;
    }

    findThrownTarget(maxDist) {
      const st = this.state;
      const p = st.player;
      const d = p.dir & 7;
      for (let s = 1; s <= maxDist; s++) {
        const tx = p.tx + C.DIR_DX[d] * s;
        const ty = p.ty + C.DIR_DY[d] * s;
        if (!st.map || tx < 0 || ty < 0 || tx >= st.map.w || ty >= st.map.h) break;
        const cell = st.map.l2[ty * st.map.w + tx];
        if (cell >= 101) {
          const e = st.findEntityByIdx(cell - 100);
          if (e && e.alive) return e;
        }
        if (cell !== 0) break;
      }
      return null;
    }

    endPlayerTurn(hpCost, isMoveTurn = false) {
      const st = this.state;
      const p = st.player;
      if (hpCost > 0) {
        p.stats[C.STAT.HP] = Math.max(0, p.stats[C.STAT.HP] - hpCost);
      }

      // Matches eg.mod:0x108f0..0x10b6c maze turn state machine:
      // pause while enemy drop/death scripts run, then resume remaining turn phases if still in MAZE.
      const afterPostBuffDeaths = () => {
        if (this.game.vm.isBusy() || st.scene !== C.SCENE.MAZE) return;
        // Hunger & Regen tick (eg.mod:0x0ffb4)
        this.tickHungerAndTiles(isMoveTurn);
      };

      const afterReflectDeaths = () => {
        if (this.game.vm.isBusy() || st.scene !== C.SCENE.MAZE) return;
        // Buffs & Burn tick
        this.tickBuffs();
        this.checkDeadEnemies(afterPostBuffDeaths);
      };

      const afterPlayerAttackDeaths = () => {
        if (this.game.vm.isBusy() || st.scene !== C.SCENE.MAZE) return;
        // Enemy AI turn
        this.runEnemyTurns();
        // Check dead enemies again (from puppet reflect)
        this.checkDeadEnemies(afterReflectDeaths);
      };

      // Check dead enemies from player action
      this.checkDeadEnemies(afterPlayerAttackDeaths);
    }

    checkDeadEnemies(onAllDone) {
      const st = this.state;
      const normalScripts = [];
      const bossScripts = [];
      for (let i = 1; i < st.entities.length; i++) {
        const e = st.entities[i];
        if (!e.alive) continue;
        if (e.stats[C.STAT.HP] <= 0) {
          e.alive = false;
          const map = st.map;
          if (map && e.tx >= 0 && e.ty >= 0 && e.tx < map.w && e.ty < map.h) {
            if (map.l2[e.ty * map.w + e.tx] === 100 + i) {
              map.l2[e.ty * map.w + e.tx] = 0;
            }
          }
          const exp = e.stats[C.STAT.EXP] || 0;
          this.gainXp(exp);
          st.addFloatingText(e.tx, e.ty, `+${exp}EXP`, '#8ef0c0');
          const info = st.getDbNpc(e.npcId);
          if (info && info.scriptId > 0) {
            if (C.BOSS_NPC_IDS.has(e.npcId)) bossScripts.push(info.scriptId);
            else normalScripts.push(info.scriptId);
          }
        }
      }
      const queue = normalScripts.concat(bossScripts);
      if (!queue.length) {
        if (onAllDone) onAllDone();
        return;
      }
      const runNext = () => {
        if (!queue.length) {
          if (onAllDone) onAllDone();
          return;
        }
        const sid = queue.shift();
        this.game.vm.start(sid, runNext);
      };
      runNext();
    }

    gainXp(amount) {
      const st = this.state;
      const s = st.player.stats;
      const MAX_INT32 = 0x7fffffff;
      s[C.STAT.EXP] = Math.max(0, Math.min(MAX_INT32, s[C.STAT.EXP] + amount));
      while (s[C.STAT.LEVEL] < MAX_INT32 && s[C.STAT.EXP] >= s[C.STAT.LEVEL] * 20) {
        const need = s[C.STAT.LEVEL] * 20;
        s[C.STAT.EXP] = Math.max(0, s[C.STAT.EXP] - need);
        s[C.STAT.LEVEL]++;
        s[C.STAT.STAT_POINTS] = Math.min(MAX_INT32, s[C.STAT.STAT_POINTS] + 5);
        st.recalcStats();
        s[C.STAT.HP] = s[C.STAT.MAX_HP];
        st.addToast(`吴铭等级提升至${s[C.STAT.LEVEL]}级! 获得5点属性点`);
      }
    }

    runEnemyTurns() {
      const st = this.state;
      const p = st.player;
      for (let i = 1; i < st.entities.length; i++) {
        const e = st.entities[i];
        if (!e.alive) continue;
        if (e.buffs[C.BUFF.SLEEP] > 0 || e.buffs[C.BUFF.STUN] > 0) continue;

        const disguisedSame = st.disguiseDbsiId >= 0
          ? e.dbsiId === st.disguiseDbsiId
          : (st.disguiseNpcId >= 0 && st.disguiseNpcId === e.npcId);
        const dx = p.tx - e.tx;
        const dy = p.ty - e.ty;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));

        if (!disguisedSame && this.canEnemyAttack(e, p)) {
          // Enemy attacks player!
          const ad = this.game.scenes && this.game.scenes.dirBetween
            ? this.game.scenes.dirBetween(e.tx, e.ty, p.tx, p.ty)
            : -1;
          if (ad >= 0) e.dir = ad;
          e.walkAnimFrames = 0;
          if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
            this.game.scenes.syncEntityDirAnim(e, 8);
          }
          let base = e.stats[C.STAT.ATK] - p.stats[C.STAT.DEF];
          if (base <= 0) base = 1;
          const spread = Math.trunc(base / 3);
          let dmg = Math.max(1, base + this.rand(spread) * 2 - spread);

          // Break disguise if hit by another monster type
          if (
            (st.disguiseDbsiId >= 0 && st.disguiseDbsiId !== e.dbsiId) ||
            (st.disguiseDbsiId < 0 && st.disguiseNpcId >= 0 && st.disguiseNpcId !== e.npcId)
          ) {
            this.breakDisguise();
          }

          // 太极符 dodge check (duration-based, eg.mod:0x0fda4..0x0fde8)
          if (p.buffs[C.BUFF.TAIJI] > 0) {
            if (this.rand(100) < Math.trunc(p.stats[C.STAT.HUNGER] / 2)) {
              st.addFloatingText(p.tx, p.ty, 'Miss!', '#8ef0c0');
              continue;
            }
          }

          // 傀儡娃娃 reflect check (duration-based, eg.mod:0x0fdec..0x0fe40)
          if (p.buffs[C.BUFF.PUPPET] > 0) {
            this.dealDamageToEnemy(e, dmg);
            st.addFloatingText(p.tx, p.ty, '反弹!', '#ffd97d');
            continue;
          }

          p.stats[C.STAT.HP] = Math.max(0, p.stats[C.STAT.HP] - dmg);
          p.hitFlash = 8;
          st.addFloatingText(p.tx, p.ty, `-${dmg}`, '#ff4d4d');
          this.game.audio.playSfx('hit');
        } else if (!disguisedSame && (dist <= 4 || e.buffs[C.BUFF.LURE] > 0)) {
          // Greedy chase player 1 tile
          const sx = dx === 0 ? 0 : (dx > 0 ? 1 : -1);
          const sy = dy === 0 ? 0 : (dy > 0 ? 1 : -1);
          const candidates = [
            [sx, sy],
            [sx, 0],
            [0, sy],
          ];
          let moved = false;
          for (const [cx, cy] of candidates) {
            if (cx === 0 && cy === 0) continue;
            const nx = e.tx + cx;
            const ny = e.ty + cy;
            if (this.game.mapEngine.isWalkable(nx, ny) && this.canStepFromTo(e.tx, e.ty, nx, ny)) {
              this.game.mapEngine.moveEntity(e, nx, ny);
              const cd = this.game.scenes && this.game.scenes.dirBetween
                ? this.game.scenes.dirBetween(0, 0, cx, cy)
                : -1;
              if (cd >= 0) e.dir = cd;
              e.walkAnimFrames = 12;
              if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
                this.game.scenes.syncEntityDirAnim(e, 4);
              }
              moved = true;
              break;
            }
          }
          if (!moved) {
            // Fallback orthogonal step (eg.mod:0x01098..0x010cc)
            const d = this.rand(4) * 2;
            const nx = e.tx + C.DIR_DX[d];
            const ny = e.ty + C.DIR_DY[d];
            if (this.game.mapEngine.isWalkable(nx, ny) && this.canStepFromTo(e.tx, e.ty, nx, ny)) {
              this.game.mapEngine.moveEntity(e, nx, ny);
              e.dir = d;
              e.walkAnimFrames = 12;
              if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
                this.game.scenes.syncEntityDirAnim(e, 4);
              }
            }
          }
        } else {
          // Random orthogonal wander (eg.mod:0x00d94..0x00da4, AI_MODE == 1)
          const d = this.rand(4) * 2;
          const nx = e.tx + C.DIR_DX[d];
          const ny = e.ty + C.DIR_DY[d];
          if (this.game.mapEngine.isWalkable(nx, ny) && this.canStepFromTo(e.tx, e.ty, nx, ny)) {
            this.game.mapEngine.moveEntity(e, nx, ny);
            e.dir = d;
            e.walkAnimFrames = 12;
            if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
              this.game.scenes.syncEntityDirAnim(e, 4);
            }
          }
        }
      }
    }

    canEnemyAttack(e, p) {
      return this.checkAttackRay(e, p) >= 0;
    }

    tickBuffs() {
      const st = this.state;
      // Player buffs
      const p = st.player;
      for (let b = 0; b < 11; b++) {
        if (p.buffs[b] > 0) {
          p.buffs[b]--;
          if (p.buffs[b] === 0) {
            if (b === C.BUFF.STA_UP && st.staPillBonus > 0) {
              p.stats[C.STAT.STAMINA] = Math.max(1, p.stats[C.STAT.STAMINA] - st.staPillBonus);
              st.staPillBonus = 0;
              st.recalcStats();
              st.addToast('体力上升 效果消失了');
            } else if (b === C.BUFF.STR_UP && st.strPillBonus > 0) {
              p.stats[C.STAT.STRENGTH] = Math.max(1, p.stats[C.STAT.STRENGTH] - st.strPillBonus);
              st.strPillBonus = 0;
              st.recalcStats();
              st.addToast('力量上升 效果消失了');
            } else if (b === C.BUFF.TAIJI) {
              st.taijiHits = 0;
              st.addToast('太极符 效果消失了');
            } else if (b === C.BUFF.PUPPET) {
              st.puppetHits = 0;
              st.addToast('傀儡娃娃 效果消失了');
            }
          }
        }
      }

      // Enemy buffs & burn damage (21, 14, 7)
      for (let i = 1; i < st.entities.length; i++) {
        const e = st.entities[i];
        if (!e.alive) continue;
        if (e.buffs[C.BUFF.BURN] > 0) {
          const burnDmg = e.buffs[C.BUFF.BURN] * 7;
          this.dealDamageToEnemy(e, burnDmg);
        }
        for (let b = 0; b < 11; b++) {
          if (e.buffs[b] > 0) e.buffs[b]--;
        }
      }
    }

    tickHungerAndTiles(isMoveTurn = false) {
      const st = this.state;
      const p = st.player;
      st.turnCounter = (st.turnCounter + 1) % 10;

      if (st.scene === C.SCENE.MAZE && isMoveTurn) {
        if (st.turnCounter % 3 === 0) {
          const delta = Math.max(1, Math.trunc((p.stats[C.STAT.MAX_HP] * 3) / 100));
          if (p.stats[C.STAT.HUNGER] > 0) {
            p.stats[C.STAT.HP] = Math.min(p.stats[C.STAT.MAX_HP], p.stats[C.STAT.HP] + delta);
          } else {
            p.stats[C.STAT.HP] = Math.max(1, p.stats[C.STAT.HP] - delta);
          }
        }
        if (st.turnCounter === 9 && p.stats[C.STAT.HUNGER] > 0) {
          if (p.stats[C.STAT.HUNGER] === 69) st.addToast('感到饿了');
          if (p.stats[C.STAT.HUNGER] === 39) st.addToast('饿得没力气了');
          p.stats[C.STAT.HUNGER]--;
        }
      }

      // Player death check
      if (p.stats[C.STAT.HP] <= 0) {
        this.game.vm.start(121);
        return;
      }

      // Check tile triggers under player
      if (st.map && st.map.isMaze) {
        const idx = p.ty * st.map.w + p.tx;
        const t0 = st.map.l0[idx];
        if (t0 === C.MTILE.CHEST) {
          st.map.l0[idx] = C.MTILE.FLOOR;
          this.game.audio.playSfx('chest');
          this.game.vm.start(130, () => {
            if (p.stats[C.STAT.HP] <= 0 && st.scene === C.SCENE.MAZE) {
              this.game.vm.start(121);
            }
          });
        } else if (t0 === C.MTILE.EXIT) {
          if (st.curFloor < st.maxFloors) {
            st.curFloor++;
            this.game.mapEngine.generateMazeFloor();
          } else {
            // Cleared dungeon (matches eg.mod:0x101f4..0x1023c)
            if (st.curDungeon === 3) {
              this.game.vm.start(21);
            } else if (st.curDungeon === 0) {
              this.game.vm.start(63);
            } else {
              if (st.curDungeon === 6) {
                // Exact eg.mod:0x10220..0x1022c bit flag for cleared today
                st.packedHiddenTomb = (1 << 16) | (st.packedHiddenTomb & 0xffff);
              }
              this.game.scenes.changeScene(C.SCENE.TREASURE);
            }
          }
        }
      }
    }
  }

  global.CombatEngine = CombatEngine;
})(window);
