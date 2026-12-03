// Avatar plano em vetor — mesmo desenho do Estúdio de avatares aprovado (estilo "Plano").
// Recebe o esquema de avatar do portal (docs/ARQUITETURA.md §3) e converte para os estilos do estúdio.
// Só usa valores validados (cores #RRGGBB e opções fixas), então o SVG gerado é seguro para innerHTML.
// ------------------------------------------------------------ dados
const SKINS=[
  {id:'plano',name:'Plano',desc:'Cores chapadas, sem contorno, com brilho no cabelo.'},
  {id:'contorno',name:'Contorno',desc:'Traço escuro em volta e sombra lateral no rosto.'},
  {id:'suave',name:'Suave',desc:'Degradês leves e luz vinda do alto.'},
  {id:'mini',name:'Minimalista',desc:'Formas maiores, sem orelhas, em quadro arredondado.'},
];
const SKIN_TONES=['#F6D7C3','#F2C9A2','#E8B48A','#D99E72','#C68A5E','#A86B45','#8A5233','#5E3622'];
const HAIR_COLORS=['#1F1A17','#3B2A20','#5A3A22','#7A3B2A','#A0522D','#C9A24B','#E3C77A','#8A8F98','#D9D9D9','#7E6BB0'];
const TOP_COLORS=['#A8372E','#27314A','#33373F','#2F6F8A','#6EA06A','#D1A93F','#EEF1F4','#9C5361','#84BD00','#B9A7D6'];
const BGS=['#8FCBEB','#EAD9CB','#CFE3B0','#D8CCEA','#F3D3B8','#BFDCD6','#F4F4F0'];
const HAIRS=[['careca','Careca'],['raspado','Raspado'],['curto','Curto'],['topete','Topete'],['ondulado','Curto ondulado'],['chanel','Médio liso'],['longo','Longo liso'],['longo_ond','Longo ondulado'],['cachos','Cacheado'],['cachos_longo','Cacheado longo'],['crespo_curto','Crespo curto'],['black','Black power'],['coque','Coque'],['rabo','Rabo de cavalo'],['tranca','Trança lateral'],['franja','Franja reta']];
const BEARDS=[['nenhuma','Nenhuma'],['barba','Barba'],['cavanhaque','Cavanhaque'],['bigode','Bigode'],['rala','Barba rala']];
const TOPS=[['camiseta','Camiseta'],['camisa','Camisa'],['social','Social com gravata'],['blazer','Blazer'],['blusa','Blusa decote V'],['vestido','Vestido'],['polo','Polo'],['moletom','Moletom'],['colete','Colete de segurança']];
const FACES=[['sem','Sem traços'],['simples','Traços simples']];
const GLASSES=[['nenhum','Nenhum'],['redondo','Redondo'],['quadrado','Quadrado']];
const DEFAULT={skin:'#C68A5E',hair:'curto',hairColor:'#3B2A20',face:'sem',beard:'nenhuma',top:'camisa',topColor:'#2F6F8A',glasses:'nenhum',headset:false,earring:false,bg:'#8FCBEB'};
const PRESETS=[
  ['Raphael',{skin:'#C68A5E',hair:'topete',hairColor:'#1F1A17',beard:'barba',top:'camisa',topColor:'#2F6F8A',bg:'#8FCBEB'}],
  ['Ana',{skin:'#F2C9A2',hair:'longo_ond',hairColor:'#5A3A22',top:'blusa',topColor:'#9C5361',bg:'#EAD9CB',earring:true}],
  ['Carla',{skin:'#8A5233',hair:'black',hairColor:'#1F1A17',top:'blazer',topColor:'#27314A',bg:'#CFE3B0',earring:true}],
  ['Bruno',{skin:'#E8B48A',hair:'raspado',hairColor:'#3B2A20',beard:'cavanhaque',top:'polo',topColor:'#84BD00',bg:'#D8CCEA',glasses:'quadrado'}],
  ['Júlia',{skin:'#D99E72',hair:'coque',hairColor:'#1F1A17',top:'social',topColor:'#33373F',bg:'#F3D3B8'}],
  ['Marcos',{skin:'#5E3622',hair:'crespo_curto',hairColor:'#1F1A17',beard:'barba',top:'colete',topColor:'#EEF1F4',bg:'#BFDCD6',headset:true}],
  ['Lia',{skin:'#F6D7C3',hair:'rabo',hairColor:'#C9A24B',top:'moletom',topColor:'#B9A7D6',bg:'#8FCBEB',glasses:'redondo'}],
  ['Seu Jorge',{skin:'#C68A5E',hair:'careca',hairColor:'#8A8F98',beard:'bigode',top:'social',topColor:'#27314A',bg:'#F4F4F0',glasses:'quadrado'}],
];
const HEX=/^#[0-9a-fA-F]{6}$/;
function norm(c){const o={...DEFAULT,...c};for(const k of ['skin','hairColor','topColor','bg'])if(!HEX.test(o[k]))o[k]=DEFAULT[k];
  const ok=(v,list)=>list.some(x=>x[0]===v);if(!ok(o.hair,HAIRS))o.hair=DEFAULT.hair;if(!ok(o.beard,BEARDS))o.beard='nenhuma';if(!ok(o.top,TOPS))o.top=DEFAULT.top;if(!ok(o.face,FACES))o.face='sem';if(!ok(o.glasses,GLASSES))o.glasses='nenhum';o.headset=!!o.headset;o.earring=!!o.earring;return o;}
function shade(hex,a){const n=parseInt(hex.slice(1),16),f=c=>Math.max(0,Math.min(255,Math.round(c+a*255)));return '#'+((1<<24)|(f(n>>16)<<16)|(f((n>>8)&255)<<8)|f(n&255)).toString(16).slice(1);}
const lum=h=>{const n=parseInt(h.slice(1),16);return (0.299*(n>>16)+0.587*((n>>8)&255)+0.114*(n&255))/255;};
const mx=d=>d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g,(m,x,y)=>(200-+x)+' '+y); // espelha caminho em x

// ------------------------------------------------------------ geometria (caixa 200×200)
const P=(d)=>`<path d="${d}"/>`, C=(x,y,r)=>`<circle cx="${x}" cy="${y}" r="${r}"/>`;
function cloud(cx,cy,rx,ry,r,from,to,step){let s='';for(let t=from;t<=to;t+=step){const a=t*Math.PI/180;s+=C((cx+rx*Math.cos(a)).toFixed(1),(cy+ry*Math.sin(a)).toFixed(1),r);}return s;}
// devolve {back, front, shine} em SVG (sem cor)
function hairShapes(style){
  const sidePart='M64 106 C58 62 80 44 104 44 C127 44 143 61 137 106 C134 86 128 72 116 64 C108 75 91 83 70 88 C67 94 65 100 64 106 Z';
  const slick='M66 96 C62 58 81 47 100 47 C119 47 138 58 134 96 C130 76 117 65 100 64 C83 65 70 76 66 96 Z';
  switch(style){
    case 'careca':return {back:'',front:'',shine:''};
    case 'raspado':return {back:'',front:P('M67 92 C66 59 82 49 100 49 C118 49 134 59 133 92 C129 72 117 63 100 63 C83 63 71 72 67 92 Z'),shine:'',soft:true};
    case 'curto':return {back:'',front:P('M65 98 C60 60 78 44 104 45 C128 46 141 62 136 98 C133 86 130 76 122 70 C110 77 92 79 76 75 C70 81 67 89 65 98 Z'),shine:'M84 55 C95 50 109 50 120 56'};
    case 'topete':return {back:'',front:P('M65 97 C58 62 70 40 98 35 C113 29 133 30 143 42 C137 42 133 44 133 47 C141 57 140 79 135 97 C132 83 126 73 116 69 C102 75 84 75 72 73 C68 79 66 87 65 97 Z'),shine:'M86 46 C100 37 118 36 132 41'};
    case 'ondulado':return {back:'',front:P('M65 98 C60 60 78 44 104 45 C128 46 141 62 136 98 C134 88 129 80 121 76 C116 83 108 81 104 74 C98 81 90 81 86 74 C80 81 72 84 65 98 Z'),shine:'M84 55 C95 50 109 50 120 56'};
    case 'franja':return {back:P('M62 92 C58 50 80 40 100 40 C120 40 142 50 138 92 L140 132 L60 132 Z'),front:P('M64 98 C60 56 80 44 100 44 C120 44 140 56 136 98 L136 76 C120 72 80 72 64 76 Z'),shine:'M80 54 C92 49 108 49 120 54'};
    case 'chanel':return {back:P('M62 92 C58 50 80 40 100 40 C120 40 142 50 138 92 L141 128 C133 135 122 133 116 127 L84 127 C78 133 67 135 59 128 Z'),front:P(sidePart),shine:'M80 56 C92 49 106 48 118 52'};
    case 'longo':return {back:P('M60 92 C56 48 80 38 100 38 C120 38 144 48 140 92 L147 174 C129 183 71 183 53 174 Z'),front:P(sidePart)+P('M66 98 C61 126 63 152 57 175 C61 181 70 181 73 176 C75 152 73 126 73 104 Z')+P('M134 98 C139 126 137 152 143 175 C139 181 130 181 127 176 C125 152 127 126 127 104 Z'),shine:'M80 56 C92 49 106 48 118 52'};
    case 'longo_ond':{const L='M66 100 C58 116 70 128 62 144 C56 157 66 168 59 180 L73 180 C79 167 69 157 75 144 C81 130 71 117 73 104 Z';
      return {back:P('M60 92 C54 48 80 38 100 38 C122 38 146 48 140 92 C150 108 138 122 146 140 C154 158 142 177 128 181 L72 181 C58 177 46 158 54 140 C62 122 50 108 60 92 Z'),front:P(sidePart)+P(L)+P(mx(L)),shine:'M80 56 C92 49 106 48 118 52'};}
    case 'cachos':return {back:`<ellipse cx="100" cy="92" rx="47" ry="46"/>`+cloud(100,92,48,46,15,-200,20,20),front:P('M64 94 C60 58 80 44 100 44 C120 44 140 58 136 94 Q133 80 126 78 Q121 68 112 73 Q106 63 98 71 Q90 64 84 73 Q76 69 72 80 Q66 84 64 94 Z'),curls:true};
    case 'cachos_longo':return {back:`<ellipse cx="100" cy="108" rx="50" ry="64"/>`+cloud(100,108,50,64,15,-210,30,17),front:P('M64 94 C60 58 80 44 100 44 C120 44 140 58 136 94 Q133 80 126 78 Q121 68 112 73 Q106 63 98 71 Q90 64 84 73 Q76 69 72 80 Q66 84 64 94 Z'),curls:true};
    case 'crespo_curto':return {back:'',front:P('M66 90 C62 56 80 44 100 44 C120 44 138 56 134 90 C128 72 116 65 100 65 C84 65 72 72 66 90 Z')+cloud(100,70,33,22,7,-180,0,15),curls:true,tight:true};
    case 'black':return {back:`<ellipse cx="100" cy="76" rx="58" ry="50"/>`+cloud(100,76,60,50,11,-215,35,11),front:P('M66 88 C64 60 82 50 100 50 C118 50 136 60 134 88 C126 74 114 68 100 68 C86 68 74 74 66 88 Z'),curls:true,tight:true};
    case 'coque':return {back:'',front:P(slick)+C(100,36,17),shine:'M84 56 C94 51 106 51 116 56',bun:true};
    case 'rabo':return {back:P('M122 62 C156 64 166 110 152 152 C150 126 144 102 126 86 Z'),front:P(slick),shine:'M84 56 C94 51 106 51 116 56'};
    case 'tranca':return {back:P('M62 92 C58 50 80 40 100 40 C120 40 142 50 138 92 L136 110 L64 110 Z'),front:P(sidePart)+[0,1,2,3,4].map(i=>`<ellipse cx="${136-i*1.5}" cy="${112+i*14}" rx="9" ry="9"/>`).join('')+`<ellipse cx="128" cy="184" rx="5" ry="7"/>`,shine:'M80 56 C92 49 106 48 118 52',braid:true};
  }
  return {back:'',front:'',shine:''};
}
const HEAD=`<ellipse cx="100" cy="91" rx="34" ry="37.5"/>`;
const EARS=C(67,96,7)+C(133,96,7);
const NECK=P('M86 114 L114 114 L114 146 C110 154 90 154 86 146 Z');
const BODY=P('M28 200 C28 168 58 150 100 150 C142 150 172 168 172 200 Z');
function beardShape(b){switch(b){
  case 'barba':return P('M67 94 C66 128 84 141 100 141 C116 141 134 128 133 94 C129 110 120 116 112 116 C108 112 92 112 88 116 C80 116 71 110 67 94 Z');
  case 'rala':return P('M68 98 C68 126 85 138 100 138 C115 138 132 126 132 98 C128 112 120 118 112 118 C108 115 92 115 88 118 C80 118 72 112 68 98 Z');
  case 'cavanhaque':return P('M89 119 C91 133 109 133 111 119 C105 123 95 123 89 119 Z')+P('M86 113 C92 107 98 109 100 111 C102 109 108 107 114 113 C108 116 92 116 86 113 Z');
  case 'bigode':return P('M84 113 C90 105 98 107 100 110 C102 107 110 105 116 113 C109 117 91 117 84 113 Z');
  default:return '';}}
function clothes(t,col,skinD){const d=shade(col,-.16),l=shade(col,.16),W='#F4F1EA';
  switch(t){
  case 'camiseta':return `<path d="M84 151 C88 163 112 163 116 151" fill="none" stroke="${d}" stroke-width="5" stroke-linecap="round"/>`;
  case 'camisa':return `<path d="M84 150 L100 166 L92 176 Z" fill="${l}"/><path d="M116 150 L100 166 L108 176 Z" fill="${l}"/><path d="M100 166 L100 200" stroke="${d}" stroke-width="2"/><circle cx="100" cy="180" r="2" fill="${d}"/><circle cx="100" cy="192" r="2" fill="${d}"/>`;
  case 'polo':return `<path d="M84 150 L100 162 L90 172 Z" fill="${l}"/><path d="M116 150 L100 162 L110 172 Z" fill="${l}"/><path d="M100 162 L100 180" stroke="${d}" stroke-width="2"/><circle cx="100" cy="168" r="2" fill="${d}"/><circle cx="100" cy="176" r="2" fill="${d}"/>`;
  case 'social':return `<path d="M82 151 L100 168 L118 151 L116 200 L84 200 Z" fill="${W}"/><path d="M82 150 L100 168 L91 178 Z" fill="#fff"/><path d="M118 150 L100 168 L109 178 Z" fill="#fff"/><path d="M96 168 L104 168 L107 194 L100 200 L93 194 Z" fill="#9C2F35"/><path d="M96 168 L104 168 L102 174 L98 174 Z" fill="#7d2228"/>`;
  case 'blazer':return `<path d="M84 152 L100 168 L116 152 L112 200 L88 200 Z" fill="${W}"/><path d="M84 150 L100 168 L92 177 Z" fill="#fff"/><path d="M116 150 L100 168 L108 177 Z" fill="#fff"/><path d="M76 156 L92 200 L82 200 L70 162 Z" fill="${d}"/><path d="M124 156 L108 200 L118 200 L130 162 Z" fill="${d}"/>`;
  case 'blusa':return `<path d="M84 150 L100 172 L116 150 Z" fill="${skinD}"/><path d="M83 150 L100 174 L117 150" fill="none" stroke="${d}" stroke-width="4" stroke-linejoin="round"/>`;
  case 'vestido':return `<path d="M78 154 C82 172 118 172 122 154 Z" fill="${skinD}"/><path d="M77 154 C81 174 119 174 123 154" fill="none" stroke="${d}" stroke-width="4"/><path d="M80 152 L86 170" stroke="${d}" stroke-width="5"/><path d="M120 152 L114 170" stroke="${d}" stroke-width="5"/>`;
  case 'moletom':return `<path d="M64 162 C70 146 84 146 86 152 C90 164 110 164 114 152 C116 146 130 146 136 162 C126 172 74 172 64 162 Z" fill="${d}"/><path d="M92 163 L90 186" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/><path d="M108 163 L110 186" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`;
  case 'colete':return `<path d="M84 151 C88 163 112 163 116 151" fill="none" stroke="${d}" stroke-width="5"/><path d="M50 166 C58 156 72 152 82 152 L92 200 L46 200 Z" fill="#F07A1A"/><path d="M150 166 C142 156 128 152 118 152 L108 200 L154 200 Z" fill="#F07A1A"/><path d="M50 182 L90 182 L91 190 L48 190 Z" fill="#E8EDF2"/><path d="M150 182 L110 182 L109 190 L152 190 Z" fill="#E8EDF2"/>`;
  }return '';}

// ------------------------------------------------------------ desenho por estilo
let uid=0;
function avatar(c,skin){
  c=norm(c);const id='a'+(++uid),OUT='#2A2230';
  const skinD=shade(c.skin,-.12),hairL=shade(c.hairColor,lum(c.hairColor)<.25?.16:.12),hs=hairShapes(c.hair);
  const mini=skin==='mini',grad=skin==='suave',line=skin==='contorno';
  const fill=(kind,base)=>grad?`url(#${id}${kind})`:base;
  const out=(els,w=6)=>line&&els?`<g fill="${OUT}" stroke="${OUT}" stroke-width="${w}" stroke-linejoin="round">${els}</g>`:'';
  const g=(els,f,extra='')=>els?`<g fill="${f}"${extra}>${els}</g>`:'';
  let defs=`<clipPath id="${id}clip">${mini?'<rect x="0" y="0" width="200" height="200" rx="44"/>':'<circle cx="100" cy="100" r="100"/>'}</clipPath><clipPath id="${id}face">${HEAD}</clipPath>`;
  if(grad)defs+=`<radialGradient id="${id}s" cx="88" cy="74" r="62" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${shade(c.skin,.08)}"/><stop offset="1" stop-color="${shade(c.skin,-.06)}"/></radialGradient>`
    +`<linearGradient id="${id}h" x1="0" y1="30" x2="0" y2="190" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${hairL}"/><stop offset=".55" stop-color="${c.hairColor}"/><stop offset="1" stop-color="${shade(c.hairColor,-.06)}"/></linearGradient>`
    +`<linearGradient id="${id}t" x1="0" y1="150" x2="0" y2="200" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${shade(c.topColor,.08)}"/><stop offset="1" stop-color="${shade(c.topColor,-.08)}"/></linearGradient>`
    +`<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="200" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${shade(c.bg,.06)}"/><stop offset="1" stop-color="${shade(c.bg,-.06)}"/></linearGradient>`;
  let s='';
  s+=mini?`<rect x="0" y="0" width="200" height="200" fill="${c.bg}"/>`:`<circle cx="100" cy="100" r="100" fill="${fill('b',c.bg)}"/>`;
  let scene='';
  // cabelo de trás
  scene+=out(hs.back,7)+g(hs.back,fill('h',c.hairColor));
  // corpo e roupa
  scene+=out(BODY)+g(BODY,fill('t',c.topColor))+clothes(c.top,c.topColor,skinD);
  // pescoço, orelhas, cabeça
  scene+=out(NECK)+g(NECK,skinD);
  if(grad)scene+=`<ellipse cx="100" cy="128" rx="18" ry="7" fill="#000" opacity=".12"/>`;
  if(!mini)scene+=out(EARS)+g(EARS,skinD);
  scene+=out(HEAD)+g(HEAD,fill('s',c.skin));
  if(line)scene+=`<path d="M118 54 C140 70 140 112 116 128 C126 104 126 76 118 54 Z" fill="${skinD}" opacity=".55" clip-path="url(#${id}face)"/>`;
  if(c.earring&&!mini)scene+=`<circle cx="67" cy="107" r="3.2" fill="#E3C77A" stroke="#B8932E" stroke-width="1"/><circle cx="133" cy="107" r="3.2" fill="#E3C77A" stroke="#B8932E" stroke-width="1"/>`;
  // rosto
  if(c.face==='simples'){const e=lum(c.skin)<.35?'#1a1210':'#2A2230';scene+=`<circle cx="87" cy="93" r="3.4" fill="${e}"/><circle cx="113" cy="93" r="3.4" fill="${e}"/><path d="M80 84 C84 81 90 81 93 83" fill="none" stroke="${c.hairColor}" stroke-width="2.6" stroke-linecap="round"/><path d="M107 83 C110 81 116 81 120 84" fill="none" stroke="${c.hairColor}" stroke-width="2.6" stroke-linecap="round"/><path d="M91 110 C96 115 104 115 109 110" fill="none" stroke="${shade(c.skin,-.3)}" stroke-width="2.6" stroke-linecap="round"/>`;}
  // barba
  const bd=beardShape(c.beard);if(bd)scene+=out(bd,4)+g(bd,c.beard==='rala'?c.hairColor:fill('h',c.hairColor),c.beard==='rala'?' opacity=".55"':'');
  // cabelo da frente
  if(hs.front){scene+=out(hs.front,6)+g(hs.front,fill('h',c.hairColor),hs.soft?' opacity=".9"':'');}
  if(hs.curls){const n=hs.tight?18:12;let k='';for(let i=0;i<n;i++){const a=(-200+i*(220/n))*Math.PI/180,r=hs.tight?(c.hair==='black'?50:30):40,cy=hs.tight?(c.hair==='black'?78:76):(c.hair==='cachos_longo'?100:90);
      const x=(100+r*Math.cos(a)).toFixed(1),y=(cy+r*.9*Math.sin(a)).toFixed(1);k+=`<path d="M${x} ${y} c3 -4 8 -3 9 1" />`;}
    scene+=`<g fill="none" stroke="${hairL}" stroke-width="2" stroke-linecap="round" opacity=".45">${k}</g>`;}
  if(hs.bun)scene+=`<path d="M90 30 C95 24 105 24 110 30" fill="none" stroke="${hairL}" stroke-width="2.4" stroke-linecap="round"/>`;
  if(hs.braid)scene+=`<g fill="none" stroke="${shade(c.hairColor,-.2)}" stroke-width="2" stroke-linecap="round">${[0,1,2,3,4].map(i=>`<path d="M${129-i*1.5} ${106+i*14} C${133-i*1.5} ${112+i*14} ${139-i*1.5} ${112+i*14} ${143-i*1.5} ${106+i*14}"/>`).join('')}</g>`;
  if(hs.shine&&skin!=='mini')scene+=`<path d="${hs.shine}" fill="none" stroke="${hairL}" stroke-width="3.4" stroke-linecap="round" opacity="${grad?'.5':'.8'}"/>`;
  // acessórios
  if(c.glasses!=='nenhum'){const sh=c.glasses==='redondo'?`<circle cx="87" cy="94" r="10"/><circle cx="113" cy="94" r="10"/>`:`<rect x="75" y="86" width="23" height="16" rx="4"/><rect x="102" y="86" width="23" height="16" rx="4"/>`;
    scene+=`<g fill="#ffffff" fill-opacity=".18" stroke="#1C2630" stroke-width="3">${sh}<path d="M97 93 L103 93" fill="none"/><path d="M75 92 L67 90" fill="none"/><path d="M125 92 L133 90" fill="none"/></g>`;}
  if(c.headset)scene+=`<path d="M62 92 C60 36 140 36 138 92" fill="none" stroke="#2B2F38" stroke-width="7" stroke-linecap="round"/><rect x="56" y="84" width="14" height="24" rx="6" fill="#2B2F38"/><rect x="130" y="84" width="14" height="24" rx="6" fill="#2B2F38"/><path d="M64 106 C66 120 78 126 90 124" fill="none" stroke="#2B2F38" stroke-width="3.5" stroke-linecap="round"/><circle cx="91" cy="124" r="4" fill="#2B2F38"/>`;
  if(mini)scene=`<g transform="translate(100 112) scale(1.12) translate(-100 -112)">${scene}</g>`;
  s+=scene;
  return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img"><defs>${defs}</defs><g clip-path="url(#${id}clip)">${s}</g></svg>`;
}


// ------------------------------------------------------------ esquema do portal → estúdio
const HAIR_MAP = {
  buzz:   { straight: 'raspado', wavy: 'raspado', curly: 'crespo_curto', coily: 'crespo_curto', bun: 'raspado', ponytail: 'raspado' },
  short:  { straight: 'curto', wavy: 'ondulado', curly: 'cachos', coily: 'crespo_curto', bun: 'coque', ponytail: 'rabo' },
  medium: { straight: 'chanel', wavy: 'chanel', curly: 'cachos', coily: 'black', bun: 'coque', ponytail: 'rabo' },
  long:   { straight: 'longo', wavy: 'longo_ond', curly: 'cachos_longo', coily: 'black', bun: 'coque', ponytail: 'rabo' },
};
const TOP_MAP = { shirt: 'camisa', tshirt: 'camiseta', blouse: 'blusa', shirt_tie: 'social', blazer: 'blazer', dress: 'vestido' };
const BACKS = ['#8FCBEB', '#EAD9CB', '#CFE3B0', '#D8CCEA', '#F3D3B8', '#BFDCD6'];
function backFor(seed) { let h = 0; for (const ch of String(seed || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return BACKS[h % BACKS.length]; }

/** Converte o avatar do portal (§3) para a configuração do estúdio. */
export function toStudio(av = {}, seed = '') {
  const len = HAIR_MAP[av.hairLength] ? av.hairLength : 'short';
  const hair = HAIR_MAP[len][av.hairType] || HAIR_MAP[len].straight;
  return norm({
    skin: av.skin, hair, hairColor: av.hairColor, face: 'sem',
    beard: av.beard === true ? 'barba' : 'nenhuma',
    top: TOP_MAP[av.top] || 'camisa', topColor: av.topColor,
    glasses: av.glasses === true ? 'quadrado' : 'nenhum', headset: av.headset === true, earring: false,
    bg: backFor(seed || JSON.stringify(av)),
  });
}

/** SVG (texto) do avatar do portal no estilo do estúdio. */
export function avatarSVG(av = {}, { seed = '', skin = 'plano' } = {}) {
  return avatar(toStudio(av, seed), skin).replace('role="img"', 'aria-hidden="true" focusable="false"');
}

/** Elemento <span> com o avatar em SVG (para inserir na interface). */
export function avatarEl(av, { seed = '', cls = 'face' } = {}) {
  const span = document.createElement('span');
  span.className = cls + ' face-svg';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = avatarSVG(av, { seed }); // só valores validados (ver topo)
  return span;
}

export { avatar as studioAvatar, norm as normalizeStudio, HAIRS, SKINS };
