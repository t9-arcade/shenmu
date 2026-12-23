// 《神墓》 Web/HTML5 Port — Map Loader & Procedural Maze Generator (CMP0 / dbmaze)
(function (global) {
  'use strict';
  const C = global.ShenmuConst;

  class MapEngine {
    constructor(game) {
      this.game = game;
      this.state = game.state;
    }

    loadOverworldMap(mapId) {
      const st = this.state;
      if (mapId === -2) {
        st.map = null;
        st.curMapId = -2;
        return;
      }
      const dbmapRows = st.data.db.dbmap.data;
      const row = dbmapRows.find((r) => r[0] === mapId);
      if (!row) {
        console.warn('dbmap missing mapId', mapId);
        return;
      }
      const [, mapDataIdx, tilesetImgIdx] = row;
      const src = st.data.maps[mapDataIdx];
      if (!src) return;
      st.curMapId = mapId;
      st.map = {
        w: src.w,
        h: src.h,
        l0: new Uint8Array(src.l0),
        l1: new Uint8Array(src.l1),
        l2: new Uint8Array(src.l2),
        tilesetId: tilesetImgIdx,
        isMaze: false,
        rooms: [],
      };
      // Reset player occupancy
      if (st.player.tx >= 0 && st.player.ty >= 0 && st.player.tx < src.w && st.player.ty < src.h) {
        st.map.l2[st.player.ty * src.w + st.player.tx] = 100;
      }
    }

    moveEntity(ent, nx, ny, keepPixelOffset = false) {
      if (ent === this.state.player && (ent.tx !== nx || ent.ty !== ny)) {
        this.state.lampBackdoorCount = 0;
      }
      const map = this.state.map;
      if (!keepPixelOffset) {
        ent.pixelOffX = 0;
        ent.pixelOffY = 0;
        ent.moveStepFrames = 0;
        ent.moveStepTotal = 0;
      }
      if (!map) {
        ent.tx = nx;
        ent.ty = ny;
        return;
      }
      if (ent.tx >= 0 && ent.ty >= 0 && ent.tx < map.w && ent.ty < map.h) {
        const oldIdx = ent.ty * map.w + ent.tx;
        if (map.l2[oldIdx] === 100 + ent.idx) {
          map.l2[oldIdx] = 0;
        }
      }
      ent.tx = nx;
      ent.ty = ny;
      if (nx >= 0 && ny >= 0 && nx < map.w && ny < map.h) {
        map.l2[ny * map.w + nx] = 100 + ent.idx;
      }
    }

    isWalkable(tx, ty) {
      const map = this.state.map;
      if (!map || tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return false;
      return map.l2[ty * map.w + tx] === 0;
    }

    isInRoom(tx, ty) {
      const map = this.state.map;
      if (!map || !map.rooms.length) return false;
      for (const r of map.rooms) {
        if (tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h) return true;
      }
      return false;
    }

    isInSameRoom(x1, y1, x2, y2) {
      const map = this.state.map;
      if (!map || !map.rooms.length) return false;
      for (const r of map.rooms) {
        if (
          x1 >= r.x && x1 < r.x + r.w && y1 >= r.y && y1 < r.y + r.h &&
          x2 >= r.x && x2 < r.x + r.w && y2 >= r.y && y2 < r.y + r.h
        ) {
          return true;
        }
      }
      return false;
    }

    // 8-direction A* pathfinding on current map (returns array of { x, y } excluding start)
    findPath(sx, sy, gx, gy, allowGoalOccupied = false) {
      const map = this.state.map;
      if (!map) return [];
      const w = map.w;
      const h = map.h;
      if (gx < 0 || gy < 0 || gx >= w || gy >= h) return [];
      if (sx === gx && sy === gy) return [];
      const goalIdx = gy * w + gx;
      if (!allowGoalOccupied && map.l2[goalIdx] !== 0) return [];

      const total = w * h;
      const gScore = new Int32Array(total);
      gScore.fill(1e9);
      const closed = new Uint8Array(total);
      const cameFrom = new Int32Array(total);
      cameFrom.fill(-1);

      const heuristic = (x, y) => {
        const dx = Math.abs(gx - x);
        const dy = Math.abs(gy - y);
        return Math.min(dx, dy) * 14 + Math.abs(dx - dy) * 10;
      };

      const startIdx = sy * w + sx;
      gScore[startIdx] = 0;
      const open = [{ idx: startIdx, x: sx, y: sy, f: heuristic(sx, sy) }];
      let expansions = 0;

      while (open.length > 0 && expansions++ < 4000) {
        // Pick lowest f score node
        let bestI = 0;
        for (let i = 1; i < open.length; i++) {
          if (open[i].f < open[bestI].f) bestI = i;
        }
        const cur = open.splice(bestI, 1)[0];
        if (closed[cur.idx]) continue;
        closed[cur.idx] = 1;

        if (cur.idx === goalIdx) {
          const path = [];
          let p = cur.idx;
          while (p !== -1 && p !== startIdx) {
            path.push({ x: p % w, y: Math.trunc(p / w) });
            p = cameFrom[p];
          }
          path.reverse();
          return path;
        }

        for (let d = 0; d < 8; d++) {
          const nx = cur.x + C.DIR_DX[d];
          const ny = cur.y + C.DIR_DY[d];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (closed[nIdx]) continue;
          const isGoal = nIdx === goalIdx;
          if (map.l2[nIdx] !== 0 && !(isGoal && allowGoalOccupied)) continue;

          // Avoid cutting across wall corners on diagonals (eg.mod:0x13de8)
          if (C.DIR_DX[d] !== 0 && C.DIR_DY[d] !== 0) {
            const adj1 = map.l2[cur.y * w + nx];
            const adj2 = map.l2[ny * w + cur.x];
            if ((adj1 >= 1 && adj1 <= 99) || (adj2 >= 1 && adj2 <= 99)) continue;
          }

          const stepCost = (C.DIR_DX[d] !== 0 && C.DIR_DY[d] !== 0) ? 14 : 10;
          const tentative = gScore[cur.idx] + stepCost;
          if (tentative < gScore[nIdx]) {
            cameFrom[nIdx] = cur.idx;
            gScore[nIdx] = tentative;
            open.push({ idx: nIdx, x: nx, y: ny, f: tentative + heuristic(nx, ny) });
          }
        }
      }
      return [];
    }

    randInt(n) {
      return Math.floor(Math.random() * n);
    }

    // Procedural Maze Generator matching eg.mod:0x0b0a4 / 0x02a00 / 0x023b4
    generateMazeFloor() {
      const st = this.state;
      const dungeon = st.curDungeon;
      const floor = Math.max(1, st.curFloor || 1);
      const pLv = Math.max(1, st.player.stats[C.STAT.LEVEL] || 1);

      let maxFloors;
      if (dungeon === 6) {
        maxFloors = 1 + this.randInt(Math.max(1, Math.trunc(pLv / 2)));
      } else {
        maxFloors = C.DUNGEON_MAX_FLOORS[dungeon] || 1;
        if (st.flags[0] === 12 && dungeon === 4) maxFloors = Math.max(1, maxFloors - 1);
      }
      st.maxFloors = maxFloors;

      const baseDiff = dungeon === 6
        ? 5 + this.randInt(16)
        : (C.DUNGEON_BASE_DIFF[dungeon] || 10);
      st.baseDiff = baseDiff;

      const size = 15 + (floor + dungeon * 2) * 2;
      const n = size * size;
      const l0 = new Uint8Array(n);
      const l1 = new Uint8Array(n);
      const l2 = new Uint8Array(n);
      // Fill with solid wall
      l0.fill(C.MTILE.WALL_SOLID);
      l2.fill(1);

      // Carve rectangular rooms
      const targetRooms = Math.max(4, Math.min(14, 4 + Math.trunc((size - 15) / 3)));
      const rooms = [];
      for (let attempt = 0; attempt < 140 && rooms.length < targetRooms; attempt++) {
        const rw = 4 + this.randInt(4);
        const rh = 4 + this.randInt(4);
        const rx = 1 + this.randInt(size - rw - 2);
        const ry = 1 + this.randInt(size - rh - 2);
        // Check overlap with 1-tile padding
        let overlaps = false;
        for (const r of rooms) {
          if (rx < r.x + r.w + 1 && rx + rw + 1 > r.x && ry < r.y + r.h + 1 && ry + rh + 1 > r.y) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;
        rooms.push({ x: rx, y: ry, w: rw, h: rh, cx: rx + Math.trunc(rw / 2), cy: ry + Math.trunc(rh / 2) });
        for (let y = ry; y < ry + rh; y++) {
          for (let x = rx; x < rx + rw; x++) {
            l0[y * size + x] = C.MTILE.FLOOR;
            l2[y * size + x] = 0;
          }
        }
      }
      if (rooms.length === 0) {
        const rx = 2, ry = 2, rw = size - 4, rh = size - 4;
        rooms.push({ x: rx, y: ry, w: rw, h: rh, cx: Math.trunc(size / 2), cy: Math.trunc(size / 2) });
        for (let y = ry; y < ry + rh; y++) {
          for (let x = rx; x < rx + rw; x++) {
            l0[y * size + x] = C.MTILE.FLOOR;
            l2[y * size + x] = 0;
          }
        }
      }

      // Connect consecutive room centers with L-shaped corridors
      const carve = (x, y) => {
        if (x <= 0 || y <= 0 || x >= size - 1 || y >= size - 1) return;
        l0[y * size + x] = C.MTILE.FLOOR;
        l2[y * size + x] = 0;
      };
      for (let i = 1; i < rooms.length; i++) {
        let x = rooms[i - 1].cx;
        let y = rooms[i - 1].cy;
        const tx = rooms[i].cx;
        const ty = rooms[i].cy;
        while (x !== tx) {
          carve(x, y);
          x += x < tx ? 1 : -1;
        }
        while (y !== ty) {
          carve(x, y);
          y += y < ty ? 1 : -1;
        }
        carve(tx, ty);
      }

      // Subtle decorative floor variation & wall face auto-tiling
      const isFloor = (x, y) => x >= 0 && y >= 0 && x < size && y < size && l2[y * size + x] === 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = y * size + x;
          if (l2[i] === 0) {
            if (this.randInt(18) === 0) l0[i] = C.MTILE.FLOOR_ALT;
            else l0[i] = C.MTILE.FLOOR;
          } else {
            // Exact eg.mod:0x07f38 + 0x017f8 4-bit wall & diagonal corner auto-tiling:
            // Bit 0 (1)=East floor, Bit 1 (2)=North floor, Bit 2 (4)=South floor, Bit 3 (8)=West floor
            const mask =
              (isFloor(x + 1, y) ? 1 : 0) |
              (isFloor(x, y - 1) ? 2 : 0) |
              (isFloor(x, y + 1) ? 4 : 0) |
              (isFloor(x - 1, y) ? 8 : 0);
            if (mask > 0) {
              l0[i] = mask;
            } else if (isFloor(x - 1, y + 1) || isFloor(x + 1, y + 1)) {
              l0[i] = 16; // 0x10 upper diagonal outer corner
            } else if (isFloor(x - 1, y - 1) || isFloor(x + 1, y - 1)) {
              l0[i] = 17; // 0x11 lower diagonal outer corner
            } else {
              l0[i] = C.MTILE.WALL_SOLID;
            }
          }
        }
      }

      st.map = {
        w: size,
        h: size,
        l0,
        l1,
        l2,
        explored: new Uint8Array(n),
        tilesetId: C.DUNGEON_TILESETS[dungeon] !== undefined ? C.DUNGEON_TILESETS[dungeon] : 4,
        isMaze: true,
        rooms,
      };
      st.clearNpcs();

      // Helper to pick a random empty walkable tile
      const pickFloorTile = (avoidPlayer = true) => {
        for (let tries = 0; tries < 500; tries++) {
          const tx = 1 + this.randInt(size - 2);
          const ty = 1 + this.randInt(size - 2);
          const i = ty * size + tx;
          if (l2[i] !== 0) continue;
          if (l0[i] !== C.MTILE.FLOOR && l0[i] !== C.MTILE.FLOOR_ALT) continue;
          if (avoidPlayer && tx === st.player.tx && ty === st.player.ty) continue;
          return [tx, ty];
        }
        return [rooms[0].cx, rooms[0].cy];
      };

      // Place player start in first room
      const [px, py] = [rooms[0].cx, rooms[0].cy];
      st.player.tx = px;
      st.player.ty = py;
      l2[py * size + px] = 100;
      this.revealMazeAround(px, py);

      // Place exit tile (0x17) in farthest room (unless dungeon 5 floor 7 boss room)
      const isFinalBossFloor = dungeon === 5 && floor === 7;
      if (!isFinalBossFloor) {
        const lastRoom = rooms[rooms.length - 1];
        const ex = lastRoom.cx;
        const ey = lastRoom.cy;
        if (ex !== px || ey !== py) {
          l0[ey * size + ex] = C.MTILE.EXIT;
        } else {
          const [ex2, ey2] = pickFloorTile(true);
          l0[ey2 * size + ex2] = C.MTILE.EXIT;
        }
      }

      // Populate enemies & chests (matching eg.mod:0x023b4)
      if (dungeon === 6) {
        for (let i = 0; i < 5; i++) {
          let npcId = 10 + this.randInt(10);
          if (C.BOSS_NPC_IDS.has(npcId)) npcId = 10;
          const [mx, my] = pickFloorTile(true);
          this.spawnMazeMonster(npcId, mx, my, pLv, baseDiff, floor, false);
        }
        for (let i = 0; i < 5; i++) {
          const [cx, cy] = pickFloorTile(true);
          l0[cy * size + cx] = C.MTILE.CHEST;
        }
      } else {
        const rows = st.data.db.dbmaze.data.filter((r) => r[1] === dungeon && r[2] === floor);
        for (const r of rows) {
          const [, , , isItem, entityOrItemId, count] = r;
          for (let c = 0; c < count; c++) {
            const [tx, ty] = pickFloorTile(true);
            if (isItem === 1) {
              l0[ty * size + tx] = C.MTILE.CHEST;
            } else {
              const isBoss = C.BOSS_NPC_IDS.has(entityOrItemId);
              this.spawnMazeMonster(entityOrItemId, tx, ty, pLv, baseDiff, floor, isBoss);
            }
          }
        }
      }

      // Matches eg.mod:0x0b24c..0x0b298: new floor zeroes buffs & turnCounter without subtracting pill bonuses
      st.player.buffs.fill(0);
      st.turnCounter = 0;
      st.taijiHits = 0;
      st.puppetHits = 0;
      st.disguiseNpcId = -1;
      st.disguiseDbsiId = -1;

      // Play dungeon BGM (eg.mod:0x0b31c..0x0b388; dungeon 6 keeps current BGM)
      if (dungeon === 0 || dungeon === 1) this.game.audio.play(3, true);
      else if (dungeon === 2 || dungeon === 3) this.game.audio.play(4, true);
      else if (dungeon === 4) {
        this.game.audio.play(5, true);
        if (floor === 6) {
          this.game.vm.start(23);
        }
      } else if (dungeon === 5) {
        this.game.audio.play(6, true);
        if (floor === 7) {
          this.game.vm.start(73);
        }
      }

      st.addToast(`进入 ${st.getCurrentAreaName()}`);
    }

    revealMazeAround(tx, ty) {
      const map = this.state.map;
      if (!map || !map.isMaze || !map.explored) return;
      const w = map.w;
      const h = map.h;
      const exp = map.explored;
      const y0 = Math.max(0, ty - 3);
      const y1 = Math.min(h - 1, ty + 3);
      const x0 = Math.max(0, tx - 3);
      const x1 = Math.min(w - 1, tx + 3);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          exp[y * w + x] = 1;
        }
      }
      if (Array.isArray(map.rooms)) {
        for (const r of map.rooms) {
          if (tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h) {
            const ry0 = Math.max(0, r.y - 1);
            const ry1 = Math.min(h - 1, r.y + r.h);
            const rx0 = Math.max(0, r.x - 1);
            const rx1 = Math.min(w - 1, r.x + r.w);
            for (let y = ry0; y <= ry1; y++) {
              for (let x = rx0; x <= rx1; x++) {
                exp[y * w + x] = 1;
              }
            }
          }
        }
      }
    }

    spawnMazeMonster(npcId, tx, ty, pLv, baseDiff, floor, isBoss) {
      const st = this.state;
      const ent = st.spawnEntity(npcId, tx, ty);
      ent.dir = this.randInt(8);
      if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
        this.game.scenes.syncEntityDirAnim(ent, 0);
      }
      const MAX_INT32 = 0x7fffffff;
      if (isBoss) {
        const hp = Math.max(1, Math.min(MAX_INT32, pLv * (baseDiff + 20)));
        ent.stats[C.STAT.HP] = hp;
        ent.stats[C.STAT.MAX_HP] = hp;
        ent.stats[C.STAT.ATK] = Math.max(
          0,
          Math.min(
            MAX_INT32,
            Math.trunc((baseDiff * floor) / 10) +
              pLv * 4 +
              Math.trunc((baseDiff * baseDiff * floor) / 100)
          )
        );
        ent.stats[C.STAT.DEF] = Math.max(0, Math.min(MAX_INT32, Math.trunc((baseDiff * floor) / 10) + pLv));
        ent.stats[C.STAT.EXP] = Math.max(0, Math.min(MAX_INT32, Math.trunc((pLv * baseDiff) / 10) + floor * 3));
        ent.stats[C.STAT.RANGE_MASK] = 16; // ranged boss
      } else {
        const r = 8 + this.randInt(5); // 80%..120%
        const hp = Math.max(1, Math.min(MAX_INT32, r * pLv));
        ent.stats[C.STAT.HP] = hp;
        ent.stats[C.STAT.MAX_HP] = hp;
        ent.stats[C.STAT.ATK] = Math.max(
          0,
          Math.min(MAX_INT32, Math.trunc((r * (Math.trunc((baseDiff * floor) / 10) + pLv * 4)) / 10))
        );
        ent.stats[C.STAT.DEF] = Math.max(
          0,
          Math.min(MAX_INT32, Math.trunc((r * (Math.trunc((baseDiff * floor) / 10) + pLv)) / 10))
        );
        ent.stats[C.STAT.EXP] = Math.max(
          0,
          Math.min(MAX_INT32, Math.trunc((r * (Math.trunc((pLv * baseDiff) / 10) + floor)) / 10))
        );
        ent.stats[C.STAT.RANGE_MASK] = 0;
      }
      return ent;
    }

    initTreasureRoom() {
      const st = this.state;
      this.loadOverworldMap(4); // 10x10 treasure map
      const slots = C.TREASURE_TILES.slice();
      // Shuffle 7 colored tiles into slots 0..6 (eg.mod 0x0b624..0x0b720):
      // 0=safe, 1=heal(+10%), 2=light trap(-10%), 3=warp, 4=heavy trap(-50%), 5=slide 1 tile, 6=treasure(max 3)
      for (let i = slots.length - 1; i > 0; i--) {
        const j = this.randInt(i + 1);
        [slots[i], slots[j]] = [slots[j], slots[i]];
      }
      const effectMap = {};
      for (let i = 0; i < slots.length; i++) effectMap[slots[i]] = i;

      if (st.map) {
        const w = st.map.w;
        let remainingTreasures = 3;
        for (let y = 1; y <= 8; y++) {
          for (let x = 1; x <= 8; x++) {
            const idx = this.randInt(remainingTreasures > 0 ? 7 : 6);
            if (idx === 6) remainingTreasures--;
            st.map.l0[y * w + x] = slots[idx];
          }
        }
        // Entrance tiles are always safe
        st.map.l0[9 * w + 4] = slots[0];
        st.map.l0[9 * w + 5] = slots[0];
      }

      st.treasure = {
        slots,
        safeTile: slots[0],
        effectMap,
        revealed: {},
        leftEntrance: false,
      };
      st.player.tx = 5;
      st.player.ty = 9;
      st.player.dir = 0;
      if (this.game.scenes && this.game.scenes.syncEntityDirAnim) {
        this.game.scenes.syncEntityDirAnim(st.player, 0);
      }
      st.clearNpcs();
      if (st.map) st.map.l2[9 * st.map.w + 5] = 100;
      this.game.vm.start(78);
    }
  }

  global.MapEngine = MapEngine;
})(window);
