const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

// Menu lateral com cinco itens; as telas de cada item viram abas. Os botões
// button[data-panel] e os painéis continuam com os mesmos nomes.
const { PILARES } = require('../js/panels/pilares.js');
global.pilarDoPainel = require('../js/panels/pilares.js').pilarDoPainel;
const { MENU, MENU_PRAZOS, menuAbaDoPainel, menuSecaoDoPainel, menuAbaInicial } = require('../js/menu.js');

const html = fs.readFileSync('index.html', 'utf8');
const trecho = (inicio, fim) => { const i = html.indexOf(inicio); return html.slice(i, html.indexOf(fim, i)); };
const lateral = trecho('<nav class="side-nav"', '</nav>');
const abas = trecho('<nav class="secao-abas"', '</nav>');
const PAINEIS_DE_SEMPRE = ['inicio', 'panorama', 'dossie', 'fluxograma', 'macro', 'julgamentos', 'sancoes', 'ids', 'solv-panorama', 'ind-resultado', 'arrecadacao', 'armazenamento', 'listas', 'agenda-prazos'];

test('o menu tem cinco itens, na ordem combinada', () => {
  assert.deepEqual(MENU.map((s) => s.rotulo), ['Início', 'Casos', 'Agenda', 'Relatórios', 'Administração']);
  const itens = [...lateral.matchAll(/<button[^>]*data-menu="([^"]+)"[^>]*>.*?<span>([^<]+)<\/span><\/button>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(itens, MENU.map((s) => [s.key, s.rotulo]));
  assert.equal((lateral.match(/<button/g) || []).length, 5);
});

test('cada seção tem as telas pedidas', () => {
  const de = (key) => MENU.find((s) => s.key === key).abas.map(([, rotulo]) => rotulo);
  assert.deepEqual(de('casos'), ['Lista de casos', 'Página do caso']);
  assert.deepEqual(de('agenda'), ['Julgamentos', 'Prazos']);
  assert.deepEqual(de('relatorios'), ['Panorama', 'Sanções', 'Arrecadação', 'Dossiê do clube', 'Solvência', 'Indicadores']);
  assert.deepEqual(de('administracao'), ['Controle de IDs', 'Listas suspensas', 'Armazenamento']);
});

test('os botões data-panel de sempre e o da aba Prazos estão na página, um de cada, com o painel correspondente', () => {
  const botoes = [...html.matchAll(/<button[^>]*class="nav-item[^"]*"[^>]*data-panel="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...botoes].sort(), [...PAINEIS_DE_SEMPRE].sort());
  for (const painel of PAINEIS_DE_SEMPRE) assert.match(html, new RegExp(`<section id="${painel}" class="panel`), painel);
});

test('as abas da página são as do mapa do menu, na mesma ordem e com o mesmo rótulo', () => {
  for (const secao of MENU.filter((s) => s.abas.length > 1)) {
    const i = abas.indexOf(`data-menu-abas="${secao.key}"`);
    assert.ok(i > 0, secao.key);
    const lista = abas.slice(i, abas.indexOf('</div>', i));
    const naPagina = [...lista.matchAll(/<button[^>]*role="tab"[^>]*>(?:<span class="ico"[^>]*>[^<]*<\/span>)?<span>([^<]+)<\/span><\/button>/g)].map((m) => m[1]);
    assert.deepEqual(naPagina, secao.abas.map(([, rotulo]) => rotulo), secao.key);
    for (const [chave] of secao.abas) {
      if (chave === MENU_PRAZOS) assert.match(lista, /data-panel="agenda-prazos" data-menu-atalho="prazos"/);
      if (PILARES[chave]) assert.match(lista, new RegExp(`data-pilar="${chave}"`));
      else assert.match(lista, new RegExp(`data-panel="${chave}"`));
    }
  }
});

test('todo painel da página cai em uma seção do menu', () => {
  const paineis = [...html.matchAll(/<section id="([^"]+)" class="panel/g)].map((m) => m[1]);
  assert.equal(paineis.length, 20);
  for (const painel of paineis) assert.notEqual(menuSecaoDoPainel(painel), '', painel);
  assert.equal(menuSecaoDoPainel('inicio'), 'inicio');
  assert.equal(menuSecaoDoPainel('macro'), 'casos');
  assert.equal(menuSecaoDoPainel('fluxograma'), 'casos');
  assert.equal(menuSecaoDoPainel('julgamentos'), 'agenda');
  assert.equal(menuSecaoDoPainel('agenda-prazos'), 'agenda');
  assert.equal(menuSecaoDoPainel('arrecadacao'), 'relatorios');
  assert.equal(menuSecaoDoPainel('ids'), 'administracao');
  assert.equal(menuSecaoDoPainel('nao-existe'), '');
});

test('telas de Solvência e de Indicadores ficam na aba do seu pilar, em Relatórios', () => {
  for (const painel of ['solv-panorama', 'solv-cruzamento', 'solv-elenco', 'solv-base']) { assert.equal(menuAbaDoPainel(painel), 'solvencia'); assert.equal(menuSecaoDoPainel(painel), 'relatorios'); }
  for (const painel of ['ind-resultado', 'ind-elenco', 'ind-endividamento', 'ind-base']) { assert.equal(menuAbaDoPainel(painel), 'indicadores'); assert.equal(menuSecaoDoPainel(painel), 'relatorios'); }
});

test('o item do menu abre a última aba usada; Casos abre sempre na lista', () => {
  assert.equal(menuAbaInicial('relatorios', {}), 'panorama');
  assert.equal(menuAbaInicial('relatorios', { relatorios: 'solvencia' }), 'solvencia');
  assert.equal(menuAbaInicial('agenda', { agenda: MENU_PRAZOS }), MENU_PRAZOS);
  assert.equal(menuAbaInicial('agenda', { agenda: 'prazos' }), 'agenda-prazos', 'a escolha guardada antes do painel próprio continua valendo');
  assert.equal(menuAbaInicial('administracao', { administracao: 'aba-que-saiu' }), 'ids');
  assert.equal(menuAbaInicial('casos', { casos: 'fluxograma' }), 'macro');
  assert.equal(menuAbaInicial('inicio', {}), 'inicio');
  assert.equal(menuAbaInicial('nao-existe', {}), '');
});

test('o menu é carregado depois dos pilares, e o estilo das abas está na página', () => {
  assert.ok(html.indexOf('js/panels/pilares.js?v=') < html.indexOf('js/menu.js?v='));
  assert.match(html, /<link rel="stylesheet" href="css\/menu\.css\?v=/);
});
