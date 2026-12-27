const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Definição única de pendência (js/pendencias-nucleo.js). Casos, clubes e
// datas inventados; "hoje" é fixo.
const contexto = {
  console,
  normStatus: (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  numeroCaso: (row) => String(row.casoRaiz || row.numero_caso || 'Caso'),
  esc: (s) => String(s),
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync('js/pendencias-nucleo.js', 'utf8'), contexto);
const c = contexto;
const HOJE = '2026-12-27';
const j = (x) => JSON.parse(JSON.stringify(x));

let id = 1;
const etapa = (caso, statusEtapa, extra = {}) => ({ etapa_banco_id: id++, casoRaiz: String(caso), etapa: 'Etapa inventada', statusEtapa, prazoFinal: '', ...extra });
const tarefa = (etapaRow, extra = {}) => ({ id: id++, etapa_id: etapaRow.etapa_banco_id, numero_caso: Number(etapaRow.casoRaiz), status_tarefa: 'Pendente', responsavel: 'Ana Prado', data_final: null, ...extra });

test('pendência é etapa Pendente ANRESF ou Pendente Clube e tarefa não concluída; etapa futura não conta', () => {
  const e1 = etapa(1, 'Pendente ANRESF');
  const e2 = etapa(2, 'Pendente Clube');
  const e3 = etapa(3, 'Aguardando etapa anterior', { prazoFinal: '01/12/2026' });
  const e4 = etapa(4, 'Finalizado');
  const sem = { casoRaiz: '5', statusEtapa: 'Pendente ANRESF' }; // caso sem etapa cadastrada: não tem id de banco
  const itens = c.pendencias({ etapas: [e1, e2, e3, e4, sem], tarefas: [tarefa(e4), tarefa(e4, { status_tarefa: 'Concluída' })], hojeIso: HOJE });
  assert.deepEqual(j(itens.map((p) => `${p.tipo}:${p.caso}:${p.com}`)), ['Etapa:1:ANRESF', 'Etapa:2:Clube', 'Tarefa:4:ANRESF']);
  assert.equal(c.pendStatusDaEtapa('pendente anresf'), 'ANRESF', 'caixa e acento não mudam');
  assert.equal(c.pendStatusDaEtapa('Pendente ANRESF e Clube'), '', 'só os dois status exatos');
});

test('etapa pendente com tarefa aberta conta duas pendências, num caso só', () => {
  const e = etapa(7, 'Pendente ANRESF');
  const r = c.pendenciasResumo(c.pendencias({ etapas: [e], tarefas: [tarefa(e)], hojeIso: HOJE }));
  assert.deepEqual(j([r.pendencias, r.casos]), [2, 1]);
});

test('vencida: prazo antes de hoje; hoje e sem prazo não vencem', () => {
  const e = etapa(1, 'Pendente ANRESF', { prazoFinal: '26/12/2026' });
  const hoje = etapa(2, 'Pendente ANRESF', { prazoFinal: '27/12/2026' });
  const futuro = etapa(3, 'Pendente Clube', { prazoFinal: '2027-01-05' });
  const semPrazo = etapa(4, 'Pendente ANRESF');
  const itens = c.pendencias({ etapas: [e, hoje, futuro, semPrazo], tarefas: [tarefa(e, { data_final: '2026-11-01' })], hojeIso: HOJE });
  assert.deepEqual(j(itens.map((p) => `${p.situacao}:${p.dias}`)), ['vencida:-1', 'hoje:0', 'a-vencer:9', 'sem-prazo:null', 'vencida:-56']);
  const r = c.pendenciasResumo(itens);
  assert.deepEqual(j([r.pendencias, r.casos, r.vencidas, r.casosVencidos, r.semPrazo]), [5, 4, 2, 1, 1], 'as duas vencidas são do mesmo caso');
});

test('com quem está: a etapa pelo status, a tarefa pelo responsável', () => {
  const e = etapa(1, 'Finalizado');
  const itens = c.pendencias({ etapas: [e, etapa(2, 'Pendente Clube')], tarefas: [tarefa(e, { responsavel: 'Clube' }), tarefa(e, { responsavel: 'Bruno Lima' }), tarefa(e, { responsavel: '' })], hojeIso: HOJE });
  assert.deepEqual(j(itens.map((p) => p.com)), ['Clube', 'Clube', 'ANRESF', 'ANRESF']);
  const r = c.pendenciasResumo(itens);
  assert.deepEqual(j([r.anresf, r.clube]), [{ pendencias: 2, casos: 1 }, { pendencias: 2, casos: 2 }]);
});

test('por caso: com quem está, quantas vencidas e o prazo mais próximo', () => {
  const e = etapa(9, 'Pendente ANRESF', { prazoFinal: '10/01/2027' });
  const outra = etapa(10, 'Pendente Clube');
  const porCaso = c.pendenciasPorCaso(c.pendencias({ etapas: [e, outra], tarefas: [tarefa(e, { responsavel: 'Clube', data_final: '2026-12-20' })], hojeIso: HOJE }));
  assert.deepEqual(j([porCaso.get('9').total, porCaso.get('9').vencidas, porCaso.get('9').com, porCaso.get('9').proximoPrazo, porCaso.get('9').dias]), [2, 1, 'ANRESF e Clube', '2026-12-20', -7]);
  assert.deepEqual(j([porCaso.get('10').com, porCaso.get('10').proximoPrazo, porCaso.get('10').dias]), ['Clube', '', null]);
  assert.equal(porCaso.has('11'), false, 'caso sem pendência não entra');
});

test('a tarefa fica no caso da etapa dela; sem a etapa, no número gravado na tarefa', () => {
  const e = etapa('12', 'Finalizado');
  const itens = c.pendencias({ etapas: [e], tarefas: [tarefa(e, { numero_caso: 999 }), { id: 500, etapa_id: 12345, numero_caso: 13, status_tarefa: 'Pendente' }], hojeIso: HOJE });
  assert.deepEqual(j(itens.map((p) => p.caso)), ['12', '13']);
});

test('texto dos totais: os dois números, na ordem pedida por cada tela', () => {
  const e = etapa(1, 'Pendente ANRESF', { prazoFinal: '01/12/2026' });
  const r = c.pendenciasResumo(c.pendencias({ etapas: [e, etapa(2, 'Pendente Clube')], tarefas: [tarefa(e)], hojeIso: HOJE }));
  assert.equal(c.pendTextoTotal(r), '3 pendências em 2 casos');
  assert.equal(c.pendTextoTotal(r, 'casos'), '2 casos com pendência, 3 pendências');
  assert.equal(c.pendTextoVencidas(r), '1 vencida em 1 caso');
  assert.equal(c.pendTextoVencidas(r, 'casos'), '1 caso com prazo vencido, 1 pendência vencida');
  assert.equal(c.pendTextoTotal(c.pendenciasResumo([])), 'Nenhuma pendência');
  const faixa = c.pendFaixaTotaisHtml(c.pendencias({ etapas: [e], tarefas: [], hojeIso: HOJE }), { primeiro: 'casos' });
  assert.match(faixa, /data-pend-pendencias="1" data-pend-casos="1" data-pend-vencidas="1" data-pend-casos-vencidos="1"/);
  assert.match(faixa, /1 caso com pendência, 1 pendência/);
});
