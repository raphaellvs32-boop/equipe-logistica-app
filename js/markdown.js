// Markdown do portal: conversão segura para HTML, blocos estruturados, slides (§8.1) e versão final aprovada.
// Todo texto vindo do documento é escapado; o único HTML gerado é o desta função.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
}

// ---------------------------------------------------------------- inline
// Segmentos de texto com estilo: [{ text, bold?, italic?, code?, href? }]
export function inlineSegments(src) {
  const s = String(src == null ? '' : src);
  const out = [];
  const push = (text, st) => { if (text) out.push({ text, ...st }); };
  const walk = (str, st) => {
    // código, link, negrito, itálico — o primeiro que aparecer vence
    const re = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|__(.+?)__|\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])/;
    let rest = str;
    while (rest) {
      const m = rest.match(re);
      if (!m) { push(rest, st); break; }
      push(rest.slice(0, m.index), st);
      if (m[1] != null) push(m[1], { ...st, code: true });
      else if (m[2] != null) {
        const href = /^https?:\/\//i.test(m[3]) || /^mailto:/i.test(m[3]) ? m[3] : null;
        walk(m[2], href ? { ...st, href } : st);
      } else if (m[4] != null || m[5] != null) walk(m[4] ?? m[5], { ...st, bold: true });
      else walk(m[6] ?? m[7], { ...st, italic: true });
      rest = rest.slice(m.index + m[0].length);
    }
  };
  walk(s, {});
  return out;
}

// Texto puro (sem marcações) — para planilhas, slides e nomes.
export function inlineText(src) {
  return inlineSegments(src).map((x) => x.text).join('');
}

export function inlineHtml(src) {
  return inlineSegments(src).map((x) => {
    let h = escapeHtml(x.text);
    if (x.code) h = `<code>${h}</code>`;
    if (x.italic) h = `<em>${h}</em>`;
    if (x.bold) h = `<strong>${h}</strong>`;
    if (x.href) h = `<a href="${escapeHtml(x.href)}" target="_blank" rel="noopener noreferrer">${h}</a>`;
    return h;
  }).join('');
}

// ---------------------------------------------------------------- blocos
const RE_TABLE = /^\s*\|.*\|\s*$/;
const RE_TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const RE_UL = /^\s*[-*+]\s+(.*)$/;
const RE_OL = /^\s*\d+[.)]\s+(.*)$/;
const RE_H = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RE_HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
const RE_QUOTE = /^\s*>\s?(.*)$/;
const RE_FENCE = /^\s*```/;

function splitRow(line) {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let cur = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === '|') { cur += '|'; i++; continue; }
    if (t[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += t[i];
  }
  cells.push(cur.trim());
  return cells;
}

// {type:'h',level,text} | {type:'p',text} | {type:'ul'|'ol',items} | {type:'table',rows} | {type:'quote',text} | {type:'hr'} | {type:'code',text}
export function parseMd(md) {
  const lines = String(md == null ? '' : md).replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  const isSpecial = (ln) => RE_TABLE.test(ln) || RE_UL.test(ln) || RE_OL.test(ln) || RE_H.test(ln) ||
    RE_HR.test(ln) || RE_QUOTE.test(ln) || RE_FENCE.test(ln) || ln.trim() === '';
  while (i < lines.length) {
    const ln = lines[i];
    let m;
    if (ln.trim() === '') { i++; continue; }
    if (RE_FENCE.test(ln)) {
      const buf = []; i++;
      while (i < lines.length && !RE_FENCE.test(lines[i])) buf.push(lines[i++]);
      i++;
      blocks.push({ type: 'code', text: buf.join('\n') });
      continue;
    }
    if (RE_TABLE.test(ln)) {
      const rows = [];
      while (i < lines.length && RE_TABLE.test(lines[i])) {
        if (!RE_TABLE_SEP.test(lines[i])) rows.push(splitRow(lines[i]));
        i++;
      }
      const w = Math.max(...rows.map((r) => r.length));
      rows.forEach((r) => { while (r.length < w) r.push(''); });
      blocks.push({ type: 'table', rows });
      continue;
    }
    if ((m = ln.match(RE_H))) { blocks.push({ type: 'h', level: m[1].length, text: m[2] }); i++; continue; }
    if (RE_HR.test(ln)) { blocks.push({ type: 'hr' }); i++; continue; }
    if (RE_UL.test(ln) || RE_OL.test(ln)) {
      const type = RE_UL.test(ln) ? 'ul' : 'ol';
      const re = type === 'ul' ? RE_UL : RE_OL;
      const items = [];
      while (i < lines.length && (m = lines[i].match(re))) { items.push(m[1]); i++; }
      blocks.push({ type, items });
      continue;
    }
    if (RE_QUOTE.test(ln)) {
      const buf = [];
      while (i < lines.length && (m = lines[i].match(RE_QUOTE))) { buf.push(m[1]); i++; }
      blocks.push({ type: 'quote', text: buf.join('\n').trim() });
      continue;
    }
    const buf = [ln.trim()]; i++;
    while (i < lines.length && !isSpecial(lines[i])) buf.push(lines[i++].trim());
    blocks.push({ type: 'p', text: buf.join(' ') });
  }
  return blocks;
}

export function blocksToHtml(blocks) {
  return blocks.map((b) => {
    switch (b.type) {
      case 'h': return `<h${b.level}>${inlineHtml(b.text)}</h${b.level}>`;
      case 'p': return `<p>${inlineHtml(b.text)}</p>`;
      case 'ul': case 'ol': return `<${b.type}>${b.items.map((x) => `<li>${inlineHtml(x)}</li>`).join('')}</${b.type}>`;
      case 'quote': return `<blockquote>${b.text.split('\n').map(inlineHtml).join('<br>')}</blockquote>`;
      case 'hr': return '<hr>';
      case 'code': return `<pre><code>${escapeHtml(b.text)}</code></pre>`;
      case 'table': {
        const [head, ...body] = b.rows;
        const th = head ? `<thead><tr>${head.map((c) => `<th>${inlineHtml(c)}</th>`).join('')}</tr></thead>` : '';
        const tb = `<tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
        return `<div class="tbl"><table>${th}${tb}</table></div>`;
      }
      default: return '';
    }
  }).join('\n');
}

export function mdToHtml(md) {
  return blocksToHtml(parseMd(md));
}

// ---------------------------------------------------------------- slides (§8.1)
const RE_NARR = /^\s*\**\s*narra[çc][ãa]o\s*\**\s*:\s*\**\s*/i;
const RE_STATUS = /^\s*\**\s*status\s*\**\s*:/i;

// Capa: o primeiro "# " e a linha "Status:".
export function extractCover(md) {
  const blocks = parseMd(md);
  const h1 = blocks.find((b) => b.type === 'h' && b.level === 1);
  const st = blocks.find((b) => b.type === 'p' && RE_STATUS.test(inlineText(b.text)));
  return {
    title: h1 ? inlineText(h1.text) : '',
    status: st ? inlineText(st.text).replace(RE_STATUS, '').replace(/^\s*\**\s*/, '').trim() : '',
  };
}

// [{ title, bullets:[...], table?:rows, narration }] — cada "## " é um slide; a capa não entra.
export function extractSlides(md) {
  const blocks = parseMd(md);
  const slides = [];
  let cur = null;
  const loose = { title: '', bullets: [], narration: '' }; // conteúdo antes do primeiro "## "
  for (const b of blocks) {
    if (b.type === 'h' && b.level <= 2) {
      if (b.level === 2) { cur = { title: inlineText(b.text), bullets: [], narration: '' }; slides.push(cur); }
      else if (!loose.title) loose.title = inlineText(b.text);
      continue;
    }
    const target = cur || loose;
    if (b.type === 'quote') {
      const t = inlineText(b.text.replace(/\n/g, ' '));
      if (RE_NARR.test(t)) { target.narration = (target.narration ? target.narration + ' ' : '') + t.replace(RE_NARR, '').trim(); continue; }
      target.bullets.push(t);
    } else if (b.type === 'ul' || b.type === 'ol') target.bullets.push(...b.items.map(inlineText));
    else if (b.type === 'p') {
      const t = inlineText(b.text);
      if (!cur && RE_STATUS.test(t)) continue;
      if (RE_NARR.test(t)) { target.narration = (target.narration ? target.narration + ' ' : '') + t.replace(RE_NARR, '').trim(); continue; }
      target.bullets.push(t);
    } else if (b.type === 'h') target.bullets.push(inlineText(b.text));
    else if (b.type === 'table' && !target.table) target.table = b.rows.map((r) => r.map(inlineText));
  }
  if (!slides.length && (loose.bullets.length || loose.table)) {
    slides.push({ title: loose.title || 'Documento', bullets: loose.bullets, ...(loose.table ? { table: loose.table } : {}), narration: loose.narration });
  }
  return slides.map((s) => {
    const o = { title: s.title, bullets: s.bullets.filter(Boolean), narration: s.narration || '' };
    if (s.table) o.table = s.table;
    return o;
  });
}

// ---------------------------------------------------------------- versão final
export function formatDateTimeBR(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (isNaN(d)) return String(iso || '');
  const tz = { timeZone: 'America/Sao_Paulo' };
  const date = d.toLocaleDateString('pt-BR', { ...tz, day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('pt-BR', { ...tz, hour: '2-digit', minute: '2-digit' });
  return `${date} às ${time}`;
}

const RE_DRAFT_LINE = /^.*Status\s*\**\s*:\s*\**\s*RASCUNHO.*$/im;

export function finalMd(doc) {
  const md = String((doc && doc.md) || '');
  if (!doc || doc.status !== 'aprovado') return md;
  const who = doc.approvedByName || doc.approvedBy || 'Diretor';
  const stamp = `Status: APROVADO — aval de ${who} em ${formatDateTimeBR(doc.approvedAt)} (registrado no portal)`;
  return RE_DRAFT_LINE.test(md) ? md.replace(RE_DRAFT_LINE, stamp) : `${stamp}\n\n${md}`;
}
