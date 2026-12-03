const assert = require('node:assert/strict');
const test = require('node:test');

// /api/solvencia: lista de ciclos, leitura de um ciclo, importação e exclusão.
// O Supabase é simulado; os dados são inventados.
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'chave';
const handler = require('../api/solvencia.js');
const S = require('../js/solvencia.js');

// Uma base pequena, já no formato compacto que o navegador envia.
function dadosValidos(corte = '2026-10-31') {
  return S.solvCompactar({
    corte,
    declarantes: [{ nome: 'Aurora', serie: 'A', padrao: 'Aurora Futebol Clube' }, { nome: 'Cedro', serie: 'B', padrao: 'Cedro Esporte Clube' }],
    linhas: [
      { clube: 'Aurora', serie: 'A', tipo: 'empregados', natureza: 'Salário CLT', vencimento: '2026-09-05', registro: '2025-03-01', status: 'Em aberto', moeda: 'BRL', valor: 10000.4, pessoa: 1, componente: 'Salário CLT' },
      { clube: 'Aurora', serie: 'A', tipo: 'publico', natureza: 'INSS', vencimento: '2025-11-20', registro: '', status: 'Em aberto', moeda: 'BRL', valor: 100000, contraparte: 'Federal' },
      { clube: 'Aurora', serie: 'A', tipo: 'clubes', natureza: 'Valor Fixo', vencimento: '2026-06-30', registro: '2025-07-01', status: 'Em aberto', moeda: 'BRL', valor: 300000, contraparte: 'Cedro EC', contrapartePadrao: 'Cedro Esporte Clube', contraparteSerie: 'B', contraparteLocal: '', atleta: 'Rafael Nunes', parcela: '1/2' },
      { clube: 'Cedro', serie: 'B', tipo: 'creditos', natureza: 'Valor Fixo', vencimento: '2026-06-30', registro: '2025-07-01', status: 'Em aberto', moeda: 'BRL', valor: 320000, contraparte: 'Aurora', contrapartePadrao: 'Aurora Futebol Clube', contraparteSerie: 'A', contraparteLocal: '', atleta: 'Rafael Nunes', parcela: '' },
    ],
  });
}

// Imita o Supabase: guarda os ciclos num mapa e registra o que foi pedido.
function banco({ perfil = 'adm', semTabela = false, ciclos = [], logado = true } = {}) {
  const log = { pedidos: [], gravados: [], apagados: [] };
  const tabela = new Map(ciclos.map((c) => [c.corte, c]));
  const r = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
  global.fetch = async (url, opcoes = {}) => {
    const u = String(url); const metodo = opcoes.method || 'GET';
    if (u.includes('/auth/v1/user')) return logado ? r(200, { id: 'u1', email: 'ana.prado@exemplo.org', user_metadata: { perfil, nome: 'Ana Prado' } }) : r(401, { message: 'invalid token' });
    const caminho = u.split('/rest/v1/')[1];
    log.pedidos.push(`${metodo} ${caminho}`);
    if (semTabela) return r(404, { code: 'PGRST205', message: "Could not find the table 'public.solvencia_ciclos' in the schema cache" });
    const corte = (caminho.match(/corte=eq\.([\d-]+)/) || [])[1];
    if (metodo === 'POST') { const corpo = JSON.parse(opcoes.body); corpo.forEach((c) => tabela.set(c.corte, c)); log.gravados.push({ corpo, prefer: opcoes.headers.Prefer, caminho }); return r(201, null); }
    if (metodo === 'DELETE') { const havia = tabela.has(corte); tabela.delete(corte); log.apagados.push(corte); return r(200, havia ? [{ corte }] : []); }
    if (corte) return r(200, tabela.has(corte) ? [{ corte, dados: tabela.get(corte).dados }] : []);
    return r(200, Array.from(tabela.values()).sort((a, b) => a.corte.localeCompare(b.corte)).map(({ dados, ...resto }) => resto));
  };
  return { log, tabela };
}

async function chamar({ method = 'GET', url = '/api/solvencia', body } = {}) {
  const res = { statusCode: 0, corpo: '', setHeader() {}, end(t) { this.corpo = t; } };
  await handler({ method, url, body, headers: { authorization: 'Bearer t' } }, res);
  return { status: res.statusCode, dados: JSON.parse(res.corpo) };
}
const importar = (extra = {}) => chamar({ method: 'POST', body: { acao: 'importar', corte: '2026-10-31', arquivo: 'consolidado.xlsx', formato: 'novo', dados: dadosValidos(), ...extra } });

test('sem login, nada é respondido', async () => {
  banco({ logado: false });
  const r = await chamar();
  assert.equal(r.status, 401);
});

test('lista: os ciclos em ordem, sem as linhas, e o perfil de quem pede', async () => {
  const { log } = banco({ perfil: 'analista', ciclos: [
    { corte: '2026-06-30', arquivo: 'b.xlsx', resumo: { linhas: 2 }, dados: { v: 1 }, importado_em: '2026-07-10T12:00:00Z', importado_por: 'Ana' },
    { corte: '2026-02-28', arquivo: 'a.xlsx', resumo: { linhas: 1 }, dados: { v: 1 }, importado_em: '2026-03-10T12:00:00Z', importado_por: 'Ana' },
  ] });
  const r = await chamar();
  assert.equal(r.status, 200);
  assert.equal(r.dados.perfil, 'analista');
  assert.deepEqual(r.dados.ciclos.map((c) => c.corte), ['2026-02-28', '2026-06-30']);
  r.dados.ciclos.forEach((c) => assert.equal('dados' in c, false));
  assert.deepEqual(log.pedidos, ['GET solvencia_ciclos?select=corte,arquivo,resumo,importado_em,importado_por,elenco&order=corte.asc'], 'a lista não pede a coluna com a base; a folha, pequena, vem junto');
});

test('lista: tabela ainda não criada vira aviso, não erro', async () => {
  banco({ semTabela: true });
  const r = await chamar();
  assert.equal(r.status, 200);
  assert.deepEqual(r.dados, { ciclos: [], semTabela: true, perfil: 'adm' });
});

test('um ciclo: devolve a base daquela data de corte', async () => {
  const dados = dadosValidos('2026-06-30');
  banco({ ciclos: [{ corte: '2026-06-30', dados }] });
  const r = await chamar({ url: '/api/solvencia?corte=2026-06-30' });
  assert.equal(r.status, 200);
  assert.equal(r.dados.corte, '2026-06-30');
  assert.deepEqual(r.dados.dados, JSON.parse(JSON.stringify(dados)));
  assert.equal((await chamar({ url: '/api/solvencia?corte=2026-10-31' })).status, 404);
  assert.equal((await chamar({ url: '/api/solvencia?corte=31/10/2026' })).status, 400);
  assert.equal((await chamar({ url: '/api/solvencia?corte=2026-02-30' })).status, 400, 'data que não existe');
});

test('importar: só administradores', async () => {
  for (const perfil of ['analista', 'gestor']) {
    const { log } = banco({ perfil });
    const r = await importar();
    assert.equal(r.status, 403, perfil);
    assert.match(r.dados.erro, /Só administradores podem importar ou excluir/);
    assert.equal(log.gravados.length, 0);
  }
});

test('importar: grava o ciclo com o resumo contado no servidor e quem importou', async () => {
  const { log } = banco();
  const r = await importar();
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(log.gravados.length, 1);
  const { corpo, prefer, caminho } = log.gravados[0];
  assert.equal(caminho, 'solvencia_ciclos?on_conflict=corte');
  assert.equal(prefer, 'resolution=merge-duplicates,return=minimal', 'substitui o ciclo da mesma data e não pede a base de volta');
  const [linha] = corpo;
  assert.equal(linha.corte, '2026-10-31');
  assert.equal(linha.arquivo, 'consolidado.xlsx');
  assert.equal(linha.importado_por, 'Ana Prado');
  assert.ok(Date.parse(linha.importado_em) > 0);
  assert.deepEqual(linha.resumo, {
    linhas: 4, clubes: 2, formato: 'novo',
    porTipo: { empregados: { linhas: 1, valor: 10000 }, publico: { linhas: 1, valor: 100000 }, clubes: { linhas: 1, valor: 300000 }, creditos: { linhas: 1, valor: 320000 } },
    atraso: 410000, creditos: 320000,
  });
  assert.deepEqual(linha.dados, JSON.parse(JSON.stringify(dadosValidos())));
  assert.equal('dados' in r.dados.ciclo, false, 'a resposta não devolve a base');
  assert.equal(r.dados.ciclo.resumo.linhas, 4);
});

test('importar: o que foi gravado volta igual na leitura e alimenta o panorama', async () => {
  banco();
  await importar();
  const lido = await chamar({ url: '/api/solvencia?corte=2026-10-31' });
  const ciclo = S.solvExpandir(lido.dados.dados);
  assert.equal(S.solvPanorama(ciclo).total, 410000.4);
  assert.equal(S.solvCruzamento(ciclo).itens[0].situacao, 'diferente');
});

test('importar: recusa qualquer texto com formato de CPF', async () => {
  for (const cpf of ['123.456.789-09', '12345678909', 'Rafael Nunes 123.456.789-09']) {
    const { log } = banco();
    const dados = dadosValidos();
    dados.dic.push(cpf);
    const r = await importar({ dados });
    assert.equal(r.status, 400, cpf);
    assert.match(r.dados.erro, /formato de CPF/);
    assert.equal(log.gravados.length, 0);
  }
  const { log } = banco();
  const dados = dadosValidos();
  dados.declarantes.push(['Opala 123.456.789-09', 'B', '']);
  assert.equal((await importar({ dados })).status, 400);
  assert.equal(log.gravados.length, 0);
});

test('importar: recusa base fora do formato', async () => {
  const casos = [
    ['data de corte inválida', { corte: '31/10/2026' }, /corte inválido/],
    ['dados ausentes', { dados: null }, /dados deve ser um objeto/],
    ['versão desconhecida', { dados: { ...dadosValidos(), v: 2 } }, /Versão dos dados não reconhecida/],
    ['corte diferente do informado', { dados: dadosValidos('2026-06-30') }, /data de corte dos dados não é a mesma/],
    ['sem linhas', { dados: { ...dadosValidos(), linhas: [] } }, /não tem nenhuma linha/],
    ['linha curta', { dados: { ...dadosValidos(), linhas: [[0, 1, 2]] } }, /Linha 1 da base em formato inválido/],
    ['linha com texto', { dados: (() => { const d = dadosValidos(); d.linhas[1][3] = 'INSS'; return d; })() }, /Linha 2 da base em formato inválido/],
    ['tipo que não existe', { dados: (() => { const d = dadosValidos(); d.linhas[0][0] = 7; return d; })() }, /Linha 1 da base com tipo inválido/],
    ['texto fora do dicionário', { dados: (() => { const d = dadosValidos(); d.linhas[2][16] = 9999; return d; })() }, /Linha 3 da base aponta para um texto que não existe/],
    ['dicionário sem o vazio na frente', { dados: (() => { const d = dadosValidos(); d.dic[0] = 'x'; return d; })() }, /Dicionário de textos inválido/],
    ['texto longo demais', { dados: (() => { const d = dadosValidos(); d.dic.push('x'.repeat(401)); return d; })() }, /texto longo demais/],
    ['declarantes fora do formato', { dados: { ...dadosValidos(), declarantes: [['Aurora', 'A']] } }, /Lista de clubes declarantes inválida/],
  ];
  for (const [nome, extra, erro] of casos) {
    const { log } = banco();
    const r = await importar(extra);
    assert.equal(r.status, 400, nome);
    assert.match(r.dados.erro, erro, nome);
    assert.equal(log.gravados.length, 0, nome);
  }
});

test('importar: tabela ainda não criada', async () => {
  banco({ semTabela: true });
  const r = await importar();
  assert.equal(r.status, 409);
  assert.equal(r.dados.semTabela, true);
});

test('excluir: só administradores, e só o ciclo pedido', async () => {
  const ciclos = [{ corte: '2026-06-30', dados: dadosValidos('2026-06-30') }, { corte: '2026-10-31', dados: dadosValidos() }];
  let b = banco({ perfil: 'gestor', ciclos });
  assert.equal((await chamar({ method: 'POST', body: { acao: 'excluir', corte: '2026-10-31' } })).status, 403);
  assert.deepEqual(b.log.apagados, []);
  b = banco({ ciclos });
  const r = await chamar({ method: 'POST', body: { acao: 'excluir', corte: '2026-10-31' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.dados, { sucesso: true, corte: '2026-10-31' });
  assert.deepEqual(Array.from(b.tabela.keys()), ['2026-06-30']);
  assert.equal((await chamar({ method: 'POST', body: { acao: 'excluir', corte: '2026-10-31' } })).status, 404, 'já não existe');
  assert.equal((await chamar({ method: 'POST', body: { acao: 'excluir', corte: 'tudo' } })).status, 400);
});

test('ação desconhecida e método não aceito', async () => {
  banco();
  assert.equal((await chamar({ method: 'POST', body: { acao: 'apagar-tudo' } })).status, 400);
  assert.equal((await chamar({ method: 'PUT' })).status, 405);
});
