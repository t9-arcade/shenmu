// 《神墓》 Web/HTML5 Port — Pure-JS SoundFont 2 (RIFF sfbk) Parser
(function (global) {
  'use strict';

  function readAscii(bytes, offset, len) {
    let s = '';
    const end = Math.min(bytes.length, offset + len);
    for (let i = offset; i < end; i++) {
      const c = bytes[i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function tcToSec(tc) {
    if (tc === undefined || tc === null || tc <= -32768) return 0;
    return Math.pow(2, tc / 1200);
  }

  class SoundFont2 {
    constructor(arrayBuffer) {
      const bytes = new Uint8Array(arrayBuffer);
      const dv = new DataView(arrayBuffer);
      if (bytes.length < 12 || readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'sfbk') {
        throw new Error('Invalid SoundFont 2 file (missing RIFF/sfbk header)');
      }

      let smplBytes = null;
      const pdta = {};

      let pos = 12;
      while (pos + 8 <= bytes.length) {
        const cid = readAscii(bytes, pos, 4);
        const csz = dv.getUint32(pos + 4, true);
        if (cid === 'LIST' && pos + 12 <= bytes.length) {
          const ltype = readAscii(bytes, pos + 8, 4);
          let sp = pos + 12;
          const send = Math.min(bytes.length, pos + 8 + csz);
          while (sp + 8 <= send) {
            const scid = readAscii(bytes, sp, 4);
            const scsz = dv.getUint32(sp + 4, true);
            const dataStart = sp + 8;
            const dataEnd = Math.min(bytes.length, dataStart + scsz);
            if (ltype === 'sdta' && scid === 'smpl') {
              smplBytes = { buffer: arrayBuffer, offset: dataStart, length: dataEnd - dataStart };
            } else if (ltype === 'pdta') {
              pdta[scid] = { offset: dataStart, length: dataEnd - dataStart };
            }
            sp += 8 + scsz + (scsz & 1);
          }
        }
        pos += 8 + csz + (csz & 1);
      }

      if (!smplBytes || !pdta.phdr || !pdta.pbag || !pdta.pgen || !pdta.inst || !pdta.ibag || !pdta.igen || !pdta.shdr) {
        throw new Error('Incomplete SoundFont 2 structure (missing required chunks)');
      }

      // Copy into an aligned Int16Array so odd offsets never throw RangeError
      const sampleCount = Math.floor(smplBytes.length / 2);
      const rawSlice = smplBytes.buffer.slice(smplBytes.offset, smplBytes.offset + sampleCount * 2);
      this.samples = new Int16Array(rawSlice);

      this.sampleHeaders = this._parseShdr(dv, bytes, pdta.shdr);
      this.instruments = this._parseInstruments(dv, bytes, pdta.inst, pdta.ibag, pdta.igen);
      this.presets = this._parsePresets(dv, bytes, pdta.phdr, pdta.pbag, pdta.pgen);
      this.bufferCache = new Map(); // sampleId -> { buffer, sampleRate }
    }

    _parseShdr(dv, bytes, chunk) {
      const recSize = 46;
      const count = Math.floor(chunk.length / recSize);
      const out = [];
      for (let i = 0; i < count - 1; i++) {
        const o = chunk.offset + i * recSize;
        const name = readAscii(bytes, o, 20);
        const start = dv.getUint32(o + 20, true);
        const end = dv.getUint32(o + 24, true);
        const startLoop = dv.getUint32(o + 28, true);
        const endLoop = dv.getUint32(o + 32, true);
        const sampleRate = dv.getUint32(o + 36, true) || 22050;
        const originalPitch = dv.getUint8(o + 40);
        const pitchCorrection = dv.getInt8(o + 41);
        const sampleLink = dv.getUint16(o + 42, true);
        const sampleType = dv.getUint16(o + 44, true);
        out.push({
          name,
          start,
          end,
          startLoop,
          endLoop,
          sampleRate,
          originalPitch: originalPitch > 127 ? 60 : originalPitch,
          pitchCorrection,
          sampleLink,
          sampleType,
        });
      }
      return out;
    }

    _readBagZones(dv, bagChunk, genChunk, b0, b1) {
      const bagCount = Math.floor(bagChunk.length / 4);
      const genCount = Math.floor(genChunk.length / 4);
      const zones = [];
      for (let bi = b0; bi < b1 && bi + 1 < bagCount; bi++) {
        const g0 = dv.getUint16(bagChunk.offset + bi * 4, true);
        const g1 = dv.getUint16(bagChunk.offset + (bi + 1) * 4, true);
        const gens = {};
        for (let gi = g0; gi < g1 && gi < genCount; gi++) {
          const op = dv.getUint16(genChunk.offset + gi * 4, true);
          const raw = dv.getInt16(genChunk.offset + gi * 4 + 2, true);
          gens[op] = raw;
        }
        zones.push(gens);
      }
      return zones;
    }

    _parseInstruments(dv, bytes, instChunk, ibagChunk, igenChunk) {
      const recSize = 22;
      const count = Math.floor(instChunk.length / recSize);
      const out = [];
      for (let i = 0; i < count - 1; i++) {
        const o = instChunk.offset + i * recSize;
        const name = readAscii(bytes, o, 20);
        const b0 = dv.getUint16(o + 20, true);
        const b1 = dv.getUint16(o + recSize + 20, true);
        const rawZones = this._readBagZones(dv, ibagChunk, igenChunk, b0, b1);
        let globalGens = {};
        const zones = [];
        for (let zi = 0; zi < rawZones.length; zi++) {
          const z = rawZones[zi];
          if (z[53] === undefined) {
            if (zi === 0) globalGens = z;
            continue;
          }
          const merged = Object.assign({}, globalGens, z);
          zones.push(this._compileInstZone(merged));
        }
        out.push({ name, zones });
      }
      return out;
    }

    _compileInstZone(g) {
      const kr = g[43];
      const vr = g[44];
      const keyLo = kr !== undefined ? (kr & 0xff) : 0;
      const keyHi = kr !== undefined ? ((kr >> 8) & 0xff) : 127;
      const velLo = vr !== undefined ? (vr & 0xff) : 0;
      const velHi = vr !== undefined ? ((vr >> 8) & 0xff) : 127;

      const startOff = (g[0] || 0) + (g[4] || 0) * 32768;
      const endOff = (g[1] || 0) + (g[12] || 0) * 32768;
      const startLoopOff = (g[2] || 0) + (g[45] || 0) * 32768;
      const endLoopOff = (g[3] || 0) + (g[50] || 0) * 32768;

      const rawAtt = g[48] !== undefined ? Math.max(0, g[48]) : 0;
      // SF2 spec uses 0.4 dB/step attenuation factor in practice on Windows/FluidSynth conversions
      const attenuationGain = Math.pow(10, -(rawAtt * 0.04) / 20);
      const rawPan = g[17] !== undefined ? g[17] : 0;
      const pan = Math.max(-1, Math.min(1, rawPan / 500));

      const sustainCb = g[37] !== undefined ? Math.max(0, Math.min(1000, g[37])) : 0;
      const sustainGain = Math.max(0.0001, Math.pow(10, -sustainCb / 200));

      const rawVibFreq = g[24] !== undefined ? g[24] : 0;
      const vibFreqHz = 8.176 * Math.pow(2, rawVibFreq / 1200);

      const rawReverb = g[16] !== undefined ? g[16] : 0;
      const reverbSend = Math.max(0, Math.min(1, rawReverb / 1000));

      return {
        keyLo,
        keyHi,
        velLo,
        velHi,
        sampleId: g[53],
        sampleMode: g[54] !== undefined ? (g[54] & 3) : 0,
        overridingRootKey: g[58] !== undefined ? g[58] : -1,
        coarseTune: g[51] !== undefined ? g[51] : 0,
        fineTune: g[52] !== undefined ? g[52] : 0,
        scaleTuning: g[56] !== undefined ? g[56] : 100,
        attenuationGain,
        rawAtt,
        pan,
        delayVolEnv: tcToSec(g[33]),
        attackVolEnv: Math.max(0.001, tcToSec(g[34])),
        holdVolEnv: tcToSec(g[35]),
        decayVolEnv: g[36] !== undefined ? tcToSec(g[36]) : 0,
        sustainCb,
        sustainGain,
        releaseVolEnv: Math.max(0.008, g[38] !== undefined ? tcToSec(g[38]) : 0.06),
        keynumToVolEnvHold: g[39] || 0,
        keynumToVolEnvDecay: g[40] || 0,
        exclusiveClass: g[57] || 0,
        reverbSend,
        vibLfoToPitch: g[6] || 0,
        delayVibLFO: tcToSec(g[23]),
        vibFreqHz: Math.max(0.1, Math.min(20, vibFreqHz)),
        initFilterFc: g[8] !== undefined ? g[8] : 13500,
        startOff,
        endOff,
        startLoopOff,
        endLoopOff,
      };
    }

    _parsePresets(dv, bytes, phdrChunk, pbagChunk, pgenChunk) {
      const recSize = 38;
      const count = Math.floor(phdrChunk.length / recSize);
      const map = new Map();
      for (let i = 0; i < count - 1; i++) {
        const o = phdrChunk.offset + i * recSize;
        const name = readAscii(bytes, o, 20);
        const preset = dv.getUint16(o + 20, true);
        const bank = dv.getUint16(o + 22, true);
        const b0 = dv.getUint16(o + 24, true);
        const b1 = dv.getUint16(o + recSize + 24, true);
        const rawZones = this._readBagZones(dv, pbagChunk, pgenChunk, b0, b1);
        let globalGens = {};
        const pZones = [];
        for (let zi = 0; zi < rawZones.length; zi++) {
          const z = rawZones[zi];
          if (z[41] === undefined) {
            if (zi === 0) globalGens = z;
            continue;
          }
          const merged = Object.assign({}, globalGens, z);
          const instId = merged[41];
          const inst = this.instruments[instId];
          if (!inst) continue;
          const kr = merged[43];
          const vr = merged[44];
          pZones.push({
            keyLo: kr !== undefined ? (kr & 0xff) : 0,
            keyHi: kr !== undefined ? ((kr >> 8) & 0xff) : 127,
            velLo: vr !== undefined ? (vr & 0xff) : 0,
            velHi: vr !== undefined ? ((vr >> 8) & 0xff) : 127,
            instZones: inst.zones,
            coarseTune: merged[51] || 0,
            fineTune: merged[52] || 0,
            panAdd: merged[17] ? merged[17] / 500 : 0,
            attAdd: merged[48] || 0,
            reverbAdd: merged[16] ? merged[16] / 1000 : 0,
          });
        }
        map.set(`${bank}:${preset}`, { name, bank, preset, pZones });
      }
      return map;
    }

    findZones(bank, preset, note, velocity) {
      let p = this.presets.get(`${bank}:${preset}`);
      if (!p) {
        if (bank === 128) p = this.presets.get('128:0');
        else p = this.presets.get(`0:${preset}`) || this.presets.get('0:0');
      }
      if (!p) return [];
      const matches = [];
      for (const pz of p.pZones) {
        if (note < pz.keyLo || note > pz.keyHi || velocity < pz.velLo || velocity > pz.velHi) continue;
        for (const iz of pz.instZones) {
          if (note < iz.keyLo || note > iz.keyHi || velocity < iz.velLo || velocity > iz.velHi) continue;
          if (!this.sampleHeaders[iz.sampleId]) continue;
          matches.push({
            zone: iz,
            coarseTune: iz.coarseTune + pz.coarseTune,
            fineTune: iz.fineTune + pz.fineTune,
            pan: Math.max(-1, Math.min(1, iz.pan + pz.panAdd)),
            attenuationGain: pz.attAdd ? Math.pow(10, -((iz.rawAtt + pz.attAdd) * 0.04) / 20) : iz.attenuationGain,
            reverbSend: Math.max(0, Math.min(1, iz.reverbSend + pz.reverbAdd)),
          });
        }
      }
      return matches;
    }

    getAudioBuffer(ctx, sampleId, zone) {
      const sh = this.sampleHeaders[sampleId];
      if (!sh) return null;

      let cached = this.bufferCache.get(sampleId);
      const hasCustomOff = zone && (zone.startOff !== 0 || zone.endOff !== 0 || zone.startLoopOff !== 0 || zone.endLoopOff !== 0);

      const sStart = Math.max(0, Math.min(this.samples.length - 1, sh.start + (hasCustomOff ? zone.startOff : 0)));
      const sEnd = Math.max(sStart + 1, Math.min(this.samples.length, sh.end + (hasCustomOff ? zone.endOff : 0)));
      const sLen = sEnd - sStart;

      if (!cached || hasCustomOff) {
        const buffer = ctx.createBuffer(1, sLen, sh.sampleRate);
        const dst = buffer.getChannelData(0);
        const inv = 1 / 32768;
        for (let i = 0; i < sLen; i++) {
          dst[i] = this.samples[sStart + i] * inv;
        }
        const entry = { buffer, sampleRate: sh.sampleRate };
        if (!hasCustomOff) {
          this.bufferCache.set(sampleId, entry);
          cached = entry;
        } else {
          cached = entry;
        }
      }

      const rawLoopStart = sh.startLoop + (hasCustomOff ? zone.startLoopOff : 0) - sStart;
      const rawLoopEnd = sh.endLoop + (hasCustomOff ? zone.endLoopOff : 0) - sStart;
      const validLoop = rawLoopStart >= 0 && rawLoopEnd > rawLoopStart + 4 && rawLoopEnd <= sLen;

      return {
        buffer: cached.buffer,
        loopStart: validLoop ? rawLoopStart / sh.sampleRate : 0,
        loopEnd: validLoop ? rawLoopEnd / sh.sampleRate : 0,
        validLoop,
        sampleRate: sh.sampleRate,
        originalPitch: sh.originalPitch,
        pitchCorrection: sh.pitchCorrection,
      };
    }
  }

  global.SoundFont2 = SoundFont2;
})(window);
