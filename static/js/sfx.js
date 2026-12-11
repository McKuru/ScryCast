/* ==========================================================================
   DnD Spotlight — Minimalist Fantasy Web Audio SFX Motoru (Harici Dosyasız)
   OBS Browser Source içinde sıfır gecikmeyle ve sıfır dış bağımlılıkla çalışır.
   ========================================================================== */

(() => {
  "use strict";

  let ctx = null;
  let enabled = true;
  let masterVol = 0.65;

  function getCtx() {
    if (!enabled || masterVol <= 0.001) return null;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch (_) {
      return null;
    }
  }

  function tone(c, freq, startOffset, duration, type, gainPeak, endFreq = null) {
    const t0 = c.currentTime + startOffset;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    const peak = Math.max(0.0001, gainPeak * masterVol);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.025, duration * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  function noiseBurst(c, startOffset, duration, filterFreq, gainPeak) {
    const t0 = c.currentTime + startOffset;
    const bufSize = Math.max(1, Math.floor(c.sampleRate * duration));
    const buf = c.createBuffer(1, bufSize, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.35));
    }
    const src = c.createBufferSource();
    src.buffer = buf;

    const filter = c.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.Q.setValueAtTime(2.2, t0);

    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, gainPeak * masterVol), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(c.destination);
    src.start(t0);
  }

  const DnDSfx = {
    configure(isEnabled, volume) {
      if (typeof isEnabled === "boolean") enabled = isEnabled;
      if (typeof volume === "number" && !Number.isNaN(volume)) {
        masterVol = Math.max(0, Math.min(1, volume));
      }
    },

    // Zar yuvarlanma (tahta/taş tıklamaları)
    roll() {
      const c = getCtx();
      if (!c) return;
      const times = [0.0, 0.11, 0.23, 0.37, 0.53, 0.72];
      times.forEach((t, i) => {
        const pitch = 950 + i * 110 + (Math.random() * 140 - 70);
        noiseBurst(c, t, 0.055, pitch, 0.28 - i * 0.02);
        tone(c, 220 + i * 28, t, 0.045, "triangle", 0.09);
      });
    },

    // Affinity (+X / -X) merkeze birleşme sesi
    merge(isPositive = true) {
      const c = getCtx();
      if (!c) return;
      if (isPositive) {
        tone(c, 587.33, 0, 0.24, "sine", 0.18, 880);
        tone(c, 880, 0.07, 0.32, "triangle", 0.12);
      } else {
        tone(c, 360, 0, 0.26, "triangle", 0.18, 220);
      }
    },

    // NAT 20 — Altın zafer tınısı
    nat20() {
      const c = getCtx();
      if (!c) return;
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, idx) => {
        tone(c, f, idx * 0.055, 1.05 - idx * 0.08, "triangle", 0.18);
        tone(c, f * 2, idx * 0.055 + 0.02, 0.65, "sine", 0.06);
      });
    },

    // NAT 1 — Tok karanlık başarısızlık
    nat1() {
      const c = getCtx();
      if (!c) return;
      noiseBurst(c, 0, 0.14, 280, 0.32);
      tone(c, 155.56, 0, 0.45, "sawtooth", 0.14, 110);
      tone(c, 116.54, 0.16, 0.55, "triangle", 0.18, 82.41);
    },

    // Normal zar sonuç tınısı (low / mid / high)
    result(tier) {
      if (tier === "nat20") return this.nat20();
      if (tier === "nat1") return this.nat1();
      const c = getCtx();
      if (!c) return;
      if (tier === "high") {
        tone(c, 523.25, 0, 0.35, "triangle", 0.16);
        tone(c, 783.99, 0.07, 0.45, "sine", 0.14);
      } else if (tier === "mid") {
        tone(c, 440, 0, 0.26, "triangle", 0.13);
      } else {
        tone(c, 261.63, 0, 0.26, "triangle", 0.12, 220);
      }
    },

    // Hasar alma darbesi
    damage() {
      const c = getCtx();
      if (!c) return;
      noiseBurst(c, 0, 0.11, 420, 0.36);
      tone(c, 135, 0, 0.22, "sine", 0.32, 48);
      tone(c, 92, 0.02, 0.18, "triangle", 0.18, 42);
    },

    // İyileşme tınısı
    heal() {
      const c = getCtx();
      if (!c) return;
      [523.25, 659.25, 783.99].forEach((f, i) => {
        tone(c, f, i * 0.065, 0.48, "sine", 0.14);
      });
    },

    // Geçici Can (Temp HP) kalkan tınısı
    temp() {
      const c = getCtx();
      if (!c) return;
      tone(c, 698.46, 0, 0.38, "sine", 0.13, 880);
      tone(c, 1046.5, 0.06, 0.42, "triangle", 0.09);
    },

    // NPC sahneye çıkış fısıltısı
    npc() {
      const c = getCtx();
      if (!c) return;
      tone(c, 329.63, 0, 0.42, "sine", 0.1);
      tone(c, 493.88, 0.07, 0.48, "triangle", 0.08);
    },
  };

  window.DnDSfx = DnDSfx;
})();
