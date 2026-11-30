// Editor de personagem (primeiro acesso e Configurações → Editar avatar). Esquema: docs/ARQUITETURA.md §3.
import { api } from '../api.js';
import { h, openDialog, toast } from './dom.js';
import { createPreview2D } from './avatar-2d.js';

// ---------------------------------------------------------------- esquema de reserva (sem characters.js)
const HEX = /^#[0-9a-fA-F]{6}$/;
const LOCAL = {
  AVATAR_DEFAULT: {
    skin: '#E0AC7E', hairColor: '#5A3A22', hairLength: 'short', hairType: 'straight',
    top: 'shirt', topColor: '#8FBFE0', bottom: 'pants', bottomColor: '#2C313A',
    beard: false, glasses: false, headset: false,
  },
  AVATAR_OPTIONS: {
    skin: ['#F6D7BD', '#F2C9A2', '#E0AC7E', '#D9A07A', '#C68A5E', '#A86F48', '#95603C', '#5E3A24'],
    hairColor: ['#241A14', '#5A3A22', '#7A3B2A', '#A0522D', '#C9A24B', '#E3D3B0', '#8A8F98', '#E9ECEF'],
    hairLength: ['buzz', 'short', 'medium', 'long'],
    hairType: ['straight', 'wavy', 'curly', 'coily', 'bun', 'ponytail'],
    top: ['shirt', 'tshirt', 'blouse', 'shirt_tie', 'blazer', 'dress'],
    bottom: ['pants', 'skirt'],
    topColor: ['#EEF1F4', '#8FBFE0', '#5B7FA6', '#27314A', '#33373F', '#5FAE9E', '#6EA06A', '#D1A93F', '#D98F84', '#9C5361'],
    bottomColor: ['#2C313A', '#27314A', '#5B6672', '#6B4A30', '#C9B79A', '#1C2630'],
  },
};
LOCAL.normalizeAvatar = (p) => {
  const d = LOCAL.AVATAR_DEFAULT, o = LOCAL.AVATAR_OPTIONS, a = { ...d };
  if (!p || typeof p !== 'object') return a;
  for (const k of ['skin', 'hairColor', 'topColor', 'bottomColor']) if (HEX.test(p[k] || '')) a[k] = p[k].toUpperCase();
  for (const k of ['hairLength', 'hairType', 'top', 'bottom']) if (o[k].includes(p[k])) a[k] = p[k];
  for (const k of ['beard', 'glasses', 'headset']) if (typeof p[k] === 'boolean') a[k] = p[k];
  return a;
};

export const LABELS = {
  buzz: 'Raspado', short: 'Curto', medium: 'Médio', long: 'Longo',
  straight: 'Liso', wavy: 'Ondulado', curly: 'Cacheado', coily: 'Crespo', bun: 'Coque', ponytail: 'Rabo de cavalo',
  shirt: 'Camisa', tshirt: 'Camiseta', blouse: 'Blusa', shirt_tie: 'Social com gravata', blazer: 'Blazer', dress: 'Vestido',
  pants: 'Calça', skirt: 'Saia',
  beard: 'Barba', glasses: 'Óculos', headset: 'Headset',
};

let schemaP = null;
/** Carrega o esquema de characters.js (que importa three); sem ele, usa o esquema local. */
export function loadSchema() {
  if (!schemaP) {
    schemaP = import('../scene/characters.js')
      .then((m) => ({
        AVATAR_DEFAULT: m.AVATAR_DEFAULT || LOCAL.AVATAR_DEFAULT,
        AVATAR_OPTIONS: { ...LOCAL.AVATAR_OPTIONS, ...(m.AVATAR_OPTIONS || {}) },
        normalizeAvatar: typeof m.normalizeAvatar === 'function' ? m.normalizeAvatar : LOCAL.normalizeAvatar,
        createPreview: typeof m.createPreview === 'function' ? m.createPreview : null,
      }))
      .catch(() => ({ ...LOCAL, createPreview: null }));
  }
  return schemaP;
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/**
 * Abre o editor. Resolve com o avatar salvo, ou null se cancelado (só no modo edição).
 * @param {{ avatar?:object, firstTime?:boolean, name?:string }} o
 */
export async function openAvatarEditor({ avatar, firstTime = false, name = '' } = {}) {
  const S = await loadSchema();
  const O = S.AVATAR_OPTIONS;
  let cur = S.normalizeAvatar(avatar || S.AVATAR_DEFAULT);

  return new Promise((resolve) => {
    const stage = h('div.av-stage');
    let preview = null;
    const mountPreview = () => {
      if (S.createPreview) {
        try { preview = S.createPreview(stage, cur); stage.classList.add('is-3d'); return; } catch (e) { console.warn('[avatar] prévia 3D falhou', e); }
      }
      preview = createPreview2D(stage, cur);
    };
    const refresh = () => {
      try { preview?.update(cur); } catch (e) { console.warn(e); }
      sync();
    };
    const set = (k, v) => { cur = { ...cur, [k]: v }; refresh(); };

    // --- controles
    const syncers = [];
    const swatches = (key, label, colors) => {
      const id = 'av-' + key;
      const free = h('input.swatch-free', { type: 'color', id: id + '-free', value: cur[key].toLowerCase(), 'aria-label': label + ': seletor livre', title: 'Escolher outra cor' });
      free.addEventListener('input', () => set(key, free.value.toUpperCase()));
      const btns = colors.map((c) => {
        const b = h('button.swatch', { type: 'button', style: `--sw:${c}`, title: c, 'aria-label': `${label} ${c}`, onclick: () => set(key, c.toUpperCase()) });
        return [c.toUpperCase(), b];
      });
      syncers.push(() => {
        let matched = false;
        for (const [c, b] of btns) { const on = c === cur[key].toUpperCase(); b.setAttribute('aria-pressed', on); matched ||= on; }
        free.value = cur[key].toLowerCase();
        free.parentElement?.classList.toggle('on', !matched);
      });
      return h('div.field', { role: 'group', 'aria-label': label }, h('span.flabel', {}, label),
        h('div.swatches', {}, ...btns.map(([, b]) => b), h('label.swatch-free-wrap', { title: 'Seletor livre' }, free, h('span.sr-only', {}, 'Outra cor'))));
    };
    const segmented = (key, label, values) => {
      const btns = values.map((v) => [v, h('button.seg', { type: 'button', onclick: () => set(key, v) }, LABELS[v] || v)]);
      syncers.push(() => btns.forEach(([v, b]) => {
        b.setAttribute('aria-pressed', cur[key] === v);
        if (key === 'bottom') b.disabled = cur.top === 'dress';
      }));
      return h('div.field', { role: 'group', 'aria-label': label }, h('span.flabel', {}, label), h('div.segs', {}, ...btns.map(([, b]) => b)));
    };
    const toggle = (key) => {
      const input = h('input', { type: 'checkbox', id: 'av-' + key, onchange: () => set(key, input.checked) });
      syncers.push(() => { input.checked = !!cur[key]; });
      return h('label.check.pill-check', { for: 'av-' + key }, input, h('span', {}, LABELS[key]));
    };
    const bottomNote = h('p.hint', {}, 'Com vestido, a peça de baixo não aparece.');
    syncers.push(() => { bottomNote.hidden = cur.top !== 'dress'; });

    const section = (title, ...kids) => h('fieldset.av-sec', {}, h('legend', {}, title), ...kids);
    const controls = h('div.av-controls', {},
      section('Pele', swatches('skin', 'Tom de pele', O.skin)),
      section('Cabelo',
        swatches('hairColor', 'Cor do cabelo', O.hairColor),
        segmented('hairLength', 'Tamanho', O.hairLength),
        segmented('hairType', 'Tipo', O.hairType)),
      section('Roupa',
        segmented('top', 'Peça de cima', O.top),
        swatches('topColor', 'Cor da peça de cima', O.topColor),
        segmented('bottom', 'Calça ou saia', O.bottom),
        bottomNote,
        swatches('bottomColor', 'Cor da peça de baixo', O.bottomColor)),
      section('Acessórios', h('div.checks', {}, toggle('beard'), toggle('glasses'), toggle('headset'))));

    function sync() { syncers.forEach((f) => f()); }

    const err = h('p.form-err', { role: 'alert' });
    const saveBtn = h('button.btn', { type: 'button', id: 'avSave' }, firstTime ? 'Salvar e entrar' : 'Salvar');
    const randBtn = h('button.btn.sec', { type: 'button', id: 'avRandom' }, '🎲 Aleatório');
    const cancelBtn = firstTime ? null : h('button.btn.ghost', { type: 'button' }, 'Cancelar');

    randBtn.addEventListener('click', () => {
      cur = S.normalizeAvatar({
        skin: pick(O.skin), hairColor: pick(O.hairColor), hairLength: pick(O.hairLength), hairType: pick(O.hairType),
        top: pick(O.top), topColor: pick(O.topColor), bottom: pick(O.bottom), bottomColor: pick(O.bottomColor),
        beard: Math.random() < 0.3, glasses: Math.random() < 0.3, headset: Math.random() < 0.25,
      });
      refresh();
    });
    let done = false;
    saveBtn.addEventListener('click', async () => {
      err.textContent = '';
      saveBtn.disabled = true; saveBtn.textContent = 'Salvando…';
      try {
        const j = await api.json('PUT', '/api/me/avatar', { avatar: cur });
        done = true;
        dlg.close();
        if (!firstTime) toast('Personagem atualizado.', 'ok');
        resolve(S.normalizeAvatar(j.avatar || cur));
      } catch (e) {
        err.textContent = 'Não foi possível salvar: ' + e.message;
        if (e.status === 401) { done = true; dlg.close(); resolve(null); }
      } finally {
        saveBtn.disabled = false; saveBtn.textContent = firstTime ? 'Salvar e entrar' : 'Salvar';
      }
    });
    cancelBtn?.addEventListener('click', () => dlg.close());

    const title = firstTime ? 'Crie seu personagem' : 'Editar personagem';
    const dlg = openDialog({
      label: title,
      className: 'avatar-dlg',
      closable: !firstTime,
      onClose: () => { try { preview?.dispose(); } catch { /* ignora */ } if (!done) resolve(null); },
      content: [
        h('header.dlg-head', {}, h('div', {}, h('h2', {}, title),
          h('p.sub', {}, firstTime ? `Bem-vindo${name ? ', ' + name.split(' ')[0] : ''}! Monte a aparência com que você vai circular pelo prédio. Dá para mudar depois em Configurações.` : 'As mudanças aparecem para você no prédio.'))),
        h('div.av-body', {}, h('div.av-preview', {}, stage, h('p.hint.center', {}, 'Qualquer combinação de peças vale para qualquer pessoa.')), controls),
        h('footer.dlg-foot', {}, randBtn, h('span.grow'), err, cancelBtn, saveBtn),
      ],
    });
    mountPreview();
    sync();
  });
}
