// Motor pixel art — plantas dos 4 andares numa grade de 40×26 tiles de 8 px.
// Cada sala: [x0, y0, x1, y1] (paredes inclusas), piso, nome, setor (cor da placa = SECTORS.color), portas e posição da placa.
// Móveis: [tipo, x, y, w?, h?, extra?]. 'desk' com { agent } ou { team } define a mesa de um especialista ou usuário.
// O elevador fica em (35,23) em todos os andares; o ponto de embarque é ELEV_IN.

export const COLS = 40, ROWS = 26;
export const ELEV = [35, 23];
export const ELEV_IN = [36, 22];
export const ENTRY = [20, 25];             // porta da portaria (parede inferior do térreo)

const room = (x0, y0, x1, y1, st, name, sector, doors, sign, color) => ({ x0, y0, x1, y1, st, name, sector, doors, sign, color });

export const LAYOUT = [
  // ------------------------------------------------------------------ Térreo
  {
    rooms: [
      room(0, 0, 19, 10, 'blue', 'Suprimentos & Compras', 'suprimentos', [[10, 10]], [11, 10]),
      room(19, 0, 28, 10, 'concrete', 'Logística', 'logistica', [[23, 10]], [24, 10]),
      room(28, 0, 39, 10, 'wood', 'Copa', null, [[33, 10]], [34, 10], '#6B5A48'),
      room(0, 16, 13, 25, 'green', 'Sala da equipe', 'equipe', [[13, 20]], [1, 16]),
      room(15, 18, 25, 25, 'stone', 'Portaria', null, [[20, 18], [20, 25], [21, 25]], [21, 18], '#5F6B79'),
    ],
    objs: [
      ['desk', 2, 3, 0, 0, { agent: 'suprimentos', mug: 1 }], ['desk', 7, 3, 0, 0, { agent: 'comprador' }], ['desk', 12, 3, 0, 0, { agent: 'estoque' }],
      ['desk', 2, 7, 0, 0, { agent: 'mrp' }], ['desk', 7, 7, 0, 0, { agent: 'contratos', mug: 1 }],
      ['files', 16, 1], ['files', 17, 1], ['printer', 15, 7, 2], ['plant', 18, 9], ['board', 4, 0, 3], ['plant', 1, 1],
      ['rack', 20, 1, 3], ['rack', 24, 1, 3], ['rack', 20, 4, 3], ['rack', 24, 4, 3], ['desk', 21, 7, 0, 0, { agent: 'logistica' }], ['boxes', 26, 8], ['forklift', 26, 6], ['pallet', 24, 7, 1],
      ['counter', 29, 1, 3], ['vending', 38, 1], ['rug', 30, 4, 7, 4, { c: '#3E6A5A' }], ['sofa', 30, 4, 3], ['sofa', 34, 4, 3], ['ctable', 32, 6, 2], ['plant', 38, 9],
      ['desk', 2, 19, 0, 0, { team: 0 }], ['desk', 6, 19, 0, 0, { team: 1 }], ['desk', 10, 19, 0, 0, { team: 2 }], ['plant', 1, 24], ['plant', 12, 24], ['board', 8, 16, 3, 1, { plan: 1 }], ['files', 6, 24], ['files', 7, 24],
      ['rug', 18, 22, 5, 3, { c: '#4F6E8A' }], ['reception', 17, 20, 4], ['plant', 16, 24], ['plant', 24, 24], ['door_main', 20, 25, 2, 1],
      ['cooler', 27, 12], ['plant', 1, 12], ['plant', 38, 12], ['plant', 26, 24], ['elev', 35, 23, 3, 2],
      ['sofa', 29, 16, 3, 1, { c: '#4A6A8A' }], ['ctable', 29, 18, 3], ['armchair', 33, 18], ['plant', 33, 16],
    ],
    pois: [['coffee', 30, 2], ['coffee', 32, 2], ['vending', 37, 2], ['sofa', 31, 7], ['sofa', 35, 7], ['water', 27, 13], ['printer', 15, 8], ['window', 8, 12], ['window', 22, 13], ['sofa', 31, 17]],
    meet: [32, 7],
  },
  // ------------------------------------------------------------------ 1º andar · Jurídico
  {
    rooms: [
      room(0, 0, 11, 10, 'dark', 'Coordenador Jurídico', 'juridico', [[9, 10]], [1, 10]),
      room(11, 0, 28, 10, 'grey', 'Advogados', 'juridico', [[19, 10]], [20, 10]),
      room(28, 0, 39, 10, 'dark', 'Biblioteca', null, [[33, 10]], [34, 10], '#6B4A30'),
      room(0, 15, 16, 25, 'warm', 'Sala de pareceres', 'juridico', [[16, 19]], [1, 15]),
    ],
    objs: [
      ['shelf', 1, 1, 3], ['plant', 10, 1], ['rug', 2, 6, 7, 3], ['bossdesk', 4, 4, 3, 1, { agent: 'coord_juridico' }], ['armchair', 3, 7], ['armchair', 7, 7],
      ['desk', 13, 3, 0, 0, { agent: 'adv_contratual', mug: 1 }], ['desk', 17, 3, 0, 0, { agent: 'adv_trabalhista' }], ['desk', 21, 3, 0, 0, { agent: 'adv_tributario' }],
      ['desk', 13, 7, 0, 0, { agent: 'adv_societario' }], ['desk', 17, 7, 0, 0, { agent: 'adv_ambiental', mug: 1 }],
      ['files', 26, 1], ['files', 27, 1], ['printer', 24, 7, 2], ['plant', 27, 9],
      ['shelf', 29, 1, 3], ['shelf', 32, 1, 3], ['shelf', 35, 1, 3], ['shelf', 30, 5, 3], ['shelf', 34, 5, 3], ['table', 31, 8, 4, 1, { papers: 1 }], ['plant', 38, 9],
      ['rug', 2, 17, 12, 6, { c: '#3E5A7A' }], ['sofa', 2, 18, 3, 1, { c: '#4A6A8A' }], ['sofa', 2, 22, 3, 1, { c: '#4A6A8A' }], ['table', 7, 19, 5, 2, { papers: 1 }], ['plant', 15, 24], ['plant', 1, 24], ['board', 10, 15, 3],
      ['cooler', 20, 12], ['plant', 1, 12], ['plant', 38, 12], ['counter', 24, 24, 3], ['elev', 35, 23, 3, 2],
      ['sofa', 27, 16, 3, 1, { c: '#6B8FB0' }], ['ctable', 27, 18, 3], ['plant', 31, 16], ['shelf', 18, 24, 4], ['plant', 22, 24],
    ],
    pois: [['library', 31, 3], ['library', 36, 3], ['library', 33, 7], ['coffee', 25, 23], ['water', 20, 13], ['printer', 24, 8], ['sofa', 6, 18], ['sofa', 6, 23], ['window', 10, 12], ['sofa', 29, 17], ['library', 20, 23]],
    meet: [9, 21],
  },
  // ------------------------------------------------------------------ 2º andar · Planejamento, Custos, Técnico, Comunicação
  {
    rooms: [
      room(0, 0, 12, 10, 'lilac', 'Planejamento & Dados', 'planejamento', [[10, 10]], [1, 10]),
      room(12, 0, 24, 10, 'teal', 'Financeiro & Custos', 'custos', [[22, 10]], [13, 10]),
      room(24, 0, 39, 10, 'concrete', 'Técnico & Qualidade', 'tecnico', [[36, 10]], [25, 10]),
      room(0, 15, 16, 25, 'mint', 'Comunicação & Documentação', 'comunicacao', [[16, 22]], [1, 15]),
      room(18, 17, 28, 25, 'wood', 'Copa', null, [[23, 17]], [24, 17], '#6B5A48'),
    ],
    objs: [
      ['board', 1, 0, 4, 1, { plan: 1 }], ['tv', 6, 0, 5], ['desk', 2, 3, 0, 0, { agent: 'planejamento' }], ['desk', 7, 3, 0, 0, { agent: 'dados', mug: 1 }],
      ['armchair', 2, 7], ['ctable', 3, 7, 2], ['armchair', 5, 7], ['printer', 8, 7, 2], ['plant', 11, 1], ['plant', 1, 9],
      ['bars', 13, 0, 4], ['desk', 14, 3, 0, 0, { agent: 'custos' }], ['desk', 19, 3, 0, 0, { agent: 'financeiro', mug: 1 }], ['files', 22, 1], ['files', 23, 1],
      ['printer', 14, 7, 2], ['safe', 23, 6], ['plant', 23, 9],
      ['desk', 26, 3, 0, 0, { agent: 'solda' }], ['desk', 30, 3, 0, 0, { agent: 'qualidade' }], ['desk', 34, 3, 0, 0, { agent: 'seguranca' }],
      ['locker', 37, 2, 2, 2], ['ext', 38, 5], ['epi', 26, 7, 5], ['files', 32, 7], ['plant', 38, 9], ['board', 30, 0, 3],
      ['desk', 2, 18, 0, 0, { agent: 'editor' }], ['desk', 7, 18, 0, 0, { agent: 'humanizer', mug: 1 }], ['shelf', 11, 16, 4], ['table', 3, 22, 5, 1, { papers: 1 }],
      ['printer', 12, 20, 2], ['plant', 1, 24], ['plant', 15, 24],
      ['counter', 19, 18, 3], ['cooler', 27, 18], ['table', 21, 21, 4, 1], ['vending', 27, 23, 1, 2], ['plant', 19, 24],
      ['plant', 1, 12], ['plant', 38, 12], ['cooler', 30, 12], ['plant', 30, 24], ['elev', 35, 23, 3, 2],
      ['sofa', 30, 16, 3, 1, { c: '#7E6BB0' }], ['ctable', 30, 18, 3], ['armchair', 34, 18], ['plant', 34, 16],
    ],
    pois: [['coffee', 20, 19], ['coffee', 21, 19], ['water', 26, 18], ['vending', 26, 23], ['chat', 22, 23], ['printer', 8, 8], ['printer', 14, 8],
      ['window', 8, 12], ['window', 25, 13], ['epi', 28, 8], ['curva', 3, 1], ['water', 30, 13], ['sofa', 32, 17]],
    meet: [23, 22],
  },
  // ------------------------------------------------------------------ Cobertura · Diretoria
  {
    rooms: [
      room(0, 0, 14, 11, 'dark', 'Diretor', 'diretoria', [[11, 11]], [1, 11]),
      room(14, 0, 30, 11, 'grey', 'Sala de reunião', 'diretoria', [[22, 11]], [15, 11]),
      room(0, 16, 18, 25, 'warm', 'Lounge', null, [[18, 20]], [1, 16], '#6B5A48'),
      room(20, 16, 33, 25, 'terrace', 'Terraço', null, [[26, 16]], [27, 16], '#4C7A2C'),
    ],
    objs: [
      ['shelf', 1, 1, 3], ['shelf', 10, 1, 3], ['rug', 3, 6, 9, 4], ['bossdesk', 6, 5, 3, 1, { agent: 'diretor' }], ['armchair', 5, 8], ['armchair', 9, 8], ['plant', 1, 10], ['plant', 13, 10],
      ['tv', 19, 0, 6], ['table', 17, 4, 10, 2, { papers: 1 }], ['plant', 15, 1], ['plant', 29, 1], ['plant', 29, 10],
      ['rug', 2, 18, 10, 5, { c: '#5A4A7A' }], ['sofa', 3, 18, 3], ['sofa', 8, 18, 3], ['ctable', 5, 20, 3], ['armchair', 3, 22], ['armchair', 10, 22], ['vending', 17, 17, 1, 2], ['counter', 13, 24, 3], ['plant', 1, 24],
      ['planter', 21, 17, 4], ['planter', 28, 17, 4], ['planter', 21, 24, 11], ['bench', 23, 21, 3], ['bench', 28, 21, 3],
      ['cooler', 34, 12], ['plant', 38, 12], ['plant', 1, 12], ['elev', 35, 23, 3, 2],
    ],
    pois: [['coffee', 14, 23], ['vending', 16, 18], ['sofa', 6, 22], ['terrace', 24, 19], ['terrace', 30, 19], ['terrace', 27, 23], ['water', 34, 13]],
    meet: [21, 6],
    neon: [26.5, 19.4],
  },
];

// Tamanhos padrão (em tiles) quando o móvel não informa w/h
export const SIZE = { desk: [2, 1], bossdesk: [3, 1], elev: [3, 2], files: [1, 1], rack: [3, 1], vending: [1, 2], printer: [2, 1], locker: [2, 2] };
// Móveis que não bloqueiam a passagem (no chão ou na parede)
export const FLAT = new Set(['rug', 'mat']);
export const ON_WALL = new Set(['board', 'tv', 'bars', 'door_main']);
