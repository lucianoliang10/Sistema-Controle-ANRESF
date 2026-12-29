const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Novo Início: três blocos de até dez linhas, "Rever ou encerrar", escopo por
// perfil e contagem por responsável. Casos, clubes e pessoas inventados; as
// datas são relativas a hoje.
let perfil = 'adm';
let usuario = 'Ana Prado';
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
  ehGestorOuAdmin: () => perfil === 'adm' || perfil === 'gestor',
  perfilLabel: () => ({ adm: 'Administrador', gestor: 'Gestor', analista: 'Analista' }[perfil]),
  nomeAtual: () => usuario, emailAtual: () => '',
  dadosTarefas: [], dadosFluxograma: [],
};
vm.createContext(contexto);
for (const arquivo of ['js/pendencias-nucleo.js', 'js/panels/pendencias.js', 'js/panels/inicio.js']) vm.runInContext(fs.readFileSync(arquivo, 'utf8'), contexto);
const c = contexto;
const j = (x) => JSON.parse(JSON.stringify(x));
const filtros = vm.runInContext('prazosFiltros', contexto);
const escopo = (v) => vm.runInContext(`inicioEscopoEscolhido = ${JSON.stringify(v)}`, contexto);

const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const br = (n) => { const d = dia(n); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };
const iso = (n) => { const d = dia(n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const F = 'Finalizado', A = 'Pendente ANRESF', C = 'Pendente Clube', E = 'Aguardando etapa anterior';
let id = 1;
function caso(n, lista) {
  return lista.map(([nome, status, prazo, responsavel], i) => {
    const row = { etapa_banco_id: id++, caso_banco_id: n, casoRaiz: String(n), numero_caso: n, clube: `Clube ${n}`, serie: 'A', origem: 'Solvência', etapa: nome, ordem: i + 1,
      prazoFinal: prazo === undefined || prazo === null ? '' : br(prazo), statusEtapa: status, statusCaso: 'Em andamento', responsavel: responsavel || null };
    c.dadosFluxograma.push(row); return row;
  });
}
const tarefa = (row, responsavel, prazo) => c.dadosTarefas.push({ id: id++, etapa_id: row.etapa_banco_id, numero_caso: row.numero_caso, clube: row.clube, origem: row.origem, serie: row.serie, nome_etapa: row.etapa,
  responsavel, status_tarefa: 'Pendente', data_final: prazo === null ? null : iso(prazo) });

// Com a equipe (UT): vencidas há até 30 dias, hoje, até 7 dias; depois disso, "no prazo"
[[1, -30, 'Ana Prado'], [2, -5, 'Bia Reis'], [3, 0, 'Ana Prado'], [4, 7, 'Bia Reis'], [5, 8, 'Ana Prado'], [6, null, 'Bia Reis']].forEach(([n, prazo, quem]) => caso(n, [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', A, prazo, quem], ['Despacho de Distribuição', E, -3]]));
// Vencidas há mais de 30 dias: rever, com quem estiverem
caso(7, [['Parecer Técnico', A, -31, 'Ana Prado']]);
caso(8, [['Despacho do Relator', A, -90, 'Caio Luz']]);
// Com o clube: 12 prazos de defesa em tarefa da equipe, e uma etapa "Pendente Clube" vencida
for (let i = 0; i < 12; i++) tarefa(caso(20 + i, [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', E]])[0], i % 2 ? 'Bia Reis' : 'Ana Prado', 12 - i);
caso(40, [['Manifestação do Clube', C, -2]]);
// Com quem decide
caso(50, [['Despacho de Distribuição', A, 3]]);
caso(51, [['Despacho do Relator', A, -4, 'Caio Luz']]);
caso(52, [['Acórdão - PSO', A]]);
// Defesa do clube já vencida: volta para a equipe
tarefa(caso(60, [['Auto de Infração - PSO', F], ['Parecer Técnico Conclusivo', E]])[0], 'Bia Reis', -1);

const blocosDe = (lista) => j(Object.fromEntries(Object.entries(c.inicioBlocos(lista)).map(([k, l]) => [k, l.map((p) => Number(p.numero))])));

test('cada pendência cai em um bloco só, e a soma dos blocos é o total', () => {
  const todas = c.pendenciasTodas();
  const blocos = c.inicioBlocos(todas);
  assert.equal(todas.length, c.pendenciasResumo(c.pendencias()).pendencias);
  assert.equal(Object.values(blocos).reduce((n, l) => n + l.length, 0), todas.length);
  assert.deepEqual(blocosDe(todas), {
    urgente: [1, 2, 60, 3, 4],
    clube: [40, 31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20],
    decisao: [51, 50, 52],
    rever: [8, 7],
    'no-prazo': [5, 6],
  });
});

test('regra dos blocos: 30 dias de atraso ainda é vencida; 31 vai para rever; 7 dias é urgente; 8 não', () => {
  const p = (dono, dias) => c.inicioBlocoDe({ dono, dias });
  assert.deepEqual(j([p('UT', -31), p('UT', -30), p('UT', 0), p('UT', 7), p('UT', 8), p('UT', null)]), ['rever', 'urgente', 'urgente', 'urgente', 'no-prazo', 'no-prazo']);
  assert.deepEqual(j([p('Clube', -2), p('Clube', 3), p('Clube', null), p('Clube', -31)]), ['clube', 'clube', 'clube', 'rever']);
  assert.deepEqual(j(['Presidência', 'Relator', 'Turma', 'Plenário', 'Comissão Especial'].map((d) => p(d, 2))), ['decisao', 'decisao', 'decisao', 'decisao', 'decisao']);
  assert.equal(p('Relator', -90), 'rever');
});

test('bloco na tela: até dez linhas por prazo, os dois números e "ver todas"', () => {
  escopo('equipe');
  const todas = c.pendenciasTodas();
  const blocos = c.inicioBlocos(todas);
  const def = (k) => vm.runInContext('INICIO_BLOCOS', contexto).find((b) => b.key === k);
  const clube = c.inicioBlocoHtml(def('clube'), blocos.clube, true);
  assert.equal((clube.match(/class="inicio-item /g) || []).length, 10);
  assert.match(clube, /<h3>Aguardando o clube<\/h3>/);
  assert.match(clube, /<b>13<\/b> pendências em 13 casos/);
  assert.match(clube, /data-inicio-bloco="clube">Ver todas as 13/);
  assert.match(clube, /Mostrando as 10 de prazo mais próximo/);
  assert.ok(clube.indexOf('data-numero="40"') < clube.indexOf('data-numero="31"'), 'a vencida vem primeiro');
  assert.doesNotMatch(clube, /data-numero="20"/, 'a de prazo mais distante fica para o "ver todas"');
  assert.match(clube, /Prazo de defesa · Auto de Infração - PSO/);
  const urgente = c.inicioBlocoHtml(def('urgente'), blocos.urgente, true);
  assert.equal((urgente.match(/class="inicio-item /g) || []).length, 5);
  assert.match(urgente, /<h3>Venceu ou vence em 7 dias<\/h3>/);
  assert.match(urgente, /data-inicio-bloco="urgente">Abrir a lista/);
  assert.doesNotMatch(urgente, /Mostrando as 10/);
  const decisao = c.inicioBlocoHtml(def('decisao'), blocos.decisao, true);
  assert.match(decisao, /inicio-item-quem">Relator · Caio Luz</);
  assert.match(decisao, /inicio-item-quem">Presidência</);
  const vazio = c.inicioBlocoHtml(def('decisao'), [], true);
  assert.match(vazio, /Nenhuma pendência/);
  assert.doesNotMatch(vazio, /inicio-ver-todas/);
});

test('"Rever ou encerrar" fica recolhido, fora do bloco de vencidas; o resto da equipe vira uma linha', () => {
  escopo('equipe');
  const html = c.inicioBlocosHtml(c.pendenciasTodas());
  const rever = html.slice(html.indexOf('<details class="inicio-rever"'));
  assert.match(rever, /^<details class="inicio-rever" data-inicio-rever data-inicio-bloco-total="2">/);
  assert.match(rever, /Rever ou encerrar<\/b> <span>2 pendências em 2 casos com atraso de mais de 30 dias/);
  const urgente = html.slice(html.indexOf('data-inicio-bloco-card="urgente"'), html.indexOf('data-inicio-bloco-card="clube"'));
  assert.doesNotMatch(urgente, /data-numero="7"|data-numero="8"/);
  assert.match(html, /Com a equipe, no prazo<\/b> <span>2 pendências em 2 casos, com prazo além de 7 dias ou sem prazo/);
  assert.match(html, /data-inicio-bloco="no-prazo"/);
  assert.equal((html.match(/data-inicio-bloco-card=/g) || []).length, 3, 'três blocos');
});

test('escopo: administrador e gestor abrem na equipe; os demais, em "só as minhas"; todos podem trocar', () => {
  escopo('');
  const total = c.pendenciasTodas().length;
  perfil = 'adm'; assert.equal(c.inicioEscopo(), 'equipe'); assert.equal(c.pendenciasDoPerfil().length, total);
  perfil = 'gestor'; assert.equal(c.inicioEscopo(), 'equipe'); assert.equal(c.pendenciasDoPerfil().length, total);
  perfil = 'analista'; usuario = 'Bia Reis';
  assert.equal(c.inicioEscopo(), 'minhas');
  const minhas = c.pendenciasDoPerfil();
  assert.ok(minhas.length > 0 && minhas.every((p) => p.responsavel === 'Bia Reis'));
  assert.deepEqual(blocosDe(minhas), { urgente: [2, 60, 4], clube: [31, 29, 27, 25, 23, 21], decisao: [], rever: [], 'no-prazo': [6] });
  assert.match(c.inicioRenderHero(minhas, total), /Estas são as suas pendências em aberto\. Com você: <strong>10 pendências em 10 casos<\/strong>, 2 vencidas em 2 casos\./);
  assert.match(c.inicioEscopoHtml(), /data-inicio-escopo="minhas" aria-pressed="true"/);
  escopo('equipe'); // o analista escolhe ver a equipe
  assert.equal(c.pendenciasDoPerfil().length, total);
  assert.match(c.inicioEscopoHtml(), /data-inicio-escopo="equipe" aria-pressed="true"/);
  perfil = 'gestor'; usuario = 'Ana Prado'; escopo('minhas'); // o gestor escolhe só as dele
  assert.ok(c.pendenciasDoPerfil().every((p) => p.responsavel === 'Ana Prado'));
  assert.doesNotMatch(c.inicioBlocosHtml(c.pendenciasDoPerfil()), /data-inicio-resp/, 'em "só as minhas" não há contagem por responsável');
  perfil = 'adm'; escopo('');
});

test('visão da equipe: contagem por responsável nas colunas dos blocos, somando o total', () => {
  escopo('equipe');
  const todas = c.pendenciasTodas();
  const linhas = c.inicioPorResponsavel(todas);
  const de = (nome) => { const l = linhas.find((x) => x.responsavel === nome); return [l.urgente, l.clube, l.decisao, l.rever, l['no-prazo'], l.total]; };
  assert.deepEqual(j(linhas.map((l) => l.responsavel)), ['Ana Prado', 'Bia Reis', 'Caio Luz', 'Não definido', 'Clube'], 'quem tem mais coisa vencida ou a rever vem primeiro; no empate, o total e o nome');
  assert.deepEqual(de('Ana Prado'), [2, 6, 0, 1, 1, 10]);
  assert.deepEqual(de('Bia Reis'), [3, 6, 0, 0, 1, 10]);
  assert.deepEqual(de('Caio Luz'), [0, 0, 1, 1, 0, 2]);
  assert.deepEqual(de('Clube'), [0, 1, 0, 0, 0, 1], 'etapa do clube sem responsável');
  assert.deepEqual(de('Não definido'), [0, 0, 2, 0, 0, 2]);
  assert.equal(linhas.reduce((n, l) => n + l.total, 0), todas.length);
  const html = c.inicioResponsaveisHtml(linhas, ['Bia Reis']);
  assert.match(html, /<tr class="ativa">\s*<th scope="row"><button type="button" data-inicio-responsavel="Bia Reis" aria-pressed="true"/);
  assert.match(html, /<tfoot><tr><th scope="row">Total<\/th><td class="num ">5<\/td><td class="num ">13<\/td><td class="num ">3<\/td><td class="num ">2<\/td><td class="num ">2<\/td><td class="num total">25<\/td>/);
  assert.match(c.inicioBlocosHtml(todas), /data-inicio-resp/);
});

test('filtros recolhidos: fora da tela até abrir; a barra conta os ativos; sem a caixa "Só as minhas"', () => {
  escopo('equipe');
  const doPerfil = c.pendenciasDoPerfil();
  assert.equal(c.inicioRenderFiltro(doPerfil, doPerfil.length), '');
  assert.match(c.inicioBarraHtml(doPerfil.length), /data-inicio-filtros aria-expanded="false">Filtros </);
  // O seletor de visão continua no Início: Blocos, Colunas e Cartões.
  assert.match(c.inicioBarraHtml(doPerfil.length), /data-inicio-vista="blocos" aria-pressed="true"[^>]*>Blocos<\/button><button[^>]*data-inicio-vista="colunas" aria-pressed="false"[^>]*>Colunas<\/button><button[^>]*data-inicio-vista="cartoes" aria-pressed="false"[^>]*>Cartões</);
  assert.match(c.inicioBarraHtml(doPerfil.length), /data-inicio-exportar/);
  filtros.clubes = ['Clube 1', 'Clube 2']; filtros.janela = 'prox7';
  assert.equal(c.inicioFiltrosAtivos(), 3);
  assert.match(c.inicioBarraHtml(3), /Filtros <b>3<\/b>/);
  assert.match(c.inicioBarraHtml(3), /data-inicio-limpar/);
  vm.runInContext('inicioFiltrosAbertos = true', contexto);
  const aberto = c.inicioRenderFiltro(doPerfil, 3);
  assert.match(aberto, /aria-label="Filtros das pendências"/);
  assert.match(aberto, /data-prazo-multi="responsaveis"/);
  assert.doesNotMatch(aberto, /prazos-somente-minhas/);
  escopo('minhas');
  assert.doesNotMatch(c.inicioRenderFiltro(doPerfil, 3), /data-prazo-multi="responsaveis"/, 'em "só as minhas" não há filtro por responsável');
  vm.runInContext('inicioFiltrosAbertos = false', contexto);
  c.limparFiltrosPrazos(); escopo('');
  assert.doesNotMatch(c.inicioBarraHtml(5, { blocos: false }), /data-inicio-exportar|data-inicio-vista/, 'na lista, o seletor e o Excel ficam na barra da tabela');
});

test('"ver todas" abre a lista completa do bloco; "todas" mostra tudo', () => {
  escopo('equipe');
  const todas = c.pendenciasTodas();
  assert.equal(c.inicioListaDoBloco(todas, 'clube').length, 13);
  assert.equal(c.inicioListaDoBloco(todas, 'rever').length, 2);
  assert.equal(c.inicioListaDoBloco(todas, 'todas').length, todas.length);
  assert.equal(c.inicioListaDoBloco(todas, '').length, todas.length);
  assert.equal(c.inicioTituloLista('decisao').title, 'Aguardando decisão');
  assert.equal(c.inicioTituloLista('todas').title, 'Todas as pendências');
  vm.runInContext('inicioBlocoAberto = "clube"', contexto);
  assert.match(c.inicioListaHeadHtml(c.inicioListaDoBloco(todas)), /data-inicio-bloco=""[^>]*>.*Voltar ao Início<\/button>[\s\S]*<h3>Aguardando o clube <span class="inicio-grupo-cont">13 pendências em 13 casos<\/span>/);
  vm.runInContext('inicioBlocoAberto = ""', contexto);
  escopo('');
});

test('visão em colunas no Início: o seletor abre a lista de tudo e a escolha vira o padrão da tela', () => {
  escopo('equipe');
  assert.equal(vm.runInContext('inicioModo', contexto), 'blocos');
  assert.equal(c.inicioBlocoPadrao(), '');
  // Na lista de tudo, o seletor oferece voltar aos blocos; na lista de um bloco, não.
  assert.match(c.inicioBarraVista(5, { blocos: true }), /data-inicio-vista="blocos" aria-pressed="false"[^>]*>Blocos<[\s\S]*data-inicio-vista="colunas" aria-pressed="true"/);
  assert.doesNotMatch(c.inicioBarraVista(5), /data-inicio-vista="blocos"/);
  // Com a tela aberta em lista, "todas" é o Início: sem botão de voltar.
  vm.runInContext('inicioModo = "lista"; inicioBlocoAberto = inicioBlocoPadrao()', contexto);
  assert.equal(vm.runInContext('inicioBlocoAberto', contexto), 'todas');
  assert.doesNotMatch(c.inicioListaHeadHtml(c.pendenciasTodas()), /Voltar ao Início/);
  c.inicioAbrirLista('clube');
  assert.match(c.inicioListaHeadHtml(c.inicioListaDoBloco(c.pendenciasTodas())), /Voltar ao Início/);
  c.inicioFecharLista();
  assert.equal(vm.runInContext('inicioBlocoAberto', contexto), 'todas', 'fechar a lista de um bloco volta ao padrão escolhido');
  vm.runInContext('inicioModo = "blocos"; inicioBlocoAberto = ""', contexto);
  escopo('');
});

test('sem pendências: aviso de tudo em dia, com a dica da equipe para quem está em "só as minhas"', () => {
  escopo('minhas');
  assert.match(c.inicioBlocosHtml([]), /Tudo em dia![\s\S]*Em "Equipe" aparecem as de todos\./);
  escopo('equipe');
  assert.match(c.inicioBlocosHtml([]), /Não há pendências em aberto com estes filtros\./);
  escopo('');
});
