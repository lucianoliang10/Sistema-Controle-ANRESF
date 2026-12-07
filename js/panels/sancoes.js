// Página Casos › Sanções.
//
// Mostra o que foi lançado em "Sanções do caso" (Fluxograma): uma linha por
// sanção de cada linha da decisão que vale no processo, com a categoria, o
// "Regularizar até" e o status. O status é o escolhido à mão na janela ou, em
// "Automático", o calculado pelas etapas (js/sancao-estruturada.js,
// sxSancoesLancadas).
//
// De cima para baixo:
//   * cinco cartões, um por status, que também filtram a lista;
//   * o aviso de prazos de regularização vencidos e a vencer;
//   * filtros de série, tipo de sanção, clube e busca;
//   * a lista, caso a caso, com o botão que abre "Sanções do caso" para
//     lançar ou corrigir;
//   * as decisões finalizadas ainda sem sanção lançada.
// Na linha de uma multa, "pagamento" abre o painel de cobrança (pagamentos e
// comprovantes), de js/panels/sancoes-cobranca.js.

// `series`, `clubes`, `tipos` e `cobranca` também são lidos pela cobrança
// (cbItensDoRecorte, cbLinhasExport, cbCopiarResumo).
const sxUI = { status: [], prazo: '', series: [], tipos: [], clubes: [], cobranca: [], busca: '', kpi: '', cache: null };
const sxCb = () => typeof cbDadosPagina === 'function' && typeof cbMontar === 'function';
const SX_DIAS_AVISO = 15;
const SX_STATUS_CLASSE = { em_vigor: 'vigor', em_prazo: 'prazo', regularizada: 'regular', recurso: 'recurso', executada: 'exec' };
const SX_STATUS_AJUDA = {
  em_vigor: 'Sanções que estão valendo.',
  em_prazo: 'Condicionais: o clube ainda pode regularizar.',
  regularizada: 'O clube regularizou e a sanção caiu.',
  recurso: 'Afastadas no julgamento de recurso.',
  executada: 'O clube não regularizou e a sanção foi executada.',
};

// ---------- utilitários (usados também pela cobrança e pela migração) ----------

function sxTem(lista, valor) { return !lista || !lista.length || lista.includes(valor); }
function sxSit(it) { return it && it.situacao === 'sem_efeito' && it.motivo === 'cumprimento' ? 'cumprida' : (it ? it.situacao : null); }
function sxIdLongo(row) { return row.id ? `${sxIdCurto({ ...row, id: '' })} ${String(row.id).trim()}` : sxIdCurto(row); }
function sxReais(v) { return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }); }
function sxReaisCurto(v) {
  const n = Number(v || 0);
  if (n >= 1e6) return `R$ ${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (n >= 1e3) return `R$ ${(n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  return sxReais(n);
}
function sxPlural(n, um, varios) { return `${Number(n || 0).toLocaleString('pt-BR')} ${n === 1 ? um : varios}`; }
function sxDataBrIso(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; }
function sxHojeIso() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function sxChaveBusca(texto) { return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

// ---------- dados ----------

// Monta tudo uma vez por carga de dados (dadosFluxograma muda a cada recarga).
function sxDados() {
  const fonte = typeof dadosFluxograma !== 'undefined' ? dadosFluxograma : null;
  if (sxUI.cache && sxUI.cache.fonte === fonte) return sxUI.cache.montado;
  const montado = sxMontar(caseSummaries());
  sxUI.cache = { fonte, montado };
  return montado;
}

// Prazo de regularização de uma linha que ainda aguarda: 'vencido', 'breve'
// (até SX_DIAS_AVISO dias) ou ''.
function sxPrazoDaLinha(l) {
  if (l.status !== 'em_prazo' || l.dias === null || l.dias === undefined) return '';
  return l.dias < 0 ? 'vencido' : (l.dias <= SX_DIAS_AVISO ? 'breve' : '');
}

// Linhas da página com os filtros. `semStatus`: ignora o filtro de status e
// de prazo (para os cartões mostrarem todos os totais).
function sxLinhasFiltradas(todas, ui = sxUI, semStatus = false) {
  const busca = sxChaveBusca(ui.busca).trim();
  return todas.filter((l) => sxTem(ui.series, l.serie || '—') && sxTem(ui.tipos, l.tipo) && sxTem(ui.clubes, l.clube)
    && (semStatus || (sxTem(ui.status, l.status) && (!ui.prazo || sxPrazoDaLinha(l) === ui.prazo)))
    && (!busca || sxChaveBusca(`${l.clube} caso ${l.caso} ${l.rotulo} ${l.categoria} ${sxIdLongo(l.decisao)}`).includes(busca)));
}

function sxRecorte(m = sxDados(), ui = sxUI, hojeIso = sxHojeIso()) {
  const { linhas, semSancao } = sxSancoesLancadas(m, hojeIso);
  const base = sxLinhasFiltradas(linhas, ui, true);
  const visiveis = sxLinhasFiltradas(linhas, ui, false);
  const porStatus = Object.fromEntries(Object.keys(SX_STATUS_PAGINA).map((k) => [k, base.filter((l) => l.status === k)]));
  return {
    todas: linhas, base, visiveis, porStatus,
    vencidos: base.filter((l) => sxPrazoDaLinha(l) === 'vencido'), breve: base.filter((l) => sxPrazoDaLinha(l) === 'breve'),
    semSancao: semSancao.filter((d) => sxTem(ui.series, d.serie || '—') && sxTem(ui.clubes, d.clube)),
  };
}

// ---------- peças ----------

function sxCartoesHtml(recorte) {
  const cartao = (k) => {
    const l = recorte.porStatus[k];
    const ativo = sxUI.status.length === 1 && sxUI.status[0] === k;
    return `<button type="button" class="sp-cartao ${SX_STATUS_CLASSE[k]}${ativo ? ' ativo' : ''}" data-sp-status="${k}" aria-pressed="${ativo}" title="${ativo ? 'Mostrar todos os status' : 'Mostrar só este status'}">
        <strong>${l.length.toLocaleString('pt-BR')}</strong><span>${esc(SX_STATUS_PAGINA[k])}</span>
        <small>${esc(SX_STATUS_AJUDA[k])}${l.length ? `<br>em ${esc(sxPlural(new Set(l.map((x) => x.clube)).size, 'clube', 'clubes'))}` : ''}</small></button>`;
  };
  return `<div class="sp-cartoes" role="group" aria-label="Sanções por status">${Object.keys(SX_STATUS_PAGINA).map(cartao).join('')}</div>`;
}

function sxAvisoPrazosHtml(recorte) {
  if (!recorte.vencidos.length && !recorte.breve.length) return '';
  const botao = (tipo, lista, um, varios, cls) => (lista.length ? `<button type="button" class="sp-aviso-btn ${cls}${sxUI.prazo === tipo ? ' ativo' : ''}" data-sp-prazo="${tipo}" aria-pressed="${sxUI.prazo === tipo}"><b>${lista.length}</b> ${lista.length === 1 ? um : varios}</button>` : '');
  return `<div class="sp-aviso" role="status"><span>Prazo para regularizar:</span>
      ${botao('vencido', recorte.vencidos, 'sanção com o prazo vencido', 'sanções com o prazo vencido', 'vencido')}
      ${botao('breve', recorte.breve, `vence nos próximos ${SX_DIAS_AVISO} dias`, `vencem nos próximos ${SX_DIAS_AVISO} dias`, 'breve')}
      <small>Só as que ainda aguardam regularização. Clique para ver.</small></div>`;
}

function sxFiltrosHtml(recorte) {
  const series = Array.from(new Set(recorte.todas.map((l) => l.serie || '—'))).sort();
  const tipos = SX_ORDEM_TIPOS.filter((t) => recorte.todas.some((l) => l.tipo === t));
  const clubes = Array.from(new Set(recorte.todas.map((l) => l.clube))).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const chip = (grupo, valor, rotulo) => { const ativo = sxUI[grupo].includes(valor); return `<button type="button" class="sx-chip${ativo ? ' ativo' : ''}" data-sp-chip="${grupo}" data-sp-valor="${esc(valor)}" aria-pressed="${ativo}">${esc(rotulo)}</button>`; };
  return `<section class="op-card sp-filtros"><div class="sx-filtros">
      <div class="sx-filtro"><span class="op-label">Série</span><div class="sx-chips">${series.map((s) => chip('series', s, s === '—' ? 'Sem série' : `Série ${s}`)).join('')}</div></div>
      <div class="sx-filtro"><span class="op-label">Sanção</span><div class="sx-chips">${tipos.map((t) => chip('tipos', t, SX_TIPOS[t].rotulo)).join('')}</div></div>
      <div class="sx-filtro"><span class="op-label">Clube</span><div class="sx-chips">${sxUI.clubes.map((c) => chip('clubes', c, `${c} ×`)).join('')}
        <select class="sx-clube-add" data-sp-clube-add aria-label="Filtrar por clube"><option value="">${sxUI.clubes.length ? 'Outro clube…' : 'Todos os clubes'}</option>${clubes.filter((c) => !sxUI.clubes.includes(c)).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
        <input type="search" class="sp-busca" data-sp-busca placeholder="Buscar clube, caso, sanção ou decisão" value="${esc(sxUI.busca)}" aria-label="Buscar"></div></div>
    </div></section>`;
}

// Etiqueta do status de uma linha. À mão: mostra o que as etapas davam.
function sxStatusHtml(l) {
  const auto = l.aMao && l.statusAuto && l.statusAuto !== l.status ? ` · pelas etapas seria "${SX_STATUS_PAGINA[l.statusAuto]}"` : '';
  return `<span class="sp-status ${SX_STATUS_CLASSE[l.status]}" title="${esc(l.aMao ? `Status escolhido à mão em Sanções do caso${auto}` : 'Status automático, calculado pelas etapas do caso')}">${esc(SX_STATUS_PAGINA[l.status])}</span>${l.aMao ? ' <small class="sp-mao">à mão</small>' : ''}`;
}

function sxAteHtml(l) {
  if (!l.ate) return '<span class="sp-vazio">—</span>';
  const prazo = sxPrazoDaLinha(l);
  const quando = prazo === 'vencido' ? `vencido há ${-l.dias} ${l.dias === -1 ? 'dia' : 'dias'}` : (prazo === 'breve' ? (l.dias === 0 ? 'vence hoje' : `vence em ${l.dias} ${l.dias === 1 ? 'dia' : 'dias'}`) : '');
  return `<span class="sp-ate${prazo ? ` ${prazo}` : ''}">${esc(sxDataBrIso(l.ate))}</span>${quando ? `<small class="sp-quando ${prazo}">${esc(quando)}</small>` : ''}`;
}

// Multa: situação do pagamento, com o atalho para o painel de cobrança.
function sxPagamentoHtml(l) {
  if (l.tipo !== 'multa' || !sxCb()) return '';
  const x = cbDadosPagina().porChave.get(`${l.vigente.etapa_banco_id}:multa`);
  if (!x) return '';
  const texto = x.status === 'pago' ? 'paga' : (x.pago > 0 ? `pago ${sxReaisCurto(x.pago)} de ${sxReaisCurto(x.valor)}` : (x.fase === 'recolhimento' ? 'pagamento em aberto' : 'pagamento'));
  return `<button type="button" class="sp-pagamento${x.status === 'pago' ? ' pago' : ''}" data-sx-cb="${esc(x.chave)}" title="Ver a cobrança da multa e registrar pagamento">${esc(texto)}</button>`;
}

function sxListaHtml(recorte) {
  const grupos = new Map();
  recorte.visiveis.forEach((l) => { const k = String(l.caso); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(l); });
  const casos = Array.from(grupos.keys()).sort(compararCaso);
  const corpo = casos.map((caso) => {
    const linhas = grupos.get(caso);
    const p = linhas[0];
    const tr = linhas.map((l, i) => {
      const novaDecisao = i === 0 || linhas[i - 1].decisao !== l.decisao;
      return `<tr class="${sxPrazoDaLinha(l) ? `sp-${sxPrazoDaLinha(l)}` : ''}">
          <td class="sp-decisao">${novaDecisao ? `<b>${esc(sxIdLongo(l.decisao))}</b><span>${esc(l.decisao.dataEnvio || l.decisao.dataEtapa || 'sem data')}${l.processo ? ` · ${esc(l.processo)}` : ''}</span>` : ''}</td>
          <td>${l.categoria ? esc(l.categoria) : '<span class="sp-vazio" title="Decisão lançada só com o texto, sem categoria">sem categoria</span>'}</td>
          <td class="sp-sancao"><b>${esc(l.rotulo)}</b>${l.modalidade === 'condicional' ? ' <small>condicional</small>' : ''} ${sxPagamentoHtml(l)}</td>
          <td class="sp-col-ate">${sxAteHtml(l)}</td>
          <td class="sp-col-status">${sxStatusHtml(l)}</td>
        </tr>`;
    }).join('');
    return `<tbody><tr class="sp-caso"><th colspan="5"><div><span><b>${esc(opCasoTitulo(caso))}</b> ${esc(p.clube)}<small>${p.serie ? `Série ${esc(p.serie)}` : ''}${p.origem ? ` · ${esc(p.origem)}` : ''}</small></span>
        <button type="button" class="op-btn sp-editar" data-sp-editar="${esc(caso)}" data-sp-etapa="${esc(p.decisao.etapa_banco_id)}" title="Abrir este caso no Fluxograma, na janela Sanções do caso">Sanções do caso</button></div></th></tr>${tr}</tbody>`;
  }).join('');
  const filtrando = sxUI.status.length || sxUI.prazo || sxUI.series.length || sxUI.tipos.length || sxUI.clubes.length || sxUI.busca;
  return `<section class="op-card sp-lista"><div class="op-card-head"><div><h3>Sanções lançadas <span class="op-muted">${recorte.visiveis.length}${filtrando ? ` de ${recorte.todas.length}` : ''}</span></h3>
      <p class="op-muted">Uma linha por sanção, como está em "Sanções do caso". Para lançar, corrigir a data ou mudar o status, use o botão do caso.</p></div></div>
      <div class="op-card-body">${casos.length ? `<div class="op-table-wrap"><table class="op-tbl sp-tbl"><thead><tr><th>Decisão</th><th>Categoria</th><th>Sanção</th><th>Regularizar até</th><th>Status</th></tr></thead>${corpo}</table></div>`
    : `<div class="op-empty">${filtrando ? 'Nenhuma sanção com esses filtros.' : 'Nenhuma sanção lançada ainda. Abra um caso no Fluxograma e use o botão "Sanções do caso".'}</div>`}</div></section>`;
}

function sxSemSancaoHtml(recorte) {
  if (!recorte.semSancao.length) return '';
  const linhas = recorte.semSancao.slice().sort((a, b) => compararCaso(String(a.caso), String(b.caso))).map((d) => `<tr><td><b>${esc(opCasoTitulo(d.caso))}</b> ${esc(d.clube)}</td><td>${esc(sxIdLongo(d.row))}</td><td>${esc(d.data || 'sem data')}</td>
      <td class="sp-acao"><button type="button" class="op-btn" data-sp-editar="${esc(d.caso)}" data-sp-etapa="${esc(d.row.etapa_banco_id)}">Lançar sanção</button></td></tr>`).join('');
  return `<section class="op-card sp-sem"><div class="op-card-head"><div><h3>Decisões sem sanção lançada <span class="op-muted">${recorte.semSancao.length}</span></h3><p class="op-muted">Decisões finalizadas em que o campo de sanção está vazio. Lance a sanção ou, se não houve, escreva o desfecho (Arquivamento, Sem sanção).</p></div></div>
      <div class="op-card-body"><div class="op-table-wrap"><table class="op-tbl sp-tbl-sem"><thead><tr><th>Caso</th><th>Decisão</th><th>Data</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div></div></section>`;
}

async function renderSancoesPagina() {
  const painel = document.querySelector('#sancoes');
  if (!painel) return;
  await opLoad();
  if (sxCb()) await cbCarregar();
  const recorte = sxRecorte();
  // O cabeçalho padrão (opHero) já traz Imprimir/PDF e Limpar filtros.
  const acoes = `${sxCb() ? '<button type="button" class="op-btn" data-sp-acao="resumo-diretoria">Copiar resumo para a Diretoria</button>' : ''}<button type="button" class="op-btn" data-sp-acao="exportar">Exportar Excel</button>`;
  painel.innerHTML = `<div class="op-layout">
    ${opHero('Sanções', 'Sanções', 'As sanções lançadas em "Sanções do caso", no Fluxograma: o que está em vigor, o que aguarda o clube regularizar, o que caiu e o que foi executado.', 'red', acoes)}
    <div class="sx-print">
      ${sxCartoesHtml(recorte)}
      ${sxAvisoPrazosHtml(recorte)}
      ${sxFiltrosHtml(recorte)}
      ${sxListaHtml(recorte)}
      ${sxSemSancaoHtml(recorte)}
    </div>
    ${sxCb() ? cbPainelHtml() + cbCopiadoHtml() : ''}
  </div>`;
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel('sancoes');
}

// ---------- Excel ----------

function sxLinhasExport(recorte = sxRecorte()) {
  const cab = ['Caso', 'Clube', 'Série', 'Origem', 'Processo', 'Decisão', 'Data da decisão', 'Categoria', 'Sanção', 'Tipo', 'Modalidade', 'Valor da multa (R$)', 'Regularizar até', 'Dias para o prazo', 'Status', 'Status definido', 'Pelas etapas seria', 'Multa paga (R$)', 'Saldo da multa (R$)'];
  const n = (v) => (v === null || v === undefined || v === '' ? '' : { n: Math.round(Number(v) * 100) / 100 });
  return [cab, ...recorte.visiveis.slice().sort((a, b) => compararCaso(String(a.caso), String(b.caso))).map((l) => {
    const x = l.tipo === 'multa' && sxCb() ? cbDadosPagina().porChave.get(`${l.vigente.etapa_banco_id}:multa`) : null;
    return [opCasoTitulo(l.caso), l.clube, l.serie || '', l.origem || '', l.processo || '', sxIdLongo(l.decisao), l.decisao.dataEnvio || l.decisao.dataEtapa || '', l.categoria || 'sem categoria', l.rotulo, SX_TIPOS[l.tipo].rotulo,
      l.modalidade === 'condicional' ? 'Condicional' : 'Direta', n(l.valor), sxDataBrIso(l.ate), l.dias === null || l.dias === undefined ? '' : { n: l.dias, inteiro: true }, SX_STATUS_PAGINA[l.status], l.aMao ? 'À mão' : 'Automático',
      l.aMao && l.statusAuto ? SX_STATUS_PAGINA[l.statusAuto] : '', x ? n(x.pago) : '', x ? n(x.saldo) : ''];
  })];
}

function sxExportar() {
  const abas = [{ nome: 'Sanções', linhas: sxLinhasExport() }];
  if (sxCb() && typeof cbLinhasExport === 'function') abas.push({ nome: 'Cobrança das multas', linhas: cbLinhasExport({ ...sxUI, tipos: ['multa'], cobranca: [] }) });
  baixarArquivo(montarXlsx(abas), `sancoes-${sxHojeIso()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

// ---------- eventos ----------

function sxLimparFiltros() { Object.assign(sxUI, { status: [], prazo: '', series: [], tipos: [], clubes: [], cobranca: [], busca: '', kpi: '' }); }

function sxAlternar(lista, valor) { return lista.includes(valor) ? lista.filter((x) => x !== valor) : lista.concat([valor]); }

(() => {
  if (typeof document === 'undefined') return;
  const painel = document.querySelector('#sancoes');
  if (!painel) return;
  const redesenhar = () => renderSancoesPagina();
  painel.addEventListener('click', (event) => {
    if (event.target.closest('a')) return; // links (comprovante) abrem sozinhos
    // Cobrança da multa: o botão "pagamento" e o painel lateral.
    if (sxCb() && cbAoClicar(event, painel, redesenhar)) { event.stopPropagation(); return; }
    if (event.target.closest('[data-cb-copiado-fechar]')) { cbUI.copiado = ''; return redesenhar(); }
    if (event.target.closest('.cb-painel')) return;
    const alvo = event.target.closest('button');
    if (!alvo || !painel.contains(alvo)) return;
    const d = alvo.dataset;
    if (d.spAcao === 'exportar') return sxExportar();
    if (d.spAcao === 'resumo-diretoria') return cbCopiarResumo(redesenhar);
    if (d.opPrint !== undefined) return imprimirSomente(painel.querySelector('.sx-print'));
    if (d.opClear !== undefined) { sxLimparFiltros(); return redesenhar(); }
    // Cartão de status: liga ou desliga o filtro daquele status.
    if (d.spStatus !== undefined) { sxUI.status = sxUI.status.length === 1 && sxUI.status[0] === d.spStatus ? [] : [d.spStatus]; sxUI.prazo = ''; return redesenhar(); }
    if (d.spPrazo !== undefined) { sxUI.prazo = sxUI.prazo === d.spPrazo ? '' : d.spPrazo; sxUI.status = []; return redesenhar(); }
    if (d.spChip) { sxUI[d.spChip] = sxAlternar(sxUI[d.spChip], d.spValor); return redesenhar(); }
    // Abre o caso no Fluxograma, já na janela "Sanções do caso".
    if (d.spEditar !== undefined) {
      if (typeof opGoCaso === 'function') opGoCaso(d.spEditar);
      if (typeof abrirModalSancoesCaso === 'function') abrirModalSancoesCaso(d.spEtapa || '');
    }
  });
  painel.addEventListener('submit', (event) => {
    const form = event.target.closest('[data-cb-form]');
    if (!form) return;
    event.preventDefault();
    cbAoEnviar(form, redesenhar);
  });
  // A busca refaz a lista sem tirar o cursor do campo.
  painel.addEventListener('input', (event) => {
    if (!event.target.matches('[data-sp-busca]')) return;
    sxUI.busca = event.target.value;
    const pos = event.target.selectionStart;
    Promise.resolve(redesenhar()).then(() => { const campo = painel.querySelector('[data-sp-busca]'); if (campo) { campo.focus(); try { campo.setSelectionRange(pos, pos); } catch (e) { /* busca */ } } });
  });
  painel.addEventListener('change', (event) => {
    if (!event.target.matches('[data-sp-clube-add]') || !event.target.value) return;
    sxUI.clubes = sxAlternar(sxUI.clubes, event.target.value);
    redesenhar();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !painel.classList.contains('active-panel') || !sxCb() || cbUI.enviando) return;
    if (cbUI.aberto) { cbUI.aberto = ''; cbUI.aviso = null; redesenhar(); } else if (cbUI.copiado && cbUI.copiado !== 'ok') { cbUI.copiado = ''; redesenhar(); }
  });
  // Sistema aberto direto nesta página (ex.: depois de recarregar).
  if (painel.classList.contains('active-panel')) redesenhar();
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { sxUI, sxRecorte, sxLinhasExport, sxLinhasFiltradas, sxPrazoDaLinha };
}
