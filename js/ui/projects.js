// Pedidos para vários especialistas (projetos, §12.3): criação, acompanhamento das partes e consolidação.
// Quando todas as partes ficam "concluido", quem pediu chama /consolidate e dispara a geração do consolidado.
import { api, startRun } from '../api.js';
import { docs } from './docs.js';
import { session } from './session.js';
import { scene } from './scene-bridge.js';
import { toast, agentById } from './dom.js';

const byId = new Map();
const consolidating = new Set();
let wired = false;

const sectorOf = (agentId) => agentById[agentId]?.sector || 'equipe';

export const projects = {
  get(id) { return byId.get(id); },
  put(p) { if (p?.id) byId.set(p.id, { ...(byId.get(p.id) || {}), ...p }); },
  reset() { byId.clear(); consolidating.clear(); },

  async refresh() {
    try {
      const j = await api.json('GET', '/api/projects');
      const list = Array.isArray(j) ? j : (j.projects || []);
      list.forEach((p) => this.put(p));
      check();
    } catch (e) { console.info('[projetos]', e.message); }
  },

  /** Grupos com partes carregadas: [{ id, project, parts, consolidated, total }] */
  groups() {
    const map = new Map();
    for (const d of docs.list) {
      if (!d.projectId) continue;
      const g = map.get(d.projectId) || { id: d.projectId, project: byId.get(d.projectId) || null, parts: [], consolidated: null };
      if (d.part) g.parts.push(d); else g.consolidated = d;
      map.set(d.projectId, g);
    }
    for (const g of map.values()) {
      const p = g.project;
      if (!g.consolidated && p?.consolidatedId) g.consolidated = docs.get(p.consolidatedId) || null;
      g.total = Math.max(g.parts.length, p?.agents?.length || 0);
      g.done = g.parts.filter((x) => x.status === 'concluido').length;
    }
    return [...map.values()];
  },

  /** POST /api/projects + geração de cada parte. */
  async create(body) {
    const j = await api.json('POST', '/api/projects', body);
    const project = j.project || {};
    this.put({ ...project, agents: project.agents || body.agents, title: project.title || body.title, createdBy: project.createdBy || session.email });
    for (const d of j.parts || []) {
      docs.put({ output: body.output, ...d, part: true, projectId: d.projectId || project.id });
      startRun(d.id);
    }
    scene.meeting(sectorOf(body.agents[0]));
    return j;
  },

  wire() {
    if (wired) return;
    wired = true;
    docs.onChange(check);
  },
};

function mine(g) {
  const by = g.project?.createdBy || g.parts[0]?.createdBy;
  return !by || by === session.email;
}

function check() {
  if (!session.user) return;
  for (const g of projects.groups()) {
    if (g.consolidated || consolidating.has(g.id) || !g.parts.length || !mine(g)) continue;
    if (g.parts.length < g.total || !g.parts.every((p) => p.status === 'concluido')) continue;
    consolidate(g);
  }
}

async function consolidate(g) {
  consolidating.add(g.id);
  try {
    const j = await api.json('POST', `/api/projects/${encodeURIComponent(g.id)}/consolidate`);
    if (j.project) projects.put(j.project);
    const doc = j.doc || j.consolidated;
    if (!doc?.id) throw new Error('resposta sem o documento consolidado');
    projects.put({ id: g.id, consolidatedId: doc.id });
    docs.put({ ...doc, projectId: doc.projectId || g.id, part: false });
    if (doc.status === 'gerando') {
      startRun(doc.id);
      scene.meeting(sectorOf(doc.agent || g.parts[0]?.agent));
      const t = g.project?.title ? `“${g.project.title}”` : 'do projeto';
      toast(`Todas as partes ${t} ficaram prontas — consolidando num documento único.`, 'info', 6000);
    }
  } catch (e) {
    consolidating.delete(g.id);
    if (e.status === 409 && e.code === 'busy') { setTimeout(check, 2000); return; }   // trava ocupada: tenta de novo
    if (e.status !== 409) toast('Não foi possível consolidar o projeto: ' + e.message, 'crit');
  }
}
