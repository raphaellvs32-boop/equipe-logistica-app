// Casca do portal: sessão, primeiro acesso, guia lateral, pedidos e ponte com o 3D.
// A interface sobe primeiro; o 3D carrega em paralelo e, se falhar, tudo continua funcionando (§2).
import { api } from './api.js';
import { $, toast, agentName } from './ui/dom.js';
import { scene, loadScene } from './ui/scene-bridge.js';
import { showLogin } from './ui/login.js';
import { openAvatarEditor, loadSchema } from './ui/avatar-editor.js';
import { openSettings, prefs } from './ui/settings.js';
import { mountSidebar } from './ui/sidebar.js';
import { openViewer, closeViewer } from './ui/viewer.js';
import { docs } from './ui/docs.js';

const K_DESKS = 'predio_desks';
let user = null;          // { email, name, avatar }
let sidebar = null;
let leaving = false;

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
  user = { email: me.email, name: me.name || me.email, avatar: me.avatar || null };
  if (!user.avatar) {
    const a = await openAvatarEditor({ firstTime: true, name: user.name });
    if (!a) return;                       // sessão caiu durante o editor: o login reabre
    user.avatar = a;
  }
  $('#userName').textContent = user.name;
  $('#userMail').textContent = user.email;
  document.body.classList.add('in');
  dispatchEvent(new Event('resize'));       // a área da cena muda (barra do topo e guia)

  sidebar = mountSidebar({ openDoc: (id) => openViewer(id) });
  docs.refresh().catch((e) => toast('Não foi possível carregar os pedidos: ' + e.message, 'crit'));
  docs.start();
  toast(`Olá, ${user.name.split(' ')[0]}!`, 'info', 2500);
  entrance();
}

function logout(message = 'Você saiu.', kind = 'info') {
  leaving = true;
  user = null;
  api.clear();
  docs.reset();
  closeViewer();
  document.querySelectorAll('.backdrop').forEach((b) => b.remove());
  document.body.classList.remove('has-dialog', 'in');
  sidebar?.destroy(); sidebar = null;
  scene.forgetUsers();
  hideEntrance();
  showLogin({ message, kind }).then(start);
}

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
docs.onTransition((doc) => {
  const title = doc.title ? `“${doc.title}”` : 'O documento';
  if (doc.status === 'pendente_juridico' || doc.status === 'pendente_diretor') {
    const juridico = doc.status === 'pendente_juridico';
    scene.deliver(doc.agent, juridico ? 'coord' : 'diretor');
    toast(`${title} ficou pronto — ${agentName(doc.agent)} levou ao ${juridico ? 'Coordenador Jurídico (aguardando validação)' : 'Diretor (aguardando aval)'}.`, 'ok', 7000);
  } else if (doc.status === 'erro') {
    toast(`Falha ao gerar ${title}${doc.error ? ': ' + doc.error : '.'} Abra em Pedidos para tentar de novo.`, 'crit', 10000);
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
