const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Sanções por linha: "Regularizar até" de cada linha da sanção por categoria,
// Certificações com categorias e a lista de sanções da última decisão
// sancionadora. Clubes, valores e datas são inventados; "hoje" é fixo.
const semAcento = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const contexto = {
  console, document: { querySelector: () => null, querySelectorAll: () => [] }, navItems: [],
  normStatus: (s) => semAcento(s).replace(/[^a-z0-9]+/g, '-'),
  isFinalizada: (row) => semAcento(row.statusEtapa) === 'finalizado',
  compararCaso: (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }),
  esc: (s) => String(s), groupBy: (l, f) => l.reduce((m, i) => { const k = f(i); if (!m.has(k)) m.set(k, []); m.get(k).push(i); return m; }, new Map()),
  currentRows: (rows) => rows[rows.length - 1] || {}, dadosFluxograma: [],
};
vm.createContext(contexto);
for (const arquivo of ['js/prazo-calculo.js', 'js/arrecadacao.js', 'js/panels/operacional.js', 'js/sancao-estruturada.js', 'js/sancao-cobranca.js']) vm.runInContext(fs.readFileSync(arquivo, 'utf8'), contexto);
const c = contexto;
const HOJE = '2026-12-04';
const j = (x) => JSON.parse(JSON.stringify(x));

let banco = 1;
const e = (ordem, nome, data, extra = {}) => ({
  etapa_banco_id: banco++, casoRaiz: '900', clube: 'Clube Inventado', serie: 'A', origem: 'Solvência',
  etapa: nome, ordem, statusEtapa: 'Finalizado', dataEnvio: data, enviadaEm: data, prazoFinal: '', sancao: null, turma: 'Turma 02', responsavel: null, id: `${String(ordem).padStart(3, '0')}/2026`, ...extra,
});
const resolver = (rows) => c.sxResolverCaso({ caso: '900', rows, clube: 'Clube Inventado', serie: 'A', origem: 'Solvência' });
const montar = (rows, manuais = new Map()) => { const m = c.sxMontar([{ caso: '900', rows, clube: 'Clube Inventado', serie: 'A', origem: 'Solvência' }]); return { m, itens: c.cbMontar(m, manuais, HOJE) }; };
const situacoes = (p) => p.itens.map((it) => `${it.tipo}:${it.situacao}${it.motivo ? `:${it.motivo}` : ''}`).join(' | ');

// Acórdão com duas categorias de dívida: transfer ban condicional nas duas,
// multa condicional só em clubes nacionais.
const detalhe = {
  geral: 'Advertência',
  empregados: 'Transferban prospectivo',
  clubes_nacionais: 'Transferban prospectivo + Multa prospectiva R$ 100.000,00',
};
const acordao = (extra = {}) => e(2, 'Acórdão - PSO', '01/10/2026', {
  sancao: 'Advertência + Transferban prospectivo + Multa prospectiva R$ 100.000,00', sancaoDetalhe: detalhe, ...extra,
});

test('linhas: cada item sabe de que categoria veio e o "Regularizar até" de cada uma', () => {
  const linhas = c.sxLinhasDaEtapa({ sancaoDetalhe: { ...detalhe, livre: [{ motivo: '', sancao: '' }, { motivo: 'DFs', sancao: 'Multa R$ 5.000,00' }] }, sancaoPrazos: { empregados: '2026-11-13', livre: [{ indice: 0, ate: '2026-11-20' }], clubes_nacionais: '31/12/2026' } });
  assert.deepEqual(j(linhas.map((l) => `${l.chave}:${l.ate || '-'}`)), ['empregados:2026-11-13', 'clubes_nacionais:-', 'livre:0:2026-11-20', 'geral:-'], 'data fora do formato é ignorada; linha livre vazia não conta no índice');
  const r = resolver([e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ sancaoPrazos: { empregados: '2026-11-13', clubes_nacionais: '2026-11-27' } })]);
  const [tb] = r.processos[0].vigente.itens.filter((it) => it.tipo === 'transfer_ban');
  assert.deepEqual(j(tb.linhas.map((l) => `${l.rotulo}:${l.ate}`)), ['Empregados:2026-11-13', 'Clubes nacionais:2026-11-27']);
  assert.deepEqual(j(c.sxRegularizarAte(tb)), { data: '2026-11-13', linha: j(tb.linhas[0]), outras: [{ rotulo: 'Clubes nacionais', ate: '2026-11-27' }] });
});

test('sem as colunas novas, o resultado é o de antes', () => {
  const rows = [e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao(), e(3, 'Certificação de Cumprimento', '20/11/2026'), e(4, 'Decisão da Presidência', '25/11/2026')];
  const r = resolver(rows);
  assert.equal(situacoes(r.processos[0]), 'advertencia:aplicada | multa:sem_efeito:cumprimento | transfer_ban:sem_efeito:cumprimento');
  const semDetalhe = resolver(rows.map((x) => ({ ...x, sancaoDetalhe: null })));
  assert.equal(situacoes(semDetalhe.processos[0]), situacoes(r.processos[0]));
});

test('vencimento: corrigido à mão > "Regularizar até" da linha > calculado; o prazo final da etapa não entra', () => {
  const rows = (prazos) => [e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ prazoFinal: '15/10/2026', sancao: 'Advertência + Transferban prospectivo em 10 dias úteis + Multa prospectiva R$ 100.000,00', sancaoDetalhe: { geral: 'Advertência', empregados: 'Transferban prospectivo em 10 dias úteis' }, sancaoPrazos: prazos })];
  const calc = montar(rows(null)).itens.find((x) => x.tipo === 'transfer_ban');
  assert.equal(`${calc.vencimento.data} ${calc.vencimento.origem}`, '2026-10-16 10 dias úteis a partir de 01/10/2026 (texto da sanção)', 'o prazo final da etapa (15/10) não entra; 12/10 é feriado');
  const comData = rows({ empregados: '2026-12-10' });
  const reg = montar(comData).itens.find((x) => x.tipo === 'transfer_ban');
  assert.equal(`${reg.vencimento.data} ${reg.vencimento.origem} ${reg.vencimento.calculado}`, '2026-12-10 regularizar até · Empregados · Acórdão - PSO 002/2026 2026-10-16');
  assert.equal(reg.status, 'vence_em_breve', '6 dias depois de hoje');
  const mao = montar(comData, new Map([[`${reg.etapaId}:transfer_ban`, { vencimento: { data: '2026-12-20', autor: 'Ana', em: '2026-12-01T10:00:00Z' } }]])).itens.find((x) => x.tipo === 'transfer_ban');
  assert.equal(`${mao.vencimento.data} ${mao.vencimento.origem} ${mao.vencimento.calculado}`, '2026-12-20 corrigido à mão 2026-12-10');
});

test('Certificação com categorias: só as linhas marcadas mudam; o processo conta o tipo uma vez, na situação mais forte', () => {
  const rows = [
    e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ sancaoPrazos: { empregados: '2026-11-13', clubes_nacionais: '2026-12-11' } }),
    e(3, 'Certificação de Cumprimento', '10/11/2026', { certificacaoCategorias: ['empregados'] }),
    e(4, 'Decisão da Presidência', '12/11/2026'),
  ];
  const r = resolver(rows);
  const p = r.processos[0];
  assert.equal(situacoes(p), 'advertencia:aplicada | multa:em_prazo | transfer_ban:em_prazo', 'transfer ban segue em prazo por clubes nacionais');
  const tb = p.vigente.itens.find((it) => it.tipo === 'transfer_ban');
  assert.deepEqual(j(tb.linhas.map((l) => `${l.rotulo}:${l.situacao || '-'}`)), ['Empregados:sem_efeito', 'Clubes nacionais:-']);
  assert.equal(tb.linhas[0].certificadaPor, rows[2]);
  assert.match(r.decisoes.find((d) => d.papel === 'cumprimento').efeito, /em parte: transfer ban \(Empregados\)/);
  const { itens } = montar(rows);
  const cb = itens.find((x) => x.tipo === 'transfer_ban');
  assert.equal(`${cb.status} ${cb.vencimento.data} ${cb.vencimento.origem}`, 'vence_em_breve 2026-12-11 regularizar até · Clubes nacionais · Acórdão - PSO 002/2026', 'a linha cumprida sai do vencimento');
  assert.ok(cb.pendencias.some((x) => /cumprimento certificado só em parte \(Empregados\); falta Clubes nacionais/.test(x)));
  // A segunda certificação, das linhas que faltavam, encerra.
  const todas = resolver([...rows, e(5, 'Certificação de Cumprimento', '01/12/2026', { certificacaoCategorias: ['clubes_nacionais'] }), e(6, 'Decisão da Presidência', '02/12/2026')]);
  assert.equal(situacoes(todas.processos[0]), 'advertencia:aplicada | multa:sem_efeito:cumprimento | transfer_ban:sem_efeito:cumprimento');
});

test('Certificação com "Todas" ou sem categoria vale para o processo todo', () => {
  ['todas', null].forEach((cat) => {
    const r = resolver([e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao(), e(3, 'Certificação de Cumprimento', '10/11/2026', { certificacaoCategorias: cat ? [cat] : null }), e(4, 'Decisão da Presidência', '12/11/2026')]);
    assert.equal(situacoes(r.processos[0]), 'advertencia:aplicada | multa:sem_efeito:cumprimento | transfer_ban:sem_efeito:cumprimento', String(cat));
  });
});

test('Descumprimento com categorias: só o item da linha marcada segue para execução', () => {
  const rows = [e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ sancaoPrazos: { empregados: '2026-12-20', clubes_nacionais: '2026-12-20' } }), e(3, 'Certificação de Descumprimento', '10/11/2026', { certificacaoCategorias: ['empregados'] })];
  const { itens } = montar(rows);
  assert.equal(itens.find((x) => x.tipo === 'transfer_ban').status, 'vencido_sem_comprovacao', 'empregados tem transfer ban');
  assert.equal(itens.find((x) => x.tipo === 'multa').status, 'em_prazo', 'a multa é só de clubes nacionais');
  assert.equal(itens.find((x) => x.tipo === 'transfer_ban').situacaoPor, rows[2]);
});

test('Ordem de Cumprimento só da multa: o transfer ban continua na lista (modelo do Caso 57)', () => {
  const r = resolver([
    e(1, 'Auto de Infração - PSO', '01/08/2026'),
    e(2, 'Acórdão - PSO', '01/09/2026', { id: '048/2026', sancao: 'Advertência + Multa prospectiva R$ 50.000,00 + Transferban prospectivo' }),
    e(3, 'Certificação de Descumprimento', '20/10/2026'),
    e(4, 'Ordem de Cumprimento', '01/11/2026', { arrecadacao: { multa: 50000 } }),
  ]);
  assert.equal(situacoes(r.processos[0]), 'advertencia:aplicada | multa:executada | transfer_ban:em_prazo');
});

test('Decisão da Presidência só com "Transferban" executa, não substitui a lista (modelo do Caso 54)', () => {
  const r = resolver([
    e(1, 'Auto de Infração - PSO', '01/08/2026'),
    e(2, 'Acórdão - PSO', '01/09/2026', { sancao: 'Advertência + Multa R$ 20.000,00 + Transferban' }),
    e(3, 'Decisão da Presidência', '01/11/2026', { sancao: 'Transferban' }),
  ]);
  const p = r.processos[0];
  assert.equal(situacoes(p), 'advertencia:aplicada | multa:aplicada | transfer_ban:executada');
  assert.equal(r.decisoes.find((d) => d.row.etapa === 'Decisão da Presidência').papel, 'execucao');
  assert.equal(p.vigente.substituida, false);
});

test('Decisão da Presidência de cumprimento com a sanção em branco (modelo do Caso 56)', () => {
  const r = resolver([
    e(1, 'Auto de Infração - PSO', '01/08/2026'),
    e(2, 'Acórdão - PSO', '01/09/2026', { sancao: 'Advertência + Exclusão do PARF-B prospectiva' }),
    e(3, 'Certificação de Cumprimento', '20/10/2026'),
    e(4, 'Decisão da Presidência', '25/10/2026', { sancao: '' }),
  ]);
  assert.equal(situacoes(r.processos[0]), 'advertencia:aplicada | exclusao_parfb:sem_efeito:cumprimento');
});

test('Reconsideração que afasta o transfer ban e mantém advertência e multa (modelo do Caso 59)', () => {
  const base = [e(1, 'Auto de Infração - PSS', '01/08/2026'), e(2, 'Acórdão - PSS', '01/09/2026', { sancao: 'Advertência + Multa R$ 30.000,00 + Transferban prospectivo' })];
  ['Advertência + Multa R$ 30.000,00', 'Pedido provido em parte para afastar o transfer ban', 'Advertência e multa mantidas; transfer ban afastado'].forEach((texto) => {
    const r = resolver([...base, e(3, 'Pedido de Reconsideração', '01/10/2026', { sancao: texto })]);
    assert.equal(situacoes(r.processos[0]), 'advertencia:aplicada | multa:aplicada | transfer_ban:sem_efeito:recurso', texto);
  });
});

test('recurso com sanção por categoria: as linhas e o "Regularizar até" passam a ser os dele', () => {
  const r = resolver([
    e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ sancaoPrazos: { empregados: '2026-10-30', clubes_nacionais: '2026-10-30' } }),
    e(3, 'Plenário - Recursal', '20/10/2026', { sancao: 'Advertência + Transferban prospectivo', sancaoDetalhe: { geral: 'Advertência', clubes_nacionais: 'Transferban prospectivo' }, sancaoPrazos: { clubes_nacionais: '2027-01-15' } }),
  ]);
  const p = r.processos[0];
  assert.equal(situacoes(p), 'advertencia:aplicada | multa:sem_efeito:recurso | transfer_ban:em_prazo');
  const tb = p.vigente.itens.find((it) => it.tipo === 'transfer_ban');
  assert.deepEqual(j(tb.linhas.map((l) => `${l.rotulo}:${l.ate}`)), ['Clubes nacionais:2027-01-15']);
  assert.equal(tb.linhasDe.etapa, 'Plenário - Recursal');
});

// ---- status dado à mão em cada linha (sancao_status) ----

test('status à mão: vale sobre o calculado, linha a linha; o item fica na situação mais forte', () => {
  const com = (status) => resolver([e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ sancaoStatus: status })]).processos[0];
  assert.equal(situacoes(com(null)), 'advertencia:aplicada | multa:em_prazo | transfer_ban:em_prazo', 'automático');
  assert.equal(situacoes(com({ empregados: 'regularizada' })), 'advertencia:aplicada | multa:em_prazo | transfer_ban:em_prazo', 'clubes nacionais segue em prazo');
  const tudo = com({ empregados: 'regularizada', clubes_nacionais: 'regularizada' });
  assert.equal(situacoes(tudo), 'advertencia:aplicada | multa:sem_efeito:cumprimento | transfer_ban:sem_efeito:cumprimento');
  const tb = tudo.vigente.itens.find((it) => it.tipo === 'transfer_ban');
  assert.deepEqual([tb.manual, tb.situacaoAuto, tb.linhas[0].definidaAMao], [true, 'em_prazo', true]);
  assert.equal(situacoes(com({ empregados: 'recurso', clubes_nacionais: 'executada' })), 'advertencia:aplicada | multa:executada | transfer_ban:executada');
  assert.equal(situacoes(com({ empregados: 'recurso', clubes_nacionais: 'recurso' })), 'advertencia:aplicada | multa:sem_efeito:recurso | transfer_ban:sem_efeito:recurso');
  assert.equal(situacoes(com({ empregados: 'valor desconhecido' })), situacoes(com(null)), 'status desconhecido é ignorado');
});

test('status à mão: a advertência só muda com "Em vigor" ou "Retirada em recurso"', () => {
  const com = (status) => situacoes(resolver([e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ sancaoStatus: { geral: status } })]).processos[0]);
  assert.equal(com('regularizada'), 'advertencia:aplicada | multa:em_prazo | transfer_ban:em_prazo');
  assert.equal(com('executada'), 'advertencia:aplicada | multa:em_prazo | transfer_ban:em_prazo');
  assert.equal(com('recurso'), 'advertencia:sem_efeito:recurso | multa:em_prazo | transfer_ban:em_prazo');
});

test('status à mão: o que as etapas dizem pode ser corrigido (certificação já registrada, mas a linha segue em vigor)', () => {
  const rows = [e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ sancaoStatus: { clubes_nacionais: 'em_prazo' }, sancaoPrazos: { clubes_nacionais: '2026-12-20' } }), e(3, 'Certificação de Cumprimento', '10/11/2026'), e(4, 'Decisão da Presidência', '12/11/2026')];
  const p = resolver(rows).processos[0];
  assert.equal(situacoes(p), 'advertencia:aplicada | multa:em_prazo | transfer_ban:em_prazo', 'empregados caiu pela certificação; clubes nacionais, à mão, segue em prazo');
  assert.deepEqual(j(p.vigente.itens.find((it) => it.tipo === 'transfer_ban').linhas.map((l) => `${l.rotulo}:${l.situacao}`)), ['Empregados:sem_efeito', 'Clubes nacionais:em_prazo']);
});

test('status à mão na cobrança: retirada em recurso sai da cobrança; regularizada fica como cumprida', () => {
  const rows = (status) => [e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ sancaoStatus: status, sancaoPrazos: { empregados: '2026-12-20', clubes_nacionais: '2026-12-20' } })];
  assert.deepEqual(j(montar(rows({ empregados: 'recurso', clubes_nacionais: 'recurso' })).itens.map((x) => x.tipo)), []);
  assert.deepEqual(j(montar(rows({ empregados: 'regularizada', clubes_nacionais: 'regularizada' })).itens.map((x) => `${x.tipo}:${x.status}`)), ['transfer_ban:cumprido', 'multa:cumprido']);
  const parte = montar(rows({ empregados: 'regularizada' })).itens.find((x) => x.tipo === 'transfer_ban');
  assert.equal(`${parte.status} ${parte.vencimento.linha.rotulo}`, 'em_prazo Clubes nacionais');
});

// ---- sanções lançadas: as linhas da página Casos › Sanções ----

test('página de Sanções: uma linha por sanção de cada linha da decisão, com prazo e status', () => {
  const rows = [e(1, 'Auto de Infração - PSO', '01/08/2026'), acordao({ sancaoPrazos: { empregados: '2026-11-13', clubes_nacionais: '2026-12-18' }, sancaoStatus: { empregados: 'regularizada' } })];
  const { linhas, semSancao } = c.sxSancoesLancadas(montar(rows).m, HOJE);
  assert.deepEqual(j(linhas.map((l) => `${l.categoria}|${l.rotulo}|${l.ate || '-'}|${l.status}|${l.aMao ? 'mão' : 'auto'}|${l.dias ?? '-'}`)), [
    'Geral|Advertência|-|em_vigor|auto|-',
    'Empregados|Transfer ban|2026-11-13|regularizada|mão|-',
    'Clubes nacionais|Transfer ban|2026-12-18|em_prazo|auto|14',
    'Clubes nacionais|Multa R$ 100.000|2026-12-18|em_prazo|auto|14',
  ]);
  assert.equal(linhas[1].statusAuto, 'em_prazo', 'ao lado do status à mão, o que as etapas davam');
  assert.equal(linhas[1].decisao, rows[1]);
  assert.equal(semSancao.length, 0);
});

test('página de Sanções: decisão antiga (só o texto) entra sem categoria; retirada em recurso aparece; decisão sem sanção é listada', () => {
  const rows = [
    e(1, 'Auto de Infração - PSS', '01/08/2026'), e(2, 'Acórdão - PSS', '01/09/2026', { sancao: 'Advertência + Multa R$ 30.000,00 + Transferban prospectivo' }),
    e(3, 'Pedido de Reconsideração', '01/10/2026', { sancao: 'Advertência + Multa R$ 30.000,00' }),
    e(4, 'Auto de Infração - PSO', '10/10/2026'), e(5, 'Acórdão - PSO', '20/11/2026', { sancao: '' }),
  ];
  const { linhas, semSancao } = c.sxSancoesLancadas(montar(rows).m, HOJE);
  assert.deepEqual(j(linhas.map((l) => `${l.categoria || '-'}|${l.rotulo}|${l.status}`)), ['-|Advertência|em_vigor', '-|Multa R$ 30.000|em_vigor', '-|Transfer ban|recurso']);
  assert.deepEqual(j(semSancao.map((d) => d.row.etapa)), ['Acórdão - PSO']);
});
