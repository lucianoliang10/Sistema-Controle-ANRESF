const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Dossiê do Clube: o status de cada caso é o informado no caso (Em andamento,
// Julgado, Em fase de recurso, Finalizado), não só "todas as etapas
// finalizadas". Clubes e casos inventados.
const semAcento = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const contexto = {
  console, document: { querySelector: () => null, querySelectorAll: () => [] }, navItems: [],
  normStatus: (s) => semAcento(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  isFinalizada: (row) => semAcento(row.statusEtapa) === 'finalizado',
  compararCaso: (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }),
  esc: (s) => String(s), groupBy: (l, f) => l.reduce((m, i) => { const k = f(i); if (!m.has(k)) m.set(k, []); m.get(k).push(i); return m; }, new Map()),
  currentRows: (rows) => rows[rows.length - 1] || {}, dadosFluxograma: [],
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync('js/panels/operacional.js', 'utf8'), contexto);
const c = contexto;
const etapa = (statusCaso, statusEtapa = 'Finalizado', nome = 'Acórdão - PSO') => ({ casoRaiz: '1', clube: 'Clube Inventado', etapa: nome, statusEtapa, statusCaso });

test('status do caso: vale o informado no caso, com os quatro status', () => {
  assert.equal(c.opStatusCaso([etapa('Julgado')]), 'Julgado', 'todas as etapas finalizadas, mas o caso está Julgado');
  assert.equal(c.opStatusCaso([etapa('Em fase de recurso')]), 'Em fase de recurso');
  assert.equal(c.opStatusCaso([etapa('Em andamento')]), 'Em andamento');
  assert.equal(c.opStatusCaso([etapa('Finalizado')]), 'Finalizado');
  assert.equal(c.opStatusCaso([etapa('julgado'), etapa(null, 'Pendente ANRESF')]), 'Julgado', 'caixa e etapas abertas não mudam');
});

test('status do caso: indeferimento encerra; sem status informado, decide pelas etapas', () => {
  assert.equal(c.opStatusCaso([etapa('Em andamento', 'Finalizado', 'Decisão de Indeferimento')]), 'Finalizado');
  assert.equal(c.opStatusCaso([etapa(null), etapa(null)]), 'Finalizado');
  assert.equal(c.opStatusCaso([etapa(null), etapa(null, 'Pendente Clube')]), 'Em andamento');
  assert.equal(c.opStatusCaso([etapa('Finalizado'), etapa(null, 'Pendente Clube')]), 'Em andamento', 'caso dito finalizado com etapa aberta segue em andamento');
});

test('Dossiê: o seletor de casos mostra o status real', () => {
  assert.equal(c.dossieCasoLabel({ caso: '29', clube: 'Clube Inventado', origem: 'Solvência', status: c.opStatusCaso([etapa('Julgado')]), prazo: '' }), 'Caso 29 · Clube Inventado · Solvência · Julgado');
  assert.match(c.opStatusPill('Julgado'), /purple/);
  assert.match(c.opStatusPill('Em fase de recurso'), /orange/);
});
