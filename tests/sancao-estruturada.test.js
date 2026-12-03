const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Sanções estruturadas: leitura do texto livre, situação pelo caso inteiro
// (execução, cumprimento, decisão substituída), relatoria e turma, e a
// conferência com o painel antigo. Clubes, pessoas e valores são inventados.
const semAcento = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const contexto = {
  console,
  document: { querySelector: () => null, querySelectorAll: () => [] },
  navItems: [],
  normStatus: (s) => semAcento(s).replace(/[^a-z0-9]+/g, '-'),
  isFinalizada: (row) => semAcento(row.statusEtapa) === 'finalizado',
  compararCaso: (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' }),
  esc: (s) => String(s),
  groupBy: (lista, fn) => lista.reduce((m, i) => { const k = fn(i); if (!m.has(k)) m.set(k, []); m.get(k).push(i); return m; }, new Map()),
  currentRows: (rows) => { const o = [...rows].sort((a, b) => (a.ordem || 0) - (b.ordem || 0)); return o.find((r) => semAcento(r.statusEtapa) !== 'finalizado') || o[o.length - 1] || {}; },
  dadosFluxograma: [],
};
vm.createContext(contexto);
for (const arquivo of ['js/arrecadacao.js', 'js/panels/operacional.js', 'js/sancao-estruturada.js']) vm.runInContext(fs.readFileSync(arquivo, 'utf8'), contexto);
const c = contexto;
const j = (v) => JSON.parse(JSON.stringify(v));

let banco = 1;
const e = (caso, ordem, nome, data, extra = {}) => ({
  etapa_banco_id: banco++, caso_banco_id: caso, casoRaiz: String(caso), clube: `Clube ${caso}`, serie: 'A', origem: 'Solvência', periodo: '2026',
  statusCaso: 'Julgado', etapa: nome, ordem, statusEtapa: 'Finalizado', dataEnvio: data, sancao: null, turma: null, responsavel: null, id: `${String(ordem).padStart(3, '0')}/2026`, ...extra,
});
const casoDe = (rows) => ({ caso: rows[0].casoRaiz, rows, clube: rows[0].clube, serie: rows[0].serie, origem: rows[0].origem });
const resolver = (rows) => c.sxResolverCaso(casoDe(rows));
const itensDe = (d) => Array.from(d.itens, (it) => `${it.tipo}:${it.modalidade}:${it.situacao}${it.valor ? `:${it.valor}` : ''}`);

// ---------- leitura do texto ----------

test('texto: as grafias da mesma sanção viram o mesmo tipo', () => {
  const tipos = (t) => Array.from(c.sxLerTexto(t).itens, (i) => `${i.tipo}:${i.modalidade}`);
  assert.deepEqual(tipos('Advertência'), ['advertencia:direta']);
  assert.deepEqual(tipos('Advertência Pública'), ['advertencia:direta']);
  assert.deepEqual(tipos('Transferban prospectivo'), ['transfer_ban:condicional']);
  assert.deepEqual(tipos('Transferban Prospectivo'), ['transfer_ban:condicional']);
  assert.deepEqual(tipos('Transferban'), ['transfer_ban:direta']);
  assert.deepEqual(tipos('Exclusão PARF-B'), ['exclusao_parfb:direta']);
  assert.deepEqual(tipos('Exclusão do PARF-B Prospectivo'), ['exclusao_parfb:condicional']);
  assert.deepEqual(tipos('Retenção de Receitas'), ['retencao_receitas:direta']);
  assert.deepEqual(tipos('Dedução de 3 pontos'), ['deducao_pontos:direta']);
});

test('texto: separadores "+", ";" e espaço, e sem categoria por combinação', () => {
  const tipos = (t) => c.sxLerTexto(t).itens.map((i) => i.tipo).join(',');
  assert.equal(tipos('Advertência Pública; Transferban prospectivo'), 'advertencia,transfer_ban');
  assert.equal(tipos('Advertência + Transferban Prospectivo + Exclusão do PARF-B Prospectivo'), 'advertencia,transfer_ban,exclusao_parfb');
  assert.equal(tipos('Advertência Pública Transferban prospectivo'), 'advertencia,transfer_ban');
  assert.equal(tipos('(i) Advertência + (ii) Exclusão do PARF-B'), 'advertencia,exclusao_parfb');
  assert.equal(tipos('Advertência + Advertência Pública'), 'advertencia', 'a mesma sanção duas vezes conta uma');
});

test('texto: valor da multa, multa sem valor e multa por dia', () => {
  const multa = (t) => c.sxLerTexto(t).itens.find((i) => i.tipo === 'multa');
  assert.equal(multa('Multa 50.000,00').valor, 50000);
  assert.equal(multa('Advertência + Multa prospectiva R$100.000,00').valor, 100000);
  assert.equal(multa('Multa prospectiva R$ 100 mil').valor, 100000);
  assert.equal(multa('Multa de R$ 1,5 milhão').valor, 1500000);
  assert.equal(multa('Multa Pecuniária').valor, null);
  assert.equal(multa('Multa de 10% da receita').valor, null, 'percentual não é valor em reais');
  const diaria = multa('Multa de R$ 20 mil por dia');
  assert.equal(diaria.valor, 20000);
  assert.equal(diaria.diaria, true);
  assert.equal(diaria.prazo, '', '"por dia" não é prazo');
});

test('texto: prazo das condicionais', () => {
  const itens = c.sxLerTexto('Multa e Transferban prospectivos em 45 (quarenta e cinco) dias corridos').itens;
  assert.deepEqual(Array.from(itens, (i) => `${i.tipo}:${i.modalidade}:${i.prazo}`), ['multa:condicional:45 dias corridos', 'transfer_ban:condicional:45 dias corridos'], 'o plural vale para os dois');
  assert.equal(c.sxLerTexto('Transferban prospectivo no prazo de 10 dias úteis').itens[0].prazo, '10 dias úteis');
  assert.equal(c.sxLerTexto('Advertência + Transferban prospectivo').itens[1].prazo, '');
});

test('texto: desfecho sem sanção não é tipo de sanção', () => {
  assert.equal(c.sxLerTexto('Arquivado').desfecho, 'arquivamento');
  assert.equal(c.sxLerTexto('Arquivamento').desfecho, 'arquivamento');
  assert.equal(c.sxLerTexto('Indeferido').desfecho, 'indeferimento');
  assert.equal(c.sxLerTexto('Sem sanção').desfecho, 'sem_sancao');
  ['Arquivado', 'Indeferido', 'Sem sanção'].forEach((t) => assert.equal(c.sxLerTexto(t).itens.length, 0));
  const misto = c.sxLerTexto('Advertência + Arquivamento parcial');
  assert.deepEqual([misto.itens.length, misto.desfecho], [1, null], 'havendo sanção, vale a sanção');
});

test('texto: "prevista" e o que não é reconhecido', () => {
  assert.equal(c.sxLerTexto('Advertência prevista').prevista, true);
  assert.equal(c.sxLerTexto('Advertência').prevista, false);
  assert.deepEqual(j(c.sxLerTexto('Advertência + Suspensão do clube').naoReconhecido), ['Suspensão do clube']);
  assert.deepEqual(j(c.sxLerTexto('').itens), []);
});

// ---------- situação pelo caso inteiro ----------

const primeira = (r) => r.decisoes.find((d) => d.papel === 'primeira');
const papeis = (r) => Array.from(r.decisoes, (d) => `${d.papel}:${d.row.etapa}`);

test('condicional executada pela Ordem de Cumprimento, com o valor da ordem', () => {
  const r = resolver([
    e(10, 1, 'Auto de Infração - PSO', '01/03/2026', { sancao: 'Advertência + Multa prospectiva + Transferban prospectivo' }),
    e(10, 2, 'Acórdão - PSO', '10/04/2026', { sancao: 'Advertência + Multa prospectiva R$50.000,00 + Transferban prospectivo', turma: 'Turma 01' }),
    e(10, 3, 'Ordem de Cumprimento', '20/06/2026', { arrecadacao: { multa: 50000, multaPaga: 0, transferban: true } }),
  ]);
  const acordao = primeira(r);
  assert.deepEqual(itensDe(acordao), ['advertencia:direta:aplicada', 'multa:condicional:executada:50000', 'transfer_ban:condicional:executada']);
  assert.equal(acordao.itens[1].valorExecutado, 50000);
  assert.equal(acordao.itens[1].executadaEm, '20/06/2026');
  const ordem = r.decisoes.find((d) => d.papel === 'execucao');
  assert.equal(ordem.alvo, acordao, 'a ordem aponta para a decisão de 1ª instância');
  assert.equal(ordem.efeito, 'executa multa, transfer ban');
  const p = r.processos[0];
  assert.equal(r.processos.length, 1);
  assert.equal(p.comSancao, true);
  assert.deepEqual(Array.from(p.itens, (it) => `${it.tipo}:${it.situacao}`), ['advertencia:aplicada', 'multa:executada', 'transfer_ban:executada']);
  assert.deepEqual(j(r.ambiguos), []);
  assert.deepEqual(j(r.atribuicao), []);
});

test('Decisão da Presidência que traz só a medida condicional executa o bloqueio, em denúncia ou não', () => {
  for (const origem of ['Denúncia', 'Solvência']) {
    const r = resolver([
      e(11, 1, 'Denúncia Recebida', '01/02/2026'),
      e(11, 2, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência + Transferban prospectivo', turma: 'Turma 02' }),
      e(11, 3, 'Decisão da Presidência', '15/07/2026', { sancao: 'Transferban' }),
    ].map((x) => ({ ...x, origem })));
    assert.deepEqual(papeis(r), ['primeira:Acórdão - PSO', 'execucao:Decisão da Presidência']);
    assert.equal(r.processos.length, 1, 'não vira processo novo');
    assert.equal(r.processos[0].rotulo, 'Denúncia 001/2026', 'denúncia: o processo começa na Denúncia, sem aviso de auto');
    assert.equal(r.processos[0].denuncia, true);
    assert.deepEqual(itensDe(primeira(r)), ['advertencia:direta:aplicada', 'transfer_ban:condicional:executada']);
    assert.equal(r.decisoes[1].orgao, 'Presidência');
    assert.equal(r.decisoes[1].relatoria.tipo, 'presidencia');
  }
});

test('Decisão da Presidência com sanção nova, sem acórdão antes, é decisão de 1ª instância', () => {
  const r = resolver([e(12, 1, 'Denúncia Recebida', '01/02/2026'), e(12, 2, 'Decisão da Presidência', '15/07/2026', { sancao: 'Advertência' })]);
  assert.deepEqual(papeis(r), ['primeira:Decisão da Presidência']);
  assert.equal(r.processos[0].comSancao, true);
  assert.equal(r.decisoes[0].relatoria.rotulo, 'Sem relatoria – Presidência');
});

test('condicional sem ordem fica em prazo; multa direta fica em vigor', () => {
  const cond = resolver([e(13, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência + Multa Prospectiva R$ 100.000,00' })]);
  assert.deepEqual(itensDe(cond.decisoes[0]), ['advertencia:direta:aplicada', 'multa:condicional:em_prazo:100000']);
  const direta = resolver([e(14, 1, 'Acórdão - PSS', '01/05/2026', { sancao: 'Advertência + Multa R$ 25.000,00' })]);
  assert.deepEqual(itensDe(direta.decisoes[0]), ['advertencia:direta:aplicada', 'multa:direta:aplicada:25000']);
});

test('ordem que cobra uma multa direta executa essa multa, sem criar outra', () => {
  const r = resolver([e(15, 1, 'Acórdão - PSS', '01/05/2026', { sancao: 'Multa R$ 25.000,00' }), e(15, 2, 'Ordem de Cumprimento', '01/07/2026', { arrecadacao: { multa: 25000 } })]);
  assert.deepEqual(Array.from(r.processos[0].itens, (it) => `${it.tipo}:${it.situacao}`), ['multa:executada']);
});

test('ordem sem sanção correspondente não cria sanção nova: vai para os ambíguos', () => {
  const r = resolver([e(16, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência' }), e(16, 2, 'Ordem de Cumprimento', '01/07/2026', { arrecadacao: { parfb: true } })]);
  assert.deepEqual(Array.from(r.processos[0].itens, (it) => `${it.tipo}:${it.situacao}`), ['advertencia:aplicada']);
  assert.deepEqual(Array.from(r.ambiguos, (a) => a.motivo), ['Exclusão do PARF-B: a execução não tem sanção correspondente na decisão de 1ª instância']);
});

test('ordem ainda aguardando a etapa anterior não executa nada', () => {
  const r = resolver([e(17, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Transferban prospectivo' }), e(17, 2, 'Ordem de Cumprimento', '', { statusEtapa: 'Aguardando etapa anterior', arrecadacao: { transferban: true } })]);
  assert.deepEqual(itensDe(r.decisoes[0]), ['transfer_ban:condicional:em_prazo']);
  assert.deepEqual(j(r.ambiguos), []);
});

test('Multa Pecuniária sem valor: vale o valor da Ordem de Cumprimento do processo; sem ela, vai para os ambíguos', () => {
  const comOrdem = resolver([
    e(18, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência + Transferban Prospectivo + Multa Pecuniária' }),
    e(18, 2, 'Ordem de Cumprimento', '01/07/2026', { arrecadacao: { multa: 100000 } }),
  ]);
  const acordao = primeira(comOrdem);
  assert.deepEqual(itensDe(acordao), ['advertencia:direta:aplicada', 'transfer_ban:condicional:em_prazo', 'multa:direta:executada:100000'], 'a ordem cobra a multa: executada');
  assert.match(acordao.notas.join(' '), /Ordem de Cumprimento/);
  assert.deepEqual(j(comOrdem.ambiguos), []);
  const semOrdem = resolver([e(19, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência + Multa Pecuniária' })]);
  assert.deepEqual(Array.from(semOrdem.ambiguos, (a) => a.motivo), ['Multa sem valor, e o processo não tem Ordem de Cumprimento com valor']);
  assert.equal(semOrdem.processos[0].comSancao, true, 'a advertência continua valendo');
});

test('cumprimento: a Decisão da Presidência depois da Certificação deixa a condicional sem efeito', () => {
  const so = resolver([e(20, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência + Transferban prospectivo' }), e(20, 2, 'Certificação de Cumprimento', '01/06/2026')]);
  assert.deepEqual(itensDe(primeira(so)), ['advertencia:direta:aplicada', 'transfer_ban:condicional:em_prazo'], 'só a certificação: continua em prazo');
  assert.match(primeira(so).notas.join(' '), /falta a Decisão da Presidência/);
  const r = resolver([
    e(20, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência + Transferban prospectivo' }),
    e(20, 2, 'Certificação de Cumprimento', '01/06/2026'),
    e(20, 3, 'Decisão da Presidência', '05/06/2026'),
  ]);
  assert.deepEqual(papeis(r), ['primeira:Acórdão - PSO', 'cumprimento:Decisão da Presidência']);
  assert.deepEqual(itensDe(primeira(r)), ['advertencia:direta:aplicada', 'transfer_ban:condicional:sem_efeito']);
  assert.equal(primeira(r).itens[1].motivo, 'cumprimento');
  assert.equal(r.processos[0].comSancao, true, 'a decisão aplicou sanção; o processo continua contando');
});

test('recurso: afasta, mantém ou reforma a sanção da 1ª instância, sem criar processo novo', () => {
  const afasta = resolver([
    e(21, 1, 'Auto de Infração - PSS', '01/03/2026'),
    e(21, 2, 'Acórdão - PSS', '01/04/2026', { sancao: 'Advertência', turma: 'Turma 01' }),
    e(21, 3, 'Admissão de Recurso', '10/04/2026'),
    e(21, 4, 'Plenário', '01/08/2026', { sancao: 'Sem sanção' }),
  ]);
  assert.deepEqual(papeis(afasta), ['primeira:Acórdão - PSS', 'recurso:Plenário']);
  assert.deepEqual(itensDe(primeira(afasta)), ['advertencia:direta:sem_efeito']);
  assert.equal(afasta.decisoes[1].efeito, 'reformada: advertência afastada');
  assert.equal(afasta.decisoes[1].resultadoRecurso, 'reformada');
  assert.equal(primeira(afasta).alteradaEmRecurso, true);
  assert.equal(afasta.decisoes[1].alvo, primeira(afasta));
  assert.equal(afasta.processos[0].comSancao, false);
  assert.equal(afasta.decisoes[1].orgao, 'Plenário');

  const mantem = resolver([e(22, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência' }), e(22, 2, 'Pedido de Reconsideração', '01/06/2026', { sancao: 'Recurso desprovido' })]);
  assert.equal(mantem.decisoes[1].efeito, 'advertência mantida');
  assert.equal(primeira(mantem).mantidaEmRecurso, true);
  assert.equal(mantem.decisoes[1].orgao, 'Turma não informada', 'reconsideração é da turma, não do Plenário');
  assert.deepEqual(itensDe(primeira(mantem)), ['advertencia:direta:aplicada']);

  const reforma = resolver([e(23, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência + Multa R$ 10.000,00' }), e(23, 2, 'Plenário', '01/06/2026', { sancao: 'Advertência' })]);
  assert.equal(reforma.decisoes[1].efeito, 'reformada em parte: multa afastada; advertência mantida');
  assert.deepEqual(Array.from(reforma.decisoes[1].itensDepois, (it) => `${it.tipo}:${it.situacao}`), ['advertencia:aplicada', 'multa:sem_efeito'], 'sanções como ficaram depois do recurso');
  assert.deepEqual(itensDe(primeira(reforma)), ['advertencia:direta:aplicada', 'multa:direta:sem_efeito:10000']);
  assert.equal(reforma.processos.filter((p) => p.comSancao).length, 1);
});

test('recurso em andamento: vale a 1ª instância, com o selo', () => {
  const r = resolver([e(22, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência' }), e(22, 2, 'Plenário', '01/08/2026', { statusEtapa: 'Pendente ANRESF', sancao: 'Sem sanção' })]);
  const acordao = primeira(r);
  assert.equal(r.processos[0].vigente, acordao);
  assert.equal(acordao.recursoEmAndamento, true);
  assert.deepEqual(itensDe(acordao), ['advertencia:direta:aplicada']);
  assert.equal(r.decisoes[1].finalizada, false);
});

test('decisão não finalizada é prevista: não conta', () => {
  const r = resolver([e(23, 1, 'Auto de Infração - PSO', '01/03/2026', { sancao: 'Advertência' }), e(23, 2, 'Acórdão - PSO', '', { statusEtapa: 'Pendente ANRESF', sancao: 'Advertência' })]);
  assert.equal(r.processos[0].comSancao, false);
  assert.equal(r.decisoes[0].itens[0].situacao, null);
});

test('Decisão de Indeferimento sem texto: desfecho indeferimento', () => {
  const r = resolver([e(24, 1, 'Denúncia Recebida', '01/02/2026'), e(24, 2, 'Decisão de Indeferimento', '01/03/2026')]);
  assert.equal(r.decisoes[0].desfecho, 'indeferimento');
  assert.equal(r.decisoes[0].papel, 'primeira');
  assert.equal(r.processos[0].comSancao, false);
});

// ---------- vários processos no mesmo caso ----------

// Estrutura igual à do caso que motivou o modelo (dados inventados): três
// autos, um deles num ramo aberto a partir do acórdão PSO.
const tresAutos = () => {
  const linhas = [
    e(70, 1, 'Auto de Infração - PSS', '01/05/2026', { id: '002/2026' }),
    e(70, 2, 'Acórdão - PSS', '29/05/2026', { id: '002/2026', turma: 'Turma 01', sancao: 'Advertência' }),
    e(70, 3, 'Auto de Infração - PSO', '01/05/2026', { id: '017/2026' }),
    e(70, 4, 'Parecer Técnico Conclusivo', '20/05/2026', { id: '002/2026' }),
    e(70, 5, 'Acórdão - PSO', '15/06/2026', { id: '017/2026', turma: 'Turma 02', sancao: 'Advertência + Exclusão do PARF-B' }),
  ];
  const origem = linhas[4].etapa_banco_id;
  linhas.push(
    e(70, 1, 'Auto de Infração', '01/09/2026', { id: '069/2026', ramo: 'R1', ramo_origem_id: origem }),
    e(70, 2, 'Parecer Técnico Conclusivo', '01/10/2026', { id: '090/2026', ramo: 'R1' }),
    e(70, 3, 'Despacho de Distribuição', '10/10/2026', { id: '080/2026', ramo: 'R1' }),
    e(70, 4, 'Despacho do Relator', '12/10/2026', { id: '080/2026', ramo: 'R1', responsavel: 'Vantuil Gonçalves' }),
    e(70, 5, 'Acórdão - PSO', '16/11/2026', { id: '096/2026', ramo: 'R1', turma: 'Turma 02', sancao: 'Advertência Pública + Retenção de receitas prospectiva + Transferban prospectivo' }),
  );
  return linhas;
};

test('caso com três autos: três processos, cada um com a sua decisão, órgão e relator', () => {
  const r = resolver(tresAutos());
  assert.equal(r.processos.length, 3);
  assert.deepEqual(Array.from(r.processos, (p) => p.rotulo), ['Auto PSS 002/2026', 'Auto PSO 017/2026', 'Auto de Infração 069/2026']);
  assert.deepEqual(Array.from(r.processos, (p) => p.vigente && p.vigente.row.id), ['002/2026', '017/2026', '096/2026']);
  assert.deepEqual(Array.from(r.decisoes, (d) => `${d.orgao} | ${d.relatoria.rotulo}`), [
    '1ª Turma | Sem relatoria – PSS sumário',
    '2ª Turma | Relator não registrado',
    '2ª Turma | Vantuil Gonçalves Junior',
  ]);
  assert.equal(r.decisoes[1].relatoria.alerta, true, 'PSO sem despacho do relator: alerta');
  assert.equal(r.processos.filter((p) => p.comSancao).length, 3);
  assert.deepEqual(Array.from(r.processos[1].itens, (it) => it.tipo), ['advertencia', 'exclusao_parfb'], 'a exclusão do PARF-B do acórdão 017 conta');
  assert.deepEqual(Array.from(r.processos[2].itens, (it) => `${it.tipo}:${it.situacao}`), ['advertencia:aplicada', 'transfer_ban:em_prazo', 'retencao_receitas:em_prazo']);
  assert.ok(r.processos[2].rows.some((x) => x.etapa === 'Despacho do Relator'), 'o despacho do ramo fica no processo do ramo');
  assert.ok(!r.processos[0].rows.some((x) => x.etapa === 'Despacho do Relator'), 'e não no PSS');
  assert.deepEqual(j(r.atribuicao), []);
  const m = c.sxMontar([casoDe(tresAutos())]);
  assert.equal(m.totalAntes, 2, 'a regra antiga juntava por sufixo: 2');
  assert.equal(m.totalDepois, 3);
  assert.deepEqual(Array.from(m.comparacao, (x) => x.caso), ['70']);
});

test('ambiguidade: acórdão com dois autos abertos que servem vai para o relatório', () => {
  const r = resolver([
    e(71, 1, 'Auto de Infração - PSO', '01/03/2026', { id: '001/2026' }),
    e(71, 2, 'Auto de Infração', '02/03/2026', { id: '002/2026' }),
    e(71, 3, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência' }),
  ]);
  assert.equal(r.processos.length, 2);
  assert.equal(r.atribuicao.length, 1);
  assert.match(r.atribuicao[0].motivo, /2 autos abertos/);
  assert.equal(r.processos[1].vigente.row.etapa, 'Acórdão - PSO', 'liga ao último');
});

test('acórdão PSS não casa com auto PSO: fica com o PSS anterior aberto', () => {
  const r = resolver([
    e(72, 1, 'Auto de Infração - PSS', '01/03/2026', { id: '001/2026' }),
    e(72, 2, 'Auto de Infração - PSO', '02/03/2026', { id: '002/2026' }),
    e(72, 3, 'Acórdão - PSS', '01/04/2026', { sancao: 'Advertência' }),
    e(72, 4, 'Acórdão - PSO', '01/05/2026', { sancao: 'Multa R$ 10.000,00' }),
  ]);
  assert.deepEqual(Array.from(r.processos, (p) => `${p.rotulo}:${p.vigente.row.etapa}`), ['Auto PSS 001/2026:Acórdão - PSS', 'Auto PSO 002/2026:Acórdão - PSO']);
  assert.deepEqual(j(r.atribuicao), []);
});

// ---------- relatoria e turma ----------

test('relatoria: relator, PSS sumário, Presidência, aguardando distribuição e relator não registrado', () => {
  const rel = (rows) => resolver(rows).processos[0].relatoria;
  const comRelator = rel([e(30, 1, 'Despacho de Distribuição', '01/03/2026'), e(30, 2, 'Despacho do Relator', '02/03/2026', { responsavel: 'Jose Fausto' }), e(30, 3, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência' })]);
  assert.deepEqual([comRelator.tipo, comRelator.nome], ['relator', 'José Fausto Moreira Filho']);
  assert.equal(rel([e(31, 1, 'Auto de Infração - PSS', '01/03/2026'), e(31, 2, 'Acórdão - PSS', '01/04/2026', { sancao: 'Advertência' })]).rotulo, 'Sem relatoria – PSS sumário');
  assert.equal(rel([e(32, 1, 'Decisão da Presidência', '01/04/2026', { sancao: 'Advertência' })]).rotulo, 'Sem relatoria – Presidência');
  assert.equal(rel([e(33, 1, 'Auto de Infração - PSO', '01/04/2026')]).rotulo, 'Aguardando distribuição');
  const semNome = rel([e(34, 1, 'Despacho do Relator', '02/03/2026'), e(34, 2, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência' })]);
  assert.deepEqual([semNome.tipo, semNome.alerta], ['nao_registrado', true]);
  const semDespacho = rel([e(35, 1, 'Auto de Infração - PSO', '02/03/2026'), e(35, 2, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência' })]);
  assert.deepEqual([semDespacho.tipo, semDespacho.rotulo, semDespacho.alerta], ['nao_registrado', 'Relator não registrado', true]);
  const plenario = resolver([
    e(36, 1, 'Despacho do Relator', '02/03/2026', { responsavel: 'Cesar Grafietti' }),
    e(36, 2, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência', turma: 'Turma 01' }),
    e(36, 3, 'Despacho do Relator - Recurso', '01/05/2026', { responsavel: 'Igor Mauler' }),
    e(36, 4, 'Plenário', '01/06/2026', { sancao: 'Recurso desprovido' }),
  ]);
  assert.deepEqual(Array.from(plenario.decisoes, (d) => d.relatoria.rotulo), ['Cesar Grafietti', 'Igor Mauler Santiago'], 'o Plenário tem o relator do rito recursal');
});

test('turma: a da etapa, normalizada; sem ela, a do relator', () => {
  assert.equal(c.sxTurmaNormal('Turma 01'), '1ª Turma');
  assert.equal(c.sxTurmaNormal('2ª Turma'), '2ª Turma');
  assert.equal(c.sxTurmaNormal('Segunda Turma'), '2ª Turma');
  assert.equal(c.sxTurmaDoRelator('Cesar'), '1ª Turma');
  assert.equal(c.sxTurmaDoRelator('Igor Mauler'), '2ª Turma');
  assert.equal(c.sxTurmaDoRelator('Pedro Henrique Martins de Araujo Filho'), '2ª Turma');
  assert.equal(c.sxTurmaDoRelator('Pedro'), '2ª Turma');
  assert.equal(c.sxTurmaDoRelator('Fulano de Tal'), '');
  const semTurma = resolver([e(40, 1, 'Despacho do Relator', '02/03/2026', { responsavel: 'Vantuil Gonçalves Junior' }), e(40, 2, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência' })]);
  assert.equal(semTurma.decisoes[0].orgao, '2ª Turma');
  const comTurma = resolver([e(41, 1, 'Despacho do Relator', '02/03/2026', { responsavel: 'Vantuil Gonçalves Junior' }), e(41, 2, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência', turma: 'Turma 01' })]);
  assert.equal(comTurma.decisoes[0].orgao, '1ª Turma', 'a turma lançada na etapa vale sobre a do relator');
  assert.equal(c.sxIdCurto({ etapa: 'Acórdão - PSO', id: '090/2026' }), 'Ac. 090');
  assert.equal(c.sxIdCurto({ etapa: 'Decisão da Presidência', id: '012/2026' }), 'Dec. Pres. 012');
});

// ---------- gravação e conferência ----------

test('leitura gravada vale enquanto o texto for o mesmo', () => {
  const linha = e(50, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência Pública' });
  const fonte = c.sxFonte(linha);
  const gravada = { ...linha, sancoes: [{ tipo: 'advertencia', modalidade: 'direta', valor: null, prazo: null, situacao: 'aplicada' }], desfecho: null, sancoesFonte: fonte };
  assert.equal(c.sxLerEtapa(gravada).origem, 'gravado');
  assert.equal(c.sxLerEtapa({ ...gravada, sancoes: [{ ...gravada.sancoes[0], situacao: 'cumprida' }] }).origem, 'gravado', 'situação gravada antes da mudança continua aceita');
  assert.equal(c.sxLerEtapa({ ...gravada, sancao: 'Advertência + Multa R$ 10.000,00' }).origem, 'texto', 'texto mudou: lê de novo');
  assert.equal(c.sxLerEtapa({ ...gravada, sancoes: [{ tipo: 'suspensao', modalidade: 'direta' }] }).origem, 'texto', 'gravação com tipo fora da lista não vale');
});

test('conferência: antes e depois caso a caso, e a gravação deixa de fora os ambíguos', () => {
  const casos = [
    [e(60, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência + Transferban prospectivo' })],
    [e(61, 1, 'Acórdão - PSS', '01/04/2026', { sancao: 'Arquivado' })],
    [e(62, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência + Multa Pecuniária' })],
    [e(63, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Suspensão do clube' })],
  ].map(casoDe);
  const m = c.sxMontar(casos);
  assert.equal(m.totalAntes, 3);
  assert.equal(m.totalDepois, 2);
  assert.deepEqual(Array.from(m.comparacao, (x) => `${x.caso}:${x.antes.length}->${x.depois.length}`), ['63:1->0'], 'texto não reconhecido aparece na comparação');
  assert.deepEqual(Array.from(m.ambiguos, (a) => a.decisao.caso).sort(), ['62', '63']);
  const gravar = c.sxParaGravar(m);
  assert.deepEqual(Array.from(gravar, (g) => Array.from(g.sancoes, (s) => s.tipo).join(',') || g.desfecho), ['advertencia,transfer_ban', 'arquivamento']);
  gravar.forEach((g) => { assert.equal(typeof g.sancoes_fonte, 'string'); g.sancoes.forEach((s) => assert.deepEqual(Array.from(Object.keys(s)), ['tipo', 'modalidade', 'valor', 'prazo', 'situacao'])); });
});

// Os textos de sanção que existiam no sistema em 24/11/2026 (sem casos nem
// clubes): todos têm leitura, e só a "Multa Pecuniária" depende da Ordem de
// Cumprimento para ter valor.
test('textos reais do sistema: todos com leitura', () => {
  const textos = {
    Advertência: 'advertencia:direta',
    Arquivado: 'desfecho:arquivamento',
    'Transferban prospectivo': 'transfer_ban:condicional',
    Arquivamento: 'desfecho:arquivamento',
    'Advertência Pública': 'advertencia:direta',
    'Advertência + Multa prospectiva R$100.000,00': 'advertencia:direta,multa:condicional:100000',
    'Advertência + Exclusão PARF-B prospectivo': 'advertencia:direta,exclusao_parfb:condicional',
    'Advertência + Multa prospectiva R$100.000,00 + Transferban prospectivo': 'advertencia:direta,multa:condicional:100000,transfer_ban:condicional',
    'Advertência + Transferban prospectivo': 'advertencia:direta,transfer_ban:condicional',
    'Advertência + Transferban Prospectivo + Exclusão do PARF-B Prospectivo': 'advertencia:direta,transfer_ban:condicional,exclusao_parfb:condicional',
    Indeferido: 'desfecho:indeferimento',
    'Advertência + Exclusão PARF-B': 'advertencia:direta,exclusao_parfb:direta',
    'Advertência Pública + Exclusão PARF-B prospectivo': 'advertencia:direta,exclusao_parfb:condicional',
    Transferban: 'transfer_ban:direta',
    'Advertência Pública + Transferban Prospectivo': 'advertencia:direta,transfer_ban:condicional',
    'Advertência + Transferban Prospectivo + Multa Pecuniária': 'advertencia:direta,transfer_ban:condicional,multa:direta',
    'Advertência + Transferban Prospectivo': 'advertencia:direta,transfer_ban:condicional',
    'Advertência Pública; Exclusão PARF-B Prospectivo': 'advertencia:direta,exclusao_parfb:condicional',
    'Multa 50.000,00': 'multa:direta:50000',
    'Sem sanção': 'desfecho:sem_sancao',
  };
  Object.entries(textos).forEach(([texto, esperado]) => {
    const r = c.sxLerTexto(texto);
    const lido = r.itens.length ? Array.from(r.itens, (i) => `${i.tipo}:${i.modalidade}${i.valor ? `:${i.valor}` : ''}`).join(',') : `desfecho:${r.desfecho}`;
    assert.equal(lido, esperado, texto);
    assert.deepEqual(Array.from(r.naoReconhecido), [], texto);
  });
});

test('árvore do caso: processo, decisão de 1ª instância e o que a altera', () => {
  const r = resolver([
    e(80, 1, 'Auto de Infração - PSO', '01/03/2026', { id: '010/2026' }),
    e(80, 2, 'Despacho do Relator', '05/03/2026', { responsavel: 'Igor Mauler' }),
    e(80, 3, 'Acórdão - PSO', '10/04/2026', { id: '020/2026', sancao: 'Advertência + Transferban prospectivo', turma: 'Turma 02' }),
    e(80, 4, 'Ordem de Cumprimento', '20/06/2026', { id: '004/2026', arrecadacao: { transferban: true } }),
  ]);
  assert.deepEqual(Array.from(c.sxArvore(r), (l) => `${l.nivel}|${l.texto}`), [
    '0|Auto PSO 010/2026: com sanção',
    '1|1ª instância: Acórdão - PSO Ac. 020 de 10/04/2026 · 2ª Turma · Igor Mauler Santiago · Advertência: em vigor; Transfer ban condicional: executada em 20/06/2026',
    '2|Execução: Ordem de Cumprimento OC 004 de 20/06/2026 · executa transfer ban',
  ]);
});

test('Plenário: relator do despacho depois da decisão recorrida, data própria e selo na 1ª instância', () => {
  const r = resolver([
    e(90, 1, 'Auto de Infração - PSO', '01/03/2026', { id: '030/2026' }),
    e(90, 2, 'Despacho do Relator', '05/03/2026', { responsavel: 'Igor Mauler' }),
    e(90, 3, 'Acórdão - PSO', '02/10/2026', { id: '052/2026', turma: 'Turma 02', sancao: 'Advertência' }),
    e(90, 4, 'Recurso Ordinário', '10/10/2026'),
    e(90, 5, 'Despacho do Relator', '20/10/2026', { responsavel: 'Cesar Grafietti' }),
    e(90, 6, 'Plenário', '11/11/2026', { id: '001/2026', sancao: 'Recurso desprovido' }),
  ]);
  const [ac, plen] = r.decisoes;
  assert.deepEqual([ac.relatoria.rotulo, plen.relatoria.rotulo], ['Igor Mauler Santiago', 'Cesar Grafietti'], 'cada decisão com o seu relator');
  assert.deepEqual([plen.orgao, plen.data, plen.efeito, plen.alvo === ac], ['Plenário', '11/11/2026', 'advertência mantida', true]);
  assert.deepEqual(Array.from(plen.itensDepois, (it) => `${it.tipo}:${it.situacao}`), ['advertencia:aplicada']);
  assert.equal(ac.mantidaEmRecurso, true);
  assert.equal(r.processos[0].emRecurso, false);
  assert.equal(r.processos.filter((p) => p.comSancao).length, 1, 'recurso não cria sanção nova');
  assert.deepEqual(j(r.ambiguos), [], 'resultado do recurso lido: nada a conferir');
});

test('em recurso: Recurso Ordinário sem julgamento ainda', () => {
  const r = resolver([
    e(91, 1, 'Auto de Infração - PSS', '01/03/2026'),
    e(91, 2, 'Acórdão - PSS', '02/04/2026', { sancao: 'Advertência' }),
    e(91, 3, 'Recurso Ordinário', '10/04/2026', { statusEtapa: 'Pendente ANRESF' }),
  ]);
  assert.equal(r.processos[0].emRecurso, true);
  assert.equal(r.decisoes[0].emRecurso, true);
  assert.equal(r.decisoes[0].mantidaEmRecurso, false);
  const julgado = resolver([
    e(92, 1, 'Acórdão - PSS', '02/04/2026', { sancao: 'Advertência' }),
    e(92, 2, 'Recurso Ordinário', '10/04/2026'),
    e(92, 3, 'Plenário', '10/06/2026', { sancao: 'Negado provimento' }),
  ]);
  assert.equal(julgado.processos[0].emRecurso, false);
});

test('recurso reformado em parte pela redução da multa', () => {
  const r = resolver([e(93, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência + Multa R$ 100.000,00' }), e(93, 2, 'Plenário', '01/06/2026', { sancao: 'Advertência + Multa R$ 50.000,00' })]);
  assert.equal(r.decisoes[1].resultadoRecurso, 'reformada_parte');
  assert.equal(r.decisoes[1].efeito, 'reformada em parte: multa alterada; advertência mantida');
  assert.deepEqual(itensDe(primeira(r)), ['advertencia:direta:aplicada', 'multa:direta:aplicada:50000']);
});

test('reclassificação: Decisão da Presidência "Alteração de PSS para PSO" liga o acórdão PSO ao auto PSS, sem ambiguidade', () => {
  const r = resolver([
    e(94, 1, 'Auto de Infração - PSS', '02/06/2026', { id: '018/2026', sancao: 'Advertência' }),
    e(94, 2, 'Decisão da Presidência', '15/07/2026', { sancao: 'Alteração de PSS para PSO' }),
    e(94, 3, 'Despacho do Relator', '12/08/2026', { responsavel: 'Pedro Henrique' }),
    e(94, 4, 'Acórdão - PSO', '21/08/2026', { turma: 'Turma 02', sancao: 'Advertência' }),
  ]);
  assert.equal(r.processos.length, 1);
  assert.equal(r.processos[0].rotulo, 'Auto PSS 018/2026 (reclassificado para PSO)');
  assert.deepEqual(j(r.atribuicao), []);
  assert.deepEqual(Array.from(r.decisoes, (d) => d.papel), ['primeira'], 'a decisão da Presidência não é decisão sobre a sanção');
  assert.equal(r.decisoes[0].relatoria.rotulo, 'Pedro Henrique Martins de Araújo Filho');
});

test('Pedido de Reconsideração em PSS sumário: sem relatoria, sem alerta', () => {
  const r = resolver([e(97, 1, 'Auto de Infração - PSS', '01/05/2026'), e(97, 2, 'Acórdão - PSS', '29/05/2026', { sancao: 'Advertência', turma: 'Turma 01' }), e(97, 3, 'Pedido de Reconsideração', '13/07/2026', { turma: 'Turma 01', sancao: 'Pedido indeferido' })]);
  assert.deepEqual([r.decisoes[1].orgao, r.decisoes[1].relatoria.rotulo, r.decisoes[1].relatoria.alerta, r.decisoes[1].efeito], ['1ª Turma', 'Sem relatoria – PSS sumário', false, 'advertência mantida']);
});
