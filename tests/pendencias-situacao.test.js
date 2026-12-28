const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Com quem está cada caso e o próximo prazo (js/pendencias-nucleo.js).
// Casos, clubes e pessoas inventados; "hoje" é fixo.
const contexto = {
  console,
  normStatus: (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  numeroCaso: (row) => String(row.casoRaiz || row.numero_caso || 'Caso'),
  esc: (s) => String(s),
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync('js/pendencias-nucleo.js', 'utf8'), contexto);
const c = contexto;
const HOJE = '2026-12-28';
const j = (x) => JSON.parse(JSON.stringify(x));
const F = 'Finalizado', A = 'Pendente ANRESF', C = 'Pendente Clube', E = 'Aguardando etapa anterior';

let id = 1;
function base() {
  const etapas = []; const tarefas = [];
  const caso = (n, statusCaso, lista) => lista.map(([nome, status, prazo], i) => { const row = { etapa_banco_id: id++, casoRaiz: String(n), etapa: nome, ordem: i + 1, statusEtapa: status, statusCaso, prazoFinal: prazo || '' }; etapas.push(row); return row; });
  const tarefa = (row, prazo, extra = {}) => tarefas.push({ id: id++, etapa_id: row.etapa_banco_id, numero_caso: Number(row.casoRaiz), nome_etapa: row.etapa, status_tarefa: 'Pendente', responsavel: 'Ana Prado', data_final: prazo || null, ...extra });
  const situacoes = (sancoes) => c.pendSituacoes({ etapas, tarefas, hojeIso: HOJE, sancoes: sancoes || new Map() });
  return { caso, tarefa, situacoes };
}
const ver = (s) => j([s.com, s.rotulo, s.proximoPrazo, s.dias]);

test('quem pratica o ato, pelo nome da etapa', () => {
  const tipos = [['Parecer Técnico Conclusivo', 'UT'], ['Nota de Admissibilidade', 'UT'], ['Auto de Infração - PSO', 'UT'], ['Certificação de Cumprimento', 'UT'],
    ['Despacho de Distribuição', 'Presidência'], ['Despacho de Distribuição Recursal', 'Presidência'], ['Decisão da Presidência', 'Presidência'], ['Admissão de Recurso', 'Presidência'],
    ['Despacho do Relator', 'Relator'], ['Despacho do Relator Recursal', 'Relator'], ['Acórdão - PSO', 'Turma'], ['Acórdão - Referendo', 'Turma'],
    ['Plenário - Recursal', 'Plenário'], ['Comissão Especial', 'Comissão Especial'], ['Despacho da Comissão Especial', 'Comissão Especial']];
  tipos.forEach(([nome, dono]) => assert.equal(c.pendTipoAto(nome), dono, nome));
  assert.deepEqual(j(['Auto de Infração - PSS', 'Denúncia', 'Intimação', 'Denúncia Recebida', 'Acórdão - PSO', 'Decisão da Presidência', 'Ordem de Cumprimento', 'Parecer Técnico'].map(c.pendPrazoDoClube)),
    ['defesa', 'defesa', 'defesa', '', 'decisao', 'decisao', 'decisao', '']);
});

test('etapa pendente: o caso está com quem pratica o ato; etapa do clube, com o clube', () => {
  const b = base();
  b.caso(1, 'Em andamento', [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', A, '10/01/2027'], ['Despacho de Distribuição', E, '01/12/2026']]);
  b.caso(2, 'Em andamento', [['Despacho de Distribuição', A]]);
  b.caso(3, 'Em andamento', [['Despacho do Relator', A, '20/12/2026']]);
  b.caso(4, 'Em andamento', [['Acórdão - PSO', A]]);
  b.caso(5, 'Em andamento', [['Manifestação do Clube', C, '05/01/2027']]);
  const s = b.situacoes();
  assert.deepEqual(ver(s.get('1')), ['UT', 'Parecer Técnico Conclusivo', '2027-01-10', 13], 'o prazo da etapa futura não conta');
  assert.deepEqual(ver(s.get('2')), ['Presidência', 'Despacho de Distribuição', '', null]);
  assert.deepEqual(ver(s.get('3')), ['Relator', 'Despacho do Relator', '2026-12-20', -8]);
  assert.deepEqual(ver(s.get('4')), ['Turma', 'Acórdão - PSO', '', null]);
  assert.deepEqual(ver(s.get('5')), ['Clube', 'Manifestação do Clube', '2027-01-05', 8]);
});

test('prazo de defesa só numa tarefa: com o clube enquanto corre, com a UT depois de vencido', () => {
  const b = base();
  b.tarefa(b.caso(1, 'Em andamento', [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', E]])[0], '2027-01-04');
  b.tarefa(b.caso(2, 'Em andamento', [['Denúncia', F], ['Parecer Técnico Conclusivo', E]])[0], '2026-12-28');
  b.tarefa(b.caso(3, 'Em andamento', [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', E]])[0], '2026-12-20');
  b.tarefa(b.caso(4, 'Em andamento', [['Auto de Infração - PSO', F]])[0], null);
  b.tarefa(b.caso(5, 'Em andamento', [['Auto de Infração - PSO', A]])[0], '2027-01-04'); // o auto ainda está sendo feito
  const s = b.situacoes();
  assert.deepEqual(ver(s.get('1')), ['Clube', 'Prazo de defesa do clube', '2027-01-04', 7]);
  assert.deepEqual(ver(s.get('2')), ['Clube', 'Prazo de defesa do clube', '2026-12-28', 0], 'no dia do vencimento ainda está com o clube');
  assert.deepEqual(ver(s.get('3')), ['UT', 'Prazo de defesa do clube vencido', '2026-12-20', -8]);
  assert.deepEqual(ver(s.get('4')), ['UT', 'Tarefa em Auto de Infração - PSO', '', null], 'sem prazo não há prazo correndo');
  assert.equal(s.get('5').com, 'UT', 'tarefa em etapa ainda não finalizada é trabalho da equipe');
});

test('tarefa em decisão já proferida: com o clube enquanto o prazo corre, com a UT depois', () => {
  const b = base();
  b.tarefa(b.caso(1, 'Julgado', [['Despacho do Relator', F], ['Acórdão - PSO', F]])[1], '2027-01-08');
  b.tarefa(b.caso(2, 'Julgado', [['Acórdão - PSO', F]])[0], '2026-12-15');
  b.tarefa(b.caso(3, 'Em fase de recurso', [['Ordem de Cumprimento', F]])[0], '2027-01-02');
  const s = b.situacoes();
  assert.deepEqual(ver(s.get('1')), ['Clube', 'Prazo do clube após a decisão', '2027-01-08', 11]);
  assert.deepEqual(ver(s.get('2')), ['UT', 'Prazo do clube após a decisão vencido', '2026-12-15', -13]);
  assert.equal(s.get('3').com, 'Clube');
});

test('parecer pendente na UT com a defesa do clube ainda correndo: Clube até o prazo, depois UT', () => {
  const b = base();
  const r = b.caso(1, 'Em andamento', [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', A, '13/01/2027']]);
  b.tarefa(r[0], '2026-12-29');
  let s = b.situacoes().get('1');
  assert.deepEqual(ver(s), ['Clube', 'Prazo de defesa do clube', '2026-12-29', 1]);
  assert.deepEqual(j(s.outros), ['UT'], 'a UT aparece como quem também tem pendência no caso');
  s = c.pendSituacoes({ etapas: [...r], tarefas: [{ id: 99, etapa_id: r[0].etapa_banco_id, status_tarefa: 'Pendente', data_final: '2026-12-29' }], hojeIso: '2026-12-30', sancoes: new Map() }).get('1');
  assert.deepEqual(j([s.com, s.rotulo, s.proximoPrazo, s.dias]), ['UT', 'Parecer Técnico Conclusivo', '2026-12-29', -1], 'vencida a defesa, vale a etapa; o prazo vencido continua sendo o próximo');
});

test('duas etapas pendentes de donos diferentes: vale a primeira na ordem do fluxo', () => {
  const b = base();
  b.caso(1, 'Em andamento', [['Despacho do Relator', A, '23/12/2026'], ['Acórdão - PSO', A, '23/12/2026']]);
  b.caso(2, 'Em andamento', [['Nota Técnica', A, '05/01/2027'], ['Despacho da Comissão Especial', A]]);
  const r = b.caso(3, 'Em andamento', [['Acórdão - PSO', F], ['Despacho do Relator Recursal', A], ['Plenário - Recursal', A]]);
  b.tarefa(r[0], '2026-12-22');
  const s = b.situacoes();
  assert.deepEqual(j([s.get('1').com, s.get('1').outros]), ['Relator', ['Turma']]);
  assert.deepEqual(j([s.get('2').com, s.get('2').outros]), ['UT', ['Comissão Especial']]);
  assert.deepEqual(j([s.get('3').com, s.get('3').outros, s.get('3').proximoPrazo]), ['Relator', ['UT', 'Plenário'], '2026-12-22'], 'a tarefa vencida não muda o dono, mas é o próximo prazo');
});

test('caso finalizado: Encerrado; com tarefa aberta nunca aparece como encerrado', () => {
  const b = base();
  b.caso(1, 'Finalizado', [['Acórdão - PSO', F]]);
  b.tarefa(b.caso(2, 'Finalizado', [['Acórdão - PSO', F]])[0], '2027-01-08');
  b.tarefa(b.caso(3, 'Finalizado', [['Decisão da Presidência', F]])[0], null);
  b.caso(4, 'Finalizado', [['Acórdão - PSO', F]]); // finalizado com sanção ainda em regularização e sem tarefa
  const s = b.situacoes(new Map([['4', [{ rotulo: 'Transfer ban', ate: '2027-02-01' }]]]));
  assert.deepEqual(j([s.get('1').com, s.get('1').rotulo, s.get('1').aviso, s.get('1').proximoPrazo]), ['Encerrado', 'Caso encerrado', '', '']);
  assert.deepEqual(j([s.get('2').com, s.get('2').aviso]), ['Clube', 'Caso finalizado com tarefa aberta']);
  assert.deepEqual(j([s.get('3').com, s.get('3').aviso]), ['UT', 'Caso finalizado com tarefa aberta']);
  assert.deepEqual(j([s.get('4').com, s.get('4').proximoPrazo]), ['Encerrado', ''], 'a sanção não reabre o caso');
});

test('caso aberto sem nada: com o clube se há sanção em regularização; senão, sem pendência registrada', () => {
  const b = base();
  b.caso(1, 'Julgado', [['Acórdão - PSO', F]]);
  b.caso(2, 'Julgado', [['Acórdão - PSO', F]]);
  b.caso(3, 'Em andamento', [['Acórdão - PSO', F], ['Ordem de Cumprimento', F]]);
  const s = b.situacoes(new Map([['1', [{ rotulo: 'Multa', ate: '2027-01-20' }, { rotulo: 'Transfer ban', ate: '2027-01-10' }]], ['2', [{ rotulo: 'Transfer ban', ate: '' }]]]));
  assert.deepEqual(j([...ver(s.get('1')), s.get('1').prazoDe]), ['Clube', 'Regularização da sanção', '2027-01-10', 13, 'sancao']);
  assert.deepEqual(ver(s.get('2')), ['Clube', 'Regularização da sanção', '', null]);
  assert.deepEqual(ver(s.get('3')), ['Sem pendência registrada', 'Sem pendência registrada', '', null]);
});

test('próximo prazo: a regularização da sanção entra só quando o caso não tem tarefa aberta', () => {
  const b = base();
  b.caso(1, 'Em andamento', [['Admissão de Recurso', A, '05/01/2027']]);
  b.tarefa(b.caso(2, 'Julgado', [['Acórdão - PSO', F]])[0], '2027-01-08');
  const sanc = new Map([['1', [{ rotulo: 'Transfer ban', ate: '2026-12-29' }]], ['2', [{ rotulo: 'Transfer ban', ate: '2026-01-07' }]]]);
  const s = b.situacoes(sanc);
  assert.deepEqual(j([s.get('1').com, s.get('1').proximoPrazo, s.get('1').prazoDe]), ['Presidência', '2026-12-29', 'sancao']);
  assert.deepEqual(j(s.get('1').outros), ['Clube'], 'sanção em regularização sem tarefa: o clube também deve algo');
  assert.deepEqual(j(s.get('2').outros), [], 'com a tarefa aberta, o clube já é o dono');
  assert.deepEqual(j([s.get('2').com, s.get('2').proximoPrazo, s.get('2').prazoDe]), ['Clube', '2027-01-08', 'tarefa'], 'a tarefa aberta cobre o prazo da sanção');
  assert.equal(c.pendPrazoTexto(s.get('1')), '29/12/2026 · falta 1 dia · regularização da sanção');
  assert.equal(c.pendPrazoTexto(s.get('2')), '08/01/2027 · faltam 11 dias');
  assert.equal(c.pendPrazoTexto({ proximoPrazo: '2026-12-20', dias: -8, prazoDe: 'etapa' }), '20/12/2026 · vencido há 8 dias');
  assert.equal(c.pendPrazoTexto({ proximoPrazo: '' }), 'Sem prazo');
});

test('os dois lados dos totais seguem o dono: Clube de um lado, todo o resto do outro', () => {
  const b = base();
  b.tarefa(b.caso(1, 'Em andamento', [['Auto de Infração - PSO', F]])[0], '2027-01-04');
  b.caso(2, 'Em andamento', [['Despacho do Relator', A]]);
  const itens = c.pendencias({ etapas: [], tarefas: [], hojeIso: HOJE });
  assert.equal(itens.length, 0);
  const s = b.situacoes();
  assert.deepEqual(j([...s.values()].flatMap((x) => x.itens.map((p) => `${p.dono}:${p.com}`))), ['Clube:Clube', 'Relator:ANRESF']);
});
