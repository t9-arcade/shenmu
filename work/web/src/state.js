// 《神墓》 Web/HTML5 Port — Game State, Entities, Inventory, and Save/Load (536B compatible)
(function (global) {
  'use strict';
  const C = global.ShenmuConst;
  const SAVE_KEY = 'shenmu_brew_pc_save_v1';

  class Entity {
    constructor(idx, npcId, tx, ty, dbsiId, name) {
      this.idx = idx;
      this.npcId = npcId;
      this.name = name || '';
      this.dbsiId = dbsiId || 0;
      this.tx = tx;
      this.ty = ty;
      this.dir = 4; // face South
      this.animId = 2; // facing South idle (d4 = 2)
      this.animTick = 0;
      this.animTimerMs = 0;
      this.animFrame = 0;
      this.stats = new Int32Array(26);
      this.alive = true;
      this.buffs = new Uint8Array(11);
      this.hitFlash = 0;
      this.effectId = 0;
      this.effectTimer = 0;
      this.effectFrame = 0;
      this.pixelOffX = 0;
      this.pixelOffY = 0;
      this.moveStepFrames = 0;
      this.moveStepTotal = 0;
      this.moveStartOffX = 0;
      this.moveStartOffY = 0;
      this.walkAnimFrames = 0;
      this.moveQueue = null; // { dx, dy, remaining, total }
      this.scriptPath = null;
      this.scriptWalking = false;
      this.scriptWalkWait = 0;
    }
  }

  class GameState {
    constructor(data) {
      this.data = data; // { db, maps, sprs, scripts, images }
      this.showVPad = false;
      this.soundEnabled = true;
      this.resetAll();
    }

    resetAll() {
      this.scene = C.SCENE.TITLE;
      this.prevScene = C.SCENE.TITLE;
      this.curSceneState = 0; // [+64]
      this.curDungeon = 0;    // [+68]
      this.curFloor = 0;      // [+72]
      this.curMapId = -1;     // dbmap index (-1=none, -2=cutscene bg)
      this.packedHiddenTomb = 0; // [+84]
      this.hiddenTombX = -1;
      this.hiddenTombY = -1;
      this.hiddenTombDate = 0;
      this.bgImageId = -1;
      this.bgmId = -1;

      this.flags = new Int32Array(30);
      this.inventory = []; // [{ id, qty }]
      this.storage = [];   // [{ id, qty }]
      this.shopStock = []; // [{ id, qty }]
      this.lampBackdoorCount = 0;
      this.debugShopActive = false;
      this.skills = [];
      for (let i = 0; i < 6; i++) {
        this.skills.push({ xp: 0, level: 0 });
      }

      this.staPillBonus = 0;
      this.strPillBonus = 0;
      this.turnCounter = 0;
      this.taijiHits = 0;
      this.puppetHits = 0;
      this.disguiseNpcId = -1;
      this.disguiseDbsiId = -1;

      this.entities = [];
      this.player = new Entity(0, 0, 0, 0, 0, '吴铭');
      this.entities.push(this.player);

      this.map = null; // { w, h, l0, l1, l2, tilesetId, isMaze, explored, rooms }
      this.floatingTexts = []; // [{ x, y, text, color, life, maxLife }]
      this.toasts = [];        // [{ text, life }]
      this.showMinimap = false;
      this.minimapMode = 2;
      this.touchPadFlag = 0;
      this.extraSaveWord = 0;

      // Menu state
      this.menuStack = [];
      this.menuMode = 0;
      this.menuCursor = 0;
      this.menuScroll = 0;
      this.menuSub = null; // confirmation / item action / qty picker
      this.activeNpcScriptId = -1;

      // Treasure room state
      this.treasure = null;
      this.treasureAnim = null;
      this.savedResume = null;
      this.frameTick = 0;
    }

    initNewGame() {
      this.resetAll();
      const p = this.player;
      p.stats[C.STAT.LEVEL] = 1;
      p.stats[C.STAT.STRENGTH] = 10;
      p.stats[C.STAT.STAMINA] = 10;
      p.stats[C.STAT.HUNGER] = 100;
      p.stats[C.STAT.GOLD] = 0;
      p.stats[C.STAT.EXP] = 0;
      p.stats[C.STAT.STAT_POINTS] = 0;
      p.stats[C.STAT.WEAPON_ATK] = 0;
      p.stats[C.STAT.ARMOR_DEF] = 0;
      p.stats[C.STAT.EQUIP_PACKED] = 0;
      p.stats[C.STAT.RANGE_MASK] = 0;
      this.recalcStats();
      p.stats[C.STAT.HP] = p.stats[C.STAT.MAX_HP];
      this.curDungeon = 0;
      this.curFloor = 1;
      this.curSceneState = 0;
    }

    recalcStats() {
      const s = this.player.stats;
      const lv = s[C.STAT.LEVEL] || 1;
      const str = s[C.STAT.STRENGTH] || 0; // stats[5] (offset 0x14 = 力量)
      const sta = s[C.STAT.STAMINA] || 0;  // stats[6] (offset 0x18 = 体力)
      // Verified against eg.mod:0x197d4 AND sample save `s` (str=123, sta=127 -> 597/597, ATK 166, DEF 100)
      // Clamp to signed 32-bit max so Int32Array stats never wrap negative into HP 1/1.
      const MAX_INT32 = 0x7fffffff;
      s[C.STAT.MAX_HP] = Math.min(MAX_INT32, sta + lv * 10);
      s[C.STAT.ATK] = Math.min(MAX_INT32, Math.trunc(str / 3) + (s[C.STAT.WEAPON_ATK] || 0) + lv * 2);
      s[C.STAT.DEF] = Math.min(MAX_INT32, Math.trunc(sta / 5) + (s[C.STAT.ARMOR_DEF] || 0) + lv);
      if (s[C.STAT.HP] > s[C.STAT.MAX_HP]) {
        s[C.STAT.HP] = s[C.STAT.MAX_HP];
      }
      if (s[C.STAT.HUNGER] > 100) s[C.STAT.HUNGER] = 100;
      if (s[C.STAT.HUNGER] < 0) s[C.STAT.HUNGER] = 0;
    }

    getDbItem(id) {
      const rows = this.data.db.dbitem.data;
      if (id < 0 || id >= rows.length) return null;
      const r = rows[id];
      return { id: r[0], name: r[1], buyPrice: r[2], sellPrice: r[3], flags: r[4], desc: r[5], scriptId: r[6] };
    }

    getDbNpc(id) {
      const rows = this.data.db.dbnpc.data;
      if (id < 0 || id >= rows.length) return null;
      const r = rows[id];
      return { id: r[0], name: r[1], scriptId: r[2], dbsiId: r[3] };
    }

    getDbSi(id) {
      const rows = this.data.db.dbsi.data;
      if (id < 0 || id >= rows.length) return { id: 0, sprIdx: 0, imgIdx: 10 };
      const r = rows[id];
      return { id: r[0], sprIdx: r[1], imgIdx: r[2] };
    }

    getDbSkill(id) {
      const rows = this.data.db.dbskill.data;
      if (id < 0 || id >= rows.length) return null;
      const r = rows[id];
      return { id: r[0], name: r[1], desc: r[2] };
    }

    getDbStr(id) {
      const rows = this.data.db.dbstr.data;
      if (id < 0 || id >= rows.length) return '';
      return rows[id][1];
    }

    getEquippedWeaponId() {
      return (this.player.stats[C.STAT.EQUIP_PACKED] >>> 16) & 0xffff;
    }

    getEquippedArmorId() {
      return this.player.stats[C.STAT.EQUIP_PACKED] & 0xffff;
    }

    setEquipped(weaponId, armorId) {
      this.player.stats[C.STAT.EQUIP_PACKED] = ((weaponId & 0xffff) << 16) | (armorId & 0xffff);
    }

    addItemToList(list, itemId, qty) {
      if (itemId <= 0 || qty <= 0) return;
      const MAX_INT32 = 0x7fffffff;
      const existing = list.find((it) => it.id === itemId);
      if (existing) {
        existing.qty = Math.min(MAX_INT32, existing.qty + qty);
      } else {
        list.push({ id: itemId, qty: Math.min(MAX_INT32, qty) });
      }
    }

    removeItemFromList(list, itemId, qty) {
      const idx = list.findIndex((it) => it.id === itemId);
      if (idx === -1) return 0;
      const removed = Math.min(list[idx].qty, qty);
      list[idx].qty -= removed;
      if (list[idx].qty <= 0) list.splice(idx, 1);
      return removed;
    }

    getItemQty(itemId) {
      const it = this.inventory.find((x) => x.id === itemId);
      return it ? it.qty : 0;
    }

    addItem(itemId, qty) {
      this.addItemToList(this.inventory, itemId, qty);
    }

    removeItem(itemId, qty) {
      return this.removeItemFromList(this.inventory, itemId, qty);
    }

    findEntityByNpcId(npcId) {
      if (npcId === 0) return this.player;
      return this.entities.find((e) => e.alive && e.npcId === npcId) || null;
    }

    findEntityByIdx(idx) {
      return this.entities[idx] && this.entities[idx].alive ? this.entities[idx] : null;
    }

    spawnEntity(npcId, tx, ty) {
      let sx = tx;
      let sy = ty;
      if (npcId === 20 && this.map && this.curMapId === 3) {
        const w = this.map.w;
        const h = this.map.h;
        const isValidFlowerTile = (x, y) => {
          if (x < 0 || y < 0 || x >= w || y >= h) return false;
          if (this.map.l2[y * w + x] !== 0) return false;
          if (y === 0 && x >= 9 && x <= 11) return false; // village return gate
          if ((x === 9 && y === 1) || (x === 10 && y === 13)) return false; // player arrival tiles
          return true;
        };
        if (!isValidFlowerTile(sx, sy)) {
          let found = false;
          for (let tries = 0; tries < 200; tries++) {
            const rx = Math.floor(Math.random() * w);
            const ry = Math.floor(Math.random() * h);
            if (isValidFlowerTile(rx, ry)) {
              sx = rx;
              sy = ry;
              found = true;
              break;
            }
          }
          if (!found) {
            for (let y = 0; y < h && !found; y++) {
              for (let x = 0; x < w; x++) {
                if (isValidFlowerTile(x, y)) {
                  sx = x;
                  sy = y;
                  found = true;
                  break;
                }
              }
            }
          }
        }
      }
      const info = this.getDbNpc(npcId);
      const idx = this.entities.length;
      const ent = new Entity(idx, npcId, sx, sy, info ? info.dbsiId : 0, info ? info.name : '');
      ent.alive = true;
      ent.stats[C.STAT.AI_MODE] = 2; // matches eg.mod 0x17ca8 (InitEntity)
      this.entities.push(ent);
      if (this.map && sx >= 0 && sy >= 0 && sx < this.map.w && sy < this.map.h) {
        this.map.l2[sy * this.map.w + sx] = 100 + idx;
      }
      return ent;
    }

    removeEntityByNpcId(npcId) {
      for (let i = 1; i < this.entities.length; i++) {
        const e = this.entities[i];
        if (e.alive && e.npcId === npcId) {
          e.alive = false;
          if (this.map && e.tx >= 0 && e.ty >= 0 && e.tx < this.map.w && e.ty < this.map.h) {
            const p = e.ty * this.map.w + e.tx;
            if (this.map.l2[p] === 100 + i) this.map.l2[p] = 0;
          }
        }
      }
    }

    clearNpcs() {
      if (this.map) {
        for (let i = 0; i < this.map.l2.length; i++) {
          if (this.map.l2[i] > 100) this.map.l2[i] = 0;
        }
      }
      this.entities = [this.player];
    }

    addFloatingText(tx, ty, text, color) {
      this.floatingTexts.push({
        x: tx * C.TILE_SIZE + 8,
        y: ty * C.TILE_SIZE - 4,
        text: String(text),
        color: color || '#ffe066',
        life: 32,
        maxLife: 32,
      });
    }

    addToast(text) {
      const clean = String(text).replace(/[\f]/g, ' ').replace(/%f/g, ' ').trim();
      if (!clean) return;
      this.toasts.push({ text: clean, life: 90 });
      if (this.toasts.length > 4) this.toasts.shift();
    }

    getCurrentAreaName() {
      if (this.scene === C.SCENE.TREASURE) return this.getDbStr(25) || '藏宝屋';
      if (this.map && this.map.isMaze) {
        const dName = C.DUNGEON_NAMES[this.curDungeon] || '迷宫';
        return `${dName} ${this.curFloor}层`;
      }
      if (this.curMapId === 2) return this.getDbStr(18) || '无名村';
      if (this.curMapId === 3) return this.getDbStr(19) || '村外';
      return '神墓';
    }

    canSaveNow() {
      const isWorld = (sc) => sc === C.SCENE.TOWN || sc === C.SCENE.MAZE || sc === C.SCENE.TREASURE;
      const activeScene = isWorld(this.scene) ? this.scene : this.prevScene;
      return isWorld(activeScene) && Boolean(this.map);
    }

    // ---- Serialization: localStorage JSON ----
    saveToLocalStorage(force = false) {
      const isWorld = (sc) => sc === C.SCENE.TOWN || sc === C.SCENE.MAZE || sc === C.SCENE.TREASURE;
      const saveScene = isWorld(this.scene) ? this.scene : this.prevScene;
      if (!force && !isWorld(saveScene)) {
        return false;
      }
      const outScene = force ? (this.curSceneState || C.SCENE.TOWN) : saveScene;
      const outMapId = force ? (this.curMapId || 2) : this.curMapId;
      const outDungeon = force ? 0 : this.curDungeon;
      const outFloor = force ? 1 : this.curFloor;
      const payload = {
        v: 2,
        stats: Array.from(this.player.stats),
        flags: Array.from(this.flags),
        inventory: this.inventory,
        storage: this.storage,
        skills: this.skills,
        curSceneState: outScene,
        curMapId: outMapId,
        curDungeon: outDungeon,
        curFloor: outFloor,
        packedHiddenTomb: this.packedHiddenTomb,
        hiddenTombX: this.hiddenTombX,
        hiddenTombY: this.hiddenTombY,
        hiddenTombDate: this.hiddenTombDate,
        staPillBonus: this.staPillBonus,
        strPillBonus: this.strPillBonus,
        playerPos: force ? null : { tx: this.player.tx, ty: this.player.ty, dir: this.player.dir },
        playerBuffs: Array.from(this.player.buffs),
        taijiHits: this.taijiHits,
        puppetHits: this.puppetHits,
        disguiseNpcId: this.disguiseNpcId,
        disguiseDbsiId: this.disguiseDbsiId,
        turnCounter: this.turnCounter,
        bgmId: this.bgmId,
      };
      if (!force && saveScene === C.SCENE.MAZE && this.map && this.map.isMaze) {
        payload.mazeSnapshot = {
          w: this.map.w,
          h: this.map.h,
          tilesetId: this.map.tilesetId,
          maxFloors: this.maxFloors,
          baseDiff: this.baseDiff,
          l0: Array.from(this.map.l0),
          l1: Array.from(this.map.l1),
          l2: Array.from(this.map.l2),
          explored: this.map.explored ? Array.from(this.map.explored) : [],
          rooms: this.map.rooms || [],
          entities: this.entities.slice(1).map((e) => ({
            idx: e.idx,
            npcId: e.npcId,
            name: e.name,
            dbsiId: e.dbsiId,
            tx: e.tx,
            ty: e.ty,
            dir: e.dir,
            alive: e.alive,
            stats: Array.from(e.stats),
            buffs: Array.from(e.buffs),
          })),
        };
      }
      if (!force && saveScene === C.SCENE.TREASURE && this.map && this.treasure) {
        payload.treasureSnapshot = {
          l0: Array.from(this.map.l0),
          l2: Array.from(this.map.l2),
          treasure: {
            slots: Array.isArray(this.treasure.slots) ? this.treasure.slots.slice() : C.TREASURE_TILES.slice(),
            effectMap: Object.assign({}, this.treasure.effectMap),
            revealed: Object.assign({}, this.treasure.revealed),
            safeTile: this.treasure.safeTile,
            leftEntrance: Boolean(this.treasure.leftEntrance),
          },
        };
      }
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
        return true;
      } catch (e) {
        console.warn('Save failed:', e);
        return false;
      }
    }

    hasSave() {
      try {
        return !!localStorage.getItem(SAVE_KEY);
      } catch (e) {
        return false;
      }
    }

    loadFromLocalStorage() {
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return false;
        const p = JSON.parse(raw);
        if (!p || !Array.isArray(p.stats)) return false;
        this.resetAll();
        for (let i = 0; i < Math.min(26, p.stats.length); i++) this.player.stats[i] = p.stats[i];
        for (let i = 0; i < Math.min(30, (p.flags || []).length); i++) this.flags[i] = p.flags[i];
        // Guard 31-bit ms wraparound on shop restock timestamps (flags[25..27])
        const now31 = Date.now() & 0x7fffffff;
        for (const k of [25, 26, 27]) {
          if (this.flags[k] > now31) this.flags[k] = 0;
        }
        const MAX_INT32 = 0x7fffffff;
        this.inventory = Array.isArray(p.inventory)
          ? p.inventory.map((x) => ({ id: x.id, qty: Math.max(0, Math.min(MAX_INT32, x.qty || 0)) }))
          : [];
        this.storage = Array.isArray(p.storage)
          ? p.storage.map((x) => ({ id: x.id, qty: Math.max(0, Math.min(MAX_INT32, x.qty || 0)) }))
          : [];
        this.skills = Array.isArray(p.skills)
          ? p.skills.slice(0, 6).map((x) => ({ xp: x.xp || 0, level: x.level || 0 }))
          : this.skills;
        this.curSceneState = typeof p.curSceneState === 'number' ? p.curSceneState : C.SCENE.TOWN;
        this.curMapId = typeof p.curMapId === 'number' ? p.curMapId : 2;
        this.curDungeon = p.curDungeon || 0;
        this.curFloor = p.curFloor || 1;
        this.packedHiddenTomb = p.packedHiddenTomb || 0;
        this.hiddenTombX = typeof p.hiddenTombX === 'number' ? p.hiddenTombX : -1;
        this.hiddenTombY = typeof p.hiddenTombY === 'number' ? p.hiddenTombY : -1;
        this.hiddenTombDate = p.hiddenTombDate || 0;
        this.staPillBonus = p.staPillBonus || 0;
        this.strPillBonus = p.strPillBonus || 0;
        this.savedResume = {
          playerPos: p.playerPos || null,
          playerBuffs: Array.isArray(p.playerBuffs) ? p.playerBuffs : null,
          taijiHits: p.taijiHits || 0,
          puppetHits: p.puppetHits || 0,
          disguiseNpcId: typeof p.disguiseNpcId === 'number' ? p.disguiseNpcId : -1,
          disguiseDbsiId: typeof p.disguiseDbsiId === 'number' ? p.disguiseDbsiId : -1,
          turnCounter: p.turnCounter || 0,
          bgmId: typeof p.bgmId === 'number' ? p.bgmId : -1,
          mazeSnapshot: p.mazeSnapshot || null,
          treasureSnapshot: p.treasureSnapshot || null,
        };
        this.recalcStats();
        return true;
      } catch (e) {
        console.warn('Load failed:', e);
        return false;
      }
    }

    // ---- Binary 536-byte BREW `s` save file import/export (eg.mod:0x082e8) ----
    importBinarySave(arrayBuffer) {
      const dv = new DataView(arrayBuffer);
      if (arrayBuffer.byteLength < 280) {
        throw new Error('存档文件过小，不是有效的神墓 BREW 存档');
      }
      this.resetAll();
      let off = 0;
      for (let i = 0; i < 26; i++) {
        this.player.stats[i] = dv.getInt32(off, true);
        off += 4;
      }
      for (let i = 0; i < 30; i++) {
        this.flags[i] = dv.getInt32(off, true);
        off += 4;
      }
      const invCount = dv.getInt32(off, true);
      off += 4;
      if (invCount < 0 || invCount > 200 || off + invCount * 8 > arrayBuffer.byteLength) {
        throw new Error('存档背包数据异常');
      }
      for (let i = 0; i < invCount; i++) {
        const id = dv.getInt32(off, true);
        const qty = dv.getInt32(off + 4, true);
        off += 8;
        if (id > 0 && qty > 0) this.inventory.push({ id, qty });
      }
      const stCount = dv.getInt32(off, true);
      off += 4;
      if (stCount < 0 || stCount > 200 || off + stCount * 8 > arrayBuffer.byteLength) {
        throw new Error('存档仓库数据异常');
      }
      for (let i = 0; i < stCount; i++) {
        const id = dv.getInt32(off, true);
        const qty = dv.getInt32(off + 4, true);
        off += 8;
        if (id > 0 && qty > 0) this.storage.push({ id, qty });
      }
      for (let i = 0; i < 6; i++) {
        const xp = dv.getInt32(off, true);
        const lv = dv.getInt32(off + 4, true);
        off += 8;
        this.skills[i] = { xp, level: lv };
      }
      if (off + 24 <= arrayBuffer.byteLength) {
        // Matches eg.mod:0x084f0..0x08538, 0x08974..0x089b0 & 0x170f0 ([r4+0x40..0x54]):
        //   +0  (0x40): curSceneState
        //   +4  (0x44): shared curMapId / curDungeon
        //   +8  (0x48): curFloor
        //   +12 (0x4c): extraSaveWord
        //   +16 (0x50): (minimapMode << 8) | (touchPadFlag << 4) | soundEnabled
        //   +20 (0x54): packedHiddenTomb ((clearedBit << 16) | todayCode)
        this.curSceneState = dv.getInt32(off, true);
        const sharedMapOrDungeon = dv.getInt32(off + 4, true);
        this.curMapId = sharedMapOrDungeon;
        this.curDungeon = sharedMapOrDungeon;
        this.curFloor = Math.max(1, dv.getInt32(off + 8, true));
        this.extraSaveWord = dv.getInt32(off + 12, true);
        const packedCfg = dv.getInt32(off + 16, true);
        this.soundEnabled = (packedCfg & 0x0f) !== 0;
        this.touchPadFlag = (packedCfg >>> 4) & 1;
        const mm = (packedCfg >>> 8) & 0xff;
        this.minimapMode = (mm >= 0 && mm <= 2) ? mm : 2;
        this.packedHiddenTomb = dv.getInt32(off + 20, true);
      }
      // Restore reasonable defaults for town entry if loaded from BREW `s`
      if (this.curSceneState !== 3 && this.curSceneState !== 4) {
        this.curSceneState = 3;
      }
      this.savedResume = null;
      this.recalcStats();
      return true;
    }

    exportBinarySave() {
      const invLen = this.inventory.length;
      const stLen = this.storage.length;
      const total = 104 + 120 + 4 + invLen * 8 + 4 + stLen * 8 + 48 + 24;
      const buf = new ArrayBuffer(total);
      const dv = new DataView(buf);
      let off = 0;
      for (let i = 0; i < 26; i++) {
        dv.setInt32(off, this.player.stats[i], true);
        off += 4;
      }
      for (let i = 0; i < 30; i++) {
        dv.setInt32(off, this.flags[i], true);
        off += 4;
      }
      dv.setInt32(off, invLen, true);
      off += 4;
      for (const it of this.inventory) {
        dv.setInt32(off, it.id, true);
        dv.setInt32(off + 4, Math.max(0, Math.min(0x7fffffff, it.qty || 0)), true);
        off += 8;
      }
      dv.setInt32(off, stLen, true);
      off += 4;
      for (const it of this.storage) {
        dv.setInt32(off, it.id, true);
        dv.setInt32(off + 4, Math.max(0, Math.min(0x7fffffff, it.qty || 0)), true);
        off += 8;
      }
      for (let i = 0; i < 6; i++) {
        dv.setInt32(off, this.skills[i].xp || 0, true);
        dv.setInt32(off + 4, this.skills[i].level || 0, true);
        off += 8;
      }
      // Matches eg.mod:0x08974..0x089b0: saving in hidden tomb (dungeon 6) exports as 村外 (scene 3, map 3)
      const exportScene = (this.curSceneState === C.SCENE.MAZE && this.curDungeon === 6)
        ? 3
        : (this.curSceneState || 3);
      const exportMapOrDungeon = (this.curSceneState === C.SCENE.MAZE && this.curDungeon === 6)
        ? 3
        : (exportScene === C.SCENE.MAZE ? (this.curDungeon || 0) : (this.curMapId || 2));
      const packedCfg =
        (((this.minimapMode & 0xff) << 8) |
          ((this.touchPadFlag & 1) << 4) |
          (this.soundEnabled ? 1 : 0)) | 0;
      dv.setInt32(off, exportScene, true);
      dv.setInt32(off + 4, exportMapOrDungeon, true);
      dv.setInt32(off + 8, this.curFloor || 1, true);
      dv.setInt32(off + 12, this.extraSaveWord || 0, true);
      dv.setInt32(off + 16, packedCfg, true);
      dv.setInt32(off + 20, this.packedHiddenTomb || 0, true);
      return buf;
    }
  }

  global.Entity = Entity;
  global.GameState = GameState;
})(window);
