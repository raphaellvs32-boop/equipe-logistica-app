// Casca do portal: sessão, primeiro acesso, guia lateral, pedidos e ponte com o 3D.
// A interface sobe primeiro; o 3D carrega em paralelo e, se falhar, tudo continua funcionando (§2).
import { api } from './api.js';
import { $, toast, agentName } from './ui/dom.js';
import { scene, loadScene } from './ui/scene-bridge.js';
import { showLogin } from './ui/login.js';
import { openAvatarEditor, loadSchema } from './ui/avatar-editor.js';
import { openSettings, prefs } from './ui/settings.js';
import { mountSidebar } from './ui/sidebar.js';
import { openViewer, closeViewer, downloadDoc } from './ui/viewer.js';
import { docs } from './ui/docs.js';
import { session } from './ui/session.js';
import { users } from './ui/users.js';
import { projects } from './ui/projects.js';
import { mountBoard } from './ui/board.js';
import { mountLibrary } from './ui/library.js';

const K_DESKS = 'predio_desks';
let user = null;          // { email, name, avatar }
let sidebar = null;
let leaving = false;
let board = null, library = null;
const ROUTES = ['predio', 'quadro', 'biblioteca'];
let route = 'predio';

const sceneReady = loadScene($('#scene'), { quality: prefs.quality });
loadSchema();             // pré-carrega o esquema de avatar (characters.js ou reserva)

// ------------------------------------------------------------ sessão
api.onUnauthorized = () => {
  if (user && !leaving) logout('Sua sessão expirou. Entre novamente.', 'warn');
};

async function boot() {
  if (api.token) {
    try {
      const me = await api.json('GET', '/api/me');
      return start(me);
    } catch (e) {
      if (e.status === 401) { api.clear(); return start(await showLogin({ message: 'Sua sessão expirou. Entre novamente.', kind: 'warn' })); }
      return start(await showLogin({ message: e.message, kind: 'crit' }));
    }
  }
  start(await showLogin());
}

async function start(me) {
  leaving = false;
  user = { email: me.email, name: me.name || me.email, admin: !!me.admin, avatar: me.avatar || null };
  session.user = user;
  if (!user.avatar) {
    const a = await openAvatarEditor({ firstTime: true, name: user.name });
    if (!a) return;                       // sessão caiu durante o editor: o login reabre
    user.avatar = a;
  }
  $('#userName').textContent = user.name;
  $('#userMail').textContent = user.email;
  document.body.classList.add('in');
  dispatchEvent(new Event('resize'));       // a área da cena muda (barra do topo e guia)

  sidebar = mountSidebar({ openDoc: (id) => openViewer(id), onSent: () => { if (sidebar?.isMobile && route !== 'predio') sidebar.setOpen(false); } });
  users.load();
  projects.wire();
  docs.refresh().then(() => projects.refresh()).catch((e) => toast('Não foi possível carregar os pedidos: ' + e.message, 'crit'));
  docs.start();
  applyRoute(false);
  toast(`Olá, ${user.name.split(' ')[0]}!`, 'info', 2500);
  entrance();
}

function logout(message = 'Você saiu.', kind = 'info') {
  leaving = true;
  user = null;
  session.user = null;
  api.clear();
  docs.reset();
  users.reset();
  projects.reset();
  board?.destroy(); board = null;
  library?.destroy(); library = null;
  document.body.dataset.route = 'predio';
  $('#work').hidden = true;
  closeViewer();
  document.querySelectorAll('.backdrop').forEach((b) => b.remove());
  document.body.classList.remove('has-dialog', 'in');
  sidebar?.destroy(); sidebar = null;
  scene.forgetUsers();
  hideEntrance();
  showLogin({ message, kind }).then(start);
}

// ------------------------------------------------------------ áreas de trabalho (#predio, #quadro, #biblioteca)
function routeFromHash() {
  const r = location.hash.replace(/^#\/?/, '');
  return ROUTES.includes(r) ? r : null;
}
function applyRoute(focus) {
  if (!user) return;
  const r = routeFromHash() || (location.hash && location.hash !== '#' ? route : 'predio');   // âncoras internas (ex.: #guide) não mudam a área
  const changed = r !== route;
  route = r;
  document.body.dataset.route = r;
  for (const a of document.querySelectorAll('#worknav .wn')) {
    if (a.dataset.route === r) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  $('#work').hidden = r === 'predio';
  $('#boardArea').hidden = r !== 'quadro';
  $('#libArea').hidden = r !== 'biblioteca';
  if (r === 'quadro') {
    board ||= mountBoard($('#boardArea'), { openDoc: (id) => openViewer(id), newTask: () => sidebar?.newTask() });
    board.show();
  } else board?.hide();
  if (r === 'biblioteca') {
    library ||= mountLibrary($('#libArea'), {
      openDoc: (id) => openViewer(id),
      useTemplate: (t) => sidebar?.useTemplate(t),
      download: (id) => downloadDoc(id),
    });
    library.show();
  } else library?.hide();
  if (r === 'predio' && changed) dispatchEvent(new Event('resize'));   // a cena volta a aparecer
  if (focus && changed) (r === 'quadro' ? board : r === 'biblioteca' ? library : null)?.focus();
}
addEventListener('hashchange', () => applyRoute(true));

function renderNavCount() {
  const n = docs.list.filter((d) => !d.part && (d.status === 'pendente_juridico' || d.status === 'pendente_diretor')).length;
  const el = $('#navQuadroCount');
  el.hidden = !n; el.textContent = n;
  $('#navQuadro').setAttribute('aria-label', n ? `Quadro, ${n} aguardando validação ou aval` : 'Quadro');
}
docs.onChange(renderNavCount);

// ------------------------------------------------------------ entrada no prédio
function deskIndex(email) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(K_DESKS) || '[]'); } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  const key = String(email).toLowerCase();
  if (!list.includes(key)) { list.push(key); try { localStorage.setItem(K_DESKS, JSON.stringify(list.slice(-12))); } catch { /* ignora */ } }
  return Math.min(2, Math.max(0, list.indexOf(key) % 3));
}

async function entrance() {
  const ok = await Promise.race([sceneReady, new Promise((r) => setTimeout(() => r(false), 12000))]);
  if (!ok || !user) return;
  const me = user;
  const p = scene.enterUser({ id: me.email, name: me.name, avatar: me.avatar, deskIndex: deskIndex(me.email) });
  if (prefs.skipEntrance) { scene.skipEntrance(); await p; return; }
  showEntrance();
  try { await p; } finally { hideEntrance(); }
}
function showEntrance() { $('#entrance').hidden = false; }
function hideEntrance() { $('#entrance').hidden = true; }
$('#skipEntrance').addEventListener('click', () => { scene.skipEntrance(); hideEntrance(); });

// ------------------------------------------------------------ pedidos concluídos
docs.onTransition((doc, prev) => {
  const title = doc.title ? `“${doc.title}”` : 'O documento';
  if (doc.status === 'concluido') {
    const g = projects.groups().find((x) => x.id === doc.projectId);
    toast(`Parte de ${agentName(doc.agent)} concluída${g ? ` (${g.done}/${g.total})` : ''}.`, 'info', 3500);
    return;
  }
  if (prev === 'revisando' && (doc.status === 'pendente_juridico' || doc.status === 'pendente_diretor')) {
    const juridico = doc.status === 'pendente_juridico';
    scene.deliver(doc.agent, juridico ? 'coord' : 'diretor');
    toast(`${agentName(doc.agent)} revisou ${title}${doc.version ? ` — versão ${doc.version}` : ''} pronta e de volta ${juridico ? 'ao Jurídico' : 'ao Diretor'}.`, 'ok', 7000);
    return;
  }
  if (doc.status === 'pendente_juridico' || doc.status === 'pendente_diretor') {
    const juridico = doc.status === 'pendente_juridico';
    scene.deliver(doc.agent, juridico ? 'coord' : 'diretor');
    toast(`${doc.projectId ? 'Projeto consolidado: ' : ''}${title} ficou pronto — ${agentName(doc.agent)} levou ao ${juridico ? 'Coordenador Jurídico (aguardando validação)' : 'Diretor (aguardando aval)'}.`, 'ok', 7000);
  } else if (doc.status === 'erro') {
    toast(`Falha ao ${prev === 'revisando' ? 'revisar' : 'gerar'} ${title}${doc.error ? ': ' + doc.error : '.'} Abra o documento para tentar de novo.`, 'crit', 10000);
  }
});

// ------------------------------------------------------------ topo
$('#gearBtn').addEventListener('click', () => {
  if (!user) return;
  openSettings({
    user,
    onLogout: () => logout('Você saiu.'),
    onEditAvatar: async () => {
      const a = await openAvatarEditor({ avatar: user.avatar });
      if (a && user) { user.avatar = a; scene.updateUserAvatar(user.email, a); }
    },
  });
});

boot();
