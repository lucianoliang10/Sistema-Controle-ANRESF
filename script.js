const navItems = document.querySelectorAll('.nav-item[data-panel]');
const panels = document.querySelectorAll('.panel');

let DATA = [];

let dadosFluxograma = [];
let casoSelecionado = '';
let filtroStatus = 'todos';
let termoBusca = '';
let casosDisponiveis = [];
let casoEmEdicao = null;
let etapaEmEdicao = null;

let dadosTarefas = [];
let etapaDrawerAberta = null;

const ETAPAS_PADRAO = [
  'Acórdão - PSO',
  'Acórdão - PSS',
  'Auto de Infração - PSO',
  'Auto de Infração - PSS',
  'Decisão da Presidência - Despacho',
  'Decisão da Presidência - PSO',
  'Decisão da Presidência - PSS',
  'Denúncia',
  'Denúncia Recebida',
  'Despacho do Relator',
  'Diligência',
  'Nota de Admissibilidade',
  'Parecer Técnico',
  'Parecer Técnico Conclusivo',
  'Pedido de Reconsideração',
  'Decisão de Indeferimento',
  // Rito recursal, nesta ordem
  'Admissão de Recurso',
  'Parecer Técnico Recursal',
  'Despacho de Distribuição Recursal',
  'Despacho do Relator Recursal',
  'Plenário',
];

function renderDatalistEtapasPadrao(id) {
  const nomesOrdenados = [...ETAPAS_PADRAO].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
  return `<datalist id="${id}">${nomesOrdenados.map((nome) => `<option value="${esc(nome)}"></option>`).join('')}</datalist>`;
}

// Posição de rolagem de cada painel. Painéis como Processos, Panorama e
// Início são remontados ao serem abertos, o que jogava a tela para o topo:
// ao sair, guardamos onde a pessoa estava; ao voltar, o painel restaura
// (restaurarScrollPainel) assim que terminar de montar.
const scrollPorPainel = new Map();
let scrollPendente = null;

function lembrarScrollPainelAtivo() {
  const atual = document.querySelector('.panel.active-panel');
  if (atual) scrollPorPainel.set(atual.id, window.scrollY);
}

// Chamado no fim do render do painel: aplica a posição pendente só se for
// dele (uma re-renderização por atualização de dados não mexe no scroll).
function restaurarScrollPainel(painelId) {
  if (!scrollPendente || scrollPendente.id !== painelId) return;
  const y = scrollPendente.y;
  scrollPendente = null;
  requestAnimationFrame(() => window.scrollTo(0, y));
}

function activatePanel(targetPanelId, selectedItem) {
  lembrarScrollPainelAtivo();
  navItems.forEach((nav) => {
    const isActive = nav === selectedItem;
    nav.classList.toggle('active', isActive);
    nav.setAttribute('aria-selected', String(isActive));
  });

  panels.forEach((panel) => {
    panel.classList.toggle('active-panel', panel.id === targetPanelId);
  });
  // Volta para onde a pessoa estava neste painel (ou ao topo, na primeira vez).
  scrollPendente = { id: targetPanelId, y: scrollPorPainel.get(targetPanelId) || 0 };
  window.scrollTo(0, scrollPendente.y);

  const tituloEl = document.querySelector('.topbar-title');
  const rotulo = selectedItem?.querySelector('span:last-child')?.textContent?.trim();
  if (tituloEl && rotulo) tituloEl.textContent = rotulo;

  // Marca o grupo que contém o painel ativo (quando fechado, mostra um ponto)
  // e abre o grupo se a pessoa chegou ao painel por outro caminho (busca,
  // clique num card) com ele fechado.
  document.querySelectorAll('.nav-group').forEach((grupo) => {
    const ativoDentro = Boolean(selectedItem && grupo.contains(selectedItem));
    grupo.classList.toggle('tem-ativo', ativoDentro);
    if (ativoDentro && !grupo.open) grupo.open = true;
  });
}

// Grupos do menu lateral: fechados por padrão; o que a pessoa abrir fica
// lembrado no navegador.
const NAV_GRUPOS_STORAGE = 'anresf.menu.grupos.abertos';
(function iniciarGruposMenu() {
  let abertos = [];
  try { abertos = JSON.parse(localStorage.getItem(NAV_GRUPOS_STORAGE) || '[]'); } catch (e) { abertos = []; }
  document.querySelectorAll('.nav-group').forEach((grupo) => {
    const chave = grupo.dataset.navGroup;
    grupo.open = Array.isArray(abertos) && abertos.includes(chave);
    grupo.addEventListener('toggle', () => {
      const lista = Array.from(document.querySelectorAll('.nav-group[open]')).map((g) => g.dataset.navGroup);
      try { localStorage.setItem(NAV_GRUPOS_STORAGE, JSON.stringify(lista)); } catch (e) { /* sem storage */ }
    });
  });
})();

// Hoje em 'AAAA-MM-DD' (valor de <input type="date">), no fuso local.
function hojeIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Ctrl+Enter (ou Cmd+Enter) envia o formulário em que a pessoa está digitando
// — vale para modais e para o drawer, inclusive dentro de textarea, onde o
// Enter sozinho só quebra linha.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
  const form = event.target?.closest?.('form');
  if (!form || !form.isConnected) return;
  event.preventDefault();
  if (typeof form.requestSubmit === 'function') form.requestSubmit();
  else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
});

function esc(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

// Imprime SOMENTE um elemento (a tabela/área de dados do painel), não a página
// inteira. Usa a técnica de visibilidade via @media print: marca o alvo com a
// classe .print-target e o body com .printing; o CSS esconde tudo o resto e
// posiciona só o alvo. Restaura o estado ao terminar a impressão.
function imprimirSomente(alvo) {
  if (!alvo) { window.print(); return; }
  document.querySelectorAll('.print-target').forEach((el) => el.classList.remove('print-target'));
  alvo.classList.add('print-target');
  document.body.classList.add('printing');
  const restaurar = () => {
    document.body.classList.remove('printing');
    alvo.classList.remove('print-target');
    window.removeEventListener('afterprint', restaurar);
  };
  window.addEventListener('afterprint', restaurar);
  // fallback caso o afterprint não dispare (alguns navegadores)
  setTimeout(restaurar, 60000);
  window.print();
}

function groupBy(array, callback) {
  return array.reduce((grupos, item) => {
    const chave = callback(item);
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(item);
    return grupos;
  }, new Map());
}

function valor(valor, fallback = '—') {
  return valor === null || valor === undefined || valor === '' ? fallback : valor;
}

function numeroCaso(row) {
  return String(row.casoRaiz || row.numero_caso || row.caso_banco_id || row.caso || 'Caso');
}

function casoDaEtapa(row) {
  if (row.ramo) return `${numeroCaso(row)}.${row.ramo}`;
  return numeroCaso(row);
}

function ordemNumero(row) {
  const ordem = Number(row.ordem ?? row.ordemLabel ?? 0);
  return Number.isFinite(ordem) ? ordem : 0;
}

function compararCaso(a, b) {
  return String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' });
}

function stageSort(a, b) {
  const porCaso = compararCaso(casoDaEtapa(a), casoDaEtapa(b));
  if (porCaso !== 0) return porCaso;
  return ordemNumero(a) - ordemNumero(b);
}

function normStatus(status) {
  const texto = String(status || '').trim().toLowerCase();
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-');
}

// Tipo-base da etapa para fins de UNICIDADE DE ID. A NATUREZA da etapa \u00e9 tudo
// que vem ANTES do primeiro " - " (tra\u00e7o entre espa\u00e7os); o sufixo depois do
// " - " (PSS, PSO, Despacho, \u2026) \u00e9 s\u00f3 uma varia\u00e7\u00e3o do mesmo tipo. Assim
// "Decis\u00e3o da Presid\u00eancia - Despacho/PSS/PSO" contam como o MESMO tipo (mesmo
// espa\u00e7o de IDs), e "Auto de Infra\u00e7\u00e3o - PSS/PSO" idem. Etapas sem " - " usam o
// nome inteiro. Fonte \u00fanica compartilhada por todos os pain\u00e9is (Controle de
// IDs, sugest\u00e3o de ID no Fluxograma, etc.) para garantir comportamento id\u00eantico.
function tipoBaseEtapa(nomeEtapa) {
  const base = String(nomeEtapa || '').split(/\s+[-\u2013\u2014]\s+/)[0];
  return normStatus(base);
}

function statusCaso(rows) {
  return valor(rows.find((row) => row.statusCaso)?.statusCaso);
}

function responsavel(status) {
  const normalizado = normStatus(status);
  if (normalizado.includes('clube')) return 'Clube';
  if (normalizado.includes('anresf')) return 'ANRESF';
  if (normalizado.includes('finalizado')) return 'Concluído';
  return 'Unidade Técnica';
}

function isFinalizada(row) {
  return normStatus(row.statusEtapa) === 'finalizado';
}

function currentRows(rows) {
  const ordenadas = [...rows].sort(stageSort);
  const pendente = ordenadas.find((row) => !isFinalizada(row));
  return pendente || ordenadas[ordenadas.length - 1] || {};
}

function stepClass(row, atual) {
  const status = normStatus(row.statusEtapa);
  const classes = ['step'];

  if (status === 'finalizado') classes.push('finalizado');
  else if (status.includes('pendente-clube')) classes.push('pendente-clube');
  else if (status.includes('pendente-anresf')) classes.push('pendente-anresf');
  else if (status.includes('critico') || status.includes('atrasado')) classes.push('critico');
  else if (status.includes('aguardando')) classes.push('sem-status');
  else if (status) classes.push('pendente-anresf');
  else classes.push('sem-status');

  if (row === atual) classes.push('current');

  return classes.join(' ');
}

function statusPill(status) {
  const normalizado = normStatus(status);
  let classe = 'gold';
  if (normalizado === 'finalizado') classe = 'green';
  else if (normalizado === 'julgado') classe = 'purple'; // caso julgado, ainda não encerrado
  else if (normalizado === 'em-fase-de-recurso') classe = 'orange'; // caso com recurso em curso
  else if (normalizado.includes('clube')) classe = 'orange';
  else if (normalizado.includes('anresf') || normalizado.includes('andamento')) classe = 'blue';
  else if (normalizado.includes('aguardando')) classe = 'neutral';
  else if (normalizado.includes('critico') || normalizado.includes('atrasado')) classe = 'red';
  else if (!normalizado) classe = 'neutral';
  return `<span class="pill ${classe}">${esc(valor(status))}</span>`;
}

function origemPill(origem) {
  return `<span class="pill blue">${esc(valor(origem, 'Origem —'))}</span>`;
}

function seriePill(serie) {
  return `<span class="pill gold">${esc(valor(serie, 'Série —'))}</span>`;
}

function documento(row) {
  if (!row || row.semId || !row.id) return 'Sem ID';
  return row.id;
}

// --- Sugestão de "Responsável": lista de usuários (dropdown) + escrita livre ---
// Os inputs de responsável usam list="lista-responsaveis" (datalist nativo),
// que combina uma lista suspensa com digitação livre.
let _usuariosSistema = null;

async function carregarUsuariosSistema() {
  if (Array.isArray(_usuariosSistema)) return _usuariosSistema;
  try {
    const resposta = await fetch('/api/usuarios');
    _usuariosSistema = resposta.ok ? await resposta.json() : [];
  } catch (erro) {
    _usuariosSistema = [];
  }
  if (!Array.isArray(_usuariosSistema)) _usuariosSistema = [];
  return _usuariosSistema;
}

function atualizarListaResponsaveis() {
  const datalist = document.querySelector('#lista-responsaveis');
  if (!datalist) return;
  // Nomes dos usuários do sistema + responsáveis já usados em etapas e tarefas.
  // Grafias iguais sem acento/caixa ("Jose Fausto" / "José Fausto") viram uma
  // só: vale o nome cadastrado no sistema; sem cadastro, a grafia mais usada.
  const textos = [];
  (Array.isArray(dadosTarefas) ? dadosTarefas : []).forEach((t) => { if (t.responsavel) textos.push(t.responsavel); });
  (Array.isArray(dadosFluxograma) ? dadosFluxograma : []).forEach((r) => { if (r.responsavel) textos.push(r.responsavel); });
  // Peso alto para o cadastro: a grafia oficial ganha de qualquer contagem.
  (Array.isArray(_usuariosSistema) ? _usuariosSistema : []).forEach((u) => { if (u && u.nome) for (let i = 0; i < 1000; i += 1) textos.push(u.nome); });
  const nomes = typeof sugestoesMaisUsadas === 'function' ? sugestoesMaisUsadas(textos) : Array.from(new Set(textos));
  datalist.innerHTML = nomes
    .sort((a, b) => String(a).localeCompare(String(b), 'pt-BR'))
    .map((n) => `<option value="${esc(n)}"></option>`)
    .join('');
}

carregarUsuariosSistema().then(atualizarListaResponsaveis);

// Datalist de sugestão do "Nome da etapa" (os nomes padrão + todos os já
// usados no sistema). Repopulado sempre que os dados do Fluxograma mudam.
// Objeto e Sanção têm sugestões próprias, por tipo de etapa
// (js/sugestoes-etapa.js).
// Base automática dos nomes de etapa: os padrão e os já usados, em ordem
// alfabética.
function nomesEtapaBase() {
  const rows = Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
  const nomes = new Set(ETAPAS_PADRAO);
  rows.forEach((r) => { const n = (r.etapa || '').trim(); if (n) nomes.add(n); });
  return Array.from(nomes).sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { sensitivity: 'base' }));
}

// Nomes da lista suspensa "Nome da etapa": a lista salva em Administração ›
// Listas suspensas, na ordem salva; sem ela, a base automática.
function nomesEtapaDisponiveis() {
  return typeof listaItens === 'function' ? listaItens('etapas', nomesEtapaBase()) : nomesEtapaBase();
}

function atualizarListasEtapa() {
  const rows = Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
  const dlEtapas = document.querySelector('#lista-etapas-padrao');
  if (dlEtapas) {
    dlEtapas.innerHTML = nomesEtapaDisponiveis().map((n) => `<option value="${esc(n)}"></option>`).join('');
  }
}

atualizarListasEtapa();

navItems.forEach((item) => {
  item.addEventListener('click', () => {
    activatePanel(item.dataset.panel, item);
  });
});

