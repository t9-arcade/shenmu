// 《神墓》 Web/HTML5 Port — Main Boot, Loop, Input, Right-Click Menu & Mobile Adaptive Layout
(function () {
  'use strict';
  const C = window.ShenmuConst;
  const VPAD_COOKIES = {
    portrait: 'shenmu_vpad_portrait',
    landscape: 'shenmu_vpad_landscape',
  };

  class ShenmuGame {
    constructor() {
      this.canvas = document.getElementById('gameCanvas');
      this.canvasStage = document.getElementById('canvasStage');
      this.statusEl = document.getElementById('loadingOverlay');
      this.audio = new window.MidiPlayer();
      this.data = null;
      this.state = null;
      this.renderer = null;
      this.mapEngine = null;
      this.vm = null;
      this.combat = null;
      this.scenes = null;
      this.running = false;
      this.scale = 2;
      this.isMobile = false;
      this.mobileInitialized = false;
      this.repeatTimer = null;
      this.repeatInterval = null;
      this.skillBtns = [];
      this.qitemBtns = [];
      this.quickItems = this.loadQuickItems();
      this.activeQitemSlot = -1;
      this._qitemSig = '';
      this.lastSkillStateKey = '';
      this.layoutEditMode = false;
      this.vpadLayouts = this.loadVpadLayouts();
      this.sampleSaveUnlocked = false;
      this.hudEls = null;
      this.lastHudKey = '';
      this.lastHudVisible = null;
      this.lastBuffsVisible = null;
    }

    cacheHudElements() {
      this.hudEls = {
        frame: document.getElementById('gameFrame'),
        top: document.getElementById('hudTop'),
        bottom: document.getElementById('hudBottom'),
        hpFill: document.getElementById('hudHpFill'),
        hpText: document.getElementById('hudHpText'),
        hungerFill: document.getElementById('hudHungerFill'),
        hungerText: document.getElementById('hudHungerText'),
        area: document.getElementById('hudArea'),
        lvGold: document.getElementById('hudLvGold'),
        buffs: document.getElementById('hudBuffs'),
      };
    }

    syncGameHud() {
      if (!this.hudEls || !this.state || !this.vm) return;
      const st = this.state;
      const h = this.hudEls;
      const worldScene =
        st.scene === C.SCENE.TOWN ||
        st.scene === C.SCENE.MAZE ||
        st.scene === C.SCENE.TREASURE ||
        st.prevScene === C.SCENE.TOWN ||
        st.prevScene === C.SCENE.MAZE ||
        st.prevScene === C.SCENE.TREASURE;
      const showHud = Boolean(worldScene && st.scene !== C.SCENE.CUTSCENE);
      const showBottom = showHud && !this.isMobile;

      const p = st.player;
      const hp = Math.max(0, p.stats[C.STAT.HP]);
      const maxHp = Math.max(1, p.stats[C.STAT.MAX_HP]);
      const hunger = Math.max(0, Math.min(100, p.stats[C.STAT.HUNGER]));
      const lv = p.stats[C.STAT.LEVEL];
      const gold = p.stats[C.STAT.GOLD];
      const area = showHud ? st.getCurrentAreaName() : '';
      const pBuffs = [];
      if (showHud) {
        if (p.buffs[C.BUFF.STA_UP] > 0) pBuffs.push(`体+${p.buffs[C.BUFF.STA_UP]}`);
        if (p.buffs[C.BUFF.STR_UP] > 0) pBuffs.push(`力+${p.buffs[C.BUFF.STR_UP]}`);
        if (p.buffs[C.BUFF.TAIJI] > 0) pBuffs.push(`太极${p.buffs[C.BUFF.TAIJI]}`);
        if (p.buffs[C.BUFF.PUPPET] > 0) pBuffs.push(`傀儡${p.buffs[C.BUFF.PUPPET]}`);
        if (st.disguiseNpcId >= 0) pBuffs.push('伪装');
      }
      const buffsText = pBuffs.join('  ');
      const showBuffs = showHud && buffsText.length > 0;
      const isAiming = Boolean(this.scenes && this.scenes.aimMode && st.scene === C.SCENE.MAZE);
      const throwId = this.scenes ? this.scenes.pendingThrownItem : 0;
      const tItem = isAiming && throwId > 0 ? st.getDbItem(throwId) : null;
      const hint = st.scene === C.SCENE.MAZE
        ? (isAiming
          ? (throwId > 0
            ? `投掷[${tItem ? tItem.name : '道具'}]: 方向键转向  Enter投掷  Esc取消`
            : '方向键转向  Enter挥砍  1-6技能  Esc取消')
          : 'Enter瞄准  1-6技能  Tab地图  Esc菜单')
        : '方向键/点击寻路  Enter对话  Esc菜单';

      const key = `${showHud ? 1 : 0}|${showBottom ? 1 : 0}|${showBuffs ? 1 : 0}|${isAiming ? 1 : 0}|${throwId}|${hp}/${maxHp}|${hunger}|${lv}|${gold}|${area}|${buffsText}|${hint}`;
      if (key === this.lastHudKey) return;
      this.lastHudKey = key;

      if (h.top) h.top.classList.toggle('hidden', !showHud);
      if (h.bottom) h.bottom.classList.toggle('hidden', !showBottom);
      if (h.buffs) h.buffs.classList.toggle('hidden', !showBuffs);

      if (showHud) {
        const hpPct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
        if (h.hpFill) h.hpFill.style.width = `${hpPct}%`;
        if (h.hpText) h.hpText.textContent = `HP ${hp}/${maxHp}`;
        if (h.hungerFill) {
          h.hungerFill.style.width = `${hunger}%`;
          h.hungerFill.style.background = hunger < 40 ? '#e67e22' : '#f1c40f';
        }
        if (h.hungerText) h.hungerText.textContent = `饱 ${hunger}%`;
        if (h.area) h.area.textContent = area;
        if (h.lvGold) h.lvGold.textContent = `LV.${lv}  G:${gold}`;
        if (h.buffs) h.buffs.textContent = buffsText;
      }
      if (showBottom && h.bottom) {
        h.bottom.textContent = hint;
      }

      if (this.lastHudVisible !== showHud || this.lastBuffsVisible !== showBuffs) {
        this.lastHudVisible = showHud;
        this.lastBuffsVisible = showBuffs;
        this.updateViewportLayout();
      }
    }

    syncFrameWidth(w) {
      const frame = this.hudEls && this.hudEls.frame;
      if (!frame) return;
      if (w === 'fit') {
        frame.style.width = '100%';
        frame.style.maxWidth = '540px';
      } else {
        frame.style.width = `${w}px`;
        frame.style.maxWidth = 'none';
      }
    }

    async boot() {
      try {
        this.setStatus('正在加载数据库、地图与音源...');
        this.audio.loadSoundFont('assets/sound/WindowsGM.sf2');
        const [manifest, db, maps, sprs, scripts] = await Promise.all([
          fetch('assets/manifest.json').then((r) => r.json()),
          fetch('assets/dball.json?v=2').then((r) => r.json()),
          fetch('assets/maps.json').then((r) => r.json()),
          fetch('assets/spr.json').then((r) => r.json()),
          fetch('assets/scripts.json').then((r) => r.json()),
        ]);

        this.setStatus(`正在加载图像资源 (0/${manifest.images.length})...`);
        const images = new Array(manifest.images.length);
        let loaded = 0;
        const queue = manifest.images.slice();
        const loadImageWithRetry = (meta, attempt = 0) =>
          new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
              images[meta.id] = img;
              loaded++;
              if (loaded % 8 === 0 || loaded === manifest.images.length) {
                this.setStatus(`正在加载图像资源 (${loaded}/${manifest.images.length})...`);
              }
              resolve();
            };
            img.onerror = () => {
              if (attempt < 2) {
                setTimeout(() => loadImageWithRetry(meta, attempt + 1).then(resolve), 250 * (attempt + 1));
              } else {
                console.warn('Failed to load image after retries', meta.id);
                resolve();
              }
            };
            img.src = `assets/images/${meta.id}.png`;
          });
        const concurrency = 16;
        const workers = [];
        for (let w = 0; w < concurrency; w++) {
          workers.push((async () => {
            while (queue.length > 0) {
              const meta = queue.shift();
              await loadImageWithRetry(meta);
            }
          })());
        }
        await Promise.all(workers);

        const required = ['GameState', 'Renderer', 'MapEngine', 'ScriptVM', 'CombatEngine', 'SceneManager'];
        const missing = required.filter((name) => typeof window[name] !== 'function');
        if (missing.length > 0) {
          throw new Error(`部分脚本未加载成功 (${missing.join(', ')})，请刷新重试`);
        }

        this.data = { manifest, db, maps, sprs, scripts, images };
        this.state = new window.GameState(this.data);
        this.renderer = new window.Renderer(this.canvas, this.data);
        this.mapEngine = new window.MapEngine(this);
        this.vm = new window.ScriptVM(this);
        this.combat = new window.CombatEngine(this);
        this.scenes = new window.SceneManager(this);

        this.cacheHudElements();
        this.bindInputs();
        this.bindUiControls();
        this.syncFullscreenUi();
        this.setScale(this.scale);
        this.updateViewportLayout();

        const onFullscreenChange = () => {
          this.syncFullscreenUi();
          this.updateViewportLayout();
          setTimeout(() => this.updateViewportLayout(), 160);
        };
        document.addEventListener('fullscreenchange', onFullscreenChange);
        document.addEventListener('webkitfullscreenchange', onFullscreenChange);

        window.addEventListener('resize', () => this.updateViewportLayout());
        if (window.visualViewport) {
          window.visualViewport.addEventListener('resize', () => this.updateViewportLayout());
        }
        window.addEventListener('orientationchange', () => {
          setTimeout(() => this.updateViewportLayout(), 120);
          setTimeout(() => this.updateViewportLayout(), 350);
        });
        if (window.ResizeObserver && this.canvasStage) {
          this.resizeObs = new ResizeObserver(() => {
            if (this.renderer) this.renderer.syncDisplaySize();
          });
          this.resizeObs.observe(this.canvas);
        }

        if (this.statusEl) this.statusEl.style.display = 'none';
        this.scenes.changeScene(C.SCENE.TITLE);
        this.syncSkillButtons();
        this.syncQuickItemButtons();
        this.running = true;
        this.loop();
      } catch (err) {
        console.error(err);
        this.setStatus('加载失败: ' + err.message);
      }
    }

    setStatus(msg) {
      if (this.statusEl) this.statusEl.textContent = msg;
    }

    detectMobile() {
      const params = new URLSearchParams(window.location.search);
      if (params.get('mobile') === '1') return true;
      if (params.get('mobile') === '0') return false;
      const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent || '');
      const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      const smallViewport = Math.min(window.innerWidth, window.innerHeight) <= 900;
      return uaMobile || (coarse && smallViewport);
    }

    getOrientationKey() {
      return window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
    }

    readCookieValue(name) {
      const prefix = `${name}=`;
      const parts = document.cookie ? document.cookie.split(';') : [];
      for (const raw of parts) {
        const s = raw.trim();
        if (s.startsWith(prefix)) return s.slice(prefix.length);
      }
      return null;
    }

    parseVpadPos(obj) {
      if (!obj || typeof obj !== 'object') return null;
      const rx = Number(obj.rx);
      const ry = Number(obj.ry);
      if (!Number.isFinite(rx) || !Number.isFinite(ry)) return null;
      return {
        rx: Math.max(0, Math.min(1, rx)),
        ry: Math.max(0, Math.min(1, ry)),
      };
    }

    loadVpadLayouts() {
      const out = {
        portrait: { left: null, right: null },
        landscape: { left: null, right: null },
      };
      for (const orient of ['portrait', 'landscape']) {
        const raw = this.readCookieValue(VPAD_COOKIES[orient]);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(decodeURIComponent(raw));
          if (parsed && typeof parsed === 'object') {
            out[orient].left = this.parseVpadPos(parsed.left);
            out[orient].right = this.parseVpadPos(parsed.right);
          }
        } catch (_) {
          // ignore malformed cookie
        }
      }
      return out;
    }

    saveVpadLayout(orient) {
      const name = VPAD_COOKIES[orient];
      if (!name) return;
      const data = this.vpadLayouts[orient];
      if (!data || (!data.left && !data.right)) {
        document.cookie = `${name}=; max-age=0; path=/; SameSite=Lax`;
        return;
      }
      const roundPos = (p) => (p ? { rx: Math.round(p.rx * 10000) / 10000, ry: Math.round(p.ry * 10000) / 10000 } : null);
      const payload = { left: roundPos(data.left), right: roundPos(data.right) };
      document.cookie = `${name}=${encodeURIComponent(JSON.stringify(payload))}; max-age=31536000; path=/; SameSite=Lax`;
    }

    getVpadDragBounds(wing) {
      const vh = Math.floor(window.visualViewport ? window.visualViewport.height : window.innerHeight);
      const topbar = document.querySelector('.topbar');
      const topH = topbar ? Math.ceil(topbar.getBoundingClientRect().height) : 0;
      const rect = wing.getBoundingClientRect();
      const w = wing.offsetWidth || rect.width;
      const h = wing.offsetHeight || rect.height;
      const minY = topH + 2;
      return {
        minX: 0,
        maxX: Math.max(0, window.innerWidth - w),
        minY,
        maxY: Math.max(minY, vh - h),
      };
    }

    posToNormalized(left, top, bounds) {
      const spanY = Math.max(0, bounds.maxY - bounds.minY);
      return {
        rx: bounds.maxX > 0 ? Math.max(0, Math.min(1, left / bounds.maxX)) : 0,
        ry: spanY > 0 ? Math.max(0, Math.min(1, (top - bounds.minY) / spanY)) : 0,
      };
    }

    applyVpadPositions(orient) {
      const wings = [
        { key: 'left', el: document.getElementById('vpadLeft') },
        { key: 'right', el: document.getElementById('vpadRight') },
      ];
      const layout = this.vpadLayouts[orient] || { left: null, right: null };
      for (const { key, el } of wings) {
        if (!el) continue;
        const pos = layout[key];
        if (!this.isMobile || !pos) {
          el.classList.remove('vpad-floating');
          el.style.left = '';
          el.style.top = '';
          continue;
        }
        el.classList.add('vpad-floating');
        const bounds = this.getVpadDragBounds(el);
        const spanY = Math.max(0, bounds.maxY - bounds.minY);
        el.style.left = `${Math.round(pos.rx * bounds.maxX)}px`;
        el.style.top = `${Math.round(bounds.minY + pos.ry * spanY)}px`;
      }
    }

    setLayoutEditMode(enabled) {
      if (!this.isMobile) enabled = false;
      if (enabled && this.state && !this.state.showVPad) {
        this.state.showVPad = true;
        this.syncVPadVisibility();
      }
      this.layoutEditMode = enabled;
      this.stopRepeat();
      document.body.classList.toggle('vpad-editing', enabled);
      const editBtn = document.getElementById('btnEditLayout');
      if (editBtn) {
        editBtn.textContent = enabled ? '完成排布' : '排布';
        editBtn.classList.toggle('active', enabled);
      }
      const resetBtn = document.getElementById('btnResetLayout');
      if (resetBtn) {
        resetBtn.classList.toggle('hidden', !enabled);
      }
      this.applyVpadPositions(this.getOrientationKey());
      if (enabled && this.state) {
        this.state.addToast('拖动虚拟键盘可自由摆放，支持与画面重叠');
      }
    }

    resetVpadLayout() {
      const orient = this.getOrientationKey();
      this.vpadLayouts[orient] = { left: null, right: null };
      this.saveVpadLayout(orient);
      this.updateViewportLayout();
      if (this.state) this.state.addToast('已重置当前方向虚拟键盘位置');
    }

    bindVpadDragging() {
      const wings = [
        { key: 'left', el: document.getElementById('vpadLeft') },
        { key: 'right', el: document.getElementById('vpadRight') },
      ];
      for (const { key, el } of wings) {
        if (!el) continue;
        // Strict touch/click priority: never let events leak through to #gameCanvas when overlapping
        el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
        el.addEventListener('click', (e) => e.stopPropagation());
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
        });

        let drag = null;
        el.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          if (!this.layoutEditMode || !this.isMobile) return;
          e.preventDefault();

          const orient = this.getOrientationKey();
          const layout = this.vpadLayouts[orient];
          if (!layout.left || !layout.right) {
            // Snapshot both wings at their exact current positions before entering floating overlap mode
            const snapshots = wings
              .filter((w) => w.el && !w.el.classList.contains('hidden'))
              .map((w) => ({ key: w.key, el: w.el, rect: w.el.getBoundingClientRect() }));
            for (const snap of snapshots) {
              if (!layout[snap.key]) {
                snap.el.classList.add('vpad-floating');
                const bounds = this.getVpadDragBounds(snap.el);
                const x = Math.max(bounds.minX, Math.min(bounds.maxX, snap.rect.left));
                const y = Math.max(bounds.minY, Math.min(bounds.maxY, snap.rect.top));
                snap.el.style.left = `${Math.round(x)}px`;
                snap.el.style.top = `${Math.round(y)}px`;
                layout[snap.key] = this.posToNormalized(x, y, bounds);
              }
            }
            this.saveVpadLayout(orient);
            this.updateViewportLayout();
          }

          const curRect = el.getBoundingClientRect();
          drag = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            origLeft: parseFloat(el.style.left) || curRect.left,
            origTop: parseFloat(el.style.top) || curRect.top,
          };
          try {
            el.setPointerCapture(e.pointerId);
          } catch (_) {
            // ignore if capture unsupported
          }
        });

        el.addEventListener('pointermove', (e) => {
          if (!drag || e.pointerId !== drag.pointerId) return;
          e.preventDefault();
          e.stopPropagation();
          const bounds = this.getVpadDragBounds(el);
          const nx = Math.max(bounds.minX, Math.min(bounds.maxX, drag.origLeft + (e.clientX - drag.startX)));
          const ny = Math.max(bounds.minY, Math.min(bounds.maxY, drag.origTop + (e.clientY - drag.startY)));
          el.style.left = `${Math.round(nx)}px`;
          el.style.top = `${Math.round(ny)}px`;
        });

        const endDrag = (e) => {
          if (!drag || e.pointerId !== drag.pointerId) return;
          e.stopPropagation();
          try {
            el.releasePointerCapture(e.pointerId);
          } catch (_) {
            // ignore
          }
          const bounds = this.getVpadDragBounds(el);
          const left = Math.max(bounds.minX, Math.min(bounds.maxX, parseFloat(el.style.left) || 0));
          const top = Math.max(bounds.minY, Math.min(bounds.maxY, parseFloat(el.style.top) || bounds.minY));
          el.style.left = `${Math.round(left)}px`;
          el.style.top = `${Math.round(top)}px`;
          const orient = this.getOrientationKey();
          this.vpadLayouts[orient][key] = this.posToNormalized(left, top, bounds);
          this.saveVpadLayout(orient);
          drag = null;
        };

        el.addEventListener('pointerup', endDrag);
        el.addEventListener('pointercancel', endDrag);
      }
    }

    updateViewportLayout() {
      const mobile = this.detectMobile();
      this.isMobile = mobile;
      const root = document.documentElement;
      const body = document.body;
      root.classList.toggle('is-mobile', mobile);
      body.classList.toggle('is-mobile', mobile);

      if (mobile) {
        const vh = Math.floor(window.visualViewport ? window.visualViewport.height : window.innerHeight);
        root.style.setProperty('--app-h', `${vh}px`);
        const orient = this.getOrientationKey();
        const landscape = orient === 'landscape';
        body.classList.toggle('orientation-landscape', landscape);
        body.classList.toggle('orientation-portrait', !landscape);
        if (!this.mobileInitialized) {
          this.mobileInitialized = true;
          this.state.showVPad = true;
        }
        this.syncVPadVisibility();
        this.applyVpadPositions(orient);

        // Force a layout pass so available space reflects non-floating wings without collapsing landscape auto column
        if (this.canvasStage) {
          let availW;
          let availH;
          if (landscape) {
            const playArea = document.getElementById('playArea');
            const topbar = document.querySelector('.topbar');
            const leftWing = document.getElementById('vpadLeft');
            const rightWing = document.getElementById('vpadRight');
            const playRect = playArea ? playArea.getBoundingClientRect() : this.canvasStage.getBoundingClientRect();
            const topH = topbar ? topbar.getBoundingClientRect().height : 0;
            const leftDocked = leftWing && !leftWing.classList.contains('hidden') && !leftWing.classList.contains('vpad-floating');
            const rightDocked = rightWing && !rightWing.classList.contains('hidden') && !rightWing.classList.contains('vpad-floating');
            const leftW = leftDocked ? leftWing.getBoundingClientRect().width : 0;
            const rightW = rightDocked ? rightWing.getBoundingClientRect().width : 0;
            availW = Math.max(120, playRect.width - leftW - rightW - 24);
            availH = Math.max(120, Math.min(playRect.height, vh - topH) - 10);
          } else {
            this.canvas.style.width = '1px';
            this.canvas.style.height = '1px';
            const stageRect = this.canvasStage.getBoundingClientRect();
            availW = Math.max(120, stageRect.width - 4);
            availH = Math.max(160, stageRect.height - 6);
          }
          const hudTopH = this.hudEls && this.hudEls.top && !this.hudEls.top.classList.contains('hidden')
            ? this.hudEls.top.offsetHeight
            : 0;
          const hudBottomH = this.hudEls && this.hudEls.bottom && !this.hudEls.bottom.classList.contains('hidden')
            ? this.hudEls.bottom.offsetHeight
            : 0;
          const hudOverhead = hudTopH + hudBottomH + 4;
          const fitScale = Math.min(availW / C.SCREEN_W, Math.max(80, availH - hudOverhead) / C.SCREEN_H);
          const w = Math.floor(C.SCREEN_W * fitScale);
          const h = Math.floor(C.SCREEN_H * fitScale);
          this.canvas.style.maxWidth = 'none';
          this.canvas.style.width = `${w}px`;
          this.canvas.style.height = `${h}px`;
          this.syncFrameWidth(w);
        }
        this.applyVpadPositions(orient);
      } else {
        if (this.layoutEditMode) this.setLayoutEditMode(false);
        this.applyVpadPositions(this.getOrientationKey());
        root.style.removeProperty('--app-h');
        body.classList.remove('orientation-landscape', 'orientation-portrait');
        this.syncVPadVisibility();
        if (this.isFullscreen()) {
          const topbar = document.querySelector('.topbar');
          const leftWing = document.getElementById('vpadLeft');
          const topH = topbar ? topbar.getBoundingClientRect().height : 0;
          const vpadH = leftWing && !leftWing.classList.contains('hidden') ? leftWing.getBoundingClientRect().height + 12 : 0;
          const hudTopH = this.hudEls && this.hudEls.top && !this.hudEls.top.classList.contains('hidden')
            ? this.hudEls.top.offsetHeight
            : 0;
          const hudBottomH = this.hudEls && this.hudEls.bottom && !this.hudEls.bottom.classList.contains('hidden')
            ? this.hudEls.bottom.offsetHeight
            : 0;
          const availW = Math.max(240, window.innerWidth - 24);
          const availH = Math.max(160, window.innerHeight - topH - vpadH - hudTopH - hudBottomH - 32);
          const fitScale = Math.min(availW / C.SCREEN_W, availH / C.SCREEN_H);
          const w = Math.floor(C.SCREEN_W * fitScale);
          const h = Math.floor(C.SCREEN_H * fitScale);
          this.canvas.style.maxWidth = 'none';
          this.canvas.style.width = `${w}px`;
          this.canvas.style.height = `${h}px`;
          this.syncFrameWidth(w);
        } else {
          this.applyDesktopScale();
        }
      }

      if (this.renderer) this.renderer.syncDisplaySize();
    }

    isFullscreen() {
      return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    }

    syncFullscreenUi() {
      const active = this.isFullscreen();
      document.documentElement.classList.toggle('is-fullscreen', active);
      document.body.classList.toggle('is-fullscreen', active);
      const btn = document.getElementById('btnFullscreen');
      if (btn) {
        btn.textContent = active ? '退出全屏' : '全屏';
      }
    }

    async toggleFullscreen() {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (!req) {
        if (this.state) this.state.addToast('当前浏览器不支持网页全屏');
        return;
      }
      try {
        if (this.isFullscreen()) {
          if (exit) await exit.call(document);
        } else if (el.requestFullscreen) {
          try {
            await el.requestFullscreen({ navigationUI: 'hide' });
          } catch (_) {
            await el.requestFullscreen();
          }
        } else {
          await req.call(el);
        }
      } catch (_) {
        if (this.state) this.state.addToast('无法切换全屏');
      }
    }

    applyDesktopScale() {
      const s = this.scale;
      if (s === 'fit') {
        this.canvas.style.width = '100%';
        this.canvas.style.height = 'auto';
        this.canvas.style.maxWidth = '540px';
        this.syncFrameWidth('fit');
      } else {
        const w = C.SCREEN_W * s;
        this.canvas.style.maxWidth = 'none';
        this.canvas.style.width = `${w}px`;
        this.canvas.style.height = `${C.SCREEN_H * s}px`;
        this.syncFrameWidth(w);
      }
    }

    setScale(s) {
      this.scale = s;
      if (!this.isMobile) {
        this.applyDesktopScale();
      }
      if (this.renderer) this.renderer.syncDisplaySize();
    }


    loadQuickItems() {
      try {
        const raw = localStorage.getItem('shenmu_quick_items_v1');
        if (!raw) return [null, null, null];
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return [null, null, null];
        return [0, 1, 2].map((i) => (Number.isInteger(arr[i]) && arr[i] > 0 ? arr[i] : null));
      } catch (e) {
        return [null, null, null];
      }
    }

    saveQuickItems() {
      try {
        localStorage.setItem('shenmu_quick_items_v1', JSON.stringify(this.quickItems));
      } catch (e) {}
    }

    getQuickItemLabel(item) {
      if (!item) return '';
      const map = {
        1: '草药',
        2: '太虚',
        3: '还阳',
        4: '画饼',
        5: '馒头',
        6: '聚元',
        7: '大力',
        8: '太极',
        9: '招魂',
        10: '神力',
        11: '烈焰',
        13: '古灯',
        14: '幸运',
        15: '色子',
        16: '傀儡',
        17: '鬼画',
        18: '小药',
        19: '大药',
        20: '低传',
        21: '中传',
        22: '高传',
        25: '雪传',
        70: '救急',
      };
      if (map[item.id]) return map[item.id];
      return String(item.name || '').slice(0, 2);
    }

    isUsableQuickItem(item) {
      if (!item || item.id <= 0) return false;
      if (item.flags === 7 || item.flags === 11) return false;
      const specialIds = new Set([11, 13, 15, 18, 19, 20, 21, 22, 25, 70]);
      return item.scriptId > 0 || specialIds.has(item.id);
    }

    bindQuickItemButtons() {
      this.qitemBtns = Array.from(document.querySelectorAll('.vactions .qitem-btn'));
      this.qitemBtns.forEach((btn) => {
        const slot = Number(btn.dataset.qslot);
        let timer = null;
        let longPressed = false;
        let activePointerId = null;

        const clearHold = () => {
          if (timer !== null) {
            clearTimeout(timer);
            timer = null;
          }
        };

        btn.addEventListener('contextmenu', (e) => e.preventDefault());
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          btn.blur();
          activePointerId = e.pointerId;
          longPressed = false;
          clearHold();
          timer = setTimeout(() => {
            timer = null;
            longPressed = true;
            if (navigator.vibrate) {
              try { navigator.vibrate(15); } catch (_) {}
            }
            this.openQuickItemPicker(slot);
          }, 450);
        });
        btn.addEventListener('pointerup', (e) => {
          e.stopPropagation();
          if (activePointerId !== null && e.pointerId !== activePointerId) return;
          activePointerId = null;
          const wasHold = longPressed;
          clearHold();
          if (wasHold) return;
          const itemId = this.quickItems[slot];
          if (!itemId) {
            this.openQuickItemPicker(slot);
            return;
          }
          if (this.state && this.state.getItemQty(itemId) > 0) {
            this.useQuickItem(slot);
          }
        });
        btn.addEventListener('pointerleave', () => {
          activePointerId = null;
          clearHold();
        });
        btn.addEventListener('pointercancel', () => {
          activePointerId = null;
          clearHold();
        });
      });

      const picker = document.getElementById('qitemPicker');
      const closeBtn = document.getElementById('qitemPickerClose');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => this.closeQuickItemPicker());
      }
      if (picker) {
        picker.addEventListener('click', (e) => {
          if (e.target === picker) this.closeQuickItemPicker();
        });
      }
    }

    syncQuickItemButtons() {
      if (!this.state || !this.qitemBtns.length) return;
      const parts = [];
      for (let i = 0; i < this.qitemBtns.length; i++) {
        const itemId = this.quickItems[i];
        const qty = itemId ? this.state.getItemQty(itemId) : 0;
        parts.push(`${itemId || 0}:${qty}`);
      }
      const sig = parts.join('|');
      if (sig === this._qitemSig) return;
      this._qitemSig = sig;

      for (let i = 0; i < this.qitemBtns.length; i++) {
        const btn = this.qitemBtns[i];
        const itemId = this.quickItems[i];
        if (!itemId) {
          btn.innerHTML = '';
          btn.classList.add('is-empty');
          btn.classList.remove('is-unavailable');
          btn.setAttribute('aria-label', `快捷物品${i + 1}（未绑定，点击选择）`);
          btn.removeAttribute('title');
          continue;
        }
        const item = this.state.getDbItem(itemId);
        const qty = this.state.getItemQty(itemId);
        const label = this.getQuickItemLabel(item);
        btn.classList.remove('is-empty');
        btn.classList.toggle('is-unavailable', qty <= 0);
        btn.innerHTML = `<span class="qi-name">${label}</span><span class="qi-qty">${qty}</span>`;
        const fullName = item ? item.name : `#${itemId}`;
        btn.setAttribute('aria-label', `${fullName}（剩余${qty}，长按更换）`);
        btn.title = `${fullName}（剩余 ${qty}，长按更换）`;
      }
    }

    useQuickItem(slot) {
      const st = this.state;
      if (!st || !this.combat || !this.vm) return;
      if (this.vm.isBusy() || st.showMinimap) return;
      if (st.scene !== C.SCENE.TOWN && st.scene !== C.SCENE.MAZE && st.scene !== C.SCENE.TREASURE) return;
      const itemId = this.quickItems[slot];
      if (!itemId || st.getItemQty(itemId) <= 0) return;
      const item = st.getDbItem(itemId);
      if (!item) return;

      if (this.scenes && this.scenes.cancelAutoPath) {
        this.scenes.cancelAutoPath();
      }
      if (st.scene === C.SCENE.MAZE && (itemId === 11 || itemId === 15 || itemId === 18 || itemId === 19)) {
        this.scenes.aimMode = true;
        this.scenes.aimDir = st.player.dir & 7;
        this.scenes.pendingThrownItem = itemId;
        st.addToast(`瞄准投掷 ${item.name}（方向键转向，确定投掷）`);
        this.audio.playSfx('select');
        return;
      }
      if (this.scenes) {
        this.scenes.aimMode = false;
        this.scenes.pendingThrownItem = 0;
      }
      const ok = this.combat.useItem(itemId);
      if (ok) this.audio.playSfx('select');
      this._qitemSig = '';
      this.syncQuickItemButtons();
    }

    openQuickItemPicker(slot) {
      if (!this.state) return;
      const picker = document.getElementById('qitemPicker');
      const titleEl = document.getElementById('qitemPickerTitle');
      const listEl = document.getElementById('qitemPickerList');
      if (!picker || !listEl) return;

      this.activeQitemSlot = slot;
      if (titleEl) titleEl.textContent = `设置快捷物品 ${slot + 1}`;
      listEl.innerHTML = '';

      const dbRows = (this.state.data && this.state.data.db && this.state.data.db.dbitem && this.state.data.db.dbitem.data) || [];
      const usableEntries = dbRows
        .map((row) => this.state.getDbItem(row[0]))
        .filter((item) => this.isUsableQuickItem(item))
        .map((item) => ({ item, entry: { id: item.id, qty: this.state.getItemQty(item.id) } }))
        .sort((a, b) => (b.entry.qty > 0 ? 1 : 0) - (a.entry.qty > 0 ? 1 : 0) || a.item.id - b.item.id);

      if (!usableEntries.length) {
        const empty = document.createElement('div');
        empty.className = 'qitem-picker-empty';
        empty.textContent = '背包中暂无可使用的物品';
        listEl.appendChild(empty);
      } else {
        for (const { entry, item } of usableEntries) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = entry.qty > 0 ? 'qitem-picker-item' : 'qitem-picker-item is-zero';
          const shortLabel = this.getQuickItemLabel(item);
          b.innerHTML = `<span>${item.name}</span><span class="qitem-picker-meta"><span class="qitem-picker-badge">${shortLabel}</span><span>x${entry.qty}</span></span>`;
          b.addEventListener('click', () => {
            this.quickItems[slot] = item.id;
            this.saveQuickItems();
            this._qitemSig = '';
            this.syncQuickItemButtons();
            this.closeQuickItemPicker();
            if (this.audio) this.audio.playSfx('select');
          });
          listEl.appendChild(b);
        }
      }

      if (this.quickItems[slot]) {
        const clr = document.createElement('button');
        clr.type = 'button';
        clr.className = 'qitem-picker-clear';
        clr.textContent = '清除该快捷按键';
        clr.addEventListener('click', () => {
          this.quickItems[slot] = null;
          this.saveQuickItems();
          this._qitemSig = '';
          this.syncQuickItemButtons();
          this.closeQuickItemPicker();
        });
        listEl.appendChild(clr);
      }

      picker.classList.remove('hidden');
    }

    closeQuickItemPicker() {
      const picker = document.getElementById('qitemPicker');
      if (picker) picker.classList.add('hidden');
      this.activeQitemSlot = -1;
    }

    syncSkillButtons() {
      if (!this.state || !this.combat || !this.vm || !this.skillBtns.length) return;
      const st = this.state;
      const inMaze = st.scene === C.SCENE.MAZE && !this.vm.isBusy() && !st.showMinimap;
      const states = [];
      let key = inMaze ? 'M' : 'O';
      for (let i = 0; i < this.skillBtns.length; i++) {
        const btn = this.skillBtns[i];
        const idx = Number(btn.dataset.skillIdx);
        const sk = st.skills[idx];
        const learned = Boolean(sk && sk.level > 0);
        const cost = learned ? this.combat.getSkillHpCost(idx, sk.level) : 0;
        const enoughHp = learned && st.player.stats[C.STAT.HP] > cost;
        const usable = inMaze && learned && enoughHp;
        states.push({ btn, idx, learned, cost, enoughHp, usable });
        key += `|${usable ? 1 : 0}${learned ? 1 : 0}${enoughHp ? 1 : 0}:${cost}`;
      }
      if (key === this.lastSkillStateKey) return;
      this.lastSkillStateKey = key;

      for (const s of states) {
        s.btn.classList.toggle('is-unavailable', !s.usable);
        s.btn.setAttribute('aria-disabled', String(!s.usable));
        const info = st.getDbSkill(s.idx);
        const name = info ? info.name : `技能${s.idx + 1}`;
        const reason = !s.learned
          ? '（未习得）'
          : !inMaze
          ? '（仅迷宫可用）'
          : !s.enoughHp
          ? '（生命不足）'
          : `（耗HP:${s.cost}）`;
        s.btn.title = `${s.idx + 1}: ${name}${reason}`;
      }
    }

    syncVPadVisibility() {
      const left = document.getElementById('vpadLeft');
      const right = document.getElementById('vpadRight');
      const show = this.state && this.state.showVPad;
      if (left) left.classList.toggle('hidden', !show);
      if (right) right.classList.toggle('hidden', !show);
    }

    clientToLogical(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const cx = ((clientX - rect.left) / rect.width) * C.SCREEN_W;
      const cy = ((clientY - rect.top) / rect.height) * C.SCREEN_H;
      return [cx, cy];
    }

    unlockSampleSave() {
      if (this.sampleSaveUnlocked) return;
      this.sampleSaveUnlocked = true;
      const btn = document.getElementById('btnSampleSave');
      if (btn) btn.classList.remove('hidden');
      this.audio.playSfx('chest');
      if (this.state) this.state.addToast('已解锁「载入示例存档」');
      if (this.isMobile) this.updateViewportLayout();
    }

    async loadSampleSave() {
      try {
        const res = await fetch('assets/sample_save.bin');
        if (!res.ok) throw new Error('未找到示例存档');
        const buf = await res.arrayBuffer();
        this.state.importBinarySave(buf);
        this.state.addToast(`已载入示例存档: LV.${this.state.player.stats[C.STAT.LEVEL]}`);
        this.scenes.resumeLoadedGame();
      } catch (e) {
        alert('载入示例存档失败: ' + e.message);
      }
    }

    stopRepeat() {
      if (this.repeatTimer) {
        clearTimeout(this.repeatTimer);
        this.repeatTimer = null;
      }
      if (this.repeatInterval) {
        clearInterval(this.repeatInterval);
        this.repeatInterval = null;
      }
      document.querySelectorAll('.vpad-wing button.active').forEach((b) => b.classList.remove('active'));
    }

    bindInputs() {
      window.addEventListener('keydown', (e) => {
        if (this.activeQitemSlot >= 0) {
          if (e.code === 'Escape') {
            e.preventDefault();
            this.closeQuickItemPicker();
          }
          return;
        }
        if (!this.scenes) return;
        const map = {
          ArrowUp: 'up', KeyW: 'up', Numpad8: 'up',
          ArrowDown: 'down', KeyS: 'down', Numpad2: 'down',
          ArrowLeft: 'left', KeyA: 'left', Numpad4: 'left',
          ArrowRight: 'right', KeyD: 'right', Numpad6: 'right',
          Numpad7: 'nw', KeyQ: 'nw',
          Numpad9: 'ne', KeyE: 'ne',
          Numpad1: 'sw', KeyZ: 'sw',
          Numpad3: 'se', KeyC: 'se',
          Enter: 'ok', Space: 'ok', Numpad5: 'ok',
          Escape: 'cancel', Backspace: 'cancel', KeyX: 'cancel',
          Tab: 'map', KeyM: 'map',
          Digit1: 'skill1', Digit2: 'skill2', Digit3: 'skill3',
          Digit4: 'skill4', Digit5: 'skill5', Digit6: 'skill6',
        };
        const act = map[e.code];
        if (act) {
          e.preventDefault();
          this.scenes.handleAction(act);
        }
      });

      // Mouse hover -> menu highlight (吸附高亮) & world tile hover
      this.canvas.addEventListener('pointermove', (e) => {
        if (!this.scenes || e.pointerType === 'touch') return;
        const [cx, cy] = this.clientToLogical(e.clientX, e.clientY);
        const cursor = this.scenes.handlePointerMove(cx, cy);
        this.canvas.style.cursor = cursor;
      });

      this.canvas.addEventListener('pointerleave', () => {
        if (!this.scenes) return;
        this.scenes.handlePointerLeave();
        this.canvas.style.cursor = 'default';
      });

      // Touch two-finger tap -> open/close menu (equivalent to right-click / Cancel)
      let twoFingerActive = false;
      let twoFingerStartTime = 0;
      let twoFingerStartPts = [];
      let twoFingerMoved = false;
      let twoFingerInvalid = false;
      let suppressClickUntil = 0;

      // Left-click -> UI hit-region or auto-pathfind (suppressed right after two-finger gesture)
      this.canvas.addEventListener('click', (e) => {
        if (!this.scenes) return;
        if (performance.now() < suppressClickUntil) return;
        const [cx, cy] = this.clientToLogical(e.clientX, e.clientY);
        this.scenes.handlePointerClick(cx, cy);
      });

      this.canvas.addEventListener('touchstart', (e) => {
        const tt = e.targetTouches;
        if (tt.length === 2) {
          e.preventDefault();
          twoFingerActive = true;
          twoFingerMoved = false;
          twoFingerInvalid = false;
          twoFingerStartTime = performance.now();
          twoFingerStartPts = [
            { id: tt[0].identifier, x: tt[0].clientX, y: tt[0].clientY },
            { id: tt[1].identifier, x: tt[1].clientX, y: tt[1].clientY },
          ];
          suppressClickUntil = performance.now() + 500;
        } else if (tt.length > 2) {
          twoFingerInvalid = true;
          suppressClickUntil = performance.now() + 500;
        }
      }, { passive: false });

      this.canvas.addEventListener('touchmove', (e) => {
        if (!twoFingerActive) return;
        e.preventDefault();
        suppressClickUntil = performance.now() + 500;
        const tt = e.targetTouches;
        for (let i = 0; i < tt.length; i++) {
          const t = tt[i];
          const start = twoFingerStartPts.find((p) => p.id === t.identifier);
          if (start && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 28) {
            twoFingerMoved = true;
            break;
          }
        }
      }, { passive: false });

      this.canvas.addEventListener('touchend', (e) => {
        if (!twoFingerActive) return;
        e.preventDefault();
        suppressClickUntil = performance.now() + 500;
        if (e.targetTouches.length === 0) {
          const elapsed = performance.now() - twoFingerStartTime;
          const shouldCancel = !twoFingerInvalid && !twoFingerMoved && elapsed <= 450;
          twoFingerActive = false;
          twoFingerMoved = false;
          twoFingerInvalid = false;
          twoFingerStartPts = [];
          if (shouldCancel && this.scenes) {
            this.audio.unlock();
            this.scenes.handleAction('cancel');
          }
        }
      }, { passive: false });

      this.canvas.addEventListener('touchcancel', () => {
        if (twoFingerActive) {
          suppressClickUntil = performance.now() + 400;
        }
        twoFingerActive = false;
        twoFingerMoved = false;
        twoFingerInvalid = false;
        twoFingerStartPts = [];
      });

      // Right-click -> open/close menu (same as Escape / Cancel)
      this.canvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!this.scenes) return;
        this.audio.unlock();
        this.scenes.handleAction('cancel');
      });

      // Mouse wheel -> scroll item menus
      this.canvas.addEventListener('wheel', (e) => {
        if (!this.scenes) return;
        this.scenes.handleWheel(e.deltaY);
      }, { passive: true });

      // Virtual keypad buttons with hold-to-repeat on directional buttons
      this.bindVpadDragging();
      this.skillBtns = Array.from(document.querySelectorAll('.vactions .skill-btn'));
      this.bindQuickItemButtons();
      const dirActions = new Set(['up', 'down', 'left', 'right', 'nw', 'ne', 'sw', 'se']);
      document.querySelectorAll('.vpad-wing [data-action]').forEach((btn) => {
        const action = btn.dataset.action;
        if (dirActions.has(action)) {
          btn.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            btn.blur();
            this.stopRepeat();
            btn.classList.add('active');
            if (this.scenes) this.scenes.handleAction(action);
            this.repeatTimer = setTimeout(() => {
              this.repeatInterval = setInterval(() => {
                if (this.scenes) this.scenes.handleAction(action);
              }, 115);
            }, 240);
          });
          btn.addEventListener('pointerup', () => this.stopRepeat());
          btn.addEventListener('pointercancel', () => this.stopRepeat());
          btn.addEventListener('pointerleave', () => this.stopRepeat());
        } else {
          btn.addEventListener('click', () => {
            btn.blur();
            if (this.scenes) this.scenes.handleAction(action);
          });
        }
      });
    }

    bindUiControls() {
      document.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => btn.blur());
      });

      document.querySelectorAll('[data-scale]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.scale === 'fit' ? 'fit' : Number(btn.dataset.scale);
          this.setScale(val);
        });
      });

      const muteBtn = document.getElementById('btnMute');
      if (muteBtn) {
        muteBtn.addEventListener('click', () => {
          this.state.soundEnabled = !this.state.soundEnabled;
          this.audio.setEnabled(this.state.soundEnabled);
          muteBtn.textContent = this.state.soundEnabled ? '🔊 静音' : '🔇 取消静音';
        });
      }

      const vpadBtn = document.getElementById('btnVPad');
      if (vpadBtn) {
        vpadBtn.addEventListener('click', () => {
          this.state.showVPad = !this.state.showVPad;
          this.syncVPadVisibility();
          this.updateViewportLayout();
        });
      }

      const fsBtn = document.getElementById('btnFullscreen');
      if (fsBtn) {
        fsBtn.addEventListener('click', () => {
          this.toggleFullscreen();
        });
      }

      const editLayoutBtn = document.getElementById('btnEditLayout');
      if (editLayoutBtn) {
        editLayoutBtn.addEventListener('click', () => {
          this.setLayoutEditMode(!this.layoutEditMode);
        });
      }

      const resetLayoutBtn = document.getElementById('btnResetLayout');
      if (resetLayoutBtn) {
        resetLayoutBtn.addEventListener('click', () => {
          this.resetVpadLayout();
        });
      }

      const saveBtn = document.getElementById('btnSave');
      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          if (!this.state.canSaveNow()) {
            this.state.addToast('当前画面无法保存');
          } else if (this.state.saveToLocalStorage()) {
            this.state.addToast(`游戏已保存 (${this.state.getCurrentAreaName()})`);
          } else {
            this.state.addToast('保存失败');
          }
        });
      }

      const exportBtn = document.getElementById('btnExportSave');
      if (exportBtn) {
        exportBtn.addEventListener('click', () => {
          const buf = this.state.exportBinarySave();
          const blob = new Blob([buf], { type: 'application/octet-stream' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 's';
          a.click();
          URL.revokeObjectURL(a.href);
        });
      }

      const importInput = document.getElementById('inputImportSave');
      const importBtn = document.getElementById('btnImportSave');
      if (importBtn && importInput) {
        importBtn.addEventListener('click', () => importInput.click());
        importInput.addEventListener('change', async () => {
          const file = importInput.files[0];
          if (!file) return;
          try {
            const buf = await file.arrayBuffer();
            this.state.importBinarySave(buf);
            this.state.addToast(`导入成功: LV.${this.state.player.stats[C.STAT.LEVEL]}`);
            this.scenes.resumeLoadedGame();
          } catch (err) {
            alert('导入存档失败: ' + err.message);
          } finally {
            importInput.value = '';
          }
        });
      }

      const sampleBtn = document.getElementById('btnSampleSave');
      if (sampleBtn) {
        sampleBtn.addEventListener('click', () => this.loadSampleSave());
      }
    }

    loop() {
      if (!this.running) return;
      this.scenes.update();
      this.syncGameHud();
      this.syncSkillButtons();
      this.syncQuickItemButtons();
      this.scenes.render(this.renderer);
      requestAnimationFrame(() => this.loop());
    }
  }

  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  }

  window.addEventListener('DOMContentLoaded', () => {
    const game = new ShenmuGame();
    window.__shenmu = game;
    game.boot();
  });
})();
