# Projeto — Site da equipe Logística, Suprimentos & Planejamento Integrado

Documento de handoff para desenvolvimento (Claude Code). Contexto, quadro de pessoal, requisitos e próximos passos.

## Objetivo
Site **com login** onde a equipe trabalha. Cada "funcionário" é um **agente de IA especialista** que gera documentos (ETC, análises, pareceres etc.). Todo trabalho **passa pelo aval do Diretor**. Visual no padrão da equipe (cor **#84BD00**).

## Quadro de funcionários (22) — proposta validada pelo usuário

**Diretoria**
- Diretor — estratégia, governança, decisão; metodologia Ford/Fiat/WEG/Vale/Usiminas/Ternium; avalia todo trabalho.

**Suprimentos & Compras**
- Suprimentos — diligenciamento (RMS/RC/PC/PEP), SAP MM/Ariba, supply chain
- Comprador — cotação, equalização, negociação
- Estoque — materiais, curva ABC, giro/ruptura
- MRP — necessidades, ponto de pedido, lead time
- Contratos — cláusulas, medição, aditivos, SLA

**Logística**
- Logística — malha, frete, armazenagem, OTIF

**Planejamento**
- Planejamento — Primavera P6, Curva S, EVA, EAP/WBS
- Dados — Power BI, dashboards, KPIs

**Financeiro & Custos**
- Custos — SINAPI/SBC/CUB/TCPO, BDI (Acórdão TCU 2622/2013), CAPEX
- Financeiro — FP&A, DRE, fluxo de caixa, SAP FI, tributário

**Técnico & Qualidade**
- Solda — ETC, relatórios técnicos; Petrobras/ABNT/NRs/ISO/AWS/ASME; ensaios
- Qualidade — inspeção, não-conformidades, ISO 9001
- Segurança — segurança do trabalho, NRs, APR/PGR

**Comunicação & Documentação**
- Editor — revisor meticuloso
- Humanizer — humanização de textos PT-BR

**Setor Jurídico (advogados altamente capacitados)**
- Coordenador Jurídico (General Counsel) — estratégia jurídica, governança, valida pareceres
- Advogado Contratual — contratos de fornecimento/compras, cláusulas, aditivos, arbitragem
- Advogado Trabalhista — relações de trabalho, terceirização, NRs, passivo
- Advogado Tributário — tributação industrial (ICMS-ST, IPI, PIS/COFINS), REIDI/Drawback
- Advogado Empresarial/Societário & Compliance — governança, LGPD, due diligence, integridade
- Advogado Ambiental & Regulatório — licenciamento, normas ambientais industriais

## Requisitos do site
1. **Autenticação** (login/senha) com **níveis de acesso**: Diretor vê tudo; cada pessoa vê seu setor; Coordenador Jurídico valida pareceres antes do Diretor.
2. **Geração de documentos por IA** por especialista (texto no perfil configurado de cada agente — ver memória da conta).
3. **Download**: Word, PDF, Excel, PowerPoint, HTML.
4. **Multi-IA**: Anthropic (texto/documentos); opcional OpenAI; **Google Gemini / Nano Banana** (imagens). Cada provedor com sua chave, guardada no backend.
5. **Fluxo**: gerar documento → aval do Diretor (e do Coordenador Jurídico, quando jurídico) → download.
6. **Design**: aplicar `design-system-logistica` (#84BD00, tipografia, componentes, data-viz) e `hairline-create`.

## Regras (preferências do usuário — obrigatórias)
- Documentos saem como **RASCUNHO — pendente de validação e aval do Diretor**, com `[a preencher]` onde faltar dado.
- **Não** criar/alterar normas e procedimentos; **não** inventar requisitos, limites, tolerâncias ou parâmetros normativos.
- Encerrar entregas com **avaliação crítica**.
- Evitar textos longos e repetitivos; não alterar imagens sem validação.

## Estado atual (incluído neste repo)
- `index.html` — protótipo funcional: escritório 3D (Three.js) + geração de documento por IA + download. Versão estática (chama backend via URL configurável no botão ⚙).
- `worker.js` — backend proxy (Cloudflare Worker) que guarda a chave da API Anthropic.
- `README.md` — passo a passo de deploy (GitHub Pages + Worker).
- Observação: o protótipo não tem login nem banco — é o ponto de partida.

## Stack sugerida (decidir no Code)
Opção A (recomendada p/ login + dados): **Next.js + Supabase** (Auth + Postgres) + rotas de API chamando os provedores de IA.
Opção B: estático + **Cloudflare** (Pages + Access para login + Workers para IA).

## Próximos passos
1. Escolher a stack (auth + banco + hosting).
2. Modelar **usuários, setores e permissões** (a partir do quadro acima).
3. Implementar **login** e níveis de acesso.
4. Portar o **gerador de documentos** para backend **multi-provedor** (perfis dos agentes vêm da memória da conta).
5. Incluir o **Setor Jurídico** (agentes advogados + fluxo de parecer).
6. Adicionar **imagens via Gemini/Nano Banana**.
7. Aplicar o **design system** em todas as telas e documentos.
