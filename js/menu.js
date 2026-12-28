// Menu lateral com cinco itens. As telas de cada item viram abas no alto da
// página (#secao-abas).
//
// Nada mudou de nome: cada tela continua sendo um painel próprio
// (<section class="panel">) e o seu botão continua sendo
// button.nav-item[data-panel="…"], com os mesmos cliques de antes. Os botões
// só saíram da barra lateral e passaram a ser as abas da seção. Quem abre uma
// tela por outro caminho (busca, clique num caso, automação) continua
// chamando activatePanel ou clicando no botão; o menu só acompanha.
//
// "Prazos", na Agenda, não é um painel novo: abre a lista completa de
// pendências do Início, ordenada por prazo.

const MENU_PRAZOS = 'prazos';
// Cada aba: [chave, rótulo]. A chave é o id do painel, o nome do pilar
// (Solvência e Indicadores, que têm as suas próprias abas) ou MENU_PRAZOS.
const MENU = [
  { key: 'inicio', rotulo: 'Início', abas: [['inicio', 'Início']] },
  { key: 'casos', rotulo: 'Casos', abas: [['macro', 'Lista de casos'], ['fluxograma', 'Página do caso']] },
  { key: 'agenda', rotulo: 'Agenda', abas: [['julgamentos', 'Julgamentos'], [MENU_PRAZOS, 'Prazos']] },
  { key: 'relatorios', rotulo: 'Relatórios', abas: [['panorama', 'Panorama'], ['sancoes', 'Sanções'], ['arrecadacao', 'Arrecadação'], ['dossie', 'Dossiê do clube'], ['solvencia', 'Solvência'], ['indicadores', 'Indicadores']] },
  { key: 'administracao', rotulo: 'Administração', abas: [['ids', 'Controle de IDs'], ['listas', 'Listas suspensas'], ['armazenamento', 'Armazenamento']] },
];
// "Casos" abre sempre na lista: a página do caso se alcança a partir dela.
const MENU_SEMPRE_NA_PRIMEIRA = ['casos'];
const MENU_ABAS_STORAGE = 'anresf.menu.abas';

// Chave da aba de um painel: o pilar, se o painel for uma tela de pilar.
function menuAbaDoPainel(painelId) {
  const pilar = typeof pilarDoPainel === 'function' ? pilarDoPainel(painelId) : '';
  return pilar || painelId || '';
}

// Seção do menu em que um painel aparece ('' se não estiver em nenhuma).
function menuSecaoDoPainel(painelId) {
  const aba = menuAbaDoPainel(painelId);
  const secao = MENU.find((s) => s.abas.some(([chave]) => chave === aba));
  return secao ? secao.key : '';
}

// Aba que o item do menu abre: a última usada na seção, ou a primeira.
function menuAbaInicial(secaoKey, lembradas = {}) {
  const secao = MENU.find((s) => s.key === secaoKey);
  if (!secao) return '';
  const primeira = secao.abas[0][0];
  if (MENU_SEMPRE_NA_PRIMEIRA.includes(secaoKey)) return primeira;
  const lembrada = lembradas && lembradas[secaoKey];
  return secao.abas.some(([chave]) => chave === lembrada) ? lembrada : primeira;
}

let menuAbasLembradas = {};
// A lista de prazos da Agenda está aberta (o painel na tela é o Início).
let menuPrazosNaAgenda = false;
function menuPrazosAberto() { return menuPrazosNaAgenda; }

function menuBotaoDaAba(chave) {
  if (chave === MENU_PRAZOS) return document.querySelector('#secao-abas [data-menu-atalho="prazos"]');
  return document.querySelector(`.nav-item[data-pilar="${chave}"]`) || document.querySelector(`.nav-item[data-panel="${chave}"]`);
}

// Marca o item do menu, mostra as abas da seção e põe o nome dela no título.
function menuAtualizar(painelId) {
  const naAgenda = menuPrazosNaAgenda && painelId === 'inicio';
  const secaoKey = naAgenda ? 'agenda' : menuSecaoDoPainel(painelId);
  const aba = naAgenda ? MENU_PRAZOS : menuAbaDoPainel(painelId);
  const secao = MENU.find((s) => s.key === secaoKey);

  document.querySelectorAll('.side-nav [data-menu]').forEach((item) => {
    const ativo = item.dataset.menu === secaoKey;
    item.classList.toggle('active', ativo);
    if (ativo) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
  });

  const barra = document.querySelector('#secao-abas');
  if (barra) {
    barra.hidden = !secao || secao.abas.length < 2;
    barra.querySelectorAll('[data-menu-abas]').forEach((lista) => { lista.hidden = lista.dataset.menuAbas !== secaoKey; });
    barra.querySelectorAll('[role="tab"]').forEach((botao) => {
      const ativa = botao === (secao ? menuBotaoDaAba(aba) : null);
      botao.classList.toggle('active', ativa);
      botao.setAttribute('aria-selected', String(ativa));
      botao.tabIndex = ativa ? 0 : -1;
    });
  }

  const titulo = document.querySelector('.topbar-title');
  if (titulo && secao) titulo.textContent = secao.rotulo;

  if (secao && aba && menuAbasLembradas[secaoKey] !== aba) {
    menuAbasLembradas[secaoKey] = aba;
    try { localStorage.setItem(MENU_ABAS_STORAGE, JSON.stringify(menuAbasLembradas)); } catch (erro) { /* vale até recarregar */ }
  }
}

// Agenda › Prazos: a lista completa de pendências do Início, por prazo.
function menuAbrirPrazos() {
  const atalho = menuBotaoDaAba(MENU_PRAZOS);
  menuPrazosNaAgenda = true;
  if (typeof inicioAbrirLista === 'function') inicioAbrirLista('todas');
  if (typeof activatePanel === 'function') activatePanel('inicio', atalho);
  if (typeof renderInicio === 'function') renderInicio();
}

// Sai da lista de prazos da Agenda e volta ao Início em blocos.
function menuSairDosPrazos() {
  if (!menuPrazosNaAgenda) return;
  const nav = document.querySelector('.nav-item[data-panel="inicio"]');
  if (typeof activatePanel === 'function') activatePanel('inicio', nav);
}

function menuAbrirAba(chave) {
  if (chave === MENU_PRAZOS) { menuAbrirPrazos(); return; }
  // O clique no botão de sempre faz o resto: troca o painel e o desenha.
  menuBotaoDaAba(chave)?.click();
}

function menuAbrirSecao(secaoKey) {
  const chave = menuAbaInicial(secaoKey, menuAbasLembradas);
  if (chave) menuAbrirAba(chave);
}

(() => {
  if (typeof document === 'undefined' || typeof activatePanel !== 'function') return;
  try { menuAbasLembradas = JSON.parse(localStorage.getItem(MENU_ABAS_STORAGE) || '{}') || {}; } catch (erro) { menuAbasLembradas = {}; }

  // Toda troca de painel passa por aqui.
  const ativarAnterior = activatePanel;
  activatePanel = function activatePanelComMenu(painelId, item) {
    const atalho = menuBotaoDaAba(MENU_PRAZOS);
    // Qualquer outra abertura (menu, busca, clique num caso) encerra a lista
    // de prazos da Agenda; o Início volta a abrir nos blocos.
    if (menuPrazosNaAgenda && !(painelId === 'inicio' && item && item === atalho)) {
      menuPrazosNaAgenda = false;
      if (typeof inicioFecharLista === 'function') inicioFecharLista();
    }
    ativarAnterior(painelId, item);
    menuAtualizar(painelId);
  };

  document.querySelectorAll('.side-nav .menu-item[data-menu]').forEach((item) => {
    item.addEventListener('click', () => menuAbrirSecao(item.dataset.menu));
  });

  const barra = document.querySelector('#secao-abas');
  if (barra) {
    barra.addEventListener('click', (event) => {
      if (event.target.closest('[data-menu-atalho="prazos"]')) menuAbrirPrazos();
    });
    // Setas e Home/End andam entre as abas da seção.
    barra.addEventListener('keydown', (event) => {
      const aba = event.target.closest('[role="tab"]');
      if (!aba) return;
      const abas = Array.from(aba.parentElement.querySelectorAll('[role="tab"]'));
      const i = abas.indexOf(aba);
      const destino = { ArrowRight: abas[(i + 1) % abas.length], ArrowLeft: abas[(i - 1 + abas.length) % abas.length], Home: abas[0], End: abas[abas.length - 1] }[event.key];
      if (!destino) return;
      event.preventDefault();
      destino.click();
      destino.focus();
    });
  }

  const ativo = document.querySelector('.panel.active-panel');
  if (ativo) menuAtualizar(ativo.id);
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { MENU, MENU_PRAZOS, menuAbaDoPainel, menuSecaoDoPainel, menuAbaInicial };
}
