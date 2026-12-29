// Painel inicial (Início): o que precisa de atenção, em BLOCOS de até dez
// linhas (ver "blocos do Início"). "Ver todas" abre a lista completa do bloco,
// em COLUNAS (tabela) ou em cartões, com os filtros do antigo painel Prazos
// críticos, que ficam recolhidos.
// - Administrador e Gestor: abrem na visão da EQUIPE, com a contagem por
//   responsável. Demais perfis: abrem em "SÓ AS MINHAS" (as pendências cujo
//   Responsável casa com o nome/e-mail de quem está logado). Todos podem trocar.
//
// "Pendência" = etapa "Pendente ANRESF" ou "Pendente Clube" + tarefa em aberto
// (js/pendencias-nucleo.js). Os registros vêm de js/panels/pendencias.js
// (tarefasCriticas/etapasCriticas) e os filtros são prazosFiltros.

const INICIO_GRUPOS = [
  { key: 'overdue', title: 'Vencidas', sub: 'O prazo final já passou', cls: 'overdue' },
  { key: 'today', title: 'Vencem hoje', sub: 'Ação imediata', cls: 'today' },
  { key: 'upcoming', title: 'À vencer', sub: 'Ainda dentro do prazo', cls: 'upcoming' },
  { key: 'no-date', title: 'Sem prazo', sub: 'Sem prazo final definido', cls: 'no-date' },
];

function inicioNormId(texto) {
  return String(texto || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// Uma pendência "é minha" quando o Responsável casa com o meu nome, o meu
// e-mail completo, ou a parte local do e-mail (antes do @).
function pendenciaDoUsuario(responsavel) {
  const alvo = inicioNormId(responsavel);
  if (!alvo || alvo === inicioNormId('Não definido')) return false;
  const nome = inicioNormId(typeof nomeAtual === 'function' ? nomeAtual() : '');
  const email = inicioNormId(typeof emailAtual === 'function' ? emailAtual() : '');
  const local = email.split('@')[0];
  return (nome && alvo === nome) || (email && alvo === email) || (local && alvo === local);
}

function inicioDiasLabel(dias) {
  if (!Number.isFinite(dias)) return 'Sem prazo';
  if (dias < 0) return `${Math.abs(dias)}d em atraso`;
  if (dias === 0) return 'Vence hoje';
  return `Faltam ${dias}d`;
}

// As pendências (js/pendencias-nucleo.js) no formato da tela, a partir dos
// registros de js/panels/pendencias.js (que já trazem série, processo, janela…).
function pendenciasTodas() {
  const registros = (typeof tarefasCriticas === 'function' ? tarefasCriticas() : [])
    .concat(typeof etapasCriticas === 'function' ? etapasCriticas() : []);
  return registros.map((r) => ({
    registro: r,
    tipo: r.tipoPrazo,
    dono: r.donoPrazo || '',
    prazoDoClube: r.prazoDoClubePrazo || '',
    etapaId: r.etapa_id,
    numero: r.numeroCasoPrazo,
    responsavel: r.responsavelPrazo,
    casoLabel: r.casoLabel,
    clube: r.clubePrazo,
    origem: r.origemPrazo,
    serie: r.seriePrazo,
    etapaNome: r.etapaNome,
    detalhe: r.observacaoPrazo === 'Sem observação' ? '' : r.observacaoPrazo,
    dataInicialBr: r.dataInicialPrazo,
    prazoBr: r.dataFinalPrazo,
    grupo: r.grupoPrazo,
    dias: r.diasPrazo,
  }));
}

// Regra pura de filtro (testável isolada). O recorte por papel vem primeiro:
// analista só vê o que é dele; gestor/adm veem tudo e podem filtrar por
// responsável. A origem do caso filtra para qualquer perfil.
function inicioFiltroAceita(p, { gestor, responsavel = 'todos', origem = 'todas', ehMinha }) {
  if (gestor) {
    if (responsavel !== 'todos' && p.responsavel !== responsavel) return false;
  } else if (!ehMinha(p.responsavel)) {
    return false;
  }
  if (origem !== 'todas' && p.origem !== origem) return false;
  return true;
}

// De quem são as pendências na tela: 'equipe' (todas) ou 'minhas'. Sem
// escolha, vale o padrão do perfil: Administrador e Gestor abrem na equipe;
// os demais, em "só as minhas". A escolha fica lembrada no navegador.
const INICIO_ESCOPO_STORAGE = 'anresf.inicio.escopo';
let inicioEscopoEscolhido = '';
try { if (typeof localStorage !== 'undefined') inicioEscopoEscolhido = localStorage.getItem(INICIO_ESCOPO_STORAGE) || ''; } catch (erro) { /* sem armazenamento: vale o padrão do perfil */ }
function inicioEscopo() {
  if (inicioEscopoEscolhido === 'equipe' || inicioEscopoEscolhido === 'minhas') return inicioEscopoEscolhido;
  return typeof ehGestorOuAdmin === 'function' && ehGestorOuAdmin() ? 'equipe' : 'minhas';
}

// O que está no escopo, antes dos filtros da tela ("só as minhas": só o que é
// de quem está logado).
function pendenciasDoPerfil(todas = pendenciasTodas()) {
  const equipe = inicioEscopo() === 'equipe';
  return todas.filter((p) => inicioFiltroAceita(p, { gestor: equipe, ehMinha: pendenciaDoUsuario }));
}

function pendenciasVisiveis(todas = pendenciasTodas()) {
  const aceita = typeof prazosFiltrosAceitam === 'function'
    ? (p) => prazosFiltrosAceitam(p.registro, prazosFiltros)
    : () => true;
  return pendenciasDoPerfil(todas).filter(aceita);
}

function agruparPendencias(lista) {
  const grupos = {};
  INICIO_GRUPOS.forEach((g) => { grupos[g.key] = []; });
  lista.forEach((p) => { (grupos[p.grupo] || grupos['no-date']).push(p); });
  const ordenar = (a, b) => {
    const da = Number.isFinite(a.dias) ? a.dias : Number.MAX_SAFE_INTEGER;
    const db = Number.isFinite(b.dias) ? b.dias : Number.MAX_SAFE_INTEGER;
    return da - db;
  };
  Object.keys(grupos).forEach((k) => grupos[k].sort(ordenar));
  return grupos;
}

// ---------- blocos do Início ----------
// Cada pendência cai em UM bloco, nesta ordem (a soma dos blocos é o total):
//   rever     vencida há mais de 30 dias, com quem estiver;
//   clube     está com o clube (prazo de defesa ou de cumprimento correndo,
//             ou etapa "Pendente Clube");
//   decisao   está com quem decide (Presidência, Relator, Turma, Plenário ou
//             Comissão Especial);
//   urgente   está com a equipe (UT) e venceu há até 30 dias, vence hoje ou
//             nos próximos 7 dias;
//   no-prazo  está com a equipe, com prazo além de 7 dias ou sem prazo.
// Na tela: urgente, clube e decisao são os três blocos; rever fica num grupo
// recolhido e no-prazo, numa linha com o total.
const INICIO_DIAS_URGENTE = 7;
const INICIO_DIAS_REVER = 30;
const INICIO_BLOCO_LINHAS = 10;
const INICIO_BLOCOS = [
  { key: 'urgente', title: 'Venceu ou vence em 7 dias', sub: 'Com a equipe: vencidas há até 30 dias, de hoje e dos próximos 7 dias' },
  { key: 'clube', title: 'Aguardando o clube', sub: 'Prazo de defesa ou de cumprimento correndo, ou etapa com o clube' },
  { key: 'decisao', title: 'Aguardando decisão', sub: 'Presidência, Relator, Turma, Plenário ou Comissão Especial' },
  { key: 'rever', title: 'Rever ou encerrar', sub: 'Vencidas há mais de 30 dias' },
  { key: 'no-prazo', title: 'Com a equipe, no prazo', sub: 'Prazo além de 7 dias ou sem prazo' },
];
const INICIO_BLOCOS_PRINCIPAIS = ['urgente', 'clube', 'decisao'];

function inicioBlocoDe(p) {
  const dias = Number.isFinite(p.dias) ? p.dias : null;
  if (dias !== null && dias < -INICIO_DIAS_REVER) return 'rever';
  if (p.dono === 'Clube') return 'clube';
  if (p.dono && p.dono !== 'UT') return 'decisao';
  if (dias !== null && dias <= INICIO_DIAS_URGENTE) return 'urgente';
  return 'no-prazo';
}

// Por prazo: o mais antigo primeiro; sem prazo no fim; empate pelo nº do caso.
function inicioPorPrazo(a, b) {
  const da = Number.isFinite(a.dias) ? a.dias : Number.MAX_SAFE_INTEGER;
  const db = Number.isFinite(b.dias) ? b.dias : Number.MAX_SAFE_INTEGER;
  return (da - db) || compararCaso(String(a.numero || ''), String(b.numero || ''));
}

// { urgente: [...], clube: [...], decisao: [...], rever: [...], 'no-prazo': [...] }
function inicioBlocos(lista) {
  const blocos = {};
  INICIO_BLOCOS.forEach((b) => { blocos[b.key] = []; });
  lista.forEach((p) => blocos[inicioBlocoDe(p)].push(p));
  Object.keys(blocos).forEach((k) => blocos[k].sort(inicioPorPrazo));
  return blocos;
}

// Contagem por responsável, com as mesmas colunas dos blocos. Quem tem mais
// coisa vencida ou vencendo vem primeiro.
function inicioPorResponsavel(lista) {
  const mapa = new Map();
  lista.forEach((p) => {
    const nome = p.responsavel || 'Não definido';
    if (!mapa.has(nome)) mapa.set(nome, { responsavel: nome, total: 0, urgente: 0, clube: 0, decisao: 0, rever: 0, 'no-prazo': 0 });
    const linha = mapa.get(nome);
    linha.total += 1;
    linha[inicioBlocoDe(p)] += 1;
  });
  return Array.from(mapa.values()).sort((a, b) => ((b.urgente + b.rever) - (a.urgente + a.rever)) || (b.total - a.total) || compararCaso(a.responsavel, b.responsavel));
}

// Totais de uma lista da tela, com os dois números (pendências e casos).
function inicioResumo(lista) {
  const casos = (l) => new Set(l.map((p) => String(p.numero))).size;
  const vencidas = lista.filter((p) => p.grupo === 'overdue');
  return { pendencias: lista.length, casos: casos(lista), vencidas: vencidas.length, casosVencidos: casos(vencidas) };
}

// Seletor de escopo: de quem são as pendências na tela.
function inicioEscopoHtml() {
  const atual = inicioEscopo();
  const botao = (id, rotulo, dica) => `<button type="button" class="${atual === id ? 'ativa' : ''}" data-inicio-escopo="${id}" aria-pressed="${atual === id}" title="${esc(dica)}">${rotulo}</button>`;
  return `<div class="inicio-vistas inicio-escopo" role="group" aria-label="De quem são as pendências">${botao('minhas', 'Só as minhas', 'As pendências em que você é o responsável')}${botao('equipe', 'Equipe', 'As pendências de toda a equipe')}</div>`;
}

// `lista`: o que está na tela (escopo e filtros); `total`: quantas pendências a
// equipe toda tem. Os totais da equipe ficam na faixa logo abaixo; a saudação
// só repete números quando a lista da tela é um recorte.
function inicioRenderHero(lista, total = lista.length) {
  const equipe = inicioEscopo() === 'equipe';
  const nome = (typeof nomeAtual === 'function' && nomeAtual()) || 'usuário';
  const papel = typeof perfilLabel === 'function' ? perfilLabel() : 'Analista';
  const saudacao = equipe
    ? 'Estas são as pendências em aberto da equipe.'
    : 'Estas são as suas pendências em aberto.';
  const resumo = inicioResumo(lista);
  return `
    <section class="inicio-hero">
      <div>
        ${inicioListaNaAgenda()
    ? '<p class="inicio-eyebrow">Agenda · Prazos</p><h2 class="inicio-title">Prazos</h2>'
    : `<p class="inicio-eyebrow">Painel inicial · ${esc(papel)}</p><h2 class="inicio-title">Olá, ${esc(nome)}</h2>`}
        <p class="inicio-lead">${esc(saudacao)}${lista.length === total ? '' : ` ${equipe ? 'Com os filtros' : 'Com você'}: <strong>${resumo.pendencias ? esc(pendTextoTotal(resumo)) : 'nenhuma pendência'}</strong>${resumo.pendencias ? `, ${esc(pendTextoVencidas(resumo))}` : ''}.`}</p>
      </div>
      ${inicioEscopoHtml()}
    </section>
  `;
}

// KPIs clicáveis: clicar filtra pela situação (clicar de novo desfaz).
function inicioRenderKpis(grupos) {
  const ativas = (typeof prazosFiltros !== 'undefined' && prazosFiltros.situacoes) || [];
  const kpi = (titulo, quantidade, cls) => `
    <button type="button" class="inicio-kpi ${cls}${ativas.includes(cls) ? ' ativo' : ''}" data-inicio-situacao="${cls}" aria-pressed="${ativas.includes(cls)}">
      <span class="inicio-kpi-num">${quantidade}</span>
      <span class="inicio-kpi-label">${esc(titulo)}</span>
    </button>`;
  return `
    <div class="inicio-kpis">
      ${kpi('Vencidas', grupos.overdue.length, 'overdue')}
      ${kpi('Vencem hoje', grupos.today.length, 'today')}
      ${kpi('À vencer', grupos.upcoming.length, 'upcoming')}
      ${kpi('Sem prazo', grupos['no-date'].length, 'no-date')}
    </div>
  `;
}

// Filtros do antigo painel Prazos críticos (multi-seleção, janela, chips).
// Ficam RECOLHIDOS: a barra mostra só o botão "Filtros" e quantos estão ativos.
// As opções vêm do que está no escopo, para não oferecer valor que zera a tela.
let inicioFiltrosAbertos = false;
function inicioFiltrosAtivos(f = typeof prazosFiltros !== 'undefined' ? prazosFiltros : null) {
  if (!f) return 0;
  return ['situacoes', 'responsaveis', 'clubes', 'origens', 'series', 'etapas', 'tipos', 'processos'].reduce((n, campo) => n + (f[campo] || []).length, 0) + (f.janela && f.janela !== 'todas' ? 1 : 0);
}
function inicioRenderFiltro(doPerfil, totalFiltrado) {
  if (typeof renderPrazosFiltros !== 'function' || !inicioFiltrosAbertos) return '';
  return renderPrazosFiltros(doPerfil.map((p) => p.registro), totalFiltrado, { gestor: inicioEscopo() === 'equipe', minhas: false });
}
// Barra do Início: o botão dos filtros e, nos blocos, a lista completa e o Excel.
function inicioBarraHtml(total, { blocos = true } = {}) {
  const ativos = inicioFiltrosAtivos();
  const filtros = `<button type="button" class="inicio-btn${inicioFiltrosAbertos ? ' ativa' : ''}" data-inicio-filtros aria-expanded="${inicioFiltrosAbertos}">Filtros${ativos ? ` <b>${ativos}</b>` : ''} <span aria-hidden="true">${inicioFiltrosAbertos ? '▴' : '▾'}</span></button>`;
  const limpar = ativos ? '<button type="button" class="inicio-btn-link" data-inicio-limpar>Limpar filtros</button>' : '';
  // Nos blocos, o seletor leva à lista de tudo, em colunas ou cartões.
  const vistas = blocos ? inicioSeletorVistaHtml('blocos', { blocos: true }) : '';
  const excel = blocos && total ? '<button type="button" class="inicio-exportar" data-inicio-exportar title="Baixa as pendências que estão na tela, com o escopo e os filtros atuais">Exportar Excel</button>' : '';
  return `<div class="inicio-barra">${vistas}${filtros}${limpar}${excel}</div>`;
}

// ---------- os blocos na tela ----------
// Uma linha de bloco: o prazo, o caso e o que está pendente. Clicar abre o
// caso no fluxograma, na etapa.
function inicioItemHtml(p, { bloco, equipe }) {
  // Tarefa que marca prazo do clube: diz qual prazo é, antes da etapa.
  const prazoClube = p.dono === 'Clube' && p.prazoDoClube ? (p.prazoDoClube === 'defesa' ? 'Prazo de defesa' : 'Prazo após a decisão') : '';
  const oQue = [prazoClube, p.etapaNome, p.detalhe].filter(Boolean).join(' · ');
  const responsavel = p.responsavel && p.responsavel !== 'Não definido' ? p.responsavel : '';
  // Aguardando decisão: com quem está; na visão da equipe, de quem é.
  const quem = bloco === 'decisao' ? [p.dono, responsavel && responsavel !== p.dono ? responsavel : ''].filter(Boolean).join(' · ') : (equipe ? (responsavel || 'Sem responsável') : '');
  return `
    <button type="button" class="inicio-item ${p.grupo}" data-etapa-id="${esc(p.etapaId)}" data-numero="${esc(p.numero)}" title="Abrir no fluxograma">
      <span class="inicio-item-prazo"><span class="inicio-card-dias ${p.grupo}">${esc(inicioDiasLabel(p.dias))}</span>${p.prazoBr && p.prazoBr !== '—' ? `<small>${esc(p.prazoBr)}</small>` : ''}</span>
      <span class="inicio-item-corpo"><b>Caso ${esc(p.numero)} · ${esc(inicioNomeCaso(p))}</b><span class="inicio-item-oque" title="${esc(oQue)}">${esc(oQue)}</span></span>
      ${quem ? `<span class="inicio-item-quem">${esc(quem)}</span>` : ''}
    </button>`;
}

// Um bloco: título, os dois números, até dez linhas e "ver todas".
function inicioBlocoHtml(bloco, lista, equipe) {
  const resumo = inicioResumo(lista);
  const linhas = lista.slice(0, INICIO_BLOCO_LINHAS).map((p) => inicioItemHtml(p, { bloco: bloco.key, equipe })).join('');
  const resto = lista.length - Math.min(lista.length, INICIO_BLOCO_LINHAS);
  const verTodas = lista.length ? `<button type="button" class="inicio-ver-todas" data-inicio-bloco="${esc(bloco.key)}">${resto > 0 ? `Ver todas as ${lista.length}` : 'Abrir a lista'}<span aria-hidden="true"> →</span></button>` : '';
  return `
    <section class="inicio-bloco ${esc(bloco.key)}" data-inicio-bloco-card="${esc(bloco.key)}" data-inicio-bloco-total="${lista.length}">
      <header class="inicio-bloco-head">
        <h3>${esc(bloco.title)}</h3>
        <p class="inicio-bloco-num">${lista.length ? `<b>${lista.length}</b> ${lista.length === 1 ? 'pendência' : 'pendências'} em ${esc(pendPlural(resumo.casos, 'caso', 'casos'))}` : 'Nenhuma pendência'}</p>
        <p class="inicio-bloco-sub">${esc(bloco.sub)}</p>
      </header>
      <div class="inicio-bloco-lista">${linhas || '<p class="inicio-bloco-vazio">Nada aqui no momento.</p>'}</div>
      ${verTodas ? `<footer class="inicio-bloco-foot">${resto > 0 ? `<span>Mostrando as ${INICIO_BLOCO_LINHAS} de prazo mais próximo</span>` : '<span></span>'}${verTodas}</footer>` : ''}
    </section>`;
}

// "Rever ou encerrar" (recolhido) e a linha do que está com a equipe no prazo.
let inicioReverAberto = false;
function inicioMaisHtml(blocos, equipe) {
  const def = (key) => INICIO_BLOCOS.find((b) => b.key === key);
  const partes = [];
  const noPrazo = blocos['no-prazo'];
  if (noPrazo.length) {
    partes.push(`<p class="inicio-mais-linha"><b>${esc(def('no-prazo').title)}</b> <span>${esc(pendTextoTotal(inicioResumo(noPrazo)))}, com prazo além de 7 dias ou sem prazo.</span> <button type="button" class="inicio-ver-todas" data-inicio-bloco="no-prazo">Ver<span aria-hidden="true"> →</span></button></p>`);
  }
  const rever = blocos.rever;
  if (rever.length) {
    const resto = rever.length - Math.min(rever.length, INICIO_BLOCO_LINHAS);
    partes.push(`
      <details class="inicio-rever" data-inicio-rever data-inicio-bloco-total="${rever.length}"${inicioReverAberto ? ' open' : ''}>
        <summary><b>${esc(def('rever').title)}</b> <span>${esc(pendTextoTotal(inicioResumo(rever)))} com atraso de mais de ${INICIO_DIAS_REVER} dias. Não entram no bloco de vencidas.</span></summary>
        <div class="inicio-bloco-lista">${rever.slice(0, INICIO_BLOCO_LINHAS).map((p) => inicioItemHtml(p, { bloco: 'rever', equipe })).join('')}</div>
        <footer class="inicio-bloco-foot"><span>${resto > 0 ? `Mostrando as ${INICIO_BLOCO_LINHAS} mais antigas` : ''}</span><button type="button" class="inicio-ver-todas" data-inicio-bloco="rever">${resto > 0 ? `Ver todas as ${rever.length}` : 'Abrir a lista'}<span aria-hidden="true"> →</span></button></footer>
      </details>`);
  }
  return partes.length ? `<section class="inicio-mais">${partes.join('')}</section>` : '';
}

// Visão da equipe: quantas pendências cada responsável tem, pelas colunas dos
// blocos. Clicar no nome filtra a tela por aquela pessoa (clicar de novo desfaz).
function inicioResponsaveisHtml(linhas, filtrados = []) {
  if (!linhas.length) return '';
  const colunas = [['urgente', 'Venceu ou vence em 7 dias'], ['clube', 'Aguardando o clube'], ['decisao', 'Aguardando decisão'], ['rever', 'Rever ou encerrar'], ['no-prazo', 'No prazo']];
  const num = (n, cls = '') => (n ? `<td class="num ${cls}">${n}</td>` : '<td class="num zero">—</td>');
  const total = (campo) => linhas.reduce((t, l) => t + l[campo], 0);
  const corpo = linhas.map((l) => `
    <tr class="${filtrados.includes(l.responsavel) ? 'ativa' : ''}">
      <th scope="row"><button type="button" data-inicio-responsavel="${esc(l.responsavel)}" aria-pressed="${filtrados.includes(l.responsavel)}" title="Mostrar só as pendências de ${esc(l.responsavel)}">${esc(l.responsavel)}</button></th>
      ${colunas.map(([campo]) => num(l[campo], campo)).join('')}${num(l.total, 'total')}
    </tr>`).join('');
  return `
    <section class="inicio-resp" data-inicio-resp>
      <header class="inicio-bloco-head"><h3>Por responsável</h3><p class="inicio-bloco-sub">Pendências de cada pessoa, pelos mesmos grupos acima. Clique num nome para ver só as dela.</p></header>
      <div class="inicio-tabela-rolagem"><table class="inicio-resp-tabela">
        <thead><tr><th scope="col">Responsável</th>${colunas.map(([, rotulo]) => `<th scope="col" class="num">${esc(rotulo)}</th>`).join('')}<th scope="col" class="num">Total</th></tr></thead>
        <tbody>${corpo}</tbody>
        <tfoot><tr><th scope="row">Total</th>${colunas.map(([campo]) => num(total(campo))).join('')}${num(total('total'), 'total')}</tr></tfoot>
      </table></div>
    </section>`;
}

// A tela de blocos inteira. `paraResponsaveis`: a lista sem o filtro de
// responsável, para a contagem continuar mostrando todas as pessoas.
function inicioBlocosHtml(visiveis, paraResponsaveis = visiveis) {
  const equipe = inicioEscopo() === 'equipe';
  if (!visiveis.length) {
    return `
      <section class="inicio-vazio">
        <div class="inicio-vazio-emoji">✅</div>
        <h3>Tudo em dia!</h3>
        <p>${equipe ? 'Não há pendências em aberto com estes filtros.' : 'Você não tem pendências em aberto no momento. Em "Equipe" aparecem as de todos.'}</p>
      </section>`;
  }
  const blocos = inicioBlocos(visiveis);
  const principais = INICIO_BLOCOS.filter((b) => INICIO_BLOCOS_PRINCIPAIS.includes(b.key)).map((b) => inicioBlocoHtml(b, blocos[b.key], equipe)).join('');
  const filtrados = (typeof prazosFiltros !== 'undefined' && prazosFiltros.responsaveis) || [];
  return `<div class="inicio-blocos">${principais}</div>${inicioMaisHtml(blocos, equipe)}${equipe ? inicioResponsaveisHtml(inicioPorResponsavel(paraResponsaveis), filtrados) : ''}`;
}

function inicioRenderCard(p) {
  const gestor = inicioEscopo() === 'equipe';
  const respLinha = gestor
    ? `<span class="inicio-card-resp">Responsável: <strong>${esc(p.responsavel)}</strong></span>`
    : '';

  // A ação (observação/objeto) é o destaque do card: é o que o analista
  // precisa fazer. Se não houver descrição, o nome da etapa vira o título.
  const temAcao = Boolean(p.detalhe);
  const acao = temAcao ? p.detalhe : p.etapaNome;
  // Contexto abaixo: etapa (quando não virou título) e o caso.
  const contexto = [temAcao ? p.etapaNome : null, p.casoLabel].filter(Boolean);

  return `
    <button type="button" class="inicio-card ${p.grupo}" data-etapa-id="${esc(p.etapaId)}" data-numero="${esc(p.numero)}">
      <div class="inicio-card-top">
        <span class="inicio-tag ${p.tipo === 'Etapa' ? 'is-etapa' : 'is-tarefa'}">${esc(p.tipo)}</span>
        <span class="inicio-card-dias ${p.grupo}">${esc(inicioDiasLabel(p.dias))}</span>
      </div>
      <p class="inicio-card-acao">${esc(acao)}</p>
      <div class="inicio-card-ctx">
        ${contexto.map((c, i) => `<span class="${i === 0 ? 'ctx-etapa' : 'ctx-caso'}">${esc(c)}</span>`).join('')}
      </div>
      <div class="inicio-card-foot">
        <span>${esc(p.clube)}${p.serie && p.serie !== '—' ? ` · Série ${esc(p.serie)}` : ''}</span>
        <span class="inicio-card-prazo">Prazo: ${esc(p.prazoBr)}</span>
      </div>
      ${respLinha}
    </button>
  `;
}

// ---------- lista completa (visão em colunas) ----------
// "Ver todas" num bloco abre a lista completa dele; "Todas as pendências", a
// de tudo. `inicioBlocoAberto`: '' = a tela de blocos; a chave de um bloco ou
// 'todas' = a lista.
// Como o Início abre: em BLOCOS (padrão) ou direto na LISTA de tudo, em
// colunas ou cartões. A escolha fica lembrada no navegador.
const INICIO_MODO_STORAGE = 'anresf.inicio.modo';
let inicioModo = 'blocos';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(INICIO_MODO_STORAGE) === 'lista') inicioModo = 'lista'; } catch (erro) { /* sem armazenamento: fica em blocos */ }
function inicioBlocoPadrao() { return inicioModo === 'lista' ? 'todas' : ''; }
let inicioBlocoAberto = inicioBlocoPadrao();
// Usados pelo menu (Agenda › Prazos abre a lista de tudo; sair dela fecha).
function inicioAbrirLista(bloco = 'todas') { inicioBlocoAberto = bloco || ''; }
function inicioFecharLista() { inicioBlocoAberto = inicioBlocoPadrao(); }
// A lista foi aberta pela Agenda: o caminho de volta é o menu, não o botão.
function inicioListaNaAgenda() { return typeof menuPrazosAberto === 'function' && menuPrazosAberto(); }
function inicioListaDoBloco(lista, bloco = inicioBlocoAberto) {
  return !bloco || bloco === 'todas' ? lista : lista.filter((p) => inicioBlocoDe(p) === bloco);
}
function inicioTituloLista(bloco = inicioBlocoAberto) {
  const def = INICIO_BLOCOS.find((b) => b.key === bloco);
  return def ? { title: def.title, sub: def.sub } : { title: 'Todas as pendências', sub: 'Tudo o que está em aberto, da mais urgente para a menos' };
}
function inicioListaHeadHtml(lista) {
  const t = inicioTituloLista();
  return `
    <div class="inicio-lista-head">
      ${inicioListaNaAgenda() || inicioBlocoAberto === 'todas' ? '' : '<button type="button" class="inicio-btn" data-inicio-bloco=""><span aria-hidden="true">← </span>Voltar ao Início</button>'}
      <div><h3>${esc(t.title)} <span class="inicio-grupo-cont">${esc(pendTextoTotal(inicioResumo(lista)))}</span></h3><p class="inicio-bloco-sub">${esc(t.sub)}</p></div>
    </div>`;
}

// A lista pode ser vista em COLUNAS (tabela, a visão padrão) ou em CARTÕES. A
// escolha fica lembrada no navegador.
const INICIO_VISTA_STORAGE = 'anresf.inicio.vista';
let inicioVista = 'colunas';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(INICIO_VISTA_STORAGE) === 'cartoes') inicioVista = 'cartoes'; } catch (erro) { /* sem armazenamento: fica em colunas */ }
// Ordem da tabela. Coluna vazia = por urgência, separada nos grupos (Vencidas,
// Vencem hoje...). Clicar num cabeçalho ordena por aquela coluna, sem grupos.
let inicioOrdem = { coluna: '', desc: false };

const INICIO_COLUNAS = [
  { id: 'dias', rotulo: 'Faltam', dica: 'Quantos dias faltam para o prazo final' },
  { id: 'prazo', rotulo: 'Prazo', dica: 'Data do prazo final' },
  { id: 'caso', rotulo: 'Caso' },
  { id: 'partes', rotulo: 'Partes', dica: 'O clube; nas denúncias, denunciante x clube' },
  { id: 'origem', rotulo: 'Tipo do caso' },
  { id: 'serie', rotulo: 'Série' },
  { id: 'etapa', rotulo: 'Etapa', dica: 'Em que etapa do caso está a pendência' },
  { id: 'acao', rotulo: 'O que fazer', dica: 'A observação da tarefa ou o objeto da etapa' },
  { id: 'responsavel', rotulo: 'Responsável', soGestor: true },
];

// As partes do caso, sem o número e sem a origem: "SAF Botafogo", "Cuiabá x Vitória".
function inicioNomeCaso(p) {
  const partes = String(p.casoLabel || '').split(' · ');
  return partes.length > 1 ? partes[1] : (p.clube || '');
}

// Lista ordenada por uma coluna. Sem prazo vai sempre para o fim nas colunas
// de prazo; empate cai na urgência.
function inicioOrdenar(lista, coluna, desc = false) {
  const dias = (p) => (Number.isFinite(p.dias) ? p.dias : null);
  const texto = { caso: (p) => String(p.numero || ''), partes: (p) => inicioNomeCaso(p), origem: (p) => String(p.origem || ''), serie: (p) => (p.serie && p.serie !== '—' ? String(p.serie) : 'ZZZ'), etapa: (p) => String(p.etapaNome || ''), acao: (p) => String(p.detalhe || p.etapaNome || ''), responsavel: (p) => String(p.responsavel || '') }[coluna];
  const porUrgencia = (a, b) => {
    const da = dias(a); const db = dias(b);
    if (da === null || db === null) return (da === null) - (db === null);
    return da - db;
  };
  const sinal = desc ? -1 : 1;
  return lista.slice().sort((a, b) => {
    if (!texto) {
      const da = dias(a); const db = dias(b);
      if (da === null || db === null) return (da === null) - (db === null); // sem prazo no fim, nas duas direções
      return (da - db) * sinal;
    }
    return (compararCaso(texto(a), texto(b)) * sinal) || porUrgencia(a, b);
  });
}

function inicioLinhaHtml(p, gestor) {
  const acao = p.detalhe || '';
  return `
    <tr class="inicio-linha ${p.grupo}" data-etapa-id="${esc(p.etapaId)}" data-numero="${esc(p.numero)}" tabindex="0" title="Abrir no fluxograma">
      <td class="inicio-col-dias"><span class="inicio-card-dias ${p.grupo}">${esc(inicioDiasLabel(p.dias))}</span></td>
      <td class="inicio-col-prazo">${esc(p.prazoBr)}</td>
      <td class="inicio-col-caso"><b>Caso ${esc(p.numero)}</b></td>
      <td class="inicio-col-partes">${esc(inicioNomeCaso(p))}</td>
      <td class="inicio-col-origem">${esc(p.origem)}</td>
      <td class="inicio-col-serie">${p.serie && p.serie !== '—' ? esc(p.serie) : '<span class="inicio-sem">—</span>'}</td>
      <td class="inicio-col-etapa"><span class="inicio-etapa-nome">${esc(p.etapaNome)}</span><span class="inicio-tag ${p.tipo === 'Etapa' ? 'is-etapa' : 'is-tarefa'}">${esc(p.tipo)}</span></td>
      <td class="inicio-col-acao">${acao ? `<p title="${esc(acao)}">${esc(acao)}</p>` : '<span class="inicio-sem">Sem descrição</span>'}</td>
      ${gestor ? `<td class="inicio-col-resp">${esc(p.responsavel)}</td>` : ''}
    </tr>`;
}

// A tabela inteira. Na ordem padrão, um bloco por grupo de urgência, com o
// título do grupo; ordenada por uma coluna, uma lista só.
function inicioTabelaHtml(lista, gestor, ordem = inicioOrdem) {
  const colunas = INICIO_COLUNAS.filter((c) => !c.soGestor || gestor);
  const cabecalho = colunas.map((c) => {
    const ativa = ordem.coluna === c.id;
    const seta = ativa ? (ordem.desc ? ' ▼' : ' ▲') : '';
    return `<th scope="col" class="inicio-col-${c.id}"${ativa ? ` aria-sort="${ordem.desc ? 'descending' : 'ascending'}"` : ''}><button type="button" data-inicio-ordem="${c.id}" title="${esc(c.dica ? `${c.dica}. ` : '')}Clique para ordenar">${esc(c.rotulo)}${seta}</button></th>`;
  }).join('');
  let corpo;
  if (ordem.coluna) {
    corpo = `<tbody>${inicioNaOrdemDaTela(lista, ordem).map((p) => inicioLinhaHtml(p, gestor)).join('')}</tbody>`;
  } else {
    const grupos = agruparPendencias(lista);
    corpo = INICIO_GRUPOS.filter((g) => grupos[g.key].length > 0).map((g) => `<tbody>
        <tr class="inicio-tb-grupo ${g.cls}"><th colspan="${colunas.length}" scope="colgroup"><b>${esc(g.title)}</b> <span class="inicio-grupo-cont">${grupos[g.key].length}</span><small>${esc(g.sub)}</small></th></tr>
        ${grupos[g.key].map((p) => inicioLinhaHtml(p, gestor)).join('')}
      </tbody>`).join('');
  }
  return `<section class="inicio-tabela-card"><div class="inicio-tabela-rolagem"><table class="inicio-tabela"><thead><tr>${cabecalho}</tr></thead>${corpo}</table></div></section>`;
}

// As pendências na ordem em que a tela mostra: por urgência (um grupo depois
// do outro) ou pela coluna escolhida no cabeçalho.
function inicioNaOrdemDaTela(lista, ordem = inicioOrdem) {
  if (ordem.coluna) return inicioOrdenar(lista, ordem.coluna, ordem.desc);
  const grupos = agruparPendencias(lista);
  return INICIO_GRUPOS.flatMap((g) => grupos[g.key]);
}

// Excel: as mesmas colunas da tabela, na mesma ordem da tela. Como a planilha
// não tem os títulos dos grupos, a situação vira a primeira coluna; e a etiqueta
// "Tarefa"/"Etapa", que na tela fica dentro da coluna Etapa, ganha a sua.
const INICIO_SITUACAO_EXPORT = { overdue: 'Vencida', today: 'Vence hoje', upcoming: 'À vencer', 'no-date': 'Sem prazo' };
function inicioLinhasExport(lista, gestor, ordem = inicioOrdem) {
  const cabecalho = ['Situação', 'Faltam', 'Prazo', 'Caso', 'Partes', 'Tipo do caso', 'Série', 'Etapa', 'Tarefa ou etapa', 'O que fazer'];
  if (gestor) cabecalho.push('Responsável');
  const semTraco = (v) => (v && v !== '—' ? String(v) : '');
  const linhas = inicioNaOrdemDaTela(lista, ordem).map((p) => {
    const linha = [
      INICIO_SITUACAO_EXPORT[p.grupo] || '', inicioDiasLabel(p.dias), semTraco(p.prazoBr), String(p.numero ?? ''), inicioNomeCaso(p),
      semTraco(p.origem), semTraco(p.serie), semTraco(p.etapaNome), semTraco(p.tipo), semTraco(p.detalhe),
    ];
    if (gestor) linha.push(semTraco(p.responsavel));
    return linha;
  });
  return [cabecalho, ...linhas];
}

// "pendencias-anresf-2026-12-02.xlsx"; com filtro na tela, o nome avisa que o
// arquivo não tem todas as pendências. A data é a do computador, não a UTC.
function inicioNomeArquivoExport(filtrado, agora = new Date()) {
  const dia = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
  return `pendencias-anresf${filtrado ? '-filtrado' : ''}-${dia}.xlsx`;
}

// Exporta o que está na tela: os filtros e a ordem valem para o arquivo.
async function exportarInicioExcel(botao) {
  const textoOriginal = botao ? botao.textContent : '';
  if (botao) { botao.disabled = true; botao.textContent = 'Gerando…'; }
  try {
    // Nos blocos: tudo o que está no escopo e nos filtros; na lista de um bloco, só ele.
    const visiveis = inicioListaDoBloco(pendenciasVisiveis(pendenciasTodas()));
    if (!visiveis.length) { window.alert('Não há pendências para exportar.'); return; }
    const gestor = inicioEscopo() === 'equipe';
    const filtrado = (typeof prazosFiltrosVazios === 'function' && !prazosFiltrosVazios()) || (!!inicioBlocoAberto && inicioBlocoAberto !== 'todas');
    const bytes = montarXlsx(inicioLinhasExport(visiveis, gestor), 'Pendências');
    baixarArquivo(bytes, inicioNomeArquivoExport(filtrado), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } catch (erro) {
    console.error('Erro ao exportar as pendências:', erro);
    window.alert('Não foi possível gerar o Excel. Tente novamente.');
  } finally {
    if (botao) { botao.disabled = false; botao.textContent = textoOriginal; }
  }
}

// Escolha da visão, o atalho para voltar à ordem por urgência e o Excel.
// Seletor de visão: Blocos (só no Início), Colunas e Cartões.
function inicioSeletorVistaHtml(ativa, { blocos = false } = {}) {
  const botao = (id, rotulo, dica) => `<button type="button" class="${ativa === id ? 'ativa' : ''}" title="${dica}" data-inicio-vista="${id}" aria-pressed="${ativa === id}">${rotulo}</button>`;
  return `<div class="inicio-vistas" role="group" aria-label="Como ver as pendências">${blocos ? botao('blocos', 'Blocos', 'Três blocos com o que precisa de atenção') : ''}${botao('colunas', 'Colunas', 'Todas as pendências numa tabela')}${botao('cartoes', 'Cartões', 'Todas as pendências em cartões')}</div>`;
}
function inicioBarraVista(total, { blocos = false } = {}) {
  const coluna = INICIO_COLUNAS.find((c) => c.id === inicioOrdem.coluna);
  const ordem = inicioVista === 'colunas' && coluna
    ? `<span class="inicio-ordem-nota">Ordenado por ${esc(coluna.rotulo.toLowerCase())}. <button type="button" data-inicio-ordem="">Voltar à ordem por urgência</button></span>`
    : (inicioVista === 'colunas' && total ? '<span class="inicio-ordem-nota">Clique no título de uma coluna para ordenar, e numa linha para abrir o caso.</span>' : '');
  const excel = total ? '<button type="button" class="inicio-exportar" data-inicio-exportar title="Baixa as pendências que estão na tela, com os filtros e a ordem atuais">Exportar Excel</button>' : '';
  return `<div class="inicio-barra-vista">${inicioSeletorVistaHtml(inicioVista, { blocos })}${ordem}${excel}</div>`;
}

function inicioRenderGrupos(grupos) {
  const secoes = INICIO_GRUPOS
    .filter((g) => grupos[g.key].length > 0)
    .map((g) => `
      <section class="inicio-grupo">
        <div class="inicio-grupo-head ${g.cls}">
          <h3>${esc(g.title)} <span class="inicio-grupo-cont">${grupos[g.key].length}</span></h3>
          <span class="inicio-grupo-sub">${esc(g.sub)}</span>
        </div>
        <div class="inicio-grid">${grupos[g.key].map(inicioRenderCard).join('')}</div>
      </section>
    `).join('');
  if (!secoes) {
    return `
      <section class="inicio-vazio">
        <div class="inicio-vazio-emoji">✅</div>
        <h3>Tudo em dia!</h3>
        <p>Você não tem pendências em aberto no momento.</p>
      </section>
    `;
  }
  return secoes;
}

let inicioRenderizando = false;

async function renderInicio() {
  const panel = document.querySelector('#inicio');
  if (!panel) return;

  // Guarda de reentrância: garantir* pode disparar carregarDadosTarefas, que
  // por sua vez chama renderInicio de novo. Sem esta trava, dados vazios
  // (ex.: 401 antes do login) geram um laço infinito de requisições.
  if (inicioRenderizando) return;
  inicioRenderizando = true;
  try {
    if (typeof garantirDadosTarefasCarregados === 'function') await garantirDadosTarefasCarregados();
    if (typeof garantirDadosFluxogramaCarregados === 'function') await garantirDadosFluxogramaCarregados();
    if (typeof cbCarregar === 'function') await cbCarregar();
  } finally {
    inicioRenderizando = false;
  }

  const todas = pendenciasTodas();
  const doPerfil = pendenciasDoPerfil(todas);
  const visiveis = pendenciasVisiveis(todas);
  const equipe = inicioEscopo() === 'equipe';
  const topo = `${inicioRenderHero(visiveis, todas.length)}${pendFaixaTotaisHtml(pendencias())}`;

  if (!inicioBlocoAberto) {
    // Tela de blocos. A contagem por responsável ignora o filtro de
    // responsável, para as outras pessoas continuarem na tabela.
    const semResponsavel = typeof prazosFiltrosAceitam === 'function'
      ? doPerfil.filter((p) => prazosFiltrosAceitam(p.registro, { ...prazosFiltros, responsaveis: [] }))
      : visiveis;
    panel.innerHTML = `
      <div class="inicio-layout" data-inicio-vista-atual="blocos">
        ${topo}
        ${inicioBarraHtml(visiveis.length)}
        ${inicioRenderFiltro(doPerfil, visiveis.length)}
        ${inicioBlocosHtml(visiveis, semResponsavel)}
      </div>
    `;
  } else {
    // Lista completa de um bloco (ou de tudo), com os filtros e a ordenação.
    const doBloco = inicioListaDoBloco(doPerfil);
    const lista = inicioListaDoBloco(visiveis);
    // KPIs contam o bloco sem os filtros da tela (senão clicar num KPI zeraria os outros).
    const gruposKpi = agruparPendencias(doBloco);
    const corpo = inicioVista === 'colunas' && lista.length ? inicioTabelaHtml(lista, equipe) : inicioRenderGrupos(agruparPendencias(lista));
    panel.innerHTML = `
      <div class="inicio-layout" data-inicio-vista-atual="lista">
        ${topo}
        ${inicioListaHeadHtml(lista)}
        ${inicioRenderKpis(gruposKpi)}
        ${inicioBarraHtml(lista.length, { blocos: false })}
        ${inicioRenderFiltro(doBloco, lista.length)}
        ${inicioBarraVista(lista.length, { blocos: inicioBlocoAberto === 'todas' && !inicioListaNaAgenda() })}
        ${corpo}
      </div>
    `;
  }

  conectarControlesInicio();
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel('inicio');
}

function conectarControlesInicio() {
  const f = typeof prazosFiltros !== 'undefined' ? prazosFiltros : null;
  if (f) {
    // KPI = filtro rápido de situação.
    document.querySelectorAll('#inicio [data-inicio-situacao]').forEach((btn) => btn.addEventListener('click', () => {
      const k = btn.dataset.inicioSituacao;
      f.situacoes = f.situacoes.includes(k) ? f.situacoes.filter((x) => x !== k) : f.situacoes.concat(k);
      renderInicio();
    }));
    // Multi-seleção: "Aplicar" lê as caixas marcadas; "Limpar" zera só aquele campo.
    document.querySelectorAll('#inicio [data-prazo-multi]').forEach((det) => {
      const campo = det.dataset.prazoMulti;
      det.querySelector('.op-multi-apply')?.addEventListener('click', () => {
        f[campo] = Array.from(det.querySelectorAll('input[type="checkbox"]:checked')).map((c) => c.value);
        renderInicio();
      });
      det.querySelector('.op-multi-clear')?.addEventListener('click', () => { f[campo] = []; renderInicio(); });
    });
    document.querySelector('#prazos-janela')?.addEventListener('change', (event) => { f.janela = event.target.value; renderInicio(); });
    document.querySelector('#prazos-somente-minhas')?.addEventListener('change', (event) => { f.somenteMinhas = event.target.checked; renderInicio(); });
    document.querySelector('#prazos-limpar')?.addEventListener('click', () => { limparFiltrosPrazos(); renderInicio(); });
    document.querySelectorAll('#inicio [data-prazo-chip]').forEach((chip) => chip.addEventListener('click', () => {
      const campo = chip.dataset.prazoChip;
      const v = chip.dataset.prazoChipValor;
      if (campo === 'janela') f.janela = 'todas';
      else if (campo === 'somenteMinhas') f.somenteMinhas = false;
      else if (Array.isArray(f[campo])) f[campo] = f[campo].filter((x) => x !== v);
      renderInicio();
    }));
  }

  // Escopo: "Só as minhas" ou "Equipe".
  document.querySelectorAll('#inicio [data-inicio-escopo]').forEach((btn) => btn.addEventListener('click', () => {
    inicioEscopoEscolhido = btn.dataset.inicioEscopo === 'equipe' ? 'equipe' : 'minhas';
    try { localStorage.setItem(INICIO_ESCOPO_STORAGE, inicioEscopoEscolhido); } catch (erro) { /* a escolha vale só até recarregar */ }
    // O filtro por responsável só existe na visão da equipe.
    if (f && inicioEscopoEscolhido === 'minhas') f.responsaveis = [];
    renderInicio().then(() => document.querySelector(`#inicio [data-inicio-escopo="${inicioEscopoEscolhido}"]`)?.focus());
  }));
  // Filtros recolhidos: o botão abre e fecha.
  document.querySelector('#inicio [data-inicio-filtros]')?.addEventListener('click', () => {
    inicioFiltrosAbertos = !inicioFiltrosAbertos;
    renderInicio().then(() => document.querySelector('#inicio [data-inicio-filtros]')?.focus());
  });
  document.querySelector('#inicio [data-inicio-limpar]')?.addEventListener('click', () => { if (typeof limparFiltrosPrazos === 'function') limparFiltrosPrazos(); renderInicio(); });
  // "Ver todas" abre a lista do bloco; "Voltar ao Início" fecha.
  document.querySelectorAll('#inicio [data-inicio-bloco]').forEach((btn) => btn.addEventListener('click', () => {
    const alvo = btn.dataset.inicioBloco || '';
    if (!alvo && inicioListaNaAgenda() && typeof menuSairDosPrazos === 'function') menuSairDosPrazos();
    inicioBlocoAberto = alvo || inicioBlocoPadrao();
    if (f) f.situacoes = []; // o filtro rápido de situação é da lista que estava aberta
    renderInicio().then(() => { if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') window.scrollTo(0, 0); });
  }));
  document.querySelector('#inicio [data-inicio-rever]')?.addEventListener('toggle', (event) => { inicioReverAberto = event.currentTarget.open; });
  // Contagem por responsável: o nome filtra a tela por aquela pessoa.
  document.querySelectorAll('#inicio [data-inicio-responsavel]').forEach((btn) => btn.addEventListener('click', () => {
    if (!f) return;
    const nome = btn.dataset.inicioResponsavel;
    f.responsaveis = f.responsaveis.length === 1 && f.responsaveis[0] === nome ? [] : [nome];
    renderInicio();
  }));

  document.querySelectorAll('#inicio [data-inicio-vista]').forEach((btn) => btn.addEventListener('click', () => {
    const escolha = btn.dataset.inicioVista;
    // Na lista de um bloco ("ver todas") e nos Prazos da Agenda, o seletor só
    // troca colunas por cartões. No Início, ele também diz como a tela abre.
    const noInicio = !inicioListaNaAgenda() && (!inicioBlocoAberto || inicioBlocoAberto === 'todas');
    if (escolha === 'blocos') { inicioModo = 'blocos'; inicioBlocoAberto = ''; }
    else {
      inicioVista = escolha === 'cartoes' ? 'cartoes' : 'colunas';
      if (noInicio) { inicioModo = 'lista'; inicioBlocoAberto = 'todas'; }
    }
    try {
      if (escolha !== 'blocos') localStorage.setItem(INICIO_VISTA_STORAGE, inicioVista);
      if (noInicio || escolha === 'blocos') localStorage.setItem(INICIO_MODO_STORAGE, inicioModo);
    } catch (erro) { /* a escolha vale só até recarregar */ }
    if (f && noInicio) f.situacoes = []; // o filtro rápido dos KPIs é da lista
    renderInicio().then(() => document.querySelector(`#inicio [data-inicio-vista="${escolha}"]`)?.focus());
  }));
  // Cabeçalho da tabela: primeiro clique ordena, o segundo inverte.
  document.querySelectorAll('#inicio [data-inicio-ordem]').forEach((btn) => btn.addEventListener('click', () => {
    const coluna = btn.dataset.inicioOrdem;
    inicioOrdem = !coluna ? { coluna: '', desc: false } : { coluna, desc: inicioOrdem.coluna === coluna ? !inicioOrdem.desc : false };
    renderInicio().then(() => { if (coluna) document.querySelector(`#inicio th [data-inicio-ordem="${coluna}"]`)?.focus(); });
  }));

  document.querySelector('#inicio [data-inicio-exportar]')?.addEventListener('click', (event) => exportarInicioExcel(event.currentTarget));

  // Cartão ou linha da tabela: abre o caso no fluxograma, com a etapa aberta.
  const abrir = (el) => {
    const etapaId = el.dataset.etapaId;
    const numero = el.dataset.numero;
    if (numero && typeof casoSelecionado !== 'undefined') casoSelecionado = String(numero);
    if (typeof renderizarFluxograma === 'function') renderizarFluxograma();
    const navFluxograma = document.querySelector('.nav-item[data-panel="fluxograma"]');
    if (navFluxograma && typeof activatePanel === 'function') activatePanel('fluxograma', navFluxograma);
    if (etapaId && typeof abrirDrawerEtapa === 'function') abrirDrawerEtapa(etapaId);
  };
  document.querySelectorAll('#inicio .inicio-card, #inicio .inicio-linha, #inicio .inicio-item').forEach((el) => {
    el.addEventListener('click', () => abrir(el));
    if (el.matches('.inicio-linha')) el.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); abrir(el); } });
  });
}

navItems.forEach((item) => {
  if (item.dataset.panel !== 'inicio') return;
  item.addEventListener('click', renderInicio);
});

if (document.querySelector('#inicio')?.classList.contains('active-panel')) renderInicio();
