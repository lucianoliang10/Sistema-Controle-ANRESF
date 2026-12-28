const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function normStatus(status) {
  return String(status || '').trim().toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-');
}

const contexto = {
  console,
  document: { querySelector: () => null, querySelectorAll: () => [] },
  esc: (value) => String(value ?? ''),
  isFinalizada: (row) => normStatus(row.statusEtapa) === 'finalizado',
  navItems: [],
  normStatus,
  valor: (value, fallback = '—') => value || fallback,
};

vm.createContext(contexto);
vm.runInContext(fs.readFileSync('js/pendencias-nucleo.js', 'utf8'), contexto);
vm.runInContext(fs.readFileSync('js/panels/macro.js', 'utf8'), contexto);

test('mantém em andamento quando existe etapa aberta, mesmo com status do caso finalizado', () => {
  const status = contexto.macroStatusCaso([
    { statusCaso: 'Finalizado', statusEtapa: 'Finalizado' },
    { statusCaso: 'Finalizado', statusEtapa: 'Pendente ANRESF' },
  ]);

  assert.equal(status, 'Em andamento');
});

test('mantém em andamento quando o caso está aberto, mesmo com todas as etapas finalizadas', () => {
  const status = contexto.macroStatusCaso([
    { statusCaso: 'Em andamento', statusEtapa: 'Finalizado' },
    { statusCaso: 'Em andamento', statusEtapa: 'Finalizado' },
  ]);

  assert.equal(status, 'Em andamento');
});

test('finaliza somente quando todas as etapas estão finalizadas', () => {
  const status = contexto.macroStatusCaso([
    { statusCaso: 'Finalizado', statusEtapa: 'Finalizado' },
    { statusCaso: 'Finalizado', statusEtapa: 'Finalizado' },
  ]);

  assert.equal(status, 'Finalizado');
});

test('mantém retorno específico para lista sem etapas', () => {
  assert.equal(contexto.macroStatusCaso([]), 'Sem status');
});

test('acórdão ainda não finalizado não vira sanção decidida', () => {
  assert.equal(contexto.macroSancao([{ etapa: 'Acórdão - PSS', sancao: 'Advertência', statusEtapa: 'Pendente ANRESF' }], 'Em andamento'), '—');
});

test('acórdão finalizado conta mesmo com o caso em andamento (recurso em curso)', () => {
  const rows = [
    { etapa: 'Acórdão - PSS', sancao: 'Advertência + Multa 40k', statusEtapa: 'Finalizado', dataEnvio: '20/07/2026', ordem: 3 },
    { etapa: 'Admissão de Recurso', statusEtapa: 'Finalizado', dataEnvio: '01/08/2026', ordem: 4 },
    { etapa: 'Plenário', sancao: 'Advertência', statusEtapa: 'Pendente ANRESF', dataEnvio: '15/11/2026', ordem: 5 },
  ];
  assert.equal(contexto.macroSancao(rows, 'Em andamento'), 'Advertência + Multa 40k', 'Plenário pendente: vale o acórdão');
  rows[2].statusEtapa = 'Finalizado';
  assert.equal(contexto.macroSancao(rows, 'Em andamento'), 'Advertência', 'Plenário finalizado: a sanção passa a ser a dele');
});

test('exibe sanção decidida quando o caso está finalizado', () => {
  const sancao = contexto.macroSancao([
    { etapa: 'Acórdão - PSS', sancao: 'Advertência', statusEtapa: 'Finalizado' },
  ], 'Finalizado');

  assert.equal(sancao, 'Advertência');
  assert.equal(contexto.macroSancao([{ etapa: 'Notificação', sancao: 'Advertência', statusEtapa: 'Finalizado' }], 'Finalizado'), 'Advertência', 'caso finalizado sem acórdão nomeado: último texto de sanção');
});

test('usa a observação geral do caso e não a observação de uma etapa', () => {
  const observacao = contexto.macroObservacaoCaso([
    { observacaoCaso: 'Acompanhar julgamento', observacao: 'Observação da etapa' },
  ]);

  assert.equal(observacao, 'Acompanhar julgamento');
});

test('exibe marcador quando o caso não possui observação', () => {
  assert.equal(contexto.macroObservacaoCaso([{ observacao: 'Observação da etapa' }]), '—');
});

test('identifica o painel como Processos', () => {
  const hero = contexto.renderMacroHero();

  assert.match(hero, />Processos</);
  assert.match(hero, />Visão dos processos</);
});

test('tabela de casos consolidados: com quem está e próximo prazo; sem a data inicial', () => {
  const caso = {
    caso: '1', titulo: 'Caso 1', clube: 'Clube', serie: 'A', origem: 'PSS',
    status: 'Em andamento', etapaAtual: 'Defesa', pendencia: 'Clube', situacao: 'Prazo de defesa do clube', outrosDonos: ['UT'], aviso: '',
    dataInicial: '01/01/2026', proximoPrazo: '10/01/2026', dias: 9, prazoDe: 'tarefa',
    sancao: '—', observacaoCaso: '—', finalizado: false,
  };
  const tabela = contexto.renderMacroTable([caso], [caso]);

  assert.doesNotMatch(tabela, /Data inicial/);
  assert.doesNotMatch(tabela, /01\/01\/2026/);
  assert.match(tabela, /data-macro-sort="pendencia">Com quem está/);
  assert.match(tabela, /data-macro-sort="proximoPrazoSort">Próximo prazo/);
  assert.match(tabela, /<span class="pill orange">Clube<\/span>/);
  assert.match(tabela, /Prazo de defesa do clube/);
  assert.match(tabela, /\+ UT/);
  assert.match(tabela, /10\/01\/2026<\/span> <span class="days ok">faltam 9d<\/span>/);
  const semPrazo = contexto.renderMacroTable([{ ...caso, pendencia: 'Encerrado', situacao: 'Caso encerrado', outrosDonos: [], proximoPrazo: '—', dias: null }], [caso]);
  assert.match(semPrazo, /<span class="pill green">Encerrado<\/span><\/td>/);
});

test('Decisão de Indeferimento finalizada: caso Finalizado e sanção decidida "Arquivado"', () => {
  const rows = [
    { etapa: 'Denúncia Recebida', statusEtapa: 'Finalizado', statusCaso: 'Em andamento', ordem: 1 },
    { etapa: 'Decisão de Indeferimento', statusEtapa: 'Finalizado', statusCaso: 'Em andamento', dataEnvio: '10/06/2026', ordem: 2 },
  ];
  assert.equal(contexto.macroStatusCaso(rows), 'Finalizado');
  assert.equal(contexto.macroSancao(rows, 'Em andamento'), 'Arquivado');
  rows[1].statusEtapa = 'Pendente ANRESF';
  assert.equal(contexto.macroStatusCaso(rows), 'Em andamento');
  assert.equal(contexto.macroSancao(rows, 'Em andamento'), '—');
});

test('status Julgado: caso aberto, com rótulo próprio', () => {
  const rows = [
    { statusCaso: 'Julgado', statusEtapa: 'Finalizado', etapa: 'Acórdão - PSO', sancao: 'Advertência' },
    { statusCaso: 'Julgado', statusEtapa: 'Finalizado', etapa: 'Auto de Infração - PSO' },
  ];
  assert.equal(contexto.macroStatusCaso(rows), 'Julgado', 'não vira Finalizado mesmo com todas as etapas concluídas');
  assert.equal(contexto.macroStatusCaso([{ statusCaso: 'julgado ', statusEtapa: 'Pendente ANRESF' }]), 'Julgado');
  assert.ok(contexto.macroStatusPill('Julgado').includes('pill purple'));
  assert.ok(contexto.macroStatusPill('Em andamento').includes('pill blue'));
});

test('status Em fase de recurso: caso aberto, com rótulo próprio', () => {
  const rows = [{ statusCaso: 'Em fase de recurso', statusEtapa: 'Finalizado', etapa: 'Admissão de Recurso' }];
  assert.equal(contexto.macroStatusCaso(rows), 'Em fase de recurso', 'não vira Finalizado mesmo com todas as etapas concluídas');
  assert.equal(contexto.macroStatusCaso([{ statusCaso: ' em fase de RECURSO', statusEtapa: 'Pendente ANRESF' }]), 'Em fase de recurso');
  assert.ok(contexto.macroStatusPill('Em fase de recurso').includes('pill orange'));
  assert.ok(contexto.macroStatusPill('Julgado').includes('pill purple'));
});
