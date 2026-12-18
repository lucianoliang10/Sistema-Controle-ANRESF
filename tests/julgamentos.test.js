const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Painel Julgamentos: em que rota/pendência cada caso cai.
const contexto = {
  console,
  document: { querySelector: () => null, querySelectorAll: () => [] },
  navItems: [],
  normStatus: (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  isFinalizada: (row) => String(row.statusEtapa || '').toLowerCase() === 'finalizado',
  compararCaso: (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' }),
  esc: (s) => String(s),
  dadosFluxograma: [],
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync('js/panels/operacional.js', 'utf8'), contexto);
const { julgamentoDoCaso } = contexto;

const caso = (rows) => ({ caso: '53', clube: 'América MG', serie: 'B', origem: 'Denúncia', rows });
const etapa = (nome, status, extra = {}) => ({ etapa: nome, statusEtapa: status, dataEnvio: '01/09/2026', ...extra });

test('parecer conclusivo ainda em elaboração, com prazo vencido, NÃO entra no julgamento', () => {
  // Casos 53/54: parecer "Pendente ANRESF" com prazo já passado.
  const c = caso([
    etapa('Auto de Infração', 'Finalizado'),
    etapa('Parecer Técnico Conclusivo', 'Pendente ANRESF', { prazoFinal: '15/09/2026', responsavel: 'Eduardo Serrano', objeto: 'Elaboração de Parecer Técnico Conclusivo' }),
  ]);
  assert.equal(julgamentoDoCaso(c), null);
});

test('parecer em elaboração sem prazo também fica de fora', () => {
  assert.equal(julgamentoDoCaso(caso([etapa('Parecer Técnico Conclusivo', 'Aguardando etapa anterior')])), null);
});

test('parecer FINALIZADO e sem despacho segue para a Decisão da Presidência', () => {
  const j = julgamentoDoCaso(caso([etapa('Parecer Técnico Conclusivo', 'Finalizado', { responsavel: 'Eduardo Serrano', objeto: 'Parecer' })]));
  assert.equal(j.rota, 'Parecer Conclusivo → Presidência');
  assert.equal(j.situacaoLabel, 'Agendar Decisão da Presidência');
  assert.equal(j.relator, 'Eduardo Serrano');
});

test('parecer finalizado + acórdão da Presidência pendente: aguardando julgamento', () => {
  const j = julgamentoDoCaso(caso([
    etapa('Parecer Técnico Conclusivo', 'Finalizado'),
    etapa('Acórdão - Decisão da Presidência', 'Pendente ANRESF', { dataEnvio: '20/10/2026' }),
  ]));
  assert.equal(j.situacaoLabel, 'Aguardando julgamento');
  assert.equal(j.dataJulgamento, '20/10/2026');
});

test('rota do Despacho do Relator não muda: aberto com relator = "Com o relator"', () => {
  const j = julgamentoDoCaso(caso([
    etapa('Parecer Técnico Conclusivo', 'Pendente ANRESF', { prazoFinal: '15/09/2026' }),
    etapa('Despacho do Relator', 'Pendente ANRESF', { responsavel: 'Vantuil Gonçalves' }),
  ]));
  assert.equal(j.rota, 'Despacho do Relator');
  assert.equal(j.situacaoLabel, 'Com o relator');
});

test('acórdão finalizado sai da fila', () => {
  assert.equal(julgamentoDoCaso(caso([etapa('Despacho do Relator', 'Finalizado'), etapa('Acórdão - PSO', 'Finalizado', { sancao: 'Advertência' })])), null);
});

// ---- Despacho de Distribuição ----

test('distribuição pendente: "Aguardando distribuição", mesmo com despacho do relator e acórdão cadastrados', () => {
  // Casos 56–80: Distribuição Pendente ANRESF, Despacho do Relator com relator
  // já previsto e Acórdão - PSO agendado para 02/10.
  const j = julgamentoDoCaso(caso([
    etapa('Parecer Técnico Conclusivo', 'Finalizado'),
    etapa('Despacho de Distribuição', 'Pendente ANRESF', { objeto: 'Distribuição do processo' }),
    etapa('Despacho do Relator', 'Pendente ANRESF', { responsavel: 'Vantuil Gonçalves' }),
    etapa('Acórdão - PSO', 'Pendente ANRESF', { dataEnvio: '02/10/2026', turma: 'Turma 02' }),
  ]));
  assert.equal(j.situacaoLabel, 'Aguardando distribuição');
  assert.equal(j.rota, 'Despacho de Distribuição');
  assert.equal(j.relator, 'Vantuil Gonçalves', 'relator previsto aparece');
  assert.equal(j.dataJulgamento, '—', 'ainda sem data de julgamento');
  assert.equal(j.objeto, 'Distribuição do processo');
});

test('distribuição pendente sem despacho do relator: entra no painel como aguardando distribuição', () => {
  const j = julgamentoDoCaso(caso([etapa('Despacho de Distribuição', 'Aguardando etapa anterior')]));
  assert.equal(j.situacao, 'aguardando-distribuicao');
  assert.equal(j.relator, '—');
});

test('distribuição finalizada: segue o fluxo normal do relator', () => {
  const j = julgamentoDoCaso(caso([
    etapa('Despacho de Distribuição', 'Finalizado'),
    etapa('Despacho do Relator', 'Pendente ANRESF', { responsavel: 'Igor Mauler' }),
  ]));
  assert.equal(j.situacaoLabel, 'Com o relator');
});

test('distribuição finalizada sem nenhuma outra etapa do julgamento: fora do painel, como antes', () => {
  assert.equal(julgamentoDoCaso(caso([etapa('Despacho de Distribuição', 'Finalizado')])), null);
});

// ---- Casos por relator ----

test('casos por relator: conta cada caso uma vez por relator, com a situação de cada distribuição', () => {
  const { julgCasosPorRelator } = contexto;
  const c = (n, clube, rows) => ({ caso: String(n), clube, serie: 'A', origem: 'Solvência', rows: rows.map((r) => ({ casoRaiz: String(n), ...r })) });
  const lista = julgCasosPorRelator([
    // julgado na 1ª instância
    c(1, 'Clube Um', [etapa('Despacho do Relator', 'Finalizado', { responsavel: 'Ana Prado' }), etapa('Acórdão - PSO', 'Finalizado', { sancao: 'Advertência' })]),
    // ainda com o relator; grafia sem acento é a mesma pessoa
    c(2, 'Clube Dois', [etapa('Despacho do Relator', 'Pendente ANRESF', { responsavel: 'ana prado' })]),
    // relatoria concluída, acórdão pendente
    c(3, 'Clube Três', [etapa('Despacho do Relator', 'Finalizado', { responsavel: 'Bruno Lima' }), etapa('Acórdão - PSO', 'Aguardando etapa anterior')]),
    // julgado na 1ª instância por Bruno; recurso com Ana, ainda aberto
    c(4, 'Clube Quatro', [etapa('Despacho do Relator', 'Finalizado', { responsavel: 'Bruno Lima' }), etapa('Acórdão - PSO', 'Finalizado', { sancao: 'Multa' }), etapa('Despacho do Relator - Recursal', 'Pendente ANRESF', { responsavel: 'Ana Prado' })]),
    // despacho sem relator
    c(5, 'Clube Cinco', [etapa('Despacho do Relator', 'Pendente ANRESF')]),
    // sem despacho: não entra
    c(6, 'Clube Seis', [etapa('Acórdão - PSS', 'Finalizado', { sancao: 'Advertência' })]),
  ]);
  const resumo = JSON.parse(JSON.stringify(lista.map((r) => [r.relator, r.total, r.comRelator, r.aguardando, r.julgados, r.recursos])));
  assert.deepEqual(resumo, [['Ana Prado', 3, 2, 0, 1, 1], ['Bruno Lima', 2, 0, 1, 1, 0], ['Relator não definido', 1, 1, 0, 0, 0]]);
  assert.deepEqual(JSON.parse(JSON.stringify(lista[0].itens.map((i) => `${i.caso}:${i.rito}:${i.situacao}`))), ['1:original:julgado', '2:original:com-relator', '4:recurso:com-relator']);
});

test('casos por relator: o mesmo caso na 1ª instância e no recurso conta um caso e duas distribuições', () => {
  const lista = contexto.julgCasosPorRelator([{ caso: '9', clube: 'Clube Nove', serie: 'B', origem: 'Denúncia', rows: [
    etapa('Despacho do Relator', 'Finalizado', { responsavel: 'Ana Prado' }), etapa('Acórdão - PSO', 'Finalizado', { sancao: 'Multa' }),
    etapa('Despacho do Relator - Recursal', 'Finalizado', { responsavel: 'Ana Prado' }), etapa('Plenário - Recursal', 'Finalizado', { sancao: 'Recurso desprovido' }),
  ] }]);
  assert.deepEqual(JSON.parse(JSON.stringify([lista[0].total, lista[0].julgados, lista[0].recursos, lista[0].itens.length])), [1, 2, 1, 2]);
});
