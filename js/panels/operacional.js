let opCarregando = false;
const opState = {
  // dossieCaso: '' = ainda não escolhido (abre no primeiro caso do clube);
  // 'todos' = escolha explícita de "Todos os casos"; senão, o caso escolhido.
  dossieClube: '', dossieCaso: '',
  idsBusca: '', idsClubes: [], idsTipos: [], idsSituacoes: [], idsSortCol: '', idsSortDir: 'asc',
  julgBusca: '', julgPendencia: 'todas', julgRota: 'todas', julgProcesso: 'todos', julgClube: 'todos', julgRecorte: null,
  julgRelator: null, // relator com a lista de casos aberta em "Casos por relator"
};

function opVal(v, fb = 'Não informado') { return v === null || v === undefined || v === '' ? fb : v; }
function opNorm(v) { return normStatus(v); }
function opCaso(row = {}) { return String(row.casoRaiz || row.numero_caso || row.caso_banco_id || row.caso || 'Caso'); }
function opCasoTitulo(c) { const t = String(c || '').trim(); return /^caso\b/i.test(t) ? t : `Caso ${t || '—'}`; }
// Nome ao lado do número: "Denunciante x Clube" em caso de Denúncia, senão o clube
// (regra em parteCasoFluxograma, js/panels/fluxograma.js; sem ela, só o clube).
function opParteCaso(row = {}) { return typeof parteCasoFluxograma === 'function' ? parteCasoFluxograma(row) : opVal(row.clube, 'Sem clube'); }
function opCasoTituloCompleto(caso, row) { return `${opCasoTitulo(caso)} · ${opParteCaso(row)}`; }
function opMs(v) { if (!v) return 0; const t = String(v); const br = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); const d = br ? new Date(+br[3], +br[2] - 1, +br[1]) : new Date(t); return Number.isFinite(d.getTime()) ? d.getTime() : 0; }
function opDias(prazo) { const ms = opMs(prazo); if (!ms) return null; const h = new Date(); h.setHours(0,0,0,0); return Math.round((ms - h.getTime()) / 86400000); }
function opPrazoClass(row) { const d = opDias(row.prazoFinal); if (d === null) return 'neutral'; if (d < 0) return 'red'; if (d <= 7) return 'orange'; return 'green'; }
function opPrazoTxt(row) { const d = opDias(row.prazoFinal); if (d === null) return 'Sem prazo'; if (d < 0) return `${Math.abs(d)}d em atraso`; if (d === 0) return 'Vence hoje'; return `Faltam ${d}d`; }
function opResp(row) { const s = opNorm(row.statusEtapa); if (s.includes('clube')) return 'Clube'; if (s.includes('anresf')) return 'ANRESF'; if (s.includes('finalizado')) return 'Sem pendência'; return 'Verificar'; }
function opPill(txt, cls='neutral') { return `<span class="op-pill ${cls}">${esc(opVal(txt, 'Não informado'))}</span>`; }
function opStatusPill(status) { const n = opNorm(status); if (n.includes('finalizado') || n.includes('encerrado')) return opPill(opVal(status,'Sem status'),'green'); if (n.includes('julgado')) return opPill(status,'purple'); if (n.includes('recurso')) return opPill(status,'orange'); if (n.includes('clube')) return opPill(status,'orange'); if (n.includes('anresf') || n.includes('andamento')) return opPill(status,'blue'); if (n.includes('venc') || n.includes('critic')) return opPill(status,'red'); return opPill(opVal(status,'Sem status'),'neutral'); }
function opDoc(row) { if (!row.doc) return '—'; const href = esc(row.doc); return /^https?:\/\//i.test(row.doc) ? `<a class="op-doc" href="${href}" target="_blank" rel="noopener">Documento</a>` : esc(row.doc); }
async function opLoad() { if (Array.isArray(dadosFluxograma) && dadosFluxograma.length) return; if (opCarregando) return; opCarregando = true; try { const r = await fetch('/api/etapas'); if (!r.ok) throw new Error('Falha ao carregar dados operacionais.'); DATA = await r.json(); dadosFluxograma = Array.isArray(DATA) ? DATA : []; } catch(e) { console.warn('Não foi possível carregar dados operacionais.', e); DATA = []; dadosFluxograma = []; } finally { opCarregando = false; } }
function opRows() { return Array.isArray(dadosFluxograma) ? dadosFluxograma : []; }
function opGroupsByCase(rows = opRows()) { return groupBy(rows, opCaso); }
function opAtual(rows) { return currentRows(rows); }
function opMost(rows, field, fb='Não informado') { const m = new Map(); rows.forEach(r => { if (r[field]) m.set(r[field], (m.get(r[field])||0)+1); }); return Array.from(m.entries()).sort((a,b)=>b[1]-a[1])[0]?.[0] || fb; }
function opUltimo(rows) { return [...rows].sort((a,b)=>Math.max(opMs(b.dataEntrega),opMs(b.dataEnvio),opMs(b.dataDecisao))-Math.max(opMs(a.dataEntrega),opMs(a.dataEnvio),opMs(a.dataDecisao)))[0] || {}; }
function opKpi(label, value, cls='', sub='') { return `<div class="op-kpi ${cls}"><strong>${esc(value)}</strong><span>${esc(label)}</span><small>${esc(sub)}</small></div>`; }
function opHero(kind,title,sub,cls='',extraAcoes='') { return `<section class="op-hero"><div>${opPill(kind,cls)}<h2>${esc(title)}</h2><p>${esc(sub)}</p></div><div class="op-actions">${extraAcoes}<button type="button" class="op-btn" data-op-print>Imprimir/PDF</button><button type="button" class="op-btn" data-op-clear>Limpar filtros</button></div></section>`; }
function opTable(rows, headers, body) { return `<div class="op-table-wrap"><table class="op-tbl"><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(body).join('') : `<tr><td colspan="${headers.length}"><div class="op-empty">Nenhum registro encontrado.</div></td></tr>`}</tbody></table></div>`; }
function opGoCaso(caso) { casoSelecionado = caso || casoSelecionado; if (typeof renderizarFluxograma === 'function') renderizarFluxograma(); const nav = document.querySelector('.nav-item[data-panel="fluxograma"]'); if (nav) activatePanel('fluxograma', nav); }
function opOptions(vals, selected, all='Todos') { return [`<option value="todos">${all}</option>`, ...Array.from(new Set(vals.filter(Boolean))).sort(compararCaso).map(v=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(v)}</option>`)].join(''); }

// Status do caso, pela mesma regra de Processos e do Fluxograma: vale o status
// informado no caso (Em andamento, Julgado, Em fase de recurso, Finalizado).
// A Decisão de Indeferimento finalizada encerra o caso; sem status informado,
// o caso só é "Finalizado" quando todas as etapas estão finalizadas.
const OP_STATUS_CASO = ['Em andamento', 'Julgado', 'Em fase de recurso', 'Finalizado'];
function opStatusCaso(rows) {
  const lista = rows || [];
  if (!lista.length) return 'Em andamento';
  if (casoIndeferido(lista)) return 'Finalizado';
  const informado = normStatus(lista.find((row) => row.statusCaso)?.statusCaso || '');
  if (informado === 'julgado') return 'Julgado';
  if (informado === 'em-fase-de-recurso') return 'Em fase de recurso';
  if (informado && !informado.includes('finalizado')) return 'Em andamento';
  return lista.every(isFinalizada) ? 'Finalizado' : 'Em andamento';
}
function caseSummaries() { return Array.from(opGroupsByCase().entries()).map(([caso, rows]) => { const atual = opAtual(rows); const abertas = rows.filter(r=>!isFinalizada(r)); const vencidas = abertas.filter(r=>opDias(r.prazoFinal) !== null && opDias(r.prazoFinal) < 0); return { caso, rows, atual, clube:opMost(rows,'clube','Sem clube'), serie:opMost(rows,'serie','—'), origem:opMost(rows,'origem','Sem origem'), status:opStatusCaso(rows), pendencia:opResp(atual), prazo:atual.prazoFinal || '', dias:opDias(atual.prazoFinal), vencidas:vencidas.length, sancao:rows.filter(r=>r.sancao).slice(-1)[0]?.sancao || '', ultimo:opUltimo(rows) }; }); }

// Rótulo rico do caso no seletor do Dossiê: nº · clube · origem · status/prazo.
function dossieCasoLabel(c) {
  const partes = [opCasoTitulo(c.caso)];
  if (c.clube && c.clube !== 'Sem clube') partes.push(c.clube);
  if (c.origem && c.origem !== 'Sem origem') partes.push(c.origem);
  const cauda = c.prazo ? `${c.status} · vence ${c.prazo}` : c.status;
  if (cauda) partes.push(cauda);
  return partes.join(' · ');
}

// Caso mostrado no Dossiê. "Todos os casos" é escolha explícita e fica; sem
// escolha (painel recém-aberto, troca de clube, filtros limpos) ou com um caso
// que não é do clube, vale o primeiro caso do clube.
function dossieCasoEfetivo(escolhido, casosDoClube) {
  const lista = casosDoClube || [];
  if (escolhido === 'todos') return 'todos';
  if (lista.some((c) => c.caso === escolhido)) return escolhido;
  return lista[0]?.caso || 'todos';
}

// Próximo prazo do recorte: o mais próximo entre os próximos prazos dos casos
// mostrados, pela regra única (`situacoes` vem de pendSituacoes).
function dossieProximoPrazo(casos, situacoes) {
  const prazos = (casos || []).map((c) => ((situacoes && situacoes.get(String(c.caso))) || {}).proximoPrazo).filter(Boolean).sort();
  return prazos.length ? pendBr(prazos[0]) : '';
}

// Célula "Com quem está" de um caso: a etiqueta do dono e o que está pendente
// (omitido quando é a própria etapa atual, que já tem coluna).
function dossieComQuemHtml(s, etapaAtual) {
  if (!s) return '<span class="op-muted">—</span>';
  const outros = s.outros.length ? ` <small class="op-oque-lado" title="Também há pendência com ${esc(s.outros.join(', '))}">+ ${esc(s.outros.join(', '))}</small>` : '';
  const oQue = s.rotulo && s.rotulo !== s.com && s.rotulo !== etapaAtual && s.com !== PEND_ENCERRADO ? `<small class="op-oque">${esc(s.rotulo)}</small>` : '';
  return `${opPill(s.com, pendDonoCor(s.com))}${outros}${oQue}${s.aviso ? `<small class="op-oque op-aviso">${esc(s.aviso)}</small>` : ''}`;
}

function dossieTarefasDoClube() {
  const tarefas = Array.isArray(dadosTarefas) ? dadosTarefas : [];
  return tarefas.filter((t) => opVal(t.clube, 'Sem clube') === opState.dossieClube
    && (opState.dossieCaso === 'todos' || String(t.numero_caso) === String(opState.dossieCaso)));
}

// Linha do tempo consolidada: etapas e tarefas tratadas como o mesmo tipo de evento.
// Converte qualquer data para o formato BR antes de calcular o "ms", para que o
// mesmo dia do calendário produza o mesmo instante (evita divergência de fuso
// entre datas de etapa em dd/mm/aaaa e datas de tarefa em ISO).
function eventoTimelineMs(v) { return opMs((typeof isoToBrDate === 'function' ? isoToBrDate(v) : '') || v); }
function eventoTimelineData(v) { return ((typeof isoToBrDate === 'function' ? isoToBrDate(v) : '') || v) || 'Sem data'; }

function eventosLinhaTempo(clubRows) {
  const eventos = [];
  // Mapa etapa_banco_id -> {ordem, banco} para agrupar cada tarefa sob a sua etapa-pai
  // (mesma lógica do histórico, que ordena por etapa e depois etapa-antes-da-tarefa).
  const etapaPorId = new Map();
  clubRows.forEach((r) => { if (r.etapa_banco_id != null) etapaPorId.set(String(r.etapa_banco_id), { ordem: Number(r.ordem) || 0, banco: Number(r.etapa_banco_id) || 0 }); });

  clubRows.forEach((r) => {
    const data = r.dataEnvio || r.dataEtapa || r.dataEntrega || r.dataDecisao || '';
    eventos.push({
      ms: eventoTimelineMs(data),
      tipo: 'etapa',
      ordemEtapa: Number(r.ordem) || 0,
      bancoEtapa: Number(r.etapa_banco_id) || 0,
      tarefaId: 0,
      data: eventoTimelineData(data),
      titulo: opVal(r.etapa),
      caso: opCaso(r),
      doc: (r.doc && /^https?:\/\//i.test(r.doc)) ? r.doc : '',
      docLabel: 'doc',
    });
  });
  dossieTarefasDoClube().forEach((t) => {
    const iso = t.data_inicial || t.data_final || '';
    const pai = etapaPorId.get(String(t.etapa_id)) || { ordem: Number.MAX_SAFE_INTEGER, banco: 0 };
    eventos.push({
      ms: eventoTimelineMs(iso),
      tipo: 'tarefa',
      ordemEtapa: pai.ordem,
      bancoEtapa: pai.banco,
      tarefaId: Number(t.id) || 0,
      data: eventoTimelineData(iso),
      titulo: opVal(t.observacao, opVal(t.responsavel, 'Tarefa')),
      caso: String(t.numero_caso || ''),
      doc: t.anexo_url || '',
      docLabel: 'anexo',
    });
  });
  // Mesma ordenação do "Histórico do caso selecionado":
  //  1) data crescente; 2) empatando a data, agrupa pela etapa-pai (ordem, depois id);
  //  3) no mesmo grupo, a etapa vem antes das suas tarefas; 4) tarefas por id.
  eventos.sort((a, b) => {
    if (a.ms !== b.ms) return a.ms - b.ms;
    if (a.bancoEtapa !== b.bancoEtapa) return (a.ordemEtapa - b.ordemEtapa) || (a.bancoEtapa - b.bancoEtapa);
    if (a.tipo !== b.tipo) return a.tipo === 'etapa' ? -1 : 1;
    return a.tarefaId - b.tarefaId;
  });
  return eventos.slice(-12);
}

// Dossiê: pendências do clube, pela definição única (js/pendencias-nucleo.js).
// Da mais urgente para a menos: vencidas, depois por prazo, sem prazo no fim.
function dossieOrdenaPendencia(a, b) { const da = a.dias === null ? Number.MAX_SAFE_INTEGER : a.dias; const db = b.dias === null ? Number.MAX_SAFE_INTEGER : b.dias; return (da - db) || compararCaso(String(a.caso), String(b.caso)); }
function dossiePrazoTxt(p) { if (p.dias === null) return 'Sem prazo'; if (p.dias < 0) return `${Math.abs(p.dias)}d em atraso`; if (p.dias === 0) return 'Vence hoje'; return `Faltam ${p.dias}d`; }
function dossiePendenciaHtml(p) {
  const etapa = p.tipo === 'Tarefa' ? opVal((p.tarefa && p.tarefa.nome_etapa) || (p.row && p.row.etapa)) : opVal(p.row && p.row.etapa);
  return `<div class="op-item" data-caso="${esc(p.caso)}"><h4>${p.tipo === 'Tarefa' ? 'Tarefa · ' : ''}${esc(etapa)}</h4><p>${esc(opCasoTitulo(p.caso))} · ${esc(p.com)}${p.responsavel && p.responsavel !== p.com ? ` · ${esc(p.responsavel)}` : ''} · ${esc(dossiePrazoTxt(p))}</p></div>`;
}

async function renderDossie() { await opLoad(); if (typeof garantirDadosTarefasCarregados === 'function') await garantirDadosTarefasCarregados(); const rows = opRows(); const clubes = Array.from(new Set(rows.map(r=>opVal(r.clube,'Sem clube')))).sort(compararCaso); if (!opState.dossieClube) opState.dossieClube = clubes[0] || 'Sem clube'; const casosDoClube = caseSummaries().filter(c=>c.clube===opState.dossieClube); opState.dossieCaso = dossieCasoEfetivo(opState.dossieCaso, casosDoClube); const clubRows = rows.filter(r=>opVal(r.clube,'Sem clube')===opState.dossieClube && (opState.dossieCaso==='todos'||opCaso(r)===opState.dossieCaso)); const casos = casosDoClube.filter(c=>opState.dossieCaso==='todos'||c.caso===opState.dossieCaso); const abertas = casos.filter(c=>c.status!=='Finalizado'); const porStatus = (st) => casos.filter(c=>c.status===st).length; const situacao = OP_STATUS_CASO.filter(porStatus).map(st=>casos.length===1?st:`${porStatus(st)} ${st.toLowerCase()}`).join(' · ') || 'Sem casos'; const todasPend = pendencias(); const situacoes = pendSituacoes({ itens: todasPend }); const sitDe = (c) => situacoes.get(String(c.caso)) || null; const idsCasos = new Set(casos.map(c=>String(c.caso))); const pendDossie = todasPend.filter(p=>idsCasos.has(String(p.caso))).sort(dossieOrdenaPendencia); const resumoPend = pendenciasResumo(pendDossie); const pendClube = resumoPend.clube.pendencias; const pendAnresf = resumoPend.anresf.pendencias; /* prazo crítico: pendência vencida ou que vence em até 7 dias */ const criticas = pendDossie.filter(p=>p.dias!==null && p.dias<=7); const prazoCrit = new Set(criticas.map(p=>String(p.caso))).size; const emCasos = (n)=>`em ${n} ${n===1?'caso':'casos'}`; const sancoes = clubRows.filter(r=>r.sancao).length; const eventos = eventosLinhaTempo(clubRows); document.querySelector('#dossie').innerHTML = `<div class="op-layout">${opHero('Dossiê clube','Dossiê do Clube','Casos, prazos, sanções, documentos e pendências do clube selecionado.','blue')}<div class="op-filter-grid"><label class="op-field wide"><span class="op-label">Clube</span><select id="dossie-clube">${clubes.map(c=>`<option ${c===opState.dossieClube?'selected':''}>${esc(c)}</option>`).join('')}</select></label><label class="op-field wide"><span class="op-label">Caso</span><select id="dossie-caso"><option value="todos" ${opState.dossieCaso==='todos'?'selected':''}>Todos os casos</option>${casosDoClube.map(c=>`<option value="${esc(c.caso)}" ${c.caso===opState.dossieCaso?'selected':''}>${esc(dossieCasoLabel({ ...c, prazo: sitDe(c) && sitDe(c).com !== PEND_ENCERRADO ? pendBr(sitDe(c).proximoPrazo) : '' }))}</option>`).join('')}</select></label></div>${pendFaixaTotaisHtml(pendDossie,{titulo:`Pendências de ${opState.dossieClube}${opState.dossieCaso==='todos'?'':` · ${opCasoTitulo(opState.dossieCaso)}`}`,equipe:todasPend})}<div class="op-kpis">${opKpi('Total de casos',casos.length)}${opKpi('Em andamento',porStatus('Em andamento'),'blue')}${opKpi('Julgados',porStatus('Julgado'),'purple')}${opKpi('Em fase de recurso',porStatus('Em fase de recurso'),'orange')}${opKpi('Finalizados',porStatus('Finalizado'),'green')}${opKpi('Prazo crítico',prazoCrit,'red',`${prazoCrit===1?'caso':'casos'} · ${criticas.length} ${criticas.length===1?'pendência':'pendências'}`)}${opKpi('Com sanção',sancoes,'orange')}${opKpi('Pend. clube',pendClube,'orange',emCasos(resumoPend.clube.casos))}${opKpi('Pend. ANRESF',pendAnresf,'purple',emCasos(resumoPend.anresf.casos))}</div><div class="op-grid"><section class="op-card"><div class="op-card-head"><div><h3>Resumo regulatório</h3><p class="op-muted">Situação geral do clube</p></div></div><div class="op-card-body op-list"><div class="op-item"><div class="op-meta"><div><span>Série</span><strong>${esc(opMost(clubRows,'serie','—'))}</strong></div><div><span>Processos</span><strong>${casos.length}</strong></div><div><span>Situação</span><strong>${esc(situacao)}</strong></div><div><span>Última movimentação</span><strong>${esc(opUltimo(clubRows).dataEntrega||opUltimo(clubRows).dataEnvio||opUltimo(clubRows).dataDecisao||'Não informado')}</strong></div><div><span>Próximo prazo</span><strong>${esc(dossieProximoPrazo(casos, situacoes)||'Sem prazo em aberto')}</strong></div><div><span>Sanção relevante</span><strong>${esc(clubRows.filter(r=>r.sancao).slice(-1)[0]?.sancao||'Não informado')}</strong></div></div></div></div></section><section class="op-card"><div class="op-card-head"><div><h3>Linha do tempo consolidada</h3><p class="op-muted">Etapas e tarefas do clube</p></div></div><div class="op-card-body op-timeline">${eventos.length?eventos.map(ev=>`<div class="op-time"><b>${esc(ev.data)}</b><span>${esc(ev.titulo)} · ${esc(opCasoTitulo(ev.caso))}</span>${ev.doc?`<a class="op-time-doc" href="${esc(ev.doc)}" target="_blank" rel="noopener" title="Abrir ${esc(ev.docLabel)}">${esc(ev.docLabel)}</a>`:''}</div>`).join(''):'<div class="op-empty">Sem eventos identificados.</div>'}</div></section></div>${typeof resumoBlocosDossie === 'function' ? resumoBlocosDossie(opState.dossieClube, opState.dossieCaso) : ''}${opTable(casos,['ID','Caso','Origem','Status do caso','Etapa atual','Com quem está','Próximo prazo','Envio','Documento','Sanção'],c=>`<tr data-caso="${esc(c.caso)}"><td>${esc(documento(c.atual))}</td><td>${esc(opCasoTitulo(c.caso))}</td><td>${esc(c.origem)}</td><td>${opStatusPill(c.status)}</td><td>${esc(opVal(c.atual.etapa))}</td><td>${dossieComQuemHtml(sitDe(c), c.atual.etapa)}</td><td>${esc(sitDe(c) && sitDe(c).proximoPrazo ? pendPrazoTexto(sitDe(c)) : '—')}</td><td>${esc(opVal(c.atual.enviadaEm || c.atual.dataEntrega))}</td><td>${opDoc(c.atual)}</td><td>${esc(opVal(c.sancao))}</td></tr>`)}<section class="op-card"><div class="op-card-head"><div><h3>Pendências <span class="op-muted">${esc(pendTextoTotal(resumoPend))}</span></h3><p class="op-muted">Etapas pendentes e tarefas abertas, da mais urgente para a menos. Etapas futuras não entram.</p></div></div><div class="op-card-body op-list">${pendDossie.slice(0,8).map(dossiePendenciaHtml).join('')||'<div class="op-empty">Sem pendências abertas.</div>'}${pendDossie.length>8?`<p class="op-muted">e mais ${pendDossie.length-8}. Abra o caso para ver todas.</p>`:''}</div></section></div>`; bindOps(); }

function serieSancao(nomeEtapa) { const n = normStatus(nomeEtapa); if (n.includes('pss')) return 'PSS'; if (n.includes('pso')) return 'PSO'; return null; }
function ehAutoInfracao(nomeEtapa) { return normStatus(nomeEtapa).includes('auto-de-infracao') || normStatus(nomeEtapa).includes('auto-infracao'); }
// Decisão sancionadora (o par do Auto de Infração): a etapa de "Acórdão" —
// inclusive o "Acórdão Decisão da Presidência". Ficam de fora:
//   * qualquer "Despacho" (do Relator, de Distribuição, "Decisão Presidência -
//     Despacho");
//   * a "Decisão da Presidência" meramente administrativa — a que só reclassifica
//     o processo (PSS <-> PSO) ou o encerra, sem decidir sanção. Ela não é o
//     desfecho do processo: o caso segue para o Acórdão da Turma.
// Uma decisão da Presidência que TRAZ sanção continua contando como decisão
// sancionadora, mesmo sem "Acórdão" no nome.
function ehAcordao(nomeEtapa, sancao) {
  const n = normStatus(nomeEtapa);
  if (n.includes('despacho')) return false;
  if (n.includes('acordao')) return true;
  if (n.includes('plenario')) return true; // decisão do rito recursal
  if (ehIndeferimento(nomeEtapa)) return true; // encerra o caso como arquivado
  if (ehReconsideracao(nomeEtapa)) return true; // sessão da turma que reconsidera o acórdão
  return n.includes('decisao-da-presidencia') && !!String(sancao || '').trim();
}

// "Pedido de Reconsideração": a turma reconsidera o acórdão. É uma decisão:
// enquanto estiver pendente vale o acórdão; finalizada, a sanção dela passa a
// ser a do processo.
function ehReconsideracao(nomeEtapa) { return normStatus(nomeEtapa).includes('reconsidera'); }

// "Decisão de Indeferimento": quando finalizada, encerra o caso e o desfecho é
// "Arquivado", mesmo que ninguém tenha escrito a sanção na etapa.
function ehIndeferimento(nomeEtapa) { return normStatus(nomeEtapa).includes('indeferimento'); }
function sancaoDaDecisao(row) {
  const texto = String(row?.sancao || '').trim();
  if (texto) return texto;
  return ehIndeferimento(row?.etapa) ? 'Arquivado' : '';
}
// O caso está encerrado por indeferimento? (etapa de indeferimento finalizada)
function casoIndeferido(rows) { return (rows || []).some((r) => ehIndeferimento(r.etapa) && isFinalizada(r)); }
// Indeferimento dado em outra etapa de decisão: às vezes a denúncia é
// indeferida numa "Decisão da Presidência" (ou num acórdão), e o que diz isso
// é a SANÇÃO da etapa, escrita como "Indeferido". Vale quando a etapa está
// finalizada e o texto da sanção é só indeferimento. Não vale para o rito
// recursal nem para pedido de reconsideração, em que "indeferido" é o pedido,
// não o caso.
function ehDecisaoQueIndefere(row) {
  if (!row || !isFinalizada(row) || ehIndeferimento(row.etapa)) return false;
  if (ehEtapaRecursal(row.etapa) || ehReconsideracao(row.etapa) || !ehAcordao(row.etapa, row.sancao)) return false;
  const partes = String(row.sancao || '').split('+').map((p) => normStatus(p)).filter(Boolean);
  return partes.length > 0 && partes.every((p) => p.startsWith('indeferi'));
}
function casoIndeferidoPorDecisao(rows) { return (rows || []).some(ehDecisaoQueIndefere); }

// Rito recursal: Admissão de Recurso → Parecer Técnico Recursal → Despacho de
// Distribuição Recursal → Despacho do Relator Recursal → Plenário. Qualquer
// etapa com "recurs" no nome (ou o Plenário) é dele. "Pedido de
// Reconsideração" não é.
function ehEtapaRecursal(nomeEtapa) {
  const n = normStatus(nomeEtapa);
  return n.includes('recurs') || n.includes('plenario');
}
function ehAdmissaoRecurso(nomeEtapa) { const n = normStatus(nomeEtapa); return n.includes('admiss') && n.includes('recurs'); }
function ehPlenario(nomeEtapa) { return normStatus(nomeEtapa).includes('plenario'); }

// ---- nome do relator padronizado + turma por relator ----
// "Jose Fausto" e "José Fausto" são a mesma pessoa: a grafia que mais aparece
// nos despachos vale para todos. E a turma de um relator é a turma que mais
// aparece nos acórdãos dos casos que ele relatou (usada quando o acórdão do
// processo não traz turma). Calculado uma vez por carga de dados.
let sancRelatorCache = { fonte: null, nomes: new Map(), turmas: new Map() };
function sancChaveNome(nome) { return normStatus(nome); }
function sancIndiceRelatores(rows) {
  if (sancRelatorCache.fonte === rows) return sancRelatorCache;
  const grafias = new Map(); // chave -> Map<grafia, n>
  const turmasPorRelator = new Map(); // chave -> Map<turma, n>
  const relatorPorCaso = new Map();
  (rows || []).forEach((r) => {
    if (!ehDespachoRelator(r.etapa) || !(r.responsavel || '').trim()) return;
    const nome = String(r.responsavel).trim();
    const k = sancChaveNome(nome);
    if (!grafias.has(k)) grafias.set(k, new Map());
    grafias.get(k).set(nome, (grafias.get(k).get(nome) || 0) + 1);
    relatorPorCaso.set(`${opCaso(r)}|${ehEtapaRecursal(r.etapa) ? 'r' : 'o'}`, k);
  });
  (rows || []).forEach((r) => {
    if (!ehAcordao(r.etapa, r.sancao) || !(r.turma || '').trim()) return;
    const k = relatorPorCaso.get(`${opCaso(r)}|${ehEtapaRecursal(r.etapa) ? 'r' : 'o'}`);
    if (!k) return;
    if (!turmasPorRelator.has(k)) turmasPorRelator.set(k, new Map());
    const t = String(r.turma).trim();
    turmasPorRelator.get(k).set(t, (turmasPorRelator.get(k).get(t) || 0) + 1);
  });
  // Empate entre grafias: fica a mais "caprichada" (com acentos/maiúsculas).
  const capricho = (t) => Array.from(String(t)).filter((ch) => ch !== ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()).length;
  const maisUsado = (m) => Array.from(m.entries()).sort((a, b) => (b[1] - a[1]) || (capricho(b[0]) - capricho(a[0])) || a[0].localeCompare(b[0], 'pt-BR'))[0][0];
  const nomes = new Map(Array.from(grafias.entries()).map(([k, m]) => [k, maisUsado(m)]));
  const turmas = new Map(Array.from(turmasPorRelator.entries()).map(([k, m]) => [k, maisUsado(m)]));
  sancRelatorCache = { fonte: rows, nomes, turmas };
  return sancRelatorCache;
}
function sancNomeRelator(nome, rows = (typeof dadosFluxograma !== 'undefined' ? dadosFluxograma : [])) {
  const n = String(nome || '').trim();
  if (!n) return '';
  return sancIndiceRelatores(rows).nomes.get(sancChaveNome(n)) || n;
}
function sancTurmaDoRelator(nome, rows = (typeof dadosFluxograma !== 'undefined' ? dadosFluxograma : [])) {
  const n = String(nome || '').trim();
  if (!n) return '';
  return sancIndiceRelatores(rows).turmas.get(sancChaveNome(n)) || '';
}

// Reclassificação de processo: quando a Presidência converte um PSS em PSO (ou
// o contrário), o Auto de Infração continua com o nome antigo e o Acórdão final
// chega com o novo. Como o balde é montado pelo sufixo do nome da etapa, os dois
// caem em baldes diferentes e o caso apareceria duas vezes nas Sanções: um
// processo só com auto (preso em "Aguardando julgamento") e outro só com
// acórdão. Sobrando exatamente um balde só-auto e um só-acórdão, eles são o
// mesmo processo: junta os dois no balde do acórdão, porque o desfecho é que
// vale, e guarda o processo de origem para o rótulo ("PSS → PSO").
function reconciliarReclassificacao(buckets) {
  const soAuto = [];
  const soAcordao = [];
  buckets.forEach((b, processo) => {
    if (b.autos.length && !b.acordaos.length) soAuto.push(processo);
    else if (!b.autos.length && b.acordaos.length) soAcordao.push(processo);
  });
  // Só é reclassificação no caso 1-para-1; com mais baldes órfãos o pareamento
  // seria adivinhação, então cada um segue como está.
  if (soAuto.length !== 1 || soAcordao.length !== 1) return;

  const origem = soAuto[0];
  const destino = soAcordao[0];
  buckets.get(destino).autos = buckets.get(origem).autos;
  buckets.get(destino).processoOrigem = origem;
  buckets.delete(origem);
}

// Um "processo sancionador" = o par Auto de Infração + Acórdão/Decisão de um
// caso, por processo (PSS/PSO). A SANÇÃO só é considerada APLICADA quando a
// etapa de acórdão/decisão está FINALIZADA. Enquanto não estiver, fica como
// "prevista" e o card recebe um flag de alerta.
function processosSancionadoresDoCaso(c) {
  const buckets = new Map();
  // O Plenário (rito recursal) não traz PSS/PSO no nome: entra no processo do
  // caso (o primeiro PSS/PSO que aparece nas etapas).
  const processoDoCaso = julgProcessoCaso(c.rows);
  c.rows.forEach((row) => {
    const auto = ehAutoInfracao(row.etapa);
    const acordao = !auto && ehAcordao(row.etapa, row.sancao);
    if (!auto && !acordao) return;
    const processo = serieSancao(row.etapa) || ((ehEtapaRecursal(row.etapa) || ehIndeferimento(row.etapa) || ehReconsideracao(row.etapa)) && processoDoCaso) || 'Sem PSS/PSO';
    if (!buckets.has(processo)) buckets.set(processo, { autos: [], acordaos: [] });
    (auto ? buckets.get(processo).autos : buckets.get(processo).acordaos).push(row);
  });

  reconciliarReclassificacao(buckets);

  const temRecurso = c.rows.some((r) => ehEtapaRecursal(r.etapa));
  // Ordens de Cumprimento do caso: o que foi aplicado ao clube pelo
  // descumprimento (multa, transferban, dedução de pontos, exclusão do PARF-B;
  // ver js/arrecadacao.js). Também são sanções, e entram no processo que tem
  // o acórdão mais recente do caso.
  const ordens = typeof arrDaLinha === 'function' ? c.rows.filter((r) => arrTipoEtapa(r.etapa) === 'cumprimento').map((r) => ({ row: r, dado: arrDaLinha(r) })).filter((o) => o.dado) : [];
  const dataAcordao = (b) => Math.max(0, ...b.acordaos.map((r) => opMs(r.dataEnvio || r.dataEtapa)));
  const ultimoProcesso = Array.from(buckets.entries()).sort((a, b) => dataAcordao(a[1]) - dataAcordao(b[1])).map(([k]) => k).pop();
  return Array.from(buckets.entries()).map(([processo, bucket]) => {
    const autoInfracao = [...bucket.autos].sort((a, b) => opMs(a.dataEnvio || a.dataEtapa) - opMs(b.dataEnvio || b.dataEtapa))[0];
    const acordaosDesc = [...bucket.acordaos].sort((a, b) => opMs(b.dataEnvio || b.dataEtapa) - opMs(a.dataEnvio || a.dataEtapa));
    const maisRecente = acordaosDesc[0];
    const ultimoFinalizado = acordaosDesc.find(isFinalizada);
    // Rito recursal: enquanto o Plenário (ou outro acórdão posterior) não for
    // finalizado, vale a decisão já finalizada — a sanção aplicada fica de pé
    // e o processo é marcado como "recurso em julgamento". Quando o Plenário
    // finaliza, ele passa a ser a decisão (e a sanção) do processo.
    // O mesmo vale para o Pedido de Reconsideração pendente.
    const recursoEmJulgamento = !!(maisRecente && ultimoFinalizado && maisRecente !== ultimoFinalizado && !isFinalizada(maisRecente));
    const acordao = recursoEmJulgamento ? ultimoFinalizado : maisRecente;
    const acordaoPendenteRecurso = recursoEmJulgamento ? maisRecente : null;
    const reconsideracaoEmJulgamento = recursoEmJulgamento && ehReconsideracao(maisRecente.etapa);
    const temReconsideracao = c.rows.some((r) => ehReconsideracao(r.etapa));
    const referencia = acordao || autoInfracao;
    const decisaoFinalizada = acordao ? isFinalizada(acordao) : false;
    const decisaoPendente = !!acordao && !decisaoFinalizada;
    const sancaoProposta = autoInfracao?.sancao || '';
    // Aplicada só quando o acórdão/decisão está finalizado E traz uma sanção.
    const sancaoAplicada = (acordao && decisaoFinalizada) ? sancaoDaDecisao(acordao) : '';
    // Prevista: proposta no auto, ou a que consta no acórdão ainda não finalizado.
    const sancaoPrevista = sancaoProposta || (decisaoPendente ? sancaoDaDecisao(acordao) : '');

    let situacao;
    let situacaoLabel;
    // Decisão finalizada cujo texto de sanção é só arquivamento/"Sem sanção"
    // cai em "Decidido sem sanção", não em "Sanção aplicada".
    if (sancPartesEfetivas(sancaoAplicada).length) { situacao = 'aplicada'; situacaoLabel = 'Sanção aplicada'; }
    else if (decisaoPendente) { situacao = 'aguardando-decisao'; situacaoLabel = 'Aguardando decisão'; }
    else if (acordao && decisaoFinalizada) { situacao = 'sem-sancao-final'; situacaoLabel = 'Decidido sem sanção'; }
    else if (autoInfracao) { situacao = 'aguardando-julgamento'; situacaoLabel = 'Aguardando julgamento'; }
    else { situacao = 'sem-sancao'; situacaoLabel = 'Sem sanção'; }

    // Relator do caso = responsável da etapa "Despacho do Relator" (do rito
    // original; o relator do recurso fica em relatorRecurso). Grafia padronizada.
    const despachos = c.rows.filter((r) => ehDespachoRelator(r.etapa) && !ehEtapaRecursal(r.etapa));
    const despachosRec = c.rows.filter((r) => ehDespachoRelator(r.etapa) && ehEtapaRecursal(r.etapa));
    const relatorBruto = (despachos.find((r) => (r.responsavel || '').trim()) || despachos[0])?.responsavel || '';
    const relator = sancNomeRelator(relatorBruto);
    const relatorRecurso = sancNomeRelator((despachosRec.find((r) => (r.responsavel || '').trim()) || {}).responsavel || '');
    return {
      caso: c.caso, clube: c.clube, origem: c.origem, serie: c.serie, processo, relator, relatorRecurso,
      processoOrigem: bucket.processoOrigem || '',
      processoLabel: bucket.processoOrigem ? `${bucket.processoOrigem} → ${processo}` : processo,
      autoInfracao, acordao, referencia, decisaoFinalizada, decisaoPendente,
      acordaoPendenteRecurso, recursoEmJulgamento, reconsideracaoEmJulgamento, temReconsideracao,
      sancaoProposta, sancaoAplicada, sancaoPrevista,
      // `ordens`: as Ordens de Cumprimento com algo aplicado; `cumprimentoTexto`:
      // as medidas por extenso ("Multa de R$ 50.000,00", "Transferban"...).
      ordens: processo === ultimoProcesso ? ordens : [],
      cumprimentoTexto: processo === ultimoProcesso ? ordens.flatMap((o) => arrMedidas(o.dado)) : [],
      situacao, situacaoLabel,
      recurso: temRecurso || temReconsideracao || /recurso/i.test([autoInfracao?.etapa, autoInfracao?.objeto, acordao?.etapa, acordao?.objeto].join(' ')),
      recursoLabel: reconsideracaoEmJulgamento ? 'Reconsideração em julgamento' : recursoEmJulgamento ? 'Em julgamento' : (temRecurso ? 'Sim' : temReconsideracao ? 'Reconsideração' : ''),
    };
  });
}

// Rótulo da Turma julgadora; acórdãos da Presidência caem em "Presidência".
function sancTurmaLabel(p) {
  const t = p.referencia?.turma;
  if (t) return t;
  const nome = normStatus(p.acordao?.etapa || p.referencia?.etapa || '');
  if (nome.includes('presidencia') || nome.includes('indeferimento')) return 'Presidência';
  if (nome.includes('plenario')) return 'Plenário';
  // Acórdão sem turma: a turma em que o relator costuma julgar. Sem relator,
  // não há como saber.
  const doRelator = p.relator ? sancTurmaDoRelator(p.relator) : '';
  return doRelator || 'Sem turma';
}

// Uma sanção com "+" significa VÁRIAS sanções (ex.: "Advertência + Multa
// prospectiva" = duas sanções). Divide o texto em partes individuais.
function sancPartes(texto) {
  return String(texto || '').split('+').map((s) => s.trim()).filter(Boolean);
}
// Nem todo texto no campo Sanção é sanção: o arquivamento e o "Sem sanção" são
// DESFECHOS SEM SANÇÃO — a Turma decidiu e não puniu. Tratá-los como sanção
// inflava "Sanção aplicada" e esvaziava "Decidido sem sanção".
function ehSancaoEfetiva(parte) {
  const n = normStatus(parte);
  if (!n) return false;
  if (n.includes('arquiv')) return false;        // Arquivado, Arquivamento, Arquivamento do processo
  if (n.startsWith('sem-sancao')) return false;  // Sem sanção, Sem sanções
  if (n.startsWith('indeferi')) return false;    // Indeferido, Indeferida, Indeferimento
  return true;
}
// Partes do texto de sanção que são sanção de fato. Num texto misto
// ("Advertência + Arquivamento parcial") sobra só o que pune.
function sancPartesEfetivas(texto) { return sancPartes(texto).filter(ehSancaoEfetiva); }
// Lista de sanções APLICADAS de um processo (já dividida pelo "+").
// Tipos de sanção aplicados pelas Ordens de Cumprimento do processo ("Multa",
// "Transferban", "Dedução de pontos", "Exclusão do PARF-B"), sem repetição.
// `aceita(row)` restringe as ordens (ex.: só as de um período).
function sancTiposDasOrdens(p, aceita) {
  if (typeof arrTiposAplicados !== 'function') return [];
  return Array.from(new Set((p.ordens || []).filter((o) => !aceita || aceita(o.row)).flatMap((o) => arrTiposAplicados(o.dado))));
}
// Junta as sanções do acórdão com as das ordens. O mesmo nome no acórdão e na
// ordem (ex.: "Transferban" nos dois) conta uma vez só por processo.
function sancJuntarComOrdens(doAcordao, dasOrdens) {
  const nomes = new Set(doAcordao.map((x) => normStatus(x)));
  return doAcordao.concat(dasOrdens.filter((x) => !nomes.has(normStatus(x))));
}
function sancListaAplicadas(p) {
  return sancJuntarComOrdens(p.situacao === 'aplicada' ? sancPartesEfetivas(p.sancaoAplicada) : [], sancTiposDasOrdens(p));
}
// Contagem de sanções aplicadas por tipo (cada parte do "+" conta separada).
function sancContagemAplicadas(rows) {
  const m = new Map();
  rows.forEach((p) => sancListaAplicadas(p).forEach((s) => m.set(s, (m.get(s) || 0) + 1)));
  return Array.from(m.entries()).sort((a, b) => (b[1] - a[1]) || compararCaso(a[0], b[0]));
}

function sancBar(dim, label, value, max, cor, val) {
  // Largura mínima só para valores positivos: zero fica sem preenchimento.
  const w = value > 0 && max > 0 ? Math.max(6, Math.round((value / max) * 100)) : 0;
  const recVal = val === undefined ? label : val; // valor usado no recorte (pode diferir do rótulo)
  const r = opState.sancoesRecorte;
  const ativo = (r && r.dim === dim && r.val === recVal) ? ' ativo' : '';
  return `<button type="button" class="sanc-bar${ativo}" data-sanc-dim="${esc(dim)}" data-sanc-val="${esc(recVal)}" title="${esc(label)}: ${value}">
    <span class="sanc-bar-label">${esc(label)}</span>
    <span class="sanc-bar-track"><span class="sanc-bar-fill ${cor}" style="width:${w}%"></span></span>
    <span class="sanc-bar-num">${value}</span>
  </button>`;
}

// Célula "Sanção" da tabela: sanções aplicadas viram pílulas verdes (uma por
// parte do "+"); se ainda não aplicada, mostra a prevista.
function sancSancaoCelula(p) {
  // O que a Ordem de Cumprimento aplicou vem abaixo, em vermelho.
  const ordem = (p.cumprimentoTexto || []).length ? `<div class="sanc-ordem"><small class="op-muted">Ordem de cumprimento</small> ${p.cumprimentoTexto.map((x) => opPill(x, 'red')).join(' ')}</div>` : '';
  return `${sancSancaoDecisaoCelula(p)}${ordem}`;
}
function sancSancaoDecisaoCelula(p) {
  if (p.situacao === 'aplicada') {
    const partes = sancPartesEfetivas(p.sancaoAplicada);
    return partes.length ? partes.map((s) => opPill(s, 'green')).join(' ') : '—';
  }
  // Já decidido sem sanção: mostra o desfecho (ex.: "Arquivado"), não a
  // sanção que o Auto de Infração propunha — ela não vingou.
  if (p.situacao === 'sem-sancao-final') {
    return `${opPill(String(p.sancaoAplicada || '').trim() || 'Sem sanção', 'neutral')} <small class="op-muted">decidido</small>`;
  }
  if (p.sancaoPrevista) return `${opPill(p.sancaoPrevista, 'gold')} <small class="op-muted">prevista</small>`;
  return '—';
}

// A página Casos › Sanções fica em js/panels/sancoes.js (renderSancoesPagina).
// As funções acima continuam servindo ao Panorama, ao Processos, ao Resumo do
// caso e aos Julgamentos.
// Ela carrega depois deste arquivo; ao abrir o sistema já nesta página, ela
// mesma se desenha quando carrega.
async function renderSancoes() { return typeof renderSancoesPagina === 'function' ? renderSancoesPagina() : undefined; }

function sancTextoSancaoDecisao(p) {
  if (p.situacao === 'aplicada') return sancPartesEfetivas(p.sancaoAplicada).join(' + ') || opVal(p.sancaoAplicada, '—');
  if (p.situacao === 'sem-sancao-final') return `${String(p.sancaoAplicada || '').trim() || 'Sem sanção'} (decidido)`;
  return p.sancaoPrevista ? `${p.sancaoPrevista} (prevista)` : '—';
}
// Texto da coluna Sanção na exportação: a decisão e, se houver, o que a Ordem
// de Cumprimento aplicou.
function sancTextoSancao(p) {
  const ordem = (p.cumprimentoTexto || []).length ? `Ordem de cumprimento: ${p.cumprimentoTexto.join(' + ')}` : '';
  return [sancTextoSancaoDecisao(p), ordem].filter((x) => x && x !== '—').join(' | ') || '—';
}

// Chave de unicidade do ID: mesma etapa (tipo) + mesmo ID.
// Tipo-base do ID: delega para tipoBaseEtapa (definido em script.js), fonte
// única compartilhada com a sugestão de ID do Fluxograma. A natureza da etapa
// é tudo antes do " - "; o sufixo (PSS/PSO/Despacho/…) é só variação do mesmo
// tipo (ex.: "Decisão da Presidência - Despacho/PSS/PSO" contam como um só).
function idTipoBase(nomeEtapa) {
  return typeof tipoBaseEtapa === 'function' ? tipoBaseEtapa(nomeEtapa) : normStatus(nomeEtapa);
}

// Auto de Infração e o seu Acórdão podem compartilhar o ID (tipos-base
// diferentes); só é inconsistência quando duas etapas do MESMO tipo-base
// (Acórdão PSS e Acórdão PSO, por exemplo) repetem o ID.
function idChaveTipo(r) { return `${idTipoBase(r.etapa)}|${String(r.id).trim()}`; }

function idRows() {
  const rows = opRows();
  const grupos = groupBy(rows.filter(r => !r.semId && r.id), idChaveTipo);
  return rows.map(r => {
    const semId = r.semId || !r.id;
    const id = semId ? 'Sem ID' : String(r.id).trim();
    const dup = !semId && (grupos.get(idChaveTipo(r))?.length || 0) > 1;
    const caso = opCaso(r), principal = String(caso).split('.')[0];
    // Etapa complementar ("021-A/2026"): aponta a etapa de origem, ou avisa
    // quando não existe etapa do mesmo tipo com o ID de origem.
    const origem = semId || typeof idEtapaOrigem !== 'function' ? '' : idEtapaOrigem(id);
    const semOrigem = Boolean(origem) && !grupos.has(`${idTipoBase(r.etapa)}|${origem}`);
    let obs = 'Sem inconsistência';
    if (dup) obs = 'ID repetido no mesmo tipo (variações após o " - " contam como uma só)';
    else if (semId) obs = 'Sem ID';
    else if (semOrigem) obs = `Complementar sem a etapa de origem ${origem}`;
    else if (origem) obs = `Complementar de ${origem}`;
    return { row: r, id, tipo: opVal(r.etapa, 'Sem etapa'), caso, principal, sub: String(caso).includes('.') ? 'Sim' : 'Não', dup, semId, obs, origem, semOrigem };
  });
}

// Colunas do painel de IDs (key vazio = coluna não ordenável).
const IDS_COLUNAS = [
  { key: 'id', label: 'ID' }, { key: 'clube', label: 'Clube' }, { key: 'caso', label: 'Caso' },
  { key: 'origem', label: 'Origem' }, { key: 'etapa', label: 'Etapa' },
  { key: 'status', label: 'Status' }, { key: 'obs', label: 'Observação' }, { key: '', label: 'Ações' },
];

function idsValorOrdenacao(x, key) {
  switch (key) {
    // Ano, número e letra: "021-A/2026" fica logo depois de "021/2026".
    case 'id': { if (x.semId) return { n: Infinity }; return { n: typeof idEtapaChaveOrdem === 'function' ? idEtapaChaveOrdem(x.id) : Infinity, s: String(x.id) }; }
    case 'clube': return { s: opVal(x.row.clube, 'Sem clube') };
    case 'caso': return { n: parseFloat(String(x.caso).replace(',', '.')), s: String(x.caso) };
    case 'origem': return { s: opVal(x.row.origem, 'Sem origem') };
    case 'etapa': return { s: x.tipo };
    case 'status': return { s: opVal(x.row.statusEtapa, '') };
    case 'obs': return { s: x.obs };
    default: return { s: '' };
  }
}

function compararIds(a, b, key, dir) {
  const va = idsValorOrdenacao(a, key), vb = idsValorOrdenacao(b, key);
  let r;
  if (typeof va.n === 'number' && typeof vb.n === 'number' && !Number.isNaN(va.n) && !Number.isNaN(vb.n)) {
    r = (va.n - vb.n) || String(va.s || '').localeCompare(String(vb.s || ''), 'pt', { numeric: true });
  } else {
    r = String(va.s ?? '').localeCompare(String(vb.s ?? ''), 'pt', { sensitivity: 'base', numeric: true });
  }
  return dir === 'desc' ? -r : r;
}

function idsThead() {
  return `<thead><tr>${IDS_COLUNAS.map(c => {
    if (!c.key) return `<th>${esc(c.label)}</th>`;
    const ativo = opState.idsSortCol === c.key;
    const seta = ativo ? (opState.idsSortDir === 'asc' ? '▲' : '▼') : '⇅';
    return `<th class="op-th-sort${ativo ? ' ativo' : ''}" data-sort="${c.key}" title="Ordenar por ${esc(c.label)}">${esc(c.label)}<span class="op-sort-ico">${seta}</span></th>`;
  }).join('')}</tr></thead>`;
}

// Busca com múltiplos termos (separados por vírgula, ; ou quebra de linha):
// um registro passa se casar com QUALQUER termo (OR).
function idsTermosBusca(busca) {
  return String(busca || '').split(/[,;\n]+/).map(t => t.trim().toLowerCase()).filter(Boolean);
}
function idsCorrespondeBusca(registro, termos) {
  if (!termos.length) return true;
  const conteudo = [registro.id, registro.caso, registro.row.clube, registro.row.denunciante, registro.row.origem, registro.tipo, registro.obs].join(' ').toLowerCase();
  return termos.some(t => conteudo.includes(t));
}
// Re-render preservando o foco/cursor do campo de busca.
async function idsAtualizarBusca(input) {
  opState.idsBusca = input.value;
  const cursor = input.selectionStart ?? input.value.length;
  await renderIds();
  const novo = document.querySelector('#ids-busca');
  if (!novo) return;
  novo.focus();
  novo.setSelectionRange(cursor, cursor);
}

function idsSituacaoAceita(registro, situacao) {
  if (situacao === 'inconsistencias') return registro.dup;
  if (situacao === 'com-id') return !registro.semId;
  if (situacao === 'sem-id') return registro.semId;
  return false;
}

function idsFiltrosMultiplosAceitam(registro, filtros) {
  const clube = opVal(registro.row.clube, 'Sem clube');
  if (filtros.clubes.length && !filtros.clubes.includes(clube)) return false;
  if (filtros.tipos.length && !filtros.tipos.includes(registro.tipo)) return false;
  if (filtros.situacoes.length && !filtros.situacoes.some(situacao => idsSituacaoAceita(registro, situacao))) return false;
  return true;
}

function idsMultiSelect(id, opcoes, selecionados, rotuloTodos) {
  const resumo = selecionados.length === 0
    ? rotuloTodos
    : selecionados.length === 1
      ? opcoes.find(([valorOpcao]) => valorOpcao === selecionados[0])?.[1] || selecionados[0]
      : `${selecionados.length} selecionados`;
  return `<details class="op-multi" data-ids-multi="${esc(id)}"><summary>${esc(resumo)}</summary><div class="op-multi-menu">${opcoes.map(([valorOpcao, label]) => `<label><input type="checkbox" value="${esc(valorOpcao)}" ${selecionados.includes(valorOpcao) ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('')}<div class="op-multi-actions"><button type="button" class="op-multi-clear">Limpar</button><button type="button" class="op-multi-apply">Aplicar</button></div></div></details>`;
}

async function renderIds() {
  await opLoad();
  const all = idRows();
  const termosBusca = idsTermosBusca(opState.idsBusca);
  const rows = all.filter(x => {
    if (!idsCorrespondeBusca(x, termosBusca)) return false;
    if (!idsFiltrosMultiplosAceitam(x, { clubes: opState.idsClubes, tipos: opState.idsTipos, situacoes: opState.idsSituacoes })) return false;
    return true;
  });
  if (opState.idsSortCol) rows.sort((a, b) => compararIds(a, b, opState.idsSortCol, opState.idsSortDir));
  const totalComId = all.filter(x => !x.semId).length;
  const duplicados = all.filter(x => x.dup).length;
  const conflitos = new Set(all.filter(x => x.dup).map(x => idChaveTipo(x.row))).size;
  const clubeOpts = Array.from(new Set(all.map(x => opVal(x.row.clube, 'Sem clube')))).sort(compararCaso).map(valorOpcao => [valorOpcao, valorOpcao]);
  const tipoOpts = Array.from(new Set(all.map(x => x.tipo))).sort(compararCaso).map(valorOpcao => [valorOpcao, valorOpcao]);
  const situacaoOpts = [['inconsistencias', 'Só inconsistências'], ['com-id', 'Com ID'], ['sem-id', 'Sem ID']];
  const linhaId = x => `<tr data-caso="${esc(x.caso)}"><td>${esc(x.id)}</td><td>${esc(opVal(x.row.clube, 'Sem clube'))}</td><td>${esc(opCasoTituloCompleto(x.caso, x.row))}</td><td>${esc(opVal(x.row.origem, 'Sem origem'))}</td><td>${esc(x.tipo)}</td><td>${opStatusPill(x.row.statusEtapa)}</td><td>${x.dup ? opPill(x.obs, 'red') : (x.semId ? opPill(x.obs, 'neutral') : (x.semOrigem ? opPill(x.obs, 'orange') : (x.origem ? opPill(x.obs, 'blue') : opPill(x.obs, 'green'))))}</td><td><button type="button" class="op-btn" data-copy-id="${esc(x.id)}">Copiar ID</button></td></tr>`;
  const tabela = `<div class="op-table-wrap"><table class="op-tbl">${idsThead()}<tbody>${rows.length ? rows.map(linhaId).join('') : `<tr><td colspan="${IDS_COLUNAS.length}"><div class="op-empty">Nenhum registro encontrado.</div></td></tr>`}</tbody></table></div>`;
  document.querySelector('#ids').innerHTML = `<div class="op-layout">${opHero('Governança', 'Controle de IDs', 'Validação de identificadores das etapas: cada tipo de etapa não pode repetir o mesmo ID. O tipo é definido pelo nome antes do " - " — as variações após o traço (PSS, PSO, Despacho…) compartilham o mesmo espaço de IDs.', 'blue')}<div class="op-filter-grid"><label class="op-field wide"><span class="op-label">Busca</span><input id="ids-busca" value="${esc(opState.idsBusca)}" placeholder="Buscar ID, clube, caso, etapa… (separe por vírgula para vários)"></label><div class="op-field"><span class="op-label">Clube</span>${idsMultiSelect('clubes', clubeOpts, opState.idsClubes, 'Todos')}</div><div class="op-field"><span class="op-label">Etapa</span>${idsMultiSelect('tipos', tipoOpts, opState.idsTipos, 'Todos')}</div><div class="op-field"><span class="op-label">Situação</span>${idsMultiSelect('situacoes', situacaoOpts, opState.idsSituacoes, 'Todas')}</div></div><div class="op-kpis">${opKpi('Total de IDs', totalComId)}${opKpi('IDs únicos', totalComId - duplicados, 'green')}${opKpi('Duplicados', duplicados, duplicados ? 'red' : 'green')}${opKpi('Etapas sem ID', all.filter(x => x.semId).length, 'orange')}${opKpi('Subprocessos', all.filter(x => x.sub === 'Sim').length, 'purple')}${opKpi('Inconsistências', conflitos, conflitos ? 'red' : 'green')}</div>${tabela}</div>`;
  bindOps();
}

/* ===== Painel Julgamentos: casos no fluxo de julgamento e sua pendência =====
   Fluxo: Despacho do Relator -> (relatoria) -> julgamento (Acórdão/Decisão da
   Presidência, que acontece na "data de envio" do acórdão). A pendência de cada
   caso pode ser:
     - "Aguardando distribuição" -> Despacho de Distribuição ainda pendente: o
                                   caso espera a Presidência distribuí-lo; ainda
                                   não está com o relator nem para julgamento.
     - "Definir relator"       -> despacho aberto e SEM responsável (relator).
     - "Com o relator"         -> despacho aberto e COM relator definido.
     - "Aguardando julgamento" -> relatoria concluída e acórdão/decisão pendente
                                   (julgamento marcado para a data do acórdão).
     - "Agendar julgamento"    -> relatoria concluída mas ainda sem acórdão/decisão.
   Rota alternativa: Parecer Técnico Conclusivo FINALIZADO e SEM Despacho do
   Relator segue direto para a Decisão da Presidência. Parecer ainda em
   elaboração (mesmo com o prazo vencido) não entra: o caso continua na análise
   técnica, não no julgamento.
   Casos cujo acórdão/decisão já esteja FINALIZADO saem da fila (já julgados). */
function ehDespachoRelator(nomeEtapa){ const n=normStatus(nomeEtapa); return n.includes('despacho') && n.includes('relator'); }
function ehDespachoDistribuicao(nomeEtapa){ const n=normStatus(nomeEtapa); return n.includes('despacho') && n.includes('distribuicao'); }
function ehParecerConclusivo(nomeEtapa){ const n=normStatus(nomeEtapa); return n.includes('parecer') && (n.includes('conclusivo') || n.includes('recursal')); }
// Parecer só leva o caso ao julgamento quando estiver Finalizado. Antes, prazo
// vencido também contava como "pronto", e um parecer atrasado aparecia como
// "Agendar Decisão da Presidência" ainda em elaboração.
function etapaGatilhoPronta(row){ return isFinalizada(row); }
function julgProcessoCaso(rows){ for(const r of rows){ const p=serieSancao(r.etapa); if(p) return p; } return null; }
function julgMaisRecente(arr){ return [...arr].sort((a,b)=>opMs(b.prazoFinal||b.dataEnvio||b.dataEtapa)-opMs(a.prazoFinal||a.dataEnvio||a.dataEtapa))[0]; }

function julgamentoDoCaso(c){
  const rows=c.rows;
  const despacho=julgMaisRecente(rows.filter(r=>ehDespachoRelator(r.etapa)));
  const parecer=julgMaisRecente(rows.filter(r=>ehParecerConclusivo(r.etapa)));
  const julg=julgMaisRecente(rows.filter(r=>ehAcordao(r.etapa, r.sancao))); // Acórdão (inclui o da Presidência)
  const distribuicao=julgMaisRecente(rows.filter(r=>ehDespachoDistribuicao(r.etapa)));
  // Distribuição pendente: a Presidência ainda não distribuiu o caso. Vale
  // enquanto a relatoria não tiver sido concluída (dado incoerente à parte).
  const aguardandoDistribuicao = !!distribuicao && !isFinalizada(distribuicao) && !(despacho && isFinalizada(despacho));
  // Rito recursal: a partir da Admissão de Recurso o caso volta à fila, com
  // a pendência da etapa recursal mais antiga ainda aberta e julgamento no
  // Plenário. Sai da fila quando o Plenário for finalizado.
  const recursais = rows.filter(r=>ehEtapaRecursal(r.etapa));
  const recursalPendente = recursais.filter(r=>!isFinalizada(r)).sort((a,b)=>(Number(a.ordem)||0)-(Number(b.ordem)||0) || opMs(a.dataEnvio||a.dataEtapa)-opMs(b.dataEnvio||b.dataEtapa))[0];
  if(recursalPendente && !(ehPlenario(recursalPendente.etapa) && isFinalizada(recursalPendente))){
    const plen=julgMaisRecente(recursais.filter(r=>ehPlenario(r.etapa)));
    const despRec=julgMaisRecente(recursais.filter(r=>ehDespachoRelator(r.etapa)));
    const nomeRel=sancNomeRelator((despRec&&despRec.responsavel)||'');
    const procR = serieSancao((plen&&plen.etapa)||'') || julgProcessoCaso(rows) || 'Sem PSS/PSO';
    let sit, sitLabel, objeto=opVal(recursalPendente.objeto);
    const n=normStatus(recursalPendente.etapa);
    if(ehAdmissaoRecurso(recursalPendente.etapa)){ sit='recurso-admissao'; sitLabel='Admissão do recurso'; }
    else if(n.includes('parecer')){ sit='recurso-parecer'; sitLabel='Parecer recursal pendente'; }
    else if(ehDespachoDistribuicao(recursalPendente.etapa)){ sit='recurso-distribuicao'; sitLabel='Aguardando distribuição (recurso)'; }
    else if(ehDespachoRelator(recursalPendente.etapa)){ sit= nomeRel ? 'recurso-relator' : 'recurso-definir-relator'; sitLabel= nomeRel ? 'Com o relator (recurso)' : 'Definir relator (recurso)'; }
    else { sit='recurso-plenario'; sitLabel='Aguardando Plenário'; objeto=opVal((plen&&plen.objeto)||recursalPendente.objeto); }
    return { caso:c.caso, clube:c.clube, serie:c.serie, origem:c.origem, processo:procR, rota:'Rito recursal', rotaKey:'recurso',
      situacao:sit, situacaoLabel:sitLabel, relator:nomeRel||'—', turma:'Plenário', dataJulgamento:opVal(plen?(plen.dataEnvio||plen.prazoFinal||''):'','—'), objeto };
  }
  const noFluxo = aguardandoDistribuicao || !!despacho || !!julg || (!!parecer && etapaGatilhoPronta(parecer));
  if(!noFluxo) return null;
  if(julg && isFinalizada(julg)) return null; // já julgado

  const dataJulg = julg ? (julg.dataEnvio||julg.prazoFinal||'') : '';
  const turmaJulg = julg ? (julg.turma||'') : '';
  const proc = serieSancao((julg&&julg.etapa)||(despacho&&despacho.etapa)||(parecer&&parecer.etapa)||'') || julgProcessoCaso(rows) || 'Sem PSS/PSO';
  let rota, rotaKey, situacao, situacaoLabel, relator, turma, dataJulgamento, objeto;

  if(aguardandoDistribuicao){
    rota='Despacho de Distribuição'; rotaKey='distribuicao';
    situacao='aguardando-distribuicao'; situacaoLabel='Aguardando distribuição';
    // Relator já cadastrado no Despacho do Relator aparece como previsto.
    relator=(despacho&&(despacho.responsavel||'').trim())||'—';
    turma=turmaJulg; dataJulgamento=''; objeto=opVal(distribuicao.objeto);
  } else if(despacho){
    rota='Despacho do Relator'; rotaKey='despacho';
    const nomeRelator=sancNomeRelator((despacho.responsavel||'').trim());
    if(!isFinalizada(despacho)){
      if(!nomeRelator){ situacao='definir-relator'; situacaoLabel='Definir relator'; relator='—'; }
      else { situacao='com-relator'; situacaoLabel='Com o relator'; relator=nomeRelator; }
      // relatoria ainda em curso: a data do julgamento só é exibida quando o
      // caso realmente estiver aguardando o julgamento (acórdão/decisão agendado).
      turma=turmaJulg; dataJulgamento=''; objeto=opVal(despacho.objeto);
    } else {
      relator=nomeRelator||'—';
      if(julg){ situacao='aguardando-julgamento'; situacaoLabel='Aguardando julgamento'; turma=turmaJulg; dataJulgamento=dataJulg; objeto=opVal(julg.objeto||despacho.objeto); }
      else { situacao='agendar-julgamento'; situacaoLabel='Agendar julgamento'; turma=''; dataJulgamento=''; objeto=opVal(despacho.objeto); }
    }
  } else if(parecer && etapaGatilhoPronta(parecer)){
    rota='Parecer Conclusivo → Presidência'; rotaKey='presidencia';
    relator=(parecer.responsavel||'').trim()||'—';
    if(julg){ situacao='aguardando-julgamento'; situacaoLabel='Aguardando julgamento'; turma=turmaJulg||'Presidência'; dataJulgamento=dataJulg; objeto=opVal(julg.objeto||parecer.objeto); }
    else { situacao='agendar-julgamento'; situacaoLabel='Agendar Decisão da Presidência'; turma='Presidência'; dataJulgamento=''; objeto=opVal(parecer.objeto); }
  } else {
    rota='Julgamento'; rotaKey='julgamento';
    situacao='aguardando-julgamento'; situacaoLabel='Aguardando julgamento';
    relator=(julg.responsavel||'').trim()||'—'; turma=turmaJulg; dataJulgamento=dataJulg; objeto=opVal(julg.objeto);
  }

  return { caso:c.caso, clube:c.clube, serie:c.serie, origem:c.origem, processo:proc, rota, rotaKey,
    situacao, situacaoLabel, relator, turma:opVal(turma), dataJulgamento:opVal(dataJulgamento,'—'), objeto };
}
// Quem tem de estar com o caso para o rótulo da fila valer. Ex.: "Aguardando
// distribuição" só vale com o Despacho de Distribuição pendente (Presidência);
// se o caso ainda está no prazo de defesa do clube ou no parecer da UT, o
// rótulo é corrigido (julgSituacaoCorrigida).
// ('Sem pendência registrada' é o PEND_SEM_REGISTRO do núcleo, escrito por
// extenso para este arquivo não depender dele ao ser carregado.)
const JULG_DONOS_DA_SITUACAO = {
  'aguardando-distribuicao': ['Presidência'], 'recurso-distribuicao': ['Presidência'], 'recurso-admissao': ['Presidência'],
  'definir-relator': ['Relator'], 'com-relator': ['Relator'], 'recurso-relator': ['Relator'], 'recurso-definir-relator': ['Relator'],
  'aguardando-julgamento': ['Turma', 'Presidência', 'Plenário', 'Sem pendência registrada'], 'recurso-plenario': ['Plenário'], 'recurso-parecer': ['UT'],
  'agendar-julgamento': ['UT', 'Presidência', 'Sem pendência registrada'],
};
const JULG_COM_O_DONO = { 'Presidência': 'Com a Presidência', Relator: 'Com o relator', Turma: 'Com a Turma', 'Plenário': 'Com o Plenário', 'Comissão Especial': 'Com a Comissão Especial' };
// Rótulo da fila conforme com quem o caso está (`s`, de pendSituacoes). Devolve
// null quando o rótulo de julgamentoDoCaso já está coerente. Caso da fila sem
// pendência registrada só mantém o rótulo quando o que falta é o julgamento
// (agendar ou aguardar a data); distribuição e relatoria que ainda são etapa
// futura não estão com ninguém.
function julgSituacaoCorrigida(j, s){
  const donos = JULG_DONOS_DA_SITUACAO[j.situacao];
  if(!s || !donos || donos.includes(s.com)) return null;
  if(s.com===PEND_SEM_REGISTRO) return { situacao:'sem-registro', situacaoLabel:PEND_SEM_REGISTRO };
  if(s.com===PEND_ENCERRADO) return { situacao:'encerrado', situacaoLabel:'Caso encerrado' };
  if(s.com==='Clube') return { situacao:'com-clube', situacaoLabel:s.rotulo };
  if(s.com==='UT'){
    const p=s.principal; const nome=String((p&&p.row&&p.row.etapa)||'');
    if(!p || p.tipo!=='Etapa') return { situacao:'com-ut', situacaoLabel:s.rotulo };
    if(ehParecerConclusivo(nome)) return { situacao:'com-ut', situacaoLabel:'Parecer conclusivo na UT' };
    if(normStatus(nome).includes('admissibilidade')) return { situacao:'com-ut', situacaoLabel:'Admissibilidade na UT' };
    return { situacao:'com-ut', situacaoLabel:`${nome.replace(/\s+-\s+.*$/,'')} na UT` };
  }
  return { situacao:`com-${normStatus(s.com)}`, situacaoLabel:JULG_COM_O_DONO[s.com]||s.com };
}
// Cada caso da fila leva, pela regra única (js/pendencias-nucleo.js): com quem
// está (`com`), o rótulo já corrigido, as pendências dele (quantas, quantas
// vencidas) e o próximo prazo.
function julgamentosProntos(){
  const todas = pendencias();
  const porCaso = pendenciasPorCaso(todas);
  const situacoes = pendSituacoes({ itens: todas });
  return caseSummaries().map(julgamentoDoCaso).filter(Boolean).map((j) => {
    const pc = porCaso.get(String(j.caso));
    const s = situacoes.get(String(j.caso)) || null;
    return { ...j, ...(julgSituacaoCorrigida(j, s) || {}),
      com: s ? s.com : PEND_SEM_REGISTRO, outrosDonos: s ? s.outros : [], aviso: s ? s.aviso : '', prazoDe: s ? s.prazoDe : '',
      pendencias: pc ? pc.total : 0, vencidas: pc ? pc.vencidas : 0,
      proximoPrazo: s && s.proximoPrazo ? pendBr(s.proximoPrazo) : '', diasPrazo: s ? s.dias : null };
  });
}
// "Dos 47 casos no fluxo de julgamento: 31 com o Clube, 10 com a UT, …; 5 têm prazo vencido."
function julgNotaPendencias(lista){
  if(!lista.length) return '';
  const por = PEND_DONOS.map((d)=>[d, lista.filter((j)=>j.com===d).length]).filter(([,n])=>n>0).map(([d,n])=>`${n} ${d===PEND_SEM_REGISTRO?'sem pendência registrada':(d===PEND_ENCERRADO?(n===1?'encerrado':'encerrados'):`com ${d==='Clube'||d==='Relator'||d==='Plenário'?'o':'a'} ${d}`)}`);
  const venc=lista.filter(j=>j.vencidas>0).length;
  return `Dos ${lista.length} ${lista.length===1?'caso':'casos'} no fluxo de julgamento: ${por.join(', ')}. ${venc} ${venc===1?'tem':'têm'} prazo vencido.`;
}
// Coluna "Com quem está": a etiqueta do dono e, abaixo, o que está pendente.
function julgComQuemHtml(j){
  const outros = (j.outrosDonos||[]).length ? ` <small title="Também há pendência com ${esc(j.outrosDonos.join(', '))}">+ ${esc(j.outrosDonos.join(', '))}</small>` : '';
  const oQue = j.situacaoLabel && j.situacaoLabel!==j.com ? `<small class="julg-oque">${esc(j.situacaoLabel)}</small>` : '';
  const aviso = j.aviso ? `<small class="julg-vencida">${esc(j.aviso)}</small>` : '';
  return `${opPill(j.com, pendDonoCor(j.com))}${outros}${oQue}${aviso}`;
}
function julgPrazoHtml(j){
  if(!j.proximoPrazo) return '<span class="op-muted">—</span>';
  const d=j.diasPrazo; const quando = d<0?`vencido há ${-d}d`:(d===0?'vence hoje':`faltam ${d}d`);
  return `${esc(j.proximoPrazo)}<small class="${d<0?'julg-vencida':''}">${quando}${j.prazoDe==='sancao'?' · regularização da sanção':''}</small>`;
}
function julgFiltroAceita(j){
  const q=opState.julgBusca.toLowerCase();
  if(q && ![j.caso,j.clube,j.origem,j.serie,j.rota,j.situacaoLabel,j.relator,j.turma,j.objeto,j.processo].join(' ').toLowerCase().includes(q)) return false;
  if(opState.julgPendencia!=='todas' && j.situacao!==opState.julgPendencia) return false;
  if(opState.julgRota!=='todas' && j.rotaKey!==opState.julgRota) return false;
  if(opState.julgProcesso!=='todos'){ if(opState.julgProcesso==='sem'){ if(j.processo==='PSS'||j.processo==='PSO') return false; } else if(j.processo!==opState.julgProcesso) return false; }
  if(opState.julgClube!=='todos' && j.clube!==opState.julgClube) return false;
  return true;
}
function julgRecorteAceita(j){ const r=opState.julgRecorte; if(!r) return true; if(r.dim==='clube') return j.clube===r.val; if(r.dim==='serie') return (j.serie||'—')===r.val; if(r.dim==='pendencia') return j.situacaoLabel===r.val; if(r.dim==='rota') return j.rota===r.val; return true; }
const JULG_SIT_PRIOR={'aguardando-julgamento':0,'agendar-julgamento':1,'com-relator':2,'definir-relator':3,'aguardando-distribuicao':4,'com-ut':5,'com-clube':6,'sem-registro':7,'encerrado':8};
function julgOrdena(a,b){ const pa=JULG_SIT_PRIOR[a.situacao]??9, pb=JULG_SIT_PRIOR[b.situacao]??9; if(pa!==pb) return pa-pb; const ma=opMs(a.dataJulgamento), mb=opMs(b.dataJulgamento); if(ma&&mb&&ma!==mb) return ma-mb; if(ma&&!mb) return -1; if(!ma&&mb) return 1; return compararCaso(a.caso,b.caso); }
function julgContagem(rows,keyFn){ const m=new Map(); rows.forEach(j=>{const k=keyFn(j)||'—'; m.set(k,(m.get(k)||0)+1);}); return Array.from(m.entries()).sort((a,b)=>(b[1]-a[1])||compararCaso(a[0],b[0])); }
function julgBar(dim,label,value,max,cor){ const w=value>0&&max>0?Math.max(6,Math.round((value/max)*100)):0; const r=opState.julgRecorte; const ativo=(r&&r.dim===dim&&r.val===label)?' ativo':''; return `<button type="button" class="sanc-bar${ativo}" data-julg-dim="${esc(dim)}" data-julg-val="${esc(label)}" title="${esc(label)}: ${value}"><span class="sanc-bar-label">${esc(label)}</span><span class="sanc-bar-track"><span class="sanc-bar-fill ${cor}" style="width:${w}%"></span></span><span class="sanc-bar-num">${value}</span></button>`; }
function julgBreakdown(titulo,dim,entries,cor){ const max=entries.reduce((m,[,v])=>Math.max(m,v),0); const corpo=entries.length?entries.map(([l,v])=>julgBar(dim,l,v,max,cor)).join(''):'<div class="op-empty">Sem dados.</div>'; return `<section class="op-card sanc-bd"><div class="op-card-head"><div><h3>${esc(titulo)}</h3></div></div><div class="op-card-body sanc-bars">${corpo}</div></section>`; }
function julgProcessoCls(p){ return p==='PSS'?'blue':p==='PSO'?'purple':'neutral'; }
const JULG_COLS=['Caso','Clube','Série','Origem','Processo','Rota','Com quem está','Próximo prazo','Relator','Turma','Data do julgamento','Objeto'];
function julgComQuemTexto(j){ return [j.com, j.situacaoLabel!==j.com?j.situacaoLabel:'', j.aviso].filter(Boolean).join(' · '); }
function julgLinhaExport(j){ return [opCasoTitulo(j.caso), j.clube, j.serie, j.origem, j.processo, j.rota, julgComQuemTexto(j), j.proximoPrazo||'', j.relator, j.turma, j.dataJulgamento, j.objeto]; }

async function julgAtualizarBusca(input){ opState.julgBusca=input.value; const cursor=input.selectionStart??input.value.length; await renderJulgamentos(); const n=document.querySelector('#julg-busca'); if(!n) return; n.focus(); n.setSelectionRange(cursor,cursor); }

// ---- Casos por relator ----
// Quantos casos cada relator teve: todos os casos distribuídos a ele pelo
// "Despacho do Relator" (o nome é o Responsável da etapa), inclusive os já
// julgados. O despacho do rito recursal conta à parte (rito 'recurso'): o
// mesmo caso pode ter um relator na 1ª instância e outro no recurso.
// Situação de cada distribuição:
//   * com-relator: o despacho ainda está aberto;
//   * aguardando-julgamento: relatoria concluída, sem a decisão finalizada;
//   * julgado: a decisão do rito já foi finalizada (acórdão; no recurso,
//     Plenário ou acórdão recursal).
// Despacho sem responsável entra em "Relator não definido".
const JULG_REL_SITUACOES = { 'com-relator': 'Com o relator', 'aguardando-julgamento': 'Aguardando julgamento', julgado: 'Julgado' };
function julgCasosPorRelator(casos = caseSummaries()) {
  const mapa = new Map();
  (casos || []).forEach((c) => {
    const porRito = new Map(); // "relator|rito" -> etapas de despacho
    c.rows.filter((r) => ehDespachoRelator(r.etapa)).forEach((r) => {
      const bruto = (r.responsavel || '').trim();
      const nome = bruto ? (typeof sxNomeRelator === 'function' ? sxNomeRelator(bruto) : sancNomeRelator(bruto)) : '';
      const rito = ehEtapaRecursal(r.etapa) ? 'recurso' : 'original';
      const k = `${sancChaveNome(nome)}|${rito}`;
      if (!porRito.has(k)) porRito.set(k, { nome, rito, rows: [] });
      porRito.get(k).rows.push(r);
    });
    const julgadoOriginal = c.rows.some((r) => !ehEtapaRecursal(r.etapa) && !ehPlenario(r.etapa) && !ehReconsideracao(r.etapa) && ehAcordao(r.etapa, r.sancao) && isFinalizada(r));
    const julgadoRecurso = c.rows.some((r) => (ehPlenario(r.etapa) || (ehEtapaRecursal(r.etapa) && normStatus(r.etapa).includes('acordao'))) && isFinalizada(r));
    porRito.forEach((v) => {
      const chave = sancChaveNome(v.nome);
      if (!mapa.has(chave)) mapa.set(chave, { chave, relator: v.nome || 'Relator não definido', semNome: !v.nome, itens: [] });
      const ultimo = julgMaisRecente(v.rows);
      const situacao = v.rows.some((r) => !isFinalizada(r)) ? 'com-relator' : ((v.rito === 'recurso' ? julgadoRecurso : julgadoOriginal) ? 'julgado' : 'aguardando-julgamento');
      mapa.get(chave).itens.push({ caso: c.caso, clube: c.clube, serie: c.serie, origem: c.origem, rito: v.rito, situacao, etapa: ultimo.etapa, id: ultimo.id || '', data: ultimo.dataEnvio || ultimo.dataEtapa || '' });
    });
  });
  return Array.from(mapa.values()).map((g) => {
    const conta = (sit) => g.itens.filter((i) => i.situacao === sit).length;
    const turma = g.semNome ? '' : ((typeof sxTurmaDoRelator === 'function' ? sxTurmaDoRelator(g.relator) : '') || sancTurmaDoRelator(g.relator) || '');
    return {
      ...g, turma, total: new Set(g.itens.map((i) => String(i.caso))).size,
      comRelator: conta('com-relator'), aguardando: conta('aguardando-julgamento'), julgados: conta('julgado'), recursos: g.itens.filter((i) => i.rito === 'recurso').length,
      itens: g.itens.slice().sort((a, b) => compararCaso(String(a.caso), String(b.caso)) || (a.rito === b.rito ? 0 : (a.rito === 'original' ? -1 : 1))),
    };
  }).sort((a, b) => (a.semNome - b.semNome) || (b.total - a.total) || a.relator.localeCompare(b.relator, 'pt-BR'));
}

function julgRelatoresHtml(relatores) {
  if (!relatores.length) return `<section class="op-card julg-rel"><div class="op-card-head"><div><h3>Casos por relator</h3><p class="op-muted">Nenhum caso com Despacho do Relator ainda.</p></div></div></section>`;
  const max = relatores.reduce((m, r) => Math.max(m, r.total), 0);
  const num = (v, cls = '') => `<td class="n ${cls}">${v ? v.toLocaleString('pt-BR') : '<span class="julg-rel-zero">—</span>'}</td>`;
  const linhas = relatores.map((r) => {
    const aberto = opState.julgRelator === r.chave;
    const casos = aberto ? `<tr class="julg-rel-det"><td colspan="7"><div class="op-table-wrap"><table class="op-tbl julg-rel-casos"><thead><tr><th>Caso</th><th>Clube</th><th>Série</th><th>Origem</th><th>Rito</th><th>Despacho</th><th>Situação</th></tr></thead><tbody>${r.itens.map((i) => `<tr data-caso="${esc(i.caso)}" title="Abrir o caso no Fluxograma"><td><strong>${esc(opCasoTitulo(i.caso))}</strong></td><td>${esc(i.clube)}</td><td>${esc(i.serie)}</td><td>${esc(i.origem)}</td><td>${i.rito === 'recurso' ? opPill('Recurso', 'orange') : '1ª instância'}</td><td>${esc(i.data || 'sem data')}</td><td>${opPill(JULG_REL_SITUACOES[i.situacao], i.situacao === 'julgado' ? 'green' : (i.situacao === 'com-relator' ? 'orange' : 'blue'))}</td></tr>`).join('')}</tbody></table></div></td></tr>` : '';
    return `<tr class="julg-rel-linha${aberto ? ' aberta' : ''}${r.semNome ? ' sem-nome' : ''}">
        <td><button type="button" class="julg-rel-nome" data-julg-relator="${esc(r.chave)}" aria-expanded="${aberto}" title="${aberto ? 'Fechar a lista de casos' : 'Ver os casos deste relator'}"><b>${esc(r.relator)}</b> <i aria-hidden="true">${aberto ? '▴' : '▾'}</i></button></td>
        <td>${esc(r.turma || '—')}</td>
        <td class="n julg-rel-total"><strong>${r.total.toLocaleString('pt-BR')}</strong><span class="julg-rel-barra"><i style="width:${max ? Math.max(4, Math.round((r.total / max) * 100)) : 0}%"></i></span></td>
        ${num(r.comRelator)}${num(r.aguardando)}${num(r.julgados)}${num(r.recursos)}
      </tr>${casos}`;
  }).join('');
  const comNome = relatores.filter((r) => !r.semNome);
  return `<section class="op-card julg-rel"><div class="op-card-head"><div><h3>Casos por relator <span class="op-muted">${comNome.length} ${comNome.length === 1 ? 'relator' : 'relatores'}</span></h3>
      <p class="op-muted">Todos os casos distribuídos a cada relator pelo Despacho do Relator, inclusive os já julgados. Os filtros da página não mudam esta tabela. Clique no nome para ver os casos.</p></div></div>
      <div class="op-card-body"><div class="op-table-wrap"><table class="op-tbl julg-rel-tbl"><thead><tr><th>Relator</th><th>Turma</th><th class="n">Casos</th><th class="n">Com o relator</th><th class="n">Aguardando julgamento</th><th class="n">Julgados</th><th class="n" title="Quantos são do rito recursal">Em recurso</th></tr></thead><tbody>${linhas}</tbody></table></div>
      <p class="julg-rel-nota">"Casos" conta cada caso uma vez por relator. As outras colunas contam as distribuições: o mesmo caso pode ter sido distribuído ao relator na 1ª instância e no recurso.</p></div></section>`;
}

async function renderJulgamentos(){
  await opLoad();
  const todos=julgamentosProntos();
  const base=todos.filter(julgFiltroAceita);
  const detalhe=base.filter(julgRecorteAceita).sort(julgOrdena);
  const cont=s=>todos.filter(j=>j.situacao===s).length;
  const nComData=todos.filter(j=>j.dataJulgamento!=='—').length;
  const breakdowns=`<div class="sanc-breakdowns">${julgBreakdown('Por situação','pendencia',julgContagem(base,j=>j.situacaoLabel),'blue')}${julgBreakdown('Por clube','clube',julgContagem(base,j=>j.clube),'purple')}${julgBreakdown('Por série','serie',julgContagem(base,j=>j.serie),'gold')}${julgBreakdown('Por rota','rota',julgContagem(base,j=>j.rota),'green')}</div>`;
  const r=opState.julgRecorte;
  const recorteChip=r?`<div class="sanc-recorte"><span class="op-muted">Recorte ativo:</span> <span class="sanc-chip">${esc(r.val)} <button type="button" data-julg-clear-recorte aria-label="Remover recorte">×</button></span></div>`:'';
  const tabela=opTable(detalhe,JULG_COLS,j=>`<tr data-caso="${esc(j.caso)}"><td><strong>${esc(opCasoTitulo(j.caso))}</strong></td><td>${esc(j.clube)}</td><td>${esc(j.serie)}</td><td>${esc(j.origem)}</td><td>${opPill(j.processo,julgProcessoCls(j.processo))}</td><td>${esc(j.rota)}</td><td class="julg-pend">${julgComQuemHtml(j)}</td><td class="julg-pend">${julgPrazoHtml(j)}</td><td>${esc(j.relator)}</td><td>${esc(j.turma)}</td><td>${esc(j.dataJulgamento)}</td><td>${esc(j.objeto)}</td></tr>`);
  const clubeOpts=opOptions(todos.map(j=>j.clube),opState.julgClube);
  const exportBtn=`<button type="button" class="op-btn" data-julg-export>Exportar Excel</button>`;
  const optP=(v,l)=>`<option value="${v}" ${opState.julgPendencia===v?'selected':''}>${l}</option>`;
  document.querySelector('#julgamentos').innerHTML=`<div class="op-layout">${opHero('Julgamentos','Agenda de Julgamentos','Casos no fluxo de julgamento, com quem está cada um e o que falta: prazo do clube, instrução na UT, distribuição da Presidência, relatoria ou o julgamento (na data do acórdão/decisão). Casos já julgados saem da fila.','purple',exportBtn)}${pendFaixaTotaisHtml(pendencias(),{primeiro:'casos'})}<div class="op-filter-grid"><label class="op-field wide"><span class="op-label">Busca</span><input id="julg-busca" value="${esc(opState.julgBusca)}" placeholder="Buscar caso, clube, relator, turma, objeto…"></label><label class="op-field"><span class="op-label">Situação</span><select id="julg-pendencia">${optP('todas','Todas')}${optP('com-clube','Com o clube')}${optP('com-ut','Com a UT')}${optP('aguardando-distribuicao','Aguardando distribuição')}${optP('definir-relator','Definir relator')}${optP('com-relator','Com o relator')}${optP('aguardando-julgamento','Aguardando julgamento')}${optP('agendar-julgamento','Agendar julgamento')}</select></label><label class="op-field"><span class="op-label">Rota</span><select id="julg-rota"><option value="todas">Todas</option><option value="distribuicao" ${opState.julgRota==='distribuicao'?'selected':''}>Despacho de Distribuição</option><option value="despacho" ${opState.julgRota==='despacho'?'selected':''}>Despacho do Relator</option><option value="presidencia" ${opState.julgRota==='presidencia'?'selected':''}>Presidência</option></select></label><label class="op-field"><span class="op-label">Processo</span><select id="julg-processo"><option value="todos">Todos</option><option value="PSS" ${opState.julgProcesso==='PSS'?'selected':''}>PSS</option><option value="PSO" ${opState.julgProcesso==='PSO'?'selected':''}>PSO</option><option value="sem" ${opState.julgProcesso==='sem'?'selected':''}>Sem PSS/PSO</option></select></label><label class="op-field"><span class="op-label">Clube</span><select id="julg-clube">${clubeOpts}</select></label></div><div class="op-kpis">${opKpi('No fluxo de julgamento',todos.length,'purple')}${opKpi('Com o clube',cont('com-clube'),'orange')}${opKpi('Com a UT',cont('com-ut'),'purple')}${opKpi('Aguardando distribuição',cont('aguardando-distribuicao'))}${opKpi('Definir relator',cont('definir-relator'),cont('definir-relator')?'red':'green')}${opKpi('Com o relator',cont('com-relator'),'orange')}${opKpi('Aguardando julgamento',cont('aguardando-julgamento'),'blue')}${opKpi('Agendar julgamento',cont('agendar-julgamento'))}${opKpi('Com data marcada',nComData,'green')}</div>${breakdowns}${julgRelatoresHtml(julgCasosPorRelator())}<div class="sanc-detalhe-head"><h3>Casos no fluxo de julgamento <span class="op-muted">${detalhe.length} de ${todos.length}</span></h3>${recorteChip}</div><p class="op-muted julg-pend-nota">${esc(julgNotaPendencias(todos))}</p>${tabela}</div>`;
  bindOps();
}

async function exportarJulgamentosExcel(botao){
  const txt=botao?botao.textContent:''; if(botao){botao.disabled=true;botao.textContent='Gerando…';}
  try{
    await opLoad();
    const detalhe=julgamentosProntos().filter(julgFiltroAceita).filter(julgRecorteAceita).sort(julgOrdena);
    const relatores=julgCasosPorRelator();
    if(!detalhe.length && !relatores.length){ window.alert('Não há casos no fluxo de julgamento para exportar.'); return; }
    const linhas=[JULG_COLS.slice(),...detalhe.map(julgLinhaExport)];
    const n=(v)=>({n:v,inteiro:true});
    const porRelator=[['Relator','Turma','Casos','Com o relator','Aguardando julgamento','Julgados','Em recurso'],...relatores.map(r=>[r.relator,r.turma||'',n(r.total),n(r.comRelator),n(r.aguardando),n(r.julgados),n(r.recursos)])];
    const casosRelator=[['Relator','Turma','Caso','Clube','Série','Origem','Rito','Despacho','Situação'],...relatores.flatMap(r=>r.itens.map(i=>[r.relator,r.turma||'',opCasoTitulo(i.caso),i.clube,i.serie,i.origem,i.rito==='recurso'?'Recurso':'1ª instância',i.data,JULG_REL_SITUACOES[i.situacao]]))];
    const bytes=montarXlsx([{nome:'Julgamentos',linhas},{nome:'Casos por relator',linhas:porRelator},{nome:'Relator caso a caso',linhas:casosRelator}]);
    baixarArquivo(bytes,`julgamentos-anresf-${new Date().toISOString().slice(0,10)}.xlsx`,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }catch(e){ console.error('Erro ao exportar julgamentos:',e); window.alert('Não foi possível gerar o Excel. Tente novamente.'); }
  finally{ if(botao){botao.disabled=false;botao.textContent=txt;} }
}

// Alvo de impressão de cada painel operacional: a área de dados (tabela) — ou,
// no painel Sanções (sem tabela), o dashboard de distribuição + cards.
function opPrintTarget(id){ const sel = id==='sancoes' ? '#sancoes .sx-print' : `#${id} .op-table-wrap`; return document.querySelector(sel); }
function bindOps(){ document.querySelectorAll('[data-op-print]').forEach(b=>b.onclick=()=>{ const id=document.querySelector('.active-panel')?.id; imprimirSomente(opPrintTarget(id)); }); document.querySelectorAll('[data-caso]').forEach(el=>el.onclick=e=>{ if(e.target.closest('button,a,[data-sx-cb]')) return; opGoCaso(el.dataset.caso); }); document.querySelectorAll('[data-copy-id]').forEach(b=>b.onclick=()=>navigator.clipboard?.writeText(b.dataset.copyId||'')); const clear=document.querySelector('.active-panel [data-op-clear]'); if(clear) clear.onclick=()=>clearOperationalFilters(document.querySelector('.active-panel')?.id);
  document.querySelector('#dossie-clube')?.addEventListener('change',e=>{opState.dossieClube=e.target.value;opState.dossieCaso='';renderDossie();});
  document.querySelector('#dossie-caso')?.addEventListener('change',e=>{opState.dossieCaso=e.target.value;renderDossie();});
  document.querySelector('#ids-busca')?.addEventListener('input',e=>{ idsAtualizarBusca(e.target); });
  document.querySelectorAll('#ids [data-ids-multi]').forEach(det=>{ const campo=det.dataset.idsMulti; const key='ids'+campo.charAt(0).toUpperCase()+campo.slice(1); det.querySelector('.op-multi-apply')?.addEventListener('click',()=>{ opState[key]=Array.from(det.querySelectorAll('input[type="checkbox"]:checked')).map(c=>c.value); renderIds(); }); det.querySelector('.op-multi-clear')?.addEventListener('click',()=>{ opState[key]=[]; renderIds(); }); });
  document.querySelectorAll('#ids .op-th-sort').forEach(th=>th.addEventListener('click',()=>{ const key=th.dataset.sort; if(opState.idsSortCol===key){ opState.idsSortDir=opState.idsSortDir==='asc'?'desc':'asc'; } else { opState.idsSortCol=key; opState.idsSortDir='asc'; } renderIds(); }));
  document.querySelector('#julg-busca')?.addEventListener('input',e=>{ julgAtualizarBusca(e.target); }); document.querySelector('#julg-pendencia')?.addEventListener('change',e=>{opState.julgPendencia=e.target.value;renderJulgamentos();}); document.querySelector('#julg-rota')?.addEventListener('change',e=>{opState.julgRota=e.target.value;renderJulgamentos();}); document.querySelector('#julg-processo')?.addEventListener('change',e=>{opState.julgProcesso=e.target.value;renderJulgamentos();}); document.querySelector('#julg-clube')?.addEventListener('change',e=>{opState.julgClube=e.target.value;renderJulgamentos();});
  document.querySelectorAll('[data-julg-dim]').forEach(b=>b.onclick=()=>{const dim=b.dataset.julgDim,val=b.dataset.julgVal;const r=opState.julgRecorte;opState.julgRecorte=(r&&r.dim===dim&&r.val===val)?null:{dim,val};renderJulgamentos();});
  document.querySelector('[data-julg-clear-recorte]')?.addEventListener('click',()=>{opState.julgRecorte=null;renderJulgamentos();});
  document.querySelectorAll('[data-julg-relator]').forEach(b=>b.onclick=()=>{const k=b.dataset.julgRelator;opState.julgRelator=opState.julgRelator===k?null:k;renderJulgamentos().then(()=>Array.from(document.querySelectorAll('[data-julg-relator]')).find(x=>x.dataset.julgRelator===k)?.focus());});
  document.querySelector('[data-julg-export]')?.addEventListener('click',e=>exportarJulgamentosExcel(e.currentTarget)); }

function clearOperationalFilters(id) {
  if (id === 'dossie') { opState.dossieClube = ''; opState.dossieCaso = ''; }
  if (id === 'sancoes' && typeof sxLimparFiltros === 'function') sxLimparFiltros();
  if (id === 'ids') Object.assign(opState, { idsBusca: '', idsClubes: [], idsTipos: [], idsSituacoes: [], idsSortCol: '', idsSortDir: 'asc' });
  if (id === 'julgamentos') Object.assign(opState, { julgBusca: '', julgPendencia: 'todas', julgRota: 'todas', julgProcesso: 'todos', julgClube: 'todos', julgRecorte: null });
  renderOperationalPanel(id);
}

function renderOperationalPanel(id){ if(id==='dossie') return renderDossie(); if(id==='sancoes') return renderSancoes(); if(id==='ids') return renderIds(); if(id==='julgamentos') return renderJulgamentos(); }
navItems.forEach(item=>{ if(['dossie','sancoes','ids','julgamentos'].includes(item.dataset.panel)) item.addEventListener('click',()=>renderOperationalPanel(item.dataset.panel)); });
const activeOperational = document.querySelector('.panel.active-panel'); if (activeOperational && ['dossie','sancoes','ids','julgamentos'].includes(activeOperational.id)) renderOperationalPanel(activeOperational.id);
