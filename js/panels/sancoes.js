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
//   * "processo com sanção" é a mesma do painel antigo e do Panorama (processo
//     sancionador cuja decisão em vigor aplicou sanção);
//   * "medida" é um tipo de sanção num caso: o caso com advertência e transfer
//     ban tem duas medidas.

const SX_PERIODOS = [
  ['tudo', 'Todo o período'],
  ['ano', 'Este ano'],
  ['12m', 'Últimos 12 meses'],
  ['90d', 'Últimos 90 dias'],
];
// Rótulo curto dos tipos, para as colunas estreitas.
const SX_CURTO = { advertencia: 'Advert.', multa: 'Multa', transfer_ban: 'T. ban', exclusao_parfb: 'PARF-B', retencao_receitas: 'Retenção', deducao_pontos: 'Pontos' };
const sxUI = { periodo: 'tudo', series: [], orgaos: [], tipos: [], situacoes: [], clubes: [], relatorias: [], relAberto: '', lista: '', kpi: '', cache: null };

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
  return (itens || []).filter((it) => it.situacao && sxTem(ui.tipos, it.tipo) && sxTem(ui.situacoes, it.situacao));
}
const sxFiltraItem = (ui) => ui.tipos.length || ui.situacoes.length;

// Processo no recorte: período pela data da decisão em vigor; série, clube e
// órgão; e, com filtro de tipo ou situação, ao menos um item que passe.
function sxProcessoNoRecorte(p, ui = sxUI) {
  const d = p.vigente;
  if (!sxNoPeriodo(d ? d.ms : 0, ui)) return false;
  if (!sxTem(ui.series, p.serie || '—') || !sxTem(ui.clubes, p.clube)) return false;
  if (ui.orgaos.length && !(d && ui.orgaos.includes(d.orgao))) return false;
  if (ui.relatorias.length && !ui.relatorias.includes(sxChaveRelatoria(p.relatoria))) return false;
  if (sxFiltraItem(ui) && !sxItensFiltrados(p.itens, ui).length) return false;
  return true;
}

// Decisão no recorte. Decisão só com desfecho (arquivamento etc.) aparece
// enquanto não houver filtro de tipo ou situação.
function sxDecisaoNoRecorte(d, ui = sxUI) {
  if (!sxNoPeriodo(d.ms, ui)) return false;
  if (!sxTem(ui.series, d.serie || '—') || !sxTem(ui.clubes, d.clube)) return false;
  if (ui.orgaos.length && !ui.orgaos.includes(d.orgao)) return false;
  if (ui.relatorias.length && !ui.relatorias.includes(sxChaveRelatoria(d.relatoria))) return false;
  if (sxFiltraItem(ui)) return sxItensFiltrados(d.itens, ui).length > 0;
  return true;
}

// Decisões que a lista mostra: as finalizadas e as ordens já expedidas.
function sxDecisaoListavel(d) {
  if (d.tipo === 'ordem') return d.itens.some((it) => it.situacao);
  return d.finalizada && !d.prevista;
}

// Medidas (tipo × caso) dos processos do recorte, na situação mais forte.
function sxMedidas(processos, ui = sxUI) {
  const porCasoTipo = new Map();
  processos.forEach((p) => sxItensFiltrados(p.itens, ui).forEach((it) => {
    const k = `${p.caso}|${it.tipo}`;
    const atual = porCasoTipo.get(k);
    if (!atual || SX_ORDEM_SITUACOES.indexOf(it.situacao) < SX_ORDEM_SITUACOES.indexOf(atual.item.situacao)) porCasoTipo.set(k, { caso: p.caso, clube: p.clube, item: it, processo: p });
  }));
  return Array.from(porCasoTipo.values());
}

// Multas em reais: executadas (cobradas pela ordem), condicionais em prazo e
// diretas em vigor. Cada execução conta uma vez.
function sxMultas(processos, ui = sxUI) {
  const soma = { executada: 0, em_prazo: 0, aplicada: 0, lista: { executada: [], em_prazo: [], aplicada: [] } };
  if (!sxTem(ui.tipos, 'multa')) return soma;
  processos.forEach((p) => {
    const itens = [...(p.vigente ? p.vigente.itens : []), ...(p.avulsas || [])];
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
function sxEtiqueta(it) {
  const tipo = SX_TIPOS[it.tipo].rotulo;
  const valor = it.tipo === 'multa' && (it.valorExecutado || it.valor) ? ` ${sxReaisCurto(it.valorExecutado || it.valor)}${it.diaria ? '/dia' : ''}` : (it.tipo === 'deducao_pontos' && it.valor ? ` (${it.valor})` : '');
  const cls = { executada: 'exec', aplicada: 'vigor', em_prazo: 'cond', cumprida: 'cumprida', sem_efeito: 'sem' }[it.situacao] || 'sem';
  const icone = it.situacao === 'em_prazo' ? SX_ICONE.ampulheta : (it.situacao === 'executada' || it.situacao === 'aplicada' ? SX_ICONE.cadeado : (it.situacao === 'cumprida' ? SX_ICONE.certo : ''));
  const detalhe = [SX_SITUACOES[it.situacao] || 'Prevista'];
  if (it.modalidade === 'condicional' && it.situacao !== 'em_prazo') detalhe.push('condicional');
  if (it.prazo) detalhe.push(`prazo de ${it.prazo}`);
  if (it.executadaEm) detalhe.push(`executada em ${it.executadaEm}`);
  if (it.cumpridaEm) detalhe.push(`cumprida em ${it.cumpridaEm}`);
  return `<span class="sx-tag ${cls}" title="${esc(detalhe.join(' · '))}">${icone}<span>${esc(tipo + valor)}</span></span>`;
}

// "Ac. 090 · 1ª Turma · Cesar Grafietti"; sem relator, o motivo, sem repetir
// o órgão ("Dec. Pres. 012 · Presidência").
function sxReferencia(d) {
  const partes = [sxIdCurto(d.row)];
  if (d.tipo === 'ordem') return partes.join('');
  const r = d.relatoria || {};
  if (d.orgao !== 'Turma não informada' || r.tipo !== 'pss_sumario') partes.push(d.orgao);
  if (r.tipo === 'relator') partes.push(r.nome);
  else if (r.tipo === 'pss_sumario') partes.push('PSS sumário, sem relatoria');
  else if (r.tipo === 'sem_cadastro') partes.push('relator não lançado');
  else if (r.tipo === 'aguardando' || r.tipo === 'sem_despacho') partes.push('sem relatoria');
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
  const algum = sxUI.periodo !== 'tudo' || sxUI.series.length || sxUI.orgaos.length || sxUI.tipos.length || sxUI.situacoes.length || sxUI.clubes.length || sxUI.relatorias.length;
  const grupo = (rotulo, conteudo) => `<div class="sx-filtro"><span class="op-label">${rotulo}</span><div class="sx-chips">${conteudo}</div></div>`;
  return `<section class="op-card sx-filtros" aria-label="Filtros">
    ${grupo('Período', sxChips('periodo', SX_PERIODOS, sxUI.periodo, true))}
    ${grupo('Série', sxChips('series', series.map((s) => [s, s === '—' ? 'Sem série' : `Série ${s}`]), sxUI.series))}
    ${grupo('Órgão', sxChips('orgaos', orgaos.map((o) => [o, o]), sxUI.orgaos))}
    ${grupo('Tipo de sanção', sxChips('tipos', SX_ORDEM_TIPOS.map((t) => [t, SX_TIPOS[t].rotulo]), sxUI.tipos))}
    ${grupo('Situação', sxChips('situacoes', SX_ORDEM_SITUACOES.map((s) => [s, SX_SITUACOES[s]]), sxUI.situacoes))}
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
  const comparavel = !sxUI.orgaos.length && !sxFiltraItem(sxUI);
  const comSancaoAntigo = recorte.processosTodos.filter((p) => p.antigo.situacao === 'aplicada').length;
  const confere = comSancaoAntigo === recorte.comSancao.length;
  const check = comparavel ? `<span class="sx-conf-check ${confere ? 'ok' : 'alerta'}" title="Processos com sanção aplicada no painel anterior e no Panorama, que leem o texto da sanção">${confere ? `${SX_ICONE.certo} confere com o Panorama` : `o Panorama conta ${comSancaoAntigo}`}</span>` : '';
  return `<section class="sx-conf" aria-label="Conferência">
    <span class="op-label">Para conferir</span>
    ${botao('autos', recorte.autos.length, recorte.autos.length === 1 ? 'auto de infração' : 'autos de infração')}
    ${botao('decisoes', recorte.decisoesFinalizadas.length, recorte.decisoesFinalizadas.length === 1 ? 'decisão' : 'decisões')}
    ${botao('com', recorte.comSancao.length, recorte.comSancao.length === 1 ? 'processo com sanção' : 'processos com sanção')}
    ${botao('sem', recorte.semSancao.length, 'decididos sem sanção')}
    ${check}
    ${recorte.divergentes.length && comparavel ? botao('divergentes', recorte.divergentes.length, 'para revisar') : ''}
  </section>`;
}

function sxListaConferenciaHtml(recorte) {
  if (!sxUI.lista) return '';
  const linhas = {
    autos: { titulo: 'Autos de infração', itens: recorte.autos.map((a) => ({ caso: a.caso, clube: a.clube, etapa: a.row.etapa, data: a.row.dataEnvio || a.row.dataEtapa || '—', id: a.row.id, status: a.row.statusEtapa, doc: a.row.doc })) },
    decisoes: { titulo: 'Decisões finalizadas', itens: recorte.decisoesFinalizadas.map((d) => ({ caso: d.caso, clube: d.clube, etapa: d.row.etapa, data: sxDataBr(d), id: d.row.id, status: d.itens.length ? d.itens.map((it) => SX_TIPOS[it.tipo].rotulo).join(', ') : (SX_DESFECHOS[d.desfecho] || 'Sem texto'), doc: d.row.doc })) },
    com: { titulo: 'Processos com sanção', itens: recorte.comSancao.map((p) => ({ caso: p.caso, clube: p.clube, etapa: p.vigente ? p.vigente.row.etapa : p.processo, data: sxDataBr(p.vigente), id: p.vigente ? p.vigente.row.id : '', status: p.itens.map((it) => `${SX_TIPOS[it.tipo].rotulo} (${SX_SITUACOES[it.situacao].toLowerCase()})`).join(', '), doc: p.vigente && p.vigente.row.doc })) },
    sem: { titulo: 'Processos decididos sem sanção', itens: recorte.semSancao.map((p) => ({ caso: p.caso, clube: p.clube, etapa: p.vigente.row.etapa, data: sxDataBr(p.vigente), id: p.vigente.row.id, status: SX_DESFECHOS[p.vigente.desfecho] || (p.vigente.itens.length ? 'Sanções sem efeito' : 'Sem texto de sanção'), doc: p.vigente.row.doc })) },
    divergentes: { titulo: 'Para revisar: o painel anterior conta como sanção e esta leitura não (ou o contrário)', itens: recorte.divergentes.map((p) => ({ caso: p.caso, clube: p.clube, etapa: p.antigo.acordao ? p.antigo.acordao.etapa : p.processo, data: p.antigo.acordao ? (p.antigo.acordao.dataEnvio || p.antigo.acordao.dataEtapa || '—') : '—', id: p.antigo.acordao ? p.antigo.acordao.id : '', status: `Texto: "${String(p.antigo.sancaoAplicada || p.antigo.acordao?.sancao || '').trim() || 'vazio'}"`, doc: p.antigo.acordao && p.antigo.acordao.doc })) },
  }[sxUI.lista];
  if (!linhas) return '';
  const corpo = linhas.itens.length
    ? `<div class="op-table-wrap"><table class="op-tbl sx-tbl-conf"><thead><tr><th>Caso</th><th>Clube</th><th>Etapa</th><th>Data</th><th>ID</th><th>${sxUI.lista === 'autos' ? 'Status' : 'O que conta'}</th><th>Documento</th></tr></thead><tbody>${linhas.itens.map((l) => `<tr data-caso="${esc(l.caso)}"><td>${esc(opCasoTitulo(l.caso))}</td><td>${esc(l.clube)}</td><td>${esc(l.etapa)}</td><td>${esc(l.data)}</td><td>${esc(l.id || '—')}</td><td>${esc(l.status || '—')}</td><td>${opDoc({ doc: l.doc })}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="op-empty">Nada nesta lista com os filtros atuais.</div>';
  return `<section class="op-card sx-lista-conf"><div class="op-card-head"><div><h3>${esc(linhas.titulo)} <span class="op-muted">${linhas.itens.length}</span></h3><p class="op-muted">É exatamente o que o número contou. Clique numa linha para abrir o caso.</p></div><button type="button" class="op-btn" data-sx-lista="">Fechar</button></div><div class="op-card-body">${corpo}</div></section>`;
}

function sxKpisHtml(recorte) {
  const medidas = recorte.medidas;
  const executadas = medidas.filter((x) => x.item.situacao === 'executada');
  const emPrazo = medidas.filter((x) => x.item.situacao === 'em_prazo');
  const multas = recorte.multas;
  const ativo = (k) => (sxUI.kpi === k ? ' ativo' : '');
  const kpi = (k, valor, rotulo, sub, cls) => `<button type="button" class="op-kpi op-kpi-btn ${cls}${ativo(k)}" data-sx-kpi="${k}" aria-pressed="${sxUI.kpi === k}"><strong>${valor}</strong><span>${esc(rotulo)}</span><small>${sub}</small></button>`;
  return `<div class="op-kpis sx-kpis">
    ${kpi('com', recorte.comSancao.length.toLocaleString('pt-BR'), 'Processos com sanção', esc(`em ${sxPlural(new Set(recorte.comSancao.map((p) => p.clube)).size, 'clube', 'clubes')}`), 'gold')}
    ${kpi('executada', executadas.length.toLocaleString('pt-BR'), 'Medidas já executadas', esc(`em ${sxPlural(new Set(executadas.map((x) => x.clube)).size, 'clube', 'clubes')}`), 'red')}
    ${kpi('em_prazo', emPrazo.length.toLocaleString('pt-BR'), 'Condicionais em prazo', esc(`em ${sxPlural(new Set(emPrazo.map((x) => x.clube)).size, 'clube', 'clubes')}`), 'orange')}
    ${kpi('multas', esc(sxReaisCurto(multas.executada)), 'Multas cobradas', `${esc(sxPlural(multas.lista.executada.length, 'multa executada', 'multas executadas'))}<br>condicionais em prazo: ${esc(sxReaisCurto(multas.em_prazo))} · diretas: ${esc(sxReaisCurto(multas.aplicada))}`, 'blue')}
  </div>`;
}

// Sanções por tipo e situação: uma barra por tipo, executada (vermelho),
// condicional em prazo (amarelo), em vigor (cinza) e cumprida (verde claro).
function sxPorTipoHtml(recorte) {
  const SEG = ['executada', 'em_prazo', 'aplicada', 'cumprida'];
  const porTipo = SX_ORDEM_TIPOS.map((tipo) => {
    const ms = recorte.medidas.filter((x) => x.item.tipo === tipo);
    const n = Object.fromEntries(SX_ORDEM_SITUACOES.map((s) => [s, ms.filter((x) => x.item.situacao === s).length]));
    return { tipo, ms, n, total: SEG.reduce((s, k) => s + n[k], 0), clubes: new Set(ms.filter((x) => SEG.includes(x.item.situacao)).map((x) => x.clube)).size };
  }).filter((t) => t.total || t.n.sem_efeito);
  const max = Math.max(1, ...porTipo.map((t) => t.total));
  const linhas = porTipo.map((t) => {
    const segs = SEG.filter((s) => t.n[s]).map((s) => `<button type="button" class="sx-seg ${s}" style="width:${(t.n[s] / max) * 100}%" data-sx-tipo="${t.tipo}" data-sx-situacao="${s}" title="${esc(`${SX_TIPOS[t.tipo].rotulo}: ${t.n[s]} ${SX_SITUACOES[s].toLowerCase()}`)}"><span>${t.n[s]}</span></button>`).join('');
    const partes = SEG.filter((s) => t.n[s]).map((s) => `${t.n[s]} ${SX_SITUACOES[s].toLowerCase()}`);
    if (t.n.sem_efeito) partes.push(`${t.n.sem_efeito} sem efeito`);
    const ativo = sxUI.tipos.length === 1 && sxUI.tipos[0] === t.tipo ? ' ativo' : '';
    return `<div class="sx-tipo-linha${ativo}">
      <button type="button" class="sx-tipo-nome" data-sx-tipo="${t.tipo}">${esc(SX_TIPOS[t.tipo].rotulo)}</button>
      <div class="sx-tipo-barra">${segs}</div>
      <div class="sx-tipo-total"><b>${t.total}</b> <small>${esc(t.total === 1 ? 'caso' : 'casos')} · ${esc(sxPlural(t.clubes, 'clube', 'clubes'))}</small></div>
      <small class="sx-tipo-partes">${esc(partes.join(' · '))}</small>
    </div>`;
  }).join('');
  return `<section class="op-card sx-por-tipo"><div class="op-card-head"><div><h3>Sanções por tipo e situação</h3><p class="op-muted">Cada caso conta uma vez por tipo. Clique num trecho da barra para ver só aquelas decisões.</p></div></div>
    <div class="op-card-body">${linhas || '<div class="op-empty">Nenhuma sanção com os filtros atuais.</div>'}
    <p class="sx-leg"><span><i class="executada"></i>Executada</span><span><i class="em_prazo"></i>Condicional em prazo</span><span><i class="aplicada"></i>Aplicada direto, em vigor</span><span><i class="cumprida"></i>Cumprida pelo clube</span></p></div></section>`;
}

// Quem decidiu: órgãos com a contagem por tipo, relatores com o número de
// casos, sem relatoria (neutro) e aguardando distribuição.
function sxQuemDecidiuHtml(m, recorte) {
  const decididos = recorte.processosDecididos;
  const tiposUsados = SX_ORDEM_TIPOS.filter((t) => decididos.some((p) => p.itens.some((it) => it.tipo === t && it.situacao !== 'sem_efeito')));
  const orgaos = SX_ORGAOS.map((o) => {
    const ps = decididos.filter((p) => p.vigente.orgao === o);
    return { o, ps, porTipo: Object.fromEntries(tiposUsados.map((t) => [t, ps.filter((p) => p.itens.some((it) => it.tipo === t && it.situacao !== 'sem_efeito')).length])), semSancao: ps.filter((p) => !p.comSancao).length };
  }).filter((x) => x.ps.length);
  const celula = (o, t, n) => (n ? `<button type="button" class="sx-num" data-sx-orgao="${esc(o)}"${t ? ` data-sx-tipo="${t}"` : ''}>${n}</button>` : '<span class="sx-zero">—</span>');
  const tabela = orgaos.length ? `<div class="op-table-wrap"><table class="op-tbl sx-tbl-orgao"><thead><tr><th>Órgão</th><th class="n">Processos</th>${tiposUsados.map((t) => `<th class="n" title="${esc(SX_TIPOS[t].rotulo)}">${esc(SX_CURTO[t])}</th>`).join('')}<th class="n">Sem sanção</th></tr></thead><tbody>${orgaos.map((x) => `<tr><th scope="row"><button type="button" class="sx-link" data-sx-orgao="${esc(x.o)}">${esc(x.o)}</button></th><td class="n">${celula(x.o, '', x.ps.length)}</td>${tiposUsados.map((t) => `<td class="n">${celula(x.o, t, x.porTipo[t])}</td>`).join('')}<td class="n">${x.semSancao || '<span class="sx-zero">—</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="op-empty">Nenhuma decisão com os filtros atuais.</div>';

  // Relatores e sem relatoria: casos distintos de cada um. A lista ignora o
  // filtro de relatoria, para dar para trocar de relator sem limpar.
  const baseRel = m.processos.filter((p) => p.vigente && sxProcessoNoRecorte(p, { ...sxUI, relatorias: [] }));
  const grupos = new Map(); // chave -> { chave, rotulo, sub, cls, processos }
  baseRel.forEach((p) => {
    const r = p.relatoria;
    if (!['relator', 'pss_sumario', 'presidencia', 'sem_despacho'].includes(r.tipo)) return;
    const chave = sxChaveRelatoria(r);
    if (!grupos.has(chave)) grupos.set(chave, { chave, rotulo: r.tipo === 'relator' ? r.nome : { pss_sumario: 'PSS sumário', presidencia: 'Presidência', sem_despacho: 'sem despacho do relator' }[r.tipo], sub: r.tipo === 'relator' ? sxTurmaDoRelator(r.nome) : '', cls: r.tipo === 'relator' ? 'relator' : 'neutro', processos: [] });
    grupos.get(chave).processos.push(p);
  });
  grupos.forEach((g) => {
    g.casos = Array.from(new Set(g.processos.map((p) => p.caso)));
    if (g.cls === 'relator' && !g.sub) g.sub = Array.from(g.processos.reduce((mapa, p) => mapa.set(p.vigente.orgao, (mapa.get(p.vigente.orgao) || 0) + 1), new Map()).entries()).sort((a, b) => b[1] - a[1])[0][0];
  });
  const ordenar = (lista) => lista.sort((a, b) => (b.casos.length - a.casos.length) || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  const relatores = ordenar(Array.from(grupos.values()).filter((g) => g.cls === 'relator'));
  const semRel = ordenar(Array.from(grupos.values()).filter((g) => g.cls === 'neutro'));
  const max = Math.max(1, ...relatores.map((g) => g.casos.length));
  // Os casos do grupo, da decisão mais recente para a mais antiga.
  const listaDoGrupo = (g) => {
    const porCaso = new Map();
    g.processos.slice().sort((a, b) => b.vigente.ms - a.vigente.ms).forEach((p) => { if (!porCaso.has(p.caso)) porCaso.set(p.caso, []); porCaso.get(p.caso).push(p); });
    const filtrando = sxUI.relatorias.length === 1 && sxUI.relatorias[0] === g.chave;
    return `<div class="sx-rel-casos"><ul>${Array.from(porCaso.entries()).map(([caso, ps]) => `<li>
        <button type="button" class="sx-link" data-caso="${esc(caso)}" title="Abrir o caso no Fluxograma">${esc(opCasoTitulo(caso))} · ${esc(ps[0].clube)}</button>
        <small>${esc(ps.map((p) => `${sxIdCurto(p.vigente.row)} de ${sxDataBr(p.vigente)}`).join(' · '))}</small>
        <span class="sx-rel-tags">${ps.flatMap((p) => p.itens.filter((it) => it.situacao)).map(sxEtiqueta).join('') || `<span class="sx-tag desfecho">${esc(SX_DESFECHOS[ps[0].vigente.desfecho] || 'Sem sanção')}</span>`}</span>
      </li>`).join('')}</ul>
      <button type="button" class="op-btn sx-rel-filtrar" data-sx-rel-filtro="${esc(g.chave)}">${filtrando ? 'Voltar a todas as decisões' : 'Mostrar só estas decisões na página'}</button></div>`;
  };
  const barra = (g, cls) => {
    const aberto = sxUI.relAberto === g.chave;
    const n = g.casos.length;
    return `<div class="sx-rel-bloco${aberto ? ' aberto' : ''}"><button type="button" class="sx-rel ${cls}" data-sx-rel="${esc(g.chave)}" aria-expanded="${aberto}" title="Clique para ver os casos">
        <span class="sx-rel-nome"><span class="sx-rel-seta" aria-hidden="true">${aberto ? '▾' : '▸'}</span>${esc(g.rotulo)}${g.sub ? ` <small>${esc(g.sub)}</small>` : ''}</span><span class="sx-rel-trilho"><i style="width:${(n / max) * 100}%"></i></span><b>${n}</b></button>${aberto ? listaDoGrupo(g) : ''}</div>`;
  };

  // Aguardando distribuição: processos ainda sem decisão e sem distribuição.
  const aguardando = recorte.processosTodos.filter((p) => !p.vigente && p.relatoria.tipo === 'aguardando' && p.antigo.autoInfracao);
  // Relator não lançado: um caso uma vez só, mesmo com mais de um processo.
  const semCadastro = Array.from(new Map(recorte.processosTodos.filter((p) => p.relatoria.tipo === 'sem_cadastro').map((p) => [p.caso, p])).values());
  return `<section class="op-card sx-quem"><div class="op-card-head"><div><h3>Quem decidiu</h3><p class="op-muted">Processos pela decisão em vigor. Clique num número para filtrar.</p></div></div>
    <div class="op-card-body">
      ${tabela}
      <div class="sx-relatores">
        <h4>Relatores <small class="op-muted">casos relatados. Clique num nome para ver os casos.</small></h4>
        ${relatores.map((g) => barra(g, 'relator')).join('') || '<p class="op-muted">Nenhum caso com relator no recorte.</p>'}
        ${semRel.length ? `<h4>Sem relatoria <small class="op-muted">não é falha: o rito não tem relator</small></h4>${semRel.map((g) => barra(g, 'neutro')).join('')}` : ''}
        <p class="sx-aguardando"><b>${aguardando.length}</b> ${aguardando.length === 1 ? 'processo aguardando distribuição' : 'processos aguardando distribuição'} <small class="op-muted">(ainda sem decisão)</small>${aguardando.length ? `: ${aguardando.map((p) => `<button type="button" class="sx-link" data-caso="${esc(p.caso)}">${esc(opCasoTitulo(p.caso))} · ${esc(p.clube)}</button>`).join(', ')}` : ''}</p>
        ${semCadastro.length ? `<div class="sx-alerta" role="status"><b>Relator não lançado.</b> ${semCadastro.length === 1 ? 'Este caso tem' : 'Estes casos têm'} Despacho do Relator sem o nome do relator: ${semCadastro.map((p) => `<button type="button" class="sx-link" data-caso="${esc(p.caso)}">${esc(opCasoTitulo(p.caso))} · ${esc(p.clube)}</button>`).join(', ')}.</div>` : ''}
      </div>
    </div></section>`;
}

function sxDecisoesHtml(recorte) {
  const linhas = recorte.decisoes.map((d) => {
    const itens = d.itens.filter((it) => it.situacao);
    const tags = itens.length
      ? itens.map(sxEtiqueta).join('')
      : `<span class="sx-tag desfecho">${esc(SX_DESFECHOS[d.desfecho] || 'Sem texto de sanção')}</span>`;
    const extra = [
      d.substituida ? '<span class="sx-marca">substituída por decisão posterior</span>' : '',
      d.executora ? '<span class="sx-marca">executa o bloqueio</span>' : '',
      d.recursoEmAndamento ? '<span class="sx-marca recurso">recurso em andamento</span>' : '',
      d.ambiguos.length ? `<span class="sx-marca alerta" title="${esc(d.ambiguos.join(' · '))}">texto a conferir</span>` : '',
    ].join('');
    const doc = d.row.doc && /^https?:\/\//i.test(d.row.doc) ? `<a class="sx-pdf" href="${esc(d.row.doc)}" target="_blank" rel="noopener">PDF</a>` : '<span class="sx-zero">—</span>';
    return `<tr data-caso="${esc(d.caso)}" class="${d.substituida ? 'substituida' : ''}">
      <td class="sx-data">${esc(sxDataBr(d))}</td>
      <td class="sx-clube"><button type="button" class="sx-link" data-sx-dossie="${esc(d.clube)}" title="Abrir o Dossiê do clube">${esc(d.clube)}</button><small>${esc(opCasoTitulo(d.caso))} · ${esc(d.origem)}${d.serie && d.serie !== '—' ? ` · Série ${esc(d.serie)}` : ''}</small></td>
      <td class="sx-tags">${tags}${extra}</td>
      <td class="sx-ref" title="${esc(d.row.etapa)}">${esc(sxReferencia(d))}</td>
      <td class="sx-doc">${doc}</td>
    </tr>`;
  }).join('');
  return `<section class="op-card sx-decisoes"><div class="op-card-head"><div><h3>Decisões <span class="op-muted">${recorte.decisoes.length}</span></h3><p class="op-muted">Da mais recente para a mais antiga. Clique na linha para abrir o caso no Fluxograma, e no clube para abrir o Dossiê.</p></div></div>
    <div class="op-card-body">${recorte.decisoes.length ? `<div class="op-table-wrap"><table class="op-tbl sx-tbl-dec"><thead><tr><th>Data</th><th>Clube</th><th>Sanções</th><th>Decisão</th><th>Documento</th></tr></thead><tbody>${linhas}</tbody></table></div>` : '<div class="op-empty">Nenhuma decisão com os filtros atuais.</div>'}
    <p class="sx-leg"><span>${SX_ICONE.cadeado} em vigor ou executada</span><span>${SX_ICONE.ampulheta} condicional, correndo prazo</span><span>${SX_ICONE.certo} cumprida pelo clube</span><span class="sx-leg-sem">riscada: sem efeito</span></p></div></section>`;
}

// Tudo o que a tela mostra, já filtrado. Também usado pela exportação.
function sxRecorte(m = sxDados(), ui = sxUI) {
  const processosTodos = m.processos.filter((p) => sxNoPeriodo(p.vigente ? p.vigente.ms : sxMs(p.antigo.autoInfracao || p.antigo.referencia || {}), ui) && sxTem(ui.series, p.serie || '—') && sxTem(ui.clubes, p.clube));
  const processos = m.processos.filter((p) => sxProcessoNoRecorte(p, ui));
  const processosDecididos = processos.filter((p) => p.vigente);
  const comSancao = processosDecididos.filter((p) => p.comSancao && (!sxFiltraItem(ui) || sxItensFiltrados(p.itens, ui).some((it) => SX_SITUACOES_COM_SANCAO.includes(it.situacao))));
  const semSancao = sxFiltraItem(ui) ? [] : processosDecididos.filter((p) => !p.comSancao);
  const decisoes = m.decisoes.filter((d) => sxDecisaoListavel(d) && sxDecisaoNoRecorte(d, ui)).sort((a, b) => (b.ms - a.ms) || compararCaso(b.caso, a.caso));
  const decisoesFinalizadas = decisoes.filter((d) => d.tipo === 'decisao');
  const autos = m.autos.filter((a) => sxNoPeriodo(sxMs(a.row), ui) && sxTem(ui.series, a.serie || '—') && sxTem(ui.clubes, a.clube));
  const divergentes = m.divergentes.filter((p) => sxTem(ui.series, p.serie || '—') && sxTem(ui.clubes, p.clube));
  return { processosTodos, processos, processosDecididos, comSancao, semSancao, decisoes, decisoesFinalizadas, autos, divergentes, medidas: sxMedidas(processosDecididos, ui), multas: sxMultas(processosDecididos, ui) };
}

async function renderSancoesPagina() {
  const painel = document.querySelector('#sancoes');
  if (!painel) return;
  await opLoad();
  const m = sxDados();
  const recorte = sxRecorte(m);
  // O cabeçalho padrão (opHero) já traz Imprimir/PDF e Limpar filtros.
  const acoes = '<button type="button" class="op-btn" data-sx-acao="exportar">Exportar Excel</button>';
  const ambiguos = m.ambiguos.length ? `<p class="sx-nota-amb">${esc(sxPlural(m.ambiguos.length, 'decisão tem texto de sanção a conferir', 'decisões têm texto de sanção a conferir'))}. Veja a lista em Administração › Sanções padrão.</p>` : '';
  painel.innerHTML = `<div class="op-layout">
    ${opHero('Sanções', 'Sanções e Julgamentos', 'Quais sanções foram aplicadas, quem decidiu, o que já está em vigor ou foi executado e o que ainda é condicional, correndo prazo.', 'red', acoes)}
    ${sxFiltrosHtml(m)}
    <div class="sx-print">
      ${sxConferenciaHtml(m, recorte)}
      ${sxListaConferenciaHtml(recorte)}
      ${sxKpisHtml(recorte)}
      <div class="sx-grid">${sxPorTipoHtml(recorte)}${sxQuemDecidiuHtml(m, recorte)}</div>
      ${sxDecisoesHtml(recorte)}
      ${ambiguos}
    </div>
  </div>`;
  // Linhas com data-caso abrem o caso no Fluxograma, como nos outros painéis.
  if (typeof bindOps === 'function') bindOps();
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel('sancoes');
}

// ---------- exportação ----------

function sxLinhasExport(recorte = sxRecorte()) {
  const n = (v) => (v === null || v === undefined || v === '' ? '' : { n: Number(v) });
  const cab = ['Data', 'Caso', 'Clube', 'Série', 'Origem', 'Decisão', 'ID', 'Órgão', 'Relatoria', 'Sanção', 'Modalidade', 'Situação', 'Valor (R$) ou pontos', 'Prazo', 'Executada em', 'Recurso em andamento', 'Documento', 'Texto da sanção na etapa'];
  const linhas = [];
  recorte.decisoes.forEach((d) => {
    const base = [sxDataBr(d), opCasoTitulo(d.caso), d.clube, d.serie, d.origem, d.row.etapa, d.row.id || '', d.tipo === 'ordem' ? 'Ordem de Cumprimento' : d.orgao, d.tipo !== 'ordem' && d.relatoria ? (d.relatoria.tipo === 'relator' ? d.relatoria.nome : d.relatoria.rotulo) : ''];
    const fim = [d.recursoEmAndamento ? 'Sim' : '', d.row.doc || '', String(d.row.sancao || '')];
    const itens = d.itens.filter((it) => it.situacao);
    if (!itens.length) { linhas.push([...base, SX_DESFECHOS[d.desfecho] || 'Sem texto de sanção', '', '', '', '', '', ...fim]); return; }
    itens.forEach((it) => linhas.push([...base, SX_TIPOS[it.tipo].rotulo, d.tipo === 'ordem' ? '' : (it.modalidade === 'condicional' ? 'Condicional' : 'Direta'), SX_SITUACOES[it.situacao], n(it.valorExecutado || it.valor), it.prazo || '', it.executadaEm || '', ...fim]));
  });
  return [cab, ...linhas];
}

function sxExportar() {
  try {
    const algum = sxUI.periodo !== 'tudo' || sxUI.series.length || sxUI.orgaos.length || sxUI.tipos.length || sxUI.situacoes.length || sxUI.clubes.length || sxUI.relatorias.length;
    const hoje = new Date();
    const dia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    baixarArquivo(montarXlsx(sxLinhasExport(), 'Decisões'), `sancoes-anresf${algum ? '-filtrado' : ''}-${dia}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } catch (erro) {
    console.error('Erro ao exportar as sanções:', erro);
    window.alert('Não foi possível gerar o Excel. Tente novamente.');
  }
}

// ---------- eventos ----------

function sxLimparFiltros() { Object.assign(sxUI, { periodo: 'tudo', series: [], orgaos: [], tipos: [], situacoes: [], clubes: [], relatorias: [], relAberto: '', lista: '', kpi: '' }); }

function sxAlternar(lista, valor) { return lista.includes(valor) ? lista.filter((x) => x !== valor) : lista.concat([valor]); }

function sxAplicarKpi(k) {
  const desligar = sxUI.kpi === k;
  sxUI.kpi = desligar ? '' : k;
  if (desligar) { sxUI.tipos = []; sxUI.situacoes = []; return; }
  if (k === 'com') { sxUI.tipos = []; sxUI.situacoes = []; sxUI.lista = 'com'; }
  if (k === 'executada') { sxUI.tipos = []; sxUI.situacoes = ['executada']; }
  if (k === 'em_prazo') { sxUI.tipos = []; sxUI.situacoes = ['em_prazo']; }
  if (k === 'multas') { sxUI.tipos = ['multa']; sxUI.situacoes = ['executada']; }
}

(() => {
  if (typeof document === 'undefined') return;
  const painel = document.querySelector('#sancoes');
  if (!painel) return;
  const redesenhar = () => renderSancoesPagina();
  painel.addEventListener('click', (event) => {
    const alvo = event.target.closest('button, a');
    if (!alvo || !painel.contains(alvo)) return;
    if (alvo.tagName === 'A') return; // link do PDF abre sozinho
    const d = alvo.dataset;
    if (d.sxAcao === 'exportar') return sxExportar();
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
