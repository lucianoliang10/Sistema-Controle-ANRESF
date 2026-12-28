const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Painel Início › visão em colunas: a tabela de pendências, os grupos de
// urgência e a ordenação por coluna.
const semAcento = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const contexto = {
  console,
  document: { querySelector: () => null, querySelectorAll: () => [] },
  navItems: [],
  valor: (v, fb = '—') => (v === null || v === undefined || v === '' ? fb : v),
  normStatus: (s) => semAcento(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  esc: (s) => String(s),
  compararCaso: (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' }),
  dadosTarefas: [],
  dadosFluxograma: [],
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync('js/pendencias-nucleo.js', 'utf8'), contexto);
vm.runInContext(fs.readFileSync('js/panels/pendencias.js', 'utf8'), contexto);
vm.runInContext(fs.readFileSync('js/panels/inicio.js', 'utf8'), contexto);
const c = contexto;

const grupoDe = (dias) => (!Number.isFinite(dias) ? 'no-date' : (dias < 0 ? 'overdue' : (dias === 0 ? 'today' : 'upcoming')));
const p = (numero, dias, extra = {}) => ({
  tipo: 'Tarefa', etapaId: `e${numero}`, numero, responsavel: 'Ana', casoLabel: `Caso ${numero} · Clube ${numero} · Solvência 2026`, clube: `Clube ${numero}`,
  origem: 'Solvência', serie: 'A', etapaNome: 'Parecer Técnico Conclusivo', detalhe: `Fazer ${numero}`, prazoBr: Number.isFinite(dias) ? '10/12/2026' : '—', grupo: grupoDe(dias), dias, ...extra,
});
const lista = [
  p(30, 5), p(4, -3, { origem: 'Denúncia', casoLabel: 'Caso 4 · Cuiabá x Vitória · Denúncia · 2026', etapaNome: 'Acompanhamento', responsavel: 'Luciano' }),
  p(12, 0, { tipo: 'Etapa', etapaNome: 'Ordem de Cumprimento', detalhe: '' }), p(7, null, { origem: 'DF', responsavel: 'Bia' }), p(21, 2, { serie: '—' }),
];
const numeros = (ls) => Array.from(ls, (x) => x.numero);

test('nome do caso na coluna: sem o número e sem a origem', () => {
  assert.equal(c.inicioNomeCaso(lista[0]), 'Clube 30');
  assert.equal(c.inicioNomeCaso(lista[1]), 'Cuiabá x Vitória', 'na denúncia, denunciante x clube');
  assert.equal(c.inicioNomeCaso({ casoLabel: 'Caso 9', clube: 'Remo' }), 'Remo', 'sem rótulo completo, vale o clube');
});

test('ordenar pelos dias: o mais urgente primeiro, e sem prazo sempre no fim', () => {
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'dias')), [4, 12, 21, 30, 7]);
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'dias', true)), [30, 21, 12, 4, 7], 'invertido, sem prazo continua no fim');
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'prazo')), [4, 12, 21, 30, 7], 'prazo ordena como os dias');
  assert.deepEqual(numeros(lista), [30, 4, 12, 7, 21], 'não mexe na lista original');
});

test('ordenar por texto: caso pelo número, e empate cai na urgência', () => {
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'caso')), [4, 7, 12, 21, 30], 'número, não texto: 4 antes de 12');
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'caso', true)), [30, 21, 12, 7, 4]);
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'origem')), [4, 7, 12, 21, 30], 'Denúncia, DF e as três de Solvência por urgência');
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'etapa')), [4, 12, 21, 30, 7]);
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'partes')), [7, 12, 21, 30, 4], 'Clube 7, 12, 21, 30 e depois Cuiabá x Vitória');
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'serie')), [4, 12, 30, 7, 21], 'série A por urgência; sem série no fim');
  assert.deepEqual(numeros(c.inicioOrdenar(lista, 'responsavel')), [12, 21, 30, 7, 4], 'Ana (por urgência), Bia, Luciano');
});

test('linha da tabela: as colunas pedidas e o que abre o caso', () => {
  const html = c.inicioLinhaHtml(lista[1], false);
  assert.match(html, /<tr class="inicio-linha overdue" data-etapa-id="e4" data-numero="4" tabindex="0"/);
  assert.match(html, /<span class="inicio-card-dias overdue">3d em atraso<\/span>/, 'quantos dias faltam');
  assert.match(html, /<td class="inicio-col-prazo">10\/12\/2026<\/td>/, 'data do prazo');
  assert.match(html, /<td class="inicio-col-caso"><b>Caso 4<\/b><\/td>/);
  assert.match(html, /<td class="inicio-col-partes">Cuiabá x Vitória<\/td>/, 'as partes, em coluna própria');
  assert.match(html, /<td class="inicio-col-origem">Denúncia<\/td>/, 'tipo do caso');
  assert.match(html, /<td class="inicio-col-serie">A<\/td>/, 'série, em coluna própria');
  assert.match(html, /<td class="inicio-col-etapa"><span class="inicio-etapa-nome">Acompanhamento<\/span><span class="inicio-tag is-tarefa">Tarefa<\/span>/, 'o que é: a etapa');
  assert.match(html, /<p title="Fazer 4">Fazer 4<\/p>/, 'o que fazer');
  assert.doesNotMatch(html, /inicio-col-resp/, 'analista não vê a coluna de responsável');
  assert.match(c.inicioLinhaHtml(lista[1], true), /<td class="inicio-col-resp">Luciano<\/td>/);
  // sem descrição e sem série
  assert.match(c.inicioLinhaHtml(lista[2], false), /Sem descrição/);
  assert.match(c.inicioLinhaHtml(lista[2], false), /inicio-tag is-etapa">Etapa/);
  assert.match(c.inicioLinhaHtml(lista[4], false), /<td class="inicio-col-serie"><span class="inicio-sem">—<\/span><\/td>/, 'sem série, um traço');
  assert.match(c.inicioLinhaHtml(lista[3], false), /inicio-card-dias no-date">Sem prazo/);
});

test('tabela na ordem padrão: um bloco por grupo de urgência, do mais urgente ao sem prazo', () => {
  const html = c.inicioTabelaHtml(lista, false, { coluna: '', desc: false });
  assert.deepEqual(Array.from(html.matchAll(/<th scope="col" class="inicio-col-(\w+)"/g), (m) => m[1]), ['dias', 'prazo', 'caso', 'partes', 'origem', 'serie', 'etapa', 'acao']);
  assert.deepEqual(Array.from(html.matchAll(/inicio-tb-grupo (\S+)"><th colspan="8"[^>]*><b>([^<]+)<\/b> <span class="inicio-grupo-cont">(\d+)/g), (m) => `${m[2]}:${m[3]}`), ['Vencidas:1', 'Vencem hoje:1', 'À vencer:2', 'Sem prazo:1']);
  assert.deepEqual(Array.from(html.matchAll(/data-numero="(\d+)"/g), (m) => Number(m[1])), [4, 12, 21, 30, 7]);
  assert.doesNotMatch(html, /aria-sort/);
});

test('tabela ordenada por coluna: lista única, com a seta no cabeçalho; gestor ganha Responsável', () => {
  const html = c.inicioTabelaHtml(lista, true, { coluna: 'caso', desc: true });
  assert.doesNotMatch(html, /inicio-tb-grupo/, 'sem os blocos de urgência');
  assert.deepEqual(Array.from(html.matchAll(/data-numero="(\d+)"/g), (m) => Number(m[1])), [30, 21, 12, 7, 4]);
  assert.match(html, /<th scope="col" class="inicio-col-caso" aria-sort="descending"><button type="button" data-inicio-ordem="caso"[^>]*>Caso ▼<\/button>/);
  assert.match(html, /<th scope="col" class="inicio-col-responsavel"/);
  assert.equal((html.match(/aria-sort/g) || []).length, 1);
});

test('a visão em colunas é a padrão, e a marca "último aberto" conhece as linhas', () => {
  assert.equal(vm.runInContext('inicioVista', contexto), 'colunas');
  assert.match(c.inicioBarraVista(5), /data-inicio-vista="colunas" aria-pressed="true">Colunas/);
  assert.match(c.inicioBarraVista(5), /data-inicio-vista="cartoes" aria-pressed="false">Cartões/);
  assert.match(fs.readFileSync('js/caso-visitado.js', 'utf8'), /base: '\.inicio-linha', atributo: 'data-numero'/);
});

// Excel do Início: o arquivo leva o que a tela mostra, na mesma ordem.
const planilha = (ls, gestor, ordem) => JSON.parse(JSON.stringify(c.inicioLinhasExport(ls, gestor, ordem)));

test('Excel: as colunas da tabela, mais a situação e "tarefa ou etapa"', () => {
  const linhas = planilha(lista, false, { coluna: '', desc: false });
  assert.deepEqual(linhas[0], ['Situação', 'Faltam', 'Prazo', 'Caso', 'Partes', 'Tipo do caso', 'Série', 'Etapa', 'Tarefa ou etapa', 'O que fazer']);
  assert.equal(linhas.length, 6, 'cabeçalho e uma linha por pendência');
  assert.deepEqual(linhas[1], ['Vencida', '3d em atraso', '10/12/2026', '4', 'Cuiabá x Vitória', 'Denúncia', 'A', 'Acompanhamento', 'Tarefa', 'Fazer 4']);
  assert.deepEqual(linhas[2], ['Vence hoje', 'Vence hoje', '10/12/2026', '12', 'Clube 12', 'Solvência', 'A', 'Ordem de Cumprimento', 'Etapa', ''], 'sem descrição, célula vazia');
});

test('Excel: na ordem padrão segue a urgência, como a tela', () => {
  const linhas = planilha(lista, false, { coluna: '', desc: false });
  assert.deepEqual(linhas.slice(1).map((l) => l[3]), ['4', '12', '21', '30', '7']);
  assert.deepEqual(linhas.slice(1).map((l) => l[0]), ['Vencida', 'Vence hoje', 'À vencer', 'À vencer', 'Sem prazo']);
});

test('Excel: sem prazo e sem série saem como célula vazia, não como traço', () => {
  const linhas = planilha(lista, false, { coluna: '', desc: false });
  const semPrazo = linhas.find((l) => l[3] === '7');
  assert.equal(semPrazo[1], 'Sem prazo');
  assert.equal(semPrazo[2], '', 'prazo vazio');
  assert.equal(linhas.find((l) => l[3] === '21')[6], '', 'série vazia');
  linhas.forEach((l) => assert.equal(l.includes('—'), false));
});

test('Excel: com a tabela ordenada por coluna, o arquivo sai na mesma ordem', () => {
  assert.deepEqual(planilha(lista, false, { coluna: 'caso', desc: true }).slice(1).map((l) => l[3]), ['30', '21', '12', '7', '4']);
  assert.deepEqual(planilha(lista, false, { coluna: 'partes', desc: false }).slice(1).map((l) => l[4]), ['Clube 7', 'Clube 12', 'Clube 21', 'Clube 30', 'Cuiabá x Vitória']);
});

test('Excel: gestor ganha a coluna Responsável; analista não', () => {
  const gestor = planilha(lista, true, { coluna: '', desc: false });
  assert.equal(gestor[0][10], 'Responsável');
  assert.deepEqual(gestor.slice(1).map((l) => l[10]), ['Luciano', 'Ana', 'Ana', 'Ana', 'Bia']);
  planilha(lista, false, { coluna: '', desc: false }).forEach((l) => assert.equal(l.length, 10));
  gestor.forEach((l) => assert.equal(l.length, 11, 'todas as linhas com o mesmo número de colunas'));
});

test('Excel: o nome do arquivo traz a data do computador e avisa quando há filtro', () => {
  const dia = new Date(2026, 11, 2, 23, 30);
  assert.equal(c.inicioNomeArquivoExport(false, dia), 'pendencias-anresf-2026-12-02.xlsx');
  assert.equal(c.inicioNomeArquivoExport(true, dia), 'pendencias-anresf-filtrado-2026-12-02.xlsx');
});

test('Excel: o botão aparece nas duas visões, e some quando não há pendências', () => {
  assert.match(c.inicioBarraVista(5), /data-inicio-exportar[^>]*>Exportar Excel<\/button>/);
  assert.doesNotMatch(c.inicioBarraVista(0), /data-inicio-exportar/);
});
