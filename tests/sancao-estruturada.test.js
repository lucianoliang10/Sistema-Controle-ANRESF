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

test('condicional executada pela Ordem de Cumprimento, com o valor da ordem', () => {
  const r = resolver([
    e(10, 1, 'Auto de Infração - PSO', '01/03/2026', { sancao: 'Advertência + Multa prospectiva + Transferban prospectivo' }),
    e(10, 2, 'Acórdão - PSO', '10/04/2026', { sancao: 'Advertência + Multa prospectiva R$50.000,00 + Transferban prospectivo', turma: 'Turma 01' }),
    e(10, 3, 'Ordem de Cumprimento', '20/06/2026', { arrecadacao: { multa: 50000, multaPaga: 0, transferban: true } }),
  ]);
  const acordao = r.decisoes.find((d) => d.tipo === 'decisao');
  assert.deepEqual(itensDe(acordao), ['advertencia:direta:aplicada', 'multa:condicional:executada:50000', 'transfer_ban:condicional:executada']);
  assert.equal(acordao.itens[1].valorExecutado, 50000);
  assert.equal(acordao.itens[1].executadaEm, '20/06/2026');
  const p = r.processos[0];
  assert.equal(p.comSancao, true);
  assert.deepEqual(Array.from(p.itens, (it) => `${it.tipo}:${it.situacao}`), ['advertencia:aplicada', 'multa:executada', 'transfer_ban:executada']);
  assert.deepEqual(j(r.ambiguos), []);
});

test('em denúncia, a Decisão da Presidência com Transferban executa o bloqueio condicional', () => {
  const r = resolver([
    e(11, 1, 'Denúncia Recebida', '01/02/2026', { origem: 'Denúncia' }),
    e(11, 2, 'Acórdão - PSO', '01/05/2026', { origem: 'Denúncia', sancao: 'Advertência + Transferban prospectivo', turma: 'Turma 02' }),
    e(11, 3, 'Decisão da Presidência', '15/07/2026', { origem: 'Denúncia', sancao: 'Transferban' }),
  ].map((x) => ({ ...x, origem: 'Denúncia' })));
  const acordao = r.decisoes.find((d) => d.row.etapa.startsWith('Acórdão'));
  const pres = r.decisoes.find((d) => d.row.etapa.startsWith('Decisão'));
  assert.equal(pres.executora, true);
  assert.equal(acordao.vigente, true);
  assert.deepEqual(itensDe(acordao), ['advertencia:direta:aplicada', 'transfer_ban:condicional:executada']);
  assert.equal(r.processos.filter((p) => p.comSancao).length, r.processos.filter((p) => p.antigo.situacao === 'aplicada').length, 'mesma contagem do painel antigo');
});

test('a mesma Decisão da Presidência fora de denúncia é decisão comum, em vigor', () => {
  const r = resolver([e(12, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Transferban prospectivo' }), e(12, 2, 'Decisão da Presidência', '15/07/2026', { sancao: 'Transferban' })]);
  assert.equal(r.decisoes.some((d) => d.executora), false);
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
  assert.deepEqual(Array.from(r.processos[0].avulsas), [], 'a medida da ordem não conta de novo');
});

test('ordem sem condicional correspondente conta sozinha como executada', () => {
  const r = resolver([e(16, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência' }), e(16, 2, 'Ordem de Cumprimento', '01/07/2026', { arrecadacao: { parfb: true } })]);
  assert.deepEqual(Array.from(r.processos[0].itens, (it) => `${it.tipo}:${it.situacao}`), ['advertencia:aplicada', 'exclusao_parfb:executada']);
});

test('ordem ainda aguardando a etapa anterior não executa nada', () => {
  const r = resolver([e(17, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Transferban prospectivo' }), e(17, 2, 'Ordem de Cumprimento', '', { statusEtapa: 'Aguardando etapa anterior', arrecadacao: { transferban: true } })]);
  assert.deepEqual(itensDe(r.decisoes[0]), ['transfer_ban:condicional:em_prazo']);
});

test('Multa Pecuniária sem valor: vale o valor da Ordem de Cumprimento; sem ela, vai para os ambíguos', () => {
  const comOrdem = resolver([
    e(18, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência + Transferban Prospectivo + Multa Pecuniária' }),
    e(18, 2, 'Ordem de Cumprimento', '01/07/2026', { arrecadacao: { multa: 100000 } }),
  ]);
  const acordao = comOrdem.decisoes[0];
  assert.deepEqual(itensDe(acordao), ['advertencia:direta:aplicada', 'transfer_ban:condicional:em_prazo', 'multa:direta:executada:100000'], 'a ordem cobra a multa: executada');
  assert.match(acordao.notas.join(' '), /Ordem de Cumprimento/);
  assert.deepEqual(j(comOrdem.ambiguos), []);
  const semOrdem = resolver([e(19, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência + Multa Pecuniária' })]);
  assert.deepEqual(Array.from(semOrdem.ambiguos, (a) => a.motivo), ['Multa sem valor, e o caso não tem Ordem de Cumprimento com valor']);
  assert.equal(semOrdem.processos[0].comSancao, true, 'a advertência continua valendo');
});

test('Certificação de Cumprimento: a condicional em prazo foi cumprida', () => {
  const r = resolver([e(20, 1, 'Acórdão - PSO', '01/05/2026', { sancao: 'Advertência + Transferban prospectivo' }), e(20, 2, 'Certificação de Cumprimento', '01/06/2026')]);
  assert.deepEqual(itensDe(r.decisoes[0]), ['advertencia:direta:aplicada', 'transfer_ban:condicional:cumprida']);
  assert.equal(r.processos[0].comSancao, true, 'a decisão aplicou sanção; o processo continua contando');
});

test('Plenário finalizado substitui o acórdão: as sanções do acórdão ficam sem efeito', () => {
  const r = resolver([
    e(21, 1, 'Acórdão - PSS', '01/04/2026', { sancao: 'Advertência', turma: 'Turma 01' }),
    e(21, 2, 'Admissão de Recurso', '10/04/2026'),
    e(21, 3, 'Plenário', '01/08/2026', { sancao: 'Sem sanção' }),
  ]);
  const [acordao, plenario] = r.decisoes;
  assert.deepEqual(itensDe(acordao), ['advertencia:direta:sem_efeito']);
  assert.equal(acordao.substituida, true);
  assert.equal(plenario.vigente, true);
  assert.equal(plenario.desfecho, 'sem_sancao');
  assert.equal(r.processos[0].comSancao, false);
  assert.equal(r.processos[0].antigo.situacao, 'sem-sancao-final', 'igual ao painel antigo');
});

test('recurso em andamento: vale o acórdão, com o aviso', () => {
  const r = resolver([e(22, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência' }), e(22, 2, 'Plenário', '01/08/2026', { statusEtapa: 'Pendente ANRESF', sancao: 'Sem sanção' })]);
  const acordao = r.decisoes[0];
  assert.equal(acordao.vigente, true);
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
  assert.equal(r.processos[0].comSancao, false);
});

// ---------- relatoria e turma ----------

test('relatoria: relator, PSS sumário, Presidência, aguardando distribuição e falta de cadastro', () => {
  const rel = (rows) => resolver(rows).processos[0].relatoria;
  const comRelator = rel([e(30, 1, 'Despacho de Distribuição', '01/03/2026'), e(30, 2, 'Despacho do Relator', '02/03/2026', { responsavel: 'Jose Fausto' }), e(30, 3, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência' })]);
  assert.deepEqual([comRelator.tipo, comRelator.nome], ['relator', 'José Fausto Moreira Filho']);
  assert.equal(rel([e(31, 1, 'Auto de Infração - PSS', '01/03/2026'), e(31, 2, 'Acórdão - PSS', '01/04/2026', { sancao: 'Advertência' })]).rotulo, 'Sem relatoria – PSS sumário');
  assert.equal(rel([e(32, 1, 'Decisão da Presidência', '01/04/2026', { sancao: 'Advertência' })]).rotulo, 'Sem relatoria – Presidência');
  assert.equal(rel([e(33, 1, 'Auto de Infração - PSO', '01/04/2026')]).rotulo, 'Aguardando distribuição');
  const semCadastro = rel([e(34, 1, 'Despacho do Relator', '02/03/2026'), e(34, 2, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência' })]);
  assert.deepEqual([semCadastro.tipo, semCadastro.alerta], ['sem_cadastro', true], 'alerta só quando há despacho sem nome');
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
  assert.equal(c.sxLerEtapa({ ...gravada, sancao: 'Advertência + Multa R$ 10.000,00' }).origem, 'texto', 'texto mudou: lê de novo');
  assert.equal(c.sxLerEtapa({ ...gravada, sancoes: [{ tipo: 'suspensao', modalidade: 'direta' }] }).origem, 'texto', 'gravação com tipo fora da lista não vale');
});

test('conferência: processos com sanção batem com o painel antigo, e a gravação deixa de fora os ambíguos', () => {
  const casos = [
    [e(60, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência + Transferban prospectivo' })],
    [e(61, 1, 'Acórdão - PSS', '01/04/2026', { sancao: 'Arquivado' })],
    [e(62, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Advertência + Multa Pecuniária' })],
    [e(63, 1, 'Acórdão - PSO', '01/04/2026', { sancao: 'Suspensão do clube' })],
  ].map(casoDe);
  const m = c.sxMontar(casos);
  assert.equal(m.processos.filter((p) => p.antigo.situacao === 'aplicada').length, 3);
  assert.equal(m.processos.filter((p) => p.comSancao).length, 2);
  assert.deepEqual(Array.from(m.divergentes, (p) => p.caso), ['63'], 'texto não reconhecido aparece como divergência');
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
