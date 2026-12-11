/* ==========================================================================
   Minimalist DnD Büyü Desenleri & Renge Duyarlı Arka Plan Motoru (SVG)
   Kamera pencerelerinin (kind === 'camera') içini %100 şeffaf oyarken,
   dış alanları aktif karakterin vurgu rengine (accent_color) göre canlı
   olarak renk değiştiren farklı büyü çemberleri ve rün desenleriyle doldurur.
   ========================================================================== */
window.DnDBackdrop = (() => {
  // Gerçek İskandinav / Kadim Rün Vektör Çizimleri (Font bağımsız, her ekranda keskin)
  const RUNE_PATHS = [
    "M -5,9 L -5,-9 L 5,-3 M -5,0 L 4,5",          // Fehu / Ansuz
    "M -5,9 L -5,-9 L 5,0 L -5,9",                  // Thurisaz
    "M -5,-9 L 5,9 M 5,-9 L -5,9",                  // Gebo
    "M -5,9 L -5,-9 L 5,-2 L -2,2 L 5,9",           // Raido
    "M 0,9 L 0,-9 M -6,-3 L 0,-9 L 6,-3",           // Tiwaz
    "M -5,9 L -5,-9 L 5,9 L 5,-9",                  // Hagalaz / Mannaz
    "M 0,-9 L 6,0 L 0,9 L -6,0 Z",                  // Ingwaz
    "M -5,-9 L 5,-2 L -5,4 L 5,9 M 0,-9 L 0,9",     // Othala / Sowilo
    "M 0,9 L 0,-9 M -6,-6 L 0,-1 L 6,-6",           // Algiz
    "M -5,-9 L -5,9 M -5,-9 L 4,-4 L -5,0 L 4,5 L -5,9", // Berkano
  ];

  function escapeAttr(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function hexToRgb(hex) {
    const c = String(hex || "").replace("#", "").trim();
    if (c.length === 6) {
      const r = parseInt(c.slice(0, 2), 16);
      const g = parseInt(c.slice(2, 4), 16);
      const b = parseInt(c.slice(4, 6), 16);
      if (!Number.isNaN(r)) return { r, g, b };
    }
    return { r: 200, g: 169, b: 106 };
  }

  // Karakterin rengiyle koyu obsidyen zemini hafifçe harmanlar (her karakterde atmosfer değişir)
  function tintedDark(accentHex, baseR, baseG, baseB, mix = 0.16) {
    const { r, g, b } = hexToRgb(accentHex);
    const nr = Math.round(baseR * (1 - mix) + r * mix);
    const ng = Math.round(baseG * (1 - mix) + g * mix);
    const nb = Math.round(baseB * (1 - mix) + b * mix);
    return `rgb(${nr}, ${ng}, ${nb})`;
  }

  function polarPoints(count, radius, offsetDeg = -90) {
    const pts = [];
    for (let i = 0; i < count; i++) {
      const rad = ((offsetDeg + (360 / count) * i) * Math.PI) / 180;
      pts.push(`${(Math.cos(rad) * radius).toFixed(1)},${(Math.sin(rad) * radius).toFixed(1)}`);
    }
    return pts.join(" ");
  }

  function buildRuneRing(radius, count, color, scale = 0.85) {
    let out = "";
    for (let i = 0; i < count; i++) {
      const deg = (360 / count) * i;
      const path = RUNE_PATHS[i % RUNE_PATHS.length];
      out += `<g transform="rotate(${deg.toFixed(1)}) translate(0, -${radius}) scale(${scale})">
        <path d="${path}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      </g>`;
    }
    return out;
  }

  // 1. YILDIZ HARİTASI & ASTROLAB
  function sigilAstrolabe(cx, cy, gold, accent) {
    return `
      <g transform="translate(${cx}, ${cy})">
        <circle cx="0" cy="0" r="275" fill="none" stroke="${accent}" stroke-width="1.1" stroke-dasharray="6 10" opacity="0.28" />
        <circle cx="0" cy="0" r="232" fill="none" stroke="${gold}" stroke-width="1.3" opacity="0.22" />
        <circle cx="0" cy="0" r="220" fill="none" stroke="${accent}" stroke-width="0.9" opacity="0.24" />
        <circle cx="0" cy="0" r="158" fill="none" stroke="${accent}" stroke-width="1.2" stroke-dasharray="3 7" opacity="0.34" />
        <circle cx="0" cy="0" r="92" fill="none" stroke="${gold}" stroke-width="1.1" opacity="0.24" />
        <rect x="-156" y="-156" width="312" height="312" fill="none" stroke="${accent}" stroke-width="1" transform="rotate(45)" opacity="0.24" />
        <rect x="-156" y="-156" width="312" height="312" fill="none" stroke="${gold}" stroke-width="0.8" opacity="0.14" />
        <polygon points="${polarPoints(6, 152)}" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.3" />
        <polygon points="${polarPoints(3, 102)}" fill="none" stroke="${gold}" stroke-width="1" opacity="0.22" />
        <line x1="-315" y1="0" x2="-94" y2="0" stroke="${accent}" stroke-width="1" opacity="0.22" />
        <line x1="94" y1="0" x2="315" y2="0" stroke="${accent}" stroke-width="1" opacity="0.22" />
        <line x1="0" y1="-315" x2="0" y2="-94" stroke="${accent}" stroke-width="1" opacity="0.22" />
        <line x1="0" y1="94" x2="0" y2="315" stroke="${accent}" stroke-width="1" opacity="0.22" />
        <circle cx="0" cy="-232" r="4" fill="${accent}" opacity="0.55" />
        <circle cx="0" cy="232" r="4" fill="${accent}" opacity="0.55" />
        <circle cx="-232" cy="0" r="4" fill="${accent}" opacity="0.55" />
        <circle cx="232" cy="0" r="4" fill="${accent}" opacity="0.55" />
      </g>
    `;
  }

  // 2. KADİM BÜYÜ ÇEMBERİ & RÜN MÜHRÜ (Transmutation / Arcane)
  function sigilSpellCircle(cx, cy, gold, accent) {
    let nodes = "";
    for (let i = 0; i < 6; i++) {
      const rad = ((i * 60 - 90) * Math.PI) / 180;
      const nx = (Math.cos(rad) * 188).toFixed(1);
      const ny = (Math.sin(rad) * 188).toFixed(1);
      nodes += `<circle cx="${nx}" cy="${ny}" r="16" fill="rgba(10,12,18,0.85)" stroke="${accent}" stroke-width="1.4" />
                <circle cx="${nx}" cy="${ny}" r="4" fill="${gold}" />`;
    }
    return `
      <g transform="translate(${cx}, ${cy})">
        <circle cx="0" cy="0" r="268" fill="none" stroke="${accent}" stroke-width="1.6" opacity="0.34" />
        <circle cx="0" cy="0" r="236" fill="none" stroke="${gold}" stroke-width="1" opacity="0.25" />
        <!-- 24 Kadim Rün Dizisi -->
        <g opacity="0.38">${buildRuneRing(252, 24, accent, 0.72)}</g>
        <circle cx="0" cy="0" r="188" fill="none" stroke="${accent}" stroke-width="1.4" opacity="0.32" />
        <!-- Çift Üçgen (Heksagram Büyü Mührü) -->
        <polygon points="${polarPoints(3, 188, -90)}" fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.36" />
        <polygon points="${polarPoints(3, 188, 90)}" fill="none" stroke="${gold}" stroke-width="1.3" opacity="0.28" />
        <polygon points="${polarPoints(6, 108, 0)}" fill="none" stroke="${accent}" stroke-width="1.1" stroke-dasharray="5 5" opacity="0.3" />
        <circle cx="0" cy="0" r="56" fill="none" stroke="${gold}" stroke-width="1.2" opacity="0.28" />
        <g opacity="0.4">${nodes}</g>
      </g>
    `;
  }

  // 3. ELDRITCH KAOS YILDIZI & HİLAL MÜHRÜ (Warlock / Shadow / Arcane)
  function sigilEldritch(cx, cy, gold, accent) {
    let spikes = "";
    for (let i = 0; i < 8; i++) {
      const deg = i * 45;
      spikes += `<g transform="rotate(${deg})">
        <polygon points="0,-265 16,-165 0,-190 -16,-165" fill="${accent}" opacity="0.24" />
        <line x1="0" y1="-265" x2="0" y2="265" stroke="${accent}" stroke-width="0.9" opacity="0.22" />
      </g>`;
    }
    return `
      <g transform="translate(${cx}, ${cy})">
        ${spikes}
        <!-- Sekiz Köşeli Eldritch Oktagram -->
        <rect x="-140" y="-140" width="280" height="280" fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.34" />
        <rect x="-140" y="-140" width="280" height="280" fill="none" stroke="${gold}" stroke-width="1.3" transform="rotate(45)" opacity="0.26" />
        <!-- Hilal Yayları -->
        <path d="M -90,-180 A 200,200 0 1,0 -90,180 A 165,165 0 1,1 -90,-180 Z" fill="${accent}" opacity="0.18" />
        <circle cx="0" cy="0" r="225" fill="none" stroke="${accent}" stroke-width="1.1" stroke-dasharray="12 8 2 8" opacity="0.32" />
        <circle cx="0" cy="0" r="78" fill="none" stroke="${accent}" stroke-width="1.6" opacity="0.38" />
        <polygon points="0,-48 14,-14 48,0 14,14 0,48 -14,14 -48,0 -14,-14" fill="none" stroke="${gold}" stroke-width="1.3" opacity="0.35" />
      </g>
    `;
  }

  // 4. EJDERHA PULLARI & ALEV MÜHRÜ (Draconic / Sorcerer)
  function sigilDraconic(cx, cy, gold, accent) {
    return `
      <g transform="translate(${cx}, ${cy})">
        <!-- Keskin Ejderha Kanadı / Mızrak Arması -->
        <polygon points="0,-280 85,-120 230,-160 135,0 230,160 85,120 0,280 -85,120 -230,160 -135,0 -230,-160 -85,-120"
                 fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.32" />
        <polygon points="0,-210 115,0 0,210 -115,0" fill="${accent}" fill-opacity="0.06" stroke="${gold}" stroke-width="1.4" opacity="0.3" />
        <polygon points="0,-145 75,0 0,145 -75,0" fill="none" stroke="${accent}" stroke-width="1.6" opacity="0.38" />
        <circle cx="0" cy="0" r="245" fill="none" stroke="${gold}" stroke-width="0.9" stroke-dasharray="8 8" opacity="0.22" />
        <!-- Merkez Ejderha Gözü Kristali -->
        <polygon points="0,-52 24,0 0,52 -24,0" fill="${accent}" opacity="0.28" />
        <polygon points="0,-52 24,0 0,52 -24,0" fill="none" stroke="${gold}" stroke-width="1.4" opacity="0.45" />
      </g>
    `;
  }

  // 5. İLAHİ HALE & KATEDRAL ROZETİ (Paladin / Cleric / Divine)
  function sigilCelestial(cx, cy, gold, accent) {
    let rays = "";
    for (let i = 0; i < 24; i++) {
      const deg = i * 15;
      const len = i % 2 === 0 ? 285 : 215;
      const col = i % 2 === 0 ? accent : gold;
      rays += `<line x1="0" y1="-72" x2="0" y2="-${len}" stroke="${col}" stroke-width="${i % 2 === 0 ? 1.5 : 0.9}" transform="rotate(${deg})" opacity="0.28" />`;
    }
    let petals = "";
    for (let i = 0; i < 8; i++) {
      petals += `<ellipse cx="0" cy="-95" rx="44" ry="95" fill="none" stroke="${accent}" stroke-width="1.2" transform="rotate(${i * 45})" opacity="0.28" />`;
    }
    return `
      <g transform="translate(${cx}, ${cy})">
        ${rays}
        <circle cx="0" cy="0" r="228" fill="none" stroke="${gold}" stroke-width="1.4" opacity="0.28" />
        <circle cx="0" cy="0" r="192" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.32" />
        ${petals}
        <circle cx="0" cy="0" r="46" fill="none" stroke="${gold}" stroke-width="1.6" opacity="0.4" />
        <polygon points="0,-32 9,-9 32,0 9,9 0,32 -9,9 -32,0 -9,-9" fill="${accent}" opacity="0.34" />
      </g>
    `;
  }

  // 6. FEYWILD AY ÇEMBERİ & SARMAŞIK MOTİFLERİ (Druid / Ranger / Bard)
  function sigilFeywild(cx, cy, gold, accent) {
    let leaves = "";
    for (let i = 0; i < 12; i++) {
      leaves += `<path d="M 0,-130 C 38,-175 38,-220 0,-255 C -38,-220 -38,-175 0,-130 Z"
                       fill="none" stroke="${i % 2 === 0 ? accent : gold}" stroke-width="1.2" transform="rotate(${i * 30})" opacity="0.28" />`;
    }
    return `
      <g transform="translate(${cx}, ${cy})">
        <circle cx="0" cy="0" r="262" fill="none" stroke="${accent}" stroke-width="1" stroke-dasharray="3 9" opacity="0.32" />
        ${leaves}
        <circle cx="0" cy="0" r="130" fill="none" stroke="${gold}" stroke-width="1.3" opacity="0.28" />
        <!-- İkiz Hilal -->
        <path d="M 0,-105 A 105,105 0 1,1 -0.1,105 A 78,78 0 1,0 0,-105 Z" fill="${accent}" opacity="0.22" />
        <path d="M 0,105 A 105,105 0 1,1 0.1,-105 A 78,78 0 1,0 0,105 Z" fill="${gold}" opacity="0.15" />
        <circle cx="-160" cy="-190" r="3" fill="${accent}" opacity="0.6" />
        <circle cx="175" cy="-150" r="2.5" fill="${gold}" opacity="0.6" />
        <circle cx="-185" cy="140" r="3.5" fill="${accent}" opacity="0.55" />
        <circle cx="150" cy="195" r="2.5" fill="${accent}" opacity="0.6" />
      </g>
    `;
  }

  // 7. BÜYÜ KİTABI & RÜN SÜTUNLARI (Wizard / Artificer / Grimoire)
  function sigilGrimoire(cx, cy, gold, accent) {
    let pillarRunes = "";
    for (let i = -5; i <= 5; i++) {
      const y = i * 68;
      const rPath = RUNE_PATHS[Math.abs(i * 3) % RUNE_PATHS.length];
      pillarRunes += `
        <g transform="translate(0, ${y})">
          <rect x="-22" y="-22" width="44" height="44" fill="none" stroke="${gold}" stroke-width="0.8" transform="rotate(45)" opacity="0.24" />
          <path d="${rPath}" fill="none" stroke="${accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity="0.48" />
        </g>
      `;
    }
    return `
      <g transform="translate(${cx}, ${cy})">
        <line x1="-42" y1="-440" x2="-42" y2="440" stroke="${accent}" stroke-width="1.2" opacity="0.3" />
        <line x1="42" y1="-440" x2="42" y2="440" stroke="${accent}" stroke-width="1.2" opacity="0.3" />
        <line x1="-48" y1="-440" x2="-48" y2="440" stroke="${gold}" stroke-width="0.7" opacity="0.2" />
        <line x1="48" y1="-440" x2="48" y2="440" stroke="${gold}" stroke-width="0.7" opacity="0.2" />
        ${pillarRunes}
        <!-- Simya Çemberi -->
        <circle cx="0" cy="0" r="195" fill="none" stroke="${accent}" stroke-width="1.2" stroke-dasharray="10 6" opacity="0.28" />
        <polygon points="${polarPoints(4, 175, 0)}" fill="none" stroke="${gold}" stroke-width="1" opacity="0.22" />
        <polygon points="${polarPoints(4, 175, 45)}" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.28" />
      </g>
    `;
  }

  // 8. GÖLGE MÜHÜRLERİ & KARANLIK RİTÜEL (Necromancy / Rogue / Dark)
  function sigilNecrotic(cx, cy, gold, accent) {
    let daggers = "";
    for (let i = 0; i < 12; i++) {
      daggers += `<polygon points="0,-275 7,-180 0,-195 -7,-180" fill="${i % 2 === 0 ? accent : gold}" transform="rotate(${i * 30})" opacity="0.28" />`;
    }
    return `
      <g transform="translate(${cx}, ${cy})">
        ${daggers}
        <!-- Tutulma (Eclipse) Halkası -->
        <circle cx="0" cy="0" r="195" fill="none" stroke="${accent}" stroke-width="2.2" opacity="0.36" />
        <circle cx="0" cy="0" r="182" fill="none" stroke="${gold}" stroke-width="0.8" opacity="0.24" />
        <g opacity="0.35">${buildRuneRing(225, 16, accent, 0.8)}</g>
        <polygon points="${polarPoints(5, 155, -90)}" fill="none" stroke="${accent}" stroke-width="1.3" opacity="0.3" />
        <polygon points="${polarPoints(5, 95, 90)}" fill="none" stroke="${gold}" stroke-width="1" opacity="0.24" />
      </g>
    `;
  }

  // Arka Plan Tekrarlayan Doku Desenleri (<pattern>)
  function buildPatternDef(patId, themeKey, gold, accent) {
    if (themeKey === "draconic_crest") {
      // Ejderha Pulu Dokusu
      return `
        <pattern id="${patId}" width="56" height="48" patternUnits="userSpaceOnUse">
          <path d="M 0,24 A 28,24 0 0,1 56,24" fill="none" stroke="${accent}" stroke-width="1" stroke-opacity="0.12" />
          <path d="M -28,48 A 28,24 0 0,1 28,48 M 28,48 A 28,24 0 0,1 84,48" fill="none" stroke="${gold}" stroke-width="0.8" stroke-opacity="0.08" />
        </pattern>
      `;
    }
    if (themeKey === "spell_circle" || themeKey === "runic_grimoire") {
      // Altıgen Büyü Ağı / Parşömen Izgarası
      return `
        <pattern id="${patId}" width="60" height="52" patternUnits="userSpaceOnUse">
          <polygon points="30,2 56,15 56,37 30,50 4,37 4,15" fill="none" stroke="${accent}" stroke-width="0.8" stroke-opacity="0.10" />
          <circle cx="30" cy="26" r="1.4" fill="${gold}" fill-opacity="0.16" />
        </pattern>
      `;
    }
    if (themeKey === "celestial_divine" || themeKey === "gilded_sanctum") {
      // Katedral Vitray / Tapınak Kafesi
      return `
        <pattern id="${patId}" width="72" height="72" patternUnits="userSpaceOnUse">
          <path d="M 36 0 L 72 36 L 36 72 L 0 36 Z" fill="none" stroke="${accent}" stroke-width="0.9" stroke-opacity="0.11" />
          <path d="M 36 14 L 58 36 L 36 58 L 14 36 Z" fill="none" stroke="${gold}" stroke-width="0.7" stroke-opacity="0.09" />
          <circle cx="36" cy="36" r="2" fill="${accent}" fill-opacity="0.18" />
        </pattern>
      `;
    }
    if (themeKey === "feywild_bloom" || themeKey === "emerald_wilds") {
      // Organik Dalga & Ateşböceği Dokusu
      return `
        <pattern id="${patId}" width="80" height="80" patternUnits="userSpaceOnUse">
          <circle cx="40" cy="40" r="34" fill="none" stroke="${accent}" stroke-width="0.7" stroke-opacity="0.09" />
          <circle cx="40" cy="40" r="1.8" fill="${accent}" fill-opacity="0.22" />
          <circle cx="12" cy="16" r="1.2" fill="${gold}" fill-opacity="0.18" />
        </pattern>
      `;
    }
    // Varsayılan Elmas Yıldız Kafesi
    return `
      <pattern id="${patId}" width="64" height="64" patternUnits="userSpaceOnUse">
        <path d="M 32 0 L 64 32 L 32 64 L 0 32 Z" fill="none" stroke="${accent}" stroke-width="0.8" stroke-opacity="0.10" />
        <circle cx="32" cy="32" r="1.4" fill="${gold}" fill-opacity="0.15" />
      </pattern>
    `;
  }

  function buildThemeGeometry(themeKey, gold, accent) {
    switch (themeKey) {
      case "spell_circle":
        return (
          sigilSpellCircle(265, 540, gold, accent) +
          sigilSpellCircle(1655, 540, gold, accent) +
          `<g transform="translate(960, 540)" opacity="0.22">
             <circle cx="0" cy="0" r="430" fill="none" stroke="${accent}" stroke-width="1.2" stroke-dasharray="8 8" />
             ${buildRuneRing(410, 32, gold, 0.7)}
           </g>`
        );
      case "eldritch_weaves":
      case "crimson_tavern":
        return (
          sigilEldritch(265, 540, gold, accent) +
          sigilEldritch(1655, 540, gold, accent) +
          `<path d="M 0,180 Q 960,540 1920,180 M 0,900 Q 960,540 1920,900" fill="none" stroke="${accent}" stroke-width="1.1" opacity="0.16" />`
        );
      case "draconic_crest":
        return (
          sigilDraconic(260, 540, gold, accent) +
          sigilDraconic(1660, 540, gold, accent) +
          `<polygon points="960,60 1380,540 960,1020 540,540" fill="none" stroke="${accent}" stroke-width="1.1" opacity="0.15" />`
        );
      case "celestial_divine":
      case "gilded_sanctum":
        return (
          sigilCelestial(265, 540, gold, accent) +
          sigilCelestial(1655, 540, gold, accent) +
          sigilCelestial(960, 540, gold, accent).replace('transform="translate(960, 540)"', 'transform="translate(960, 540) scale(1.35)" opacity="0.45"')
        );
      case "feywild_bloom":
      case "emerald_wilds":
        return (
          sigilFeywild(265, 540, gold, accent) +
          sigilFeywild(1655, 540, gold, accent) +
          `<circle cx="960" cy="540" r="420" fill="none" stroke="${accent}" stroke-width="1" stroke-dasharray="3 11" opacity="0.2" />`
        );
      case "runic_grimoire":
        return (
          sigilGrimoire(185, 540, gold, accent) +
          sigilGrimoire(1735, 540, gold, accent) +
          `<rect x="44" y="44" width="1832" height="992" fill="none" stroke="${accent}" stroke-width="0.9" stroke-dasharray="14 6" opacity="0.22" />`
        );
      case "necrotic_abyss":
        return (
          sigilNecrotic(265, 540, gold, accent) +
          sigilNecrotic(1655, 540, gold, accent) +
          `<circle cx="960" cy="540" r="395" fill="none" stroke="${accent}" stroke-width="1.4" opacity="0.18" />`
        );
      case "arcane_obsidian":
      default:
        return (
          sigilAstrolabe(255, 540, gold, accent) +
          sigilAstrolabe(1665, 540, gold, accent) +
          `<g transform="translate(960, 540)" opacity="0.18">
             <circle cx="0" cy="0" r="440" fill="none" stroke="${accent}" stroke-width="1.1" stroke-dasharray="4 12" />
             <circle cx="0" cy="0" r="360" fill="none" stroke="${gold}" stroke-width="0.8" />
           </g>`
        );
    }
  }

  function render(svgEl, tpl, accentHex = "#C8A96A", uidPrefix = "ov") {
    if (!svgEl) return;

    if (!tpl || !tpl.matte_mask || !Array.isArray(tpl.elements) || tpl.elements.length === 0) {
      svgEl.innerHTML = "";
      svgEl.style.display = "none";
      return;
    }

    const themeKey = tpl.bg_theme || "arcane_obsidian";
    const gold = "#C8A96A";
    const accent = accentHex || "#C8A96A";
    const opacity = Number(tpl.matte_opacity ?? 0.96);
    const bgImageUrl = (tpl.bg_image_url || "").trim();
    const bgDim = Number(tpl.bg_dim ?? 0.45);

    // Zemin koyu tonları aktif karakterin vurgu rengiyle zarifçe harmanlanır!
    const c1 = tintedDark(accent, 22, 25, 38, themeKey === "solid" ? 0.06 : 0.18);
    const c2 = tintedDark(accent, 13, 15, 23, themeKey === "solid" ? 0.04 : 0.11);
    const c3 = "#06070b";

    const maskId = `${uidPrefix}-cutout-mask`;
    const baseGradId = `${uidPrefix}-base-grad`;
    const auraGradL = `${uidPrefix}-aura-l`;
    const auraGradR = `${uidPrefix}-aura-r`;
    const auraGradTop = `${uidPrefix}-aura-t`;
    const patId = `${uidPrefix}-filigree-pat`;

    // Kamera pencerelerini siyah dikdörtgen olarak maskeye ekle (%100 şeffaf oyuk açar)
    const holesMarkup = tpl.elements
      .filter((el) => el.kind === "camera")
      .map((el) => {
        const rx = ((Number(el.x) || 0) / 100) * 1920;
        const ry = ((Number(el.y) || 0) / 100) * 1080;
        const rw = ((Number(el.w) || 0) / 100) * 1920;
        const rh = ((Number(el.h) || 0) / 100) * 1080;
        return `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="#000000" />`;
      })
      .join("");

    const isCustomImg = themeKey === "custom_image" && Boolean(bgImageUrl);

    const ornamentsMarkup =
      themeKey === "solid"
        ? ""
        : `
          <rect x="0" y="0" width="1920" height="1080" fill="url(#${patId})" />
          ${buildThemeGeometry(themeKey, gold, escapeAttr(accent))}
          <!-- Köşe Işın Çizgileri -->
          <line x1="22" y1="22" x2="210" y2="210" stroke="${escapeAttr(accent)}" stroke-width="0.9" opacity="0.2" />
          <line x1="1898" y1="22" x2="1710" y2="210" stroke="${escapeAttr(accent)}" stroke-width="0.9" opacity="0.2" />
          <line x1="22" y1="1058" x2="210" y2="870" stroke="${escapeAttr(accent)}" stroke-width="0.9" opacity="0.2" />
          <line x1="1898" y1="1058" x2="1710" y2="870" stroke="${escapeAttr(accent)}" stroke-width="0.9" opacity="0.2" />
        `;

    svgEl.innerHTML = `
      <defs>
        <mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080">
          <rect x="0" y="0" width="1920" height="1080" fill="#ffffff" />
          ${holesMarkup}
        </mask>

        <radialGradient id="${baseGradId}" cx="50%" cy="48%" r="72%">
          <stop offset="0%" stop-color="${c1}" />
          <stop offset="60%" stop-color="${c2}" />
          <stop offset="100%" stop-color="${c3}" />
        </radialGradient>

        <radialGradient id="${auraGradL}" cx="14%" cy="50%" r="48%">
          <stop offset="0%" stop-color="${escapeAttr(accent)}" stop-opacity="0.26" />
          <stop offset="100%" stop-color="${escapeAttr(accent)}" stop-opacity="0" />
        </radialGradient>

        <radialGradient id="${auraGradR}" cx="86%" cy="50%" r="48%">
          <stop offset="0%" stop-color="${escapeAttr(accent)}" stop-opacity="0.24" />
          <stop offset="100%" stop-color="${escapeAttr(accent)}" stop-opacity="0" />
        </radialGradient>

        <radialGradient id="${auraGradTop}" cx="50%" cy="6%" r="45%">
          <stop offset="0%" stop-color="${gold}" stop-opacity="0.12" />
          <stop offset="100%" stop-color="${gold}" stop-opacity="0" />
        </radialGradient>

        ${buildPatternDef(patId, themeKey, gold, escapeAttr(accent))}
      </defs>

      <g mask="url(#${maskId})" opacity="${opacity}">
        <rect x="0" y="0" width="1920" height="1080" fill="url(#${baseGradId})" />

        ${
          isCustomImg
            ? `<image href="${escapeAttr(bgImageUrl)}" x="0" y="0" width="1920" height="1080" preserveAspectRatio="xMidYMid slice" />
               <rect x="0" y="0" width="1920" height="1080" fill="rgba(8, 9, 14, ${bgDim})" />`
            : ""
        }

        <!-- Her İki Kanatta da Aktif Karakter Rengine Duyarlı Büyü Işığı -->
        <rect x="0" y="0" width="1920" height="1080" fill="url(#${auraGradL})" />
        <rect x="0" y="0" width="1920" height="1080" fill="url(#${auraGradR})" />
        <rect x="0" y="0" width="1920" height="1080" fill="url(#${auraGradTop})" />

        ${isCustomImg ? "" : ornamentsMarkup}

        <!-- Dış Yayın Çerçevesi (Karakter Rengi + Eskitilmiş Altın Çift Çizgi) -->
        <rect x="14" y="14" width="1892" height="1052" fill="none" stroke="${escapeAttr(accent)}" stroke-width="1.6" opacity="0.48" />
        <rect x="22" y="22" width="1876" height="1036" fill="none" stroke="${gold}" stroke-width="0.9" opacity="0.28" />

        <!-- Dört Köşe Elmas Armaları -->
        <polygon points="22,11 33,22 22,33 11,22" fill="${escapeAttr(accent)}" opacity="0.65" />
        <polygon points="1898,11 1909,22 1898,33 1887,22" fill="${escapeAttr(accent)}" opacity="0.65" />
        <polygon points="22,1047 33,1058 22,1069 11,1058" fill="${escapeAttr(accent)}" opacity="0.65" />
        <polygon points="1898,1047 1909,1058 1898,1069 1887,1058" fill="${escapeAttr(accent)}" opacity="0.65" />
      </g>
    `;
    svgEl.style.display = "block";
  }

  return { render };
})();
