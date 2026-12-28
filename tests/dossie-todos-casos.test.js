const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Dossiê do Clube: "Todos os casos" é uma escolha que fica e mostra todos os
// casos do clube; ao abrir o painel, trocar de clube ou limpar os filtros, vale
// o primeiro caso do clube. Clubes, casos e tarefas inventados.
const semAcento = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const painel = { innerHTML: '' };
const ouvintes = {};
const campo = (nome) => ({ addEventListener: (evento, fn) => { ouvintes[nome] = fn; } });
const contexto = {
  console, navItems: [],
  document: {
    querySelector: (sel) => ({ '#dossie': painel, '#dossie-clube': campo('clube'), '#dossie-caso': campo('caso') }[sel] || null),
    querySelectorAll: () => [],
  },
  normStatus: (s) => semAcento(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  isFinalizada: (row) => semAcento(row.statusEtapa) === 'finalizado',
  compararCaso: (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }),
  esc: (s) => String(s), groupBy: (l, f) => l.reduce((m, i) => { const k = f(i); if (!m.has(k)) m.set(k, []); m.get(k).push(i); return m; }, new Map()),
  currentRows: (rows) => { const o = [...rows].sort((a, b) => a.ordem - b.ordem); return o.find((r) => semAcento(r.statusEtapa) !== 'finalizado') || o[o.length - 1] || {}; },
  documento: (row) => row.id || '—',
  dadosFluxograma: [], dadosTarefas: [],
};
vm.createContext(contexto);
for (const arquivo of ['js/pendencias-nucleo.js', 'js/arrecadacao.js', 'js/panels/operacional.js', 'js/resumo-caso.js']) vm.runInContext(fs.readFileSync(arquivo, 'utf8'), contexto);
const c = contexto;
const estado = vm.runInContext('opState', contexto);

let banco = 1;
const e = (caso, clube, ordem, nome, status, data, extra = {}) => ({ etapa_banco_id: banco++, caso_banco_id: caso, casoRaiz: String(caso), clube, serie: 'B', origem: 'Solvência', etapa: nome, ordem, statusEtapa: status, dataEnvio: data, ...extra });
c.dadosFluxograma = [
  e(10, 'Clube Alfa', 1, 'Auto de Infração - PSO', 'Finalizado', '01/03/2026', { statusCaso: 'Finalizado', sancao: 'Advertência', prazoFinal: '15/03/2026', resumoCaso: { trata: 'Resumo inventado do caso 10.' } }),
  e(11, 'Clube Alfa', 1, 'Ofício de Intimação', 'Finalizado', '02/04/2026', { statusCaso: 'Em andamento' }),
  e(11, 'Clube Alfa', 2, 'Parecer Técnico', 'Pendente ANRESF', '03/05/2026', { statusCaso: 'Em andamento', prazoFinal: '20/08/2099' }),
  e(12, 'Clube Alfa', 1, 'Manifestação do Clube', 'Pendente Clube', '04/06/2026', { statusCaso: 'Em andamento', prazoFinal: '10/02/2099' }),
  e(20, 'Clube Beta', 1, 'Nota Técnica de Admissibilidade', 'Pendente ANRESF', '05/07/2026', { statusCaso: 'Em andamento', origem: 'Denúncia' }),
];
c.dadosTarefas = [
  { id: 1, clube: 'Clube Alfa', numero_caso: 11, observacao: 'Tarefa inventada do caso 11', data_inicial: '2026-05-10' },
  { id: 2, clube: 'Clube Alfa', numero_caso: 12, observacao: 'Tarefa inventada do caso 12', data_inicial: '2026-06-10' },
  { id: 3, clube: 'Clube Beta', numero_caso: 20, observacao: 'Tarefa inventada do caso 20', data_inicial: '2026-07-10' },
];

const selecionado = (id) => painel.innerHTML.match(new RegExp(`<select id="${id}">(.*?)</select>`, 's'))[1].match(/<option (?:value="([^"]*)" )?selected>([^<]*)/);
const casoNoSeletor = () => selecionado('dossie-caso')[1];
const clubeNoSeletor = () => selecionado('dossie-clube')[2];
const kpi = (rotulo) => painel.innerHTML.match(new RegExp(`<strong>([^<]*)</strong><span>${rotulo}</span>`))[1];
const meta = (rotulo) => painel.innerHTML.match(new RegExp(`<span>${rotulo}</span><strong>([^<]*)</strong>`))[1];
const casosNaTabela = () => Array.from(painel.innerHTML.matchAll(/<tr data-caso="([^"]*)"/g), (m) => m[1]);
const resumosDeCaso = () => Array.from(painel.innerHTML.matchAll(/<h3>Resumo do caso · ([^<]*)<\/h3>/g), (m) => m[1]);
async function escolher(nome, valor) { ouvintes[nome]({ target: { value: valor } }); await new Promise(setImmediate); }

test('caso mostrado: "todos" fica; sem escolha ou caso de outro clube, o primeiro do clube', () => {
  const casos = [{ caso: '10' }, { caso: '11' }];
  assert.equal(c.dossieCasoEfetivo('todos', casos), 'todos');
  assert.equal(c.dossieCasoEfetivo('11', casos), '11');
  assert.equal(c.dossieCasoEfetivo('', casos), '10');
  assert.equal(c.dossieCasoEfetivo('20', casos), '10', 'caso que não é do clube');
  assert.equal(c.dossieCasoEfetivo('', []), 'todos', 'clube sem caso');
});

test('próximo prazo do clube: o mais próximo entre os próximos prazos dos casos mostrados', () => {
  const situacoes = new Map([['10', { proximoPrazo: '2099-08-20' }], ['11', { proximoPrazo: '2099-02-10' }], ['12', { proximoPrazo: '' }], ['13', { proximoPrazo: '2098-01-01' }]]);
  assert.equal(c.dossieProximoPrazo([{ caso: '10' }, { caso: '11' }, { caso: '12' }], situacoes), '10/02/2099');
  assert.equal(c.dossieProximoPrazo([{ caso: '12' }], situacoes), '', 'caso sem pendência com prazo');
  assert.equal(c.dossieProximoPrazo([{ caso: '99' }], situacoes), '');
});

test('Dossiê: abre no primeiro clube e no primeiro caso dele', async () => {
  await c.renderDossie();
  assert.equal(clubeNoSeletor(), 'Clube Alfa');
  assert.equal(casoNoSeletor(), '10');
  assert.equal(kpi('Total de casos'), '1');
  assert.deepEqual(casosNaTabela(), ['10']);
  assert.deepEqual(resumosDeCaso(), ['Caso 10']);
});

test('Dossiê: "Todos os casos" fica selecionado e mostra todos os casos do clube', async () => {
  await escolher('caso', 'todos');
  assert.equal(casoNoSeletor(), 'todos');
  assert.equal(estado.dossieCaso, 'todos');
  const html = painel.innerHTML;
  // Indicadores e Resumo regulatório
  assert.equal(kpi('Total de casos'), '3');
  assert.equal(kpi('Em andamento'), '2');
  assert.equal(kpi('Finalizados'), '1');
  assert.equal(kpi('Com sanção'), '1');
  assert.equal(kpi('Pend. clube'), '1');
  // Pendências pela definição única: a etapa do caso 11 e as duas tarefas
  // abertas (casos 11 e 12), todas com a ANRESF.
  assert.equal(kpi('Pend. ANRESF'), '3');
  assert.equal(meta('Processos'), '3');
  assert.equal(meta('Situação'), '2 em andamento · 1 finalizado');
  assert.equal(meta('Próximo prazo'), '10/02/2099');
  // Linha do tempo: etapas e tarefas dos três casos, nada do outro clube
  for (const evento of ['Auto de Infração - PSO · Caso 10', 'Parecer Técnico · Caso 11', 'Tarefa inventada do caso 11 · Caso 11', 'Manifestação do Clube · Caso 12', 'Tarefa inventada do caso 12 · Caso 12']) assert.ok(html.includes(`<span>${evento}</span>`), evento);
  assert.ok(!html.includes('Caso 20'), 'caso de outro clube não aparece');
  // Tabela, pendências e resumos
  assert.deepEqual(casosNaTabela(), ['10', '11', '12']);
  assert.ok(html.includes('<h4>Parecer Técnico</h4><p>Caso 11 · ANRESF'));
  assert.ok(html.includes('<h4>Manifestação do Clube</h4><p>Caso 12 · Clube'));
  assert.deepEqual(resumosDeCaso(), ['Caso 10', 'Caso 11', 'Caso 12']);
  assert.ok(html.includes('Resumo inventado do caso 10.'));

  await c.renderDossie();
  assert.equal(casoNoSeletor(), 'todos', 'redesenhar o painel (atualização automática) mantém a escolha');
});

test('Dossiê: escolher um caso depois de "Todos os casos" volta a mostrar só ele', async () => {
  await escolher('caso', '12');
  assert.equal(casoNoSeletor(), '12');
  assert.equal(kpi('Total de casos'), '1');
  assert.deepEqual(casosNaTabela(), ['12']);
  assert.deepEqual(resumosDeCaso(), ['Caso 12']);
});

test('Dossiê: trocar de clube mostra o primeiro caso do novo clube', async () => {
  await escolher('caso', 'todos');
  await escolher('clube', 'Clube Beta');
  assert.equal(clubeNoSeletor(), 'Clube Beta');
  assert.equal(casoNoSeletor(), '20');
  assert.deepEqual(casosNaTabela(), ['20']);
  await escolher('clube', 'Clube Alfa');
  assert.equal(casoNoSeletor(), '10');
});

test('Dossiê: limpar filtros volta ao primeiro clube e ao primeiro caso', async () => {
  await escolher('clube', 'Clube Beta');
  await escolher('caso', 'todos');
  assert.equal(casoNoSeletor(), 'todos');
  await c.clearOperationalFilters('dossie');
  assert.equal(clubeNoSeletor(), 'Clube Alfa');
  assert.equal(casoNoSeletor(), '10');
});
