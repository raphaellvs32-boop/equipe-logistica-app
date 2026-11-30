// Prévia 2D (SVG) do avatar — usada quando o 3D não está disponível. Mesmos parâmetros do §3.

const NS = 'http://www.w3.org/2000/svg';

export function shade(hex, amt) {
  const n = parseInt(String(hex).replace('#', ''), 16) || 0;
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

function svgMarkup(a) {
  const skin = a.skin, hair = a.hairColor, top = a.topColor, bottom = a.bottomColor;
  const skinD = shade(skin, -0.12), topD = shade(top, -0.14), hairD = shade(hair, -0.1);
  const dress = a.top === 'dress';
  const skirt = !dress && a.bottom === 'skirt';
  const shoe = '#1F242B';
  const parts = [];
  const P = (s) => parts.push(s);

  // chão
  P(`<ellipse cx="100" cy="286" rx="54" ry="7" fill="#1C2630" opacity=".10"/>`);

  // cabelo de trás (médio/longo/rabo de cavalo)
  const curls = a.hairType === 'curly' || a.hairType === 'coily';
  const vol = a.hairType === 'coily' ? 9 : a.hairType === 'curly' ? 6 : a.hairType === 'wavy' ? 3 : 0;
  if (a.hairLength === 'long' && a.hairType !== 'bun' && a.hairType !== 'ponytail') {
    P(`<path d="M${66 - vol} 62 Q${62 - vol} 120 ${70 - vol} 136 L${130 + vol} 136 Q${138 + vol} 120 ${134 + vol} 62 Z" fill="${hairD}"/>`);
  } else if (a.hairLength === 'medium' && a.hairType !== 'bun' && a.hairType !== 'ponytail') {
    P(`<path d="M${66 - vol} 60 Q${64 - vol} 92 ${72 - vol} 104 L${128 + vol} 104 Q${136 + vol} 92 ${134 + vol} 60 Z" fill="${hairD}"/>`);
  }
  if (a.hairType === 'ponytail' && a.hairLength !== 'buzz') {
    const len = a.hairLength === 'long' ? 70 : a.hairLength === 'medium' ? 48 : 30;
    P(`<path d="M126 56 Q150 64 146 ${70 + len} Q138 ${74 + len} 132 ${64 + len} Q140 80 122 66 Z" fill="${hairD}"/>`);
  }

  // pernas
  if (dress || skirt) {
    P(`<rect x="79" y="226" width="16" height="50" rx="6" fill="${skin}"/><rect x="105" y="226" width="16" height="50" rx="6" fill="${skin}"/>`);
  } else {
    P(`<path d="M70 186 L130 186 L128 276 L104 276 L100 214 L96 276 L72 276 Z" fill="${bottom}"/>`);
    P(`<path d="M100 200 L100 214" stroke="${shade(bottom, -0.15)}" stroke-width="2"/>`);
  }
  P(`<rect x="70" y="272" width="27" height="10" rx="5" fill="${shoe}"/><rect x="103" y="272" width="27" height="10" rx="5" fill="${shoe}"/>`);
  if (skirt) P(`<path d="M70 184 L130 184 L140 236 L60 236 Z" fill="${bottom}"/>`);

  // braços (manga + mão)
  const sleeve = a.top === 'tshirt' ? 30 : a.top === 'blouse' ? 50 : 66;
  for (const [x, dir] of [[48, -1], [152, 1]]) {
    const ax = x - 7;
    P(`<rect x="${ax}" y="114" width="14" height="74" rx="7" fill="${skin}"/>`);
    P(`<rect x="${ax}" y="112" width="14" height="${sleeve}" rx="7" fill="${a.top === 'blazer' ? topD : top}"/>`);
    P(`<circle cx="${x}" cy="${192}" r="8" fill="${skin}"/>`);
    void dir;
  }

  // tronco
  if (dress) {
    P(`<path d="M62 116 Q62 106 74 104 L126 104 Q138 106 138 116 L136 180 L148 234 L52 234 L64 180 Z" fill="${top}"/>`);
    P(`<path d="M64 180 L136 180" stroke="${topD}" stroke-width="3"/>`);
  } else {
    P(`<path d="M62 116 Q62 106 74 104 L126 104 Q138 106 138 116 L136 192 L64 192 Z" fill="${top}"/>`);
  }

  // pescoço
  P(`<rect x="91" y="90" width="18" height="20" rx="4" fill="${skinD}"/>`);

  // golas e detalhes
  if (a.top === 'tshirt' || a.top === 'dress') {
    P(`<path d="M86 104 Q100 118 114 104" fill="none" stroke="${topD}" stroke-width="4" stroke-linecap="round"/>`);
  } else if (a.top === 'blouse') {
    P(`<path d="M84 104 Q100 124 116 104" fill="${skinD}"/><path d="M84 104 Q100 124 116 104" fill="none" stroke="${topD}" stroke-width="3"/>`);
  } else if (a.top === 'shirt') {
    P(`<path d="M88 104 L100 116 L92 122 Z M112 104 L100 116 L108 122 Z" fill="${shade(top, 0.08)}" stroke="${topD}" stroke-width="1.5"/>`);
    P(`<path d="M100 116 L100 190" stroke="${topD}" stroke-width="1.5"/>`);
    for (const y of [132, 152, 172]) P(`<circle cx="100" cy="${y}" r="1.8" fill="${topD}"/>`);
  } else if (a.top === 'shirt_tie' || a.top === 'blazer') {
    // camisa clara por dentro + lapelas
    P(`<path d="M84 104 L116 104 L108 170 L92 170 Z" fill="#EEF1F4"/>`);
    if (a.top === 'shirt_tie') P(`<path d="M96 110 L104 110 L102 116 L106 152 L100 160 L94 152 L98 116 Z" fill="#8E2A20"/>`);
    else P(`<path d="M92 110 Q100 116 108 110" fill="none" stroke="#C3CCD6" stroke-width="2"/>`);
    P(`<path d="M80 104 L98 160 L82 132 L88 124 Z M120 104 L102 160 L118 132 L112 124 Z" fill="${topD}"/>`);
    P(`<circle cx="100" cy="176" r="2.4" fill="${shade(top, -0.3)}"/>`);
  }

  // cabeça
  P(`<circle cx="70" cy="70" r="7" fill="${skinD}"/><circle cx="130" cy="70" r="7" fill="${skinD}"/>`);
  P(`<ellipse cx="100" cy="66" rx="30" ry="33" fill="${skin}"/>`);

  // barba
  if (a.beard) {
    P(`<path d="M71 70 Q72 104 100 106 Q128 104 129 70 Q124 92 112 90 Q100 86 88 90 Q76 92 71 70 Z" fill="${hair}"/>`);
    P(`<path d="M92 89 Q100 95 108 89" fill="none" stroke="${shade(skin, -0.35)}" stroke-width="2" stroke-linecap="round"/>`);
  }

  // rosto
  P(`<circle cx="89" cy="68" r="3" fill="#1C2630"/><circle cx="111" cy="68" r="3" fill="#1C2630"/>`);
  P(`<path d="M86 59 Q89 57 93 59 M107 59 Q111 57 114 59" stroke="${hairD}" stroke-width="2" fill="none" stroke-linecap="round"/>`);
  P(`<path d="M100 72 L98 80 L102 80" fill="none" stroke="${shade(skin, -0.25)}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`);
  if (!a.beard) P(`<path d="M92 87 Q100 93 108 87" fill="none" stroke="${shade(skin, -0.35)}" stroke-width="2" stroke-linecap="round"/>`);

  // cabelo da frente
  if (a.hairLength === 'buzz') {
    P(`<path d="M70 62 Q72 32 100 32 Q128 32 130 62 Q120 46 100 45 Q80 46 70 62 Z" fill="${hair}" opacity=".85"/>`);
  } else {
    const lift = curls ? 4 : 0;
    P(`<path d="M${68 - vol} 68 Q${64 - vol} ${28 - lift} 100 ${28 - lift - vol / 2} Q${136 + vol} ${28 - lift} ${132 + vol} 68 Q128 50 116 46 Q104 56 84 50 Q74 54 ${68 - vol} 68 Z" fill="${hair}"/>`);
    if (vol) {
      const r = a.hairType === 'coily' ? 9 : a.hairType === 'curly' ? 7 : 5;
      const pts = [[66, 60], [70, 44], [82, 32], [100, 27], [118, 32], [130, 44], [134, 60]];
      for (const [x, y] of pts) P(`<circle cx="${x + (x < 100 ? -vol / 2 : x > 100 ? vol / 2 : 0)}" cy="${y - vol / 3}" r="${r}" fill="${hair}"/>`);
      if (a.hairType === 'wavy') P(`<path d="M80 40 Q86 36 92 40 Q98 44 104 40" stroke="${hairD}" stroke-width="2" fill="none"/>`);
    }
  }
  if (a.hairType === 'bun' && a.hairLength !== 'buzz') P(`<circle cx="100" cy="24" r="13" fill="${hair}"/><path d="M90 30 Q100 36 110 30" stroke="${hairD}" stroke-width="2" fill="none"/>`);

  // óculos
  if (a.glasses) {
    P(`<g fill="rgba(255,255,255,.25)" stroke="#1C2630" stroke-width="2.4"><rect x="79" y="61" width="19" height="14" rx="5"/><rect x="102" y="61" width="19" height="14" rx="5"/></g>`);
    P(`<path d="M98 67 L102 67 M79 66 L71 64 M121 66 L129 64" stroke="#1C2630" stroke-width="2.2"/>`);
  }
  // headset
  if (a.headset) {
    P(`<path d="M66 70 Q64 24 100 24 Q136 24 134 70" fill="none" stroke="#2B2F38" stroke-width="5" stroke-linecap="round"/>`);
    P(`<rect x="60" y="62" width="12" height="20" rx="5" fill="#2B2F38"/><rect x="128" y="62" width="12" height="20" rx="5" fill="#2B2F38"/>`);
    P(`<path d="M134 80 Q132 96 112 94" fill="none" stroke="#2B2F38" stroke-width="3" stroke-linecap="round"/><circle cx="110" cy="94" r="4" fill="#2B2F38"/>`);
  }
  return parts.join('');
}

/** Mesma assinatura de createPreview (§4): { update(avatar), dispose() } */
export function createPreview2D(container, avatar) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 296');
  svg.setAttribute('class', 'avatar-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Prévia do personagem');
  container.append(svg);
  const update = (a) => { svg.innerHTML = svgMarkup(a); };
  update(avatar);
  return { update, dispose: () => svg.remove() };
}
