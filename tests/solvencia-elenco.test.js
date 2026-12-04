const assert = require('node:assert/strict');
const test = require('node:test');

// Solvência › Custo de elenco: leitura da planilha "Folha e Luvas – Atletas e
// CT Ativos", a conferência antes de gravar e a ação da API. Clubes, pessoas,
// CPFs e valores são inventados.
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'chave';
const E = require('../js/solvencia-elenco.js');
const handler = require('../api/solvencia.js');
const j = (v) => JSON.parse(JSON.stringify(v));

const CAB_RESUMO = ['Série', 'Pasta do clube', 'Clube Padrão', 'Pessoas declaradas', 'Com CLT', 'Com imagem', 'CLT mensal (BRL)', 'Imagem mensal (BRL)', 'Folha mensal CLT + imagem (BRL)', 'Folha declarada nos Dados gerais (BRL)', 'Diferença (BRL)', 'Imagem / folha', 'Com luvas', 'Luvas contratadas (BRL)', 'Luvas pagas (BRL)', 'Luvas a vencer (BRL)', 'Luvas em atraso em 31.10.2026 (BRL)', 'Conferência luvas (BRL)', 'Arquivo de origem'];
const CAB_PESSOAS = ['Série', 'Pasta do clube', 'Clube Padrão', 'Código/BID', 'Nome', 'CPF', 'Categoria', 'Cargo', 'Origem', 'Contrato de trabalho', 'CLT – Valor mensal (BRL)', 'CLT – Início', 'Imagem – Possui contrato', 'Imagem – Valor mensal (BRL)', 'Folha mensal CLT + imagem (BRL)', 'Luvas – Possui contrato', 'Luvas – Valor total (BRL)'];
const pessoa = (clube, nome, cpf, categoria, clt, imagem, luvas) => ['A', clube, `${clube} SAF`, '900001', nome, cpf, categoria, null, 'Importação ANRESF', `${nome} contrato`, clt, '2025-01-01', imagem ? 'Sim' : 'Não', imagem, clt + imagem, luvas ? 'Sim' : 'Não', luvas];
function planilha() {
  return {
    'Resumo por clube': [
      CAB_RESUMO,
      ['A', 'Aurora', 'Aurora Futebol Clube SAF', 3, 3, 1, 300000, 100000, 400000, 400000, 0, 0.25, 1, 1200000, 400000, 600000, 200000, 0, 'aurora_x'],
      ['B', 'Cedro', 'Cedro Esporte Clube', 2, 2, 0, 90000, 0, 90000, 95000, -5000, 0, 0, 0, 0, 0, 0, 0, 'cedro_x'],
      ['Total', null, null, 5, 5, 1, 390000, 100000, 490000, 495000, -5000, 0.2, 1, 1200000, 400000, 600000, 200000, 0, null],
      [],
      ['Fonte: abas "Atrasos – Atletas e CT Ativos" das Declarações de Solvência de 31.10.2026 (pastas de 2026.10.31).'],
    ],
    'Por pessoa': [
      CAB_PESSOAS,
      pessoa('Aurora', 'Rafael Nunes', '12345678901', 'Atleta profissional', 200000, 100000, 1200000),
      pessoa('Aurora', 'Rafael Nunes', '12345678901', 'Atleta profissional', 0, 0, 0), // a mesma pessoa, incluída pelo clube sem valores
      pessoa('Aurora', 'Paulo Lima', '98765432100', 'Treinador principal', 100000, 0, 0),
      pessoa('Cedro', 'Bruno Alves', '11122233344', 'Atleta profissional', 50000, 0, 0),
      pessoa('Cedro', 'Caio Melo', '55566677788', 'Comissão técnica principal', 40000, 0, 0),
    ],
  };
}

test('leitura: totais do resumo por clube, sem a linha Total nem as notas, e a data de corte', () => {
  const lido = E.solvLerElenco(planilha(), 'Folha_e_Luvas.xlsx');
  assert.equal(lido.corte, '2026-10-31');
  assert.deepEqual(lido.clubes.map((c) => `${c.serie}:${c.clube}:${c.folha}:${c.luvasAtraso}`), ['A:Aurora:400000:200000', 'B:Cedro:90000:0']);
  assert.deepEqual(j(lido.clubes[0].cat), { atletas: { pessoas: 1, clt: 200000, imagem: 100000, luvas: 1200000 }, comissao: { pessoas: 1, clt: 100000, imagem: 0, luvas: 0 } }, 'a linha repetida sem valores não conta como pessoa');
  assert.deepEqual(lido.avisos, ['Cedro: folha declarada nos dados gerais (95.000) diferente da soma de CLT e imagem (90.000).']);
});

test('privacidade: os totais por clube não levam nome; nenhum dado leva CPF nem código', () => {
  const lido = E.solvLerElenco(planilha());
  const totais = JSON.stringify(E.solvElencoParaGravar(lido, '2026-10-31'));
  ['Rafael', 'Paulo', 'Bruno', 'Caio', '12345678901', '98765432100', '900001'].forEach((x) => assert.equal(totais.includes(x), false, x));
  const detalhe = JSON.stringify(E.solvElencoPessoasParaGravar(lido, '2026-10-31'));
  ['12345678901', '98765432100', '11122233344', '55566677788', '900001', 'contrato'].forEach((x) => assert.equal(detalhe.includes(x), false, x));
  assert.ok(detalhe.includes('Rafael Nunes'), 'o nome do atleta fica no detalhe');
});

test('detalhe por pessoa: valores, contratos, atrasos, luvas com parcelas e a linha repetida juntada', () => {
  const abas = planilha();
  abas['Por pessoa'][0].push('CLT – Término', 'CLT – Meses em atraso', 'CLT – Valor em atraso (BRL)', 'CLT – Situação do débito', 'Luvas – Número de parcelas');
  abas['Por pessoa'][1].push(46387, 2, 30000, 'Em Aberto', 2);
  abas['Luvas – parcelas'] = [
    ['Série', 'Pasta do clube', 'Clube Padrão', 'Nome', 'CPF', 'Parcela', 'Descrição', 'Valor (BRL)', 'Vencimento', 'Situação', 'Situação em 31.10.2026'],
    ['A', 'Aurora', '', 'Rafael Nunes', '12345678901', 'Parcela 2', null, 600000, 46100, 'A vencer', 'A vencer'],
    ['A', 'Aurora', '', 'Rafael Nunes', '12345678901', 'Parcela 1', null, 600000, '2026-02-01', 'Em atraso – Objeto de acordo formal ou litígio', 'Em atraso'],
  ];
  const lido = E.solvLerElenco(abas);
  assert.deepEqual(lido.resumoPessoas, { pessoas: 4, juntadas: 1, parcelasSemDono: 0 });
  const [rafael, paulo] = lido.pessoas.Aurora;
  assert.deepEqual([rafael.n, rafael.cat, rafael.clt, rafael.img, rafael.cltFim], ['Rafael Nunes', 'atletas', 200000, 100000, '2026-12-31']);
  assert.deepEqual(j(rafael.cltAtraso), { meses: 2, valor: 30000, sit: 'aberto' });
  assert.deepEqual(j(rafael.luvas), { total: 1200000, n: 2, emAtraso: 0, atraso: 0, sit: '', parcelas: [['2026-02-01', 600000, 'acordo'], ['2026-03-19', 600000, 'a_vencer']] });
  assert.deepEqual([paulo.n, paulo.cat], ['Paulo Lima', 'comissao']);
  const pes = E.solvElencoPessoasParaGravar(lido, '2026-10-31');
  assert.ok(E.solvElencoConferirPessoas(j(pes), '2026-10-31').resumo);
  const comCpf = j(pes); comCpf.clubes.Aurora[0].n = 'Rafael 123.456.789-01';
  assert.match(E.solvElencoConferirPessoas(comCpf, '2026-10-31').erro, /pessoa em formato inválido/);
  const aMais = j(pes); aMais.clubes.Aurora[0].cpf = '12345678901';
  assert.match(E.solvElencoConferirPessoas(aMais, '2026-10-31').erro, /pessoa em formato inválido/);
});

test('leitura: planilha sem a aba de resumo dá erro claro; sem a aba por pessoa, avisa', () => {
  assert.throws(() => E.solvLerElenco({ Outra: [] }), /não tem a aba "Resumo por clube"/);
  const lido = E.solvLerElenco({ 'Resumo por clube': planilha()['Resumo por clube'] });
  assert.match(lido.avisos[0], /separação entre atletas e comissão técnica não aparece/);
});

test('visão: ranking por folha, totais por série, mediana e imagem sobre a folha', () => {
  const elenco = E.solvElencoParaGravar(E.solvLerElenco(planilha()), '2026-10-31');
  const v = E.solvElencoVisao(elenco);
  assert.deepEqual(v.linhas.map((c) => c.clube), ['Aurora', 'Cedro']);
  assert.equal(v.total.folha, 490000);
  assert.equal(v.linhas[0].imagemSobreFolha, 0.25);
  assert.equal(v.linhas[0].folhaComissao, 100000);
  assert.deepEqual(v.porSerie.map((s) => `${s.serie}:${s.clubes}:${s.folha}`), ['A:1:400000', 'B:1:90000']);
  assert.deepEqual(E.solvElencoVisao(elenco, { series: ['B'] }).linhas.map((c) => c.clube), ['Cedro']);
  assert.deepEqual(E.solvElencoVisao(elenco, { ordem: 'atraso' }).linhas.map((c) => c.clube), ['Aurora', 'Cedro']);
});

test('conferência: recusa CPF, campo a mais, valor negativo e corte diferente', () => {
  const ok = E.solvElencoParaGravar(E.solvLerElenco(planilha()), '2026-10-31');
  assert.ok(E.solvElencoConferir(j(ok), '2026-10-31').resumo);
  assert.match(E.solvElencoConferir(j(ok), '2026-06-30').erro, /data de corte/);
  const comCpf = j(ok); comCpf.clubes[0].clube = 'Aurora 123.456.789-01';
  assert.match(E.solvElencoConferir(comCpf, '2026-10-31').erro, /nome inválido/);
  const aMais = j(ok); aMais.clubes[0].nome = 'Rafael Nunes';
  assert.match(E.solvElencoConferir(aMais, '2026-10-31').erro, /campo que não é esperado/);
  const negativo = j(ok); negativo.clubes[1].clt = -1;
  assert.match(E.solvElencoConferir(negativo, '2026-10-31').erro, /valor inválido/);
});

// ---------- API ----------

function banco({ perfil = 'adm', semColuna = false, semColunaPessoas = false, ciclos = [{ corte: '2026-10-31', resumo: {} }] } = {}) {
  const log = { pedidos: [], patches: [] };
  const tabela = new Map(ciclos.map((c) => [c.corte, { ...c }]));
  const r = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
  global.fetch = async (url, opcoes = {}) => {
    const u = String(url); const metodo = opcoes.method || 'GET';
    if (u.includes('/auth/v1/user')) return r(200, { id: 'u1', email: 'ana.prado@exemplo.org', user_metadata: { perfil, nome: 'Ana Prado' } });
    const caminho = u.split('/rest/v1/')[1];
    log.pedidos.push(`${metodo} ${caminho}`);
    const corte = (caminho.match(/corte=eq\.([\d-]+)/) || [])[1];
    if (metodo === 'PATCH') {
      if (semColuna) return r(400, { code: 'PGRST204', message: "Could not find the 'elenco' column of 'solvencia_ciclos' in the schema cache" });
      const corpo = JSON.parse(opcoes.body); log.patches.push({ corte, corpo });
      if (semColunaPessoas && 'elenco_pessoas' in corpo) return r(400, { code: 'PGRST204', message: "Could not find the 'elenco_pessoas' column of 'solvencia_ciclos' in the schema cache" });
      if (!tabela.has(corte)) return r(200, []);
      Object.assign(tabela.get(corte), corpo); return r(200, [{ corte }]);
    }
    if (caminho.includes('elenco') && semColuna) return r(400, { code: '42703', message: 'column solvencia_ciclos.elenco does not exist' });
    if (caminho.includes('elenco_pessoas') && semColunaPessoas) return r(400, { code: '42703', message: 'column solvencia_ciclos.elenco_pessoas does not exist' });
    if (caminho.includes('elenco_pessoas')) return r(200, Array.from(tabela.values()).filter((c) => caminho.includes(c.corte)).map((c) => ({ corte: c.corte, elenco_pessoas: c.elenco_pessoas || null })));
    return r(200, Array.from(tabela.values()));
  };
  return { log, tabela };
}
async function chamar({ method = 'GET', body } = {}) {
  const res = { statusCode: 0, corpo: '', setHeader() {}, end(t) { this.corpo = t; } };
  await handler({ method, url: '/api/solvencia', body, headers: { authorization: 'Bearer t' } }, res);
  return { status: res.statusCode, dados: JSON.parse(res.corpo) };
}
const elencoValido = () => j(E.solvElencoParaGravar(E.solvLerElenco(planilha()), '2026-10-31'));

test('API: grava a folha no ciclo, com o resumo calculado no servidor', async () => {
  const { log, tabela } = banco();
  const r = await chamar({ method: 'POST', body: { acao: 'importar-elenco', corte: '2026-10-31', arquivo: 'folha.xlsx', elenco: elencoValido() } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.dados.resumo, { clubes: 2, folha: 490000, luvasAVencer: 600000, luvasAtraso: 200000 });
  assert.deepEqual(log.pedidos, ['PATCH solvencia_ciclos?corte=eq.2026-10-31&select=corte']);
  assert.deepEqual(Object.keys(log.patches[0].corpo), ['elenco', 'elenco_pessoas'], 'só as colunas da folha são escritas');
  assert.equal(tabela.get('2026-10-31').elenco.importadoPor, 'Ana Prado');
  assert.equal(tabela.get('2026-10-31').elenco.arquivo, 'folha.xlsx');
});

test('API: ciclo sem base, analista, coluna ainda não criada e dados inválidos', async () => {
  banco({ ciclos: [] });
  assert.equal((await chamar({ method: 'POST', body: { acao: 'importar-elenco', corte: '2026-10-31', elenco: elencoValido() } })).status, 404);
  banco({ perfil: 'analista' });
  assert.equal((await chamar({ method: 'POST', body: { acao: 'importar-elenco', corte: '2026-10-31', elenco: elencoValido() } })).status, 403);
  banco({ semColuna: true });
  const sem = await chamar({ method: 'POST', body: { acao: 'importar-elenco', corte: '2026-10-31', elenco: elencoValido() } });
  assert.deepEqual([sem.status, sem.dados.semColunaElenco], [409, true]);
  banco();
  const ruim = elencoValido(); ruim.clubes[0].cpf = '12345678901';
  assert.equal((await chamar({ method: 'POST', body: { acao: 'importar-elenco', corte: '2026-10-31', elenco: ruim } })).status, 400);
});

test('API: excluir a folha deixa a coluna vazia; a lista funciona sem a coluna', async () => {
  const { log, tabela } = banco({ ciclos: [{ corte: '2026-10-31', resumo: {}, elenco: { v: 1 } }] });
  const r = await chamar({ method: 'POST', body: { acao: 'excluir-elenco', corte: '2026-10-31' } });
  assert.equal(r.status, 200);
  assert.equal(tabela.get('2026-10-31').elenco, null);
  assert.deepEqual(log.patches[0].corpo, { elenco: null, elenco_pessoas: null });
  banco({ semColuna: true });
  const lista = await chamar();
  assert.deepEqual([lista.status, lista.dados.semColunaElenco, lista.dados.ciclos.length], [200, true, 1]);
});

test('API: grava o detalhe por pessoa à parte e devolve só quando pedido', async () => {
  const { log, tabela } = banco();
  const lido = E.solvLerElenco(planilha());
  const r = await chamar({ method: 'POST', body: { acao: 'importar-elenco', corte: '2026-10-31', elenco: elencoValido(), pessoas: j(E.solvElencoPessoasParaGravar(lido, '2026-10-31')) } });
  assert.deepEqual([r.status, r.dados.pessoas], [200, true]);
  assert.equal(tabela.get('2026-10-31').elenco_pessoas.clubes.Aurora[0].n, 'Rafael Nunes');
  const ruim = j(E.solvElencoPessoasParaGravar(lido, '2026-10-31')); ruim.clubes.Aurora[0].cpf = '12345678901';
  assert.equal((await chamar({ method: 'POST', body: { acao: 'importar-elenco', corte: '2026-10-31', elenco: elencoValido(), pessoas: ruim } })).status, 400);
  assert.ok(log.patches.length >= 1);
});

test('API: sem a coluna elenco_pessoas, grava só os totais e avisa; a leitura do detalhe também avisa', async () => {
  const { tabela, log } = banco({ semColunaPessoas: true });
  const lido = E.solvLerElenco(planilha());
  const r = await chamar({ method: 'POST', body: { acao: 'importar-elenco', corte: '2026-10-31', elenco: elencoValido(), pessoas: j(E.solvElencoPessoasParaGravar(lido, '2026-10-31')) } });
  assert.deepEqual([r.status, r.dados.semColunaPessoas], [200, true]);
  assert.equal(tabela.get('2026-10-31').elenco.clubes.length, 2);
  assert.deepEqual(log.patches.map((x) => Object.keys(x.corpo).join(',')), ['elenco,elenco_pessoas', 'elenco']);
  const res = { statusCode: 0, corpo: '', setHeader() {}, end(t) { this.corpo = t; } };
  await handler({ method: 'GET', url: '/api/solvencia?corte=2026-10-31&parte=pessoas', headers: { authorization: 'Bearer t' } }, res);
  assert.deepEqual(JSON.parse(res.corpo), { corte: '2026-10-31', pessoas: null, semColunaPessoas: true });
});
