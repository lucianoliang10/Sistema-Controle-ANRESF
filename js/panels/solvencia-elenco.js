// Pilares › Solvência › aba "Custo de elenco": folha mensal (CLT e direito de
// imagem) e luvas de atletas e comissão técnica, clube a clube, no ciclo de
// verificação. A leitura da planilha e as contas estão em
// js/solvencia-elenco.js; a moldura (ciclos, menu, exportação) em
// js/panels/solvencia.js, que chama as funções daqui.
//
// A folha é importada na aba Base de dados, no ciclo a que pertence
// ("Importar folha e luvas"), e fica gravada junto do ciclo, por clube.

const solvElencoUI = { ciclo: '', series: [], ordem: 'folha', ordemLuvas: 'aVencer', importacao: null, clube: '', filtro: 'todos', busca: '', ordemPessoas: 'folha', luvasAbertas: new Set(), pessoas: new Map() };

const SOLV_ELENCO_ORDENS = [
  ['folha', 'Folha mensal'], ['imagem', 'Direito de imagem'], ['pessoas', 'Pessoas'], ['nome', 'Nome'],
];
const SOLV_ELENCO_ORDENS_LUVAS = [['luvas', 'Contratadas'], ['aVencer', 'A vencer'], ['atraso', 'Em atraso']];

function solvElencoCiclos() { return solvDados.ciclos.filter((c) => c.elenco && Array.isArray(c.elenco.clubes) && c.elenco.clubes.length); }
const solvElencoPct = (v) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`;

// ---------- aba Custo de elenco ----------

function solvRenderElenco(painel) {
  const vazio = solvEstadoVazio('elenco');
  if (vazio) { painel.innerHTML = vazio; return; }
  const ciclos = solvElencoCiclos();
  const texto = 'Quanto cada clube paga por mês a atletas e comissão técnica (salário CLT e direito de imagem) e as luvas contratadas, como declarado no ciclo de verificação. O 3º ciclo de 2026 foi o primeiro a pedir esses valores.';
  if (!ciclos.length) {
    const sql = solvDados.semColunaElenco ? '<br><br><b>Antes, falta criar a coluna no Supabase.</b> Rode no SQL Editor: <code>alter table solvencia_ciclos add column if not exists elenco jsonb;</code>' : '';
    const como = solvPodeImportar()
      ? 'Na aba <b>Base de dados</b>, use <b>Importar folha e luvas</b> no ciclo a que a planilha pertence (a de 31/10/2026, por exemplo).'
      : 'Um administrador precisa importar a planilha de folha e luvas na aba Base de dados.';
    painel.innerHTML = `<div class="op-layout">${solvHero('elenco', texto)}<section class="op-card"><div class="op-card-body"><div class="op-empty"><strong>A folha e as luvas ainda não foram importadas.</strong><br>${como}${sql}</div></div></section></div>`;
    return;
  }
  if (!ciclos.some((c) => c.corte === solvElencoUI.ciclo)) solvElencoUI.ciclo = ciclos[ciclos.length - 1].corte;
  const ciclo = ciclos.find((c) => c.corte === solvElencoUI.ciclo);
  const v = solvElencoVisao(ciclo.elenco, { series: solvElencoUI.series, ordem: solvElencoUI.ordem });
  const t = v.total;
  const chip = (attr, valor, rotulo, ativo) => `<button type="button" class="sv-chip ${ativo ? 'ativa' : ''}" ${attr}="${solvEsc(valor)}" aria-pressed="${ativo}">${solvEsc(rotulo)}</button>`;
  const filtros = `<div class="sv-filtros">
      <span class="sv-rotulo">Ciclo</span>${ciclos.map((c) => chip('data-sv-elenco-ciclo', c.corte, solvData(c.corte), c.corte === ciclo.corte)).join('')}
      <span class="sv-rotulo">Série</span>${chip('data-sv-elenco-serie', '', 'Todas', !solvElencoUI.series.length)}${['A', 'B'].map((s) => chip('data-sv-elenco-serie', s, `Série ${s}`, solvElencoUI.series.includes(s))).join('')}
      <span class="sv-conta">${solvPlural(t.clubes, 'clube', 'clubes')} · ${solvPlural(t.pessoas, 'pessoa', 'pessoas')}</span></div>`;

  const comAtraso = v.linhas.filter((c) => c.luvasAtraso > 0);
  const kpis = `<div class="sv-kpis sv-kpis-elenco">
      ${solvKpi(solvCurto(t.folha), 'Folha mensal', `CLT e direito de imagem<br>média de ${solvCurto(t.media)} por clube`, 'sv-borda-empregados')}
      ${solvKpi(solvCurto(t.clt), 'Salário CLT por mês', `${solvElencoPct(t.folha ? t.clt / t.folha : 0)} da folha`)}
      ${solvKpi(solvCurto(t.imagem), 'Direito de imagem por mês', `${solvElencoPct(t.imagemSobreFolha)} da folha`)}
      ${solvKpi(solvCurto(t.luvasAVencer), 'Luvas a vencer', `de ${solvCurto(t.luvasContratadas)} contratadas`)}
      ${solvKpi(solvCurto(t.luvasAtraso), `Luvas em atraso em ${solvData(ciclo.corte)}`, `${solvPlural(comAtraso.length, 'clube', 'clubes')}`, t.luvasAtraso ? 'sv-borda-publico' : '')}
    </div>`;

  const series = v.porSerie.length > 1 || !solvElencoUI.series.length ? `<section class="sv-card"><h3>Por série</h3><p class="sv-sub">Folha mensal de CLT e imagem. A mediana é a folha do clube do meio da lista.</p>
      <div class="sv-rolagem"><table class="sv-tbl sv-tbl-elenco-series"><thead><tr><th>Série</th><th class="n">Clubes</th><th class="n">Folha somada</th><th class="n">Média</th><th class="n">Mediana</th><th class="n">Imagem / folha</th></tr></thead><tbody>
      ${v.porSerie.map((s) => `<tr><th scope="row">Série ${s.serie}</th><td class="n">${s.clubes}</td><td class="n forte" title="${solvEsc(solvReais(s.folha))}">${solvCurto(s.folha)}</td><td class="n" title="${solvEsc(solvReais(s.media))}">${solvCurto(s.media)}</td><td class="n" title="${solvEsc(solvReais(s.mediana))}">${solvCurto(s.mediana)}</td><td class="n">${solvElencoPct(s.imagemSobreFolha)}</td></tr>`).join('')}
      </tbody></table></div></section>` : '';

  const temCat = v.linhas.some((c) => c.folhaAtletas !== null);
  const composicao = temCat ? (() => {
    const atl = t.cat.atletas; const com = t.cat.comissao;
    const fa = atl.clt + atl.imagem; const fc = com.clt + com.imagem; const tot = fa + fc || 1;
    return `<section class="sv-card"><h3>Atletas e comissão técnica</h3><p class="sv-sub">Folha mensal de cada grupo, pela categoria de cada pessoa na declaração.</p>
      <div class="sv-barras">
        <div class="sv-barra"><span class="sv-barra-nome">Atletas</span><span class="sv-trilho"><i class="sv-cor-empregados" style="width:${(fa / tot) * 100}%"></i></span><b>${solvCurto(fa)}</b><small>${Math.round((fa / tot) * 100)}%</small></div>
        <div class="sv-barra"><span class="sv-barra-nome">Comissão técnica</span><span class="sv-trilho"><i class="sv-cor-neutro" style="width:${(fc / tot) * 100}%"></i></span><b>${solvCurto(fc)}</b><small>${Math.round((fc / tot) * 100)}%</small></div>
      </div>
      <p class="sv-sub">${solvPlural(atl.pessoas, 'atleta', 'atletas')} com valor declarado · ${solvPlural(com.pessoas, 'pessoa', 'pessoas')} na comissão técnica · luvas de atletas: ${solvCurto(atl.luvas)}</p></section>`;
  })() : '';

  const ordem = SOLV_ELENCO_ORDENS.map(([id, nome]) => chip('data-sv-elenco-ordem', id, nome, solvElencoUI.ordem === id)).join('');
  const n = (x, forte = false) => `<td class="n${forte ? ' forte' : ''}" title="${solvEsc(solvReais(x))}">${x ? solvCurto(x) : '—'}</td>`;
  const linhas = v.linhas.map((c, i) => `<tr>
      <td class="n sv-pos">${i + 1}</td>
      <th scope="row"><button type="button" class="sv-elenco-clube" data-sv-elenco-abrir="${solvEsc(c.clube)}" title="Ver o que o clube declarou de cada pessoa">${solvEsc(c.clube)}</button> <small>Série ${solvEsc(c.serie)}</small></th>
      <td class="n">${c.pessoas || '—'}</td>
      ${n(c.clt)}${n(c.imagem)}
      <td class="sv-folha"><span class="sv-trilho"><i class="sv-cor-empregados" style="width:${Math.max((c.folha / (v.maior || 1)) * 100, c.folha ? 1 : 0)}%"></i></span></td>
      ${n(c.folha, true)}
      ${temCat ? `${n(c.folhaAtletas)}${n(c.folhaComissao)}` : ''}
    </tr>`).join('');
  const tabela = `<section class="sv-card"><h3>Folha mensal, clube a clube</h3><p class="sv-sub">Salário CLT e direito de imagem por mês. Clique no nome do clube para ver o que ele declarou de cada atleta e da comissão técnica.</p>
      <div class="sv-filtros sv-ordem"><span class="sv-rotulo">Ordenar por</span>${ordem}</div>
      <div class="sv-rolagem"><table class="sv-tbl sv-tbl-elenco"><thead><tr><th class="n">#</th><th>Clube</th><th class="n">Pessoas</th><th class="n">CLT</th><th class="n">Imagem</th><th class="larga"></th><th class="n">Folha mensal</th>${temCat ? '<th class="n">Atletas</th><th class="n">Comissão</th>' : ''}</tr></thead>
      <tbody>${linhas}</tbody>
      <tfoot><tr><td></td><th scope="row">Total</th><td class="n">${t.pessoas.toLocaleString('pt-BR')}</td>${n(t.clt)}${n(t.imagem)}<td></td>${n(t.folha, true)}${temCat ? `${n(t.cat.atletas.clt + t.cat.atletas.imagem)}${n(t.cat.comissao.clt + t.cat.comissao.imagem)}` : ''}</tr></tfoot>
      </table></div></section>`;

  // Luvas: valor total contratado, aberto em pagas, a vencer e em atraso.
  const ordLuvas = { luvas: 'luvasContratadas', aVencer: 'luvasAVencer', atraso: 'luvasAtraso' }[solvElencoUI.ordemLuvas] || 'luvasAVencer';
  const comLuvas = v.linhas.filter((c) => c.luvasContratadas > 0).sort((a, b) => (b[ordLuvas] - a[ordLuvas]) || a.clube.localeCompare(b.clube, 'pt-BR'));
  const maxLuvas = Math.max(1, ...comLuvas.map((c) => c.luvasContratadas));
  const segLuvas = (c) => ['luvasPagas', 'luvasAVencer', 'luvasAtraso'].map((k, j) => (c[k] > 0 ? `<i class="sv-luvas-${j}" style="width:${(c[k] / maxLuvas) * 100}%" title="${solvEsc(`${['Pagas', 'A vencer', 'Em atraso'][j]}: ${solvReais(c[k])}`)}"></i>` : '')).join('');
  const luvas = `<section class="sv-card"><h3>Luvas, clube a clube</h3><p class="sv-sub">Valor total contratado, dividido em pagas, a vencer e em atraso na data de corte. ${solvPlural(v.linhas.length - comLuvas.length, 'clube não declarou', 'clubes não declararam')} luvas.</p>
      <div class="sv-filtros sv-ordem"><span class="sv-rotulo">Ordenar por</span>${SOLV_ELENCO_ORDENS_LUVAS.map(([id, nome]) => chip('data-sv-elenco-ordem-luvas', id, nome, solvElencoUI.ordemLuvas === id)).join('')}
        <span class="sv-legenda"><i class="sv-luvas-0"></i>Pagas <i class="sv-luvas-1"></i>A vencer <i class="sv-luvas-2"></i>Em atraso</span></div>
      <div class="sv-rolagem"><table class="sv-tbl sv-tbl-luvas"><thead><tr><th>Clube</th><th class="n">Com luvas</th><th class="larga"></th><th class="n">Contratadas</th><th class="n">Pagas</th><th class="n">A vencer</th><th class="n">Em atraso</th></tr></thead>
      <tbody>${comLuvas.map((c) => `<tr><th scope="row"><button type="button" class="sv-elenco-clube" data-sv-elenco-abrir="${solvEsc(c.clube)}" title="Ver as luvas de cada pessoa">${solvEsc(c.clube)}</button> <small>Série ${solvEsc(c.serie)}</small></th><td class="n">${c.comLuvas || '—'}</td><td><span class="sv-trilho sv-trilho-luvas">${segLuvas(c)}</span></td>${n(c.luvasContratadas, true)}${n(c.luvasPagas)}${n(c.luvasAVencer)}<td class="n${c.luvasAtraso ? ' sv-atraso' : ''}" title="${solvEsc(solvReais(c.luvasAtraso))}">${c.luvasAtraso ? solvCurto(c.luvasAtraso) : '—'}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">Total</th><td class="n">${t.comLuvas.toLocaleString('pt-BR')}</td><td></td>${n(t.luvasContratadas, true)}${n(t.luvasPagas)}${n(t.luvasAVencer)}${n(t.luvasAtraso)}</tr></tfoot></table></div></section>`;

  const e = ciclo.elenco;
  const avisos = (e.avisos || []).length ? `<section class="sv-card sv-pend"><h3>Para conferir na planilha</h3>${e.avisos.map((a) => `<p>${solvEsc(a)}</p>`).join('')}</section>` : '';
  const fonte = `<p class="sv-fonte">Planilha ${e.arquivo ? `<b>${solvEsc(e.arquivo)}</b>, ` : ''}importada${e.importadoPor ? ` por ${solvEsc(e.importadoPor)}` : ''}${e.importadoEm ? ` em ${solvEsc(solvDataHora(e.importadoEm))}` : ''}. Sem nomes nem CPFs: o sistema guarda só os totais de cada clube.</p>`;

  painel.innerHTML = `<div class="op-layout">
    ${solvHero('elenco', texto, '<button type="button" class="op-btn" data-sv-acao="exportar">Exportar Excel</button>')}
    <div class="sv">${filtros}<div class="sv-corpo">${kpis}<div class="sv-lados">${series}${composicao}</div>${tabela}${luvas}${avisos}${fonte}</div></div>
    ${solvElencoPainelHtml(ciclo)}
  </div>`;
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel('solv-elenco');
}

function solvElencoLinhasExport() {
  const ciclo = solvElencoCiclos().find((c) => c.corte === solvElencoUI.ciclo);
  if (!ciclo) return [];
  const v = solvElencoVisao(ciclo.elenco, { series: solvElencoUI.series, ordem: solvElencoUI.ordem });
  const r = (x) => ({ n: Math.round((x || 0) * 100) / 100 });
  const i = (x) => ({ n: x || 0, inteiro: true });
  const cab = ['Posição', 'Série', 'Clube', 'Clube (nome padrão)', 'Pessoas declaradas', 'Com CLT', 'Com imagem', 'CLT mensal (R$)', 'Imagem mensal (R$)', 'Folha mensal (R$)', 'Imagem / folha (%)', 'Folha por pessoa (R$)', 'Folha de atletas (R$)', 'Folha da comissão técnica (R$)', 'Folha declarada nos dados gerais (R$)', 'Com luvas', 'Luvas contratadas (R$)', 'Luvas pagas (R$)', 'Luvas a vencer (R$)', `Luvas em atraso em ${solvData(ciclo.corte)} (R$)`];
  return [cab, ...v.linhas.map((c, k) => [i(k + 1), c.serie, c.clube, c.oficial || '', i(c.pessoas), i(c.comClt), i(c.comImagem), r(c.clt), r(c.imagem), r(c.folha), r(c.imagemSobreFolha * 100), r(c.porPessoa), c.folhaAtletas === null ? '' : r(c.folhaAtletas), c.folhaComissao === null ? '' : r(c.folhaComissao), r(c.folhaDeclarada), i(c.comLuvas), r(c.luvasContratadas), r(c.luvasPagas), r(c.luvasAVencer), r(c.luvasAtraso)])];
}

function solvElencoExportar() {
  const linhas = solvElencoLinhasExport();
  if (!linhas.length) return;
  baixarArquivo(montarXlsx(linhas, 'Custo de elenco'), `solvencia-custo-de-elenco-${solvElencoUI.ciclo}${solvElencoUI.series.length ? `-serie-${solvElencoUI.series.join('')}` : ''}.xlsx`, SOLV_MIME_XLSX);
}

// ---------- aba Base de dados: célula do ciclo e importação ----------

function solvElencoCelulaCiclo(c) {
  const e = c.elenco;
  const pode = solvPodeImportar();
  if (e && e.resumo) {
    return `<td><small><b>${solvPlural(e.resumo.clubes, 'clube', 'clubes')}</b> · ${solvCurto(e.resumo.folha)} por mês</small><br>
      <button type="button" class="sv-chip" data-sv-acao="ver-elenco" data-corte="${solvEsc(c.corte)}">Ver custo de elenco</button>${pode ? `<button type="button" class="sv-chip" data-sv-acao="importar-elenco" data-corte="${solvEsc(c.corte)}">Importar de novo</button><button type="button" class="sv-chip sv-chip-perigo" data-sv-acao="excluir-elenco" data-corte="${solvEsc(c.corte)}">Excluir folha</button>` : ''}</td>`;
  }
  return `<td>${pode ? `<button type="button" class="sv-chip" data-sv-acao="importar-elenco" data-corte="${solvEsc(c.corte)}">Importar folha e luvas</button>` : '<small class="sv-vazio">—</small>'}</td>`;
}

function solvElencoHtmlImportacao() {
  const imp = solvElencoUI.importacao;
  if (!imp) return '';
  let corpo;
  let rodape = '<button type="button" class="op-btn" data-sv-acao="fechar-elenco">Fechar</button>';
  if (imp.etapa === 'escolher' || imp.etapa === 'lendo') {
    corpo = `<p>Escolha a planilha <b>Folha e Luvas – Atletas e CT Ativos</b> do ciclo de <b>${solvData(imp.corte)}</b> (.xlsx), com as abas <code>Resumo por clube</code> e <code>Por pessoa</code>. Ela é lida aqui no navegador, e você confere o resumo antes de gravar.</p>
      <label class="op-field"><span class="op-label">Planilha de folha e luvas</span><input type="file" accept=".xlsx" data-sv-campo="arquivo-elenco" ${imp.etapa === 'lendo' ? 'disabled' : ''}></label>
      <p class="ind-dim"><b>O que é gravado:</b> os totais de cada clube e, por pessoa, o nome, a categoria, o cargo, os valores de CLT e de imagem com início, término e atraso, e as luvas com as parcelas (aba <code>Luvas – parcelas</code>). <b>CPF e código do atleta não são lidos.</b></p>
      ${imp.etapa === 'lendo' ? '<p class="ind-dim">Lendo a planilha…</p>' : ''}
      ${imp.erro ? `<div class="ind-aviso erro">${solvEsc(imp.erro)}</div>` : ''}`;
  } else if (imp.etapa === 'conferir') {
    const v = solvElencoVisao(imp.elenco);
    const existente = solvDados.ciclos.find((c) => c.corte === imp.corte && c.elenco);
    corpo = `<p><b>${solvEsc(imp.arquivo.name)}</b></p>
      <div class="ind-conferencia">
        <div><strong>${solvData(imp.corte)}</strong><span>ciclo</span></div>
        <div><strong>${v.total.clubes}</strong><span>clubes</span></div>
        <div><strong>${v.total.pessoas.toLocaleString('pt-BR')}</strong><span>pessoas declaradas</span></div>
      </div>
      <table class="sv-tbl sv-tbl-conferir"><thead><tr><th>Série</th><th class="n">Clubes</th><th class="n">Folha mensal</th><th class="n">Luvas contratadas</th><th class="n">Luvas em atraso</th></tr></thead><tbody>
        ${v.porSerie.map((s) => `<tr><th scope="row">Série ${s.serie}</th><td class="n">${s.clubes}</td><td class="n">${solvReais(s.folha)}</td><td class="n">${solvReais(s.luvasContratadas)}</td><td class="n">${solvReais(s.luvasAtraso)}</td></tr>`).join('')}
        <tr><th scope="row">Total</th><td class="n">${v.total.clubes}</td><td class="n"><b>${solvReais(v.total.folha)}</b></td><td class="n">${solvReais(v.total.luvasContratadas)}</td><td class="n">${solvReais(v.total.luvasAtraso)}</td></tr>
      </tbody></table>
      ${imp.avisos.map((a) => `<div class="ind-aviso alerta">${solvEsc(a)}</div>`).join('')}
      ${existente ? `<div class="ind-aviso alerta">Já existe folha importada para ${solvData(imp.corte)}. Ela será <b>substituída</b>.</div>` : ''}
      <p class="ind-dim">Confira os totais com a linha Total da aba <code>Resumo por clube</code>.${imp.resumoPessoas ? ` Detalhe por pessoa: ${imp.resumoPessoas.pessoas.toLocaleString('pt-BR')} pessoas${imp.resumoPessoas.juntadas ? ` (${imp.resumoPessoas.juntadas} linhas repetidas sem valores foram juntadas)` : ''}, sem CPF.` : ' Sem o detalhe por pessoa.'}</p>`;
    rodape = `<button type="button" class="op-btn" data-sv-acao="fechar-elenco">Cancelar</button><button type="button" class="op-btn ind-btn-primario" data-sv-acao="confirmar-elenco">${existente ? 'Importar e substituir' : 'Importar'}</button>`;
  } else if (imp.etapa === 'enviando') {
    corpo = '<p>Gravando a folha do ciclo…</p><p class="ind-dim">Não feche esta página.</p>';
    rodape = '';
  } else if (imp.etapa === 'feito') {
    corpo = `<div class="ind-aviso ok">Folha e luvas de ${solvData(imp.corte)} importadas: ${solvPlural(imp.resumo.clubes, 'clube', 'clubes')}, ${solvReais(imp.resumo.folha)} por mês${imp.comPessoas ? ', com o detalhe por pessoa' : ''}.</div>${imp.semColunaPessoas ? '<div class="ind-aviso alerta">Os totais foram gravados, mas o detalhe por pessoa não: falta criar a coluna. Rode no SQL Editor <code>alter table solvencia_ciclos add column if not exists elenco_pessoas jsonb;</code> e importe de novo.</div>' : ''}`;
    rodape = `<button type="button" class="op-btn" data-sv-acao="fechar-elenco">Fechar</button><button type="button" class="op-btn ind-btn-primario" data-sv-acao="ver-elenco" data-corte="${solvEsc(imp.corte)}">Ver custo de elenco</button>`;
  } else {
    corpo = `<div class="ind-aviso erro">${solvEsc(imp.erro || 'A importação falhou.')}</div>${imp.semColuna ? '<p>Rode no SQL Editor do Supabase:<br><code>alter table solvencia_ciclos add column if not exists elenco jsonb;</code><br>e tente de novo.</p>' : '<p class="ind-dim">Nada foi alterado no sistema.</p>'}`;
    rodape = `<button type="button" class="op-btn" data-sv-acao="fechar-elenco">Fechar</button><button type="button" class="op-btn ind-btn-primario" data-sv-acao="importar-elenco" data-corte="${solvEsc(imp.corte)}">Tentar de novo</button>`;
  }
  return `<div class="ind-modal-fundo"><div class="ind-modal" role="dialog" aria-modal="true" aria-label="Importar folha e luvas">
    <header><div><span class="op-label">Base de dados · ${solvData(imp.corte)}</span><h3>Importar folha e luvas</h3></div>${imp.etapa === 'enviando' ? '' : '<button type="button" class="ind-fechar" data-sv-acao="fechar-elenco" aria-label="Fechar">×</button>'}</header>
    <div class="ind-modal-corpo">${corpo}</div><footer>${rodape}</footer></div></div>`;
}

async function solvElencoLerArquivo(arquivo) {
  const imp = solvElencoUI.importacao;
  if (!imp || !arquivo) return;
  const corte = imp.corte;
  solvElencoUI.importacao = { etapa: 'lendo', corte };
  solvRender('solv-base');
  try {
    const planilha = await lerXlsx(await arquivo.arrayBuffer(), [SOLV_ELENCO_ABAS.resumo, SOLV_ELENCO_ABAS.pessoas, ...SOLV_ELENCO_ABAS_PARCELAS]);
    const lido = solvLerElenco(planilha.linhas, arquivo.name);
    if (lido.corte && lido.corte !== corte) throw new Error(`A planilha é do ciclo de ${solvData(lido.corte)}, e a importação foi aberta no ciclo de ${solvData(corte)}. Use o botão do ciclo certo.`);
    const elenco = solvElencoParaGravar(lido, corte);
    const pessoas = solvElencoPessoasParaGravar(lido, corte);
    solvElencoUI.importacao = { etapa: 'conferir', corte, arquivo, elenco, pessoas, resumoPessoas: lido.resumoPessoas, avisos: lido.avisos };
  } catch (erro) {
    solvElencoUI.importacao = { etapa: 'escolher', corte, erro: erro.message || 'Não foi possível ler a planilha.' };
  }
  solvRender('solv-base');
}

async function solvElencoConfirmar() {
  const imp = solvElencoUI.importacao;
  if (!imp || imp.etapa !== 'conferir') return;
  const { corte, arquivo, elenco, pessoas } = imp;
  solvElencoUI.importacao = { etapa: 'enviando', corte };
  solvRender('solv-base');
  try {
    const r = await solvPostar({ acao: 'importar-elenco', corte, arquivo: arquivo.name, elenco, pessoas });
    await solvCarregarLista(true);
    solvElencoUI.ciclo = corte;
    solvElencoUI.pessoas.delete(corte);
    solvElencoUI.importacao = { etapa: 'feito', corte, resumo: r.resumo, semColunaPessoas: Boolean(r.semColunaPessoas), comPessoas: Boolean(r.pessoas) };
  } catch (erro) {
    solvElencoUI.importacao = { etapa: 'erro', corte, erro: erro.message, semColuna: /coluna "elenco"/.test(erro.message || '') };
  }
  solvRender('solv-base');
}

async function solvElencoExcluir(corte) {
  if (!window.confirm(`Excluir a folha e as luvas do ciclo de ${solvData(corte)}?\n\nA base do ciclo (atrasos e créditos) continua como está.`)) return;
  try {
    await solvPostar({ acao: 'excluir-elenco', corte });
    await solvCarregarLista(true);
    solvUI.aviso = { tipo: 'ok', texto: `Folha e luvas de ${solvData(corte)} excluídas.` };
  } catch (erro) {
    solvUI.aviso = { tipo: 'erro', texto: erro.message || 'Não foi possível excluir a folha.' };
  }
  solvRender('solv-base');
}

// Cliques próprios da aba e da importação. Devolve true quando tratou.
function solvElencoClique(event, painel) {
  if (solvElencoCliquePainel(event, painel)) return true;
  const b = event.target.closest('[data-sv-elenco-ciclo],[data-sv-elenco-serie],[data-sv-elenco-ordem],[data-sv-elenco-ordem-luvas],[data-sv-acao]');
  if (!b) return false;
  const d = b.dataset;
  if (d.svElencoCiclo !== undefined) { solvElencoUI.ciclo = d.svElencoCiclo; solvRender(painel.id); return true; }
  if (d.svElencoSerie !== undefined) { solvElencoUI.series = d.svElencoSerie ? (solvElencoUI.series.includes(d.svElencoSerie) ? solvElencoUI.series.filter((s) => s !== d.svElencoSerie) : [d.svElencoSerie]) : []; solvRender(painel.id); return true; }
  if (d.svElencoOrdem !== undefined) { solvElencoUI.ordem = d.svElencoOrdem; solvRender(painel.id); return true; }
  if (d.svElencoOrdemLuvas !== undefined) { solvElencoUI.ordemLuvas = d.svElencoOrdemLuvas; solvRender(painel.id); return true; }
  const acao = d.svAcao;
  if (acao === 'importar-elenco') { solvUI.aviso = null; solvElencoUI.importacao = { etapa: 'escolher', corte: d.corte }; solvRender('solv-base'); return true; }
  if (acao === 'fechar-elenco') { if (!solvElencoUI.importacao || solvElencoUI.importacao.etapa !== 'enviando') { solvElencoUI.importacao = null; solvRender('solv-base'); } return true; }
  if (acao === 'confirmar-elenco') { solvElencoConfirmar(); return true; }
  if (acao === 'excluir-elenco') { solvElencoExcluir(d.corte); return true; }
  if (acao === 'ver-elenco') { solvElencoUI.importacao = null; solvElencoUI.ciclo = d.corte; solvIrParaPainel('solv-elenco'); return true; }
  return false;
}

function solvElencoMudanca(event) {
  const el = event.target;
  if (el.dataset.svCampo !== 'arquivo-elenco') return false;
  solvElencoLerArquivo(el.files && el.files[0]);
  return true;
}

// ---------- detalhe por pessoa (painel lateral) ----------

const SOLV_ELENCO_SIT = { aberto: 'em aberto', acordo: 'em acordo ou litígio', pago_depois: 'pago depois do corte', a_vencer: 'a vencer', paga: 'paga' };
const SOLV_ELENCO_FILTROS = [['todos', 'Todos'], ['atletas', 'Atletas'], ['comissao', 'Comissão técnica'], ['atraso', 'Com atraso'], ['luvas', 'Com luvas']];

// Baixa o detalhe por pessoa do ciclo, uma vez só por sessão.
function solvElencoCarregarPessoas(corte) {
  const atual = solvElencoUI.pessoas.get(corte);
  if (atual && atual.estado !== 'erro') return;
  solvElencoUI.pessoas.set(corte, { estado: 'carregando' });
  (async () => {
    try {
      const resposta = await fetch(`/api/solvencia?corte=${encodeURIComponent(corte)}&parte=pessoas`);
      const dados = await resposta.json().catch(() => null);
      if (!resposta.ok || !dados) throw new Error((dados && dados.erro) || 'Não foi possível carregar o detalhe por pessoa.');
      solvElencoUI.pessoas.set(corte, { estado: dados.pessoas ? 'ok' : 'sem', dados: dados.pessoas, semColuna: Boolean(dados.semColunaPessoas) });
    } catch (erro) {
      solvElencoUI.pessoas.set(corte, { estado: 'erro', erro: erro.message });
    }
    if (solvPainelAtivo() === 'solv-elenco') solvRender('solv-elenco');
  })();
}

function solvElencoTemAtraso(p) { return Boolean(p.cltAtraso || p.imgAtraso || (p.luvas && (p.luvas.atraso > 0 || p.luvas.emAtraso > 0))); }
function solvElencoValorAtraso(p) { return (p.cltAtraso ? p.cltAtraso.valor : 0) + (p.imgAtraso ? p.imgAtraso.valor : 0) + (p.luvas ? p.luvas.atraso : 0); }
const solvElencoMeses = (deIso, ateIso) => { const a = new Date(`${deIso}T00:00:00`); const b = new Date(`${ateIso}T00:00:00`); return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()); };

// Pessoas do clube com o filtro, a busca e a ordem do painel.
function solvElencoPessoasVisiveis(lista) {
  const busca = solvElencoChave(solvElencoUI.busca);
  const f = solvElencoUI.filtro;
  const filtradas = lista.filter((p) => (f === 'todos' || (f === 'atletas' && p.cat === 'atletas') || (f === 'comissao' && p.cat === 'comissao') || (f === 'atraso' && solvElencoTemAtraso(p)) || (f === 'luvas' && p.luvas))
    && (!busca || solvElencoChave(p.n).includes(busca)));
  const fim = (p) => [p.cltFim, p.imgFim].filter(Boolean).sort()[0] || '9999';
  const ordem = { folha: (a, b) => (b.clt + b.img) - (a.clt + a.img), nome: (a, b) => a.n.localeCompare(b.n, 'pt-BR'), contrato: (a, b) => fim(a).localeCompare(fim(b)), luvas: (a, b) => ((b.luvas && b.luvas.total) || 0) - ((a.luvas && a.luvas.total) || 0) }[solvElencoUI.ordemPessoas];
  return filtradas.sort((a, b) => ordem(a, b) || a.n.localeCompare(b.n, 'pt-BR'));
}

function solvElencoPessoaHtml(p, i, maxFolha, corte) {
  const folha = p.clt + p.img;
  const cargo = p.cat === 'atletas' ? 'Atleta' : (p.cargo || (p.cat === 'comissao' ? 'Comissão técnica' : 'Outros'));
  const contrato = (rotulo, valor, ini, fim, atraso, cls) => {
    if (!valor && !fim) return '';
    const meses = fim && corte ? solvElencoMeses(corte, fim) : null;
    const termina = meses !== null && meses >= 0 && meses <= 6 ? ` <span class="sv-pe-alerta">termina ${meses === 0 ? 'no mês do corte' : `${meses} ${meses === 1 ? 'mês' : 'meses'} depois do corte`}</span>` : (meses !== null && meses < 0 ? ' <span class="sv-pe-alerta">contrato já terminado no corte</span>' : '');
    return `<div class="sv-pe-contrato"><i class="${cls}"></i><span><b>${rotulo}</b> ${valor ? `${solvEsc(solvReais(valor))} por mês` : 'sem valor'}${ini || fim ? ` · ${ini ? `de ${solvData(ini)} ` : ''}${fim ? `até ${solvData(fim)}` : ''}` : ''}${termina}</span>
      ${atraso ? `<span class="sv-pe-atraso">em atraso: ${atraso.meses ? `${atraso.meses} ${atraso.meses === 1 ? 'mês' : 'meses'}, ` : ''}${solvEsc(solvReais(atraso.valor))}${atraso.sit ? ` (${SOLV_ELENCO_SIT[atraso.sit] || ''})` : ''}</span>` : ''}</div>`;
  };
  let luvas = '';
  if (p.luvas) {
    const l = p.luvas;
    const soma = (sit) => l.parcelas.filter((x) => (sit === 'atraso' ? ['aberto', 'acordo', 'pago_depois'].includes(x[2]) : x[2] === sit)).reduce((s, x) => s + x[1], 0);
    const conta = (sit) => l.parcelas.filter((x) => (sit === 'atraso' ? ['aberto', 'acordo', 'pago_depois'].includes(x[2]) : x[2] === sit)).length;
    const total = l.total || 1;
    const seg = [['paga', 'sv-luvas-0', 'pagas'], ['a_vencer', 'sv-luvas-1', 'a vencer'], ['atraso', 'sv-luvas-2', 'em atraso']].map(([k, cls, nome]) => { const v = soma(k); return v ? `<i class="${cls}" style="width:${(v / total) * 100}%" title="${solvEsc(`${conta(k)} ${nome}: ${solvReais(v)}`)}"></i>` : ''; }).join('');
    const partes = [['paga', 'paga', 'pagas'], ['a_vencer', 'a vencer', 'a vencer'], ['atraso', 'em atraso', 'em atraso']].map(([k, um, varios]) => (conta(k) ? `${conta(k)} ${conta(k) === 1 ? um : varios}` : '')).filter(Boolean).join(' · ');
    const chave = `${i}:${p.n}`;
    const aberto = solvElencoUI.luvasAbertas.has(chave);
    luvas = `<div class="sv-pe-luvas"><div class="sv-pe-luvas-topo"><span><b>Luvas</b> ${solvEsc(solvReais(l.total))}${l.n ? ` em ${l.n} ${l.n === 1 ? 'parcela' : 'parcelas'}` : ''}${partes ? ` · ${partes}` : ''}</span>
        ${l.parcelas.length ? `<button type="button" class="sv-pe-ver" data-sv-elenco-luvas="${solvEsc(chave)}" aria-expanded="${aberto}">${aberto ? 'esconder parcelas' : 'ver parcelas'}</button>` : ''}</div>
      <span class="sv-trilho sv-trilho-luvas">${seg}</span>
      ${aberto ? `<table class="sv-pe-parcelas"><thead><tr><th>Vencimento</th><th class="n">Valor</th><th>Situação</th></tr></thead><tbody>${l.parcelas.map((x) => `<tr class="${['aberto', 'acordo'].includes(x[2]) ? 'atraso' : ''}"><td>${solvData(x[0])}</td><td class="n">${solvEsc(solvReais(x[1]))}</td><td>${solvEsc(SOLV_ELENCO_SIT[x[2]] || '—')}</td></tr>`).join('')}</tbody></table>` : ''}</div>`;
  }
  return `<li class="sv-pe-pessoa${solvElencoTemAtraso(p) ? ' com-atraso' : ''}">
      <div class="sv-pe-topo"><div><b class="sv-pe-nome">${solvEsc(p.n)}</b> <span class="sv-pe-cargo ${p.cat}">${solvEsc(cargo)}</span>${p.inc ? ' <small class="sv-pe-inc">incluído pelo clube</small>' : ''}</div>
        <div class="sv-pe-folha"><b>${folha ? solvEsc(solvReais(folha)) : '—'}</b><small>por mês</small></div></div>
      ${folha ? `<span class="sv-trilho sv-pe-barra" title="${solvEsc(`CLT ${solvReais(p.clt)} + imagem ${solvReais(p.img)}`)}"><i class="sv-cor-empregados" style="width:${(p.clt / (maxFolha || 1)) * 100}%"></i><i class="sv-pe-img" style="width:${(p.img / (maxFolha || 1)) * 100}%"></i></span>` : ''}
      ${contrato('Salário (CLT)', p.clt, p.cltIni, p.cltFim, p.cltAtraso, 'sv-cor-empregados')}
      ${contrato('Direito de imagem', p.img, p.imgIni, p.imgFim, p.imgAtraso, 'sv-pe-img')}
      ${luvas}
    </li>`;
}

function solvElencoPainelHtml(ciclo) {
  const nome = solvElencoUI.clube;
  if (!nome || !ciclo) return '';
  const clube = (ciclo.elenco.clubes || []).find((c) => c.clube === nome);
  if (!clube) return '';
  const estado = solvElencoUI.pessoas.get(ciclo.corte);
  if (!estado) solvElencoCarregarPessoas(ciclo.corte);
  let corpo;
  if (!estado || estado.estado === 'carregando') corpo = '<div class="op-empty">Carregando o que o clube declarou…</div>';
  else if (estado.estado === 'erro') corpo = `<div class="ind-aviso erro">${solvEsc(estado.erro)}</div>`;
  else if (estado.estado === 'sem' || !estado.dados.clubes[nome]) {
    corpo = `<div class="op-empty"><strong>O detalhe por pessoa deste ciclo ainda não está no sistema.</strong><br>${estado.semColuna ? 'Falta criar a coluna no Supabase: <code>alter table solvencia_ciclos add column if not exists elenco_pessoas jsonb;</code><br>Depois, ' : ''}${solvPodeImportar() ? 'importe de novo a planilha de folha e luvas na aba <b>Base de dados</b>, no ciclo de ' + solvData(ciclo.corte) + '.' : 'um administrador precisa importar de novo a planilha de folha e luvas.'}</div>`;
  } else {
    const lista = estado.dados.clubes[nome];
    const visiveis = solvElencoPessoasVisiveis(lista);
    const contar = (f) => lista.filter((p) => f === 'todos' || (f === 'atletas' && p.cat === 'atletas') || (f === 'comissao' && p.cat === 'comissao') || (f === 'atraso' && solvElencoTemAtraso(p)) || (f === 'luvas' && p.luvas)).length;
    const maxFolha = Math.max(1, ...lista.map((p) => p.clt + p.img));
    const somaV = (k) => visiveis.reduce((s, p) => s + (k === 'folha' ? p.clt + p.img : (k === 'luvas' ? (p.luvas ? p.luvas.total : 0) : solvElencoValorAtraso(p))), 0);
    const atrasoTotal = lista.reduce((s, p) => s + solvElencoValorAtraso(p), 0);
    corpo = `<div class="sv-pe-resumo">
        <div><strong>${lista.length}</strong><span>${solvPlural(lista.filter((p) => p.cat === 'atletas').length, 'atleta', 'atletas')} · ${lista.filter((p) => p.cat !== 'atletas').length} na comissão</span></div>
        <div><strong>${solvCurto(clube.folha)}</strong><span>folha por mês</span></div>
        <div><strong>${solvCurto(clube.luvasContratadas)}</strong><span>luvas contratadas</span></div>
        <div class="${atrasoTotal ? 'alerta' : ''}"><strong>${atrasoTotal ? solvCurto(atrasoTotal) : '—'}</strong><span>em atraso no corte</span></div></div>
      <details class="sv-pe-como"><summary>Como ler esta lista</summary>
        <p><i class="sv-cor-empregados"></i><b>Salário (CLT):</b> o salário da carteira de trabalho, pago todo mês.</p>
        <p><i class="sv-pe-img"></i><b>Direito de imagem:</b> contrato à parte, também pago por mês. A barra de cada pessoa soma os dois.</p>
        <p><i class="sv-luvas-1"></i><b>Luvas:</b> valor combinado na contratação, pago em parcelas: <span class="sv-leg-cor sv-luvas-0"></span> pagas, <span class="sv-leg-cor sv-luvas-1"></span> a vencer e <span class="sv-leg-cor sv-luvas-2"></span> em atraso na data de corte.</p>
        <p><b>Em atraso:</b> o que o clube declarou que devia a essa pessoa em ${solvData(ciclo.corte)}.</p></details>
      <div class="sv-pe-ferramentas">
        <div class="sv-pe-filtros">${SOLV_ELENCO_FILTROS.map(([id, rotulo]) => `<button type="button" class="sv-chip ${solvElencoUI.filtro === id ? 'ativa' : ''}" data-sv-elenco-filtro="${id}" aria-pressed="${solvElencoUI.filtro === id}">${rotulo} <small>${contar(id)}</small></button>`).join('')}</div>
        <div class="sv-pe-linha"><input type="search" class="sv-pe-busca" data-sv-elenco-busca placeholder="Buscar pelo nome" value="${solvEsc(solvElencoUI.busca)}" aria-label="Buscar pelo nome">
          <label class="sv-pe-ordem">Ordenar por <select data-sv-elenco-ordem-pessoas>${[['folha', 'maior folha'], ['nome', 'nome'], ['contrato', 'contrato que termina antes'], ['luvas', 'maiores luvas']].map(([v, r]) => `<option value="${v}"${solvElencoUI.ordemPessoas === v ? ' selected' : ''}>${r}</option>`).join('')}</select></label></div></div>
      ${visiveis.length ? `<ol class="sv-pe-lista">${visiveis.map((p, i) => solvElencoPessoaHtml(p, lista.indexOf(p), maxFolha, ciclo.corte)).join('')}</ol>` : '<div class="op-empty">Ninguém com esse filtro.</div>'}
      <div class="sv-pe-total"><span>${solvPlural(visiveis.length, 'pessoa', 'pessoas')} na lista</span><span>folha ${solvEsc(solvReais(somaV('folha')))} · luvas ${solvEsc(solvReais(somaV('luvas')))} · em atraso ${solvEsc(solvReais(somaV('atraso')))}</span></div>`;
  }
  const exportar = estado && estado.estado === 'ok' && estado.dados.clubes[nome] ? '<button type="button" class="op-btn" data-sv-elenco-exportar>Exportar este clube</button>' : '';
  return `<div class="sv-pe-fundo" data-sv-elenco-fechar></div><aside class="sv-pe" role="dialog" aria-modal="true" aria-label="Elenco declarado por ${solvEsc(nome)}">
    <header><div><span class="op-label">Elenco declarado · ciclo de ${solvData(ciclo.corte)}</span><h3>${solvEsc(nome)} <small>Série ${solvEsc(clube.serie)}</small></h3></div>
      <div class="sv-pe-acoes">${exportar}<button type="button" class="ind-fechar" data-sv-elenco-fechar aria-label="Fechar">×</button></div></header>
    <div class="sv-pe-corpo">${corpo}</div></aside>`;
}

function solvElencoExportarClube() {
  const ciclo = solvElencoCiclos().find((c) => c.corte === solvElencoUI.ciclo);
  const estado = ciclo && solvElencoUI.pessoas.get(ciclo.corte);
  const lista = estado && estado.dados && estado.dados.clubes[solvElencoUI.clube];
  if (!lista) return;
  const r = (x) => ({ n: Math.round((x || 0) * 100) / 100 });
  const at = (a, k) => (a ? (k === 'sit' ? SOLV_ELENCO_SIT[a.sit] || '' : (k === 'valor' ? r(a.valor) : { n: a.meses, inteiro: true })) : '');
  const pessoas = [['Nome', 'Categoria', 'Cargo', 'Incluído pelo clube', 'CLT mensal (R$)', 'CLT início', 'CLT término', 'CLT meses em atraso', 'CLT em atraso (R$)', 'CLT situação', 'Imagem mensal (R$)', 'Imagem início', 'Imagem término', 'Imagem meses em atraso', 'Imagem em atraso (R$)', 'Imagem situação', 'Folha mensal (R$)', 'Luvas (R$)', 'Parcelas', 'Luvas em atraso (R$)'],
    ...solvElencoPessoasVisiveis(lista.slice()).map((p) => [p.n, SOLV_ELENCO_GRUPOS[p.cat] || 'Outros', p.cargo, p.inc ? 'Sim' : '', r(p.clt), solvData(p.cltIni), solvData(p.cltFim), at(p.cltAtraso, 'meses'), at(p.cltAtraso, 'valor'), at(p.cltAtraso, 'sit'), r(p.img), solvData(p.imgIni), solvData(p.imgFim), at(p.imgAtraso, 'meses'), at(p.imgAtraso, 'valor'), at(p.imgAtraso, 'sit'), r(p.clt + p.img), p.luvas ? r(p.luvas.total) : '', p.luvas ? { n: p.luvas.n, inteiro: true } : '', p.luvas ? r(p.luvas.atraso) : ''])];
  const parcelas = [['Nome', 'Vencimento', 'Valor (R$)', 'Situação'], ...lista.filter((p) => p.luvas).flatMap((p) => p.luvas.parcelas.map((x) => [p.n, solvData(x[0]), r(x[1]), SOLV_ELENCO_SIT[x[2]] || '']))];
  const nomeArq = solvElencoChave(solvElencoUI.clube).replace(/ /g, '-');
  baixarArquivo(montarXlsx([{ nome: 'Pessoas', linhas: pessoas }, { nome: 'Parcelas de luvas', linhas: parcelas }]), `custo-de-elenco-${nomeArq}-${solvElencoUI.ciclo}.xlsx`, SOLV_MIME_XLSX);
}

// Cliques do painel por pessoa. Devolve true quando tratou.
function solvElencoCliquePainel(event, painel) {
  const b = event.target.closest('[data-sv-elenco-abrir],[data-sv-elenco-fechar],[data-sv-elenco-filtro],[data-sv-elenco-luvas],[data-sv-elenco-exportar]');
  if (!b) return false;
  const d = b.dataset;
  if (d.svElencoAbrir !== undefined) { Object.assign(solvElencoUI, { clube: d.svElencoAbrir, filtro: 'todos', busca: '', luvasAbertas: new Set() }); solvRender(painel.id); painel.querySelector('.sv-pe .ind-fechar')?.focus(); return true; }
  if (d.svElencoFechar !== undefined) { const nome = solvElencoUI.clube; solvElencoUI.clube = ''; solvRender(painel.id); Array.from(painel.querySelectorAll('[data-sv-elenco-abrir]')).find((x) => x.dataset.svElencoAbrir === nome)?.focus(); return true; }
  if (d.svElencoFiltro !== undefined) { solvElencoUI.filtro = d.svElencoFiltro; solvRender(painel.id); return true; }
  if (d.svElencoLuvas !== undefined) { const k = d.svElencoLuvas; if (solvElencoUI.luvasAbertas.has(k)) solvElencoUI.luvasAbertas.delete(k); else solvElencoUI.luvasAbertas.add(k); solvRender(painel.id); return true; }
  if (d.svElencoExportar !== undefined) { solvElencoExportarClube(); return true; }
  return false;
}

(() => {
  if (typeof document === 'undefined') return;
  const painel = document.querySelector('#solv-elenco');
  if (!painel) return;
  // A rolagem da página fica parada enquanto o painel está aberto.
  painel.addEventListener('input', (event) => {
    if (!event.target.matches('[data-sv-elenco-busca]')) return;
    solvElencoUI.busca = event.target.value;
    const pos = event.target.selectionStart;
    solvRender('solv-elenco');
    const campo = painel.querySelector('[data-sv-elenco-busca]');
    if (campo) { campo.focus(); try { campo.setSelectionRange(pos, pos); } catch (e) { /* busca */ } }
  });
  painel.addEventListener('change', (event) => {
    if (!event.target.matches('[data-sv-elenco-ordem-pessoas]')) return;
    solvElencoUI.ordemPessoas = event.target.value;
    solvRender('solv-elenco');
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !solvElencoUI.clube || !painel.classList.contains('active-panel')) return;
    solvElencoUI.clube = '';
    solvRender('solv-elenco');
  });
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { solvElencoUI, solvElencoLinhasExport, solvElencoPessoasVisiveis };
}
