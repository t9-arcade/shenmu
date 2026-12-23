// 《神墓》 Web/HTML5 Port — SoundFont 2 (WindowsGM.sf2) Polyphonic MIDI Synthesizer + Web Audio SFX
(function (global) {
  'use strict';

  const MAX_VOICES = 64;

  function makeChannelState() {
    return {
      program: 0,
      bankMsb: 0,
      bankLsb: 0,
      vol: 100,
      expr: 127,
      pan: 64,
      reverb: 40,
      sustain: false,
      pitchBend: 0, // -1 .. +1
      pbRange: 2,   // semitones
      rpnMsb: 127,
      rpnLsb: 127,
      gainNode: null,
      panNode: null,
      reverbNode: null,
    };
  }

  class MidiPlayer {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.compressor = null;
      this.reverbConvolver = null;
      this.reverbMaster = null;
      this.enabled = true;
      this.volume = 0.72;

      this.sf2 = null;
      this.sf2Promise = null;

      this.cache = new Map(); // id -> parsed MIDI
      this.currentId = -1;
      this.looping = true;
      this.playing = false;
      this.timer = null;
      this.events = [];
      this.eventIdx = 0;
      this.startTime = 0;
      this.pausedAtOffset = null;
      this.duration = 0;
      this.loopStart = 0;
      this.loopEnd = 0;
      this.loopStartIdx = 0;
      this.loopEndIdx = 0;

      this.channels = Array.from({ length: 16 }, () => makeChannelState());
      this.voices = []; // active SF2 voices
      this.fallbackNodes = new Set();
    }

    async loadSoundFont(url = 'assets/sound/WindowsGM.sf2') {
      if (this.sf2) return this.sf2;
      if (this.sf2Promise) return this.sf2Promise;
      this.sf2Promise = (async () => {
        if (!global.SoundFont2) return null;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
        const buf = await res.arrayBuffer();
        this.sf2 = new global.SoundFont2(buf);
        return this.sf2;
      })().catch((err) => {
        console.warn('SoundFont load failed, falling back to basic synth:', err);
        this.sf2Promise = null;
        return null;
      });
      return this.sf2Promise;
    }

    _buildAudioGraph() {
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.enabled ? this.volume : 0;

      if (ctx.createDynamicsCompressor) {
        this.compressor = ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -10;
        this.compressor.knee.value = 12;
        this.compressor.ratio.value = 4;
        this.compressor.attack.value = 0.004;
        this.compressor.release.value = 0.12;
        this.master.connect(this.compressor);
        this.compressor.connect(ctx.destination);
      } else {
        this.master.connect(ctx.destination);
      }

      // Procedural 1.2s stereo GS-style room reverb
      if (ctx.createConvolver) {
        const sr = ctx.sampleRate || 44100;
        const len = Math.floor(sr * 1.2);
        const ir = ctx.createBuffer(2, len, sr);
        for (let ch = 0; ch < 2; ch++) {
          const data = ir.getChannelData(ch);
          for (let i = 0; i < len; i++) {
            const t = i / len;
            const env = Math.pow(1 - t, 2.8);
            data[i] = (Math.random() * 2 - 1) * env * 0.6;
          }
        }
        this.reverbConvolver = ctx.createConvolver();
        this.reverbConvolver.buffer = ir;
        this.reverbMaster = ctx.createGain();
        this.reverbMaster.gain.value = 0.28;
        this.reverbConvolver.connect(this.reverbMaster);
        this.reverbMaster.connect(this.master);
      }

      for (let i = 0; i < 16; i++) {
        const ch = this.channels[i];
        ch.gainNode = ctx.createGain();
        ch.panNode = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        ch.reverbNode = this.reverbConvolver ? ctx.createGain() : null;

        if (ch.panNode) {
          ch.gainNode.connect(ch.panNode);
          ch.panNode.connect(this.master);
        } else {
          ch.gainNode.connect(this.master);
        }
        if (ch.reverbNode) {
          ch.gainNode.connect(ch.reverbNode);
          ch.reverbNode.connect(this.reverbConvolver);
        }
        this._applyChannelParams(i, ctx.currentTime);
      }
    }

    _applyChannelParams(chIdx, when) {
      const ch = this.channels[chIdx];
      if (!ch.gainNode || !this.ctx) return;
      const t = Math.max(this.ctx.currentTime, when || 0);
      const volNorm = Math.max(0, Math.min(1, ch.vol / 127));
      const exprNorm = Math.max(0, Math.min(1, ch.expr / 127));
      const gain = volNorm * volNorm * exprNorm * exprNorm * 0.85;
      try {
        ch.gainNode.gain.setTargetAtTime(gain, t, 0.008);
      } catch (_) {
        ch.gainNode.gain.value = gain;
      }
      if (ch.panNode) {
        const panVal = Math.max(-1, Math.min(1, (ch.pan - 64) / 63));
        try {
          ch.panNode.pan.setTargetAtTime(panVal, t, 0.008);
        } catch (_) {
          ch.panNode.pan.value = panVal;
        }
      }
      if (ch.reverbNode) {
        const rev = Math.max(0, Math.min(1, ch.reverb / 127));
        try {
          ch.reverbNode.gain.setTargetAtTime(rev, t, 0.01);
        } catch (_) {
          ch.reverbNode.gain.value = rev;
        }
      }
    }

    _resetChannels(when) {
      for (let i = 0; i < 16; i++) {
        const ch = this.channels[i];
        ch.program = 0;
        ch.bankMsb = 0;
        ch.bankLsb = 0;
        ch.vol = 100;
        ch.expr = 127;
        ch.pan = 64;
        ch.reverb = 40;
        ch.sustain = false;
        ch.pitchBend = 0;
        ch.pbRange = 2;
        ch.rpnMsb = 127;
        ch.rpnLsb = 127;
        this._applyChannelParams(i, when);
      }
    }

    unlock() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this._buildAudioGraph();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.03);
      }
      if (!this.enabled) {
        this._silenceAll();
      }
    }

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      if (this.master && this.ctx && this.enabled) {
        this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
      }
    }

    async loadMidi(id) {
      if (this.cache.has(id)) return this.cache.get(id);
      const res = await fetch(`assets/sound/${id}.mid`);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      const opts = id === 0 ? { loopStartTick: 240, loopEndTick: 27600 } : undefined;
      const parsed = this.parseMidi(buf, opts);
      this.cache.set(id, parsed);
      return parsed;
    }

    parseMidi(arrayBuffer, opts = {}) {
      const dv = new DataView(arrayBuffer);
      const bytes = new Uint8Array(arrayBuffer);
      const readStr = (pos, n) => String.fromCharCode(...bytes.slice(pos, pos + n));
      if (bytes.length < 14 || readStr(0, 4) !== 'MThd') {
        return { events: [], duration: 0, loopStart: 0, loopEnd: 0, loopStartIdx: 0, loopEndIdx: 0 };
      }
      const hdrLen = dv.getUint32(4, false);
      const numTracks = dv.getUint16(10, false);
      const division = dv.getUint16(12, false);
      const ticksPerBeat = (division & 0x8000) ? 480 : (division || 480);

      let pos = 8 + hdrLen;
      const rawEvents = [];
      let order = 0;

      const readVLQ = (p, end) => {
        let val = 0;
        while (p < end) {
          const b = bytes[p++];
          val = (val << 7) | (b & 0x7f);
          if (!(b & 0x80)) break;
        }
        return [val, p];
      };

      for (let t = 0; t < numTracks && pos + 8 <= bytes.length; t++) {
        const tag = readStr(pos, 4);
        const trkLen = dv.getUint32(pos + 4, false);
        pos += 8;
        const end = Math.min(bytes.length, pos + trkLen);
        if (tag !== 'MTrk') {
          pos = end;
          continue;
        }
        let p = pos;
        let tick = 0;
        let runningStatus = 0;
        while (p < end) {
          let dt;
          [dt, p] = readVLQ(p, end);
          tick += dt;
          if (p >= end) break;
          let status = bytes[p];
          if (status & 0x80) {
            p++;
            if (status < 0xf0) runningStatus = status;
          } else {
            status = runningStatus;
          }
          const type = status & 0xf0;
          const ch = status & 0x0f;
          if (type === 0x90 || type === 0x80) {
            const note = bytes[p++];
            const vel = bytes[p++];
            rawEvents.push({
              tick,
              order: order++,
              kind: (type === 0x90 && vel > 0) ? 'on' : 'off',
              ch,
              note,
              vel,
            });
          } else if (type === 0xc0) {
            const prog = bytes[p++];
            rawEvents.push({ tick, order: order++, kind: 'prog', ch, prog });
          } else if (type === 0xb0) {
            const cc = bytes[p++];
            const val = bytes[p++];
            rawEvents.push({ tick, order: order++, kind: 'cc', ch, cc, val });
          } else if (type === 0xe0) {
            const lsb = bytes[p++];
            const msb = bytes[p++];
            const bend14 = ((msb << 7) | lsb) - 8192;
            rawEvents.push({ tick, order: order++, kind: 'pb', ch, val: bend14 / 8192 });
          } else if (type === 0xa0) {
            p += 2;
          } else if (type === 0xd0) {
            p += 1;
          } else if (status === 0xff) {
            const metaType = bytes[p++];
            let len;
            [len, p] = readVLQ(p, end);
            if (metaType === 0x51 && len === 3 && p + 3 <= end) {
              const uspb = (bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2];
              rawEvents.push({ tick, order: order++, kind: 'tempo', uspb });
            } else if (metaType === 0x06 && len > 0 && p + len <= end) {
              const marker = readStr(p, len).trim().toLowerCase();
              if (marker === 'loopstart') {
                rawEvents.push({ tick, order: order++, kind: 'loopStart' });
              } else if (marker === 'loopend') {
                rawEvents.push({ tick, order: order++, kind: 'loopEnd' });
              }
            }
            p += len;
          } else if (status === 0xf0 || status === 0xf7) {
            let len;
            [len, p] = readVLQ(p, end);
            p += len;
          } else {
            break;
          }
        }
        pos = end;
      }

      if (opts && typeof opts.loopStartTick === 'number') {
        rawEvents.push({ tick: opts.loopStartTick, order: -2, kind: 'loopStartOverride' });
      }
      if (opts && typeof opts.loopEndTick === 'number') {
        rawEvents.push({ tick: opts.loopEndTick, order: -1, kind: 'loopEndOverride' });
      }
      rawEvents.sort((a, b) => a.tick - b.tick || a.order - b.order);

      let uspb = 500000;
      let lastTick = 0;
      let curTime = 0;
      let loopStart = null;
      let loopEnd = null;
      let loopStartIdx = 0;
      let loopEndIdx = null;
      const timed = [];
      for (const ev of rawEvents) {
        const dt = ev.tick - lastTick;
        if (dt > 0) {
          curTime += (dt * uspb) / 1000000 / ticksPerBeat;
          lastTick = ev.tick;
        }
        if (ev.kind === 'tempo') {
          uspb = ev.uspb || 500000;
        } else if (ev.kind === 'loopStartOverride') {
          loopStart = curTime;
          loopStartIdx = timed.length;
        } else if (ev.kind === 'loopEndOverride') {
          loopEnd = curTime;
          loopEndIdx = timed.length;
        } else if (ev.kind === 'loopStart') {
          if (loopStart === null) {
            loopStart = curTime;
            loopStartIdx = timed.length;
          }
        } else if (ev.kind === 'loopEnd') {
          if (loopEnd === null) {
            loopEnd = curTime;
            loopEndIdx = timed.length;
          }
        } else {
          timed.push({ ...ev, time: curTime });
        }
      }
      const hasLoop = loopStart !== null && loopEnd !== null && loopEnd > loopStart;
      return {
        events: timed,
        duration: curTime + 0.6,
        loopStart: hasLoop ? loopStart : 0,
        loopEnd: hasLoop ? loopEnd : curTime,
        loopStartIdx: hasLoop ? loopStartIdx : 0,
        loopEndIdx: hasLoop && loopEndIdx !== null ? loopEndIdx : timed.length,
      };
    }

    async play(id, loop = true) {
      if (id < 0) {
        this.stop();
        return;
      }
      if (this.currentId === id && this.playing && this.looping === loop) return;
      this.stop();
      this.currentId = id;
      this.looping = loop;

      const parsed = await this.loadMidi(id);
      if (!parsed || !parsed.events.length || this.currentId !== id) return;
      // Ensure SF2 finishes loading if preload is already in flight
      if (!this.sf2 && this.sf2Promise) {
        await this.sf2Promise;
        if (this.currentId !== id) return;
      }

      this.events = parsed.events;
      this.duration = parsed.duration;
      this.loopStart = parsed.loopStart || 0;
      this.loopEnd = parsed.loopEnd > this.loopStart ? parsed.loopEnd : parsed.duration;
      this.loopStartIdx = parsed.loopStartIdx || 0;
      this.loopEndIdx = parsed.loopEndIdx != null ? parsed.loopEndIdx : parsed.events.length;
      this.eventIdx = 0;
      this.pausedAtOffset = 0;
      this.playing = true;
      this.unlock();
      if (this.ctx) {
        this._resetChannels(this.ctx.currentTime);
        this.startTime = this.ctx.currentTime + 0.05;
      } else {
        this.startTime = performance.now() / 1000;
      }
      this.timer = setInterval(() => this._schedule(), 30);
    }

    stop() {
      this.playing = false;
      this.currentId = -1;
      this.pausedAtOffset = null;
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      this._silenceAll();
    }

    _silenceAll() {
      for (const v of this.voices) {
        this._killVoiceImmediate(v);
      }
      this.voices = [];
      for (const n of this.fallbackNodes) {
        try { n.stop(); } catch (_) {}
      }
      this.fallbackNodes.clear();
    }

    _killVoiceImmediate(v) {
      if (v.dead) return;
      v.dead = true;
      try {
        if (this.ctx && v.env) {
          const now = this.ctx.currentTime;
          v.env.gain.cancelScheduledValues(now);
          v.env.gain.setValueAtTime(Math.max(0.0001, v.env.gain.value || 0.0001), now);
          v.env.gain.linearRampToValueAtTime(0.0001, now + 0.015);
        }
        v.src.stop(this.ctx ? this.ctx.currentTime + 0.02 : 0);
        if (v.lfo) v.lfo.stop(this.ctx ? this.ctx.currentTime + 0.02 : 0);
      } catch (_) {
        try { v.src.stop(); } catch (__) {}
        if (v.lfo) { try { v.lfo.stop(); } catch (__) {} }
      }
    }

    _releaseAllActiveVoices(when) {
      for (const v of this.voices) {
        if (!v.dead && !v.released) {
          v.sustained = false;
          if (this._releaseVoice) this._releaseVoice(v, when);
        }
      }
    }

    _schedule() {
      if (!this.playing || !this.ctx) return;
      if (this.ctx.state !== 'running') {
        // Hold timeline at current position while browser keeps AudioContext suspended
        this.startTime = this.ctx.currentTime + 0.05;
        return;
      }

      const now = this.ctx.currentTime;
      const limitIdx = this.looping ? this.loopEndIdx : this.events.length;
      if (!this.enabled) {
        let wraps = 0;
        while (wraps < 4) {
          while (this.eventIdx < limitIdx && this.startTime + this.events[this.eventIdx].time <= now + 0.1) {
            this.eventIdx++;
          }
          if (this.looping && this.loopEnd > this.loopStart && this.eventIdx >= limitIdx && this.startTime + this.loopEnd <= now + 0.1) {
            const loopAt = this.startTime + this.loopEnd;
            this.startTime = loopAt - this.loopStart;
            this.eventIdx = this.loopStartIdx;
            wraps++;
            continue;
          }
          break;
        }
        if (!this.looping && this.eventIdx >= this.events.length && now >= this.startTime + this.duration) {
          this.stop();
        }
        return;
      }

      const lookahead = 0.16;
      let wraps = 0;
      while (wraps < 4) {
        while (this.eventIdx < limitIdx && this.startTime + this.events[this.eventIdx].time <= now + lookahead) {
          const ev = this.events[this.eventIdx++];
          const when = Math.max(now, this.startTime + ev.time);
          if (ev.kind === 'prog') {
            this.channels[ev.ch].program = ev.prog;
          } else if (ev.kind === 'cc') {
            this._handleCC(ev.ch, ev.cc, ev.val, when);
          } else if (ev.kind === 'pb') {
            this._handlePitchBend(ev.ch, ev.val, when);
          } else if (ev.kind === 'on') {
            this._noteOn(ev.ch, ev.note, ev.vel, when);
          } else if (ev.kind === 'off') {
            this._noteOff(ev.ch, ev.note, when);
          }
        }
        if (this.looping && this.loopEnd > this.loopStart && this.eventIdx >= limitIdx && this.startTime + this.loopEnd <= now + lookahead) {
          const loopAt = Math.max(now, this.startTime + this.loopEnd);
          this._releaseAllActiveVoices(loopAt);
          this.startTime = loopAt - this.loopStart;
          this.eventIdx = this.loopStartIdx;
          wraps++;
          continue;
        }
        break;
      }

      if (!this.looping && this.eventIdx >= this.events.length && now >= this.startTime + this.duration) {
        this.stop();
      }
    }

    _handleCC(chIdx, cc, val, when) {
      const ch = this.channels[chIdx];
      if (cc === 0) ch.bankMsb = val;
      else if (cc === 32) ch.bankLsb = val;
      else if (cc === 7) {
        ch.vol = val;
        this._applyChannelParams(chIdx, when);
      } else if (cc === 10) {
        ch.pan = val;
        this._applyChannelParams(chIdx, when);
      } else if (cc === 11) {
        ch.expr = val;
        this._applyChannelParams(chIdx, when);
      } else if (cc === 91) {
        ch.reverb = val;
        this._applyChannelParams(chIdx, when);
      } else if (cc === 64) {
        const down = val >= 64;
        if (ch.sustain && !down) {
          for (const v of this.voices) {
            if (!v.dead && v.ch === chIdx && v.sustained && !v.released) {
              v.sustained = false;
              this._releaseVoice(v, when);
            }
          }
        }
        ch.sustain = down;
      } else if (cc === 100) {
        ch.rpnLsb = val;
      } else if (cc === 101) {
        ch.rpnMsb = val;
      } else if (cc === 6) {
        if (ch.rpnMsb === 0 && ch.rpnLsb === 0) {
          ch.pbRange = Math.max(1, Math.min(24, val));
        }
      } else if (cc === 120) {
        // All Sound Off
        for (const v of this.voices) {
          if (!v.dead && v.ch === chIdx) this._killVoiceImmediate(v);
        }
        this.voices = this.voices.filter((v) => !v.dead);
      } else if (cc === 123) {
        // All Notes Off
        for (const v of this.voices) {
          if (!v.dead && v.ch === chIdx && !v.released) this._releaseVoice(v, when);
        }
      } else if (cc === 121) {
        // Reset All Controllers
        ch.expr = 127;
        ch.sustain = false;
        ch.pitchBend = 0;
        ch.rpnMsb = 127;
        ch.rpnLsb = 127;
        this._applyChannelParams(chIdx, when);
        for (const v of this.voices) {
          if (!v.dead && v.ch === chIdx) {
            const rate = this._computePlaybackRate(v.baseSemitones, 0);
            try { v.src.playbackRate.setValueAtTime(rate, when); } catch (_) {}
          }
        }
      }
    }

    _handlePitchBend(chIdx, bendNorm, when) {
      const ch = this.channels[chIdx];
      ch.pitchBend = bendNorm;
      const bendSemitones = ch.pitchBend * ch.pbRange;
      for (const v of this.voices) {
        if (!v.dead && v.ch === chIdx) {
          const rate = this._computePlaybackRate(v.baseSemitones, bendSemitones);
          try {
            v.src.playbackRate.setValueAtTime(rate, when);
          } catch (_) {}
        }
      }
    }

    _computePlaybackRate(baseSemitones, bendSemitones) {
      const r = Math.pow(2, (baseSemitones + bendSemitones) / 12);
      return Math.max(0.0625, Math.min(16, r));
    }

    _noteOn(chIdx, note, vel, when) {
      if (!this.sf2) {
        this._playFallbackNote(chIdx, note, vel, when);
        return;
      }
      const ch = this.channels[chIdx];
      if (!ch.gainNode) return;

      const bank = chIdx === 9 ? 128 : ch.bankMsb;
      const matches = this.sf2.findZones(bank, ch.program, note, vel);
      if (!matches.length) return;

      for (const m of matches) {
        const z = m.zone;
        // Exclusive class choke (e.g., hi-hat open/closed)
        if (z.exclusiveClass > 0) {
          for (const v of this.voices) {
            if (!v.dead && v.ch === chIdx && v.exclusiveClass === z.exclusiveClass) {
              this._killVoiceImmediate(v);
            }
          }
        }

        // Voice limit with stealing
        if (this.voices.length >= MAX_VOICES) {
          let victimIdx = this.voices.findIndex((v) => v.dead);
          if (victimIdx === -1) victimIdx = this.voices.findIndex((v) => v.released);
          if (victimIdx === -1) victimIdx = 0;
          const victim = this.voices.splice(victimIdx, 1)[0];
          this._killVoiceImmediate(victim);
        }

        const bufInfo = this.sf2.getAudioBuffer(this.ctx, z.sampleId, z);
        if (!bufInfo) continue;

        const src = this.ctx.createBufferSource();
        src.buffer = bufInfo.buffer;

        const shouldLoop = (z.sampleMode === 1 || z.sampleMode === 3) && bufInfo.validLoop;
        if (shouldLoop) {
          src.loop = true;
          src.loopStart = bufInfo.loopStart;
          src.loopEnd = bufInfo.loopEnd;
        }

        const rootKey = z.overridingRootKey >= 0 ? z.overridingRootKey : bufInfo.originalPitch;
        const scale = z.scaleTuning / 100;
        const baseSemitones =
          (note - rootKey) * scale +
          m.coarseTune +
          (m.fineTune + bufInfo.pitchCorrection) / 100;
        const rate = this._computePlaybackRate(baseSemitones, ch.pitchBend * ch.pbRange);
        src.playbackRate.setValueAtTime(rate, when);

        let lfo = null;
        if (Math.abs(z.vibLfoToPitch) >= 2 && chIdx !== 9) {
          lfo = this.ctx.createOscillator();
          const lfoGain = this.ctx.createGain();
          lfo.frequency.setValueAtTime(z.vibFreqHz, when);
          lfoGain.gain.setValueAtTime(0, when);
          lfoGain.gain.setValueAtTime(z.vibLfoToPitch, when + Math.max(0.02, z.delayVibLFO));
          lfo.connect(lfoGain);
          lfoGain.connect(src.detune);
          lfo.start(when);
        }

        // SF2 velocity curve (concave ~ x^1.8) * zone attenuation
        const velGain = Math.pow(Math.max(1, vel) / 127, 1.8);
        const peakGain = Math.max(0.0005, Math.min(1.0, velGain * m.attenuationGain));
        const sustainLevel = Math.max(0.0001, peakGain * z.sustainGain);

        const tDelay = when + z.delayVolEnv;
        const tAttackEnd = tDelay + z.attackVolEnv;
        const tHoldEnd = tAttackEnd + z.holdVolEnv;
        // Keynum-to-decay adjustment (higher notes decay faster when positive)
        const decayScale = Math.pow(2, ((60 - note) * z.keynumToVolEnvDecay) / 1200);
        const effectiveDecay = z.decayVolEnv > 0
          ? Math.max(0.005, z.decayVolEnv * decayScale * Math.max(0.15, z.sustainCb / 1000))
          : 0;
        const tDecayEnd = tHoldEnd + effectiveDecay;

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, when);
        if (z.delayVolEnv > 0.001) {
          env.gain.setValueAtTime(0.0001, tDelay);
        }
        env.gain.linearRampToValueAtTime(peakGain, tAttackEnd);
        if (z.holdVolEnv > 0.001) {
          env.gain.setValueAtTime(peakGain, tHoldEnd);
        }
        if (effectiveDecay > 0.001 && sustainLevel < peakGain) {
          env.gain.exponentialRampToValueAtTime(sustainLevel, tDecayEnd);
        }

        let lastNode = env;
        if (Math.abs(m.pan) > 0.02 && this.ctx.createStereoPanner) {
          const vp = this.ctx.createStereoPanner();
          vp.pan.setValueAtTime(m.pan, when);
          env.connect(vp);
          lastNode = vp;
        }
        src.connect(env);
        lastNode.connect(ch.gainNode);

        const voice = {
          ch: chIdx,
          note,
          src,
          env,
          lfo,
          sampleMode: z.sampleMode,
          exclusiveClass: z.exclusiveClass,
          baseSemitones,
          peakGain,
          sustainLevel,
          releaseSec: z.releaseVolEnv,
          tStart: when,
          tDelay,
          tAttackEnd,
          tHoldEnd,
          tDecayEnd,
          sustained: false,
          released: false,
          dead: false,
        };
        this.voices.push(voice);

        src.onended = () => {
          voice.dead = true;
          if (voice.lfo) {
            try { voice.lfo.stop(); } catch (_) {}
          }
          const idx = this.voices.indexOf(voice);
          if (idx >= 0) this.voices.splice(idx, 1);
        };

        try {
          src.start(tDelay);
          if (!shouldLoop) {
            const natDur = bufInfo.buffer.duration / rate;
            src.stop(tDelay + natDur + 0.05);
          }
        } catch (_) {
          voice.dead = true;
        }
      }
    }

    _evalVoiceGainAt(v, t) {
      if (t <= v.tDelay) return 0.0001;
      if (t < v.tAttackEnd) {
        const frac = (t - v.tDelay) / Math.max(0.0005, v.tAttackEnd - v.tDelay);
        return Math.max(0.0001, 0.0001 + (v.peakGain - 0.0001) * frac);
      }
      if (t < v.tHoldEnd) return v.peakGain;
      if (t < v.tDecayEnd && v.tDecayEnd > v.tHoldEnd) {
        const frac = (t - v.tHoldEnd) / (v.tDecayEnd - v.tHoldEnd);
        return Math.max(0.0001, v.peakGain * Math.pow(v.sustainLevel / Math.max(0.0001, v.peakGain), frac));
      }
      return Math.max(0.0001, v.sustainLevel);
    }

    _noteOff(chIdx, note, when) {
      const ch = this.channels[chIdx];
      for (const v of this.voices) {
        if (!v.dead && !v.released && v.ch === chIdx && v.note === note) {
          if (ch.sustain) {
            v.sustained = true;
          } else {
            this._releaseVoice(v, when);
          }
        }
      }
    }

    _releaseVoice(v, when) {
      if (v.dead || v.released || !this.ctx) return;
      v.released = true;
      const t = Math.max(this.ctx.currentTime, when);
      const curGain = this._evalVoiceGainAt(v, t);
      const rel = Math.max(0.015, Math.min(3.5, v.releaseSec));
      try {
        if (v.sampleMode === 3) {
          v.src.loop = false;
        }
        v.env.gain.cancelScheduledValues(t);
        v.env.gain.setValueAtTime(Math.max(0.0001, curGain), t);
        v.env.gain.exponentialRampToValueAtTime(0.0001, t + rel);
        v.src.stop(t + rel + 0.04);
        if (v.lfo) v.lfo.stop(t + rel + 0.04);
      } catch (_) {
        this._killVoiceImmediate(v);
      }
    }

    // Minimal oscillator fallback if SoundFont2 failed to load
    _playFallbackNote(ch, note, vel, when) {
      if (!this.ctx || !this.master) return;
      const chVol = this.channels[ch].vol / 127;
      const gainVal = Math.min(0.22, (vel / 127) * chVol * 0.16);
      if (gainVal <= 0.002) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = ch === 9 ? 'sine' : 'triangle';
      const freq = ch === 9 ? (note <= 36 ? 120 : 320) : 440 * Math.pow(2, (note - 69) / 12);
      osc.frequency.setValueAtTime(freq, when);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(gainVal, when + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.35);
      osc.connect(g);
      g.connect(this.master);
      osc.start(when);
      osc.stop(when + 0.37);
      this.fallbackNodes.add(osc);
      osc.onended = () => this.fallbackNodes.delete(osc);
    }

    // Subtle SFX helpers for combat / UI
    playSfx(kind) {
      if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      if (kind === 'hit') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(65, now + 0.09);
        g.gain.setValueAtTime(0.18, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
      } else if (kind === 'step') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(90, now + 0.03);
        g.gain.setValueAtTime(0.04, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
      } else if (kind === 'select') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.05);
        g.gain.setValueAtTime(0.09, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      } else if (kind === 'chest') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(523, now);
        osc.frequency.setValueAtTime(659, now + 0.06);
        osc.frequency.setValueAtTime(784, now + 0.12);
        g.gain.setValueAtTime(0.12, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      } else {
        return;
      }
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.26);
    }
  }

  global.MidiPlayer = MidiPlayer;
})(window);
