// Configurações (engrenagem): editar avatar, visual do prédio (pixel art ou 3D beta), qualidade, pular entrada, sair.
import { h, openDialog } from './dom.js';
import { scene, reloadScene, visualPref, K_VISUAL } from './scene-bridge.js';

const K_QUALITY = 'predio_quality';
const K_SKIP = 'predio_skip_entrance';

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignora */ } };

export const prefs = {
  get quality() { return get(K_QUALITY) === 'economica' ? 'economica' : 'alta'; },
  set quality(v) { put(K_QUALITY, v); },
  get visual() { return visualPref(); },
  set visual(v) { put(K_VISUAL, v === '3d' ? '3d' : 'pixel'); },
  get skipEntrance() { return get(K_SKIP) === '1'; },
  set skipEntrance(v) { put(K_SKIP, v ? '1' : '0'); },
};

/** @param {{ onEditAvatar:()=>void, onLogout:()=>void, user:{name,email} }} o */
export function openSettings({ onEditAvatar, onLogout, user }) {
  const radio = (value, label, hint) => {
    const input = h('input', { type: 'radio', name: 'quality', value, id: 'q-' + value, checked: prefs.quality === value });
    input.addEventListener('change', () => { if (input.checked) { prefs.quality = value; scene.setQuality(value); } });
    return h('label.opt', { for: 'q-' + value }, input, h('span', {}, h('b', {}, label), h('small', {}, hint)));
  };
  const visStatus = h('p.hint', { id: 'visStatus', 'aria-live': 'polite' });
  const visName = (v) => (v === '3d' ? 'o 3D' : 'a pixel art');
  const visual = (value, label, hint) => {
    const input = h('input', { type: 'radio', name: 'visual', value, id: 'vis-' + value, checked: prefs.visual === value });
    input.addEventListener('change', async () => {
      if (!input.checked) return;
      prefs.visual = value;
      visStatus.textContent = 'Carregando o prédio…';
      const ok = await reloadScene({ quality: prefs.quality });
      visStatus.textContent = !ok ? 'A visualização do prédio não carregou; a vista 2D segue ativa.'
        : scene.engine === value ? 'Visual aplicado.'
          : `${value === '3d' ? 'O 3D' : 'A pixel art'} não carregou neste dispositivo; seguimos com ${visName(scene.engine)}.`;
    });
    return h('label.opt', { for: 'vis-' + value }, input, h('span', {}, h('b', {}, label), h('small', {}, hint)));
  };
  const skip = h('input', { type: 'checkbox', id: 'prefSkip', checked: prefs.skipEntrance });
  skip.addEventListener('change', () => { prefs.skipEntrance = skip.checked; });

  const dlg = openDialog({
    label: 'Configurações',
    className: 'settings-dlg',
    content: [
      h('header.dlg-head', {}, h('div', {}, h('h2', {}, 'Configurações'), h('p.sub', {}, `${user?.name || ''} · ${user?.email || ''}`)),
        h('button.icon-btn', { type: 'button', 'aria-label': 'Fechar', onclick: () => dlg.close() }, '×')),
      h('div.dlg-body.stack', {},
        h('section.set-row', {},
          h('div', {}, h('h3', {}, 'Personagem'), h('p.hint', {}, 'Pele, cabelo, roupa e acessórios.')),
          h('button.btn.sec', { type: 'button', id: 'setAvatar', onclick: () => { dlg.close(); onEditAvatar(); } }, 'Editar avatar')),
        h('fieldset.set-group', {}, h('legend', {}, 'Visual do prédio'),
          visual('pixel', 'Pixel art', 'Vista de cima, leve e rápida. Padrão.'),
          visual('3d', '3D (beta)', 'Prédio em 3D; mais pesado e ainda em ajuste.'),
          visStatus),
        h('fieldset.set-group', {}, h('legend', {}, 'Qualidade'),
          radio('alta', 'Alta', 'Animação a 60 quadros; no 3D, sombras e detalhes completos.'),
          radio('economica', 'Econômica', 'Mais leve para notebooks e celulares.'),
          scene.available ? null : h('p.hint', {}, 'A visualização do prédio não está ativa neste dispositivo; a preferência vale quando ela carregar.')),
        h('label.check', { for: 'prefSkip' }, skip, h('span', {}, 'Pular animação de entrada')),
      ),
      h('footer.dlg-foot', {}, h('span.grow'),
        h('button.btn.danger', { type: 'button', id: 'setLogout', onclick: () => { dlg.close(); onLogout(); } }, 'Sair')),
    ],
  });
  return dlg;
}
