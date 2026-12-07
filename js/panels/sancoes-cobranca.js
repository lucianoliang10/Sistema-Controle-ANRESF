// Casos › Sanções: cobrança e prazos dentro da própria página.
//
// O cálculo está em js/sancao-cobranca.js. Aqui ficam:
//   * a carga do que foi digitado à mão (/api/cobranca);
//   * o indicador "Multas" e a faixa "Cobrança e prazos" (vencidos, próximos
//     15 dias, pagos ou cumpridos nos últimos 30 dias);
//   * o texto de situação nas etiquetas das sanções e o filtro "Situação da
//     cobrança";
//   * o painel lateral do item: linha do tempo, pagamentos e correções;
//   * o resumo para a Diretoria e a aba "Cobrança" do Excel.
// js/panels/sancoes.js chama estas funções.

const cbUI = { registros: [], carregado: false, promessa: null, semTabela: false, erro: '', versao: 0, cache: null, aberto: '', enviando: false, aviso: null, copiado: '' };

const CB_CLASSES = { vencido_sem_comprovacao: 'cb-vencido', vence_em_breve: 'cb-breve', em_prazo: 'cb-prazo', suspenso: 'cb-suspenso', pago: 'cb-ok', cumprido: 'cb-ok', executado: 'cb-exec' };

async function cbCarregar(forcar = false) {
  if (cbUI.carregado && !forcar) return undefined;
  if (cbUI.promessa && !forcar) return cbUI.promessa;
  cbUI.promessa = (async () => {
    try {
      const resposta = await fetch('/api/cobranca');
      const dados = await resposta.json().catch(() => null);
      if (!resposta.ok || !dados) throw new Error((dados && dados.erro) || 'Não foi possível carregar a cobrança.');
      cbUI.registros = Array.isArray(dados.registros) ? dados.registros : [];
      cbUI.semTabela = Boolean(dados.semTabela);
      cbUI.erro = '';
    } catch (erro) {
      cbUI.erro = erro.message || 'Não foi possível carregar a cobrança.';
    }
    cbUI.carregado = true;
    cbUI.promessa = null;
    cbUI.versao += 1;
  })();
  return cbUI.promessa;
}

// Itens de cobrança, uma vez por carga de etapas e de registros.
function cbDadosPagina() {
  const montado = typeof sxDados === 'function' ? sxDados() : null;
  if (!montado) return { itens: [], porChave: new Map() };
  if (cbUI.cache && cbUI.cache.montado === montado && cbUI.cache.versao === cbUI.versao) return cbUI.cache.dados;
  const manuais = new Map(cbUI.registros.map((r) => [r.chave, r.dados || {}]));
  const itens = cbMontar(montado, manuais);
  const dados = { itens, porChave: new Map(itens.map((x) => [x.chave, x])) };
  cbUI.cache = { montado, versao: cbUI.versao, dados };
  return dados;
}

function cbItemDe(d, it) { return d && d.row ? cbDadosPagina().porChave.get(`${d.row.etapa_banco_id}:${it.tipo}`) || null : null; }
function cbItensDaDecisao(d) { return d && d.row ? cbDadosPagina().itens.filter((x) => x.etapaId === d.row.etapa_banco_id) : []; }

// Itens no recorte da página: série, clube, tipo e situação da cobrança.
function cbItensDoRecorte(ui = sxUI) {
  return cbDadosPagina().itens.filter((x) => sxTem(ui.series, x.serie || '—') && sxTem(ui.clubes, x.clube) && sxTem(ui.tipos, x.tipo) && sxTem(ui.cobranca || [], x.status));
}

// Filtro "Situação da cobrança" sobre uma decisão (a de 1ª instância ou a
// que ela altera).
function cbDecisaoPassa(d, ui = sxUI) {
  if (!ui.cobranca || !ui.cobranca.length) return true;
  const alvo = d.papel === 'primeira' ? d : d.alvo;
  return cbItensDaDecisao(alvo).some((x) => ui.cobranca.includes(x.status) && sxTem(ui.tipos, x.tipo));
}
function cbProcessoPassa(p, ui = sxUI) {
  if (!ui.cobranca || !ui.cobranca.length) return true;
  return p.vigente ? cbDecisaoPassa(p.vigente, ui) : false;
}

// ---------- peças da página ----------

function cbReais(v) { return typeof sxReaisCurto === 'function' ? sxReaisCurto(v) : `R$ ${Math.round(v || 0).toLocaleString('pt-BR')}`; }

// Sufixo da etiqueta e o botão que abre o painel do item.
function cbEtiquetaAttrs(x) {
  return x ? ` data-sx-cb="${esc(x.chave)}" role="button" tabindex="0"` : '';
}
function cbEtiquetaTexto(x) { return x ? ` · ${cbTextoSituacao(x)}` : ''; }
function cbEtiquetaClasse(x) { return x ? ` cb-tag ${CB_CLASSES[x.status] || ''}` : ''; }

function cbKpiHtml(ui = sxUI) {
  const r = cbResumoMultas(cbItensDoRecorte({ ...ui, cobranca: [] }).filter((x) => x.tipo === 'multa'));
  const ativo = sxUI.kpi === 'cb-multas';
  return `<button type="button" class="op-kpi op-kpi-btn blue${ativo ? ' ativo' : ''}" data-sx-kpi="cb-multas" aria-pressed="${ativo}" title="Mostrar as multas em aberto">
      <strong>${esc(cbReais(r.emAberto))}</strong><span>Multas em aberto</span>
      <small>exigíveis ${esc(cbReais(r.exigiveis))} · pagas ${esc(cbReais(r.pagas))}<br>das quais vencidas: <b>${esc(cbReais(r.vencidas))}</b>${r.suspensas ? ` · suspensas ${esc(cbReais(r.suspensas))}` : ''}</small></button>`;
}

function cbLinhaFaixa(x) {
  const valor = x.tipo === 'multa' ? (x.saldo || x.valor) : null;
  return `<li class="${CB_CLASSES[x.status] || ''}">
      <button type="button" class="cb-faixa-item" data-sx-cb="${esc(x.chave)}">
        <span class="cb-faixa-clube">${esc(x.clube)} <small>${esc(opCasoTitulo(x.caso))}</small></span>
        <span class="cb-faixa-sancao">${esc(SX_TIPOS[x.tipo].rotulo)}${valor ? ` ${esc(cbReais(valor))}` : ''}${x.pendencias.length ? ` <small class="cb-pend" title="${esc(x.pendencias.join(' · '))}">${esc(x.pendencias[0])}</small>` : ''}</span>
        <span class="cb-faixa-quando">${esc(cbTextoSituacao(x))}${x.vencimento.outras && x.vencimento.outras.length ? ` <small title="${esc(x.vencimento.outras.map((o) => `${o.rotulo}: regularizar até ${cbBr(o.ate)}`).join(' · '))}">+${x.vencimento.outras.length} ${x.vencimento.outras.length === 1 ? 'linha' : 'linhas'}</small>` : ''}${x.vencimento.linha ? `<small class="cb-faixa-linha">${esc(x.vencimento.linha.rotulo)}</small>` : ''}</span>
      </button>
      <button type="button" class="sx-vinculo cb-ir" data-sx-ir="${esc(x.etapaId)}">ver decisão</button></li>`;
}

function cbFaixaHtml(ui = sxUI) {
  if (cbUI.erro) return `<section class="op-card cb-faixa"><div class="op-card-body"><div class="op-empty">${esc(cbUI.erro)}</div></div></section>`;
  const itens = cbItensDoRecorte(ui);
  const { vencidos, proximos, encerrados } = cbListas(itens);
  const lista = (titulo, sub, l, vazio, cls) => `<div class="cb-col ${cls}"><h4>${esc(titulo)} <span class="op-muted">${l.length}</span></h4><p class="op-muted">${esc(sub)}</p>${l.length ? `<ul>${l.slice(0, 12).map(cbLinhaFaixa).join('')}</ul>${l.length > 12 ? `<p class="op-muted">e mais ${l.length - 12}. Use o filtro "Situação da cobrança" para ver todos.</p>` : ''}` : `<p class="cb-vazio">${esc(vazio)}</p>`}</div>`;
  const sql = cbUI.semTabela ? '<p class="cb-aviso">Para registrar pagamentos e correções, falta criar a tabela <code>sancoes_cobranca</code> no Supabase. Os prazos e situações abaixo já são calculados das etapas.</p>' : '';
  return `<section class="op-card cb-faixa" aria-label="Cobrança e prazos"><div class="op-card-head"><div><h3>Cobrança e prazos</h3><p class="op-muted">Multas e medidas que dependem do clube. Clique numa linha para ver a linha do tempo e registrar pagamento ou corrigir o vencimento.</p></div></div>
    <div class="op-card-body">${sql}<div class="cb-cols">
      ${lista('Vencidos sem comprovação', 'Prazo passou e não há pagamento nem certificação.', vencidos, 'Nada vencido.', 'vencidos')}
      ${lista('Vencem nos próximos 15 dias', 'Do mais próximo para o mais distante.', proximos, 'Nenhum vencimento nos próximos 15 dias.', 'proximos')}
      ${lista('Pagos ou cumpridos nos últimos 30 dias', 'Pagamento registrado ou Certificação de Cumprimento.', encerrados, 'Nada nos últimos 30 dias.', 'encerrados')}
    </div></div></section>`;
}

// ---------- painel lateral ----------

function cbDataHora(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
}

function cbPainelHtml() {
  if (!cbUI.aberto) return '';
  const x = cbDadosPagina().porChave.get(cbUI.aberto);
  if (!x) return '';
  const reais = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
  const evento = (ev) => `<li class="${ev.data && ev.data > cbHojeIso() ? 'futuro' : ''}"><span class="cb-tl-data">${ev.data ? esc(cbBr(ev.data)) : 'sem data'}</span><b>${esc(ev.titulo)}</b><span>${esc(ev.texto || '')}</span>${ev.pagamento && ev.pagamento.comprovante ? ` <a href="${esc(ev.pagamento.comprovante.url)}" target="_blank" rel="noopener">comprovante</a>` : ''}</li>`;
  const campo = (rotulo, valor, origem) => `<div class="cb-campo"><span>${esc(rotulo)}</span><b>${valor || '—'}</b>${origem ? `<small>${esc(origem)}</small>` : ''}</div>`;
  const bloqueado = cbUI.semTabela ? ' disabled' : '';
  const pagamentos = x.tipo === 'multa' ? `<section class="cb-secao"><h4>Pagamentos</h4>
      ${x.pagamentos.length ? `<ul class="cb-pagamentos">${x.pagamentos.map((p) => `<li><b>${esc(reais(p.valor))}</b> ${p.data ? `em ${esc(cbBr(p.data))}` : '<span class="cb-pend">sem data</span>'} <small>${esc(p.origem)}${p.autor ? ` · ${esc(p.autor)}, ${esc(cbDataHora(p.em))}` : ''}</small>${p.comprovante ? ` <a href="${esc(p.comprovante.url)}" target="_blank" rel="noopener">comprovante</a>` : ''}${p.origem === 'registrado' ? ` <button type="button" class="sx-link cb-remover" data-cb-remover="${esc(p.id)}"${bloqueado}>remover</button>` : ''}</li>`).join('')}</ul>` : '<p class="op-muted">Nenhum pagamento registrado.</p>'}
      <p class="cb-saldo">Valor ${x.valor ? esc(reais(x.valor)) : 'não informado'} · pago ${esc(reais(x.pago))} · <b>saldo ${esc(reais(x.saldo))}</b></p>
      <form class="cb-form" data-cb-form="pagamento"><b>Registrar pagamento</b>
        <label>Data<input type="date" name="data" required max="${cbHojeIso()}"></label>
        <label>Valor (R$)<input type="text" name="valor" inputmode="decimal" required placeholder="${x.saldo ? esc(x.saldo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })) : '0,00'}"></label>
        <label>Comprovante<input type="file" name="comprovante" accept=".pdf,image/*"></label>
        <button type="submit" class="op-btn ind-btn-primario"${bloqueado}>Registrar</button></form></section>` : '';
  const hist = x.historico.length ? `<section class="cb-secao"><h4>Histórico</h4><ul class="cb-hist">${x.historico.slice().reverse().map((h) => `<li><b>${esc(h.acao)}</b>${h.de ? ` de ${esc(h.de)}` : ''}${h.para ? ` para ${esc(h.para)}` : ''}${h.motivo ? ` · ${esc(h.motivo)}` : ''}<small>${esc(h.autor || '')}, ${esc(cbDataHora(h.em))}</small></li>`).join('')}</ul></section>` : '';
  return `<div class="cb-fundo" data-cb-fechar></div><aside class="cb-painel" role="dialog" aria-modal="true" aria-label="Cobrança da sanção">
    <header><div><span class="op-label">${esc(opCasoTitulo(x.caso))} · ${esc(x.clube)}</span><h3>${esc(SX_TIPOS[x.tipo].rotulo)}${x.modalidade === 'condicional' ? ' condicional' : ''}${x.valor ? ` ${esc(reais(x.valor))}` : ''}</h3>
      <span class="sx-tag cb-tag ${CB_CLASSES[x.status] || ''}">${esc(CB_STATUS[x.status])} · ${esc(cbTextoSituacao(x))}</span></div>
      <button type="button" class="ind-fechar" data-cb-fechar aria-label="Fechar">×</button></header>
    <div class="cb-corpo">
      ${cbUI.aviso ? `<div class="ind-aviso ${cbUI.aviso.tipo === 'erro' ? 'erro' : 'ok'}" role="status">${esc(cbUI.aviso.texto)}</div>` : ''}
      ${x.pendencias.length ? `<div class="cb-pendencias">${x.pendencias.map((p) => `<span class="cb-pend">${esc(p)}</span>`).join('')}</div>` : ''}
      <div class="cb-campos">
        ${campo('Decisão', esc(`${sxIdLongo(x.decisao.row)} · ${x.decisao.orgao} · ${x.decisao.data || 'sem data'}`), x.processo)}
        ${campo('Fase', x.fase === 'recolhimento' ? 'Recolhimento da multa' : 'Regularização pelo clube', x.base !== x.decisao.row ? `pela ${cbRotuloEtapa(x.base)}` : '')}
        ${campo('Notificação', esc(cbBr(x.inicio.data)), x.inicio.origem || 'sem data de envio: informe abaixo ou na etapa')}
        ${campo('Prazo', esc(cbTextoPrazo(x.prazo)), x.prazo ? x.prazo.origem : 'o texto não diz o prazo')}
        ${campo('Vencimento', esc(cbBr(x.vencimento.data)), `${x.vencimento.origem || 'sem notificação ou sem prazo'}${x.vencimento.autor ? ` · ${x.vencimento.autor}, ${cbDataHora(x.vencimento.em)}` : ''}${x.vencimento.calculado && x.vencimento.origem === 'corrigido à mão' ? ` · o calculado seria ${cbBr(x.vencimento.calculado)}` : ''}`)}
        ${x.suspensao ? campo('Suspensão', esc(x.suspensao.motivo), cbRotuloEtapa(x.suspensao.row)) : ''}
        ${x.situacaoPor ? campo('Situação mudada por', esc(cbRotuloEtapa(x.situacaoPor)), `${cbBr(cbIso(x.situacaoPor.dataEnvio || x.situacaoPor.dataEtapa)) || 'sem data'}${(() => { const cats = typeof sxCategoriasCertificacao === 'function' ? sxCategoriasCertificacao(x.situacaoPor) : null; return cats ? ` · categorias: ${(x.linhas || []).filter((l) => cats.has(l.chave)).map((l) => l.rotulo).join(', ') || [...cats].join(', ')}` : ''; })()}`) : ''}
      </div>
      ${x.linhas && x.linhas.length ? `<section class="cb-secao"><h4>Linhas da decisão</h4><p class="op-muted">De onde vem esta sanção${x.item.linhasDe ? ` (${esc(cbRotuloEtapa(x.item.linhasDe))})` : ''}. O vencimento usa o "Regularizar até" mais próximo entre as linhas em aberto.</p>
        <ul class="cb-linhas">${x.linhas.map((l) => `<li class="${l.cumprida ? 'cumprida' : ''}${x.vencimento.linha && x.vencimento.linha.chave === l.chave ? ' usada' : ''}"><b>${esc(l.rotulo)}</b><span>${l.ate ? `regularizar até ${esc(cbBr(l.ate))}` : 'sem data'}</span><small>${l.cumprida ? `cumprida${l.certificadaPor ? ` · ${esc(cbRotuloEtapa(l.certificadaPor))}` : ''}` : (l.situacao === 'executada' ? 'executada' : 'em aberto')}${x.vencimento.linha && x.vencimento.linha.chave === l.chave ? ' · usada no vencimento' : ''}</small></li>`).join('')}</ul></section>` : ''}
      <section class="cb-secao"><h4>Linha do tempo</h4><ol class="cb-tl">${x.linhaDoTempo.map(evento).join('')}</ol></section>
      ${pagamentos}
      <section class="cb-secao"><h4>Corrigir</h4>
        <form class="cb-form" data-cb-form="vencimento"><b>Vencimento</b><label>Nova data<input type="date" name="data" value="${esc(x.vencimento.origem === 'corrigido à mão' ? x.vencimento.data : '')}"></label><label>Motivo<input type="text" name="motivo" maxlength="300" placeholder="Ex.: notificação recebida depois"></label>
          <button type="submit" class="op-btn"${bloqueado}>Salvar vencimento</button>${x.vencimento.origem === 'corrigido à mão' ? `<button type="button" class="op-btn" data-cb-acao="vencimento-calculado"${bloqueado}>Voltar ao calculado</button>` : ''}</form>
        <form class="cb-form" data-cb-form="notificacao"><b>Data da notificação</b><label>Data<input type="date" name="data" value="${esc(x.inicio.origem === 'informada à mão' ? x.inicio.data : '')}"></label><button type="submit" class="op-btn"${bloqueado}>Salvar notificação</button></form>
        <form class="cb-form" data-cb-form="prazo"><b>Prazo</b><label>Quantidade<input type="number" name="dias" min="1" max="3650" value="${esc(x.prazo && x.prazo.origem === 'informado à mão' ? x.prazo.dias : '')}"></label>
          <label>Contagem<select name="contagem"><option value="uteis">dias úteis</option><option value="corridos">dias corridos</option><option value="meses">meses</option></select></label><button type="submit" class="op-btn"${bloqueado}>Salvar prazo</button></form>
      </section>
      ${hist}
    </div></aside>`;
}

async function cbPostar(corpo) {
  const x = cbDadosPagina().porChave.get(corpo.chave);
  const resposta = await fetch('/api/cobranca', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caso: x ? x.caso : '', ...corpo }) });
  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok) throw new Error((dados && dados.erro) || 'Não foi possível gravar.');
  return dados;
}

async function cbExecutar(corpo, mensagem, redesenhar) {
  if (cbUI.enviando) return;
  cbUI.enviando = true; cbUI.aviso = null;
  try {
    await cbPostar(corpo);
    await cbCarregar(true);
    cbUI.aviso = { tipo: 'ok', texto: mensagem };
  } catch (erro) {
    cbUI.aviso = { tipo: 'erro', texto: erro.message || 'Não foi possível gravar.' };
  }
  cbUI.enviando = false;
  redesenhar();
}

async function cbAoEnviar(form, redesenhar) {
  const tipo = form.dataset.cbForm;
  const chave = cbUI.aberto;
  const f = new FormData(form);
  if (tipo === 'pagamento') {
    const valor = typeof arrLerValor === 'function' ? arrLerValor(f.get('valor')) : Number(f.get('valor'));
    if (!valor) { cbUI.aviso = { tipo: 'erro', texto: 'Valor não reconhecido. Use só números, como 50.000,00.' }; redesenhar(); return; }
    let comprovante = null;
    const arquivos = form.querySelector('input[name="comprovante"]').files;
    if (arquivos && arquivos.length) {
      try {
        const prep = await prepararArquivoAnexo(arquivos, `comprovante-${chave.replace(':', '-')}`);
        const url = await enviarArquivoParaStorage(prep);
        if (!url) throw new Error('O comprovante não foi enviado.');
        comprovante = { url, nome: prep.nome };
      } catch (erro) {
        cbUI.aviso = { tipo: 'erro', texto: `Pagamento não registrado: ${erro.message || 'falha ao enviar o comprovante.'}` }; redesenhar(); return;
      }
    }
    await cbExecutar({ acao: 'pagamento', chave, data: f.get('data'), valor, comprovante }, 'Pagamento registrado.', redesenhar);
  }
  if (tipo === 'vencimento') {
    if (!f.get('data')) { cbUI.aviso = { tipo: 'erro', texto: 'Informe a nova data de vencimento.' }; redesenhar(); return; }
    await cbExecutar({ acao: 'vencimento', chave, data: f.get('data'), motivo: f.get('motivo') }, 'Vencimento corrigido.', redesenhar);
  }
  if (tipo === 'notificacao') await cbExecutar({ acao: 'notificacao', chave, data: f.get('data') || null }, f.get('data') ? 'Data da notificação salva.' : 'Notificação voltou à data de envio da etapa.', redesenhar);
  if (tipo === 'prazo') await cbExecutar({ acao: 'prazo', chave, dias: f.get('dias') ? Number(f.get('dias')) : null, contagem: f.get('contagem') }, f.get('dias') ? 'Prazo salvo.' : 'Prazo voltou ao do texto.', redesenhar);
}

// Cliques da cobrança na página. Devolve true quando tratou.
function cbAoClicar(event, painel, redesenhar) {
  const alvo = event.target.closest('[data-sx-cb],[data-cb-fechar],[data-cb-remover],[data-cb-acao]');
  if (!alvo || !painel.contains(alvo)) return false;
  const d = alvo.dataset;
  if (d.sxCb !== undefined) { cbUI.aberto = d.sxCb; cbUI.aviso = null; redesenhar(); painel.querySelector('.cb-painel .ind-fechar')?.focus(); return true; }
  if (d.cbFechar !== undefined) { if (!cbUI.enviando) { cbUI.aberto = ''; cbUI.aviso = null; redesenhar(); } return true; }
  if (d.cbRemover !== undefined) {
    if (window.confirm('Remover este pagamento? A remoção fica no histórico do item.')) cbExecutar({ acao: 'remover-pagamento', chave: cbUI.aberto, id: d.cbRemover }, 'Pagamento removido.', redesenhar);
    return true;
  }
  if (d.cbAcao === 'vencimento-calculado') { cbExecutar({ acao: 'vencimento', chave: cbUI.aberto, data: null }, 'Vencimento voltou ao calculado.', redesenhar); return true; }
  return false;
}

// ---------- Início e Processos ----------

// Itens em prazo ou vencidos viram pendência do clube na tela Início, no
// formato das etapas críticas (js/panels/pendencias.js).
function cbRegistrosPrazo() {
  if (typeof sxDados !== 'function' || typeof caseSummaries !== 'function') return [];
  let itens;
  try { itens = cbDadosPagina().itens; } catch (e) { return []; }
  return itens.filter((x) => x.aberto).map((x) => {
    const iso = x.vencimento.data || '';
    const valor = x.tipo === 'multa' && (x.saldo || x.valor) ? ` ${cbReais(x.saldo || x.valor)}` : '';
    const nomeEtapa = x.base.etapa;
    return {
      id: `cb-${x.chave}`, etapa_id: x.base.etapa_banco_id, status_etapa: 'Pendente Clube', data_final: iso,
      tipoPrazo: 'Etapa', numeroCasoPrazo: x.caso,
      casoTitulo: typeof prazoTituloCaso === 'function' ? prazoTituloCaso(x.caso) : opCasoTitulo(x.caso),
      casoLabel: typeof prazoLabelCaso === 'function' ? prazoLabelCaso(x.caso) : opCasoTitulo(x.caso),
      clubePrazo: x.clube, origemPrazo: x.origem || 'Sem origem', seriePrazo: x.serie || '—',
      etapaBasePrazo: nomeEtapa, etapaNome: `${cbRotuloEtapa(x.base)} · Pendente Clube`,
      processoPrazo: typeof prazoProcesso === 'function' ? prazoProcesso(nomeEtapa) : '',
      observacaoPrazo: `Cobrança: ${SX_TIPOS[x.tipo].rotulo}${valor} · ${cbTextoSituacao(x)}${x.pendencias.length ? ` · ${x.pendencias.join(' · ')}` : ''}`,
      responsavelPrazo: 'Clube', minhaPrazo: false,
      dataInicialPrazo: cbBr(x.inicio.data) || '—', dataFinalPrazo: cbBr(iso) || '—',
      grupoPrazo: typeof prazoGrupoEtapa === 'function' ? prazoGrupoEtapa(iso) : (iso ? 'upcoming' : 'no-date'),
      diasPrazo: x.dias === null ? null : x.dias,
    };
  });
}

// Vencimento mais próximo dos itens em aberto de um caso (para Processos).
function cbPrazoDoCaso(caso) {
  if (typeof sxDados !== 'function' || typeof caseSummaries !== 'function') return null;
  let itens;
  try { itens = cbDadosPagina().itens; } catch (e) { return null; }
  const abertos = itens.filter((x) => String(x.caso) === String(caso) && x.aberto && x.vencimento.data).sort((a, b) => a.vencimento.data.localeCompare(b.vencimento.data));
  return abertos.length ? { vencimento: cbBr(abertos[0].vencimento.data), item: abertos[0] } : null;
}

// ---------- resumo para a Diretoria e Excel ----------

async function cbCopiarResumo(redesenhar) {
  const itens = cbItensDoRecorte({ ...sxUI, tipos: [], cobranca: [] });
  const m = sxDados();
  const recursos = m.processos.filter((p) => p.emRecurso && sxTem(sxUI.series, p.serie || '—') && sxTem(sxUI.clubes, p.clube));
  const texto = cbResumoDiretoria(itens, { recursosPendentes: recursos });
  let ok = false;
  try { await navigator.clipboard.writeText(texto); ok = true; } catch (e) { ok = false; }
  cbUI.copiado = ok ? 'ok' : texto;
  redesenhar();
  if (ok) setTimeout(() => { if (cbUI.copiado === 'ok') { cbUI.copiado = ''; redesenhar(); } }, 2500);
}

function cbCopiadoHtml() {
  if (!cbUI.copiado) return '';
  if (cbUI.copiado === 'ok') return '<div class="cb-toast" role="status">Resumo copiado. Cole no WhatsApp ou no e-mail.</div>';
  return `<div class="ind-modal-fundo"><div class="ind-modal" role="dialog" aria-modal="true" aria-label="Resumo para a Diretoria"><header><div><span class="op-label">Cobrança e prazos</span><h3>Resumo para a Diretoria</h3></div><button type="button" class="ind-fechar" data-cb-copiado-fechar aria-label="Fechar">×</button></header>
    <div class="ind-modal-corpo"><p class="ind-dim">O navegador não deixou copiar sozinho. Selecione o texto e copie.</p><textarea class="cb-resumo" readonly rows="16">${esc(cbUI.copiado)}</textarea></div><footer><button type="button" class="op-btn" data-cb-copiado-fechar>Fechar</button></footer></div></div>`;
}

function cbLinhasExport(ui = sxUI) {
  const n = (v) => (v === null || v === undefined || v === '' ? '' : { n: Number(v) });
  const cab = ['Caso', 'Clube', 'Série', 'Processo', 'Decisão', 'Sanção', 'Modalidade', 'Fase', 'Situação da cobrança', 'Situação em texto', 'Valor (R$)', 'Pago (R$)', 'Saldo (R$)', 'Pago em', 'Notificação', 'Origem da notificação', 'Prazo', 'Origem do prazo', 'Vencimento', 'Origem do vencimento', 'Linhas (regularizar até)', 'Dias para o vencimento', 'Pendências', 'Ordem de Cumprimento', 'Suspensão'];
  return [cab, ...cbItensDoRecorte(ui).map((x) => [
    opCasoTitulo(x.caso), x.clube, x.serie, x.processo, `${sxIdLongo(x.decisao.row)} · ${x.decisao.data || ''}`, SX_TIPOS[x.tipo].rotulo, x.modalidade === 'condicional' ? 'Condicional' : 'Direta',
    x.fase === 'recolhimento' ? 'Recolhimento' : 'Regularização', CB_STATUS[x.status], cbTextoSituacao(x), n(x.valor), n(x.tipo === 'multa' ? x.pago : ''), n(x.tipo === 'multa' ? x.saldo : ''), cbBr(x.pagoEm),
    cbBr(x.inicio.data), x.inicio.origem, cbTextoPrazo(x.prazo), x.prazo ? x.prazo.origem : '', cbBr(x.vencimento.data), x.vencimento.origem, cbTextoLinhas(x).join('; '), x.dias === null ? '' : { n: x.dias, inteiro: true },
    x.pendencias.join('; '), x.ordem ? cbRotuloEtapa(x.ordem) : '', x.suspensao ? `${x.suspensao.motivo} (${cbRotuloEtapa(x.suspensao.row)})` : '',
  ])];
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { cbUI, cbDadosPagina, cbItensDoRecorte, cbLinhasExport };
}
