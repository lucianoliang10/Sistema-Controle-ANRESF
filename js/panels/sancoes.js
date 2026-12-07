// Página Casos › Sanções ("Sanções e Julgamentos"), refeita sobre as sanções
// estruturadas (js/sancao-estruturada.js).
//
// O que ela responde, de cima para baixo:
//   * conferência: quantos autos, decisões e processos com sanção há no recorte;
//     cada número é clicável e mostra a lista que ele contou;
//   * quatro indicadores: processos com sanção, medidas executadas,
//     condicionais em prazo e multas cobradas;
//   * sanções por tipo e situação (executada, condicional, em vigor);
//   * quem decidiu: órgão, relatores, sem relatoria e aguardando distribuição;
//   * a lista de decisões, da mais recente para a mais antiga.
// Os filtros (período, série, órgão, tipo, situação e clube) se combinam e
// valem para tudo na página.
//
// Unidades de contagem:
//   * "processo com sanção": processo sancionador (um por Auto de Infração)
//     cuja decisão de 1ª instância aplicou sanção que continua de pé. Um caso
//     pode ter vários. O Panorama ainda conta pela regra antiga (por sufixo
//     PSS/PSO); a linha de conferência mostra as diferenças caso a caso;
//   * "medida" é um tipo de sanção num processo: o processo com advertência e
//     transfer ban tem duas medidas.
//   * recurso, execução e cumprimento não criam sanção: mudam a situação da
//     sanção da 1ª instância e aparecem logo abaixo dela na lista.

const SX_PERIODOS = [
  ['tudo', 'Todo o período'],
  ['ano', 'Este ano'],
  ['12m', 'Últimos 12 meses'],
  ['90d', 'Últimos 90 dias'],
];
// Rótulo curto dos tipos, para as colunas estreitas.
const SX_CURTO = { advertencia: 'Advert.', multa: 'Multa', transfer_ban: 'T. ban', exclusao_parfb: 'PARF-B', retencao_receitas: 'Ret.', deducao_pontos: 'Pontos' };
// Situação como a página mostra: a condicional que o clube cumpriu fica sem
// efeito no motor, mas aqui tem cor e filtro próprios.
const SX_SIT_PAGINA = { executada: 'Executada', aplicada: 'Em vigor', em_prazo: 'Condicional em prazo', cumprida: 'Cumprida pelo clube', sem_efeito: 'Sem efeito' };
const SX_ORDEM_SIT_PAGINA = Object.keys(SX_SIT_PAGINA);
const SX_SIT_CONTAM = ['executada', 'aplicada', 'em_prazo', 'cumprida'];
function sxSit(it) { return it && it.situacao === 'sem_efeito' && it.motivo === 'cumprimento' ? 'cumprida' : (it ? it.situacao : null); }
const sxUI = { periodo: 'tudo', series: [], orgaos: [], tipos: [], situacoes: [], clubes: [], relatorias: [], cobranca: [], relAberto: '', lista: '', kpi: '', agrupar: false, foco: '', cache: null };
const sxCb = () => typeof cbDadosPagina === 'function' && typeof cbMontar === 'function';

// Chave da relatoria para o filtro: o nome do relator, ou o motivo de não
// haver relator ("@pss_sumario", "@presidencia"...).
function sxChaveRelatoria(r) { return !r ? '' : (r.tipo === 'relator' ? r.nome : `@${r.tipo}`); }
function sxRotuloRelatoria(chave) {
  if (!String(chave).startsWith('@')) return chave;
  return SX_RELATORIA[chave.slice(1)] || chave;
}

// ---------- dados ----------

// Monta tudo uma vez por carga de dados (dadosFluxograma muda a cada recarga).
function sxDados() {
  const fonte = typeof dadosFluxograma !== 'undefined' ? dadosFluxograma : null;
  if (sxUI.cache && sxUI.cache.fonte === fonte) return sxUI.cache.montado;
  const montado = sxMontar(caseSummaries());
  sxUI.cache = { fonte, montado };
  return montado;
}

function sxInicioPeriodo(periodo, hoje = new Date()) {
  const h = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  if (periodo === 'ano') return new Date(h.getFullYear(), 0, 1).getTime();
  if (periodo === '12m') return new Date(h.getFullYear() - 1, h.getMonth(), h.getDate()).getTime();
  if (periodo === '90d') return h.getTime() - 90 * 86400000;
  return 0;
}

function sxNoPeriodo(ms, ui = sxUI) {
  const inicio = sxInicioPeriodo(ui.periodo);
  return !inicio || (ms && ms >= inicio);
}

const sxTem = (lista, valor) => !lista.length || lista.includes(valor);

// Os itens de uma decisão ou processo que passam nos filtros de tipo e situação.
function sxItensFiltrados(itens, ui = sxUI) {
  return (itens || []).filter((it) => it.situacao && sxTem(ui.tipos, it.tipo) && sxTem(ui.situacoes, sxSit(it)));
}
const sxFiltraItem = (ui) => ui.tipos.length || ui.situacoes.length;

// Processo no recorte: período pela data da decisão em vigor; série, clube e
// órgão; e, com filtro de tipo ou situação, ao menos um item que passe.
function sxProcessoNoRecorte(p, ui = sxUI) {
  const d = p.vigente;
  if (!sxNoPeriodo(d ? d.ms : 0, ui)) return false;
  if (!sxTem(ui.series, p.serie || '—') || !sxTem(ui.clubes, p.clube)) return false;
  // Órgão e relatoria: os da decisão de 1ª instância ou os de um recurso
  // julgado no processo (com "Órgão: Plenário", os processos que o
  // Plenário julgou).
  const decisores = d ? [d, ...(d.recursos || [])] : [];
  if (ui.orgaos.length && !decisores.some((x) => ui.orgaos.includes(x.orgao))) return false;
  if (ui.relatorias.length && !decisores.some((x) => ui.relatorias.includes(sxChaveRelatoria(x.relatoria)))) return false;
  if (sxFiltraItem(ui) && !sxItensFiltrados(p.itens, ui).length) return false;
  if (sxCb() && !cbProcessoPassa(p, ui)) return false;
  return true;
}

// Decisão de 1ª instância no recorte, junto com o que a altera (recurso,
// execução, cumprimento): passa se ela ou uma decisão filha passar no
// período, órgão e relatoria. Decisão só com desfecho (arquivamento etc.)
// aparece enquanto não houver filtro de tipo ou situação.
function sxDecisaoNoRecorte(d, ui = sxUI) {
  if (!sxTem(ui.series, d.serie || '—') || !sxTem(ui.clubes, d.clube)) return false;
  const familia = [d, ...sxFilhosListaveis(d)];
  const passa = (x) => sxNoPeriodo(x.ms, ui)
    && (!ui.orgaos.length || ui.orgaos.includes(x.orgao))
    && (!ui.relatorias.length || ui.relatorias.includes(sxChaveRelatoria(x.relatoria)));
  if (!familia.some(passa)) return false;
  if (sxCb() && !cbDecisaoPassa(d, ui)) return false;
  if (sxFiltraItem(ui)) return sxItensFiltrados(d.itens, ui).length > 0;
  return true;
}

// Linhas principais da lista agrupada: as decisões de 1ª instância finalizadas.
function sxDecisaoListavel(d) { return d.papel === 'primeira' && d.finalizada && !d.prevista; }
// Recurso julgado, ordem expedida, Decisão da Presidência finalizada.
function sxFilhoListavel(f) { return f.papel !== 'primeira' && !!f.alvo && (f.classe === 'ordem' ? !sxEhAguardando(f.row) : f.finalizada); }

// Sanções que a linha da decisão mostra: as que ela aplicou (1ª instância),
// como ficaram depois dela (recurso, cumprimento) ou as que executou.
function sxItensDaLinha(d) {
  if (d.papel === 'primeira' || d.papel === 'execucao') return d.itens.filter((it) => it.situacao);
  return d.itensDepois || [];
}

// Decisão na lista por data: cada uma pela própria data, órgão e relatoria.
function sxDecisaoPlanaNoRecorte(d, ui = sxUI) {
  if (!sxTem(ui.series, d.serie || '—') || !sxTem(ui.clubes, d.clube)) return false;
  if (!sxNoPeriodo(d.ms, ui)) return false;
  if (ui.orgaos.length && !ui.orgaos.includes(d.orgao)) return false;
  if (ui.relatorias.length && !ui.relatorias.includes(sxChaveRelatoria(d.relatoria))) return false;
  if (sxCb() && !cbDecisaoPassa(d, ui)) return false;
  if (sxFiltraItem(ui)) return sxItensFiltrados(sxItensDaLinha(d), ui).length > 0;
  return true;
}

// "Ac. 052/2026", "Plenário 001/2026", "OC 004/2026".
function sxIdLongo(row) { return row.id ? `${sxIdCurto({ ...row, id: '' })} ${String(row.id).trim()}` : sxIdCurto(row); }
// Linhas filhas: recursos finalizados, ordens expedidas e decisões da
// Presidência finalizadas que executam ou encerram a sanção.
function sxFilhosListaveis(d) {
  return (d.filhos || []).filter(sxFilhoListavel)
    .sort((a, b) => (a.ms - b.ms) || (sxOrdem(a.row) - sxOrdem(b.row)));
}

// Medidas (tipo × processo) dos processos do recorte. O motor já guarda um
// item por tipo em cada processo, na situação mais forte.
function sxMedidas(processos, ui = sxUI) {
  return processos.flatMap((p) => sxItensFiltrados(p.itens, ui).map((it) => ({ caso: p.caso, clube: p.clube, item: it, sit: sxSit(it), processo: p })));
}

// Multas em reais: executadas (cobradas pela ordem), condicionais em prazo e
// diretas em vigor. Cada execução conta uma vez.
function sxMultas(processos, ui = sxUI) {
  const soma = { executada: 0, em_prazo: 0, aplicada: 0, lista: { executada: [], em_prazo: [], aplicada: [] } };
  if (!sxTem(ui.tipos, 'multa')) return soma;
  processos.forEach((p) => {
    const itens = p.vigente ? p.vigente.itens : [];
    itens.filter((it) => it.tipo === 'multa' && soma.lista[it.situacao] && sxTem(ui.situacoes, it.situacao)).forEach((it) => {
      const valor = it.situacao === 'executada' ? (it.valorExecutado || it.valor || 0) : (it.valor || 0);
      soma[it.situacao] += valor;
      soma.lista[it.situacao].push({ caso: p.caso, clube: p.clube, valor });
    });
  });
  return soma;
}

// ---------- formatação ----------

const SX_ICONE = {
  cadeado: '<svg class="sx-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2h.5A1 1 0 0 1 13 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h.5zm1.5 0h4V5a2 2 0 0 0-4 0v2z" fill="currentColor"/></svg>',
  ampulheta: '<svg class="sx-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.5h8v1h-.6v1.6c0 1.4-.8 2.7-2.1 3.4l-.4.2.4.3c1.3.7 2.1 2 2.1 3.4v1.6h.6v1H4v-1h.6v-1.6c0-1.4.8-2.7 2.1-3.4l.4-.3-.4-.2C5.4 6.8 4.6 5.5 4.6 4.1V2.5H4zm2 1v1.6c0 .9.5 1.7 1.3 2.2L8 6.7l.7-.4c.8-.5 1.3-1.3 1.3-2.2V2.5z" fill="currentColor"/></svg>',
  certo: '<svg class="sx-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.3 11.6 2.9 8.2l1-1 2.4 2.4 5.8-5.8 1 1z" fill="currentColor"/></svg>',
};

function sxReais(v) { return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }); }
function sxReaisCurto(v) {
  const n = Number(v || 0);
  if (n >= 1e6) return `R$ ${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (n >= 1e3) return `R$ ${(n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  return sxReais(n);
}
function sxPlural(n, um, varios) { return `${Number(n || 0).toLocaleString('pt-BR')} ${n === 1 ? um : varios}`; }
function sxDataBr(d) { return (d && d.data) || '—'; }

// Etiqueta de uma sanção na lista de decisões.
function sxEtiqueta(it, cobranca = null) {
  // Chamada também como .map(sxEtiqueta): o 2º argumento aí é o índice.
  const cb = cobranca && typeof cobranca === 'object' && cobranca.chave ? cobranca : null;
  const tipo = SX_TIPOS[it.tipo].rotulo;
  const valor = it.tipo === 'multa' && (it.valorExecutado || it.valor) ? ` ${sxReaisCurto(it.valorExecutado || it.valor)}${it.diaria ? '/dia' : ''}` : (it.tipo === 'deducao_pontos' && it.valor ? ` (${it.valor})` : '');
  const sit = sxSit(it);
  const cls = { executada: 'exec', aplicada: 'vigor', em_prazo: 'cond', cumprida: 'cumprida', sem_efeito: 'sem' }[sit] || 'sem';
  const icone = sit === 'em_prazo' ? SX_ICONE.ampulheta : (sit === 'executada' || sit === 'aplicada' ? SX_ICONE.cadeado : (sit === 'cumprida' ? SX_ICONE.certo : ''));
  const detalhe = [SX_SIT_PAGINA[sit] || 'Prevista'];
  if (sit === 'sem_efeito' && it.motivo && SX_MOTIVOS_SEM_EFEITO[it.motivo]) detalhe.push(SX_MOTIVOS_SEM_EFEITO[it.motivo]);
  if (it.modalidade === 'condicional' && sit !== 'em_prazo') detalhe.push('condicional');
  if (it.prazo) detalhe.push(`prazo de ${it.prazo}`);
  if (it.executadaEm) detalhe.push(`executada em ${it.executadaEm}`);
  if (it.porRecurso) detalhe.push('incluída em recurso');
  // Linhas da sanção por categoria: o "Regularizar até" de cada uma e quem
  // mudou a situação.
  if (it.manual) detalhe.push('situação definida à mão em "Sanções do caso"');
  const linhas = (it.linhas || []).filter((l) => l.ate || l.situacao);
  if (linhas.length) detalhe.push(linhas.map((l) => `${l.rotulo}: ${l.ate ? `regularizar até ${cbBr(l.ate)}` : 'sem data'}${l.definidaAMao ? ` · ${SX_STATUS_MANUAL[l.manual].rotulo.toLowerCase()}, definida à mão` : (l.situacao === 'sem_efeito' ? ` · cumprida${l.certificadaPor ? ` (${cbRotuloEtapa(l.certificadaPor)})` : ''}` : (l.situacao === 'executada' ? ' · executada' : ''))}`).join('; '));
  else if (it.certificadaPor) detalhe.push(`situação mudada pela ${cbRotuloEtapa(it.certificadaPor)}`);
  if (cb) detalhe.push(`Cobrança: ${CB_STATUS[cb.status]}. Clique para ver a linha do tempo.`);
  // Sem item de cobrança, a data mais próxima do "Regularizar até" vai na etiqueta.
  const reg = !cb && (sit === 'em_prazo' || sit === 'aplicada') && typeof sxRegularizarAte === 'function' ? sxRegularizarAte(it) : null;
  const extra = cb ? cbEtiquetaTexto(cb) : (reg ? ` · regularizar até ${cbBr(reg.data)}` : '');
  return `<span class="sx-tag ${cls}${cb ? cbEtiquetaClasse(cb) : ''}" title="${esc(detalhe.join(' · '))}"${cb ? cbEtiquetaAttrs(cb) : ''}>${icone}<span>${esc(tipo + valor + extra)}</span></span>`;
}

// "Ac. 090 · 1ª Turma · Cesar Grafietti"; sem relator, o motivo, sem repetir
// o órgão ("Dec. Pres. 012 · Presidência").
function sxReferencia(d) {
  const partes = [sxIdLongo(d.row)];
  if (d.classe === 'ordem') return partes.join('');
  const r = d.relatoria || {};
  if ((d.orgao !== 'Turma não informada' || r.tipo !== 'pss_sumario') && !partes[0].startsWith(d.orgao)) partes.push(d.orgao);
  if (r.tipo === 'relator') partes.push(r.nome);
  else if (r.tipo === 'pss_sumario') partes.push('PSS sumário, sem relatoria');
  else if (r.tipo === 'nao_registrado') partes.push('relator não registrado');
  return partes.filter(Boolean).join(' · ');
}

// ---------- blocos da tela ----------

function sxChips(grupo, opcoes, marcados, unico = false) {
  return opcoes.map(([v, rotulo, n]) => {
    const ativo = unico ? marcados === v : marcados.includes(v);
    return `<button type="button" class="sx-chip${ativo ? ' ativo' : ''}" data-sx-chip="${esc(grupo)}" data-sx-valor="${esc(v)}" aria-pressed="${ativo}">${esc(rotulo)}${n !== undefined ? ` <small>${n}</small>` : ''}</button>`;
  }).join('');
}

function sxFiltrosHtml(m) {
  const series = Array.from(new Set(m.processos.map((p) => p.serie || '—'))).sort(compararCaso);
  const orgaos = SX_ORGAOS.filter((o) => m.decisoes.some((d) => d.orgao === o));
  const clubes = Array.from(new Set(m.processos.map((p) => p.clube).filter(Boolean))).sort(compararCaso);
  const algum = sxUI.periodo !== 'tudo' || sxUI.series.length || sxUI.orgaos.length || sxUI.tipos.length || sxUI.situacoes.length || sxUI.clubes.length || sxUI.relatorias.length || sxUI.cobranca.length;
  const grupo = (rotulo, conteudo) => `<div class="sx-filtro"><span class="op-label">${rotulo}</span><div class="sx-chips">${conteudo}</div></div>`;
  return `<section class="op-card sx-filtros" aria-label="Filtros">
    ${grupo('Período', sxChips('periodo', SX_PERIODOS, sxUI.periodo, true))}
    ${grupo('Série', sxChips('series', series.map((s) => [s, s === '—' ? 'Sem série' : `Série ${s}`]), sxUI.series))}
    ${grupo('Órgão', sxChips('orgaos', orgaos.map((o) => [o, o]), sxUI.orgaos))}
    ${grupo('Tipo de sanção', sxChips('tipos', SX_ORDEM_TIPOS.map((t) => [t, SX_TIPOS[t].rotulo]), sxUI.tipos))}
    ${grupo('Situação', sxChips('situacoes', SX_ORDEM_SIT_PAGINA.map((s) => [s, SX_SIT_PAGINA[s]]), sxUI.situacoes))}
    ${sxCb() ? grupo('Situação da cobrança', sxChips('cobranca', CB_ORDEM_STATUS.map((s) => [s, CB_STATUS[s], cbDadosPagina().itens.filter((x) => x.status === s).length]).filter(([, , n]) => n || sxUI.cobranca.length), sxUI.cobranca)) : ''}
    ${grupo('Clube', `${sxChips('clubes', sxUI.clubes.map((c) => [c, `${c} ×`]), sxUI.clubes)}<select class="sx-clube-add" data-sx-clube-add aria-label="Filtrar por clube"><option value="">${sxUI.clubes.length ? '+ outro clube' : 'Todos os clubes'}</option>${clubes.filter((c) => !sxUI.clubes.includes(c)).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>`)}
    ${sxUI.relatorias.length ? grupo('Relatoria', sxChips('relatorias', sxUI.relatorias.map((r) => [r, `${sxRotuloRelatoria(r)} ×`]), sxUI.relatorias)) : ''}
    ${algum ? '<div class="sx-filtros-pe"><button type="button" class="op-btn" data-sx-acao="limpar">Limpar filtros</button></div>' : ''}
  </section>`;
}

// Linha de conferência: autos, decisões, processos com sanção e sem sanção.
// Cada número abre a lista que ele contou.
function sxConferenciaHtml(m, recorte) {
  const botao = (id, n, rotulo) => `<button type="button" class="sx-conf-num${sxUI.lista === id ? ' ativo' : ''}" data-sx-lista="${id}"><b>${Number(n).toLocaleString('pt-BR')}</b> ${esc(rotulo)}</button>`;
  // A checagem com o painel anterior só vale sem filtro de órgão, tipo ou
  // situação, que lá não existem.
  // A comparação é por caso inteiro: só vale sem filtro de período, órgão,
  // relatoria, tipo ou situação.
  const comparavel = sxUI.periodo === 'tudo' && !sxUI.orgaos.length && !sxUI.relatorias.length && !sxFiltraItem(sxUI);
  const antigo = recorte.casosComparados.reduce((s, x) => s + x.antes.length, 0);
  const confere = antigo === recorte.comSancao.length && !recorte.diferencas.length;
  const check = comparavel ? `<span class="sx-conf-check ${confere ? 'ok' : 'alerta'}" title="O Panorama ainda conta pela regra antiga: processos juntados pelo sufixo PSS ou PSO do caso. Aqui cada Auto de Infração é um processo.">${confere ? `${SX_ICONE.certo} igual à regra antiga (Panorama)` : `regra antiga (Panorama): ${antigo}`}</span>` : '';
  return `<section class="sx-conf" aria-label="Conferência">
    <span class="op-label">Para conferir</span>
    ${botao('autos', recorte.autos.length, recorte.autos.length === 1 ? 'auto de infração' : 'autos de infração')}
    ${botao('decisoes', recorte.decisoesFinalizadas.length, recorte.decisoesFinalizadas.length === 1 ? 'decisão' : 'decisões')}
    ${botao('com', recorte.comSancao.length, recorte.comSancao.length === 1 ? 'processo com sanção' : 'processos com sanção')}
    ${botao('sem', recorte.semSancao.length, 'decididos sem sanção')}
    ${check}
    ${recorte.diferencas.length && comparavel ? botao('diferencas', recorte.diferencas.length, recorte.diferencas.length === 1 ? 'caso com diferença' : 'casos com diferença') : ''}
  </section>`;
}

function sxListaConferenciaHtml(recorte) {
  if (!sxUI.lista) return '';
  const linhas = {
    autos: { titulo: 'Autos de infração', itens: recorte.autos.map((a) => ({ caso: a.caso, clube: a.clube, etapa: a.row.etapa, data: a.row.dataEnvio || a.row.dataEtapa || '—', id: a.row.id, status: a.row.statusEtapa, doc: a.row.doc })) },
    decisoes: { titulo: 'Decisões', itens: recorte.decisoes.map((d) => ({ caso: d.caso, clube: d.clube, etapa: `${SX_PAPEIS[d.papel]} · ${d.row.etapa}`, data: sxDataBr(d), id: d.row.id, status: d.papel === 'primeira' ? (d.itens.length ? d.itens.map((it) => SX_TIPOS[it.tipo].rotulo).join(', ') : (SX_DESFECHOS[d.desfecho] || 'Sem texto')) : (d.efeito || '—'), doc: d.row.doc })) },
    com: { titulo: 'Processos com sanção', itens: recorte.comSancao.map((p) => ({ caso: p.caso, clube: p.clube, etapa: `${p.rotulo} · ${p.vigente.row.etapa}`, data: sxDataBr(p.vigente), id: p.vigente.row.id, status: p.itens.map((it) => `${SX_TIPOS[it.tipo].rotulo} (${SX_SIT_PAGINA[sxSit(it)].toLowerCase()})`).join(', ') + (sxSeloRecurso(p.vigente) ? ` · ${sxSeloRecurso(p.vigente)}` : ''), doc: p.vigente.row.doc })) },
    sem: { titulo: 'Processos decididos sem sanção', itens: recorte.semSancao.map((p) => ({ caso: p.caso, clube: p.clube, etapa: `${p.rotulo} · ${p.vigente.row.etapa}`, data: sxDataBr(p.vigente), id: p.vigente.row.id, status: SX_DESFECHOS[p.vigente.desfecho] || (p.afastadaEmRecurso ? 'Sanção afastada em recurso' : (p.vigente.itens.length ? 'Sanções sem efeito' : 'Sem texto de sanção')), doc: p.vigente.row.doc })) },
  }[sxUI.lista];
  if (sxUI.lista === 'diferencas') {
    const corpo = recorte.diferencas.map((x) => `<tr data-caso="${esc(x.caso)}"><td>${esc(opCasoTitulo(x.caso))}</td><td>${esc(x.clube)}</td><td class="n">${x.antes.length}</td><td>${esc(x.antes.join('; ') || '—')}</td><td class="n">${x.depois.length}</td><td>${esc(x.depois.join('; ') || '—')}</td></tr>`).join('');
    return `<section class="op-card sx-lista-conf"><div class="op-card-head"><div><h3>Diferenças para a regra antiga <span class="op-muted">${recorte.diferencas.length}</span></h3><p class="op-muted">Regra antiga (Panorama): processos juntados pelo sufixo PSS ou PSO. Agora: um processo por Auto de Infração. Clique numa linha para abrir o caso.</p></div><button type="button" class="op-btn" data-sx-lista="">Fechar</button></div><div class="op-card-body"><div class="op-table-wrap"><table class="op-tbl sx-tbl-conf"><thead><tr><th>Caso</th><th>Clube</th><th class="n">Antes</th><th>Processos com sanção antes</th><th class="n">Agora</th><th>Processos com sanção agora</th></tr></thead><tbody>${corpo}</tbody></table></div></div></section>`;
  }
  if (!linhas) return '';
  const corpo = linhas.itens.length
    ? `<div class="op-table-wrap"><table class="op-tbl sx-tbl-conf"><thead><tr><th>Caso</th><th>Clube</th><th>Etapa</th><th>Data</th><th>ID</th><th>${sxUI.lista === 'autos' ? 'Status' : 'O que conta'}</th><th>Documento</th></tr></thead><tbody>${linhas.itens.map((l) => `<tr data-caso="${esc(l.caso)}"><td>${esc(opCasoTitulo(l.caso))}</td><td>${esc(l.clube)}</td><td>${esc(l.etapa)}</td><td>${esc(l.data)}</td><td>${esc(l.id || '—')}</td><td>${esc(l.status || '—')}</td><td>${opDoc({ doc: l.doc })}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="op-empty">Nada nesta lista com os filtros atuais.</div>';
  return `<section class="op-card sx-lista-conf"><div class="op-card-head"><div><h3>${esc(linhas.titulo)} <span class="op-muted">${linhas.itens.length}</span></h3><p class="op-muted">É exatamente o que o número contou. Clique numa linha para abrir o caso.</p></div><button type="button" class="op-btn" data-sx-lista="">Fechar</button></div><div class="op-card-body">${corpo}</div></section>`;
}

function sxKpisHtml(recorte) {
  const medidas = recorte.medidas;
  const executadas = medidas.filter((x) => x.sit === 'executada');
  const emPrazo = medidas.filter((x) => x.sit === 'em_prazo');
  const multas = recorte.multas;
  const ativo = (k) => (sxUI.kpi === k ? ' ativo' : '');
  const kpi = (k, valor, rotulo, sub, cls) => `<button type="button" class="op-kpi op-kpi-btn ${cls}${ativo(k)}" data-sx-kpi="${k}" aria-pressed="${sxUI.kpi === k}"><strong>${valor}</strong><span>${esc(rotulo)}</span><small>${sub}</small></button>`;
  return `<div class="op-kpis sx-kpis">
    ${kpi('com', recorte.comSancao.length.toLocaleString('pt-BR'), 'Processos com sanção', esc(`em ${sxPlural(new Set(recorte.comSancao.map((p) => p.clube)).size, 'clube', 'clubes')}`), 'gold')}
    ${kpi('executada', executadas.length.toLocaleString('pt-BR'), 'Medidas já executadas', esc(`em ${sxPlural(new Set(executadas.map((x) => x.clube)).size, 'clube', 'clubes')}`), 'red')}
    ${kpi('em_prazo', emPrazo.length.toLocaleString('pt-BR'), 'Condicionais em prazo', esc(`em ${sxPlural(new Set(emPrazo.map((x) => x.clube)).size, 'clube', 'clubes')}`), 'orange')}
    ${sxCb() ? cbKpiHtml() : kpi('multas', esc(sxReaisCurto(multas.executada)), 'Multas cobradas', `${esc(sxPlural(multas.lista.executada.length, 'multa executada', 'multas executadas'))}<br>condicionais em prazo: ${esc(sxReaisCurto(multas.em_prazo))} · diretas: ${esc(sxReaisCurto(multas.aplicada))}`, 'blue')}
  </div>`;
}

// Sanções por tipo e situação: uma barra por tipo, executada (vermelho),
// condicional em prazo (amarelo), em vigor (cinza) e cumprida (verde claro).
function sxPorTipoHtml(recorte) {
  const SEG = SX_SIT_CONTAM;
  const porTipo = SX_ORDEM_TIPOS.map((tipo) => {
    const ms = recorte.medidas.filter((x) => x.item.tipo === tipo);
    const n = Object.fromEntries(SX_ORDEM_SIT_PAGINA.map((s) => [s, ms.filter((x) => x.sit === s).length]));
    return { tipo, ms, n, total: SEG.reduce((s, k) => s + n[k], 0), clubes: new Set(ms.filter((x) => SEG.includes(x.sit)).map((x) => x.clube)).size };
  }).filter((t) => t.total || t.n.sem_efeito);
  const max = Math.max(1, ...porTipo.map((t) => t.total));
  const linhas = porTipo.map((t) => {
    const segs = SEG.filter((s) => t.n[s]).map((s) => `<button type="button" class="sx-seg ${s}" style="width:${(t.n[s] / max) * 100}%" data-sx-tipo="${t.tipo}" data-sx-situacao="${s}" title="${esc(`${SX_TIPOS[t.tipo].rotulo}: ${t.n[s]} ${SX_SIT_PAGINA[s].toLowerCase()}`)}"><span>${t.n[s]}</span></button>`).join('');
    const partes = SEG.filter((s) => t.n[s]).map((s) => `${t.n[s]} ${SX_SIT_PAGINA[s].toLowerCase()}`);
    if (t.n.sem_efeito) partes.push(`${t.n.sem_efeito} sem efeito`);
    const ativo = sxUI.tipos.length === 1 && sxUI.tipos[0] === t.tipo ? ' ativo' : '';
    return `<div class="sx-tipo-linha${ativo}">
      <button type="button" class="sx-tipo-nome" data-sx-tipo="${t.tipo}">${esc(SX_TIPOS[t.tipo].rotulo)}</button>
      <div class="sx-tipo-barra">${segs}</div>
      <div class="sx-tipo-total"><b>${t.total}</b> <small>${esc(t.total === 1 ? 'processo' : 'processos')} · ${esc(sxPlural(t.clubes, 'clube', 'clubes'))}</small></div>
      <small class="sx-tipo-partes">${esc(partes.join(' · '))}</small>
    </div>`;
  }).join('');
  return `<section class="op-card sx-por-tipo"><div class="op-card-head"><div><h3>Sanções por tipo e situação</h3><p class="op-muted">Cada processo conta uma vez por tipo. Clique num trecho da barra para ver só aquelas decisões.</p></div></div>
    <div class="op-card-body">${linhas || '<div class="op-empty">Nenhuma sanção com os filtros atuais.</div>'}
    <p class="sx-leg"><span><i class="executada"></i>Executada</span><span><i class="em_prazo"></i>Condicional em prazo</span><span><i class="aplicada"></i>Aplicada direto, em vigor</span><span><i class="cumprida"></i>Cumprida pelo clube</span></p></div></section>`;
}

// Quem decidiu: órgãos com a contagem por tipo (processos pela decisão de 1ª
// instância), relatores com o número de decisões que relataram (1ª instância
// e recurso), sem relatoria (neutro), aguardando distribuição e o alerta de
// relator não registrado.
function sxQuemDecidiuHtml(m, recorte) {
  const decididos = recorte.processosDecididos;
  const conta = (it) => SX_SIT_CONTAM.includes(sxSit(it));
  const tiposUsados = SX_ORDEM_TIPOS.filter((t) => decididos.some((p) => p.itens.some((it) => it.tipo === t && conta(it))));
  const orgaos = SX_ORGAOS.map((o) => {
    const ps = decididos.filter((p) => p.vigente.orgao === o);
    return { o, ps, porTipo: Object.fromEntries(tiposUsados.map((t) => [t, ps.filter((p) => p.itens.some((it) => it.tipo === t && conta(it))).length])), semSancao: ps.filter((p) => !p.comSancao).length };
  }).filter((x) => x.ps.length);
  const celula = (o, t, n) => (n ? `<button type="button" class="sx-num" data-sx-orgao="${esc(o)}"${t ? ` data-sx-tipo="${t}"` : ''}>${n}</button>` : '<span class="sx-zero">—</span>');
  const tabela = orgaos.length ? `<div class="op-table-wrap"><table class="op-tbl sx-tbl-orgao"><thead><tr><th>Órgão</th><th class="n">Processos</th>${tiposUsados.map((t) => `<th class="n" title="${esc(SX_TIPOS[t].rotulo)}">${esc(SX_CURTO[t])}</th>`).join('')}<th class="n">Sem sanção</th></tr></thead><tbody>${orgaos.map((x) => `<tr><th scope="row"><button type="button" class="sx-link" data-sx-orgao="${esc(x.o)}">${esc(x.o)}</button></th><td class="n">${celula(x.o, '', x.ps.length)}</td>${tiposUsados.map((t) => `<td class="n">${celula(x.o, t, x.porTipo[t])}</td>`).join('')}<td class="n">${x.semSancao || '<span class="sx-zero">—</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="op-empty">Nenhuma decisão com os filtros atuais.</div>';

  // Decisões de cada relatoria (1ª instância e recurso). A lista ignora o
  // filtro de relatoria, para dar para trocar de relator sem limpar.
  const semRelFiltro = { ...sxUI, relatorias: [] };
  const base = sxDecisoesPlanas(m).filter((d) => (d.papel === 'primeira' || d.papel === 'recurso') && sxDecisaoPlanaNoRecorte(d, semRelFiltro));
  const grupos = new Map(); // chave -> { chave, rotulo, sub, cls, decisoes }
  base.forEach((d) => {
    const r = d.relatoria || {};
    if (!['relator', 'pss_sumario', 'presidencia'].includes(r.tipo)) return;
    const chave = sxChaveRelatoria(r);
    if (!grupos.has(chave)) grupos.set(chave, { chave, rotulo: r.tipo === 'relator' ? r.nome : { pss_sumario: 'PSS sumário', presidencia: 'Presidência' }[r.tipo], sub: r.tipo === 'relator' ? sxTurmaDoRelator(r.nome) : '', cls: r.tipo === 'relator' ? 'relator' : 'neutro', decisoes: [] });
    grupos.get(chave).decisoes.push(d);
  });
  grupos.forEach((g) => {
    if (g.cls === 'relator' && !g.sub) g.sub = Array.from(g.decisoes.reduce((mapa, d) => mapa.set(d.orgao, (mapa.get(d.orgao) || 0) + 1), new Map()).entries()).sort((a, b) => b[1] - a[1])[0][0];
  });
  const ordenar = (lista) => lista.sort((a, b) => (b.decisoes.length - a.decisoes.length) || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  const relatores = ordenar(Array.from(grupos.values()).filter((g) => g.cls === 'relator'));
  const semRel = ordenar(Array.from(grupos.values()).filter((g) => g.cls === 'neutro'));
  const max = Math.max(1, ...relatores.map((g) => g.decisoes.length));
  // As decisões do grupo por caso, da mais recente para a mais antiga.
  const listaDoGrupo = (g) => {
    const porCaso = new Map();
    g.decisoes.slice().sort((a, b) => b.ms - a.ms).forEach((d) => { if (!porCaso.has(d.caso)) porCaso.set(d.caso, []); porCaso.get(d.caso).push(d); });
    const filtrando = sxUI.relatorias.length === 1 && sxUI.relatorias[0] === g.chave;
    const tags = (d) => (d.papel === 'recurso'
      ? `<span class="sx-tag desfecho">${esc(d.efeito || 'recurso')}</span>`
      : (d.itens.filter((it) => it.situacao).map(sxEtiqueta).join('') || `<span class="sx-tag desfecho">${esc(SX_DESFECHOS[d.desfecho] || 'Sem sanção')}</span>`));
    return `<div class="sx-rel-casos"><ul>${Array.from(porCaso.entries()).map(([caso, ds]) => `<li>
        <button type="button" class="sx-link" data-caso="${esc(caso)}" title="Abrir o caso no Fluxograma">${esc(opCasoTitulo(caso))} · ${esc(ds[0].clube)}</button>
        ${ds.map((d) => `<small>${esc([`${sxIdLongo(d.row)} de ${sxDataBr(d)}`, sxRotuloLinha(d.processo), d.papel === 'recurso' ? 'recurso' : ''].filter(Boolean).join(' · '))}</small><span class="sx-rel-tags">${tags(d)}</span>`).join('')}
      </li>`).join('')}</ul>
      <button type="button" class="op-btn sx-rel-filtrar" data-sx-rel-filtro="${esc(g.chave)}">${filtrando ? 'Voltar a todas as decisões' : 'Mostrar só estas decisões na página'}</button></div>`;
  };
  const barra = (g, cls) => {
    const aberto = sxUI.relAberto === g.chave;
    const n = g.decisoes.length;
    return `<div class="sx-rel-bloco${aberto ? ' aberto' : ''}"><button type="button" class="sx-rel ${cls}" data-sx-rel="${esc(g.chave)}" aria-expanded="${aberto}" title="Clique para ver as decisões">
        <span class="sx-rel-nome"><span class="sx-rel-seta" aria-hidden="true">${aberto ? '▾' : '▸'}</span>${esc(g.rotulo)}${g.sub ? ` <small>${esc(g.sub)}</small>` : ''}</span><span class="sx-rel-trilho"><i style="width:${(n / max) * 100}%"></i></span><b>${n}</b></button>${aberto ? listaDoGrupo(g) : ''}</div>`;
  };

  // Recursos julgados: Plenário numa linha; os Pedidos de Reconsideração na
  // linha da turma que os decidiu.
  const recursos = recorte.decisoes.filter((d) => d.papel === 'recurso');
  const linhasRec = new Map();
  recursos.forEach((d) => {
    const reconsid = d.classe === 'recurso' && ehReconsideracao(d.row.etapa);
    const chave = reconsid ? `${d.orgao}|r` : d.orgao;
    if (!linhasRec.has(chave)) linhasRec.set(chave, { orgao: d.orgao, reconsid, ds: [] });
    linhasRec.get(chave).ds.push(d);
  });
  const recRows = Array.from(linhasRec.values()).sort((a, b) => (a.reconsid - b.reconsid) || a.orgao.localeCompare(b.orgao, 'pt-BR'));
  const porResultado = (ds, r) => ds.filter((d) => d.resultadoRecurso === r).length;
  const algumConferir = recursos.some((d) => d.resultadoRecurso === 'indefinido');
  const nRec = (n) => (n ? `<b>${n}</b>` : '<span class="sx-zero">—</span>');
  const emRecurso = recorte.processosTodos.filter((p) => p.emRecurso);
  const tabelaRec = `<div class="sx-recursos"><h4>Recursos julgados <small class="op-muted">o recurso não cria sanção: mantém ou reforma a decisão recorrida</small></h4>
    ${recRows.length ? `<div class="op-table-wrap"><table class="op-tbl sx-tbl-orgao sx-tbl-rec"><thead><tr><th>Órgão</th><th class="n">Decisões</th><th class="n">Mantidas</th><th class="n">Reformadas em parte</th><th class="n">Reformadas</th>${algumConferir ? '<th class="n">A conferir</th>' : ''}</tr></thead><tbody>${recRows.map((x) => `<tr><th scope="row"><button type="button" class="sx-link" data-sx-orgao="${esc(x.orgao)}">${esc(x.orgao)}</button>${x.reconsid ? ' <small class="op-muted">reconsiderações</small>' : ''}</th><td class="n">${nRec(x.ds.length)}</td><td class="n">${nRec(porResultado(x.ds, 'mantida'))}</td><td class="n">${nRec(porResultado(x.ds, 'reformada_parte'))}</td><td class="n">${nRec(porResultado(x.ds, 'reformada'))}</td>${algumConferir ? `<td class="n">${nRec(porResultado(x.ds, 'indefinido'))}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="op-muted">Nenhum recurso julgado no recorte.</p>'}
    <p class="sx-aguardando"><b>${emRecurso.length}</b> ${emRecurso.length === 1 ? 'processo em recurso' : 'processos em recurso'} <small class="op-muted">(recurso ainda não julgado)</small>${emRecurso.length ? `: ${emRecurso.map((p) => `<button type="button" class="sx-link" data-caso="${esc(p.caso)}">${esc(opCasoTitulo(p.caso))} · ${esc(p.clube)}</button>`).join(', ')}` : ''}</p></div>`;

  // Aguardando distribuição: processos com auto, ainda sem decisão e sem distribuição.
  const aguardando = recorte.processosTodos.filter((p) => !p.vigente && p.auto && p.relatoria.tipo === 'aguardando');
  // Relator não registrado: decisões com alerta, uma vez por processo.
  const naoRegistrado = Array.from(new Map(base.filter((d) => d.relatoria && d.relatoria.alerta).map((d) => [`${d.processo.chave}|${d.papel}`, d])).values());
  return `<section class="op-card sx-quem"><div class="op-card-head"><div><h3>Quem decidiu</h3><p class="op-muted">Órgão e relator são de cada decisão, não do caso. A primeira tabela conta os processos pela decisão de 1ª instância. Clique num número para filtrar.</p></div></div>
    <div class="op-card-body">
      ${tabela}
      ${tabelaRec}
      <div class="sx-relatores">
        <h4>Relatores <small class="op-muted">decisões relatadas, em 1ª instância e em recurso. Clique num nome para ver os casos.</small></h4>
        ${relatores.map((g) => barra(g, 'relator')).join('') || '<p class="op-muted">Nenhuma decisão com relator no recorte.</p>'}
        ${semRel.length ? `<h4>Sem relatoria <small class="op-muted">não é falha: o rito não tem relator</small></h4>${semRel.map((g) => barra(g, 'neutro')).join('')}` : ''}
        <p class="sx-aguardando"><b>${aguardando.length}</b> ${aguardando.length === 1 ? 'processo aguardando distribuição' : 'processos aguardando distribuição'} <small class="op-muted">(ainda sem decisão)</small>${aguardando.length ? `: ${aguardando.map((p) => `<button type="button" class="sx-link" data-caso="${esc(p.caso)}">${esc(opCasoTitulo(p.caso))} · ${esc(p.clube)}</button>`).join(', ')}` : ''}</p>
        ${naoRegistrado.length ? `<div class="sx-alerta" role="status"><b>Relator não registrado.</b> ${naoRegistrado.length === 1 ? 'Esta decisão não tem' : 'Estas decisões não têm'} Despacho do Relator com nome no processo: ${naoRegistrado.map((d) => `<button type="button" class="sx-link" data-caso="${esc(d.caso)}" title="${esc(d.relatoria.motivo || '')}">${esc(opCasoTitulo(d.caso))} · ${esc(d.clube)} · ${esc(sxIdLongo(d.row))}</button>`).join(', ')}.</div>` : ''}
      </div>
    </div></section>`;
}

// Selo da decisão de 1ª instância (e do processo) sobre o recurso.
function sxSeloRecurso(d) {
  if (!d) return '';
  if (d.emRecurso) return 'em recurso';
  if (d.alteradaEmRecurso) return 'alterada em recurso';
  if (d.mantidaEmRecurso) return 'mantida em recurso';
  return '';
}

// Selo de uma decisão que altera outra (recurso, execução, cumprimento).
function sxEfeitoHtml(f) {
  const cls = f.papel === 'recurso' ? 'recurso' : (f.ambiguos.length ? 'alerta' : '');
  return `<span class="sx-marca ${cls}">${esc(f.efeito || '—')}</span>${f.ambiguos.length ? `<span class="sx-marca alerta" title="${esc(f.ambiguos.join(' · '))}">a conferir</span>` : ''}`;
}

function sxDocHtml(row) {
  return row.doc && /^https?:\/\//i.test(row.doc) ? `<a class="sx-pdf" href="${esc(row.doc)}" target="_blank" rel="noopener">PDF</a>` : '<span class="sx-zero">—</span>';
}

// Processo da linha: "Auto PSO 017/2026", "Denúncia 003/2026". Processo sem
// auto e sem denúncia fica sem rótulo.
function sxRotuloLinha(p) { return p && (p.auto || p.denuncia) ? p.rotulo : ''; }

// Vínculo com a decisão alterada: "recurso contra Ac. 052/2026 · 2ª Turma · 02/10/2026".
function sxVinculoHtml(d) {
  if (d.papel === 'primeira' || !d.alvo) return '';
  const verbo = { recurso: 'recurso contra', execucao: 'executa', cumprimento: 'cumprimento de' }[d.papel] || 'altera';
  const alvo = d.alvo;
  return `<button type="button" class="sx-vinculo" data-sx-ir="${esc(alvo.row.etapa_banco_id)}" title="Ir para a linha da decisão">${esc(`${verbo} ${sxIdLongo(alvo.row)} · ${alvo.orgao} · ${sxDataBr(alvo)}`)}</button>`;
}

function sxTagsHtml(d) {
  const itens = sxItensDaLinha(d);
  if (d.papel === 'primeira') {
    const selo = sxSeloRecurso(d);
    const extra = [
      d.substituida ? '<span class="sx-marca">substituída por decisão posterior</span>' : '',
      selo ? `<span class="sx-marca recurso">${esc(selo)}</span>` : '',
      d.ambiguos.length ? `<span class="sx-marca alerta" title="${esc(d.ambiguos.join(' · '))}">texto a conferir</span>` : '',
    ].join('');
    return (itens.length ? itens.map((it) => sxEtiqueta(it, sxCb() ? cbItemDe(d, it) : null)).join('') : `<span class="sx-tag desfecho">${esc(SX_DESFECHOS[d.desfecho] || 'Sem texto de sanção')}</span>`) + extra;
  }
  return `${sxEfeitoHtml(d)}${itens.map(sxEtiqueta).join('')}${sxVinculoHtml(d)}`;
}

// Uma linha por decisão, na própria data.
function sxLinhaPlanaHtml(d) {
  const papel = d.papel === 'primeira' ? '' : `<span class="sx-papel">${esc(SX_PAPEIS[d.papel])}</span>`;
  const rotulo = sxRotuloLinha(d.processo);
  return `<tr id="sx-dec-${esc(d.row.etapa_banco_id)}" data-caso="${esc(d.caso)}" class="sx-linha sx-${esc(d.papel)}${d.substituida ? ' substituida' : ''}${sxUI.foco === String(d.row.etapa_banco_id) ? ' sx-foco' : ''}">
      <td class="sx-data">${esc(sxDataBr(d))}</td>
      <td class="sx-clube"><button type="button" class="sx-link" data-sx-dossie="${esc(d.clube)}" title="Abrir o Dossiê do clube">${esc(d.clube)}</button><small>${esc(opCasoTitulo(d.caso))} · ${esc(d.origem)}${d.serie && d.serie !== '—' ? ` · Série ${esc(d.serie)}` : ''}</small></td>
      <td class="sx-tags">${papel}${sxTagsHtml(d)}</td>
      <td class="sx-ref" title="${esc(d.row.etapa)}">${esc(sxReferencia(d))}${rotulo ? `<small>${esc(rotulo)}</small>` : ''}</td>
      <td class="sx-doc">${sxDocHtml(d.row)}</td>
    </tr>`;
}

// Agrupado por processo: a decisão de 1ª instância e, recuadas logo abaixo,
// as que a alteram.
function sxLinhasAgrupadasHtml(recorte) {
  return recorte.grupos.map((d) => {
    const principal = sxLinhaPlanaHtml(d).replace('class="sx-linha sx-primeira', 'class="sx-linha sx-pai sx-primeira');
    const sub = sxFilhosListaveis(d).map((f) => `<tr id="sx-dec-${esc(f.row.etapa_banco_id)}" data-caso="${esc(f.caso)}" class="sx-filho">
      <td class="sx-data">${esc(sxDataBr(f))}</td>
      <td class="sx-clube"><small>${esc(SX_PAPEIS[f.papel] || '')}</small></td>
      <td class="sx-tags">${sxEfeitoHtml(f)}${f.papel === 'recurso' ? sxItensDaLinha(f).map(sxEtiqueta).join('') : ''}</td>
      <td class="sx-ref" title="${esc(f.row.etapa)}">${esc(sxReferencia(f))}</td>
      <td class="sx-doc">${sxDocHtml(f.row)}</td>
    </tr>`).join('');
    return principal + sub;
  }).join('');
}

function sxDecisoesHtml(recorte) {
  const agrupar = sxUI.agrupar;
  const n = agrupar ? recorte.grupos.length : recorte.decisoes.length;
  const linhas = agrupar ? sxLinhasAgrupadasHtml(recorte) : recorte.decisoes.map(sxLinhaPlanaHtml).join('');
  const texto = agrupar
    ? 'Agrupado por processo: a decisão de 1ª instância e, recuados logo abaixo, os recursos, execuções e cumprimentos que mudam a situação dela.'
    : 'Cada decisão na sua própria data, da mais recente para a mais antiga: 1ª instância, recurso (Plenário e Pedido de Reconsideração) e execução. O recurso mostra o resultado e as sanções como ficaram; o vínculo leva à decisão recorrida.';
  return `<section class="op-card sx-decisoes"><div class="op-card-head"><div><h3>Decisões <span class="op-muted">${n}</span></h3><p class="op-muted">${texto} Clique na linha para abrir o caso no Fluxograma, e no clube para abrir o Dossiê.</p></div><button type="button" class="op-btn${agrupar ? ' ativo' : ''}" data-sx-acao="agrupar" aria-pressed="${agrupar}">${agrupar ? 'Ver por data' : 'Agrupar por processo'}</button></div>
    <div class="op-card-body">${n ? `<div class="op-table-wrap"><table class="op-tbl sx-tbl-dec"><thead><tr><th>Data</th><th>Clube</th><th>Sanções</th><th>Decisão</th><th>Documento</th></tr></thead><tbody>${linhas}</tbody></table></div>` : '<div class="op-empty">Nenhuma decisão com os filtros atuais.</div>'}
    <p class="sx-leg"><span>${SX_ICONE.cadeado} em vigor ou executada</span><span>${SX_ICONE.ampulheta} condicional, correndo prazo</span><span>${SX_ICONE.certo} cumprida pelo clube</span><span class="sx-leg-sem">riscada: sem efeito</span></p></div></section>`;
}

// Decisões da lista por data: 1ª instância finalizada e as que a alteram.
function sxDecisoesPlanas(m) { return m.decisoes.filter((d) => sxDecisaoListavel(d) || sxFilhoListavel(d)); }

// Tudo o que a tela mostra, já filtrado. Também usado pela exportação.
function sxRecorte(m = sxDados(), ui = sxUI) {
  const dataProcesso = (p) => (p.vigente ? p.vigente.ms : sxMs(p.auto || p.rows[0] || {}));
  const processosTodos = m.processos.filter((p) => sxNoPeriodo(dataProcesso(p), ui) && sxTem(ui.series, p.serie || '—') && sxTem(ui.clubes, p.clube));
  const processos = m.processos.filter((p) => sxProcessoNoRecorte(p, ui));
  const processosDecididos = processos.filter((p) => p.vigente);
  const comSancao = processosDecididos.filter((p) => p.comSancao && (!sxFiltraItem(ui) || sxItensFiltrados(p.itens, ui).some((it) => SX_SIT_CONTAM.includes(sxSit(it)))));
  const semSancao = sxFiltraItem(ui) ? [] : processosDecididos.filter((p) => !p.comSancao);
  const porData = (a, b) => (b.ms - a.ms) || compararCaso(b.caso, a.caso) || (sxOrdem(b.row) - sxOrdem(a.row));
  const decisoes = sxDecisoesPlanas(m).filter((d) => sxDecisaoPlanaNoRecorte(d, ui)).sort(porData);
  const grupos = m.decisoes.filter((d) => sxDecisaoListavel(d) && sxDecisaoNoRecorte(d, ui)).sort(porData);
  const decisoesFinalizadas = decisoes;
  const autos = m.autos.filter((a) => sxNoPeriodo(sxMs(a.row), ui) && sxTem(ui.series, a.serie || '—') && sxTem(ui.clubes, a.clube));
  const casosComparados = m.casosComparados.filter((x) => sxTem(ui.series, x.serie || '—') && sxTem(ui.clubes, x.clube));
  const diferencas = casosComparados.filter((x) => x.antes.length !== x.depois.length);
  return { processosTodos, processos, processosDecididos, comSancao, semSancao, decisoes, grupos, decisoesFinalizadas, autos, casosComparados, diferencas, medidas: sxMedidas(processosDecididos, ui), multas: sxMultas(processosDecididos, ui) };
}

async function renderSancoesPagina() {
  const painel = document.querySelector('#sancoes');
  if (!painel) return;
  await opLoad();
  if (sxCb()) await cbCarregar();
  const m = sxDados();
  const recorte = sxRecorte(m);
  // O cabeçalho padrão (opHero) já traz Imprimir/PDF e Limpar filtros.
  const acoes = `${sxCb() ? '<button type="button" class="op-btn" data-sx-acao="resumo-diretoria">Copiar resumo para a Diretoria</button>' : ''}<button type="button" class="op-btn" data-sx-acao="exportar">Exportar Excel</button>`;
  const ambiguos = m.ambiguos.length ? `<p class="sx-nota-amb">${esc(sxPlural(m.ambiguos.length, 'decisão tem texto de sanção a conferir', 'decisões têm texto de sanção a conferir'))}. Veja a lista em Administração › Sanções padrão.</p>` : '';
  painel.innerHTML = `<div class="op-layout">
    ${opHero('Sanções', 'Sanções e Julgamentos', 'Quais sanções foram aplicadas, quem decidiu, o que já está em vigor ou foi executado e o que ainda é condicional, correndo prazo.', 'red', acoes)}
    ${sxFiltrosHtml(m)}
    <div class="sx-print">
      ${sxConferenciaHtml(m, recorte)}
      ${sxListaConferenciaHtml(recorte)}
      ${sxKpisHtml(recorte)}
      ${sxCb() ? cbFaixaHtml() : ''}
      <div class="sx-grid">${sxPorTipoHtml(recorte)}${sxQuemDecidiuHtml(m, recorte)}</div>
      ${sxDecisoesHtml(recorte)}
      ${ambiguos}
    </div>
    ${sxCb() ? cbPainelHtml() + cbCopiadoHtml() : ''}
  </div>`;
  // Linhas com data-caso abrem o caso no Fluxograma, como nos outros painéis.
  if (typeof bindOps === 'function') bindOps();
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel('sancoes');
}

// ---------- exportação ----------

function sxLinhasExport(recorte = sxRecorte()) {
  const n = (v) => (v === null || v === undefined || v === '' ? '' : { n: Number(v) });
  const cab = ['Data', 'Caso', 'Clube', 'Série', 'Origem', 'Processo', 'Papel', 'Decisão', 'ID', 'Órgão', 'Relatoria', 'Decisão alterada', 'Resultado ou efeito', 'Selo', 'Sanção', 'Modalidade', 'Situação', 'Valor (R$) ou pontos', 'Prazo', 'Executada em', 'Documento', 'Texto da sanção na etapa'];
  const linhas = [];
  const relatoria = (d) => (d.classe === 'ordem' || !d.relatoria ? '' : (d.relatoria.tipo === 'relator' ? d.relatoria.nome : d.relatoria.rotulo));
  recorte.decisoes.forEach((d) => {
    const alvo = d.papel !== 'primeira' && d.alvo ? `${sxIdLongo(d.alvo.row)} · ${d.alvo.orgao} · ${sxDataBr(d.alvo)}` : '';
    const efeito = d.papel === 'primeira' ? '' : (d.efeito || '');
    const base = [sxDataBr(d), opCasoTitulo(d.caso), d.clube, d.serie, d.origem, sxRotuloLinha(d.processo), SX_PAPEIS[d.papel] || '', d.row.etapa, d.row.id || '', d.orgao, relatoria(d), alvo, efeito, d.papel === 'primeira' ? sxSeloRecurso(d) : ''];
    const fim = [d.row.doc || '', String(d.row.sancao || '')];
    const itens = sxItensDaLinha(d);
    if (!itens.length) { linhas.push([...base, d.papel === 'primeira' ? (SX_DESFECHOS[d.desfecho] || 'Sem texto de sanção') : '', '', '', '', '', '', ...fim]); return; }
    itens.forEach((it) => {
      const sit = sxSit(it);
      const situacao = SX_SIT_PAGINA[sit] + (sit === 'sem_efeito' && SX_MOTIVOS_SEM_EFEITO[it.motivo] ? ` (${SX_MOTIVOS_SEM_EFEITO[it.motivo]})` : '');
      linhas.push([...base, SX_TIPOS[it.tipo].rotulo, it.modalidade === 'condicional' ? 'Condicional' : 'Direta', situacao, n(it.valorExecutado || it.valor), it.prazo || '', it.executadaEm || '', ...fim]);
    });
  });
  return [cab, ...linhas];
}

function sxExportar() {
  try {
    const algum = sxUI.periodo !== 'tudo' || sxUI.series.length || sxUI.orgaos.length || sxUI.tipos.length || sxUI.situacoes.length || sxUI.clubes.length || sxUI.relatorias.length || sxUI.cobranca.length;
    const hoje = new Date();
    const dia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    const abas = [{ nome: 'Decisões', linhas: sxLinhasExport() }];
    if (sxCb()) abas.push({ nome: 'Cobrança', linhas: cbLinhasExport() });
    baixarArquivo(montarXlsx(abas), `sancoes-anresf${algum ? '-filtrado' : ''}-${dia}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } catch (erro) {
    console.error('Erro ao exportar as sanções:', erro);
    window.alert('Não foi possível gerar o Excel. Tente novamente.');
  }
}

// ---------- eventos ----------

function sxLimparFiltros() { Object.assign(sxUI, { periodo: 'tudo', series: [], orgaos: [], tipos: [], situacoes: [], clubes: [], relatorias: [], cobranca: [], relAberto: '', lista: '', kpi: '', foco: '' }); }

function sxAlternar(lista, valor) { return lista.includes(valor) ? lista.filter((x) => x !== valor) : lista.concat([valor]); }

function sxAplicarKpi(k) {
  const desligar = sxUI.kpi === k;
  sxUI.kpi = desligar ? '' : k;
  if (desligar) { sxUI.tipos = []; sxUI.situacoes = []; if (k === 'cb-multas') sxUI.cobranca = []; return; }
  if (k === 'com') { sxUI.tipos = []; sxUI.situacoes = []; sxUI.lista = 'com'; }
  if (k === 'executada') { sxUI.tipos = []; sxUI.situacoes = ['executada']; }
  if (k === 'em_prazo') { sxUI.tipos = []; sxUI.situacoes = ['em_prazo']; }
  if (k === 'multas') { sxUI.tipos = ['multa']; sxUI.situacoes = ['executada']; }
  if (k === 'cb-multas') { sxUI.tipos = ['multa']; sxUI.situacoes = []; sxUI.cobranca = ['vencido_sem_comprovacao', 'vence_em_breve', 'em_prazo']; }
}

(() => {
  if (typeof document === 'undefined') return;
  const painel = document.querySelector('#sancoes');
  if (!painel) return;
  const redesenhar = () => renderSancoesPagina();
  painel.addEventListener('click', (event) => {
    if (event.target.closest('a')) return; // links (PDF, comprovante) abrem sozinhos
    // Cobrança: etiqueta, linha da faixa e painel lateral.
    if (sxCb() && cbAoClicar(event, painel, redesenhar)) { event.stopPropagation(); return; }
    if (event.target.closest('[data-cb-copiado-fechar]')) { cbUI.copiado = ''; return redesenhar(); }
    if (event.target.closest('.cb-painel')) return;
    const alvo = event.target.closest('button, a');
    if (!alvo || !painel.contains(alvo)) return;
    const d = alvo.dataset;
    if (d.sxAcao === 'exportar') return sxExportar();
    if (d.sxAcao === 'resumo-diretoria') return cbCopiarResumo(redesenhar);
    if (d.sxAcao === 'agrupar') { sxUI.agrupar = !sxUI.agrupar; return redesenhar(); }
    // Vínculo do recurso: vai para a linha da decisão recorrida. Se os
    // filtros a escondem, mostra a lista sem eles (mantém série e clube).
    if (d.sxIr !== undefined) {
      sxUI.foco = d.sxIr;
      if (!painel.querySelector(`#sx-dec-${CSS.escape(d.sxIr)}`) || sxUI.agrupar) Object.assign(sxUI, { periodo: 'tudo', orgaos: [], tipos: [], situacoes: [], relatorias: [], cobranca: [], kpi: '', agrupar: false });
      if (sxCb()) cbUI.aberto = '';
      Promise.resolve(redesenhar()).then(() => {
        const alvo = painel.querySelector(`#sx-dec-${CSS.escape(d.sxIr)}`);
        if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => { if (sxUI.foco === d.sxIr) { sxUI.foco = ''; painel.querySelector('.sx-foco')?.classList.remove('sx-foco'); } }, 2500);
      });
      return;
    }
    if (d.opPrint !== undefined) return imprimirSomente(painel.querySelector('.sx-print'));
    if (d.sxAcao === 'limpar' || d.opClear !== undefined) { sxLimparFiltros(); return redesenhar(); }
    if (d.sxChip) {
      if (d.sxChip === 'periodo') sxUI.periodo = d.sxValor;
      else sxUI[d.sxChip] = sxAlternar(sxUI[d.sxChip], d.sxValor);
      sxUI.kpi = '';
      return redesenhar();
    }
    if (d.sxKpi) { sxAplicarKpi(d.sxKpi); return redesenhar(); }
    // Linha de relator: abre ou fecha a lista de casos.
    if (d.sxRel !== undefined) {
      sxUI.relAberto = sxUI.relAberto === d.sxRel ? '' : d.sxRel;
      redesenhar();
      Array.from(painel.querySelectorAll('[data-sx-rel]')).find((x) => x.dataset.sxRel === d.sxRel)?.focus();
      return;
    }
    // "Mostrar só estas decisões": filtra a página por aquela relatoria.
    if (d.sxRelFiltro !== undefined) {
      sxUI.relatorias = sxUI.relatorias.length === 1 && sxUI.relatorias[0] === d.sxRelFiltro ? [] : [d.sxRelFiltro];
      sxUI.kpi = '';
      redesenhar();
      if (sxUI.relatorias.length) painel.querySelector('.sx-decisoes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (d.sxLista !== undefined) { sxUI.lista = sxUI.lista === d.sxLista ? '' : d.sxLista; return redesenhar(); }
    // Número da tabela de órgãos: aquele órgão (e tipo, se a coluna for de um tipo).
    if (alvo.matches('.sx-num')) { sxUI.orgaos = [d.sxOrgao]; sxUI.tipos = d.sxTipo ? [d.sxTipo] : []; sxUI.kpi = ''; return redesenhar(); }
    // Nome do órgão: liga ou desliga o filtro daquele órgão.
    if (d.sxOrgao !== undefined) { sxUI.orgaos = sxUI.orgaos.length === 1 && sxUI.orgaos[0] === d.sxOrgao ? [] : [d.sxOrgao]; sxUI.kpi = ''; return redesenhar(); }
    // Trecho da barra: aquele tipo naquela situação.
    if (d.sxTipo !== undefined && d.sxSituacao) { sxUI.tipos = [d.sxTipo]; sxUI.situacoes = [d.sxSituacao]; sxUI.kpi = ''; return redesenhar(); }
    // Nome do tipo: liga ou desliga o filtro daquele tipo.
    if (d.sxTipo !== undefined) { sxUI.tipos = sxUI.tipos.length === 1 && sxUI.tipos[0] === d.sxTipo ? [] : [d.sxTipo]; sxUI.kpi = ''; return redesenhar(); }
    if (d.sxDossie !== undefined) {
      opState.dossieClube = d.sxDossie;
      opState.dossieCaso = 'todos';
      const nav = document.querySelector('.nav-item[data-panel="dossie"]');
      if (nav && typeof activatePanel === 'function') activatePanel('dossie', nav);
      renderDossie();
      return;
    }
    if (d.caso && alvo.matches('.sx-link[data-caso]')) opGoCaso(d.caso);
  });
  painel.addEventListener('submit', (event) => {
    const form = event.target.closest('[data-cb-form]');
    if (!form) return;
    event.preventDefault();
    cbAoEnviar(form, redesenhar);
  });
  // Etiqueta com cobrança: Enter ou espaço abre o painel; Esc fecha.
  painel.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-sx-cb]')) { event.preventDefault(); event.target.click(); }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !painel.classList.contains('active-panel') || !sxCb() || cbUI.enviando) return;
    if (cbUI.aberto) { cbUI.aberto = ''; cbUI.aviso = null; redesenhar(); } else if (cbUI.copiado && cbUI.copiado !== 'ok') { cbUI.copiado = ''; redesenhar(); }
  });
  painel.addEventListener('change', (event) => {
    if (!event.target.matches('[data-sx-clube-add]') || !event.target.value) return;
    sxUI.clubes = sxAlternar(sxUI.clubes, event.target.value);
    redesenhar();
  });
  // Sistema aberto direto nesta página (ex.: depois de recarregar).
  if (painel.classList.contains('active-panel')) redesenhar();
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { sxUI, sxRecorte, sxLinhasExport, sxInicioPeriodo };
}
