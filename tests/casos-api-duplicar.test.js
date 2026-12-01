const assert = require('node:assert/strict');
const test = require('node:test');

// /api/casos duplicar: a cópia nasce sem anexos e com todas as etapas
// "Aguardando etapa anterior".
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'chave';
const handler = require('../api/casos.js');

test('duplicar: etapas sem doc e aguardando etapa anterior; tarefas sem anexo', async () => {
  const inseridos = {};
  global.fetch = async (url, opcoes = {}) => {
    const u = String(url); const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    const r = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
    if (u.includes('/auth/v1/user')) return r(200, { id: 'u1' });
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/casos')) { inseridos.caso = corpo; return r(201, [{ id: 900, ...corpo }]); }
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/etapas')) { inseridos.etapas = corpo; return r(201, corpo.map((e, i) => ({ id: 1000 + i, ...e }))); }
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/tarefas')) { inseridos.tarefas = corpo; return r(201, corpo); }
    if (u.includes('casos?id=eq.5')) return r(200, [{ id: 5, numero_caso: 5, origem: 'DF', clube: 'Remo', periodo: '2026', serie: 'A', status_caso: 'Finalizado', observacao: 'o' }]);
    if (u.includes('casos?select=numero_caso')) return r(200, [{ numero_caso: 90 }]);
    if (u.includes('etapas?caso_id=eq.5')) return r(200, [
      { id: 1, nome_etapa: 'Auto de Infração - PSS', ordem: 1, id_etapa: '001/2026', status_etapa: 'Finalizado', doc: 'https://x/auto.zip', sancao: 'Advertência', sancao_detalhe: { livre: [{ motivo: 'Atraso', sancao: 'Advertência' }] } },
      { id: 2, nome_etapa: 'Acórdão - PSS', ordem: 2, id_etapa: '002/2026', status_etapa: 'Pendente ANRESF', doc: null, sancao: null },
    ]);
    if (u.includes('etapas?select=nome_etapa,id_etapa')) return r(200, []);
    if (u.includes('tarefas?etapa_id=in.')) return r(200, [{ id: 7, etapa_id: 1, observacao: 't', responsavel: 'Ana', anexo_url: 'https://x/t.pdf', anexo_nome: 't.pdf', status_tarefa: 'Pendente' }]);
    return r(404, null);
  };
  const res = { statusCode: 0, corpo: '', setHeader() {}, end(t) { this.corpo = t; } };
  await handler({ method: 'POST', body: { acao: 'duplicar', id: 5 }, headers: { authorization: 'Bearer t' } }, res);
  assert.equal(res.statusCode, 201, res.corpo);
  assert.equal(inseridos.etapas.length, 2);
  inseridos.etapas.forEach((e) => { assert.equal(e.status_etapa, 'Aguardando etapa anterior'); assert.equal(e.doc, null); });
  assert.deepEqual(inseridos.etapas[0].sancao_detalhe, { livre: [{ motivo: 'Atraso', sancao: 'Advertência' }] }, 'sanção por categoria é copiada');
  assert.equal(inseridos.etapas[1].sancao_detalhe, null, 'a etapa sem detalhe leva a coluna vazia: o lote precisa das mesmas chaves em todas as linhas');
  assert.equal(inseridos.tarefas[0].anexo_url, null);
  assert.equal(inseridos.tarefas[0].anexo_nome, null);
});

// O resumo escrito (casos.resumo) é do caso original: a cópia nasce sem ele.
test('duplicar: o resumo do caso original não vai para a cópia', async () => {
  const inseridos = {};
  global.fetch = async (url, opcoes = {}) => {
    const u = String(url); const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    const r = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
    if (u.includes('/auth/v1/user')) return r(200, { id: 'u1' });
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/casos')) { inseridos.caso = corpo; return r(201, [{ id: 900, ...corpo }]); }
    if (u.includes('casos?id=eq.5')) return r(200, [{ id: 5, numero_caso: 5, origem: 'Solvência', clube: 'Remo', periodo: '2026', serie: 'A', status_caso: 'Julgado', observacao: 'obs', resumo: { trata: 'Atraso de salários', pontos: 'Três meses', decisao: 'Multa', atencao: 'Reincidente', atualizado_por: 'Ana' } }]);
    if (u.includes('casos?select=numero_caso')) return r(200, [{ numero_caso: 90 }]);
    if (u.includes('etapas?caso_id=eq.5')) return r(200, []);
    if (u.includes('etapas?select=nome_etapa,id_etapa')) return r(200, []);
    return r(404, null);
  };
  const res = { statusCode: 0, corpo: '', setHeader() {}, end(t) { this.corpo = t; } };
  await handler({ method: 'POST', body: { acao: 'duplicar', id: 5 }, headers: { authorization: 'Bearer t' } }, res);
  assert.equal(res.statusCode, 201, res.corpo);
  assert.equal('resumo' in inseridos.caso, false, 'a cópia não leva o resumo');
  assert.doesNotMatch(JSON.stringify(inseridos.caso), /Atraso de salários|Reincidente/);
  assert.equal(inseridos.caso.numero_caso, 91);
});

// ---- cópia das etapas: lote com as mesmas chaves, e nada de caso vazio ----

// Imita o Supabase: recusa lote em que as linhas não têm as mesmas chaves, e
// pode não ter a coluna sancao_detalhe ou falhar sempre nas etapas.
function bancoDaCopia({ etapas, semColunaDetalhe = false, etapasFalham = false, tarefasFalham = false }) {
  const log = { casos: [], etapas: [], tarefas: [], apagados: [] };
  const r = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
  global.fetch = async (url, opcoes = {}) => {
    const u = String(url); const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    if (u.includes('/auth/v1/user')) return r(200, { id: 'u1' });
    if (opcoes.method === 'DELETE') { log.apagados.push(u.split('/rest/v1/')[1]); return r(204, null); }
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/casos')) { log.casos.push(corpo); return r(201, [{ id: 900, ...corpo }]); }
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/etapas')) {
      log.etapas.push(corpo);
      const chaves = corpo.map((e) => Object.keys(e).sort().join(','));
      if (new Set(chaves).size > 1) return r(400, { code: 'PGRST102', message: 'All object keys must match' });
      if (semColunaDetalhe && 'sancao_detalhe' in corpo[0]) return r(400, { code: 'PGRST204', message: "Could not find the 'sancao_detalhe' column of 'etapas' in the schema cache" });
      if (etapasFalham) return r(500, { message: 'falha no banco' });
      return r(201, corpo.map((e, i) => ({ id: 1000 + i, ...e })));
    }
    if (opcoes.method === 'POST' && u.endsWith('/rest/v1/tarefas')) { log.tarefas.push(corpo); return tarefasFalham ? r(500, { message: 'falha nas tarefas' }) : r(201, corpo); }
    if (u.includes('casos?id=eq.5')) return r(200, [{ id: 5, numero_caso: 5, origem: 'Denúncia', clube: 'Vitória', denunciante: 'Cuiabá', periodo: '2026', serie: 'A', status_caso: 'Julgado', observacao: null }]);
    if (u.includes('casos?select=numero_caso')) return r(200, [{ numero_caso: 111 }]);
    if (u.includes('etapas?caso_id=eq.5')) return r(200, etapas);
    if (u.includes('etapas?caso_id=eq.900')) return r(200, [{ id: 1000 }, { id: 1001 }]);
    if (u.includes('etapas?select=nome_etapa,id_etapa')) return r(200, []);
    if (u.includes('tarefas?etapa_id=in.')) return r(200, [{ id: 7, etapa_id: 1, observacao: 't', responsavel: 'Ana', status_tarefa: 'Pendente' }]);
    return r(404, null);
  };
  return log;
}
const ETAPAS_MISTAS = [
  { id: 1, nome_etapa: 'Denúncia Recebida', ordem: 1, id_etapa: '001/2026', sancao: null, sancao_detalhe: null },
  { id: 2, nome_etapa: 'Acórdão - PSO', ordem: 2, id_etapa: '002/2026', sancao: 'Advertência', sancao_detalhe: { transitorio: 'Advertência' } },
];
const duplicar = async () => {
  const res = { statusCode: 0, corpo: '', setHeader() {}, end(t) { this.corpo = t; } };
  await handler({ method: 'POST', body: { acao: 'duplicar', id: 5 }, headers: { authorization: 'Bearer t' } }, res);
  return { status: res.statusCode, dados: JSON.parse(res.corpo) };
};

test('duplicar: caso com sanção por categoria em só uma etapa copia todas as etapas', async () => {
  const log = bancoDaCopia({ etapas: ETAPAS_MISTAS });
  const r = await duplicar();
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  assert.equal(r.dados.etapas, 2, 'as mesmas etapas do original');
  assert.equal(log.etapas.length, 1, 'um envio só, aceito pelo banco');
  assert.deepEqual(log.etapas[0].map((e) => e.nome_etapa), ['Denúncia Recebida', 'Acórdão - PSO']);
  assert.deepEqual(log.etapas[0].map((e) => e.sancao_detalhe), [null, { transitorio: 'Advertência' }]);
  assert.deepEqual(log.apagados, [], 'nada é desfeito quando dá certo');
});

test('duplicar: caso sem nenhuma sanção por categoria não manda a coluna', async () => {
  const log = bancoDaCopia({ etapas: ETAPAS_MISTAS.map((e) => ({ ...e, sancao_detalhe: null })) });
  const r = await duplicar();
  assert.equal(r.status, 201);
  assert.equal(log.etapas[0].some((e) => 'sancao_detalhe' in e), false);
});

test('duplicar: banco sem a coluna do detalhe copia as etapas sem ele', async () => {
  const log = bancoDaCopia({ etapas: ETAPAS_MISTAS, semColunaDetalhe: true });
  const r = await duplicar();
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  assert.equal(log.etapas.length, 2, 'tenta com o detalhe e depois sem');
  assert.equal(log.etapas[1].some((e) => 'sancao_detalhe' in e), false);
  assert.equal(log.etapas[1][1].sancao, 'Advertência', 'o texto da sanção continua indo');
  assert.equal(r.dados.etapas, 2);
});

test('duplicar: se as etapas não puderem ser copiadas, a cópia é desfeita', async () => {
  const log = bancoDaCopia({ etapas: ETAPAS_MISTAS, etapasFalham: true });
  const r = await duplicar();
  assert.equal(r.status, 500);
  assert.match(r.dados.detalhe, /Não foi possível copiar as etapas\. A cópia foi desfeita e nenhum caso novo foi criado\. Motivo: falha no banco/);
  assert.deepEqual(log.apagados, ['tarefas?etapa_id=in.(1000,1001)', 'etapas?caso_id=eq.900', 'casos?id=eq.900'], 'apaga o caso novo, nunca o original');
});

test('duplicar: se as tarefas não puderem ser copiadas, a cópia também é desfeita', async () => {
  const log = bancoDaCopia({ etapas: ETAPAS_MISTAS, tarefasFalham: true });
  const r = await duplicar();
  assert.equal(r.status, 500);
  assert.match(r.dados.detalhe, /Não foi possível copiar as tarefas/);
  assert.equal(log.apagados[log.apagados.length - 1], 'casos?id=eq.900');
});
