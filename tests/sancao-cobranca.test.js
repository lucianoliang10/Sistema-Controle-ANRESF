const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Cobrança e prazos das sanções: notificação, prazo (RI, art. 34, § 2º),
// vencimento, status, pagamentos e suspensão por recurso. Clubes, valores e
// datas são inventados; "hoje" é fixo.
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

let banco = 1;
const e = (caso, ordem, nome, data, extra = {}) => ({
  etapa_banco_id: banco++, casoRaiz: String(caso), clube: `Clube ${caso}`, serie: 'A', origem: 'Solvência',
  etapa: nome, ordem, statusEtapa: 'Finalizado', dataEnvio: data, enviadaEm: data, prazoFinal: '', sancao: null, turma: 'Turma 02', responsavel: null, id: `${String(ordem).padStart(3, '0')}/2026`, ...extra,
});
const casoDe = (rows) => ({ caso: rows[0].casoRaiz, rows, clube: rows[0].clube, serie: rows[0].serie, origem: rows[0].origem });
const itens = (rows, manuais = new Map()) => c.cbMontar(c.sxMontar([casoDe(rows)]), manuais, HOJE);
const resumo = (x) => `${x.tipo}:${x.status}:${x.vencimento.data || '-'}`;

test('prazo: dias úteis a partir do dia seguinte, pulando fim de semana e feriado', () => {
  assert.equal(c.cbCalcularVencimento('2026-10-28', 10, 'uteis'), '2026-11-12', 'Finados (02/11) não conta');
  assert.equal(c.cbCalcularVencimento('2026-11-16', 10, 'uteis'), '2026-12-01', 'Consciência Negra (20/11) não conta');
  assert.equal(c.cbCalcularVencimento('2026-11-13', 5, 'corridos'), '2026-11-23', 'corridos: começa na segunda (16/11), termina 20/11, feriado: passa para 23/11');
  assert.equal(c.cbCalcularVencimento('2026-01-15', 1, 'meses'), '2026-02-16', '15/02 é domingo: passa para segunda (Carnaval é ponto facultativo, não feriado)');
});

test('prazo do texto: com e sem contagem', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(c.cbLerPrazo('45 dias corridos'))), { dias: 45, contagem: 'corridos', explicito: true });
  assert.deepEqual(JSON.parse(JSON.stringify(c.cbLerPrazo('30 dias'))), { dias: 30, contagem: 'uteis', explicito: false }, 'sem dizer: dias úteis');
  assert.equal(c.cbLerPrazo(''), null);
});

test('Ordem de multa paga (arrecadação): pago, com o pagamento sem data na lista para completar', () => {
  const [x] = itens([
    e(1, 1, 'Acórdão - PSO', '01/08/2026', { sancao: 'Advertência + Multa prospectiva R$ 100.000,00' }),
    e(1, 2, 'Ordem de Cumprimento', '10/09/2026', { id: '003/2026', arrecadacao: { multa: 100000, multaPaga: 100000 } }),
  ]);
  assert.equal(x.status, 'pago');
  assert.equal(x.fase, 'recolhimento');
  assert.equal(x.pagamentos[0].origem, 'arrecadação da Ordem de Cumprimento');
  assert.equal(x.pagamentos[0].data, '');
});

test('Ordem sem pagamento, recurso só devolutivo: não suspende; prazo padrão de 10 dias úteis', () => {
  const [x] = itens([
    e(2, 1, 'Acórdão - PSO', '01/09/2026', { sancao: 'Advertência + Multa prospectiva R$ 100.000,00' }),
    e(2, 2, 'Ordem de Cumprimento', '16/11/2026', { arrecadacao: { multa: 100000, multaPaga: 0 } }),
    e(2, 3, 'Admissão de Recurso', '20/11/2026', { arrecadacao: { valor: 5000, efeito: 'devolutivo' } }),
    e(2, 4, 'Plenário', '', { statusEtapa: 'Pendente ANRESF' }),
  ]);
  assert.equal(resumo(x), 'multa:vencido_sem_comprovacao:2026-12-01');
  assert.equal(x.dias, -3);
  assert.equal(x.vencimento.origem, '10 dias úteis a partir de 16/11/2026 (padrão da Ordem de multa)');
  assert.equal(c.cbTextoSituacao(x), 'vencida há 3 dias');
  assert.ok(x.vinculos.some((v) => v.papel === 'Admissão de Recurso (só efeito devolutivo)'));
});

test('recurso com efeito suspensivo suspende a cobrança até o julgamento', () => {
  const rows = [
    e(3, 1, 'Acórdão - PSO', '01/09/2026', { sancao: 'Multa R$ 50.000,00' }),
    e(3, 2, 'Ordem de Cumprimento', '01/10/2026', { arrecadacao: { multa: 50000 } }),
    e(3, 3, 'Admissão de Recurso', '05/10/2026', { arrecadacao: { efeito: 'suspensivo' } }),
  ];
  assert.equal(itens(rows)[0].status, 'suspenso');
  assert.equal(itens([...rows, e(3, 4, 'Plenário', '10/11/2026', { sancao: 'Recurso desprovido' })])[0].status, 'vencido_sem_comprovacao', 'julgado o recurso, volta a correr');
});

test('multa direta sem Ordem: cobrada a partir do acórdão, com a pendência; o prazo final da etapa não é vencimento', () => {
  const [sem] = itens([e(4, 1, 'Acórdão - PSO', '06/11/2026', { id: '089/2026', prazoFinal: '27/11/2026', sancao: 'Advertência + Multa R$ 25.000,00' })]);
  assert.equal(resumo(sem), 'multa:em_prazo:-', 'o prazo final é o prazo da etapa, não da multa');
  assert.deepEqual(Array.from(sem.pendencias), ['sem Ordem de Cumprimento', 'sem prazo']);
  const [x] = itens([e(4, 1, 'Acórdão - PSO', '06/11/2026', { id: '089/2026', prazoFinal: '27/11/2026', sancao: 'Advertência + Multa R$ 25.000,00', sancaoDetalhe: { geral: 'Advertência + Multa R$ 25.000,00' }, sancaoPrazos: { geral: '2026-11-27' } })]);
  assert.equal(resumo(x), 'multa:vencido_sem_comprovacao:2026-11-27');
  assert.equal(x.vencimento.origem, 'regularizar até · Geral · Acórdão - PSO 089/2026');
  assert.deepEqual(Array.from(x.pendencias), ['sem Ordem de Cumprimento']);
  assert.equal(x.saldo, 25000);
});

test('Certificação de Cumprimento encerra; Descumprimento aberto depois fica anotado', () => {
  const [x] = itens([
    e(5, 1, 'Acórdão - PSO', '01/07/2026', { sancao: 'Advertência + Multa prospectiva R$ 100.000,00 em 45 dias corridos' }),
    e(5, 2, 'Certificação de Cumprimento', '20/08/2026'),
    e(5, 3, 'Certificação de Descumprimento', '', { statusEtapa: 'Pendente ANRESF' }),
  ]);
  assert.equal(x.status, 'cumprido');
  assert.equal(x.fase, 'regularizacao');
  assert.match(x.pendencias.join(), /Certificação de Descumprimento em aberto depois da de Cumprimento/);
});

test('condicional: Descumprimento sem Ordem fica vencido; executada pela Ordem, executado', () => {
  const base = [e(6, 1, 'Acórdão - PSO', '01/07/2026', { sancao: 'Advertência + Transferban prospectivo em 30 dias' }), e(6, 2, 'Certificação de Descumprimento', '15/09/2026')];
  const [x] = itens(base);
  assert.equal(x.status, 'vencido_sem_comprovacao');
  assert.deepEqual(Array.from(x.pendencias), ['Descumprimento certificado; falta a Ordem de Cumprimento']);
  const [y] = itens([...base, e(6, 3, 'Ordem de Cumprimento', '20/09/2026', { arrecadacao: { transferban: true } })]);
  assert.equal(y.status, 'executado');
});

test('sem notificação nem prazo: alerta; vencimento à mão vale sobre o calculado', () => {
  const rows = [e(7, 1, 'Acórdão - PSO', '01/11/2026', { enviadaEm: '', sancao: 'Transferban prospectivo' })];
  const [x] = itens(rows);
  assert.deepEqual([x.status, Array.from(x.pendencias).join(' | ')], ['em_prazo', 'sem data de notificação | sem prazo']);
  const manual = new Map([[x.chave, { vencimento: { data: '2026-12-08', autor: 'Ana Prado', em: '2026-12-04T10:00:00Z' } }]]);
  const [y] = itens(rows, manual);
  assert.deepEqual([y.status, y.vencimento.origem, y.vencimento.autor], ['vence_em_breve', 'corrigido à mão', 'Ana Prado']);
});

test('pagamento parcial registrado: segue em aberto pelo saldo', () => {
  const rows = [e(8, 1, 'Acórdão - PSO', '01/09/2026', { sancao: 'Multa R$ 50.000,00' }), e(8, 2, 'Ordem de Cumprimento', '01/12/2026', { arrecadacao: { multa: 50000 } })];
  const [x0] = itens(rows);
  const [x] = itens(rows, new Map([[x0.chave, { pagamentos: [{ id: 'p1', data: '2026-12-02', valor: 20000, autor: 'Ana Prado' }] }]]));
  assert.deepEqual([x.status, x.pago, x.saldo], ['em_prazo', 20000, 30000]);
});

test('resumo das multas, as três listas e o texto para a Diretoria', () => {
  const casos = [
    [e(9, 1, 'Acórdão - PSO', '01/08/2026', { sancao: 'Multa R$ 100.000,00' }), e(9, 2, 'Ordem de Cumprimento', '10/09/2026', { arrecadacao: { multa: 100000, multaPaga: 100000 } })],
    [e(10, 1, 'Acórdão - PSO', '06/11/2026', { sancao: 'Multa R$ 25.000,00', sancaoDetalhe: { empregados: 'Multa R$ 25.000,00' }, sancaoPrazos: { empregados: '2026-11-27' } })],
    [e(11, 1, 'Acórdão - PSO', '25/11/2026', { sancao: 'Transferban prospectivo em 10 dias úteis' })],
  ].map(casoDe);
  const lista = c.cbMontar(c.sxMontar(casos), new Map([['x', {}]]), HOJE);
  assert.deepEqual(JSON.parse(JSON.stringify(c.cbResumoMultas(lista))), { exigiveis: 125000, pagas: 100000, emAberto: 25000, vencidas: 25000, n: { exigiveis: 2, abertas: 1, vencidas: 1, pagas: 1 }, suspensas: 0 });
  const l = c.cbListas(lista, HOJE);
  assert.deepEqual([l.vencidos.length, l.proximos.length, l.encerrados.length], [1, 1, 0], 'o pagamento sem data não entra nos últimos 30 dias');
  const texto = c.cbResumoDiretoria(lista, { hojeIso: HOJE });
  assert.match(texto, /exigíveis R\$ 125\.000 · pagas R\$ 100\.000 · em aberto R\$ 25\.000 \(vencidas R\$ 25\.000\)/);
  assert.match(texto, /Clube 10: exigível R\$ 25\.000 · pago R\$ 0 · em aberto R\$ 25\.000 \(vencida\)/);
  assert.match(texto, /Próximos vencimentos[\s\S]*Clube 11: Transfer ban, vence em 09\/12\/2026/);
});

test('Admissão de Recurso guarda o efeito junto do preparo', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(c.arrNormalizar('recurso', { valor: '5.000,00', efeito: 'suspensivo' }))), { valor: 5000, efeito: 'suspensivo' });
  assert.deepEqual(JSON.parse(JSON.stringify(c.arrNormalizar('recurso', { valor: '', efeito: 'devolutivo' }))), { efeito: 'devolutivo' });
  assert.equal(c.arrNormalizar('recurso', { valor: '', efeito: 'outro' }), null);
});
