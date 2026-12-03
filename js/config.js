// Configuração compartilhada do Prédio. Dono: coordenação (não editar sem combinar).
// Os ids de agentes batem com o worker.js.

// URL do backend (Cloudflare Worker). Preencha para não precisar informar no login.
// Site e API são servidos pelo mesmo Worker; então o backend é o próprio endereço do site.
export const DEFAULT_BACKEND = typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? location.origin : '';

export const FLOORS = [
  { id: 0, name: 'Térreo',    sub: 'Portaria · Suprimentos & Logística' },
  { id: 1, name: '1º andar',  sub: 'Jurídico' },
  { id: 2, name: '2º andar',  sub: 'Planejamento, Custos & Técnico' },
  { id: 3, name: 'Cobertura', sub: 'Diretoria' },
];

// Cores de setor (paleta de data-viz do design system)
export const SECTORS = [
  { id: 'equipe',       floor: 0, name: 'Sala da equipe',              color: '#84BD00' },
  { id: 'suprimentos',  floor: 0, name: 'Suprimentos & Compras',       color: '#2F6F8A' },
  { id: 'logistica',    floor: 0, name: 'Logística',                   color: '#D99A2B' },
  { id: 'juridico',     floor: 1, name: 'Jurídico',                    color: '#3A424D' },
  { id: 'planejamento', floor: 2, name: 'Planejamento & Dados',        color: '#7E6BB0' },
  { id: 'custos',       floor: 2, name: 'Financeiro & Custos',         color: '#5FA8A0' },
  { id: 'tecnico',      floor: 2, name: 'Técnico & Qualidade',         color: '#C0566B' },
  { id: 'comunicacao',  floor: 2, name: 'Comunicação & Documentação',  color: '#84BD00' },
  { id: 'diretoria',    floor: 3, name: 'Diretoria',                   color: '#8A6420' },
];

// Aparência no esquema de avatar (ver docs/ARQUITETURA.md §3)
const A = (skin, hairColor, hairLength, hairType, top, topColor, bottom, extra = {}) =>
  ({ skin, hairColor, hairLength, hairType, top, topColor, bottom, bottomColor: '#2C313A', beard: false, glasses: false, headset: false, ...extra });

export const AGENTS = [
  // ---- Térreo · Suprimentos & Compras / Logística
  { id: 'suprimentos',  name: 'Suprimentos',  sector: 'suprimentos', look: A('#E0AC7E', '#5A3A22', 'short', 'straight', 'shirt',     '#8FBFE0', 'pants', { beard: true, headset: true }) },
  { id: 'comprador',    name: 'Comprador',    sector: 'suprimentos', look: A('#F2C9A2', '#5A3A22', 'short', 'straight', 'shirt_tie', '#33373F', 'pants') },
  { id: 'estoque',      name: 'Estoque',      sector: 'suprimentos', look: A('#F2C9A2', '#C9A24B', 'long',  'ponytail', 'blouse',    '#5FAE9E', 'pants') },
  { id: 'mrp',          name: 'MRP',          sector: 'suprimentos', look: A('#E0AC7E', '#8A8F98', 'buzz',  'straight', 'shirt',     '#B9C0C8', 'pants', { glasses: true }) },
  { id: 'contratos',    name: 'Contratos',    sector: 'suprimentos', look: A('#F2C9A2', '#241A14', 'short', 'wavy',     'shirt',     '#5B7FA6', 'pants', { headset: true }) },
  { id: 'logistica',    name: 'Logística',    sector: 'logistica',   look: A('#95603C', '#241A14', 'short', 'coily',    'tshirt',    '#D1A93F', 'pants', { beard: true }) },
  // ---- 1º andar · Jurídico
  { id: 'coord_juridico',  name: 'Coordenador Jurídico',          short: 'Coord. Jurídico', sector: 'juridico', look: A('#C68A5E', '#8A8F98', 'short',  'straight', 'shirt_tie', '#27314A', 'pants', { beard: true }) },
  { id: 'adv_contratual',  name: 'Adv. Contratual',               short: 'Contratual',      sector: 'juridico', look: A('#F2C9A2', '#5A3A22', 'long',   'wavy',     'blazer',    '#33373F', 'skirt') },
  { id: 'adv_trabalhista', name: 'Adv. Trabalhista',              short: 'Trabalhista',     sector: 'juridico', look: A('#E0AC7E', '#241A14', 'short',  'straight', 'shirt_tie', '#5B6672', 'pants') },
  { id: 'adv_tributario',  name: 'Adv. Tributário',               short: 'Tributário',      sector: 'juridico', look: A('#95603C', '#241A14', 'buzz',   'coily',    'shirt_tie', '#27314A', 'pants', { beard: true }) },
  { id: 'adv_societario',  name: 'Adv. Societário & Compliance',  short: 'Societário',      sector: 'juridico', look: A('#F2C9A2', '#7A3B2A', 'medium', 'bun',      'blazer',    '#33373F', 'pants', { glasses: true }) },
  { id: 'adv_ambiental',   name: 'Adv. Ambiental',                short: 'Ambiental',       sector: 'juridico', look: A('#C68A5E', '#5A3A22', 'long',   'curly',    'blouse',    '#6EA06A', 'pants') },
  // ---- 2º andar · Planejamento, Custos, Técnico, Comunicação
  { id: 'planejamento', name: 'Planejamento', sector: 'planejamento', look: A('#C68A5E', '#241A14', 'short',  'straight', 'shirt',  '#EEF1F4', 'pants', { beard: true }) },
  { id: 'dados',        name: 'Dados',        sector: 'planejamento', look: A('#C68A5E', '#241A14', 'medium', 'curly',    'tshirt', '#6EA06A', 'pants', { headset: true }) },
  { id: 'custos',       name: 'Custos',       sector: 'custos',       look: A('#E0AC7E', '#7A3B2A', 'long',   'straight', 'blouse', '#B9A7D6', 'skirt') },
  { id: 'financeiro',   name: 'Financeiro',   sector: 'custos',       look: A('#C68A5E', '#8A8F98', 'short',  'straight', 'blazer', '#27314A', 'pants', { glasses: true }) },
  { id: 'solda',        name: 'Solda',        sector: 'tecnico',      look: A('#95603C', '#241A14', 'short',  'straight', 'tshirt', '#D98F84', 'pants', { beard: true }) },
  { id: 'qualidade',    name: 'Qualidade',    sector: 'tecnico',      look: A('#F2C9A2', '#5A3A22', 'long',   'ponytail', 'blouse', '#9C5361', 'pants') },
  { id: 'seguranca',    name: 'Segurança',    sector: 'tecnico',      look: A('#C68A5E', '#8A8F98', 'short',  'straight', 'shirt',  '#8FBFE0', 'pants') },
  { id: 'editor',       name: 'Editor',       sector: 'comunicacao',  look: A('#E0AC7E', '#5A3A22', 'short',  'wavy',     'shirt',  '#EEF1F4', 'pants', { beard: true, glasses: true }) },
  { id: 'humanizer',    name: 'Humanizer',    sector: 'comunicacao',  look: A('#F2C9A2', '#241A14', 'long',   'straight', 'dress',  '#D1A93F', 'pants') },
  // ---- Cobertura · Diretoria
  { id: 'diretor',      name: 'Diretor',      sector: 'diretoria',    look: A('#E0AC7E', '#8A8F98', 'short',  'straight', 'shirt_tie', '#33373F', 'pants') },
];
// andar de cada agente = andar do seu setor
for (const a of AGENTS) a.floor = SECTORS.find((s) => s.id === a.sector).floor;

export const DOCTYPES = [
  { id: 'nova',    name: 'Nova Solicitação' },
  { id: 'etc',     name: 'ETC — Especificação Técnica de Compra' },
  { id: 'viab',    name: 'Análise de Viabilidade' },
  { id: 'fin',     name: 'Análise Financeira' },
  { id: 'inov',    name: 'Relatório de Inovação' },
  { id: 'hist',    name: 'Histograma de Recursos' },
  { id: 'parecer', name: 'Parecer Jurídico' },
  { id: 'minuta',  name: 'Minuta (contrato/aditivo)' },
  { id: 'rel',     name: 'Relatório (livre)' },
];

export const OUTPUTS = [
  { id: 'word',  name: 'Word (.docx)' },
  { id: 'excel', name: 'Excel (.xlsx)' },
  { id: 'pptx',  name: 'PowerPoint (.pptx)' },
  { id: 'html',  name: 'HTML' },
  { id: 'pdf',   name: 'PDF (imprimir)' },
  { id: 'audio', name: 'Áudio (.mp3)' },
  { id: 'video', name: 'Vídeo (.webm)' },
];

export const STATUS = {
  gerando: 'Gerando…',
  erro: 'Erro na geração',
  pendente_juridico: 'Aguardando Jurídico',
  pendente_diretor: 'Aguardando Diretor',
  aprovado: 'Aprovado',
  devolvido: 'Devolvido',
  revisando: 'Revisando…',
  concluido: 'Parte concluída',
};
