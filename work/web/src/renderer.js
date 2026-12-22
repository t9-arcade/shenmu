// 《神墓》 Web/HTML5 Port — HiDPI Hybrid Canvas Renderer (Crisp 240x320 Pixel Art + Crisp Native Text/UI)
(function (global) {
  'use strict';
  const C = global.ShenmuConst;

  class Renderer {
    constructor(canvas, data) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.data = data; // { db, maps, sprs, scripts, images }
      this.camX = 0;
      this.camY = 0;

      // Internal 240x320 pixel-art offscreen buffer
      this.pixelCanvas = document.createElement('canvas');
      this.pixelCanvas.width = C.SCREEN_W;
      this.pixelCanvas.height = C.SCREEN_H;
      this.pctx = this.pixelCanvas.getContext('2d');
      this.pctx.imageSmoothingEnabled = false;

      this.scaleX = 1;
      this.scaleY = 1;
      this.syncDisplaySize();
    }

    syncDisplaySize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const cssW = rect.width > 0 ? rect.width : C.SCREEN_W * 2;
      const cssH = rect.height > 0 ? rect.height : C.SCREEN_H * 2;
      const bw = Math.max(C.SCREEN_W, Math.round(cssW * dpr));
      const bh = Math.max(C.SCREEN_H, Math.round(cssH * dpr));
      if (this.canvas.width !== bw || this.canvas.height !== bh) {
        this.canvas.width = bw;
        this.canvas.height = bh;
      }
      this.scaleX = this.canvas.width / C.SCREEN_W;
      this.scaleY = this.canvas.height / C.SCREEN_H;
    }

    beginFrame() {
      this.pctx.setTransform(1, 0, 0, 1, 0, 0);
      this.pctx.imageSmoothingEnabled = false;
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    flushPixelLayer() {
      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.pixelCanvas, 0, 0, this.canvas.width, this.canvas.height);
      ctx.setTransform(this.scaleX, 0, 0, this.scaleY, 0, 0);
      ctx.imageSmoothingEnabled = true;
    }

    clear(color = '#000') {
      this.pctx.fillStyle = color;
      this.pctx.fillRect(0, 0, C.SCREEN_W, C.SCREEN_H);
    }

    drawImageFull(imgId) {
      const img = this.data.images[imgId];
      if (!img) return;
      this.pctx.drawImage(img, 0, 0, C.SCREEN_W, C.SCREEN_H);
    }

    drawPixelImage(imgId, dx, dy) {
      const img = this.data.images[imgId];
      if (!img) return;
      this.pctx.drawImage(img, Math.round(dx), Math.round(dy));
    }

    drawPixelImageCentered(imgId) {
      const img = this.data.images[imgId];
      if (!img) return;
      this.pctx.drawImage(
        img,
        Math.round((C.SCREEN_W - img.width) / 2),
        Math.round((C.SCREEN_H - img.height) / 2)
      );
    }

    updateCamera(map, focusX, focusY) {
      const mapPxW = map.w * C.TILE_SIZE;
      const mapPxH = map.h * C.TILE_SIZE;
      const targetX = focusX * C.TILE_SIZE + 8 - C.SCREEN_W / 2;
      const targetY = focusY * C.TILE_SIZE + 8 - C.SCREEN_H / 2;
      if (mapPxW <= C.SCREEN_W) {
        this.camX = Math.floor((mapPxW - C.SCREEN_W) / 2);
      } else {
        this.camX = Math.max(0, Math.min(mapPxW - C.SCREEN_W, Math.floor(targetX)));
      }
      if (mapPxH <= C.SCREEN_H) {
        this.camY = Math.floor((mapPxH - C.SCREEN_H) / 2);
      } else {
        this.camY = Math.max(0, Math.min(mapPxH - C.SCREEN_H, Math.floor(targetY)));
      }
    }

    drawTile(img, tileVal, dx, dy) {
      if (!img || tileVal <= 0) return;
      const idx = tileVal - 1;
      const cols = Math.floor(img.width / C.TILE_SIZE);
      if (cols <= 0) return;
      const sx = (idx % cols) * C.TILE_SIZE;
      const sy = Math.floor(idx / cols) * C.TILE_SIZE;
      if (sy + C.TILE_SIZE > img.height) return;
      this.pctx.drawImage(img, sx, sy, C.TILE_SIZE, C.TILE_SIZE, dx, dy, C.TILE_SIZE, C.TILE_SIZE);
    }

    // Draws crisp pixel-art map + sprites into pixelCanvas
    drawMapAndEntitiesPixels(state) {
      const map = state.map;
      if (!map) return;
      this.updateCamera(map, state.player.tx, state.player.ty);
      const tileset = this.data.images[map.tilesetId];
      const ox = -this.camX;
      const oy = -this.camY;

      const x0 = Math.max(0, Math.floor(this.camX / C.TILE_SIZE));
      const y0 = Math.max(0, Math.floor(this.camY / C.TILE_SIZE));
      const x1 = Math.min(map.w - 1, Math.ceil((this.camX + C.SCREEN_W) / C.TILE_SIZE));
      const y1 = Math.min(map.h - 1, Math.ceil((this.camY + C.SCREEN_H) / C.TILE_SIZE));

      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          const t0 = map.l0[ty * map.w + tx];
          if (t0 > 0) this.drawTile(tileset, t0, tx * C.TILE_SIZE + ox, ty * C.TILE_SIZE + oy);
        }
      }

      const sorted = state.entities
        .filter((e) => e.alive)
        .slice()
        .sort((a, b) => a.ty - b.ty || a.idx - b.idx);

      for (const ent of sorted) {
        this.drawEntityPixels(state, ent, ox, oy);
      }

      // Overhead layer (roofs, tree canopies, upper walls) draws above entities
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          const t1 = map.l1[ty * map.w + tx];
          if (t1 > 0) this.drawTile(tileset, t1, tx * C.TILE_SIZE + ox, ty * C.TILE_SIZE + oy);
        }
      }

      // Head emote bubbles (dbsi[22] / op 0xd5) draw above overhead layer
      for (const ent of sorted) {
        if (ent.effectTimer > 0) {
          this.drawEntityEffectPixels(state, ent, ox, oy);
        }
      }
    }

    drawEntityEffectPixels(state, ent, ox, oy) {
      if (ent.effectId < 0) return;
      const si = state.getDbSi(22);
      const spr = this.data.sprs[si.sprIdx];
      const img = this.data.images[si.imgIdx];
      if (!spr || !img || !spr.anims || !spr.anims.length) return;
      const anim = spr.anims[ent.effectId % spr.anims.length];
      if (!anim || !anim.frames || !anim.frames.length) return;
      const af = anim.frames[Math.floor(state.frameTick / 8) % anim.frames.length];
      const frame = spr.frames[af[0]];
      if (!frame || !frame.parts) return;
      const sx = ent.tx * C.TILE_SIZE + 8 + Math.round(ent.pixelOffX) + ox;
      const sy = ent.ty * C.TILE_SIZE + 14 + Math.round(ent.pixelOffY) + oy - (ent.npcId === 20 ? 24 : 28);
      for (const part of frame.parts) {
        const mod = spr.modules[part[0]];
        if (!mod) continue;
        const [mx, my, mw, mh] = mod;
        this.pctx.drawImage(img, mx, my, mw, mh, sx + part[1], sy + part[2], mw, mh);
      }
    }

    drawEntityPixels(state, ent, ox, oy) {
      const pctx = this.pctx;
      let siId = ent.dbsiId;
      if (ent === state.player && state.disguiseNpcId >= 0) {
        const npcInfo = state.getDbNpc(state.disguiseNpcId);
        if (npcInfo) siId = npcInfo.dbsiId;
      }
      const si = state.getDbSi(siId);
      const spr = this.data.sprs[si.sprIdx];
      const img = this.data.images[si.imgIdx];

      const sx = ent.tx * C.TILE_SIZE + 8 + Math.round(ent.pixelOffX) + ox;
      const sy = ent.ty * C.TILE_SIZE + 14 + Math.round(ent.pixelOffY) + oy;

      if (ent.hitFlash > 0 && ent.hitFlash % 2 === 1) {
        pctx.save();
        pctx.globalAlpha = 0.55;
      }

      // Shadow ellipse
      pctx.fillStyle = 'rgba(0,0,0,0.35)';
      pctx.beginPath();
      pctx.ellipse(sx, sy - 1, 6, 3, 0, 0, Math.PI * 2);
      pctx.fill();

      let animIdx = ent.animId;
      if (spr && spr.anims.length > 0) {
        if (animIdx >= spr.anims.length) {
          const d4 = [0, 1, 1, 2, 2, 3, 3, 0][ent.dir & 7] || 0;
          animIdx = d4 % spr.anims.length;
        }
        const anim = spr.anims[animIdx];
        if (anim && anim.frames.length > 0) {
          const af = anim.frames[ent.animFrame % anim.frames.length];
          const frame = spr.frames[af[0]];
          if (frame && img) {
            for (const part of frame.parts) {
              const mod = spr.modules[part[0]];
              if (!mod) continue;
              const [mx, my, mw, mh] = mod;
              pctx.drawImage(img, mx, my, mw, mh, sx + part[1], sy + part[2], mw, mh);
            }
          }
        }
      } else if (img) {
        pctx.drawImage(img, sx - 8, sy - 16, 16, 16);
      }

      if (ent.hitFlash > 0 && ent.hitFlash % 2 === 1) {
        pctx.restore();
      }

      // Facing aim dot in Maze
      if (ent === state.player && state.scene === C.SCENE.MAZE) {
        const d = ent.dir & 7;
        const ax = sx + C.DIR_DX[d] * 13;
        const ay = sy - 7 + C.DIR_DY[d] * 13;
        pctx.fillStyle = 'rgba(255, 224, 102, 0.85)';
        pctx.beginPath();
        pctx.arc(ax, ay, 2, 0, Math.PI * 2);
        pctx.fill();
      }
    }

    // Draws crisp HiDPI world overlays (hover tile, auto-path, enemy HP bars, badges, floating texts)
    drawWorldOverlays(state, hoverTile, autoPath, autoGoal, autoTargetEntity) {
      const map = state.map;
      if (!map) return;
      const ctx = this.ctx;
      const ox = -this.camX;
      const oy = -this.camY;

      // Active auto-path dots & destination reticle
      if (autoPath && autoPath.length > 0) {
        ctx.save();
        for (let i = 0; i < autoPath.length; i++) {
          const step = autoPath[i];
          const cx = step.x * C.TILE_SIZE + 8 + ox;
          const cy = step.y * C.TILE_SIZE + 8 + oy;
          ctx.fillStyle = 'rgba(112, 225, 245, 0.65)';
          ctx.beginPath();
          ctx.arc(cx, cy, i === autoPath.length - 1 ? 3 : 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        const gx = autoGoal ? autoGoal.x : autoPath[autoPath.length - 1].x;
        const gy = autoGoal ? autoGoal.y : autoPath[autoPath.length - 1].y;
        const rx = gx * C.TILE_SIZE + ox;
        const ry = gy * C.TILE_SIZE + oy;
        ctx.strokeStyle = autoTargetEntity ? 'rgba(255, 110, 110, 0.85)' : 'rgba(112, 225, 245, 0.85)';
        ctx.lineWidth = 1;
        ctx.strokeRect(rx + 1, ry + 1, C.TILE_SIZE - 2, C.TILE_SIZE - 2);
        ctx.restore();
      }

      // Mouse hover tile highlight
      if (hoverTile && hoverTile.tx >= 0 && hoverTile.ty >= 0 && hoverTile.tx < map.w && hoverTile.ty < map.h) {
        const hx = hoverTile.tx * C.TILE_SIZE + ox;
        const hy = hoverTile.ty * C.TILE_SIZE + oy;
        const cell = map.l2[hoverTile.ty * map.w + hoverTile.tx];
        ctx.save();
        if (cell >= 101) {
          ctx.fillStyle = 'rgba(255, 180, 70, 0.16)';
          ctx.strokeStyle = 'rgba(255, 210, 90, 0.85)';
        } else if (cell === 0) {
          ctx.fillStyle = 'rgba(255, 224, 102, 0.12)';
          ctx.strokeStyle = 'rgba(255, 224, 102, 0.55)';
        } else {
          ctx.fillStyle = 'rgba(255, 80, 80, 0.08)';
          ctx.strokeStyle = 'rgba(255, 80, 80, 0.35)';
        }
        ctx.lineWidth = 1;
        ctx.fillRect(hx + 0.5, hy + 0.5, C.TILE_SIZE - 1, C.TILE_SIZE - 1);
        ctx.strokeRect(hx + 0.5, hy + 0.5, C.TILE_SIZE - 1, C.TILE_SIZE - 1);
        ctx.restore();
      }

      // Enemy mini HP bars & status badges (crisp HiDPI text)
      for (const ent of state.entities) {
        if (!ent.alive) continue;
        const sx = ent.tx * C.TILE_SIZE + 8 + Math.round(ent.pixelOffX) + ox;
        const sy = ent.ty * C.TILE_SIZE + 14 + Math.round(ent.pixelOffY) + oy;

        if (map.isMaze && ent !== state.player && ent.stats[C.STAT.MAX_HP] > 0) {
          const hp = Math.max(0, ent.stats[C.STAT.HP]);
          const maxHp = ent.stats[C.STAT.MAX_HP];
          const bw = 18;
          const bx = sx - bw / 2;
          const by = sy - 28;
          ctx.fillStyle = 'rgba(0,0,0,0.75)';
          ctx.fillRect(bx - 1, by - 1, bw + 2, 4);
          ctx.fillStyle = '#e03e3e';
          ctx.fillRect(bx, by, Math.round((hp / maxHp) * bw), 2);
        }

        const badges = [];
        if (ent.buffs[C.BUFF.SLEEP] > 0) badges.push('Z');
        if (ent.buffs[C.BUFF.STUN] > 0) badges.push('晕');
        if (ent.buffs[C.BUFF.BURN] > 0) badges.push('炎');
        if (badges.length > 0) {
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ffd166';
          ctx.fillText(badges.join(''), sx, sy - 30);
          ctx.textAlign = 'left';
        }
      }

      // Floating damage/text numbers
      ctx.font = 'bold 12px "Microsoft YaHei", SimSun, monospace';
      ctx.textAlign = 'center';
      for (const ft of state.floatingTexts) {
        const alpha = Math.min(1, ft.life / 12);
        const rise = (ft.maxLife - ft.life) * 0.65;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2.6;
        ctx.strokeText(ft.text, Math.round(ft.x + ox), Math.round(ft.y + oy - rise));
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, Math.round(ft.x + ox), Math.round(ft.y + oy - rise));
        ctx.restore();
      }
      ctx.textAlign = 'left';
    }

    drawMazeHud(state) {
      const ctx = this.ctx;
      const p = state.player;
      const hp = Math.max(0, p.stats[C.STAT.HP]);
      const maxHp = Math.max(1, p.stats[C.STAT.MAX_HP]);
      const hunger = Math.max(0, Math.min(100, p.stats[C.STAT.HUNGER]));
      const lv = p.stats[C.STAT.LEVEL];

      ctx.fillStyle = 'rgba(12, 10, 18, 0.78)';
      ctx.fillRect(0, 0, C.SCREEN_W, 30);
      ctx.strokeStyle = 'rgba(212, 175, 95, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 30.5);
      ctx.lineTo(C.SCREEN_W, 30.5);
      ctx.stroke();

      // HP bar
      ctx.fillStyle = '#3a1a1a';
      ctx.fillRect(6, 5, 76, 8);
      ctx.fillStyle = '#e04848';
      ctx.fillRect(6, 5, Math.round((hp / maxHp) * 76), 8);
      ctx.font = 'bold 9px monospace';
      ctx.fillStyle = '#fff';
      ctx.fillText(`HP ${hp}/${maxHp}`, 9, 12);

      // Hunger bar
      ctx.fillStyle = '#382a10';
      ctx.fillRect(6, 16, 76, 8);
      ctx.fillStyle = hunger < 40 ? '#e67e22' : '#f1c40f';
      ctx.fillRect(6, 16, Math.round((hunger / 100) * 76), 8);
      ctx.fillStyle = '#111';
      ctx.fillText(`饱 ${hunger}%`, 9, 23);

      // Area / Floor & Level
      ctx.textAlign = 'right';
      ctx.fillStyle = '#f3d88b';
      ctx.font = 'bold 10px "Microsoft YaHei", SimSun, sans-serif';
      ctx.fillText(state.getCurrentAreaName(), C.SCREEN_W - 6, 12);
      ctx.fillStyle = '#dce7ff';
      ctx.font = '9px monospace';
      ctx.fillText(`LV.${lv}  G:${p.stats[C.STAT.GOLD]}`, C.SCREEN_W - 6, 24);
      ctx.textAlign = 'left';

      const pBuffs = [];
      if (p.buffs[C.BUFF.STA_UP] > 0) pBuffs.push(`体+${p.buffs[C.BUFF.STA_UP]}`);
      if (p.buffs[C.BUFF.STR_UP] > 0) pBuffs.push(`力+${p.buffs[C.BUFF.STR_UP]}`);
      if (p.buffs[C.BUFF.TAIJI] > 0) pBuffs.push(`太极${state.taijiHits || p.buffs[C.BUFF.TAIJI]}`);
      if (p.buffs[C.BUFF.PUPPET] > 0) pBuffs.push(`傀儡${state.puppetHits || p.buffs[C.BUFF.PUPPET]}`);
      if (state.disguiseNpcId >= 0) pBuffs.push('伪装');
      if (pBuffs.length > 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(4, 33, C.SCREEN_W - 8, 13);
        ctx.fillStyle = '#8ef0c0';
        ctx.font = '9px "Microsoft YaHei", monospace';
        ctx.fillText(pBuffs.join('  '), 8, 43);
      }

      ctx.fillStyle = 'rgba(10, 8, 16, 0.72)';
      ctx.fillRect(0, C.SCREEN_H - 18, C.SCREEN_W, 18);
      ctx.font = '9px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#d5c7a3';
      ctx.fillText(
        state.scene === C.SCENE.MAZE
          ? 'Enter攻击  1-6技能  Tab地图  Esc菜单'
          : '方向键/点击寻路  Enter对话  Esc菜单',
        8,
        C.SCREEN_H - 6
      );
    }

    drawToasts(state) {
      if (!state.toasts.length) return;
      const ctx = this.ctx;
      let y = 52;
      ctx.font = '10px "Microsoft YaHei", SimSun, sans-serif';
      for (const t of state.toasts) {
        const w = Math.min(C.SCREEN_W - 16, ctx.measureText(t.text).width + 14);
        const x = Math.round((C.SCREEN_W - w) / 2);
        const alpha = Math.min(1, t.life / 18);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(18, 14, 24, 0.88)';
        ctx.fillRect(x, y, w, 16);
        ctx.strokeStyle = '#d4af5f';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 15);
        ctx.fillStyle = '#ffefc2';
        ctx.fillText(t.text, x + 7, y + 12);
        ctx.restore();
        y += 19;
      }
    }

    drawMinimap(state) {
      const map = state.map;
      if (!map) return;
      const ctx = this.ctx;
      const maxSize = 180;
      const cell = Math.max(2, Math.floor(maxSize / Math.max(map.w, map.h)));
      const mw = map.w * cell;
      const mh = map.h * cell;
      const ox = Math.floor((C.SCREEN_W - mw) / 2);
      const oy = Math.floor((C.SCREEN_H - mh) / 2);

      ctx.fillStyle = 'rgba(8, 8, 16, 0.86)';
      ctx.fillRect(ox - 8, oy - 20, mw + 16, mh + 28);
      ctx.strokeStyle = '#d4af5f';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox - 7.5, oy - 19.5, mw + 15, mh + 27);
      ctx.fillStyle = '#f3d88b';
      ctx.font = 'bold 10px "Microsoft YaHei", sans-serif';
      ctx.fillText(state.getCurrentAreaName(), ox, oy - 6);

      for (let ty = 0; ty < map.h; ty++) {
        for (let tx = 0; tx < map.w; tx++) {
          const i = ty * map.w + tx;
          const t0 = map.l0[i];
          if (map.isMaze) {
            if (t0 === C.MTILE.EXIT) ctx.fillStyle = '#4adede';
            else if (t0 === C.MTILE.CHEST) ctx.fillStyle = '#f4c542';
            else if (t0 === C.MTILE.FLOOR || t0 === C.MTILE.FLOOR_ALT) ctx.fillStyle = '#5a5068';
            else continue;
          } else {
            ctx.fillStyle = map.l2[i] === 0 ? '#5b6f5c' : '#2d302c';
          }
          ctx.fillRect(ox + tx * cell, oy + ty * cell, cell, cell);
        }
      }
      for (const e of state.entities) {
        if (!e.alive) continue;
        ctx.fillStyle = e === state.player ? '#5ef27a' : '#ff5252';
        ctx.fillRect(ox + e.tx * cell, oy + e.ty * cell, cell, cell);
      }
    }

    parseRichText(raw) {
      const lines = [[]];
      let color = '#f4e9d0';
      let i = 0;
      while (i < raw.length) {
        if (raw[i] === '\n') {
          lines.push([]);
          i++;
          continue;
        }
        if (raw[i] === '%' && i + 1 < raw.length) {
          const ch = raw[i + 1];
          if (ch === 'n' || ch === 'N') {
            lines.push([]);
            i += 2;
            continue;
          }
          if ((ch === 'C' || ch === 'c') && i + 9 < raw.length) {
            const hex = raw.slice(i + 2, i + 8);
            if (/^[0-9a-fA-F]{6}$/.test(hex)) {
              color = hex.toLowerCase() === '050505' ? '#f4e9d0' : `#${hex}`;
              i += 10;
              continue;
            }
          }
          if ((ch === 'P' || ch === 'p') && i + 3 < raw.length && /^\d{2}$/.test(raw.slice(i + 2, i + 4))) {
            i += 4;
            continue;
          }
          if (ch === 'p' || ch === 'P' || ch === 'f' || ch === 'F') {
            i += 2;
            continue;
          }
        }
        const cur = lines[lines.length - 1];
        if (cur.length && cur[cur.length - 1].color === color) {
          cur[cur.length - 1].text += raw[i];
        } else {
          cur.push({ color, text: raw[i] });
        }
        i++;
      }
      return lines;
    }

    wrapRichLines(richLines, maxWidthPx, font) {
      const ctx = this.ctx;
      ctx.font = font;
      const out = [];
      for (const runs of richLines) {
        if (runs.length === 0) {
          out.push([]);
          continue;
        }
        let curLine = [];
        let curW = 0;
        for (const run of runs) {
          for (const ch of run.text) {
            const cw = ctx.measureText(ch).width;
            if (curW + cw > maxWidthPx && curLine.length > 0) {
              out.push(curLine);
              curLine = [];
              curW = 0;
            }
            if (curLine.length && curLine[curLine.length - 1].color === run.color) {
              curLine[curLine.length - 1].text += ch;
            } else {
              curLine.push({ color: run.color, text: ch });
            }
            curW += cw;
          }
        }
        if (curLine.length) out.push(curLine);
      }
      return out;
    }

    paginateRichText(raw, maxWidthPx = C.SCREEN_W - 40, font = '11px "Microsoft YaHei", SimSun, sans-serif', maxLines = 4) {
      const wrapped = this.wrapRichLines(this.parseRichText(String(raw)), maxWidthPx, font);
      if (!wrapped.length) return [[[]]];
      const pages = [];
      for (let i = 0; i < wrapped.length; i += maxLines) {
        pages.push(wrapped.slice(i, i + maxLines));
      }
      return pages;
    }

    drawDialogBox(speaker, textOrLines, style, tick, scrollY, pageIdx = 0, totalPages = 1) {
      const ctx = this.ctx;
      const font = '11px "Microsoft YaHei", SimSun, sans-serif';
      if (style === 5) {
        const text = typeof textOrLines === 'string' ? textOrLines : '';
        ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
        ctx.fillRect(0, 0, C.SCREEN_W, C.SCREEN_H);
        const lines = this.wrapRichLines(this.parseRichText(text), C.SCREEN_W - 28, font);
        ctx.font = font;
        ctx.textAlign = 'center';
        const lineH = 18;
        let y = C.SCREEN_H - scrollY;
        for (const line of lines) {
          if (y > -20 && y < C.SCREEN_H + 20) {
            const full = line.map((r) => r.text).join('');
            ctx.fillStyle = line.length ? line[0].color : '#f4e9d0';
            ctx.fillText(full, C.SCREEN_W / 2, y);
          }
          y += lineH;
        }
        ctx.textAlign = 'left';
        ctx.font = '9px "Microsoft YaHei", sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fillText('按 Enter / 点击跳过', C.SCREEN_W - 86, C.SCREEN_H - 8);
        return { scrollMax: lines.length * lineH + C.SCREEN_H, bx: 0, by: 0, bw: C.SCREEN_W, bh: C.SCREEN_H };
      }

      const bx = 8;
      const bw = C.SCREEN_W - 16;
      const lines = Array.isArray(textOrLines)
        ? textOrLines
        : this.wrapRichLines(this.parseRichText(String(textOrLines)), bw - 24, font);
      const bh = lines.length > 4 ? 22 + lines.length * 16 : 86;
      const by = style === 1 || style === 3 ? 116 : C.SCREEN_H - bh - 12;

      ctx.fillStyle = 'rgba(16, 12, 22, 0.93)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = '#d4af5f';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      ctx.strokeStyle = 'rgba(255,235,175,0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 3, by + 3, bw - 6, bh - 6);

      let textY = by + 20;
      if (speaker) {
        ctx.font = 'bold 10px "Microsoft YaHei", SimSun, sans-serif';
        const nw = ctx.measureText(speaker).width + 18;
        ctx.fillStyle = '#2b1e16';
        ctx.fillRect(bx + 6, by - 14, nw, 17);
        ctx.strokeStyle = '#d4af5f';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 6.5, by - 13.5, nw - 1, 16);
        ctx.fillStyle = '#ffd97d';
        ctx.fillText(speaker, bx + 14, by - 2);
      }

      ctx.font = font;
      for (let i = 0; i < lines.length; i++) {
        let x = bx + 10;
        for (const run of lines[i]) {
          ctx.fillStyle = run.color;
          ctx.fillText(run.text, x, textY + i * 16);
          x += ctx.measureText(run.text).width;
        }
      }

      if (totalPages > 1) {
        ctx.font = '9px monospace';
        ctx.textAlign = 'right';
        ctx.fillStyle = '#b7a98d';
        ctx.fillText(`${pageIdx + 1}/${totalPages}`, bx + bw - 24, by + bh - 8);
        ctx.textAlign = 'left';
        ctx.font = font;
      }

      if (Math.floor(tick / 15) % 2 === 0) {
        ctx.fillStyle = '#ffd97d';
        ctx.fillText('▼', bx + bw - 18, by + bh - 8);
      }
      return { scrollMax: 0, bx, by, bw, bh };
    }

    drawChoiceBox(options, selectedIdx, showClose = true) {
      const ctx = this.ctx;
      const font = '11px "Microsoft YaHei", SimSun, sans-serif';
      ctx.font = font;
      let maxW = showClose ? 116 : 108;
      for (const opt of options) {
        maxW = Math.max(maxW, ctx.measureText(opt).width + 32);
      }
      const headerH = showClose ? 18 : 0;
      const bw = Math.min(C.SCREEN_W - 24, maxW);
      const bh = headerH + options.length * 20 + 14;
      const bx = Math.round((C.SCREEN_W - bw) / 2);
      const by = Math.round((C.SCREEN_H - bh) / 2);

      ctx.fillStyle = 'rgba(16, 12, 22, 0.95)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = '#d4af5f';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);

      let closeRect = null;
      if (showClose) {
        ctx.fillStyle = '#2d2118';
        ctx.fillRect(bx + 2, by + 2, bw - 4, headerH - 1);
        ctx.font = 'bold 9px "Microsoft YaHei", SimSun, sans-serif';
        ctx.fillStyle = '#d6c293';
        ctx.fillText('请选择', bx + 7, by + 13);
        const cx = bx + bw - 19;
        const cy = by + 2;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(cx, cy, 16, 15);
        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = '#e8c47c';
        ctx.fillText('×', cx + 4, cy + 11);
        closeRect = { x: cx, y: cy, w: 16, h: 15 };
        ctx.font = font;
      }

      const itemRects = [];
      for (let i = 0; i < options.length; i++) {
        const iy = by + headerH + 7 + i * 20;
        if (i === selectedIdx) {
          ctx.fillStyle = 'rgba(212, 175, 95, 0.35)';
          ctx.fillRect(bx + 4, iy, bw - 8, 18);
          ctx.fillStyle = '#ffe58f';
          ctx.fillText('▸ ' + options[i], bx + 10, iy + 13);
        } else {
          ctx.fillStyle = '#efe5cf';
          ctx.fillText('  ' + options[i], bx + 10, iy + 13);
        }
        itemRects.push({ x: bx + 4, y: iy, w: bw - 8, h: 18, idx: i });
      }
      return { bx, by, bw, bh, itemRects, closeRect };
    }
  }

  global.Renderer = Renderer;
})(window);
