const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Início, Processos, Julgamentos e Dossiê contam pendências pela mesma função
// (js/pendencias-nucleo.js): os totais têm de bater entre as telas.
// Casos, clubes e pessoas inventados; datas relativas a hoje.
const semAcento = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const painel = { innerHTML: '' };
const contexto = {
  console, navItems: [],
  document: { querySelector: (sel) => (sel === '#dossie' ? painel : null), querySelectorAll: () => [] },
  normStatus: (s) => semAcento(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  isFinalizada: (row) => semAcento(row.statusEtapa) === 'finalizado',
  compararCaso: (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }),
  numeroCaso: (row) => String(row.casoRaiz || row.numero_caso || 'Caso'),
  stageSort: (a, b) => (Number(a.casoRaiz) - Number(b.casoRaiz)) || (a.ordem - b.ordem),
  esc: (s) => String(s ?? ''), valor: (v, fb = '—') => (v === null || v === undefined || v === '' ? fb : v),
  groupBy: (l, f) => l.reduce((m, i) => { const k = f(i); if (!m.has(k)) m.set(k, []); m.get(k).push(i); return m; }, new Map()),
  currentRows: (rows) => { const o = [...rows].sort((a, b) => a.ordem - b.ordem); return o.find((r) => semAcento(r.statusEtapa) !== 'finalizado') || o[o.length - 1] || {}; },
  documento: (row) => row.id || '—',
  isoToBrDate: (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; },
  brToIsoDate: (brData) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(brData || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; },
  ehGestorOuAdmin: () => true, nomeAtual: () => 'Ana Prado', emailAtual: () => '',
  dadosFluxograma: [], dadosTarefas: [],
};
vm.createContext(contexto);
for (const arquivo of ['js/pendencias-nucleo.js', 'js/arrecadacao.js', 'js/panels/pendencias.js', 'js/panels/inicio.js', 'js/panels/macro.js', 'js/panels/operacional.js', 'js/resumo-caso.js']) vm.runInContext(fs.readFileSync(arquivo, 'utf8'), contexto);
const c = contexto;
const estado = vm.runInContext('opState', contexto);
const j = (x) => JSON.parse(JSON.stringify(x));

const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const br = (n) => { const d = dia(n); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };
const iso = (n) => { const d = dia(n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const F = 'Finalizado', A = 'Pendente ANRESF', C = 'Pendente Clube', E = 'Aguardando etapa anterior';
let id = 1;
function caso(n, clube, statusCaso, lista) {
  return lista.map(([nome, status, prazo, extra], i) => {
    const row = { etapa_banco_id: id++, caso_banco_id: n, casoRaiz: String(n), numero_caso: n, clube, serie: 'A', origem: 'Solvência', etapa: nome, ordem: i + 1, dataEnvio: br(-30 + i),
      prazoFinal: prazo === undefined || prazo === null ? '' : br(prazo), statusEtapa: status, statusCaso, sancao: null, ...(extra || {}) };
    c.dadosFluxograma.push(row); return row;
  });
}
const tarefa = (row, responsavel, prazo) => c.dadosTarefas.push({ id: id++, etapa_id: row.etapa_banco_id, numero_caso: row.numero_caso, clube: row.clube, origem: row.origem, serie: row.serie, nome_etapa: row.etapa,
  responsavel, status_tarefa: 'Pendente', data_inicial: iso(-5), data_final: prazo === null ? null : iso(prazo) });

// 1: parecer com a ANRESF, vencido; o resto é etapa futura
caso(1, 'Clube Alfa', 'Em andamento', [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', A, -4], ['Despacho de Distribuição', E, -1], ['Acórdão - PSO', E]]);
// 2: prazo de defesa do clube, só numa tarefa aberta em etapa já finalizada
tarefa(caso(2, 'Clube Alfa', 'Em andamento', [['Ofício de Intimação', F], ['Parecer Técnico Conclusivo', E]])[0], 'Clube', 6);
// 3: etapa com o clube, vencida
caso(3, 'Clube Beta', 'Em andamento', [['Manifestação do Clube', C, -2], ['Parecer Técnico Conclusivo', E]]);
// 4: julgado, tudo finalizado, com tarefa de acompanhamento aberta e vencida
tarefa(caso(4, 'Clube Beta', 'Julgado', [['Despacho do Relator', F, null, { responsavel: 'Bruno Lima' }], ['Acórdão - PSO', F, null, { sancao: 'Advertência' }]])[1], 'Carla Dias', -40);
// 5: com o relator, e uma tarefa aberta na mesma etapa: duas pendências
tarefa(caso(5, 'Clube Gama', 'Em andamento', [['Despacho de Distribuição', F], ['Despacho do Relator', A, 10, { responsavel: 'Bruno Lima' }], ['Acórdão - PSO', E]])[1], 'Ana Prado', 3);
// 6: aberto só com etapas futuras e sem tarefa: ninguém está com o caso
caso(6, 'Clube Gama', 'Em andamento', [['Ofício de Intimação', F], ['Parecer Técnico', E]]);
// 7: finalizado
caso(7, 'Clube Gama', 'Finalizado', [['Acórdão - PSO', F, null, { sancao: 'Advertência' }]]);

const TOTAL = { pendencias: 6, casos: 5, vencidas: 3, casosVencidos: 3 };

test('núcleo: os totais da base de conferência', () => {
  const r = c.pendenciasResumo(c.pendencias());
  assert.deepEqual(j({ pendencias: r.pendencias, casos: r.casos, vencidas: r.vencidas, casosVencidos: r.casosVencidos }), TOTAL);
  assert.deepEqual(j([r.anresf, r.clube]), [{ pendencias: 4, casos: 3 }, { pendencias: 2, casos: 2 }]);
});

test('Início: lista as mesmas pendências, com as etapas do clube e sem as etapas futuras', () => {
  const todas = c.pendenciasTodas();
  assert.equal(todas.length, TOTAL.pendencias);
  assert.equal(new Set(todas.map((p) => String(p.numero))).size, TOTAL.casos);
  assert.equal(todas.filter((p) => p.grupo === 'overdue').length, TOTAL.vencidas);
  assert.deepEqual(j(todas.map((p) => `${p.tipo} ${p.numero} ${p.etapaNome}`).sort()), [
    'Etapa 1 Parecer Técnico Conclusivo', 'Etapa 3 Manifestação do Clube', 'Etapa 5 Despacho do Relator',
    'Tarefa 2 Ofício de Intimação', 'Tarefa 4 Acórdão - PSO', 'Tarefa 5 Despacho do Relator']);
  assert.equal(todas.find((p) => p.numero === '3').responsavel, 'Clube', 'etapa do clube sem responsável cadastrado aparece como Clube');
  assert.deepEqual(j(c.inicioResumo(todas)), TOTAL);
});

test('Processos: mesmos totais, por caso; tarefa aberta conta e etapa futura não', () => {
  const casos = c.macroComputeCaseMetrics();
  const soma = (campo) => casos.reduce((s, x) => s + x[campo], 0);
  assert.equal(soma('pendencias'), TOTAL.pendencias);
  assert.equal(casos.filter((x) => x.pendencias > 0).length, TOTAL.casos);
  assert.equal(soma('vencidas'), TOTAL.vencidas);
  assert.equal(casos.filter((x) => x.vencidas > 0).length, TOTAL.casosVencidos);
  const de = (n) => casos.find((x) => x.caso === String(n));
  assert.deepEqual(j(casos.map((x) => `${x.caso}:${x.pendencia}`)), ['1:UT', '2:Clube', '3:Clube', '4:UT', '5:Relator', '6:Sem pendência registrada', '7:Encerrado']);
  assert.equal(de(1).proximoPrazo, br(-4), 'o prazo de uma etapa futura não é prazo do caso');
  assert.equal(de(2).proximoPrazo, br(6), 'o prazo da tarefa aberta é o prazo do caso');
  assert.equal(de(4).dias, -40, 'julgado com tarefa vencida aparece vencido');
  assert.deepEqual(j([de(5).pendencias, de(5).proximoPrazo]), [2, br(3)]);
  assert.deepEqual(j([de(6).proximoPrazo, de(6).dias, de(7).dias]), ['—', null, null]);
  // Cartões: casos primeiro, pendências ao lado; "Sem pendência registrada" só aparece porque sobrou caso nele
  const html = c.renderMacroKpis(casos);
  const cartao = (rotulo) => html.match(new RegExp(`<strong class="kpi-value">([^<]*)</strong>\\s*<span class="kpi-label">${rotulo}</span>\\s*<small class="kpi-sub">([^<]*)</small>`)).slice(1);
  assert.deepEqual(cartao('Pendência ANRESF'), ['3', 'casos · 4 pendências']);
  assert.deepEqual(cartao('Pendência Clube'), ['2', 'casos · 2 pendências']);
  assert.deepEqual(cartao('Prazos vencidos'), ['3', 'casos · 3 pendências vencidas']);
  assert.deepEqual(cartao('Sem pendência registrada'), ['1', 'Casos abertos']);
  assert.ok(!c.renderMacroKpis(casos.filter((x) => x.pendencia !== 'Sem pendência registrada')).includes('Sem pendência registrada'), 'sem caso nesse grupo, o cartão some');
  assert.ok(!fs.readFileSync('js/panels/macro.js', 'utf8').includes('Verificar'), 'o nome antigo saiu');
});

test('Processos: o prazo de regularização da sanção não entra mais como prazo do caso', () => {
  assert.equal(typeof c.cbPrazoDoCaso, 'undefined');
  assert.ok(!fs.readFileSync('js/panels/macro.js', 'utf8').includes('cbPrazoDoCaso'));
});

test('Julgamentos: com quem está cada caso da fila, rótulo corrigido e próximo prazo', () => {
  const fila = c.julgamentosProntos();
  const de = (n) => fila.find((x) => x.caso === String(n));
  // 5: Despacho do Relator pendente: o rótulo da fila já está certo
  assert.deepEqual(j([de(5).com, de(5).situacao, de(5).situacaoLabel, de(5).pendencias, de(5).vencidas, de(5).proximoPrazo]), ['Relator', 'com-relator', 'Com o relator', 2, 0, br(3)]);
  assert.deepEqual(j(de(5).outrosDonos), ['UT'], 'a tarefa aberta na mesma etapa é da equipe');
  // 1: o Despacho de Distribuição existe mas é etapa futura; quem está com o
  // caso é a UT, no parecer: deixa de aparecer como "Aguardando distribuição"
  assert.deepEqual(j([de(1).com, de(1).situacao, de(1).situacaoLabel, de(1).pendencias, de(1).vencidas, de(1).proximoPrazo, de(1).diasPrazo]), ['UT', 'com-ut', 'Parecer conclusivo na UT', 1, 1, br(-4), -4]);
  const porCaso = c.pendenciasPorCaso(c.pendencias());
  fila.forEach((x) => assert.equal(x.pendencias, porCaso.has(x.caso) ? porCaso.get(x.caso).total : 0));
  // uma coluna só para "com quem está", na tela e no Excel
  const cols = vm.runInContext('JULG_COLS', contexto);
  assert.deepEqual(j(cols.filter((x) => /pend|quem|prazo/i.test(x))), ['Com quem está', 'Próximo prazo']);
  const linha = c.julgLinhaExport(de(1));
  assert.equal(linha.length, cols.length);
  assert.equal(linha[cols.indexOf('Com quem está')], 'UT · Parecer conclusivo na UT');
  assert.equal(linha[cols.indexOf('Próximo prazo')], br(-4));
  assert.match(c.julgComQuemHtml(de(1)), /op-pill[^>]*purple[^>]*>UT<.*Parecer conclusivo na UT/s);
  assert.match(c.julgPrazoHtml(de(1)), /vencido há 4d/);
  assert.match(c.julgNotaPendencias(fila), /^Dos 2 casos no fluxo de julgamento: 1 com a UT, 1 com o Relator\. 1 tem prazo vencido\.$/);
});

test('Julgamentos: o rótulo da fila só muda quando contradiz com quem o caso está', () => {
  const s = (com, extra = {}) => ({ com, rotulo: 'Prazo de defesa do clube', principal: null, ...extra });
  const etapa = (nome) => ({ principal: { tipo: 'Etapa', row: { etapa: nome } } });
  const corrige = (situacao, sit) => j(c.julgSituacaoCorrigida({ situacao }, sit));
  assert.equal(corrige('aguardando-distribuicao', s('Presidência')), null);
  assert.equal(corrige('com-relator', s('Relator')), null);
  assert.equal(corrige('aguardando-julgamento', s('Turma')), null);
  assert.equal(corrige('agendar-julgamento', s('Sem pendência registrada')), null, 'falta marcar o julgamento: fica o rótulo da fila');
  assert.equal(corrige('aguardando-julgamento', s('Sem pendência registrada')), null);
  assert.deepEqual(corrige('aguardando-distribuicao', s('Sem pendência registrada')), { situacao: 'sem-registro', situacaoLabel: 'Sem pendência registrada' }, 'distribuição ainda futura e ninguém com o caso');
  assert.deepEqual(corrige('aguardando-distribuicao', s('Clube')), { situacao: 'com-clube', situacaoLabel: 'Prazo de defesa do clube' });
  assert.deepEqual(corrige('aguardando-distribuicao', s('UT', etapa('Nota de Admissibilidade'))), { situacao: 'com-ut', situacaoLabel: 'Admissibilidade na UT' });
  assert.deepEqual(corrige('aguardando-distribuicao', s('UT', etapa('Auto de Infração - PSO'))), { situacao: 'com-ut', situacaoLabel: 'Auto de Infração na UT' });
  assert.deepEqual(corrige('aguardando-distribuicao', s('UT', { rotulo: 'Tarefa em Auto de Infração - PSO', principal: { tipo: 'Tarefa' } })), { situacao: 'com-ut', situacaoLabel: 'Tarefa em Auto de Infração - PSO' });
  assert.deepEqual(corrige('aguardando-distribuicao', s('Relator')), { situacao: 'com-relator', situacaoLabel: 'Com o relator' });
  assert.deepEqual(corrige('agendar-julgamento', s('Encerrado')), { situacao: 'encerrado', situacaoLabel: 'Caso encerrado' });
});

test('Dossiê: a soma dos clubes dá o total da equipe; etapa futura não é listada como pendência', async () => {
  const soma = { pendencias: 0, casos: 0, vencidas: 0, casosVencidos: 0 };
  for (const clube of ['Clube Alfa', 'Clube Beta', 'Clube Gama']) {
    estado.dossieClube = clube; estado.dossieCaso = 'todos';
    await c.renderDossie();
    const f = painel.innerHTML.match(/data-pend-pendencias="(\d+)" data-pend-casos="(\d+)" data-pend-vencidas="(\d+)" data-pend-casos-vencidos="(\d+)"/).slice(1).map(Number);
    soma.pendencias += f[0]; soma.casos += f[1]; soma.vencidas += f[2]; soma.casosVencidos += f[3];
    assert.ok(painel.innerHTML.includes('Equipe toda: 6 pendências em 5 casos'));
  }
  assert.deepEqual(soma, TOTAL);
  // Clube Alfa: a etapa pendente do caso 1 e a tarefa do caso 2; nada das etapas futuras
  estado.dossieClube = 'Clube Alfa'; estado.dossieCaso = 'todos';
  await c.renderDossie();
  const cartao = painel.innerHTML.slice(painel.innerHTML.indexOf('<h3>Pendências'));
  assert.deepEqual(Array.from(cartao.matchAll(/<h4>([^<]*)<\/h4><p>([^·]*) · ([^·<]*)/g), (m) => `${m[1]} | ${m[2]} | ${m[3].trim()}`), ['Parecer Técnico Conclusivo | Caso 1 | ANRESF', 'Tarefa · Ofício de Intimação | Caso 2 | Clube']);
  assert.ok(!cartao.includes('Despacho de Distribuição'));
  const kpi = (rotulo) => painel.innerHTML.match(new RegExp(`<strong>([^<]*)</strong><span>${rotulo}</span><small>([^<]*)</small>`)).slice(1);
  assert.deepEqual(kpi('Pend. clube'), ['1', 'em 1 caso']);
  assert.deepEqual(kpi('Pend. ANRESF'), ['1', 'em 1 caso']);
  assert.deepEqual(kpi('Prazo crítico'), ['2', 'casos · 2 pendências']);
});
