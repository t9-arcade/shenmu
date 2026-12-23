// 《神墓》 Web/HTML5 Port — Scenes, Full In-Game Menu System, Pointer Hover/Click & Auto-Pathfinding
(function (global) {
  'use strict';
  const C = global.ShenmuConst;

  class SceneManager {
    constructor(game) {
      this.game = game;
      this.state = game.state;
      this.splashTimer = 0;
      this.mainMenuIdx = 0;
      this.confirmNewGame = false;
      this.confirmIdx = 1;
      this.gameMenuTopIdx = 0;
      this.lastMoveTick = 0;

      // Pointer / hover hit regions (rebuilt every frame in render)
      this.hitRegions = [];
      this.hoverTile = null;

      // Click-to-move A* auto-pathfinding state
      this.autoPath = [];
      this.autoGoal = null;
      this.autoTargetEntity = null;
      this.autoStepTimer = 0;

      // Maze aiming mode (State 4 in eg.mod)
      this.aimMode = false;
      this.aimDir = 4;
      this.pendingThrownItem = 0;

      // Secret key sequence for unlocking sample save button
      this.unlockSeq = [];
    }

    getMainMenuOptions() {
      const opts = this.state.hasSave()
        ? ['继续游戏', '新 游 戏', '帮助关于']
        : ['新 游 戏', '帮助关于'];
      if (this.game.sampleSaveUnlocked) {
        opts.push('载入示例存档');
      }
      return opts;
    }

    checkSampleSaveCode(action) {
      if (this.game.sampleSaveUnlocked) return;
      const target = ['up', 'down', 'up', 'down', 'left', 'right', 'left', 'right'];
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        this.unlockSeq.push(action);
        if (this.unlockSeq.length > target.length) this.unlockSeq.shift();
        if (
          this.unlockSeq.length === target.length &&
          target.every((k, i) => this.unlockSeq[i] === k)
        ) {
          this.unlockSeq = [];
          this.game.unlockSampleSave();
        }
      } else {
        this.unlockSeq = [];
      }
    }

    cancelAutoPath() {
      this.autoPath = [];
      this.autoGoal = null;
      this.autoTargetEntity = null;
      this.autoStepTimer = 0;
    }

    addHitRegion(x, y, w, h, onHover, onClick) {
      this.hitRegions.push({ x, y, w, h, onHover, onClick });
    }

    changeScene(target, fromScript = false) {
      const st = this.state;
      const g = this.game;
      this.cancelAutoPath();
      this.aimMode = false;
      this.pendingThrownItem = 0;
      this.hoverTile = null;

      // Menu scenes overlay the active world scene
      if (
        target === C.SCENE.GAME_MENU ||
        target === C.SCENE.STATUS ||
        target === C.SCENE.SKILL ||
        target === C.SCENE.SYSTEM ||
        target === C.SCENE.BAG ||
        target === C.SCENE.SHOP_BUY ||
        target === C.SCENE.SHOP_SELL ||
        target === C.SCENE.STORE ||
        target === C.SCENE.TAKE
      ) {
        if (
          st.scene === C.SCENE.TOWN ||
          st.scene === C.SCENE.MAZE ||
          st.scene === C.SCENE.TREASURE
        ) {
          st.prevScene = st.scene;
        }
        st.scene = target;
        st.menuCursor = 0;
        st.menuScroll = 0;
        st.menuSub = null;
        if (target === C.SCENE.SHOP_BUY) {
          st.shopStock = [];
          st.debugShopActive = false;
        }
        return;
      }

      st.scene = target;
      st.menuSub = null;
      st.treasureAnim = null;
      st.showMinimap = false;

      if (target === C.SCENE.TITLE) {
        // Preserve script-assigned curSceneState (e.g. script[74] NG+ sets TOWN before 0xde(1))
        if (!fromScript) {
          st.curSceneState = C.SCENE.TITLE;
        }
        this.splashTimer = 0;
        st.bgImageId = -1;
        g.audio.stop();
      } else if (target === C.SCENE.MAIN_MENU) {
        // Preserve script-assigned curSceneState (e.g. script[74] NG+ sets TOWN before 0xde(1))
        if (!fromScript) {
          st.curSceneState = C.SCENE.MAIN_MENU;
        }
        this.mainMenuIdx = 0;
        this.confirmNewGame = false;
        st.bgImageId = -1;
        g.audio.play(0, true);
      } else if (target === C.SCENE.TOWN) {
        st.curSceneState = C.SCENE.TOWN;
        st.bgImageId = -1;
        this.clearMazeBuffsAndPills();
        st.player.stats[C.STAT.HP] = st.player.stats[C.STAT.MAX_HP];
        st.player.stats[C.STAT.HUNGER] = 100;
        st.saveToLocalStorage();
        g.audio.play(2, true);
        if (!fromScript) {
          g.vm.start(67);
        }
      } else if (target === C.SCENE.MAZE) {
        st.curSceneState = C.SCENE.MAZE;
        st.bgImageId = -1;
        g.mapEngine.generateMazeFloor();
      } else if (target === C.SCENE.CUTSCENE) {
        st.curSceneState = C.SCENE.CUTSCENE;
      } else if (target === C.SCENE.TREASURE) {
        st.curSceneState = C.SCENE.TREASURE;
        st.bgImageId = -1;
        this.clearMazeBuffsAndPills();
        g.mapEngine.initTreasureRoom();
      }
    }

    // Matches eg.mod:0x131c0..0x13230 Maze destructor: subtract active pill bonuses before clearing buffs
    clearMazeBuffsAndPills() {
      const st = this.state;
      const p = st.player;
      if (p.buffs[C.BUFF.STA_UP] > 0 && st.staPillBonus > 0) {
        p.stats[C.STAT.STAMINA] = Math.max(1, p.stats[C.STAT.STAMINA] - st.staPillBonus);
      }
      if (p.buffs[C.BUFF.STR_UP] > 0 && st.strPillBonus > 0) {
        p.stats[C.STAT.STRENGTH] = Math.max(1, p.stats[C.STAT.STRENGTH] - st.strPillBonus);
      }
      p.buffs.fill(0);
      st.staPillBonus = 0;
      st.strPillBonus = 0;
      st.taijiHits = 0;
      st.puppetHits = 0;
      st.disguiseNpcId = -1;
      st.disguiseDbsiId = -1;
      st.recalcStats();
    }

    resumeLoadedGame() {
      const st = this.state;
      const g = this.game;
      this.cancelAutoPath();
      this.aimMode = false;
      this.pendingThrownItem = 0;
      this.hoverTile = null;
      st.menuSub = null;
      st.treasureAnim = null;
      st.showMinimap = false;
      st.bgImageId = -1;

      const resume = st.savedResume;
      st.savedResume = null;

      if (st.flags[0] === -1) {
        this.changeScene(C.SCENE.CUTSCENE);
        g.vm.start(62);
        return;
      }

      const restorePlayerBuffs = () => {
        if (!resume) return;
        if (Array.isArray(resume.playerBuffs)) {
          for (let i = 0; i < Math.min(st.player.buffs.length, resume.playerBuffs.length); i++) {
            st.player.buffs[i] = resume.playerBuffs[i] || 0;
          }
        }
        st.taijiHits = resume.taijiHits || 0;
        st.puppetHits = resume.puppetHits || 0;
        st.disguiseNpcId = typeof resume.disguiseNpcId === 'number' ? resume.disguiseNpcId : -1;
        st.disguiseDbsiId = typeof resume.disguiseDbsiId === 'number' ? resume.disguiseDbsiId : -1;
        st.turnCounter = resume.turnCounter || 0;
      };

      if (st.curSceneState === C.SCENE.MAZE) {
        if (resume && resume.mazeSnapshot) {
          const snap = resume.mazeSnapshot;
          st.scene = C.SCENE.MAZE;
          st.curSceneState = C.SCENE.MAZE;
          if (typeof snap.maxFloors === 'number' && snap.maxFloors >= 1) {
            st.maxFloors = snap.maxFloors;
          } else if (st.curDungeon === 6) {
            st.maxFloors = Math.max(1, st.curFloor || 1);
          } else {
            let mf = C.DUNGEON_MAX_FLOORS[st.curDungeon] || 1;
            if (st.flags[0] === 12 && st.curDungeon === 4) mf = Math.max(1, mf - 1);
            st.maxFloors = mf;
          }
          if (typeof snap.baseDiff === 'number') {
            st.baseDiff = snap.baseDiff;
          } else {
            st.baseDiff = st.curDungeon === 6 ? 10 : (C.DUNGEON_BASE_DIFF[st.curDungeon] || 10);
          }
          st.map = {
            w: snap.w,
            h: snap.h,
            l0: new Uint8Array(snap.l0),
            l1: new Uint8Array(snap.l1),
            l2: new Uint8Array(snap.l2),
            tilesetId: snap.tilesetId,
            isMaze: true,
            explored: snap.explored && snap.explored.length ? new Uint8Array(snap.explored) : new Uint8Array(snap.w * snap.h),
            rooms: Array.isArray(snap.rooms) ? snap.rooms : [],
          };
          st.entities = [st.player];
          if (resume.playerPos) {
            st.player.tx = resume.playerPos.tx;
            st.player.ty = resume.playerPos.ty;
            st.player.dir = resume.playerPos.dir & 7;
          }
          restorePlayerBuffs();
          this.syncEntityDirAnim(st.player, 0);
          if (Array.isArray(snap.entities)) {
            for (const ed of snap.entities) {
              const ent = new global.Entity(ed.idx, ed.npcId, ed.tx, ed.ty, ed.dbsiId, ed.name);
              ent.dir = ed.dir & 7;
              ent.alive = Boolean(ed.alive);
              if (Array.isArray(ed.stats)) {
                for (let i = 0; i < Math.min(26, ed.stats.length); i++) ent.stats[i] = ed.stats[i];
              }
              if (Array.isArray(ed.buffs)) {
                for (let i = 0; i < Math.min(11, ed.buffs.length); i++) ent.buffs[i] = ed.buffs[i];
              }
              st.entities[ed.idx] = ent;
              this.syncEntityDirAnim(ent, 0);
            }
          }
          // Ensure dense array if any index gap
          for (let i = 1; i < st.entities.length; i++) {
            if (!st.entities[i]) {
              const dead = new global.Entity(i, 0, -1, -1, 0, '');
              dead.alive = false;
              st.entities[i] = dead;
            }
          }
          g.audio.play(resume.bgmId >= 0 ? resume.bgmId : (st.curDungeon === 6 ? 1 : 3), true);
        } else {
          this.changeScene(C.SCENE.MAZE);
        }
        return;
      }

      if (st.curSceneState === C.SCENE.TREASURE) {
        if (resume && resume.treasureSnapshot) {
          const ts = resume.treasureSnapshot;
          g.mapEngine.loadOverworldMap(4);
          st.scene = C.SCENE.TREASURE;
          st.curSceneState = C.SCENE.TREASURE;
          if (st.map) {
            st.map.l0 = new Uint8Array(ts.l0);
            st.map.l2 = new Uint8Array(ts.l2);
          }
          st.treasure = {
            slots: Array.isArray(ts.treasure.slots) ? ts.treasure.slots.slice() : C.TREASURE_TILES.slice(),
            effectMap: Object.assign({}, ts.treasure.effectMap),
            revealed: Object.assign({}, ts.treasure.revealed),
            safeTile: ts.treasure.safeTile,
            leftEntrance: Boolean(ts.treasure.leftEntrance),
          };
          st.clearNpcs();
          if (resume.playerPos) {
            st.player.tx = resume.playerPos.tx;
            st.player.ty = resume.playerPos.ty;
            st.player.dir = resume.playerPos.dir & 7;
          }
          if (st.map && st.player.tx >= 0 && st.player.ty >= 0 && st.player.tx < st.map.w && st.player.ty < st.map.h) {
            st.map.l2[st.player.ty * st.map.w + st.player.tx] = 100;
          }
          restorePlayerBuffs();
          this.syncEntityDirAnim(st.player, 0);
          if (resume.bgmId >= 0) {
            g.audio.play(resume.bgmId, true);
          }
        } else {
          this.changeScene(C.SCENE.TOWN, true);
          g.vm.start(63);
        }
        return;
      }

      // Default: Town (Map 2 无名村 -> Script 67, Map 3 村外 -> Script 63; matches eg.mod:0x07ab0)
      const targetMapId = st.curMapId;
      const savedHp = st.player.stats[C.STAT.HP];
      const savedHunger = st.player.stats[C.STAT.HUNGER];
      st.scene = C.SCENE.TOWN;
      st.curSceneState = C.SCENE.TOWN;
      g.audio.play(2, true);
      const sid = targetMapId === 3 ? 63 : 67;
      g.vm.start(sid, () => {
        if (resume && resume.playerPos && st.scene === C.SCENE.TOWN && st.map && st.curMapId === targetMapId) {
          const { tx, ty, dir } = resume.playerPos;
          const inBounds = tx >= 0 && ty >= 0 && tx < st.map.w && ty < st.map.h;
          const cell = inBounds ? st.map.l2[ty * st.map.w + tx] : -1;
          const forcedEdge = (st.curMapId === 2 && ty === 19) || (st.curMapId === 3 && ty === 0 && tx >= 9 && tx <= 11);
          if (inBounds && (cell === 0 || cell === 100) && !forcedEdge) {
            g.mapEngine.moveEntity(st.player, tx, ty);
            st.player.dir = dir & 7;
            this.syncEntityDirAnim(st.player, 0);
          }
        }
        restorePlayerBuffs();
        if (resume && savedHp > 0) {
          st.player.stats[C.STAT.HP] = Math.min(st.player.stats[C.STAT.MAX_HP], Math.max(1, savedHp));
          st.player.stats[C.STAT.HUNGER] = Math.max(0, Math.min(100, savedHunger));
        } else {
          st.player.stats[C.STAT.HP] = st.player.stats[C.STAT.MAX_HP];
          st.player.stats[C.STAT.HUNGER] = 100;
        }
      });
    }

    rotateAimToward(cardinalAction) {
      const targets = { up: 0, right: 2, down: 4, left: 6 };
      if (!(cardinalAction in targets)) return;
      const target = targets[cardinalAction];
      let cur = this.aimDir & 7;
      if (cur === target) {
        cur = target;
      } else if (cur === ((target + 4) & 7)) {
        cur = target;
      } else {
        const cw = (target - cur + 8) & 7;
        cur = cw < 4 ? (cur + 1) & 7 : (cur + 7) & 7;
      }
      this.aimDir = cur;
      this.state.player.dir = cur;
      this.syncEntityDirAnim(this.state.player, 0);
    }

    closeMenu() {
      const st = this.state;
      this.game.audio.playSfx('select');
      if (st.menuSub) {
        st.menuSub = null;
        return;
      }
      if (
        st.scene >= C.SCENE.SHOP_BUY &&
        st.scene <= C.SCENE.TAKE
      ) {
        if (st.scene === C.SCENE.SHOP_BUY) {
          st.debugShopActive = false;
          st.lampBackdoorCount = 0;
        }
        st.scene = st.prevScene || C.SCENE.TOWN;
        return;
      }
      if (
        st.scene === C.SCENE.STATUS ||
        st.scene === C.SCENE.SKILL ||
        st.scene === C.SCENE.SYSTEM ||
        st.scene === C.SCENE.BAG
      ) {
        if (
          st.prevScene === C.SCENE.TOWN ||
          st.prevScene === C.SCENE.MAZE ||
          st.prevScene === C.SCENE.TREASURE
        ) {
          st.scene = C.SCENE.GAME_MENU;
          st.menuCursor = this.gameMenuTopIdx;
          return;
        }
        st.scene = st.prevScene || C.SCENE.TOWN;
        return;
      }
      st.scene = st.prevScene || C.SCENE.TOWN;
    }

    update() {
      const st = this.state;
      st.frameTick++;

      for (const e of st.entities) {
        if (!e.alive) continue;
        if (e.hitFlash > 0) e.hitFlash--;
        if (e.effectTimer > 0) e.effectTimer--;
        if (e.moveStepFrames > 0) {
          e.moveStepFrames--;
          if (e.moveStepFrames <= 0 || e.moveStepTotal <= 0) {
            e.moveStepFrames = 0;
            e.pixelOffX = 0;
            e.pixelOffY = 0;
          } else {
            const t = e.moveStepFrames / e.moveStepTotal;
            e.pixelOffX = e.moveStartOffX * t;
            e.pixelOffY = e.moveStartOffY * t;
          }
        }
        if (e.walkAnimFrames > 0) {
          e.walkAnimFrames--;
          if (e.walkAnimFrames <= 0 && e.moveStepFrames <= 0 && !e.scriptWalking) {
            this.syncEntityDirAnim(e, 0);
            e.animFrame = 0;
            e.animTimerMs = 0;
          }
        }
        if (e.scriptWalking && e.moveStepFrames <= 0) {
          if (e.scriptPath && e.scriptPath.length > 0 && st.map) {
            const next = e.scriptPath[0];
            const cell = st.map.l2[next.y * st.map.w + next.x];
            if (cell === 0 || (e.scriptWalkWait || 0) >= 12) {
              e.scriptPath.shift();
              e.scriptWalkWait = 0;
              const d = this.dirBetween(e.tx, e.ty, next.x, next.y);
              if (d >= 0) e.dir = d;
              this.syncEntityDirAnim(e, 4);
              const stepFrames = 10;
              e.walkAnimFrames = stepFrames;
              const oldX = e.tx;
              const oldY = e.ty;
              this.game.mapEngine.moveEntity(e, next.x, next.y, true);
              e.moveStartOffX = (oldX - next.x) * C.TILE_SIZE;
              e.moveStartOffY = (oldY - next.y) * C.TILE_SIZE;
              e.pixelOffX = e.moveStartOffX;
              e.pixelOffY = e.moveStartOffY;
              e.moveStepTotal = stepFrames;
              e.moveStepFrames = stepFrames;
            } else {
              e.scriptWalkWait = (e.scriptWalkWait || 0) + 1;
            }
          } else {
            e.scriptWalking = false;
            e.scriptPath = null;
            e.scriptWalkWait = 0;
            this.syncEntityDirAnim(e, 0);
            e.animFrame = 0;
            e.animTimerMs = 0;
          }
        }
        e.animTimerMs = (e.animTimerMs || 0) + 1000 / 60;
        let siId = e.dbsiId;
        if (e === st.player) {
          if (st.disguiseDbsiId >= 0) {
            siId = st.disguiseDbsiId;
          } else if (st.disguiseNpcId >= 0) {
            const npcInfo = st.getDbNpc(st.disguiseNpcId);
            if (npcInfo) siId = npcInfo.dbsiId;
          }
        }
        const si = st.getDbSi(siId);
        const spr = st.data.sprs[si.sprIdx];
        if (spr && spr.anims && spr.anims.length > 0) {
          const animIdx = e.animId < spr.anims.length
            ? e.animId
            : (this.dirToAnim4(e.dir) % spr.anims.length);
          const anim = spr.anims[animIdx];
          if (anim && anim.frames && anim.frames.length > 0) {
            e.animFrame %= anim.frames.length;
            const delayMs = anim.hasDelay
              ? Math.max(50, anim.frames[e.animFrame][1] || 150)
              : 150;
            if (e.animTimerMs >= delayMs) {
              e.animTimerMs -= delayMs;
              if (e.animFrame + 1 < anim.frames.length) {
                e.animFrame++;
              } else if (animIdx >= 8) {
                this.syncEntityDirAnim(e, 0);
                e.animFrame = 0;
                e.animTimerMs = 0;
              } else {
                e.animFrame = 0;
              }
            }
          }
        }
      }

      for (let i = st.floatingTexts.length - 1; i >= 0; i--) {
        st.floatingTexts[i].life--;
        if (st.floatingTexts[i].life <= 0) st.floatingTexts.splice(i, 1);
      }

      for (let i = st.toasts.length - 1; i >= 0; i--) {
        st.toasts[i].life--;
        if (st.toasts[i].life <= 0) st.toasts.splice(i, 1);
      }

      if (st.scene === C.SCENE.TITLE) {
        this.splashTimer++;
        if (this.splashTimer >= 90) {
          this.changeScene(C.SCENE.MAIN_MENU);
        }
        return;
      }

      this.game.vm.update();

      if (this.game.vm.isBusy() || st.scene !== C.SCENE.MAZE) {
        this.aimMode = false;
      }

      if (this.game.vm.isBusy()) {
        this.cancelAutoPath();
        return;
      }

      // Check Town edge transitions & hidden tomb when free
      if (st.scene === C.SCENE.TOWN && st.map) {
        const p = st.player;
        if (st.curMapId === 2 && p.ty === 19) {
          this.cancelAutoPath();
          this.game.vm.start(65);
          return;
        } else if (st.curMapId === 3 && p.ty === 0 && p.tx >= 9 && p.tx <= 11) {
          this.cancelAutoPath();
          this.game.vm.start(66);
          return;
        }
        if (st.frameTick % 8 === 0) {
          this.updateTownNpcs();
        }
      }

      // Update Treasure Room teleport / slide transition animation (eg.mod:0x10d14..0x10e14)
      if (st.scene === C.SCENE.TREASURE && st.treasureAnim) {
        this.updateTreasureAnim();
        return;
      }

      // Step auto-pathfinding
      if (
        (st.scene === C.SCENE.TOWN ||
          st.scene === C.SCENE.MAZE ||
          st.scene === C.SCENE.TREASURE) &&
        !st.showMinimap &&
        !st.treasureAnim &&
        (this.autoPath.length > 0 || this.autoTargetEntity)
      ) {
        this.stepAutoPath();
      }
    }

    dirToAnim4(dir) {
      // Matches eg.mod 0x13f44: 0=N->0, 1/2/3=E->1, 4=S->2, 5/6/7=W->3
      const D4 = [0, 1, 1, 1, 2, 3, 3, 3];
      return D4[dir & 7];
    }

    syncEntityDirAnim(ent, actionOffset = 0) {
      const st = this.state;
      if (!ent || ent.npcId === 20) return;
      let siId = ent.dbsiId;
      if (ent === st.player) {
        if (st.disguiseDbsiId >= 0) {
          siId = st.disguiseDbsiId;
        } else if (st.disguiseNpcId >= 0) {
          const npcInfo = st.getDbNpc(st.disguiseNpcId);
          if (npcInfo) siId = npcInfo.dbsiId;
        }
      }
      const si = st.getDbSi(siId);
      const spr = st.data.sprs[si.sprIdx];
      if (!spr || !spr.anims || spr.anims.length < 4) return;
      const offset = (actionOffset > 0 && spr.anims.length < actionOffset + 4) ? 0 : actionOffset;
      const target = offset + this.dirToAnim4(ent.dir);
      if (target < spr.anims.length && ent.animId !== target) {
        ent.animId = target;
        ent.animFrame = 0;
        ent.animTimerMs = 0;
      }
    }

    tryStepTownNpc(ent, dir, durationFrames = 18) {
      const st = this.state;
      if (!st.map) return false;
      const d = dir & 7;
      const nx = ent.tx + C.DIR_DX[d];
      const ny = ent.ty + C.DIR_DY[d];
      if (!this.game.mapEngine.isWalkable(nx, ny)) return false;
      if (st.curMapId === 3 && ny === 0 && nx >= 9 && nx <= 11) return false;
      ent.dir = d;
      this.syncEntityDirAnim(ent, 4);
      ent.walkAnimFrames = durationFrames;
      const oldX = ent.tx;
      const oldY = ent.ty;
      this.game.mapEngine.moveEntity(ent, nx, ny, true);
      ent.moveStartOffX = (oldX - nx) * C.TILE_SIZE;
      ent.moveStartOffY = (oldY - ny) * C.TILE_SIZE;
      ent.pixelOffX = ent.moveStartOffX;
      ent.pixelOffY = ent.moveStartOffY;
      ent.moveStepTotal = durationFrames;
      ent.moveStepFrames = durationFrames;
      return true;
    }

    // Town NPC AI matching eg.mod 0x00d20 (stats[21] = (interval << 16) | mode)
    updateTownNpcs() {
      const st = this.state;
      const p = st.player;
      if (!st.map || !p) return;
      for (let i = 1; i < st.entities.length; i++) {
        const ent = st.entities[i];
        if (!ent || !ent.alive || ent.moveStepFrames > 0) continue;
        const raw = ent.stats[C.STAT.AI_MODE] || 0;
        const mode = raw & 0xffff;
        const interval = (raw >>> 16) || 30;
        if (mode === 0) continue;

        const dist = Math.max(Math.abs(p.tx - ent.tx), Math.abs(p.ty - ent.ty));
        if (mode === 1) {
          if (dist > 1) {
            this.tryStepTownNpc(ent, Math.floor(Math.random() * 4) * 2, 18);
          }
          continue;
        }
        if (mode === 2) {
          if (dist <= 1 && this.dirBetween(p.tx, p.ty, ent.tx, ent.ty) === (p.dir & 7)) {
            const faceDir = this.dirBetween(ent.tx, ent.ty, p.tx, p.ty);
            if (faceDir >= 0) {
              ent.dir = faceDir;
              this.syncEntityDirAnim(ent, 0);
            }
            continue;
          }
          if (st.curMapId === 2 && ent.ty > 15 && ent.tx >= 9 && ent.tx <= 10) {
            if (this.tryStepTownNpc(ent, 0, 18)) continue;
          }
          if (Math.floor(Math.random() * interval) === 1) {
            this.tryStepTownNpc(ent, Math.floor(Math.random() * 4) * 2, 18);
          }
          continue;
        }
        if (mode === 3) {
          if (dist > 1) {
            const dToward = this.dirBetween(ent.tx, ent.ty, p.tx, p.ty);
            if (dToward >= 0 && this.tryStepTownNpc(ent, dToward, 18)) continue;
            const dH = ent.tx !== p.tx ? (ent.tx < p.tx ? 2 : 6) : -1;
            const dV = ent.ty !== p.ty ? (ent.ty < p.ty ? 4 : 0) : -1;
            if (dH >= 0 && this.tryStepTownNpc(ent, dH, 18)) continue;
            if (dV >= 0 && this.tryStepTownNpc(ent, dV, 18)) continue;
            this.tryStepTownNpc(ent, Math.floor(Math.random() * 4) * 2, 18);
          }
          continue;
        }
        if (mode === 4) {
          // Flee from player (eg.mod 0x00eb8..0x010cc, e.g. 若兰花)
          let moved = false;
          if (ent.ty === p.ty) {
            moved = this.tryStepTownNpc(ent, Math.random() < 0.5 ? 0 : 4, 26);
          } else if (ent.tx === p.tx) {
            moved = this.tryStepTownNpc(ent, Math.random() < 0.5 ? 6 : 2, 26);
          } else if ((Math.floor(Math.random() * 100) & 1) === 0) {
            moved = this.tryStepTownNpc(ent, ent.ty < p.ty ? 0 : 4, 26);
          } else {
            moved = this.tryStepTownNpc(ent, ent.tx > p.tx ? 2 : 6, 26);
          }
          if (!moved) {
            this.tryStepTownNpc(ent, Math.floor(Math.random() * 4) * 2, 26);
          }
        }
      }
    }

    dirBetween(x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const sx = dx === 0 ? 0 : (dx > 0 ? 1 : -1);
      const sy = dy === 0 ? 0 : (dy > 0 ? 1 : -1);
      for (let d = 0; d < 8; d++) {
        if (C.DIR_DX[d] === sx && C.DIR_DY[d] === sy) return d;
      }
      return -1;
    }

    stepAutoPath() {
      const st = this.state;
      const g = this.game;
      const p = st.player;

      const interval = st.scene === C.SCENE.MAZE ? 9 : 6;
      if (this.autoStepTimer > 0) {
        this.autoStepTimer--;
        return;
      }
      this.autoStepTimer = interval;

      // Check target entity still alive & in interaction/attack range
      if (this.autoTargetEntity) {
        const target = this.autoTargetEntity;
        if (!target.alive) {
          this.cancelAutoPath();
          return;
        }
        if (st.scene === C.SCENE.MAZE) {
          const rayDir = g.combat.checkAttackRay(p, target);
          if (rayDir >= 0) {
            p.dir = rayDir;
            this.cancelAutoPath();
            g.combat.playerNormalAttack();
            return;
          }
        } else if (st.scene === C.SCENE.TOWN) {
          if (Math.max(Math.abs(p.tx - target.tx), Math.abs(p.ty - target.ty)) <= 1) {
            const d = this.dirBetween(p.tx, p.ty, target.tx, target.ty);
            if (d >= 0) {
              p.dir = d;
              target.dir = (p.dir + 4) & 7;
              this.syncEntityDirAnim(p, 0);
              this.syncEntityDirAnim(target, 0);
            }
            this.cancelAutoPath();
            const info = st.getDbNpc(target.npcId);
            if (info && info.scriptId > 0) g.vm.start(info.scriptId);
            return;
          }
        }
        if (!this.autoGoal || this.autoGoal.x !== target.tx || this.autoGoal.y !== target.ty) {
          const chasePath = g.mapEngine.findPath(p.tx, p.ty, target.tx, target.ty, true);
          if (chasePath.length > 0) {
            this.autoPath = chasePath;
            this.autoGoal = { x: target.tx, y: target.ty };
          } else {
            this.cancelAutoPath();
            return;
          }
        }
      }

      if (this.autoPath.length === 0) {
        this.cancelAutoPath();
        return;
      }

      const next = this.autoPath.shift();
      if (!st.map || next.x < 0 || next.y < 0 || next.x >= st.map.w || next.y >= st.map.h) {
        this.cancelAutoPath();
        return;
      }

      // If blocked (e.g., moving enemy stepped onto path), stop or re-path once
      if (st.map.l2[next.y * st.map.w + next.x] !== 0) {
        if (this.autoGoal) {
          const retry = g.mapEngine.findPath(p.tx, p.ty, this.autoGoal.x, this.autoGoal.y, !!this.autoTargetEntity);
          if (retry.length > 0 && (retry[0].x !== next.x || retry[0].y !== next.y)) {
            this.autoPath = retry;
          } else {
            this.cancelAutoPath();
          }
        } else {
          this.cancelAutoPath();
        }
        return;
      }

      const d = this.dirBetween(p.tx, p.ty, next.x, next.y);
      if (d < 0) {
        this.cancelAutoPath();
        return;
      }

      // Snapshot state before step to detect game-logic interruptions
      const hpBefore = p.stats[C.STAT.HP];
      const hungerBefore = p.stats[C.STAT.HUNGER];
      const sceneBefore = st.scene;
      const mapBefore = st.curMapId;
      const floorBefore = st.curFloor;
      const dungeonBefore = st.curDungeon;
      const flashBefore = p.hitFlash;

      let treasureInterrupted = false;
      if (st.scene === C.SCENE.TREASURE) {
        const eff = this.moveInTreasure(d);
        if (eff !== undefined && eff !== 0) {
          treasureInterrupted = true;
        }
      } else {
        g.combat.playerMove(d);
      }

      // Interrupt auto-pathfinding on any original game event / combat / hazard / transition
      if (
        treasureInterrupted ||
        g.vm.isBusy() ||
        st.scene !== sceneBefore ||
        st.curMapId !== mapBefore ||
        st.curFloor !== floorBefore ||
        st.curDungeon !== dungeonBefore ||
        p.stats[C.STAT.HP] < hpBefore ||
        (p.hitFlash > 0 && p.hitFlash > flashBefore) ||
        (hungerBefore > 69 && p.stats[C.STAT.HUNGER] <= 69) ||
        (hungerBefore > 39 && p.stats[C.STAT.HUNGER] <= 39)
      ) {
        this.cancelAutoPath();
      }
    }

    handleAction(action) {
      const st = this.state;
      const g = this.game;
      g.audio.unlock();
      this.checkSampleSaveCode(action);
      // Any explicit keyboard / virtual pad input interrupts auto-pathfinding
      this.cancelAutoPath();

      if (st.scene === C.SCENE.TITLE) {
        if (action === 'ok' || action === 'cancel') this.changeScene(C.SCENE.MAIN_MENU);
        return;
      }

      if (g.vm.isBusy()) {
        g.vm.handleAction(action);
        return;
      }

      if (st.scene === C.SCENE.MAIN_MENU) {
        this.handleMainMenu(action);
        return;
      }

      if (st.scene === C.SCENE.TOWN || st.scene === C.SCENE.MAZE || st.scene === C.SCENE.TREASURE) {
        if (st.scene === C.SCENE.TREASURE && st.treasureAnim) {
          return;
        }
        const dirMap = { up: 0, ne: 1, right: 2, se: 3, down: 4, sw: 5, left: 6, nw: 7 };
        if (st.scene === C.SCENE.MAZE && this.aimMode && !st.showMinimap) {
          if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
            this.rotateAimToward(action);
            g.audio.playSfx('select');
            return;
          }
          if (action === 'ne' || action === 'se' || action === 'sw' || action === 'nw') {
            this.aimDir = dirMap[action];
            st.player.dir = this.aimDir;
            this.syncEntityDirAnim(st.player, 0);
            g.audio.playSfx('select');
            return;
          }
          if (action === 'ok') {
            st.player.dir = this.aimDir;
            this.aimMode = false;
            if (this.pendingThrownItem > 0) {
              const tid = this.pendingThrownItem;
              this.pendingThrownItem = 0;
              g.combat.executeThrownItem(tid, this.aimDir);
            } else {
              g.combat.playerNormalAttack();
            }
            return;
          }
          if (action === 'cancel') {
            this.aimMode = false;
            this.pendingThrownItem = 0;
            g.audio.playSfx('select');
            return;
          }
          if (action.startsWith('skill')) {
            st.player.dir = this.aimDir;
            this.aimMode = false;
            this.pendingThrownItem = 0;
            const sid = parseInt(action.slice(5), 10) - 1;
            g.combat.useSkill(sid);
            return;
          }
          if (action === 'map') {
            this.aimMode = false;
            this.pendingThrownItem = 0;
          }
        }
        if (action === 'map') {
          st.showMinimap = !st.showMinimap;
          g.audio.playSfx('select');
          return;
        }
        if (st.showMinimap && (action === 'cancel' || action === 'ok')) {
          st.showMinimap = false;
          return;
        }
        if (action === 'cancel') {
          st.prevScene = st.scene;
          st.scene = C.SCENE.GAME_MENU;
          this.gameMenuTopIdx = 0;
          st.menuCursor = 0;
          st.menuSub = null;
          g.audio.playSfx('select');
          return;
        }
        if (action in dirMap) {
          if (st.scene === C.SCENE.TREASURE) {
            this.moveInTreasure(dirMap[action]);
          } else {
            g.combat.playerMove(dirMap[action]);
          }
          return;
        }
        if (action === 'ok') {
          if (st.scene === C.SCENE.MAZE) {
            this.aimMode = true;
            this.aimDir = st.player.dir & 7;
            g.audio.playSfx('select');
          } else if (st.scene === C.SCENE.TOWN) {
            this.interactNpcInFront();
          }
          return;
        }
        if (action.startsWith('skill')) {
          const sid = parseInt(action.slice(5), 10) - 1;
          g.combat.useSkill(sid);
          return;
        }
        return;
      }

      this.handleInGameMenu(action);
    }

    // ---- Pointer / Mouse / Touch Interaction ----
    handlePointerMove(cx, cy) {
      const st = this.state;
      // Topmost hit region wins (reverse order)
      for (let i = this.hitRegions.length - 1; i >= 0; i--) {
        const reg = this.hitRegions[i];
        if (cx >= reg.x && cx <= reg.x + reg.w && cy >= reg.y && cy <= reg.y + reg.h) {
          this.hoverTile = null;
          if (reg.onHover) reg.onHover();
          return (reg.onHover || reg.onClick) ? 'pointer' : 'default';
        }
      }

      if (
        !this.game.vm.isBusy() &&
        !st.showMinimap &&
        (st.scene === C.SCENE.TOWN || st.scene === C.SCENE.MAZE || st.scene === C.SCENE.TREASURE) &&
        st.map
      ) {
        const tx = Math.floor((cx + this.game.renderer.camX) / C.TILE_SIZE);
        const ty = Math.floor((cy + this.game.renderer.camY) / C.TILE_SIZE);
        if (tx >= 0 && ty >= 0 && tx < st.map.w && ty < st.map.h) {
          this.hoverTile = { tx, ty };
          return 'pointer';
        }
      }
      this.hoverTile = null;
      return 'default';
    }

    handlePointerLeave() {
      this.hoverTile = null;
    }

    handleWheel(deltaY) {
      const st = this.state;
      if (this.game.vm.isBusy()) return;
      if (
        st.scene === C.SCENE.BAG ||
        st.scene === C.SCENE.SHOP_BUY ||
        st.scene === C.SCENE.SHOP_SELL ||
        st.scene === C.SCENE.STORE ||
        st.scene === C.SCENE.TAKE
      ) {
        if (st.menuSub) {
          if (st.menuSub.kind === 'qty') {
            const step = deltaY < 0 ? 1 : -1;
            st.menuSub.qty = Math.max(1, Math.min(st.menuSub.maxQty, st.menuSub.qty + step));
            this.game.audio.playSfx('select');
          }
          return;
        }
        const list = this.getActiveItemList();
        if (list.length <= 8) return;
        const step = deltaY > 0 ? 1 : -1;
        st.menuScroll = Math.max(0, Math.min(list.length - 8, st.menuScroll + step));
        st.menuCursor = Math.max(st.menuScroll, Math.min(st.menuScroll + 7, st.menuCursor));
      }
    }

    handlePointerClick(cx, cy) {
      const st = this.state;
      const g = this.game;
      g.audio.unlock();

      // Check topmost hit region first
      for (let i = this.hitRegions.length - 1; i >= 0; i--) {
        const reg = this.hitRegions[i];
        if (cx >= reg.x && cx <= reg.x + reg.w && cy >= reg.y && cy <= reg.y + reg.h) {
          if (reg.onHover) reg.onHover();
          if (reg.onClick) reg.onClick();
          return;
        }
      }

      // If VM busy (e.g. clicking outside choice box), do nothing or advance dialog
      if (g.vm.isBusy()) {
        if (g.vm.dialog) g.vm.handleAction('ok');
        return;
      }

      if (st.showMinimap) {
        st.showMinimap = false;
        return;
      }

      // Clicking outside an in-game menu panel closes the menu / submenu
      if (
        st.scene === C.SCENE.GAME_MENU ||
        st.scene === C.SCENE.STATUS ||
        st.scene === C.SCENE.SKILL ||
        st.scene === C.SCENE.SYSTEM ||
        st.scene === C.SCENE.BAG ||
        st.scene === C.SCENE.SHOP_BUY ||
        st.scene === C.SCENE.SHOP_SELL ||
        st.scene === C.SCENE.STORE ||
        st.scene === C.SCENE.TAKE
      ) {
        this.closeMenu();
        return;
      }

      // World click -> auto-pathfind or interact/attack or open menu
      if (
        (st.scene === C.SCENE.TOWN || st.scene === C.SCENE.MAZE || st.scene === C.SCENE.TREASURE) &&
        st.map
      ) {
        if (st.scene === C.SCENE.TREASURE && st.treasureAnim) return;
        const tx = Math.floor((cx + g.renderer.camX) / C.TILE_SIZE);
        const ty = Math.floor((cy + g.renderer.camY) / C.TILE_SIZE);
        if (tx < 0 || ty < 0 || tx >= st.map.w || ty >= st.map.h) return;

        const p = st.player;
        if (st.scene === C.SCENE.MAZE && this.aimMode && this.pendingThrownItem > 0) {
          if (tx === p.tx && ty === p.ty) {
            this.aimMode = false;
            this.pendingThrownItem = 0;
            g.audio.playSfx('select');
            return;
          }
          const d = this.dirBetween(p.tx, p.ty, tx, ty);
          if (d >= 0) {
            const tid = this.pendingThrownItem;
            this.pendingThrownItem = 0;
            this.aimMode = false;
            this.aimDir = d;
            g.combat.executeThrownItem(tid, d);
            return;
          }
        }
        if (this.aimMode) {
          this.aimMode = false;
          this.pendingThrownItem = 0;
        }
        if (tx === p.tx && ty === p.ty) {
          this.handleAction('cancel');
          return;
        }

        const cell = st.map.l2[ty * st.map.w + tx];
        if (cell >= 101) {
          const target = st.findEntityByIdx(cell - 100);
          if (!target) return;
          if (st.scene === C.SCENE.MAZE) {
            const rayDir = g.combat.checkAttackRay(p, target);
            if (rayDir >= 0) {
              this.cancelAutoPath();
              p.dir = rayDir;
              g.combat.playerNormalAttack();
              return;
            }
          } else if (st.scene === C.SCENE.TOWN) {
            if (Math.max(Math.abs(p.tx - target.tx), Math.abs(p.ty - target.ty)) <= 1) {
              this.cancelAutoPath();
              const d = this.dirBetween(p.tx, p.ty, target.tx, target.ty);
              if (d >= 0) {
                p.dir = d;
                target.dir = (p.dir + 4) & 7;
                this.syncEntityDirAnim(p, 0);
                this.syncEntityDirAnim(target, 0);
              }
              const info = st.getDbNpc(target.npcId);
              if (info && info.scriptId > 0) g.vm.start(info.scriptId);
              return;
            }
          }
          const path = g.mapEngine.findPath(p.tx, p.ty, tx, ty, true);
          if (path.length > 0) {
            this.autoPath = path;
            this.autoGoal = { x: tx, y: ty };
            this.autoTargetEntity = target;
            this.autoStepTimer = 0;
          }
          return;
        }

        if (cell === 0) {
          const path = g.mapEngine.findPath(p.tx, p.ty, tx, ty, false);
          if (path.length > 0) {
            this.autoPath = path;
            this.autoGoal = { x: tx, y: ty };
            this.autoTargetEntity = null;
            this.autoStepTimer = 0;
          }
        }
      }
    }

    handleMainMenu(action) {
      const st = this.state;
      const g = this.game;
      if (this.confirmNewGame) {
        if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
          this.confirmIdx = 1 - this.confirmIdx;
          g.audio.playSfx('select');
        } else if (action === 'ok') {
          this.confirmNewGame = false;
          if (this.confirmIdx === 0) {
            st.initNewGame();
            this.changeScene(C.SCENE.CUTSCENE);
            g.vm.start(62);
          }
        } else if (action === 'cancel') {
          this.confirmNewGame = false;
        }
        return;
      }
      const opts = this.getMainMenuOptions();
      if (this.mainMenuIdx >= opts.length) this.mainMenuIdx = opts.length - 1;
      if (action === 'up') {
        this.mainMenuIdx = (this.mainMenuIdx - 1 + opts.length) % opts.length;
        g.audio.playSfx('select');
      } else if (action === 'down') {
        this.mainMenuIdx = (this.mainMenuIdx + 1) % opts.length;
        g.audio.playSfx('select');
      } else if (action === 'ok') {
        const picked = opts[this.mainMenuIdx];
        g.audio.playSfx('select');
        if (picked === '继续游戏') {
          if (st.loadFromLocalStorage()) {
            this.resumeLoadedGame();
          }
        } else if (picked === '新 游 戏') {
          if (st.hasSave()) {
            this.confirmNewGame = true;
            this.confirmIdx = 1;
          } else {
            st.initNewGame();
            this.changeScene(C.SCENE.CUTSCENE);
            g.vm.start(62);
          }
        } else if (picked === '帮助关于') {
          g.vm.start(138);
        } else if (picked === '载入示例存档') {
          g.loadSampleSave();
        }
      }
    }

    interactNpcInFront() {
      const st = this.state;
      const p = st.player;
      const tx = p.tx + C.DIR_DX[p.dir & 7];
      const ty = p.ty + C.DIR_DY[p.dir & 7];
      if (!st.map || tx < 0 || ty < 0 || tx >= st.map.w || ty >= st.map.h) return;
      const cell = st.map.l2[ty * st.map.w + tx];
      if (cell >= 101) {
        const npc = st.findEntityByIdx(cell - 100);
        if (npc) {
          npc.dir = (p.dir + 4) & 7;
          this.syncEntityDirAnim(npc, 0);
          const info = st.getDbNpc(npc.npcId);
          if (info && info.scriptId > 0) {
            this.game.vm.start(info.scriptId);
          }
        }
      }
    }

    moveInTreasure(dir) {
      const st = this.state;
      if (st.treasureAnim) return undefined;
      const p = st.player;
      p.dir = dir & 7;
      const nx = p.tx + C.DIR_DX[p.dir];
      const ny = p.ty + C.DIR_DY[p.dir];
      if (!st.map || nx < 0 || ny < 0 || nx >= st.map.w || ny >= st.map.h || st.map.l2[ny * st.map.w + nx] !== 0) {
        p.walkAnimFrames = 0;
        this.syncEntityDirAnim(p, 0);
        p.animFrame = 0;
        p.animTimerMs = 0;
        return undefined;
      }
      this.game.mapEngine.moveEntity(p, nx, ny);
      p.walkAnimFrames = 12;
      this.syncEntityDirAnim(p, 4);
      this.game.audio.playSfx('step');
      const tile = st.map.l0[ny * st.map.w + nx];
      const tr = st.treasure;
      if (ny === 9 && (nx === 4 || nx === 5)) {
        if (tr && tr.leftEntrance) {
          tr.leftEntrance = false;
          this.game.vm.start(78);
          return 7;
        }
        return 0;
      }
      if (tr && ny < 9) {
        tr.leftEntrance = true;
      }
      if (tr && tile in tr.effectMap) {
        return this.triggerTreasureTile(nx, ny, 0);
      }
      return undefined;
    }

    triggerTreasureTile(tx, ty, depth = 0) {
      if (depth > 12) return undefined;
      const st = this.state;
      const p = st.player;
      const tr = st.treasure;
      if (!st.map || !tr) return undefined;
      const cellIdx = ty * st.map.w + tx;
      const tile = st.map.l0[cellIdx];
      if (!(tile in tr.effectMap)) return undefined;
      const eff = tr.effectMap[tile];
      tr.revealed[tile] = true;
      if (eff === 0) {
        st.addToast('安全地板');
      } else if (eff === 1) {
        const maxHp = p.stats[C.STAT.MAX_HP];
        const heal = Math.max(1, Math.trunc(maxHp / 10));
        const gained = Math.min(heal, maxHp - p.stats[C.STAT.HP]);
        p.stats[C.STAT.HP] = Math.min(maxHp, p.stats[C.STAT.HP] + heal);
        st.map.l0[cellIdx] = tr.safeTile;
        st.addFloatingText(p.tx, p.ty, '+' + gained, '#8ef0c0');
        st.addToast('回血地板！生命恢复');
      } else if (eff === 2) {
        const dmg = Math.trunc(p.stats[C.STAT.MAX_HP] / 10);
        p.stats[C.STAT.HP] = Math.max(0, p.stats[C.STAT.HP] - dmg);
        st.map.l0[cellIdx] = tr.safeTile;
        st.addFloatingText(p.tx, p.ty, '-' + dmg, '#ff4d4d');
        st.addToast('机关陷阱！生命减少');
        if (p.stats[C.STAT.HP] <= 0) {
          st.addToast('游戏结束, 将被传送回地面.');
          this.game.vm.start(63);
        }
      } else if (eff === 3) {
        st.map.l0[cellIdx] = tr.safeTile;
        let rx = p.tx;
        let ry = p.ty;
        for (let tries = 0; tries < 24; tries++) {
          const cx = 1 + Math.floor(Math.random() * 8);
          const cy = 1 + Math.floor(Math.random() * 8);
          if (st.map.l2[cy * st.map.w + cx] === 0) {
            rx = cx;
            ry = cy;
            break;
          }
        }
        st.addToast('传送地板！');
        this.cancelAutoPath();
        // Matches eg.mod:0x10d14..0x10dc8: 8 BREW ticks (24 frames @60fps) spin + fly-up/drop-in
        st.treasureAnim = {
          type: 1,
          framesLeft: 24,
          totalFrames: 24,
          startX: p.tx,
          startY: p.ty,
          targetX: rx,
          targetY: ry,
          movedToTarget: false,
          depth,
        };
        p.walkAnimFrames = 0;
        p.moveStepFrames = 0;
        p.pixelOffX = 0;
        p.pixelOffY = 0;
      } else if (eff === 4) {
        const dmg = Math.trunc(p.stats[C.STAT.MAX_HP] / 2);
        p.stats[C.STAT.HP] = Math.max(0, p.stats[C.STAT.HP] - dmg);
        st.map.l0[cellIdx] = tr.safeTile;
        st.addFloatingText(p.tx, p.ty, '-' + dmg, '#ff4d4d');
        st.addToast('重伤陷阱！生命大幅减少');
        if (p.stats[C.STAT.HP] <= 0) {
          st.addToast('游戏结束, 将被传送回地面.');
          this.game.vm.start(63);
        }
      } else if (eff === 5) {
        st.map.l0[cellIdx] = tr.safeTile;
        let sx = p.tx;
        let sy = p.ty;
        let moved = false;
        for (let tries = 0; tries < 16; tries++) {
          const rd = Math.floor(Math.random() * 8);
          const cx = p.tx + C.DIR_DX[rd];
          const cy = p.ty + C.DIR_DY[rd];
          if (cx >= 1 && cx <= 8 && cy >= 1 && cy <= 8 && st.map.l2[cy * st.map.w + cx] === 0) {
            sx = cx;
            sy = cy;
            moved = true;
            break;
          }
        }
        st.addToast('滑动地板！');
        this.cancelAutoPath();
        // Matches eg.mod:0x10d14..0x10e0c: spin + smooth 1-tile slide before chaining landed tile
        st.treasureAnim = {
          type: 2,
          framesLeft: 18,
          totalFrames: 18,
          startX: p.tx,
          startY: p.ty,
          targetX: sx,
          targetY: sy,
          movedToTarget: !moved,
          depth,
        };
        p.walkAnimFrames = 0;
        p.moveStepFrames = 0;
        p.pixelOffX = 0;
        p.pixelOffY = 0;
      } else if (eff === 6) {
        st.map.l0[cellIdx] = tr.safeTile;
        this.game.audio.playSfx('chest');
        this.game.vm.start(135);
      }
      return eff;
    }

    updateTreasureAnim() {
      const st = this.state;
      const anim = st.treasureAnim;
      const p = st.player;
      const tr = st.treasure;
      if (!anim || !st.map) {
        st.treasureAnim = null;
        return;
      }
      anim.framesLeft--;
      const elapsed = anim.totalFrames - anim.framesLeft;

      // Rotate player 90 deg clockwise every BREW tick (eg.mod:0x10d20..0x10d3c: dir = (dir + 2) % 8)
      if (elapsed % 3 === 1) {
        p.dir = (p.dir + 2) & 7;
        this.syncEntityDirAnim(p, 0);
        p.animFrame = 0;
        p.animTimerMs = 0;
      }

      if (anim.type === 1) {
        // Teleport: first half lifts straight up to y=0, second half drops straight down onto target
        const half = anim.totalFrames / 2;
        if (anim.framesLeft > half) {
          const frac = (anim.framesLeft - half) / half; // 1 -> 0
          const startPxY = anim.startY * C.TILE_SIZE;
          p.pixelOffX = 0;
          p.pixelOffY = -(1 - frac) * startPxY;
        } else {
          if (!anim.movedToTarget) {
            anim.movedToTarget = true;
            if (st.map.l2[anim.targetY * st.map.w + anim.targetX] === 0) {
              this.game.mapEngine.moveEntity(p, anim.targetX, anim.targetY, true);
            }
          }
          const frac = Math.max(0, anim.framesLeft) / half; // 1 -> 0
          const targetPxY = p.ty * C.TILE_SIZE;
          p.pixelOffX = 0;
          p.pixelOffY = -frac * targetPxY;
        }
      } else if (anim.type === 2) {
        // Slide: smoothly glide 1 tile while spinning
        const progress = Math.min(1, elapsed / anim.totalFrames);
        p.pixelOffX = (anim.targetX - anim.startX) * C.TILE_SIZE * progress;
        p.pixelOffY = (anim.targetY - anim.startY) * C.TILE_SIZE * progress;
      }

      if (anim.framesLeft <= 0) {
        const prevX = anim.startX;
        const prevY = anim.startY;
        const depth = anim.depth;
        if (anim.type === 2 && !anim.movedToTarget) {
          if (st.map.l2[anim.targetY * st.map.w + anim.targetX] === 0) {
            this.game.mapEngine.moveEntity(p, anim.targetX, anim.targetY);
          }
        }
        p.pixelOffX = 0;
        p.pixelOffY = 0;
        p.walkAnimFrames = 0;
        st.treasureAnim = null;
        if (tr && (p.tx !== prevX || p.ty !== prevY) && st.map.l0[p.ty * st.map.w + p.tx] !== tr.safeTile) {
          this.triggerTreasureTile(p.tx, p.ty, depth + 1);
        }
      }
    }

    // ---- In-Game Menu Input ----
    handleInGameMenu(action) {
      const st = this.state;
      const g = this.game;

      if (st.scene === C.SCENE.GAME_MENU) {
        const items = ['状态属性', '背包物品', '武学技能', '迷你地图', '系统设置', '返回游戏'];
        if (action === 'up') {
          st.menuCursor = (st.menuCursor - 1 + items.length) % items.length;
          g.audio.playSfx('select');
        } else if (action === 'down') {
          st.menuCursor = (st.menuCursor + 1) % items.length;
          g.audio.playSfx('select');
        } else if (action === 'cancel') {
          st.scene = st.prevScene || C.SCENE.TOWN;
        } else if (action === 'ok') {
          this.gameMenuTopIdx = st.menuCursor;
          g.audio.playSfx('select');
          if (st.menuCursor === 0) { st.scene = C.SCENE.STATUS; st.menuCursor = 0; }
          else if (st.menuCursor === 1) { st.scene = C.SCENE.BAG; st.menuCursor = 0; st.menuScroll = 0; }
          else if (st.menuCursor === 2) { st.scene = C.SCENE.SKILL; st.menuCursor = 0; }
          else if (st.menuCursor === 3) { st.scene = st.prevScene || C.SCENE.TOWN; st.showMinimap = true; }
          else if (st.menuCursor === 4) { st.scene = C.SCENE.SYSTEM; st.menuCursor = 0; }
          else { st.scene = st.prevScene || C.SCENE.TOWN; }
        }
        return;
      }

      if (st.scene === C.SCENE.STATUS) {
        if (action === 'up') { st.menuCursor = (st.menuCursor + 3) % 4; g.audio.playSfx('select'); }
        else if (action === 'down') { st.menuCursor = (st.menuCursor + 1) % 4; g.audio.playSfx('select'); }
        else if (action === 'cancel') { this.closeMenu(); }
        else if (action === 'ok') {
          const s = st.player.stats;
          if (st.menuCursor === 0 && s[C.STAT.STAT_POINTS] > 0) {
            if (s[C.STAT.STAMINA] < 0x7fffffff) {
              s[C.STAT.STAMINA]++; s[C.STAT.STAT_POINTS]--; st.recalcStats(); g.audio.playSfx('select');
            } else {
              st.addToast('体力已达上限');
            }
          } else if (st.menuCursor === 1 && s[C.STAT.STAT_POINTS] > 0) {
            if (s[C.STAT.STRENGTH] < 0x7fffffff) {
              s[C.STAT.STRENGTH]++; s[C.STAT.STAT_POINTS]--; st.recalcStats(); g.audio.playSfx('select');
            } else {
              st.addToast('力量已达上限');
            }
          } else if (st.menuCursor === 2) {
            const oldW = st.getEquippedWeaponId();
            if (oldW > 0) {
              st.addItem(oldW, 1);
              st.setEquipped(0, st.getEquippedArmorId());
              s[C.STAT.WEAPON_ATK] = 0; s[C.STAT.RANGE_MASK] = 0; st.recalcStats();
              st.addToast('已卸下武器');
            }
          } else if (st.menuCursor === 3) {
            const oldA = st.getEquippedArmorId();
            if (oldA > 0) {
              st.addItem(oldA, 1);
              st.setEquipped(st.getEquippedWeaponId(), 0);
              s[C.STAT.ARMOR_DEF] = 0; st.recalcStats();
              st.addToast('已卸下防具');
            }
          }
        }
        return;
      }

      if (st.scene === C.SCENE.SKILL) {
        if (action === 'up') { st.menuCursor = (st.menuCursor + 5) % 6; g.audio.playSfx('select'); }
        else if (action === 'down') { st.menuCursor = (st.menuCursor + 1) % 6; g.audio.playSfx('select'); }
        else if (action === 'cancel') { this.closeMenu(); }
        else if (action === 'ok') {
          const sid = st.menuCursor;
          if (st.skills[sid].level > 0) {
            st.scene = st.prevScene || C.SCENE.MAZE;
            g.combat.useSkill(sid);
          } else {
            st.addToast('尚未学会该技能');
          }
        }
        return;
      }

      if (st.scene === C.SCENE.SYSTEM) {
        const items = [
          `声音: ${st.soundEnabled ? '开' : '关'}`,
          `虚拟键盘: ${st.showVPad ? '开' : '关'}`,
          '保存游戏',
          '帮助关于',
          '返回标题',
        ];
        if (action === 'up') { st.menuCursor = (st.menuCursor - 1 + items.length) % items.length; g.audio.playSfx('select'); }
        else if (action === 'down') { st.menuCursor = (st.menuCursor + 1) % items.length; g.audio.playSfx('select'); }
        else if (action === 'cancel') { this.closeMenu(); }
        else if (action === 'ok') {
          g.audio.playSfx('select');
          if (st.menuCursor === 0) {
            st.soundEnabled = !st.soundEnabled;
            g.audio.setEnabled(st.soundEnabled);
          } else if (st.menuCursor === 1) {
            st.showVPad = !st.showVPad;
            g.syncVPadVisibility();
          } else if (st.menuCursor === 2) {
            if (!st.canSaveNow()) {
              st.addToast('当前画面无法保存');
            } else if (st.saveToLocalStorage()) {
              st.addToast(`游戏已保存 (${st.getCurrentAreaName()})`);
            } else {
              st.addToast('保存失败');
            }
          } else if (st.menuCursor === 3) {
            g.vm.start(138);
          } else if (st.menuCursor === 4) {
            this.changeScene(C.SCENE.MAIN_MENU);
          }
        }
        return;
      }

      const list = this.getActiveItemList();
      if (st.menuSub) {
        this.handleItemSubMenu(action, list);
        return;
      }
      if (action === 'cancel') { this.closeMenu(); return; }
      if (!list.length) return;
      if (action === 'up') {
        st.menuCursor = (st.menuCursor - 1 + list.length) % list.length;
        this.syncItemMenuScroll(list);
        g.audio.playSfx('select');
      } else if (action === 'down') {
        st.menuCursor = (st.menuCursor + 1) % list.length;
        this.syncItemMenuScroll(list);
        g.audio.playSfx('select');
      } else if (action === 'ok') {
        const entry = list[st.menuCursor];
        const item = st.getDbItem(entry.id);
        if (!item) return;
        let actions = ['查看'];
        if (st.scene === C.SCENE.BAG) {
          actions = ['查看', (item.flags === 7 || item.flags === 11) ? '装备' : '使用', '丢弃'];
        } else if (st.scene === C.SCENE.SHOP_BUY) {
          actions = ['查看', '购买'];
        } else if (st.scene === C.SCENE.SHOP_SELL) {
          actions = ['查看', '卖出'];
        } else if (st.scene === C.SCENE.STORE) {
          actions = ['查看', '存放'];
        } else if (st.scene === C.SCENE.TAKE) {
          actions = ['查看', '取出'];
        }
        st.menuSub = { kind: 'actions', entry, item, actions, idx: 0 };
        g.audio.playSfx('select');
      }
    }

    executeBulkItemAction(act, item, qty) {
      const st = this.state;
      const n = Math.max(1, Math.trunc(qty || 1));
      const suffix = n > 1 ? ` x${n}` : '';
      if (act === '丢弃') {
        if ((item.flags & 2) === 0) {
          st.addToast('这么重要的东西,丢了多可惜.');
          return;
        }
        st.removeItem(item.id, n);
        st.addToast(`丢弃了 ${item.name}${suffix}`);
      } else if (act === '购买') {
        const isFree = st.scene === C.SCENE.SHOP_BUY && st.debugShopActive;
        const total = isFree ? 0 : item.buyPrice * n;
        if (!isFree && st.player.stats[C.STAT.GOLD] < total) {
          st.addToast('好像钱不够……');
          return;
        }
        if (!isFree) st.player.stats[C.STAT.GOLD] = Math.max(0, st.player.stats[C.STAT.GOLD] - total);
        st.addItem(item.id, n);
        if (!isFree) st.removeItemFromList(st.shopStock, item.id, n);
        st.addToast(`购买了 ${item.name}${suffix}`);
      } else if (act === '卖出') {
        if ((item.flags & 2) === 0 || item.sellPrice <= 0) {
          st.addToast('这么重要的东西,还是不要卖了.');
          return;
        }
        const gain = item.sellPrice * n;
        const beforeGold = st.player.stats[C.STAT.GOLD];
        st.removeItem(item.id, n);
        const nextGold = Math.min(0x7fffffff, beforeGold + gain);
        st.player.stats[C.STAT.GOLD] = nextGold;
        const actualGain = Math.max(0, nextGold - beforeGold);
        st.addToast(`卖出 ${item.name}${suffix} +${actualGain}G`);
      } else if (act === '存放') {
        st.removeItem(item.id, n);
        st.addItemToList(st.storage, item.id, n);
        st.addToast(`存放了 ${item.name}${suffix}`);
      } else if (act === '取出') {
        st.removeItemFromList(st.storage, item.id, n);
        st.addItem(item.id, n);
        st.addToast(`取出了 ${item.name}${suffix}`);
      }
      this.syncItemMenuScroll(this.getActiveItemList());
    }

    handleItemSubMenu(action, list) {
      const st = this.state;
      const g = this.game;
      const sub = st.menuSub;
      if (action === 'cancel') {
        st.menuSub = null;
        return;
      }
      if (sub.kind === 'desc') {
        if (action === 'ok') st.menuSub = null;
        return;
      }
      if (sub.kind === 'qty') {
        if (action === 'up' || action === 'right') {
          sub.qty = sub.qty < sub.maxQty ? sub.qty + 1 : 1;
          g.audio.playSfx('select');
        } else if (action === 'down' || action === 'left') {
          sub.qty = sub.qty > 1 ? sub.qty - 1 : sub.maxQty;
          g.audio.playSfx('select');
        } else if (action === 'ok') {
          this.executeBulkItemAction(sub.act, sub.item, sub.qty);
          st.menuSub = null;
          g.audio.playSfx('select');
        }
        return;
      }
      if (sub.kind === 'actions') {
        if (action === 'up') { sub.idx = (sub.idx - 1 + sub.actions.length) % sub.actions.length; g.audio.playSfx('select'); }
        else if (action === 'down') { sub.idx = (sub.idx + 1) % sub.actions.length; g.audio.playSfx('select'); }
        else if (action === 'ok') {
          const act = sub.actions[sub.idx];
          const item = sub.item;
          if (act === '查看') {
            st.menuSub = { kind: 'desc', item };
          } else if (act === '使用' || act === '装备') {
            const prev = st.prevScene || C.SCENE.TOWN;
            if (act === '使用' && prev === C.SCENE.MAZE && (item.id === 11 || item.id === 15 || item.id === 18 || item.id === 19)) {
              st.menuSub = null;
              st.scene = C.SCENE.MAZE;
              this.aimMode = true;
              this.aimDir = st.player.dir & 7;
              this.pendingThrownItem = item.id;
              st.addToast(`瞄准投掷 ${item.name}（方向键转向，确定投掷）`);
              return;
            }
            st.menuSub = null;
            const switchToMaze = prev === C.SCENE.MAZE && item.flags !== 7 && item.flags !== 11;
            const oldScene = st.scene;
            if (switchToMaze) st.scene = C.SCENE.MAZE;
            const ok = g.combat.useItem(item.id);
            if (switchToMaze && !ok) {
              st.scene = oldScene;
            }
            this.syncItemMenuScroll(this.getActiveItemList());
          } else if (act === '丢弃' || act === '购买' || act === '卖出' || act === '存放' || act === '取出') {
            if (act === '丢弃' && (item.flags & 2) === 0) {
              st.addToast('这么重要的东西,丢了多可惜.');
              st.menuSub = null;
              return;
            }
            if (act === '卖出' && ((item.flags & 2) === 0 || item.sellPrice <= 0)) {
              st.addToast('这么重要的东西,还是不要卖了.');
              st.menuSub = null;
              return;
            }
            const isFree = st.scene === C.SCENE.SHOP_BUY && st.debugShopActive;
            if (act === '购买' && !isFree && st.player.stats[C.STAT.GOLD] < item.buyPrice) {
              st.addToast('好像钱不够……');
              st.menuSub = null;
              return;
            }
            const maxQty = sub.entry ? Math.max(1, sub.entry.qty) : 1;
            if (maxQty <= 1) {
              this.executeBulkItemAction(act, item, 1);
              st.menuSub = null;
            } else {
              st.menuSub = { kind: 'qty', act, item, qty: 1, maxQty };
              g.audio.playSfx('select');
            }
          }
        }
      }
    }

    syncItemMenuScroll(list, visible = 8) {
      const st = this.state;
      if (!list || !list.length) {
        st.menuCursor = 0;
        st.menuScroll = 0;
        return;
      }
      st.menuCursor = Math.max(0, Math.min(list.length - 1, st.menuCursor));
      const maxScroll = Math.max(0, list.length - visible);
      st.menuScroll = Math.max(0, Math.min(maxScroll, st.menuScroll));
      if (st.menuCursor < st.menuScroll) {
        st.menuScroll = st.menuCursor;
      } else if (st.menuCursor >= st.menuScroll + visible) {
        st.menuScroll = st.menuCursor - visible + 1;
      }
    }

    getActiveItemList() {
      const st = this.state;
      if (st.scene === C.SCENE.SHOP_BUY) return st.shopStock;
      if (st.scene === C.SCENE.TAKE) return st.storage;
      return st.inventory;
    }

    // ---- Rendering (Pixel Art Layer -> HiDPI Vector/Text Layer) ----
    render(r) {
      const st = this.state;
      const ctx = r.ctx;
      this.hitRegions = [];
      r.beginFrame();
      r.clear('#07060b');

      if (st.scene === C.SCENE.TITLE) {
        r.clear('#000');
        r.drawPixelImageCentered(49);
        r.flushPixelLayer();
        ctx.font = '10px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#a89a78';
        ctx.fillText('2008 北京极品无限 · HTML5 PC 重构版', C.SCREEN_W / 2, C.SCREEN_H - 22);
        ctx.textAlign = 'left';
        this.addHitRegion(0, 0, C.SCREEN_W, C.SCREEN_H, null, () => this.handleAction('ok'));
        return;
      }

      if (st.scene === C.SCENE.MAIN_MENU) {
        r.drawImageFull(35);
        r.drawPixelImage(36, 0, 0);
        r.flushPixelLayer();

        if (this.confirmNewGame) {
          r.drawDialogBox('', '新游戏会覆盖原来的存档', 0, st.frameTick, 0);
          this.addHitRegion(0, 0, C.SCREEN_W, C.SCREEN_H, null, () => { this.confirmNewGame = false; });
          const ch = r.drawChoiceBox(['继续', '取消'], this.confirmIdx, true);
          this.addHitRegion(ch.bx, ch.by, ch.bw, ch.bh, null, null);
          if (ch.closeRect) {
            this.addHitRegion(
              ch.closeRect.x, ch.closeRect.y, ch.closeRect.w, ch.closeRect.h,
              null,
              () => { this.confirmNewGame = false; }
            );
          }
          for (const rect of ch.itemRects) {
            this.addHitRegion(
              rect.x, rect.y, rect.w, rect.h,
              () => { this.confirmIdx = rect.idx; },
              () => { this.confirmIdx = rect.idx; this.handleAction('ok'); }
            );
          }
          this.renderVmOverlay(r);
          return;
        }
        const opts = this.getMainMenuOptions();
        if (this.mainMenuIdx >= opts.length) this.mainMenuIdx = opts.length - 1;
        const bx = 62, bw = 116, by = 186, bh = opts.length * 24 + 14;
        ctx.fillStyle = 'rgba(14, 10, 18, 0.84)';
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = '#d4af5f';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
        ctx.font = 'bold 12px "Microsoft YaHei", SimSun, sans-serif';
        ctx.textAlign = 'center';
        for (let i = 0; i < opts.length; i++) {
          const iy = by + 7 + i * 24;
          if (i === this.mainMenuIdx) {
            ctx.fillStyle = 'rgba(212, 175, 95, 0.35)';
            ctx.fillRect(bx + 5, iy, bw - 10, 20);
            ctx.fillStyle = '#ffe58f';
            ctx.fillText(`▸ ${opts[i]} ◂`, C.SCREEN_W / 2, iy + 14);
          } else {
            ctx.fillStyle = '#ece2cc';
            ctx.fillText(opts[i], C.SCREEN_W / 2, iy + 14);
          }
          this.addHitRegion(
            bx + 5, iy, bw - 10, 24,
            () => { this.mainMenuIdx = i; },
            () => { this.mainMenuIdx = i; this.handleAction('ok'); }
          );
        }
        ctx.textAlign = 'left';
        this.renderVmOverlay(r);
        return;
      }

      // World / Cutscene pixel backdrop
      if (st.bgImageId >= 0) {
        r.drawImageFull(st.bgImageId);
      } else if (st.map) {
        r.drawMapAndEntitiesPixels(st);
      }
      r.flushPixelLayer();

      // World HiDPI overlays (hover tile, auto-path, HP bars, status badges, floating texts)
      if (st.bgImageId < 0 && st.map) {
        const showHover = !this.game.vm.isBusy() && !st.showMinimap &&
          (st.scene === C.SCENE.TOWN || st.scene === C.SCENE.MAZE || st.scene === C.SCENE.TREASURE);
        const aimMask = this.pendingThrownItem > 0 ? 1 : null;
        const aimState = this.aimMode && st.scene === C.SCENE.MAZE && !this.game.vm.isBusy() && !st.showMinimap
          ? { dir: this.aimDir, tiles: this.game.combat.getAttackPreviewTiles(this.aimDir, aimMask) }
          : null;
        r.drawWorldOverlays(
          st,
          showHover ? this.hoverTile : null,
          this.autoPath,
          this.autoGoal,
          this.autoTargetEntity,
          aimState
        );
      }

      const worldScene =
        st.scene === C.SCENE.TOWN ||
        st.scene === C.SCENE.MAZE ||
        st.scene === C.SCENE.TREASURE ||
        st.prevScene === C.SCENE.TOWN ||
        st.prevScene === C.SCENE.MAZE ||
        st.prevScene === C.SCENE.TREASURE;
      if (worldScene && st.scene !== C.SCENE.CUTSCENE && !this.game.vm.dialog) {
        r.drawMazeHud(st);
      }

      if (st.showMinimap) {
        r.drawMinimap(st);
        this.addHitRegion(0, 0, C.SCREEN_W, C.SCREEN_H, null, () => { st.showMinimap = false; });
      }

      if (st.scene === C.SCENE.GAME_MENU) {
        this.renderGameMenu(r);
      } else if (st.scene === C.SCENE.STATUS) {
        this.renderStatusMenu(r);
      } else if (st.scene === C.SCENE.SKILL) {
        this.renderSkillMenu(r);
      } else if (st.scene === C.SCENE.SYSTEM) {
        this.renderSystemMenu(r);
      } else if (
        st.scene === C.SCENE.BAG ||
        st.scene === C.SCENE.SHOP_BUY ||
        st.scene === C.SCENE.SHOP_SELL ||
        st.scene === C.SCENE.STORE ||
        st.scene === C.SCENE.TAKE
      ) {
        this.renderItemMenu(r);
      }

      r.drawToasts(st);
      this.renderVmOverlay(r);
    }

    renderVmOverlay(r) {
      const vm = this.game.vm;
      if (vm.dialog) {
        const d = vm.dialog;
        const box = r.drawDialogBox(
          d.speaker,
          d.pages[d.pageIdx] || '',
          d.style,
          this.state.frameTick,
          d.scrollY,
          d.pageIdx,
          d.pages.length
        );
        if (d.style === 5) d.scrollMax = box.scrollMax;
        this.addHitRegion(0, 0, C.SCREEN_W, C.SCREEN_H, null, () => vm.handleAction('ok'));
      }
      if (vm.choice) {
        this.addHitRegion(0, 0, C.SCREEN_W, C.SCREEN_H, null, () => vm.handleAction('cancel'));
        const ch = r.drawChoiceBox(vm.choice.options, vm.choice.selected, true);
        this.addHitRegion(ch.bx, ch.by, ch.bw, ch.bh, null, null);
        if (ch.closeRect) {
          this.addHitRegion(
            ch.closeRect.x, ch.closeRect.y, ch.closeRect.w, ch.closeRect.h,
            null,
            () => vm.handleAction('cancel')
          );
        }
        for (const rect of ch.itemRects) {
          this.addHitRegion(
            rect.x, rect.y, rect.w, rect.h,
            () => { vm.choice.selected = rect.idx; },
            () => { vm.choice.selected = rect.idx; vm.handleAction('ok'); }
          );
        }
      }
    }

    drawPanel(ctx, x, y, w, h, title, showClose = true) {
      ctx.fillStyle = 'rgba(14, 11, 20, 0.94)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#d4af5f';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      if (title) {
        ctx.fillStyle = '#2d2118';
        ctx.fillRect(x + 2, y + 2, w - 4, 20);
        ctx.font = 'bold 11px "Microsoft YaHei", SimSun, sans-serif';
        ctx.fillStyle = '#ffd97d';
        ctx.fillText(title, x + 8, y + 16);
      }
      this.addHitRegion(x, y, w, h, null, null);
      if (showClose) {
        const cx = x + w - 20;
        const cy = y + 3;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(cx, cy, 17, 17);
        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = '#e8c47c';
        ctx.fillText('×', cx + 5, cy + 12);
        this.addHitRegion(cx, cy, 17, 17, null, () => this.closeMenu());
      }
    }

    renderGameMenu(r) {
      const ctx = r.ctx;
      const items = ['状态属性', '背包物品', '武学技能', '迷你地图', '系统设置', '返回游戏'];
      this.drawPanel(ctx, 64, 72, 112, items.length * 24 + 34, '游戏菜单', true);
      ctx.font = '11px "Microsoft YaHei", sans-serif';
      for (let i = 0; i < items.length; i++) {
        const iy = 100 + i * 24;
        if (i === this.state.menuCursor) {
          ctx.fillStyle = 'rgba(212, 175, 95, 0.35)';
          ctx.fillRect(68, iy, 104, 20);
          ctx.fillStyle = '#ffe58f';
          ctx.fillText('▸ ' + items[i], 76, iy + 14);
        } else {
          ctx.fillStyle = '#efe5cf';
          ctx.fillText('  ' + items[i], 76, iy + 14);
        }
        this.addHitRegion(
          68, iy, 104, 24,
          () => { this.state.menuCursor = i; },
          () => { this.state.menuCursor = i; this.handleInGameMenu('ok'); }
        );
      }
    }

    renderStatusMenu(r) {
      const ctx = r.ctx;
      const st = this.state;
      const s = st.player.stats;
      const wItem = st.getDbItem(st.getEquippedWeaponId());
      const aItem = st.getDbItem(st.getEquippedArmorId());
      this.drawPanel(ctx, 14, 28, 212, 264, '吴铭 · 状态属性', true);
      ctx.font = '11px "Microsoft YaHei", monospace';
      ctx.fillStyle = '#f4e9d0';
      const lines = [
        `等级: LV ${s[C.STAT.LEVEL]}   经验: ${s[C.STAT.EXP]}/${s[C.STAT.LEVEL] * 20}`,
        `生命值: ${s[C.STAT.HP]} / ${s[C.STAT.MAX_HP]}`,
        `饱食度: ${s[C.STAT.HUNGER]} / 100`,
        `攻击力: ${s[C.STAT.ATK]}  (武器 +${s[C.STAT.WEAPON_ATK]})`,
        `防御力: ${s[C.STAT.DEF]}  (防具 +${s[C.STAT.ARMOR_DEF]})`,
        `金钱: ${s[C.STAT.GOLD]} G`,
        `剩余属性点: ${s[C.STAT.STAT_POINTS]}`,
      ];
      lines.forEach((ln, i) => ctx.fillText(ln, 24, 66 + i * 18));

      const actions = [
        `体力: ${s[C.STAT.STAMINA]}  ${s[C.STAT.STAT_POINTS] > 0 ? '[+1]' : ''}`,
        `力量: ${s[C.STAT.STRENGTH]}  ${s[C.STAT.STAT_POINTS] > 0 ? '[+1]' : ''}`,
        `武器: ${wItem ? wItem.name + ' [卸下]' : '无'}`,
        `防具: ${aItem ? aItem.name + ' [卸下]' : '无'}`,
      ];
      for (let i = 0; i < actions.length; i++) {
        const iy = 198 + i * 20;
        if (i === st.menuCursor) {
          ctx.fillStyle = 'rgba(212, 175, 95, 0.35)';
          ctx.fillRect(20, iy, 200, 18);
          ctx.fillStyle = '#ffe58f';
        } else {
          ctx.fillStyle = '#e5dac2';
        }
        ctx.fillText((i === st.menuCursor ? '▸ ' : '  ') + actions[i], 24, iy + 13);
        this.addHitRegion(
          20, iy, 200, 20,
          () => { st.menuCursor = i; },
          () => { st.menuCursor = i; this.handleInGameMenu('ok'); }
        );
      }
    }

    renderSkillMenu(r) {
      const ctx = r.ctx;
      const st = this.state;
      this.drawPanel(ctx, 14, 28, 212, 264, '武学技能', true);
      ctx.font = '11px "Microsoft YaHei", sans-serif';
      for (let i = 0; i < 6; i++) {
        const info = st.getDbSkill(i);
        const sk = st.skills[i];
        const iy = 56 + i * 26;
        if (i === st.menuCursor) {
          ctx.fillStyle = 'rgba(212, 175, 95, 0.35)';
          ctx.fillRect(20, iy, 200, 22);
          ctx.fillStyle = '#ffe58f';
        } else {
          ctx.fillStyle = sk.level > 0 ? '#efe5cf' : '#777';
        }
        const cost = sk.level > 0 ? `耗HP:${this.game.combat.getSkillHpCost(i, sk.level)}` : '未习得';
        ctx.fillText(`${i === st.menuCursor ? '▸ ' : '  '}${info ? info.name : ''}  LV${sk.level}/5`, 24, iy + 15);
        ctx.textAlign = 'right';
        ctx.font = '9px monospace';
        ctx.fillText(cost, 214, iy + 14);
        ctx.font = '11px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'left';
        this.addHitRegion(
          20, iy, 200, 26,
          () => { st.menuCursor = i; },
          () => { st.menuCursor = i; this.handleInGameMenu('ok'); }
        );
      }
      const sel = st.getDbSkill(st.menuCursor);
      if (sel) {
        ctx.strokeStyle = 'rgba(212,175,95,0.4)';
        ctx.beginPath();
        ctx.moveTo(20, 218);
        ctx.lineTo(220, 218);
        ctx.stroke();
        const desc = sel.desc.replace(/\f/g, ' ');
        const lines = r.wrapRichLines(r.parseRichText(desc), 192, '10px "Microsoft YaHei", sans-serif');
        ctx.font = '10px "Microsoft YaHei", sans-serif';
        ctx.fillStyle = '#d6c9ae';
        lines.slice(0, 4).forEach((runList, i) => {
          ctx.fillText(runList.map((x) => x.text).join(''), 24, 234 + i * 14);
        });
      }
    }

    renderSystemMenu(r) {
      const ctx = r.ctx;
      const st = this.state;
      const items = [
        `声音: ${st.soundEnabled ? '开' : '关'}`,
        `虚拟键盘: ${st.showVPad ? '开' : '关'}`,
        '保存游戏',
        '帮助关于',
        '返回标题',
      ];
      this.drawPanel(ctx, 44, 72, 152, items.length * 24 + 34, '系统设置', true);
      ctx.font = '11px "Microsoft YaHei", sans-serif';
      for (let i = 0; i < items.length; i++) {
        const iy = 100 + i * 24;
        if (i === st.menuCursor) {
          ctx.fillStyle = 'rgba(212, 175, 95, 0.35)';
          ctx.fillRect(48, iy, 144, 20);
          ctx.fillStyle = '#ffe58f';
          ctx.fillText('▸ ' + items[i], 58, iy + 14);
        } else {
          ctx.fillStyle = '#efe5cf';
          ctx.fillText('  ' + items[i], 58, iy + 14);
        }
        this.addHitRegion(
          48, iy, 144, 24,
          () => { st.menuCursor = i; },
          () => { st.menuCursor = i; this.handleInGameMenu('ok'); }
        );
      }
    }

    renderItemMenu(r) {
      const ctx = r.ctx;
      const st = this.state;
      const titles = {
        [C.SCENE.BAG]: '背包物品',
        [C.SCENE.SHOP_BUY]: st.debugShopActive ? '购买全部物品 (0G·不限购)' : `购买物品 (G:${st.player.stats[C.STAT.GOLD]})`,
        [C.SCENE.SHOP_SELL]: `售出物品 (G:${st.player.stats[C.STAT.GOLD]})`,
        [C.SCENE.STORE]: '存储物品',
        [C.SCENE.TAKE]: '取出物品',
      };
      this.drawPanel(ctx, 12, 24, 216, 272, titles[st.scene] || '物品', true);
      const list = this.getActiveItemList();
      ctx.font = '11px "Microsoft YaHei", sans-serif';
      if (!list.length) {
        ctx.fillStyle = '#a09580';
        ctx.fillText('没有任何道具', 74, 150);
      } else {
        const visible = 8;
        for (let i = 0; i < visible; i++) {
          const idx = st.menuScroll + i;
          if (idx >= list.length) break;
          const entry = list[idx];
          const item = st.getDbItem(entry.id);
          if (!item) continue;
          const iy = 52 + i * 22;
          if (idx === st.menuCursor) {
            ctx.fillStyle = 'rgba(212, 175, 95, 0.35)';
            ctx.fillRect(16, iy, 208, 20);
            ctx.fillStyle = '#ffe58f';
          } else {
            ctx.fillStyle = '#efe5cf';
          }
          ctx.fillText(`${idx === st.menuCursor ? '▸' : ' '}${item.name}`, 20, iy + 14);
          ctx.textAlign = 'right';
          const rightTxt =
            st.scene === C.SCENE.SHOP_BUY
              ? (st.debugShopActive ? '0G' : `${item.buyPrice}G`)
              : st.scene === C.SCENE.SHOP_SELL
              ? `${item.sellPrice}G x${entry.qty}`
              : `x${entry.qty}`;
          ctx.fillText(rightTxt, 214, iy + 14);
          ctx.textAlign = 'left';

          if (!st.menuSub) {
            this.addHitRegion(
              16, iy, 204, 22,
              () => { st.menuCursor = idx; },
              () => { st.menuCursor = idx; this.handleInGameMenu('ok'); }
            );
          }
        }

        // Scroll indicator buttons when list overflows
        if (list.length > visible && !st.menuSub) {
          ctx.font = '9px monospace';
          if (st.menuScroll > 0) {
            ctx.fillStyle = '#ffd97d';
            ctx.fillText('▲', 218, 56);
            this.addHitRegion(206, 46, 20, 14, null, () => {
              st.menuScroll = Math.max(0, st.menuScroll - 1);
              st.menuCursor = Math.min(st.menuCursor, st.menuScroll + visible - 1);
            });
          }
          if (st.menuScroll + visible < list.length) {
            ctx.fillStyle = '#ffd97d';
            ctx.fillText('▼', 218, 224);
            this.addHitRegion(206, 212, 20, 16, null, () => {
              st.menuScroll = Math.min(list.length - visible, st.menuScroll + 1);
              st.menuCursor = Math.max(st.menuCursor, st.menuScroll);
            });
          }
        }

        // Bottom short description
        const sel = list[st.menuCursor];
        const selItem = sel ? st.getDbItem(sel.id) : null;
        if (selItem) {
          ctx.strokeStyle = 'rgba(212,175,95,0.4)';
          ctx.beginPath();
          ctx.moveTo(18, 232);
          ctx.lineTo(222, 232);
          ctx.stroke();
          const lines = r.wrapRichLines(r.parseRichText(selItem.desc.replace(/\f/g, ' ')), 196, '10px "Microsoft YaHei", sans-serif');
          ctx.font = '10px "Microsoft YaHei", sans-serif';
          ctx.fillStyle = '#d6c9ae';
          lines.slice(0, 3).forEach((rl, i) => {
            ctx.fillText(rl.map((x) => x.text).join(''), 20, 248 + i * 14);
          });
        }
      }

      if (st.menuSub) {
        // Clicking anywhere behind submenu dismisses it first
        const closeSub = () => { st.menuSub = null; this.game.audio.playSfx('select'); };
        this.addHitRegion(0, 0, C.SCREEN_W, C.SCREEN_H, null, closeSub);
        if (st.menuSub.kind === 'actions') {
          const ch = r.drawChoiceBox(st.menuSub.actions, st.menuSub.idx, true);
          this.addHitRegion(ch.bx, ch.by, ch.bw, ch.bh, null, null);
          if (ch.closeRect) {
            this.addHitRegion(
              ch.closeRect.x, ch.closeRect.y, ch.closeRect.w, ch.closeRect.h,
              null,
              closeSub
            );
          }
          for (const rect of ch.itemRects) {
            this.addHitRegion(
              rect.x, rect.y, rect.w, rect.h,
              () => { st.menuSub.idx = rect.idx; },
              () => { st.menuSub.idx = rect.idx; this.handleItemSubMenu('ok', list); }
            );
          }
        } else if (st.menuSub.kind === 'desc') {
          r.drawDialogBox(st.menuSub.item.name, st.menuSub.item.desc.replace(/\f/g, ' '), 0, st.frameTick, 0);
          this.addHitRegion(0, 0, C.SCREEN_W, C.SCREEN_H, null, closeSub);
        } else if (st.menuSub.kind === 'qty') {
          const sub = st.menuSub;
          const bx = 24, by = 92, bw = 192, bh = 132;
          ctx.fillStyle = 'rgba(14, 11, 20, 0.96)';
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeStyle = '#d4af5f';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
          ctx.fillStyle = '#2d2118';
          ctx.fillRect(bx + 2, by + 2, bw - 4, 20);
          ctx.font = 'bold 11px "Microsoft YaHei", SimSun, sans-serif';
          ctx.fillStyle = '#ffd97d';
          ctx.fillText(`输入数量 · ${sub.act}`, bx + 8, by + 16);
          this.addHitRegion(bx, by, bw, bh, null, null);

          // Close × button
          const cx = bx + bw - 20;
          const cy = by + 3;
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fillRect(cx, cy, 17, 17);
          ctx.font = 'bold 11px monospace';
          ctx.fillStyle = '#e8c47c';
          ctx.fillText('×', cx + 5, cy + 12);
          this.addHitRegion(cx, cy, 17, 17, null, closeSub);

          ctx.textAlign = 'center';
          ctx.font = '11px "Microsoft YaHei", sans-serif';
          ctx.fillStyle = '#f4e9d0';
          ctx.fillText(sub.item.name, bx + bw / 2, by + 36);

          ctx.font = 'bold 13px monospace';
          ctx.fillStyle = '#ffe58f';
          ctx.fillText(`${sub.qty} / ${sub.maxQty}`, bx + bw / 2, by + 58);

          // Stepper buttons: [-10] [-1] [+1] [+10] [最大]
          const steps = [
            { label: '-10', fn: () => { sub.qty = Math.max(1, sub.qty - 10); } },
            { label: '-1',  fn: () => { sub.qty = Math.max(1, sub.qty - 1); } },
            { label: '+1',  fn: () => { sub.qty = Math.min(sub.maxQty, sub.qty + 1); } },
            { label: '+10', fn: () => { sub.qty = Math.min(sub.maxQty, sub.qty + 10); } },
            {
              label: '最大',
              fn: () => {
                sub.qty = sub.act === '购买' && sub.item.buyPrice > 0
                  ? Math.max(1, Math.min(sub.maxQty, Math.floor(st.player.stats[C.STAT.GOLD] / sub.item.buyPrice)))
                  : sub.maxQty;
              },
            },
          ];
          const sGap = 4;
          const sW = 34;
          const sTotal = steps.length * sW + (steps.length - 1) * sGap;
          const sStartX = bx + Math.round((bw - sTotal) / 2);
          const sY = by + 68;
          ctx.font = '10px "Microsoft YaHei", monospace';
          for (let i = 0; i < steps.length; i++) {
            const sx = sStartX + i * (sW + sGap);
            const btn = steps[i];
            ctx.fillStyle = 'rgba(212, 175, 95, 0.18)';
            ctx.fillRect(sx, sY, sW, 20);
            ctx.strokeStyle = 'rgba(212, 175, 95, 0.65)';
            ctx.lineWidth = 1;
            ctx.strokeRect(sx + 0.5, sY + 0.5, sW - 1, 19);
            ctx.fillStyle = '#ffe58f';
            ctx.fillText(btn.label, sx + sW / 2, sY + 13);
            this.addHitRegion(sx, sY, sW, 20, null, () => {
              btn.fn();
              this.game.audio.playSfx('select');
            });
          }

          // Info line
          ctx.font = '10px "Microsoft YaHei", sans-serif';
          const gold = st.player.stats[C.STAT.GOLD];
          if (sub.act === '购买') {
            const total = sub.item.buyPrice * sub.qty;
            ctx.fillStyle = total > gold ? '#ff6b6b' : '#ffd97d';
            ctx.fillText(`合计: ${total}G (持有 ${gold}G)`, bx + bw / 2, by + 98);
          } else if (sub.act === '卖出') {
            ctx.fillStyle = '#8ef0c0';
            ctx.fillText(`获得: +${sub.item.sellPrice * sub.qty}G`, bx + bw / 2, by + 98);
          } else {
            ctx.fillStyle = '#c8bfa8';
            ctx.fillText('↑↓←→ 调整 · Enter 确定', bx + bw / 2, by + 98);
          }

          // Bottom buttons: [确定] [取消]
          const okX = bx + 18, cancelX = bx + 102, bY = by + 106, bW = 72, bH = 20;
          ctx.fillStyle = 'rgba(212, 175, 95, 0.32)';
          ctx.fillRect(okX, bY, bW, bH);
          ctx.strokeStyle = '#d4af5f';
          ctx.strokeRect(okX + 0.5, bY + 0.5, bW - 1, bH - 1);
          ctx.fillStyle = '#ffe58f';
          ctx.font = 'bold 10px "Microsoft YaHei", sans-serif';
          ctx.fillText('确定', okX + bW / 2, bY + 14);
          this.addHitRegion(okX, bY, bW, bH, null, () => this.handleItemSubMenu('ok', list));

          ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.fillRect(cancelX, bY, bW, bH);
          ctx.strokeStyle = 'rgba(212, 175, 95, 0.55)';
          ctx.strokeRect(cancelX + 0.5, bY + 0.5, bW - 1, bH - 1);
          ctx.fillStyle = '#e5dac2';
          ctx.fillText('取消', cancelX + bW / 2, bY + 14);
          this.addHitRegion(cancelX, bY, bW, bH, null, closeSub);
          ctx.textAlign = 'left';
        }
      }
    }
  }

  global.SceneManager = SceneManager;
})(window);
