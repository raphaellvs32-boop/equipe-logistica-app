// Configurações (engrenagem): editar avatar, visual do prédio (pixel art ou 3D beta), qualidade, pular entrada, sair.
import { h, openDialog } from './dom.js';
import { scene, reloadScene, visualPref, K_VISUAL } from './scene-bridge.js';
import { api } from '../api.js';
import { hashPassword } from './pwhash.js';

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
  const teamSection = user?.admin ? buildTeam(user) : null;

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
        teamSection,
        h('label.check', { for: 'prefSkip' }, skip, h('span', {}, 'Pular animação de entrada')),
      ),
      h('footer.dlg-foot', {}, h('span.grow'),
        h('button.btn.danger', { type: 'button', id: 'setLogout', onclick: () => { dlg.close(); onLogout(); } }, 'Sair')),
    ],
  });
  return dlg;
}

// Seção "Equipe (usuários)" — só para o dono/administrador.
function buildTeam(me) {
  const roleLabel = { admin: 'Administrador', user: 'Usuário' };
  const listEl = h('div.team-list', {}, h('p.hint', {}, 'Carregando…'));
  const email = h('input', { type: 'email', id: 'tuEmail', placeholder: 'email@empresa.com', autocomplete: 'off' });
  const name = h('input', { type: 'text', id: 'tuName', placeholder: 'Nome', autocomplete: 'off' });
  const pass = h('input', { type: 'password', id: 'tuPass', placeholder: 'Senha (mín. 10)', autocomplete: 'new-password' });
  const msg = h('p.team-msg', { role: 'status', 'aria-live': 'polite' });
  const addBtn = h('button.btn', { type: 'button' }, 'Adicionar');

  function say(t, kind) { msg.textContent = t || ''; msg.className = 'team-msg' + (kind ? ' ' + kind : ''); }
  function row(u) {
    const chip = h('span.chip.tm-role', {}, roleLabel[u.role] || 'Usuário');
    const info = h('div.tm-info', {}, h('b', {}, u.name), h('small', {}, u.email));
    const canRemove = u.removable && u.email !== me.email;
    const rm = canRemove
      ? h('button.btn.sec.small', { type: 'button', onclick: () => remove(u) }, 'Remover')
      : h('span.hint', {}, u.email === me.email ? 'Você' : 'Fixo no servidor');
    return h('div.tm-row', {}, info, chip, rm);
  }
  async function refresh() {
    try {
      const { users } = await api.json('GET', '/api/users');
      listEl.replaceChildren(...users.map(row));
    } catch (e) { listEl.replaceChildren(h('p.hint', {}, 'Não foi possível carregar: ' + e.message)); }
  }
  async function remove(u) {
    try {
      await api.json('DELETE', '/api/admin/users/' + encodeURIComponent(u.email));
      say('Removido: ' + u.name, 'ok'); refresh();
    } catch (e) { say(e.message, 'crit'); }
  }
  async function add() {
    const e = email.value.trim().toLowerCase(), n = name.value.trim(), p = pass.value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { say('Informe um e-mail válido.', 'crit'); email.focus(); return; }
    if (p.length < 10) { say('A senha precisa de pelo menos 10 caracteres.', 'crit'); pass.focus(); return; }
    addBtn.disabled = true; say('Cadastrando…');
    try {
      const { s, i, h: hh } = await hashPassword(p);
      const { user } = await api.json('POST', '/api/admin/users', { email: e, name: n, s, i, h: hh });
      email.value = ''; name.value = ''; pass.value = '';
      say('Usuário ' + user.name + ' cadastrado.', 'ok'); refresh();
    } catch (err) { say(err.message, 'crit'); }
    finally { addBtn.disabled = false; }
  }
  addBtn.addEventListener('click', add);
  pass.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') add(); });
  refresh();

  return h('fieldset.set-group', {}, h('legend', {}, 'Equipe (usuários)'),
    h('p.hint', {}, 'Você cadastra e remove quem acessa o portal. A senha é protegida no navegador antes de sair daqui.'),
    listEl,
    h('div.team-form', {}, email, name, pass, addBtn),
    msg);
}
