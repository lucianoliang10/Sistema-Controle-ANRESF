const assert = require('node:assert/strict');
const test = require('node:test');

// /api/etapas com o Supabase simulado: grava e lê a sanção por categoria
// (coluna sancao_detalhe) e continua funcionando se a coluna ainda não existir.
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'chave';
const handler = require('../api/etapas.js');

function simularSupabase({ temColuna }) {
  const chamadas = [];
  global.fetch = async (url, opcoes = {}) => {
    const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    chamadas.push({ url: String(url), method: opcoes.method, corpo });
    const responder = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
    if (String(url).includes('/auth/v1/user')) return responder(200, { id: 'u1' });
    if (String(url).includes('/rest/v1/v_data_fluxograma')) {
      return responder(200, [{ etapa_banco_id: 10, caso_banco_id: 1, etapa: 'Auto de Infração - PSO', sancao: 'Advertência + Transferban' }]);
    }
    if (String(url).includes('/rest/v1/etapas?select=')) {
      if (!temColuna && String(url).includes('sancao_detalhe')) return responder(400, { code: '42703', message: 'column etapas.sancao_detalhe does not exist' });
      return responder(200, [{ id: 10, turma: null, responsavel: 'Ana', ...(temColuna ? { sancao_detalhe: { transicao: 'Transferban', geral: 'Advertência' } } : {}) }]);
    }
    if (String(url).includes('/rest/v1/casos?')) return responder(200, []);
    if (String(url).includes('/rest/v1/etapas')) {
      if (!temColuna && corpo && 'sancao_detalhe' in corpo) {
        return responder(400, { code: 'PGRST204', message: "Could not find the 'sancao_detalhe' column of 'etapas' in the schema cache" });
      }
      return responder(opcoes.method === 'POST' ? 201 : 200, [{ id: 10, ...corpo }]);
    }
    return responder(404, null);
  };
  return chamadas;
}

async function chamar(method, body) {
  const headers = {};
  const res = {
    statusCode: 0, corpo: '',
    setHeader(k, v) { headers[k] = v; },
    end(t) { this.corpo = t; },
  };
  await handler({ method, body, headers: { authorization: 'Bearer token' } }, res);
  return { status: res.statusCode, headers, dados: JSON.parse(res.corpo || 'null') };
}

const detalhe = { transicao: 'Transferban', geral: 'Advertência' };

test('editar grava a sanção por categoria junto com o resumo', async () => {
  const chamadas = simularSupabase({ temColuna: true });
  const r = await chamar('POST', { acao: 'editar', id: 10, sancao: 'Advertência + Transferban', sancao_detalhe: detalhe });
  assert.equal(r.status, 200);
  assert.equal(r.headers['X-Sancao-Detalhe'], undefined);
  const patch = chamadas.find((c) => c.method === 'PATCH');
  assert.deepEqual(patch.corpo.sancao_detalhe, detalhe);
  assert.equal(patch.corpo.sancao, 'Advertência + Transferban');
});

test('editar só o status não mexe na sanção', async () => {
  const chamadas = simularSupabase({ temColuna: true });
  await chamar('POST', { acao: 'editar', id: 10, status_etapa: 'Finalizado' });
  const patch = chamadas.find((c) => c.method === 'PATCH');
  assert.equal('sancao' in patch.corpo, false);
  assert.equal('sancao_detalhe' in patch.corpo, false);
});

test('sem a coluna no banco: salva o resto e avisa pelo cabeçalho', async () => {
  const chamadas = simularSupabase({ temColuna: false });
  const r = await chamar('POST', { acao: 'editar', id: 10, sancao: 'Advertência + Transferban', sancao_detalhe: detalhe });
  assert.equal(r.status, 200);
  assert.equal(r.headers['X-Sancao-Detalhe'], 'ignorado');
  const patches = chamadas.filter((c) => c.method === 'PATCH');
  assert.equal(patches.length, 2, 'tenta com a coluna e repete sem ela');
  assert.equal('sancao_detalhe' in patches[1].corpo, false);
  assert.equal(patches[1].corpo.sancao, 'Advertência + Transferban', 'o resumo é gravado');
});

test('criar sem a coluna e sem sanção: não avisa à toa', async () => {
  simularSupabase({ temColuna: false });
  const r = await chamar('POST', { acao: 'criar', caso_id: 1, nome_etapa: 'Notificação', ordem: 3, status_etapa: 'Pendente ANRESF', sancao: null, sancao_detalhe: null });
  assert.equal(r.status, 201);
  assert.equal(r.headers['X-Sancao-Detalhe'], undefined);
});

test('listar devolve sancaoDetalhe; sem a coluna, mantém turma e responsável', async () => {
  simularSupabase({ temColuna: true });
  let r = await chamar('GET');
  assert.deepEqual(r.dados[0].sancaoDetalhe, detalhe);
  assert.equal(r.dados[0].responsavel, 'Ana');

  simularSupabase({ temColuna: false });
  r = await chamar('GET');
  assert.equal(r.dados[0].sancaoDetalhe, null);
  assert.equal(r.dados[0].responsavel, 'Ana');
});

// ---- "Regularizar até" (sancao_prazos) e categorias das Certificações ----

function simularColunasCobranca({ temColunas }) {
  const chamadas = [];
  global.fetch = async (url, opcoes = {}) => {
    const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    chamadas.push({ url: String(url), method: opcoes.method, corpo });
    const responder = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
    const u = String(url);
    if (u.includes('/auth/v1/user')) return responder(200, { id: 'u1' });
    if (u.includes('/rest/v1/v_data_fluxograma')) return responder(200, [{ etapa_banco_id: 10, caso_banco_id: 1, etapa: 'Acórdão - PSO', prazoFinal: '15/10/2026' }]);
    if (u.includes('/rest/v1/etapas?select=')) {
      // Como o Postgres: o erro aponta a primeira coluna do select que não existe.
      const pedidas = decodeURIComponent(u.split('select=')[1].split('&')[0]).split(',');
      const falta = temColunas ? null : pedidas.find((c) => ['sancao_prazos', 'certificacao_categorias', 'sancao_status'].includes(c));
      if (falta) return responder(400, { code: '42703', message: `column etapas.${falta} does not exist` });
      return responder(200, [{ id: 10, turma: null, responsavel: null, sancao_detalhe: { empregados: 'Transferban prospectivo' }, ...(temColunas ? { sancao_prazos: { empregados: '2026-11-13' }, certificacao_categorias: null } : {}) }]);
    }
    if (u.includes('/rest/v1/casos?')) return responder(200, []);
    if (u.includes('/rest/v1/etapas')) {
      const falta = !temColunas && corpo && ['sancao_prazos', 'certificacao_categorias'].find((k) => k in corpo);
      if (falta) return responder(400, { code: 'PGRST204', message: `Could not find the '${falta}' column of 'etapas' in the schema cache` });
      return responder(opcoes.method === 'POST' ? 201 : 200, [{ id: 10, ...corpo }]);
    }
    return responder(404, null);
  };
  return chamadas;
}

test('"Regularizar até": grava só as linhas preenchidas e devolve sancaoPrazos; o prazo da etapa não muda', async () => {
  const chamadas = simularColunasCobranca({ temColunas: true });
  const r = await chamar('POST', { acao: 'editar', id: 10, sancao_prazos: { empregados: '2026-11-13', clubes_nacionais: '', livre: [{ indice: 1, ate: '2026-11-20' }, { indice: 0, ate: null }] } });
  assert.equal(r.status, 200);
  const patch = chamadas.find((c) => c.method === 'PATCH');
  assert.deepEqual(patch.corpo, { sancao_prazos: { empregados: '2026-11-13', livre: [{ indice: 1, ate: '2026-11-20' }] } }, 'nem prazo nem sancao vão junto');
  const lista = await chamar('GET');
  assert.deepEqual(lista.dados[0].sancaoPrazos, { empregados: '2026-11-13' });
  assert.equal(lista.dados[0].prazoFinal, '15/10/2026');
  assert.equal(lista.dados[0].certificacaoCategorias, null);
});

test('"Regularizar até" e categorias inválidos são recusados', async () => {
  simularColunasCobranca({ temColunas: true });
  assert.equal((await chamar('POST', { acao: 'editar', id: 10, sancao_prazos: { empregados: '13/11/2026' } })).status, 400);
  assert.equal((await chamar('POST', { acao: 'editar', id: 10, sancao_prazos: ['2026-11-13'] })).status, 400);
  assert.equal((await chamar('POST', { acao: 'editar', id: 10, certificacao_categorias: ['Empregados'] })).status, 400);
});

test('categorias da Certificação: lista de chaves; "todas" vale sozinha', async () => {
  const chamadas = simularColunasCobranca({ temColunas: true });
  await chamar('POST', { acao: 'editar', id: 10, certificacao_categorias: ['empregados', 'livre:0', 'empregados'] });
  await chamar('POST', { acao: 'editar', id: 10, certificacao_categorias: ['empregados', 'todas'] });
  await chamar('POST', { acao: 'editar', id: 10, certificacao_categorias: [] });
  assert.deepEqual(chamadas.filter((c) => c.method === 'PATCH').map((c) => c.corpo.certificacao_categorias), [['empregados', 'livre:0'], ['todas'], null]);
});

test('sem as colunas novas: a etapa é salva, avisa pelo cabeçalho e a lista continua vindo', async () => {
  const chamadas = simularColunasCobranca({ temColunas: false });
  const r = await chamar('POST', { acao: 'editar', id: 10, sancao: 'Transferban prospectivo', sancao_prazos: { empregados: '2026-11-13' } });
  assert.equal(r.status, 200);
  assert.equal(r.headers['X-Sancao-Prazos'], 'ignorado');
  assert.deepEqual(chamadas.filter((c) => c.method === 'PATCH').pop().corpo, { sancao: 'Transferban prospectivo' });
  const criada = await chamar('POST', { acao: 'criar', caso_id: 1, nome_etapa: 'Certificação de Cumprimento', ordem: 3, status_etapa: 'Finalizado' });
  assert.equal(criada.status, 201, 'sem categorias marcadas, a coluna nem vai');
  const lista = await chamar('GET');
  assert.deepEqual([lista.dados[0].sancaoPrazos, lista.dados[0].sancaoDetalhe], [null, { empregados: 'Transferban prospectivo' }]);
  assert.equal(lista.headers['X-Colunas-Ausentes'], 'sancao_prazos,certificacao_categorias,sancao_status', 'o site fica sabendo o que falta criar');
  simularColunasCobranca({ temColunas: true });
  assert.equal((await chamar('GET')).headers['X-Colunas-Ausentes'], undefined);
});

test('status da sanção (sancao_status): grava só os status conhecidos; sem a coluna, salva o resto e avisa', async () => {
  let temColuna = true;
  const chamadas = [];
  global.fetch = async (url, opcoes = {}) => {
    const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    chamadas.push({ url: String(url), method: opcoes.method, corpo });
    const responder = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
    if (String(url).includes('/auth/v1/user')) return responder(200, { id: 'u1' });
    if (!temColuna && corpo && 'sancao_status' in corpo) return responder(400, { code: 'PGRST204', message: "Could not find the 'sancao_status' column of 'etapas' in the schema cache" });
    return responder(200, [{ id: 10, ...corpo }]);
  };
  const ok = await chamar('POST', { acao: 'editar', id: 10, sancao_status: { empregados: 'regularizada', geral: '', livre: [{ indice: 0, status: 'recurso' }, { indice: 1, status: null }] } });
  assert.equal(ok.status, 200);
  assert.deepEqual(chamadas.filter((c) => c.method === 'PATCH').pop().corpo, { sancao_status: { empregados: 'regularizada', livre: [{ indice: 0, status: 'recurso' }] } });
  assert.equal((await chamar('POST', { acao: 'editar', id: 10, sancao_status: { empregados: 'cancelada' } })).status, 400);
  await chamar('POST', { acao: 'editar', id: 10, sancao_status: { empregados: '' } });
  assert.deepEqual(chamadas.filter((c) => c.method === 'PATCH').pop().corpo, { sancao_status: null }, 'tudo em Automático limpa a coluna');
  temColuna = false;
  const sem = await chamar('POST', { acao: 'editar', id: 10, sancao: 'Transferban prospectivo', sancao_status: { empregados: 'regularizada' } });
  assert.equal(sem.status, 200);
  assert.equal(sem.headers['X-Sancao-Status'], 'ignorado');
});

// ---- cada coluna opcional é lida por si ----

test('leitura: faltar uma coluna antiga (sanções estruturadas) não esconde o "Regularizar até" e o status que existem', async () => {
  const existentes = { id: 10, turma: null, responsavel: null, sancao_detalhe: { omissao: 'Multa R$ 50.000,00' }, arrecadacao: null, data_envio: null, sancao_prazos: { omissao: '2026-12-18' }, certificacao_categorias: null, sancao_status: { omissao: 'em_prazo' } };
  const selects = [];
  global.fetch = async (url) => {
    const u = String(url);
    const responder = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
    if (u.includes('/auth/v1/user')) return responder(200, { id: 'u1' });
    if (u.includes('/rest/v1/v_data_fluxograma')) return responder(200, [{ etapa_banco_id: 10, caso_banco_id: 1, etapa: 'Acórdão - PSO' }]);
    if (u.includes('/rest/v1/casos?')) return responder(200, []);
    if (u.includes('/rest/v1/etapas?select=')) {
      const pedidas = decodeURIComponent(u.split('select=')[1].split('&')[0]).split(',');
      selects.push(pedidas);
      const falta = pedidas.find((c) => !(c in existentes));
      if (falta) return responder(400, { code: '42703', message: `column etapas.${falta} does not exist` });
      return responder(200, [Object.fromEntries(pedidas.map((c) => [c, existentes[c]]))]);
    }
    return responder(404, null);
  };
  const lista = await chamar('GET');
  assert.equal(lista.status, 200);
  assert.deepEqual(lista.dados[0].sancaoPrazos, { omissao: '2026-12-18' }, 'a data salva volta');
  assert.deepEqual(lista.dados[0].sancaoStatus, { omissao: 'em_prazo' });
  assert.deepEqual(lista.dados[0].sancaoDetalhe, { omissao: 'Multa R$ 50.000,00' });
  assert.equal(lista.headers['X-Colunas-Ausentes'], 'sancoes,desfecho,sancoes_fonte', 'só o que falta de verdade');
  assert.equal(selects.length, 4);
});

test('leitura: erro que não aponta coluna não vira aviso de coluna faltando', async () => {
  global.fetch = async (url) => {
    const u = String(url);
    const responder = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
    if (u.includes('/auth/v1/user')) return responder(200, { id: 'u1' });
    if (u.includes('/rest/v1/v_data_fluxograma')) return responder(200, [{ etapa_banco_id: 10, caso_banco_id: 1, etapa: 'Acórdão - PSO', turma: 'Turma 01' }]);
    if (u.includes('/rest/v1/casos?')) return responder(200, []);
    if (u.includes('/rest/v1/etapas?select=')) return u.includes('sancao_detalhe') ? responder(503, { message: 'upstream connect error' }) : responder(200, [{ id: 10, turma: 'Turma 02', responsavel: 'Ana' }]);
    return responder(404, null);
  };
  const lista = await chamar('GET');
  assert.equal(lista.status, 200);
  assert.equal(lista.dados[0].turma, 'Turma 02');
  assert.equal(lista.headers['X-Colunas-Ausentes'], undefined);
});
