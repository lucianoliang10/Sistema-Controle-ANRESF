const assert = require('node:assert/strict');
const test = require('node:test');

// /api/casos duplicar: a cópia é um molde para um caso novo. Traz as mesmas
// etapas e nasce limpa: sem sanções, sem datas, sem tarefas, sem anexos e sem
// o resumo escrito. Todas as etapas ficam "Aguardando etapa anterior".
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'chave';
const handler = require('../api/casos.js');

const CASO = {
  id: 5, numero_caso: 5, origem: 'Denúncia', clube: 'Vitória', denunciante: 'Cuiabá', periodo: '2026', serie: 'A', status_caso: 'Julgado', observacao: 'obs do caso',
  resumo: { trata: 'Atraso de salários', pontos: 'Três meses', decisao: 'Multa', atencao: 'Reincidente', atualizado_por: 'Ana' },
};
const ETAPAS = [
  { id: 1, nome_etapa: 'Denúncia Recebida', ordem: 1, id_etapa: '001/2026', objeto: 'Recebimento', observacao: 'obs 1', status_etapa: 'Finalizado', data_etapa: '2026-06-01', prazo: '2026-06-10', data_envio: '2026-06-08', doc: 'https://x/a.zip', sancao: null, sancao_detalhe: null, turma: null, responsavel: 'Ana', ramo: null, ramo_origem_id: null },
  { id: 2, nome_etapa: 'Acórdão - PSO', ordem: 2, id_etapa: '002/2026', objeto: 'Julgamento', observacao: null, status_etapa: 'Finalizado', data_etapa: '2026-07-10', prazo: null, data_envio: null, doc: null, sancao: 'Advertência + Multa', sancao_detalhe: { transitorio: 'Advertência', plena: 'Multa' }, turma: 'Turma 01', responsavel: 'Pedro', ramo: null, ramo_origem_id: null },
  { id: 3, nome_etapa: 'Ordem de Cumprimento', ordem: 3, id_etapa: '003/2026', objeto: 'Cumprimento', observacao: null, status_etapa: 'Pendente Clube', data_etapa: '2026-09-20', prazo: '2026-10-20', doc: null, sancao: null, arrecadacao: { multa: 50000, transferban: true }, turma: null, responsavel: null, ramo: 'A', ramo_origem_id: 2 },
];

// Imita o Supabase: recusa lote em que as linhas não têm as mesmas chaves, e
// pode falhar sempre nas etapas.
function banco({ etapas = ETAPAS, etapasFalham = false } = {}) {
  const log = { casos: [], etapas: [], tarefas: [], apagados: [], remapeados: [], leuTarefas: false };
  const r = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
  global.fetch = async (url, opcoes = {}) => {
    const u = String(url); const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    if (u.includes('/auth/v1/user')) return r(200, { id: 'u1' });
    if (opcoes.method === 'DELETE') { log.apagados.push(u.split('/rest/v1/')[1]); return r(204, null); }
    if (opcoes.method === 'PATCH') { log.remapeados.push([u.split('/rest/v1/')[1], corpo]); return r(204, null); }
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/casos')) { log.casos.push(corpo); return r(201, [{ id: 900, ...corpo }]); }
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/etapas')) {
      log.etapas.push(corpo);
      if (new Set(corpo.map((e) => Object.keys(e).sort().join(','))).size > 1) return r(400, { code: 'PGRST102', message: 'All object keys must match' });
      if (etapasFalham) return r(500, { message: 'falha no banco' });
      return r(201, corpo.map((e, i) => ({ id: 1000 + i, ...e })));
    }
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/tarefas')) { log.tarefas.push(corpo); return r(201, corpo); }
    if (u.includes('casos?id=eq.5')) return r(200, [CASO]);
    if (u.includes('casos?select=numero_caso')) return r(200, [{ numero_caso: 111 }]);
    if (u.includes('etapas?caso_id=eq.5')) return r(200, etapas.map((e) => ({ ...e })));
    if (u.includes('etapas?caso_id=eq.900')) return r(200, []);
    if (u.includes('etapas?select=nome_etapa,id_etapa')) return r(200, []);
    if (u.includes('tarefas?')) { log.leuTarefas = true; return r(200, [{ id: 7, etapa_id: 1, observacao: 't', responsavel: 'Ana', status_tarefa: 'Pendente' }]); }
    return r(404, null);
  };
  return log;
}
const duplicar = async () => {
  const res = { statusCode: 0, corpo: '', setHeader() {}, end(t) { this.corpo = t; } };
  await handler({ method: 'POST', body: { acao: 'duplicar', id: 5 }, headers: { authorization: 'Bearer t' } }, res);
  return { status: res.statusCode, dados: JSON.parse(res.corpo) };
};

test('duplicar: a cópia traz as mesmas etapas, na mesma ordem', async () => {
  const log = banco();
  const r = await duplicar();
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  assert.equal(r.dados.numero_caso, 112);
  assert.equal(r.dados.etapas, 3);
  assert.equal(log.etapas.length, 1, 'um envio só, aceito pelo banco');
  const copia = log.etapas[0];
  assert.deepEqual(copia.map((e) => `${e.ordem}:${e.nome_etapa}`), ['1:Denúncia Recebida', '2:Acórdão - PSO', '3:Ordem de Cumprimento']);
  // o que continua vindo
  assert.deepEqual(copia.map((e) => e.objeto), ['Recebimento', 'Julgamento', 'Cumprimento']);
  assert.deepEqual(copia.map((e) => e.observacao), ['obs 1', null, null]);
  assert.deepEqual(copia.map((e) => e.turma), [null, 'Turma 01', null]);
  assert.deepEqual(copia.map((e) => e.responsavel), ['Ana', 'Pedro', null]);
  assert.deepEqual(copia.map((e) => e.ramo), [null, null, 'A']);
  copia.forEach((e) => assert.equal(e.caso_id, 900));
});

test('duplicar: as etapas da cópia não levam sanção, datas, anexo nem arrecadação', async () => {
  const log = banco();
  await duplicar();
  log.etapas[0].forEach((e) => {
    assert.equal(e.sancao, null, 'sem sanção');
    assert.equal('sancao_detalhe' in e, false, 'sem sanção por categoria');
    assert.equal(e.data_etapa, null, 'sem início do prazo');
    assert.equal(e.prazo, null, 'sem prazo final');
    assert.equal('data_envio' in e, false, 'sem data de envio');
    assert.equal(e.doc, null, 'sem anexo');
    assert.equal('arrecadacao' in e, false, 'sem arrecadação');
    assert.equal(e.status_etapa, 'Aguardando etapa anterior');
  });
  assert.doesNotMatch(JSON.stringify(log.etapas[0]), /Advertência|Multa|2026-0[679]-|transferban/);
});

test('duplicar: as tarefas do original não são copiadas', async () => {
  const log = banco();
  const r = await duplicar();
  assert.equal(log.tarefas.length, 0, 'nenhuma tarefa é criada');
  assert.equal(log.leuTarefas, false, 'nem chega a ler as tarefas do original');
  assert.equal('tarefas' in r.dados, false);
});

test('duplicar: os dados do caso vêm, menos o resumo escrito', async () => {
  const log = banco();
  await duplicar();
  const novo = log.casos[0];
  assert.deepEqual(novo, { numero_caso: 112, origem: 'Denúncia', clube: 'Vitória', denunciante: 'Cuiabá', periodo: '2026', serie: 'A', status_caso: 'Julgado', observacao: 'obs do caso' });
  assert.equal('resumo' in novo, false, 'a cópia não leva o resumo');
});

test('duplicar: a ramificação aponta para a etapa nova, não para a do original', async () => {
  const log = banco();
  await duplicar();
  assert.equal(log.etapas[0][2].ramo_origem_id, null, 'entra sem a referência antiga');
  assert.deepEqual(log.remapeados, [['etapas?id=eq.1002', { ramo_origem_id: 1001 }]]);
});

test('duplicar: todas as linhas do lote têm as mesmas colunas', async () => {
  const log = banco();
  await duplicar();
  assert.equal(new Set(log.etapas[0].map((e) => Object.keys(e).sort().join(','))).size, 1);
});

test('duplicar: se as etapas não puderem ser copiadas, a cópia é desfeita', async () => {
  const log = banco({ etapasFalham: true });
  const r = await duplicar();
  assert.equal(r.status, 500);
  assert.match(r.dados.detalhe, /Não foi possível copiar as etapas\. A cópia foi desfeita e nenhum caso novo foi criado\. Motivo: falha no banco/);
  assert.deepEqual(log.apagados, ['etapas?caso_id=eq.900', 'casos?id=eq.900'], 'apaga o caso novo, nunca o original');
});

test('duplicar: caso sem etapas vira um caso novo sem etapas', async () => {
  const log = banco({ etapas: [] });
  const r = await duplicar();
  assert.equal(r.status, 201);
  assert.equal(r.dados.etapas, 0);
  assert.equal(log.etapas.length, 0);
});
