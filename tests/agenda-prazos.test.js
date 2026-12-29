const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Agenda › Prazos: o calendário das pendências do Início. Casos, clubes e
// pessoas inventados; os prazos são relativos a hoje.
const contexto = {
  console,
  document: { querySelector: () => null, querySelectorAll: () => [] },
  navItems: [],
  valor: (v, fb = '—') => (v === null || v === undefined || v === '' ? fb : v),
  normStatus: (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  esc: (s) => String(s),
  compararCaso: (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' }),
  numeroCaso: (row) => String(row.casoRaiz || row.numero_caso || 'Caso'),
  isoToBrDate: (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; },
  brToIsoDate: (br) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; },
  ehGestorOuAdmin: () => true, perfilLabel: () => 'Administrador', nomeAtual: () => 'Ana Prado', emailAtual: () => '',
  dadosTarefas: [], dadosFluxograma: [],
};
contexto.isFinalizada = (row) => contexto.normStatus(row.statusEtapa) === 'finalizado';
vm.createContext(contexto);
for (const arquivo of ['js/prazo-calculo.js', 'js/pendencias-nucleo.js', 'js/panels/pendencias.js', 'js/panels/inicio.js', 'js/panels/agenda-prazos.js']) vm.runInContext(fs.readFileSync(arquivo, 'utf8'), contexto);
const c = contexto;
const j = (x) => JSON.parse(JSON.stringify(x));
const rodar = (codigo) => vm.runInContext(codigo, contexto);

const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const br = (n) => { const d = dia(n); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };
const iso = (n) => { const d = dia(n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const F = 'Finalizado', A = 'Pendente ANRESF', C = 'Pendente Clube', E = 'Aguardando etapa anterior';
let id = 1;
function caso(n, lista, ramo = '') {
  return lista.map(([nome, status, prazo, responsavel], i) => {
    const row = { etapa_banco_id: id++, caso_banco_id: n, casoRaiz: String(n), numero_caso: n, clube: `Clube ${n}`, serie: n % 2 ? 'A' : 'B', origem: 'Solvência', etapa: nome, ordem: i + 1, ramo,
      prazoFinal: prazo === undefined || prazo === null ? '' : br(prazo), statusEtapa: status, statusCaso: 'Em andamento', responsavel: responsavel || null };
    c.dadosFluxograma.push(row); return row;
  });
}
const tarefa = (row, responsavel, prazo) => c.dadosTarefas.push({ id: id++, etapa_id: row.etapa_banco_id, numero_caso: row.numero_caso, clube: row.clube, origem: row.origem, serie: row.serie, nome_etapa: row.etapa,
  responsavel, status_tarefa: 'Pendente', data_final: prazo === null ? null : iso(prazo) });

// Dia +3: quatro casos com defesa do clube (o 801 com duas tarefas), um com a equipe e um aguardando decisão.
// 801: defesa (clube, duas tarefas) e parecer da equipe no mesmo dia: conta uma vez em cada grupo e uma no dia.
const c801 = caso(801, [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', A, 3, 'Ana Prado']]);
tarefa(c801[0], 'Ana Prado', 3); tarefa(c801[0], 'Bia Reis', 3);
// 802 e 803: defesa do clube; o parecer vem depois, com e sem prazo cadastrado.
tarefa(caso(802, [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', E, 18]])[0], 'Bia Reis', 3);
tarefa(caso(803, [['Denúncia', F], ['Parecer Técnico Conclusivo', E]])[0], 'Bia Reis', 3);
// 804: defesa do clube sem etapa seguinte cadastrada.
tarefa(caso(804, [['Auto de Infração - PSO', F]])[0], 'Ana Prado', 3);
caso(805, [['Nota Técnica', A, 3, 'Bia Reis']]);
caso(806, [['Despacho do Relator', A, 3, 'Caio Luz']]);
// Outros dias, vencidas e sem prazo.
caso(807, [['Manifestação do Clube', C, 5]]);
caso(808, [['Parecer Técnico Conclusivo', A, -4, 'Ana Prado']]);
caso(809, [['Despacho de Distribuição', A, -40]]);
caso(810, [['Nota de Admissibilidade', A, null, 'Bia Reis']]);
// 811: a etapa seguinte é a do mesmo ramo, não a de outro ramo com ordem menor.
const c811 = caso(811, [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', E, 30]], 'A');
c.dadosFluxograma.push({ etapa_banco_id: id++, caso_banco_id: 811, casoRaiz: '811', numero_caso: 811, clube: 'Clube 811', serie: 'A', origem: 'Solvência', etapa: 'Diligência', ordem: 2, ramo: 'B', prazoFinal: br(9), statusEtapa: E, statusCaso: 'Em andamento' });
tarefa(c811[0], 'Ana Prado', 6);

const hoje = iso(0);
const todas = () => c.agpListaVisivel();
const doDia = (n) => c.agpMontar(todas(), hoje).dias.get(iso(n));

test('a aba usa as pendências do Início: vencidas + na grade + sem prazo = total do Início', () => {
  const inicio = c.pendenciasVisiveis(c.pendenciasTodas());
  const m = c.agpMontar(todas(), hoje);
  assert.equal(m.total, inicio.length);
  assert.equal(m.vencidas.length + m.naGrade.length + m.semPrazo.length, inicio.length);
  assert.deepEqual(j(m.vencidas.map((p) => Number(p.numero)).sort()), [808, 809]);
  assert.deepEqual(j(m.semPrazo.map((p) => Number(p.numero))), [810]);
  assert.equal(Array.from(m.dias.values()).reduce((n, d) => n + d.itens.length, 0), m.naGrade.length);
  assert.match(c.agpTopoHtml(m), new RegExp(`data-agp-total="${inicio.length}"`));
  assert.match(c.agpVencidasHtml(m), /2 vencidas em 2 casos<\/strong>.*data-agp-inicio>ver no Início</);
});

test('o dia conta casos, não pendências; caso em dois grupos conta uma vez em cada e uma no dia', () => {
  const d = doDia(3);
  assert.equal(d.itens.length, 8, 'oito pendências');
  assert.equal(d.casos.size, 6, 'em seis casos');
  assert.deepEqual(j({ clube: [...d.grupos.clube].sort(), equipe: [...d.grupos.equipe].sort(), decisao: [...d.grupos.decisao] }),
    { clube: ['801', '802', '803', '804'], equipe: ['801', '805'], decisao: ['806'] });
  assert.equal(doDia(5).casos.size, 1);
});

test('"com quem" é a classificação dos blocos do Início', () => {
  for (const p of c.pendenciasTodas()) {
    const esperado = p.dono === 'Clube' ? 'clube' : (p.dono && p.dono !== 'UT' ? 'decisao' : 'equipe');
    assert.equal(c.agpGrupoDe(p), esperado, `${p.numero} ${p.dono}`);
    if (p.dias >= -30) assert.equal(c.agpGrupoDe(p), { clube: 'clube', decisao: 'decisao' }[c.inicioBlocoDe(p)] || 'equipe');
  }
});

test('grade: duas semanas a partir da segunda-feira; mês em semanas inteiras; setas', () => {
  const semana = c.agpPeriodo('semana', '2026-12-29');
  assert.equal(semana.dias.length, 14);
  assert.equal(semana.dias[0], '2026-12-28');
  assert.equal(semana.dias[13], '2027-01-10');
  assert.equal(semana.titulo, '28 dez 2026 a 10 jan 2027');
  const mes = c.agpPeriodo('mes', '2027-01-15');
  assert.equal(mes.titulo, 'janeiro de 2027');
  assert.equal(mes.dias[0], '2026-12-28');
  assert.equal(mes.dias[mes.dias.length - 1], '2027-01-31');
  assert.equal(mes.dias.length % 7, 0);
  assert.equal(c.agpNavegar('semana', '2026-12-29', 1), '2027-01-05');
  assert.equal(c.agpNavegar('semana', '2026-12-29', -1), '2026-12-22');
  assert.equal(c.agpNavegar('mes', '2026-12-29', 1), '2027-01-01');
  assert.equal(c.agpNavegar('mes', '2027-01-31', 1), '2027-02-01');
});

test('dia não útil vem de prazoEhDiaUtil: fim de semana e feriado', () => {
  assert.equal(c.agpMotivoNaoUtil('2027-01-02'), 'fim de semana');
  assert.equal(c.agpMotivoNaoUtil('2027-01-01'), 'feriado');
  assert.equal(c.agpMotivoNaoUtil('2027-01-04'), '');
});

test('prazo em dia não útil: aviso no dia e linha no "Para conferir"', () => {
  const sabado = '2027-01-02';
  const p = { numero: '900', prazoBr: '02/01/2027', dono: 'Clube', dias: 4, tipo: 'Tarefa' };
  const m = c.agpMontar([p], '2026-12-29');
  assert.equal(m.naoUtil.length, 1);
  const html = c.agpDiaHtml(sabado, { montado: m, periodo: c.agpPeriodo('semana', '2026-12-29'), hojeIso: '2026-12-29', selecionado: '', maximo: 1, sessoes: null, sancoes: null });
  assert.match(html, /class="agp-dia nivel-4 nao-util"/);
  assert.match(html, /data-agp-casos="1"/);
  assert.match(html, /prazo em dia não útil/);
  assert.match(c.agpConferirHtml(m), /data-agp-conferir="nao-util"><p><strong>Prazo em dia não útil:<\/strong> 1 pendência em 1 caso<\/p>.*Caso 900 · 02\/01/);
  const util = c.agpDiaHtml('2027-01-04', { montado: m, periodo: c.agpPeriodo('semana', '2026-12-29'), hojeIso: '2026-12-29', selecionado: '', maximo: 1, sessoes: null, sancoes: null });
  assert.doesNotMatch(util, /nao-util|prazo em dia não útil/);
});

test('destaque do dia é proporcional ao número de casos', () => {
  assert.equal(c.agpNivel(0, 15), 0);
  assert.equal(c.agpNivel(1, 15), 1);
  assert.equal(c.agpNivel(7, 15), 2);
  assert.equal(c.agpNivel(12, 15), 4);
  assert.equal(c.agpNivel(15, 15), 4);
});

test('"o que isso gera": etapa seguinte do mesmo ramo, com o prazo dela só quando existe', () => {
  const de = (n) => todas().filter((p) => Number(p.numero) === n && p.dono === 'Clube')[0];
  const dm = (n) => br(n).slice(0, 5);
  assert.equal(c.agpGeraTexto(de(802)), `defesa até ${dm(3)} → Parecer Técnico Conclusivo até ${dm(18)}`);
  assert.equal(c.agpGeraTexto(de(803)), `defesa até ${dm(3)} → Parecer Técnico Conclusivo`, 'sem prazo cadastrado, não inventa');
  assert.equal(c.agpGeraTexto(de(804)), '', 'sem etapa seguinte, não mostra nada');
  assert.equal(c.agpGeraTexto(de(811)), `defesa até ${dm(6)} → Parecer Técnico Conclusivo até ${dm(30)}`, 'mesmo ramo');
  const equipe = todas().find((p) => Number(p.numero) === 805);
  assert.equal(c.agpGeraTexto(equipe), '', 'só para prazo que está com o clube');
});

test('resumo do dia aparece quando há concentração', () => {
  assert.deepEqual(j(c.agpGeraResumo(doDia(3).itens)), ['4 defesas em 3 casos vencem → 3 Parecer Técnico Conclusivo na sequência']);
  assert.deepEqual(j(c.agpGeraResumo(doDia(6).itens)), [], 'um prazo só não é concentração');
});

test('lista do dia: uma linha por caso, com as pendências agrupadas', () => {
  const linhas = c.agpLinhasDoDia(doDia(3).itens);
  assert.deepEqual(j(linhas.map((l) => [Number(l.numero), l.itens.length, l.grupos])), [
    [801, 3, ['clube', 'equipe']], [802, 1, ['clube']], [803, 1, ['clube']], [804, 1, ['clube']], [805, 1, ['equipe']], [806, 1, ['decisao']],
  ]);
  rodar('agpUI.abertos.clear()');
  const fechada = c.agpLinhaHtml(linhas[0], iso(3), c.dadosFluxograma, true);
  assert.match(fechada, /data-agp-expande="[^"]+\|801" aria-expanded="false"/);
  assert.match(fechada, /3 pendências/);
  assert.doesNotMatch(fechada, /agp-item/);
  rodar(`agpUI.abertos.add(${JSON.stringify(`${iso(3)}|801`)})`);
  const aberta = c.agpLinhaHtml(linhas[0], iso(3), c.dadosFluxograma, true);
  assert.equal((aberta.match(/class="agp-item"/g) || []).length, 3);
  assert.equal((aberta.match(/class="agp-linha"/g) || []).length, 1, 'o caso não se repete');
  const simples = c.agpLinhaHtml(linhas[1], iso(3), c.dadosFluxograma, true);
  assert.doesNotMatch(simples, /data-agp-expande/);
  assert.match(simples, /Caso 802<\/strong>.*Clube 802.*Solvência.*Auto de Infração - PSO.*Bia Reis/s);
});

test('Excel: uma linha por pendência, colunas do Início mais "Com quem"', () => {
  const lista = todas();
  const linhas = c.agpLinhasExport(lista, true);
  const doInicio = c.inicioLinhasExport(lista, true, { coluna: '', desc: false });
  assert.deepEqual(j(linhas[0]), j(doInicio[0].concat('Com quem')));
  assert.equal(linhas.length, lista.length + 1);
  linhas.slice(1).forEach((linha, i) => assert.deepEqual(j(linha.slice(0, -1)), j(doInicio[i + 1])));
  const donos = new Set(linhas.slice(1).map((l) => l[l.length - 1]));
  assert.deepEqual([...donos].sort(), ['Clube', 'Presidência', 'Relator', 'UT']);
  assert.match(c.agpNomeArquivoExport(false, new Date(2026, 11, 29)), /^prazos-anresf-2026-12-29\.xlsx$/);
});

test('os filtros da aba são dela: não mudam o Início', () => {
  const antes = c.pendenciasVisiveis(c.pendenciasTodas()).length;
  rodar('agpFiltros.clubes = ["Clube 801"]');
  assert.equal(c.agpFiltrosAtivos(), 1);
  assert.deepEqual([...new Set(todas().map((p) => Number(p.numero)))], [801]);
  assert.equal(c.pendenciasVisiveis(c.pendenciasTodas()).length, antes);
  rodar('agpLimparFiltros()');
  assert.equal(c.agpFiltrosAtivos(), 0);
  assert.equal(todas().length, antes);
});

test('camadas opcionais são marcações: não entram na contagem de casos', () => {
  contexto.julgamentosProntos = () => [
    { caso: '950', clube: 'Clube 950', turma: '1ª Turma', relator: 'Dora Lima', dataJulgamento: br(3), situacaoLabel: 'Aguardando julgamento' },
    { caso: '951', clube: 'Clube 951', turma: '—', relator: '—', dataJulgamento: '—', situacaoLabel: 'Com o relator' },
  ];
  const sessoes = c.agpCamadaSessoes();
  assert.deepEqual(j([...sessoes.entries()]), [[iso(3), [{ caso: '950', clube: 'Clube 950', texto: '1ª Turma · relator Dora Lima' }]]]);
  const m = c.agpMontar(todas(), hoje);
  const html = c.agpDiaHtml(iso(3), { montado: m, periodo: c.agpPeriodo('mes', iso(3)), hojeIso: hoje, selecionado: '', maximo: 6, sessoes, sancoes: null });
  assert.match(html, /data-agp-casos="6"/);
  assert.match(html, /class="agp-c sessoes"[^>]*>⚖ 1 sessão</);
  assert.doesNotMatch(c.agpDiaHtml(iso(3), { montado: m, periodo: c.agpPeriodo('mes', iso(3)), hojeIso: hoje, selecionado: '', maximo: 6, sessoes: null, sancoes: null }), /agp-c /);
  delete contexto.julgamentosProntos;
});
