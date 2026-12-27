const assert = require('node:assert/strict');
const test = require('node:test');

// /api/etapas, ação "sancoes-lote": grava a leitura estruturada das sanções
// (colunas sancoes, desfecho, sancoes_fonte). Só administradores; nunca toca
// no texto `sancao`; null nas três colunas desfaz. Dados inventados.
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'chave';
const handler = require('../api/etapas.js');

function banco({ perfil = 'adm', semColunas = false, inexistentes = [] } = {}) {
  const log = { patches: [], leituras: [] };
  const r = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
  global.fetch = async (url, opcoes = {}) => {
    const u = String(url);
    if (u.includes('/auth/v1/user')) return r(200, { id: 'u1', email: 'ana@exemplo.org', user_metadata: { perfil, nome: 'Ana Prado' } });
    if (u.includes('/rest/v1/v_data_fluxograma')) return r(200, [{ etapa_banco_id: 10, caso_banco_id: 1, etapa: 'Acórdão - PSO', sancao: 'Advertência' }]);
    if (u.includes('/rest/v1/etapas?select=')) {
      log.leituras.push(u);
      // Como o Postgres: o erro aponta a primeira coluna do select que não existe.
      const pedidas = decodeURIComponent(u.split('select=')[1].split('&')[0]).split(',');
      const falta = semColunas ? pedidas.find((c) => ['sancoes', 'desfecho', 'sancoes_fonte'].includes(c)) : null;
      if (falta) return r(400, { code: '42703', message: `column etapas.${falta} does not exist` });
      return r(200, [{ id: 10, turma: 'Turma 01', responsavel: 'Ana', ...(semColunas ? {} : { sancoes: [{ tipo: 'advertencia', modalidade: 'direta', valor: null, prazo: null, situacao: 'aplicada' }], desfecho: null, sancoes_fonte: '["Advertência",null]' }) }]);
    }
    if (u.includes('/rest/v1/casos?')) return r(200, []);
    if (opcoes.method === 'PATCH') {
      const corpo = JSON.parse(opcoes.body);
      const id = Number((u.match(/id=eq\.(\d+)/) || [])[1]);
      log.patches.push({ id, corpo });
      if (semColunas) return r(400, { code: 'PGRST204', message: "Could not find the 'sancoes' column of 'etapas' in the schema cache" });
      return r(200, inexistentes.includes(id) ? [] : [{ id }]);
    }
    return r(404, null);
  };
  return log;
}
async function chamar(method, body) {
  const res = { statusCode: 0, corpo: '', setHeader() {}, end(t) { this.corpo = t; } };
  await handler({ method, body, headers: { authorization: 'Bearer t' } }, res);
  return { status: res.statusCode, dados: JSON.parse(res.corpo) };
}
const ADV = { tipo: 'advertencia', modalidade: 'direta', valor: null, prazo: null, situacao: 'aplicada' };
const MULTA = { tipo: 'multa', modalidade: 'condicional', valor: 100000, prazo: '45 dias corridos', situacao: 'em_prazo' };
const lote = (etapas) => chamar('POST', { acao: 'sancoes-lote', etapas });

test('leitura: as etapas trazem as colunas novas', async () => {
  banco();
  const r = await chamar('GET');
  assert.equal(r.status, 200);
  assert.deepEqual(r.dados[0].sancoes, [ADV]);
  assert.equal(r.dados[0].desfecho, null);
  assert.equal(r.dados[0].sancoesFonte, '["Advertência",null]');
});

test('leitura: sem as colunas no banco, o resto continua vindo', async () => {
  const log = banco({ semColunas: true });
  const r = await chamar('GET');
  assert.equal(r.status, 200);
  assert.equal(r.dados[0].turma, 'Turma 01');
  assert.equal(r.dados[0].sancoes, null);
  assert.equal(log.leituras.length, 4, 'uma tentativa por coluna que falta (sancoes, desfecho, sancoes_fonte) e a que dá certo');
});

test('gravar: só administradores', async () => {
  for (const perfil of ['gestor', 'analista']) {
    const log = banco({ perfil });
    const r = await lote([{ id: 10, sancoes: [ADV], desfecho: null, sancoes_fonte: 'x' }]);
    assert.equal(r.status, 403, perfil);
    assert.equal(log.patches.length, 0);
  }
});

test('gravar: só as três colunas, nunca o texto da sanção', async () => {
  const log = banco();
  const r = await lote([
    { id: 10, sancoes: [ADV, MULTA], desfecho: null, sancoes_fonte: '["Advertência + Multa prospectiva R$ 100.000,00",null]' },
    { id: 11, sancoes: [], desfecho: 'arquivamento', sancoes_fonte: '["Arquivado",null]', sancao: 'texto que não pode ir' },
  ]);
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.deepEqual(r.dados, { sucesso: true, gravadas: 2, falhas: [] });
  assert.deepEqual(log.patches.map((p) => p.id).sort(), [10, 11]);
  log.patches.forEach((p) => assert.deepEqual(Object.keys(p.corpo).sort(), ['desfecho', 'sancoes', 'sancoes_fonte']));
  assert.deepEqual(log.patches.find((p) => p.id === 10).corpo.sancoes, [ADV, MULTA]);
});

test('desfazer: as três colunas como null', async () => {
  const log = banco();
  const r = await lote([{ id: 10, sancoes: null, desfecho: null, sancoes_fonte: null }]);
  assert.equal(r.status, 200);
  assert.deepEqual(log.patches[0].corpo, { sancoes: null, desfecho: null, sancoes_fonte: null });
});

test('gravar: recusa o lote inteiro se uma etapa estiver fora do formato', async () => {
  const casos = [
    [{ id: 10, sancoes: [{ ...ADV, tipo: 'suspensao' }], desfecho: null, sancoes_fonte: 'x' }, /lista de sanções inválida/],
    [{ id: 10, sancoes: [{ ...ADV, modalidade: 'prospectiva' }], desfecho: null, sancoes_fonte: 'x' }, /lista de sanções inválida/],
    [{ id: 10, sancoes: [{ ...MULTA, valor: -5 }], desfecho: null, sancoes_fonte: 'x' }, /lista de sanções inválida/],
    [{ id: 10, sancoes: [{ ...ADV, situacao: 'vigente' }], desfecho: null, sancoes_fonte: 'x' }, /lista de sanções inválida/],
    [{ id: 10, sancoes: [], desfecho: 'arquivado', sancoes_fonte: 'x' }, /desfecho inválido/],
    [{ id: 10, sancoes: [], desfecho: null, sancoes_fonte: 'x' }, /não há o que gravar/],
    [{ id: 10, sancoes: [ADV], desfecho: null }, /sancoes_fonte/],
    [{ id: 'abc', sancoes: [ADV], desfecho: null, sancoes_fonte: 'x' }, /id inválido/],
  ];
  for (const [registro, erro] of casos) {
    const log = banco();
    const r = await lote([{ id: 99, sancoes: [ADV], desfecho: null, sancoes_fonte: 'x' }, registro]);
    assert.equal(r.status, 400, JSON.stringify(registro));
    assert.match(r.dados.erro, erro);
    assert.equal(log.patches.length, 0, 'nada é gravado');
  }
  banco();
  assert.equal((await lote([])).status, 400);
  assert.equal((await lote([{ id: 10, sancoes: [ADV], desfecho: null, sancoes_fonte: 'x' }, { id: 10, sancoes: [ADV], desfecho: null, sancoes_fonte: 'x' }])).status, 400, 'a mesma etapa duas vezes');
});

test('gravar: colunas ainda não criadas no Supabase', async () => {
  banco({ semColunas: true });
  const r = await lote([{ id: 10, sancoes: [ADV], desfecho: null, sancoes_fonte: 'x' }]);
  assert.equal(r.status, 409);
  assert.equal(r.dados.semColunas, true);
});

test('gravar: etapa que não existe volta como falha, sem parar as outras', async () => {
  banco({ inexistentes: [12] });
  const r = await lote([{ id: 10, sancoes: [ADV], desfecho: null, sancoes_fonte: 'x' }, { id: 12, sancoes: [ADV], desfecho: null, sancoes_fonte: 'x' }]);
  assert.equal(r.status, 207);
  assert.equal(r.dados.gravadas, 1);
  assert.deepEqual(r.dados.falhas, [{ id: 12, erro: 'Etapa não encontrada.' }]);
});

test('sem login, nada acontece', async () => {
  global.fetch = async (url) => (String(url).includes('/auth/v1/user') ? { ok: false, status: 401, json: async () => ({}) } : { ok: true, status: 200, json: async () => [] });
  const r = await lote([{ id: 10, sancoes: [ADV], desfecho: null, sancoes_fonte: 'x' }]);
  assert.equal(r.status, 401);
});
