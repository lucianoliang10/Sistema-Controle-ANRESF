const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Página do caso: topo (resumo, com quem está, próximo prazo, próxima ação),
// etapas finalizadas em uma linha, etapas futuras recolhidas e menu "…".
// Casos, clubes e pessoas inventados; datas relativas a hoje.
const semAcento = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const contexto = {
  console: { ...console, log: () => {}, error: () => {} },
  sancaoHtmlEtapa: () => '',
  document: { addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] },
  window: { confirm: () => true },
  localStorage: (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })(),
  fetch: () => new Promise(() => {}),
  navItems: [],
  valor: (v, fb = '—') => (v === null || v === undefined || String(v).trim() === '' ? fb : v),
  esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  groupBy: (arr, fn) => arr.reduce((m, x) => { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); return m; }, new Map()),
  normStatus: (s) => semAcento(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  isFinalizada: (row) => semAcento(row.statusEtapa) === 'finalizado',
  compararCaso: (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }),
  numeroCaso: (row) => String(row.casoRaiz || row.numero_caso || 'Caso'),
  casoDaEtapa: (row) => (row.ramo ? `${row.casoRaiz}.${row.ramo}` : String(row.casoRaiz)),
  ordemNumero: (row) => Number(row.ordem || 0),
  stageSort: (a, b) => String(a.ramo || '').localeCompare(String(b.ramo || '')) || (a.ordem - b.ordem),
  currentRows: (rows) => { const o = [...rows].sort((a, b) => a.ordem - b.ordem); return o.find((r) => semAcento(r.statusEtapa) !== 'finalizado') || o[o.length - 1] || {}; },
  stepClass: (row) => `step ${semAcento(row.statusEtapa) === 'finalizado' ? 'finalizado' : 'pendente'}`,
  documento: (row) => row.id || 'Sem ID',
  responsavel: () => 'ANRESF',
  statusPill: (status) => `<span class="pill">${status || '—'}</span>`,
  origemPill: (o) => `<span class="pill">${o || ''}</span>`,
  seriePill: (s) => `<span class="pill">${s || ''}</span>`,
  plural: (n, um, varios) => `${n} ${n === 1 ? um : varios}`,
  isoToBrDate: (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; },
  brToIsoDate: (brData) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(brData || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; },
  dataOrdenavel: (brData) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(brData || ''); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0; },
  tarefaFinalizada: (t) => semAcento(t.status_tarefa) === 'concluida',
  termoBusca: '',
  filtroStatus: 'todos',
  dadosFluxograma: [],
  dadosTarefas: [],
};
contexto.tarefasDaEtapa = (id) => contexto.dadosTarefas.filter((t) => String(t.etapa_id) === String(id));
vm.createContext(contexto);
for (const arquivo of ['js/pendencias-nucleo.js', 'js/panels/fluxograma.js']) vm.runInContext(fs.readFileSync(arquivo, 'utf8'), contexto);
const c = contexto;
const rodar = (codigo) => vm.runInContext(codigo, contexto);

const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const br = (n) => { const d = dia(n); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };
const iso = (n) => { const d = dia(n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const F = 'Finalizado', A = 'Pendente ANRESF', E = 'Aguardando etapa anterior';

// Caso 701 (Clube Aurora): duas etapas finalizadas, uma pendente da UT e duas futuras.
function montarCaso() {
  const base = { caso_banco_id: 71, casoRaiz: '701', numero_caso: 701, clube: 'Clube Aurora', serie: 'A', origem: 'Solvência', periodo: '2026', statusCaso: 'Em andamento', observacaoCaso: 'Obs. inventada' };
  const rows = [
    { ...base, etapa_banco_id: 1, ordem: 1, etapa: 'Auto de Infração', id: '701/2026', statusEtapa: F, dataEnvio: br(-40), enviadaEm: br(-38), doc: 'https://exemplo.invalid/auto.pdf' },
    { ...base, etapa_banco_id: 2, ordem: 2, etapa: 'Manifestação do Clube', id: '701/2026', statusEtapa: F, dataEnvio: br(-30), enviadaEm: '' },
    { ...base, etapa_banco_id: 3, ordem: 3, etapa: 'Parecer Técnico', id: '701/2026', statusEtapa: A, dataEnvio: br(-20), prazoFinal: br(5), responsavel: 'Ana Prado' },
    { ...base, etapa_banco_id: 4, ordem: 4, etapa: 'Despacho de Distribuição', id: '701/2026', statusEtapa: E, dataEnvio: br(-10) },
    { ...base, etapa_banco_id: 5, ordem: 5, etapa: 'Acórdão', id: '701/2026', statusEtapa: E, dataEnvio: br(-5) },
  ];
  c.dadosFluxograma = rows;
  c.dadosTarefas = [];
  c.casoSelecionado = '701';
  c.filtroStatus = 'todos';
  c.termoBusca = '';
  rodar('fluxMostrarFuturas = false; fluxFinalizadasAbertas = false; fluxEtapasExpandidas.clear(); fluxMaisDadosAberto = false;');
  return rows;
}

test('cabeçalho: quatro botões à vista e o resto no menu "…", com os mesmos ids', () => {
  const rows = montarCaso();
  const hero = c.renderHero(rows);
  const foraDoMenu = hero.replace(/<details class="acoes-menu">[\s\S]*?<\/details>/, '');
  for (const id of ['flux-new-case', 'flux-new-step', 'flux-sancoes-caso', 'flux-resumo-caso']) assert.match(foraDoMenu, new RegExp(`id="${id}"`), `${id} segue à vista`);
  const menu = /<details class="acoes-menu">[\s\S]*?<\/details>/.exec(hero)[0];
  for (const id of ['flux-edit-case', 'flux-duplicate-case', 'flux-delete-case', 'flux-copy']) {
    assert.match(menu, new RegExp(`id="${id}"`), `${id} está no menu`);
    assert.doesNotMatch(foraDoMenu, new RegExp(`id="${id}"`));
  }
  assert.equal((menu.match(/data-status-caso="/g) || []).length, 4, 'os quatro status do caso');
  assert.match(menu, /class="acoes-item marcado" data-status-caso="Em andamento"/, 'o status atual vem marcado');
  assert.doesNotMatch(menu, /id="flux-edit-case" disabled/);
});

test('caso sem registro no banco: itens do menu desabilitados e sem troca de status', () => {
  const menu = c.casoMenuHtml([{ casoRaiz: '9', etapa: 'X' }]);
  assert.match(menu, /id="flux-edit-case" disabled/);
  assert.match(menu, /id="flux-delete-case" disabled/);
  assert.doesNotMatch(menu, /data-status-caso/);
});

test('menu da etapa: editar, os status com o atual marcado e excluir', () => {
  const menu = c.etapaMenuHtml({ etapa_banco_id: 7, etapa: 'Defesa', statusEtapa: 'Pendente Clube' });
  assert.match(menu, /data-acao-etapa="editar" data-etapa-id="7"/);
  assert.match(menu, /class="acoes-item perigo excluir-step" data-acao-etapa="excluir" data-etapa-id="7"/);
  assert.match(menu, /class="acoes-item edit-step" data-acao-etapa="editar"/, 'as classes antigas seguem nos itens');
  assert.equal((menu.match(/data-status-novo="/g) || []).length, 4);
  assert.match(menu, /class="acoes-item marcado" data-status-novo="Pendente Clube" data-etapa-id="7" data-status-anterior="Pendente Clube"/);
  assert.match(menu, /data-status-novo="Finalizado" data-etapa-id="7" data-status-anterior="Pendente Clube"/);
  // status fora da lista padrão não some
  const fora = c.etapaMenuHtml({ etapa_banco_id: 7, etapa: 'X', statusEtapa: 'Em diligência' });
  assert.equal((fora.match(/data-status-novo="/g) || []).length, 5);
  assert.equal(c.etapaMenuHtml({ etapa: 'sem id' }), '', 'etapa sem id de banco não tem menu');
});

test('menu da tarefa: finalizada só pode ser excluída', () => {
  const aberta = c.tarefaMenuHtml({ id: 3 }, false);
  assert.match(aberta, /data-acao-tarefa="editar" data-tarefa-id="3"/);
  assert.match(aberta, /data-acao-tarefa="finalizar" data-tarefa-id="3"/);
  const fechada = c.tarefaMenuHtml({ id: 3 }, true);
  assert.doesNotMatch(fechada, /data-acao-tarefa="(editar|finalizar)"/);
  assert.match(fechada, /data-acao-tarefa="excluir"/);
});

test('etapa finalizada vira uma linha com número, nome, data e anexo; a seta abre o cartão inteiro', () => {
  const rows = montarCaso();
  const linha = c.renderStep(rows[0], rows[2], false);
  assert.match(linha, /step-compacta step-clickable" data-etapa-id="1"/);
  assert.match(linha, /<span class="step-id">701\/2026<\/span>/);
  assert.match(linha, />Auto de Infração<\/span>/);
  assert.ok(linha.includes(`>${br(-38)}</span>`), 'data de envio');
  assert.match(linha, /class="step-anexo" href="https:\/\/exemplo\.invalid\/auto\.pdf"/);
  assert.match(linha, /data-etapa-expandir="1" aria-expanded="false"/);
  assert.doesNotMatch(linha, /side-list/);
  // sem data de envio, vale o início; sem anexo, sem clipe
  const semEnvio = c.renderStep(rows[1], rows[2], true);
  assert.ok(semEnvio.includes(`>${br(-30)}</span>`));
  assert.doesNotMatch(semEnvio, /step-anexo/);
  assert.match(semEnvio, /Ramificação/, 'origem de ramificação fica marcada na linha');
  // expandida: cartão inteiro, com a seta para recolher
  rodar('fluxEtapasExpandidas.add("1")');
  const inteiro = c.renderStep(rows[0], rows[2], false);
  assert.doesNotMatch(inteiro, /step-compacta/);
  assert.match(inteiro, /side-list/);
  assert.match(inteiro, /data-etapa-expandir="1" aria-expanded="true"/);
});

test('botão do fluxo expande e recolhe todas as etapas finalizadas; a seta muda só uma', () => {
  const rows = montarCaso();
  const compactas = () => rows.filter((r) => c.fluxEtapaCompacta(r)).map((r) => r.etapa_banco_id);
  assert.match(c.fluxBotaoFinalizadasHtml(rows), /id="flux-finalizadas" aria-pressed="false"[^>]*>Expandir etapas finalizadas \(2\)</);
  assert.deepEqual(compactas(), [1, 2]);
  rodar('fluxFinalizadasAbertas = true');
  assert.match(c.fluxBotaoFinalizadasHtml(rows), /aria-pressed="true"[^>]*>Recolher etapas finalizadas</);
  assert.deepEqual(compactas(), [], 'todas com o cartão inteiro');
  assert.match(c.renderStep(rows[0], rows[2], false), /data-etapa-expandir="1" aria-expanded="true"/);
  rodar('fluxEtapasExpandidas.add("2")'); // a seta da etapa 2, com tudo expandido, recolhe só ela
  assert.deepEqual(compactas(), [2]);
  rodar('fluxFinalizadasAbertas = false; fluxEtapasExpandidas.clear()');
  assert.deepEqual(compactas(), [1, 2]);
  assert.equal(c.fluxBotaoFinalizadasHtml(rows.slice(2)), '', 'caso sem etapa finalizada não tem o botão');
});

test('tarefa aberta em etapa finalizada aparece na linha', () => {
  const rows = montarCaso();
  c.dadosTarefas = [{ id: 1, etapa_id: 2, numero_caso: 701, status_tarefa: 'Pendente', data_final: iso(3) }, { id: 2, etapa_id: 2, numero_caso: 701, status_tarefa: 'Concluída' }];
  assert.match(c.renderStep(rows[1], rows[2], false), /1 tarefa aberta/);
  assert.doesNotMatch(c.renderStep(rows[0], rows[2], false), /tarefa aberta/);
});

test('etapa pendente: cartão inteiro, status fixo e menu no lugar dos botões', () => {
  const rows = montarCaso();
  const cartao = c.renderStep(rows[2], rows[2], false);
  assert.doesNotMatch(cartao, /step-compacta|<select|mini-action|data-etapa-expandir/);
  assert.match(cartao, /<span class="pill">Pendente ANRESF<\/span>/);
  assert.match(cartao, /class="acoes-menu"/);
  assert.match(cartao, /data-status-novo="Finalizado" data-etapa-id="3"/);
});

test('etapas futuras ficam fora da tela até pedir; filtro e busca mandam mais', () => {
  const rows = montarCaso();
  const ids = () => Array.from(c.fluxEtapasVisiveis(rows), (r) => r.etapa_banco_id);
  assert.deepEqual(ids(), [1, 2, 3]);
  assert.match(c.fluxBotaoFuturasHtml(rows), /id="flux-futuras" aria-pressed="false">Mostrar etapas futuras \(2\)/);
  rodar('fluxMostrarFuturas = true');
  assert.deepEqual(ids(), [1, 2, 3, 4, 5]);
  assert.match(c.fluxBotaoFuturasHtml(rows), /aria-pressed="true">Ocultar etapas futuras/);
  rodar('fluxMostrarFuturas = false');
  c.termoBusca = 'acórdão';
  assert.deepEqual(ids(), [5], 'a busca acha etapa futura');
  assert.equal(c.fluxBotaoFuturasHtml(rows), '', 'com busca, o botão sai');
  c.termoBusca = '';
  // caso só de etapas futuras mostra todas
  const soFuturas = rows.slice(3);
  assert.deepEqual(Array.from(c.fluxEtapasVisiveis(soFuturas), (r) => r.etapa_banco_id), [4, 5]);
  assert.equal(c.fluxBotaoFuturasHtml(soFuturas), '');
  // caso sem etapa futura não tem botão
  assert.equal(c.fluxBotaoFuturasHtml(rows.slice(0, 3)), '');
});

test('fluxo: finalizadas seguidas dividem uma coluna; a pendente e a expandida têm coluna própria', () => {
  const rows = montarCaso();
  const grade = (lista) => Array.from(c.montarGradeFluxo(rows, lista), (x) => (x.tipo === 'pilha' ? `pilha(${x.rows.map((r) => r.etapa_banco_id).join(',')})@${x.coluna}` : x.tipo === 'card' ? `card(${x.row.etapa_banco_id})@${x.coluna}` : x.tipo));
  assert.deepEqual(grade(rows.slice(0, 3)), ['pilha(1,2)@1', 'seta', 'card(3)@3']);
  rodar('fluxEtapasExpandidas.add("2")');
  assert.deepEqual(grade(rows.slice(0, 3)), ['pilha(1)@1', 'seta', 'card(2)@3', 'seta', 'card(3)@5']);
  rodar('fluxEtapasExpandidas.clear()');
  // ramificação que nasce de uma etapa da pilha desce da coluna da pilha
  const ramo = { ...rows[1], etapa_banco_id: 9, ramo: 'A', ramo_origem_id: 2, ordem: 1, etapa: 'Pedido de Reconsideração', statusEtapa: A };
  const comRamo = Array.from(c.montarGradeFluxo(rows, [...rows.slice(0, 3), ramo]));
  const seta = comRamo.find((x) => x.tipo === 'seta-baixo');
  const filho = comRamo.find((x) => x.tipo === 'card' && x.row.etapa_banco_id === 9);
  assert.deepEqual([seta.coluna, filho.coluna, filho.linha], [1, 1, 3]);
  const html = c.renderFlow(rows);
  assert.match(html, /class="flow-cell flow-pilha" style="grid-column:1;grid-row:1"/);
  assert.match(html, /grid-template-columns:460px 44px 372px/);
  assert.doesNotMatch(html, /Despacho de Distribuição/, 'etapa futura não entra no fluxo');
});

test('topo do caso: com quem está, próximo prazo e próxima ação saem da mesma pendência', () => {
  const rows = montarCaso();
  const html = c.renderResumo(rows);
  assert.match(html, /data-com-quem="UT"><span>Com quem está<\/span><strong>UT<\/strong>/);
  assert.match(html, new RegExp(`data-proximo-prazo="${iso(5)}"`));
  assert.match(html, /<small class="meta-sub">Parecer Técnico<\/small>/, 'diz de qual etapa é o prazo');
  assert.match(html, /data-proxima-acao><span>Próxima ação<\/span><strong>Concluir Parecer Técnico<\/strong><small class="meta-sub">Responsável: Ana Prado<\/small>/);
  assert.match(html, /class="caso-link abrir-tarefas" data-etapa-id="3"/);
  assert.match(html, /<details class="caso-mais">/, 'os demais dados começam recolhidos');
  for (const rotulo of ['Status do caso', 'Etapa atual', 'Tempo do caso', 'Início do caso', 'Prazo final máximo', 'Sanções preenchidas']) assert.ok(html.includes(`<span>${rotulo}</span>`), rotulo);
  assert.match(html, /Obs\. inventada/);
  assert.doesNotMatch(html, /Resumo operacional/);
});

test('próxima ação: clube, outro dono, tarefa e caso sem pendência', () => {
  const acao = (situacao) => { const r = c.fluxProximaAcao(situacao); return [r.texto, r.quem, r.etapaId]; };
  const row = { etapa: 'Ofício de Intimação' };
  assert.deepEqual(acao({ com: 'Clube', principal: { tipo: 'Tarefa', dono: 'Clube', prazoDoClube: 'defesa', etapaId: 8, responsavel: 'Clube', row } }), ['Aguardar a defesa do clube', '', 8]);
  assert.deepEqual(acao({ com: 'Clube', principal: { tipo: 'Tarefa', dono: 'Clube', prazoDoClube: 'decisao', etapaId: 8, row } }), ['Aguardar o clube cumprir a decisão', '', 8]);
  assert.deepEqual(acao({ com: 'Relator', principal: { tipo: 'Etapa', dono: 'Relator', etapaId: 8, responsavel: 'Bruno Lima', row: { etapa: 'Despacho do Relator' } } }), ['Aguardar o Relator: Despacho do Relator', 'Bruno Lima', 8]);
  assert.deepEqual(acao({ com: 'UT', principal: { tipo: 'Tarefa', dono: 'UT', etapaId: 8, responsavel: 'Ana Prado', row, tarefa: { observacao: ' Conferir comprovantes ' } } }), ['Conferir comprovantes', 'Ana Prado', 8]);
  assert.deepEqual(acao({ com: 'UT', principal: { tipo: 'Tarefa', dono: 'UT', etapaId: 8, row, tarefa: {} } }), ['Concluir a tarefa em Ofício de Intimação', '', 8]);
  assert.deepEqual(acao({ com: 'UT', principal: { tipo: 'Tarefa', dono: 'UT', prazoDoClube: 'defesa', vencida: true, etapaId: 8, row } }), ['Prazo de defesa do clube vencido: dar andamento ao caso', '', 8]);
  assert.deepEqual(acao({ com: 'Encerrado', principal: null }), ['Nenhuma: caso encerrado', '', null]);
  assert.deepEqual(acao({ com: 'Clube', principal: null }), ['Acompanhar a regularização da sanção pelo clube', '', null]);
  assert.match(c.fluxProximaAcao({ com: 'Sem pendência registrada', principal: null }).texto, /Nenhuma pendência registrada/);
});

test('resumo escrito aparece no topo; sem resumo, o topo convida a escrever', () => {
  const rows = montarCaso();
  c.abrirResumoCaso = () => {};
  c.resumoDoCaso = () => null;
  const vazio = c.renderResumo(rows);
  assert.match(vazio, /class="caso-resumo-texto vazio">Este caso ainda não tem resumo escrito\./);
  assert.match(vazio, /class="caso-link" data-resumo-editar="701">Escrever o resumo/);
  c.resumoDoCaso = () => ({ trata: 'Caso inventado sobre <parcelas>.', pontos: '', decisao: '', atencao: '' });
  const cheio = c.renderResumo(rows);
  assert.match(cheio, /class="caso-resumo-texto">Caso inventado sobre &lt;parcelas&gt;\.<\/p>/);
  assert.match(cheio, /class="caso-link" data-resumo-abrir="701">Abrir o resumo completo/);
  delete c.resumoDoCaso;
  delete c.abrirResumoCaso;
});

// ---- status do caso pelo menu ----
function prepararStatusCaso() {
  montarCaso();
  const form = { reset() { this.zerado = true; } };
  for (const nome of ['id', 'numero_caso', 'origem', 'periodo', 'clube', 'denunciante', 'serie', 'status_caso', 'observacao']) form[nome] = { value: '' };
  const chamadas = { fetch: [], recargas: 0, mensagens: [], perguntas: [], form };
  c.document.querySelector = (sel) => (sel === '#form-editar-caso' ? form : null);
  c.window.confirm = (texto) => { chamadas.perguntas.push(texto); return chamadas.aceitar !== false; };
  c.fetch = async (url, opts) => { chamadas.fetch.push({ url, corpo: JSON.parse(opts.body) }); return { ok: true, json: async () => ({}) }; };
  c.recarregarFluxograma = async () => { chamadas.recargas += 1; };
  c.carregarCasosParaSelectEtapa = async () => {};
  c.mostrarMensagemFluxograma = (tipo, texto) => chamadas.mensagens.push({ tipo, texto });
  return chamadas;
}

test('status do caso pelo menu: confirma e grava pelo mesmo caminho do "Editar caso", sem mexer nos outros campos', async () => {
  const ch = prepararStatusCaso();
  await c.alterarStatusCaso('Julgado');
  assert.match(ch.perguntas[0], /Mudar o status do Caso 701 de "Em andamento" para "Julgado"\?/);
  assert.equal(ch.fetch.length, 1);
  assert.equal(ch.fetch[0].url, '/api/casos');
  assert.deepEqual(ch.fetch[0].corpo, { acao: 'editar', id: 71, numero_caso: 701, origem: 'Solvência', clube: 'Clube Aurora', periodo: '2026', serie: 'A', status_caso: 'Julgado', observacao: 'Obs. inventada', denunciante: null });
  assert.equal(ch.recargas, 1);
  assert.deepEqual(ch.mensagens[0], { tipo: 'sucesso', texto: 'Caso 701 agora está Julgado.' });
  assert.equal(ch.form.zerado, true, 'o formulário não fica com os dados');
});

test('status do caso pelo menu: recusar a confirmação ou escolher o status atual não grava', async () => {
  const ch = prepararStatusCaso();
  ch.aceitar = false;
  await c.alterarStatusCaso('Finalizado');
  assert.equal(ch.fetch.length, 0);
  ch.aceitar = true;
  await c.alterarStatusCaso('Em andamento');
  assert.equal(ch.fetch.length, 0);
  assert.equal(ch.perguntas.length, 1, 'status igual nem pergunta');
});

test('status do caso pelo menu: erro da API vira mensagem e nada é recarregado', async () => {
  const ch = prepararStatusCaso();
  c.fetch = async () => ({ ok: false, status: 500, json: async () => ({ erro: 'Banco indisponível' }) });
  await c.alterarStatusCaso('Julgado');
  assert.equal(ch.recargas, 0);
  assert.deepEqual(ch.mensagens[0], { tipo: 'erro', texto: 'Banco indisponível' });
});
