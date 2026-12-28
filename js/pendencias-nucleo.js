// Definição única de pendência.
//
// Início, Processos, Julgamentos e Dossiê respondem "o que está pendente?" com
// esta função, para os números baterem em todas as telas.
//
// PENDÊNCIA é um destes dois:
//   * etapa com status "Pendente ANRESF" ou "Pendente Clube";
//   * tarefa não concluída (status "Pendente").
// Etapa "Aguardando etapa anterior" NÃO é pendência: é etapa futura, que ainda
// não começou. Etapa finalizada também não. Etapa pendente com tarefa aberta
// conta duas pendências: são duas coisas a fazer.
//
// VENCIDA é a pendência com prazo anterior a hoje (o "Prazo final" da etapa, a
// "data final" da tarefa). Sem prazo não vence.
//
// COM QUEM ESTÁ cada pendência (campo `dono`):
//   * etapa "Pendente Clube": Clube;
//   * etapa "Pendente ANRESF": pelo tipo do ato (pendTipoAto): Presidência,
//     Relator, Turma, Plenário, Comissão Especial ou, no resto, UT;
//   * tarefa com responsável "Clube": Clube;
//   * tarefa aberta numa etapa JÁ FINALIZADA que abre prazo para o clube (Auto de
//     Infração, Denúncia, Intimação: defesa; Acórdão, Decisão da Presidência,
//     Ordem de Cumprimento, Plenário: cumprir ou recorrer): Clube enquanto o
//     prazo corre; vencido o prazo (ou sem prazo), UT;
//   * qualquer outra tarefa: UT.
// O campo `com` resume em dois lados: 'Clube' ou 'ANRESF' (todo o resto).
//
// COM QUEM ESTÁ O CASO e o PRÓXIMO PRAZO dele: pendSituacoes(), mais abaixo.
//
// Os totais saem sempre em dois números, de pendências e de casos
// (pendenciasResumo), e as telas mostram os dois.
//
// Só regras, sem buscar dados. A única peça de tela é a faixa de totais
// (pendFaixaTotaisHtml), igual em todas as telas. Usa normStatus e numeroCaso
// (script.js); `dadosFluxograma` e `dadosTarefas` são o padrão quando as
// listas não são passadas.

const PEND_COM = ['ANRESF', 'Clube'];

// "Pendente ANRESF" → 'ANRESF'; "Pendente Clube" → 'Clube'; o resto → ''.
function pendStatusDaEtapa(status) {
  const n = normStatus(status);
  if (n === 'pendente-anresf') return 'ANRESF';
  if (n === 'pendente-clube') return 'Clube';
  return '';
}

function pendTarefaAberta(tarefa) {
  return !!tarefa && normStatus(tarefa.status_tarefa) !== 'concluida';
}

// Quem pratica o ato, pelo nome da etapa.
function pendTipoAto(nomeEtapa) {
  const n = normStatus(nomeEtapa);
  if (n.includes('comissao-especial')) return 'Comissão Especial';
  if (n.includes('plenario')) return 'Plenário';
  if (n.includes('despacho') && n.includes('relator')) return 'Relator';
  if (n.includes('distribui') || n.includes('decisao-da-presidencia') || n.includes('admissao-de-recurso') || n.includes('indeferimento')) return 'Presidência';
  if (n.includes('acordao')) return 'Turma';
  return 'UT';
}

// O ato abre prazo para o clube? 'defesa' (Auto de Infração, Denúncia,
// Intimação), 'decisao' (cumprir ou recorrer da decisão) ou ''.
function pendPrazoDoClube(nomeEtapa) {
  const n = normStatus(nomeEtapa);
  if (n.includes('auto-de-infra') || n === 'denuncia' || n.includes('intima')) return 'defesa';
  if (n.includes('acordao') || n.includes('decisao-da-presidencia') || n.includes('ordem-de-cumprimento') || n.includes('plenario')) return 'decisao';
  return '';
}

// Tarefa que marca um prazo do clube: está numa etapa já finalizada que abre
// prazo para ele. Devolve 'defesa', 'decisao' ou ''. `row` é a etapa da
// tarefa (null quando ela não está na lista: vale o que a tarefa traz).
function pendTarefaDoClube(tarefa, row) {
  const nome = row ? row.etapa : (tarefa && tarefa.nome_etapa);
  const status = row ? row.statusEtapa : (tarefa && tarefa.status_etapa);
  return normStatus(status) === 'finalizado' ? pendPrazoDoClube(nome) : '';
}

// Com quem está a tarefa (ver o cabeçalho do arquivo).
function pendDonoDaTarefa(tarefa, row, prazo, vencida) {
  if (normStatus(tarefa && tarefa.responsavel).includes('clube')) return 'Clube';
  return pendTarefaDoClube(tarefa, row) && prazo && !vencida ? 'Clube' : 'UT';
}

// "dd/mm/aaaa" ou "aaaa-mm-dd" → "aaaa-mm-dd" ('' se não for data).
function pendIso(valor) {
  const t = String(valor === null || valor === undefined ? '' : valor).trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

function pendHojeIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Dias de hoje até o prazo (negativo = vencido); null sem prazo.
function pendDias(prazoIso, hojeIso) {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(prazoIso || '');
  const h = /^(\d{4})-(\d{2})-(\d{2})$/.exec(hojeIso || '');
  if (!a || !h) return null;
  return Math.round((Date.UTC(+a[1], +a[2] - 1, +a[3]) - Date.UTC(+h[1], +h[2] - 1, +h[3])) / 86400000);
}

function pendCasoDaEtapa(row) {
  return typeof numeroCaso === 'function' ? numeroCaso(row) : String(row.casoRaiz || row.numero_caso || row.caso_banco_id || row.caso || 'Caso');
}

// Todas as pendências, uma por etapa pendente e uma por tarefa aberta:
// { chave, tipo: 'Etapa'|'Tarefa', caso, etapaId, tarefaId, dono, com,
//   prazoDoClube, responsavel, prazo ('aaaa-mm-dd' ou ''), dias, vencida,
//   situacao, row, tarefa }
// dono: 'UT' | 'Clube' | 'Relator' | 'Turma' | 'Presidência' | 'Plenário' |
// 'Comissão Especial'; com: 'Clube' ou 'ANRESF'; prazoDoClube: 'defesa' |
// 'decisao' | '' (só em tarefa); situacao: 'vencida' | 'hoje' | 'a-vencer' |
// 'sem-prazo'.
function pendencias({ etapas, tarefas, hojeIso } = {}) {
  const linhas = Array.isArray(etapas) ? etapas : (typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : []);
  const lista = Array.isArray(tarefas) ? tarefas : (typeof dadosTarefas !== 'undefined' && Array.isArray(dadosTarefas) ? dadosTarefas : []);
  const hoje = hojeIso || pendHojeIso();
  const situacao = (dias) => (dias === null ? 'sem-prazo' : (dias < 0 ? 'vencida' : (dias === 0 ? 'hoje' : 'a-vencer')));
  const porEtapa = new Map();
  linhas.forEach((row) => { if (row && row.etapa_banco_id) porEtapa.set(String(row.etapa_banco_id), row); });
  const itens = [];
  linhas.forEach((row) => {
    if (!row || !row.etapa_banco_id) return;
    const com = pendStatusDaEtapa(row.statusEtapa);
    if (!com) return;
    const prazo = pendIso(row.prazoFinal);
    const dias = pendDias(prazo, hoje);
    itens.push({
      chave: `etapa:${row.etapa_banco_id}`, tipo: 'Etapa', caso: pendCasoDaEtapa(row), etapaId: row.etapa_banco_id, tarefaId: null,
      dono: com === 'Clube' ? 'Clube' : pendTipoAto(row.etapa), prazoDoClube: '',
      com, responsavel: String(row.responsavel || '').trim(), prazo, dias, vencida: dias !== null && dias < 0, situacao: situacao(dias), row, tarefa: null,
    });
  });
  lista.forEach((tarefa) => {
    if (!pendTarefaAberta(tarefa)) return;
    // O caso da tarefa é o da etapa dela; sem a etapa na lista, o número
    // gravado na própria tarefa.
    const row = porEtapa.get(String(tarefa.etapa_id)) || null;
    const prazo = pendIso(tarefa.data_final);
    const dias = pendDias(prazo, hoje);
    const vencida = dias !== null && dias < 0;
    const dono = pendDonoDaTarefa(tarefa, row, prazo, vencida);
    itens.push({
      chave: `tarefa:${tarefa.id}`, tipo: 'Tarefa', caso: row ? pendCasoDaEtapa(row) : String(tarefa.numero_caso === null || tarefa.numero_caso === undefined ? '' : tarefa.numero_caso),
      etapaId: tarefa.etapa_id === undefined ? null : tarefa.etapa_id, tarefaId: tarefa.id,
      dono, prazoDoClube: pendTarefaDoClube(tarefa, row),
      com: dono === 'Clube' ? 'Clube' : 'ANRESF', responsavel: String(tarefa.responsavel || '').trim(), prazo, dias, vencida, situacao: situacao(dias), row, tarefa,
    });
  });
  return itens;
}

// Totais de uma lista de pendências, sempre com os dois números:
// { pendencias, casos, vencidas, casosVencidos, semPrazo,
//   anresf: { pendencias, casos }, clube: { pendencias, casos } }
function pendenciasResumo(itens) {
  const lista = itens || [];
  const casosDe = (l) => new Set(l.map((p) => String(p.caso))).size;
  const vencidas = lista.filter((p) => p.vencida);
  const de = (com) => { const l = lista.filter((p) => p.com === com); return { pendencias: l.length, casos: casosDe(l) }; };
  return {
    pendencias: lista.length, casos: casosDe(lista),
    vencidas: vencidas.length, casosVencidos: casosDe(vencidas),
    semPrazo: lista.filter((p) => p.situacao === 'sem-prazo').length,
    anresf: de('ANRESF'), clube: de('Clube'),
  };
}

// Pendências agrupadas por caso: Map caso → { caso, itens, total, vencidas,
// com, proximoPrazo, dias }.
//   * com: 'ANRESF', 'Clube' ou 'ANRESF e Clube' (o caso tem pendência dos dois);
//   * proximoPrazo: o prazo mais próximo entre as pendências do caso ('' se
//     nenhuma tem prazo); dias: quantos dias faltam para ele.
function pendenciasPorCaso(itens) {
  const mapa = new Map();
  (itens || []).forEach((p) => {
    const k = String(p.caso);
    if (!mapa.has(k)) mapa.set(k, { caso: k, itens: [] });
    mapa.get(k).itens.push(p);
  });
  mapa.forEach((c) => {
    const quem = PEND_COM.filter((q) => c.itens.some((p) => p.com === q));
    const comPrazo = c.itens.filter((p) => p.prazo).sort((a, b) => a.prazo.localeCompare(b.prazo));
    c.total = c.itens.length;
    c.vencidas = c.itens.filter((p) => p.vencida).length;
    c.com = quem.join(' e ');
    c.proximoPrazo = comPrazo.length ? comPrazo[0].prazo : '';
    c.dias = comPrazo.length ? comPrazo[0].dias : null;
  });
  return mapa;
}

// ---------- com quem está o caso e o próximo prazo ----------

const PEND_ENCERRADO = 'Encerrado';
const PEND_SEM_REGISTRO = 'Sem pendência registrada';
// Ordem em que os donos aparecem em filtros e resumos.
const PEND_DONOS = ['UT', 'Clube', 'Presidência', 'Relator', 'Turma', 'Plenário', 'Comissão Especial', PEND_SEM_REGISTRO, PEND_ENCERRADO];

// Cor da etiqueta de cada dono (classes que existem em todas as telas).
function pendDonoCor(com) {
  if (com === 'UT') return 'purple';
  if (com === 'Clube') return 'orange';
  if (com === PEND_ENCERRADO) return 'green';
  if (com === PEND_SEM_REGISTRO) return 'neutral';
  return 'blue'; // quem decide: Presidência, Relator, Turma, Plenário, Comissão Especial
}

// Sanções em prazo de regularização (o clube ainda pode regularizar), por
// caso: Map caso → [{ rotulo, ate ('aaaa-mm-dd' ou '') }]. Vem do motor de
// sanções, quando carregado.
function pendSancoesEmRegularizacao(hojeIso) {
  const mapa = new Map();
  if (typeof sxSancoesLancadas !== 'function' || typeof sxMontar !== 'function' || typeof caseSummaries !== 'function') return mapa;
  let linhas = [];
  try { linhas = sxSancoesLancadas(typeof sxDados === 'function' ? sxDados() : sxMontar(caseSummaries()), hojeIso).linhas || []; } catch (e) { return mapa; }
  linhas.filter((l) => l.status === 'em_prazo').forEach((l) => {
    const k = String(l.caso);
    if (!mapa.has(k)) mapa.set(k, []);
    mapa.get(k).push({ rotulo: l.rotulo || '', ate: pendIso(l.ate) });
  });
  return mapa;
}

function pendCasoFinalizado(rows, statusDoCaso) {
  const st = statusDoCaso ? statusDoCaso(rows) : (typeof opStatusCaso === 'function' ? opStatusCaso(rows) : ((rows.find((r) => r.statusCaso) || {}).statusCaso || ''));
  return normStatus(st).includes('finalizado');
}

// Situação de cada caso: Map caso → {
//   caso, com, rotulo, outros, aviso, principal, itens,
//   proximoPrazo ('aaaa-mm-dd' ou ''), dias, prazoDe ('etapa'|'tarefa'|'sancao'|'') }
//
// COM QUEM ESTÁ (com), pela ordem:
//   1. tarefa do clube (prazo dele ainda correndo, ou responsável "Clube"):
//      Clube, mesmo com etapa pendente ao lado (ex.: parecer já aberto na UT
//      durante a defesa);
//   2. a primeira etapa pendente na ordem do fluxo: o dono dela;
//   3. a tarefa aberta de prazo mais próximo: o dono dela (UT);
//   4. sem nada aberto: 'Encerrado' se o caso está finalizado; 'Clube' se há
//      sanção em prazo de regularização; senão 'Sem pendência registrada'.
// Caso finalizado com pendência aberta nunca aparece como Encerrado: fica com
// o dono da pendência e leva um `aviso`.
// `outros`: demais donos com pendência aberta no caso; o Clube entra também
// quando há sanção em regularização sem tarefa aberta cobrindo.
//
// PRÓXIMO PRAZO: o mais próximo entre as pendências do caso. O prazo de
// regularização da sanção entra quando o caso não tem tarefa aberta (e não
// está encerrado).
//
// opts: { etapas, tarefas, hojeIso, itens, sancoes (Map), statusDoCaso(rows) }.
function pendSituacoes(opts = {}) {
  const linhas = Array.isArray(opts.etapas) ? opts.etapas : (typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : []);
  const hoje = opts.hojeIso || pendHojeIso();
  const itens = opts.itens || pendencias({ etapas: opts.etapas, tarefas: opts.tarefas, hojeIso: hoje });
  const porCaso = pendenciasPorCaso(itens);
  const sancoes = opts.sancoes || pendSancoesEmRegularizacao(hoje);
  const grupos = new Map();
  linhas.forEach((row) => { if (!row) return; const k = pendCasoDaEtapa(row); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(row); });
  porCaso.forEach((pc, k) => { if (!grupos.has(k)) grupos.set(k, []); }); // tarefa de caso sem etapa na lista
  const ordem = (p) => Number((p.row && (p.row.ordem ?? p.row.ordemLabel)) || 0) || 0;
  const porPrazo = (a, b) => (a.prazo || '9999').localeCompare(b.prazo || '9999');
  const mapa = new Map();
  grupos.forEach((rows, caso) => {
    const its = porCaso.has(caso) ? porCaso.get(caso).itens : [];
    const finalizado = rows.length ? pendCasoFinalizado(rows, opts.statusDoCaso) : false;
    const tarefasAbertas = its.filter((p) => p.tipo === 'Tarefa');
    const doClube = tarefasAbertas.filter((p) => p.dono === 'Clube').sort(porPrazo)[0];
    const etapaPendente = its.filter((p) => p.tipo === 'Etapa').sort((a, b) => ordem(a) - ordem(b))[0];
    const principal = doClube || etapaPendente || [...tarefasAbertas].sort(porPrazo)[0] || null;
    const sanc = sancoes.get(String(caso)) || [];
    let com; let rotulo;
    if (principal) {
      com = principal.dono;
      const nomeEtapa = (principal.row && principal.row.etapa) || (principal.tarefa && principal.tarefa.nome_etapa) || 'etapa';
      if (principal.tipo === 'Etapa') rotulo = nomeEtapa;
      else if (com === 'Clube' && principal.prazoDoClube === 'defesa') rotulo = 'Prazo de defesa do clube';
      else if (com === 'Clube' && principal.prazoDoClube === 'decisao') rotulo = 'Prazo do clube após a decisão';
      else if (principal.prazoDoClube && principal.vencida) rotulo = principal.prazoDoClube === 'defesa' ? 'Prazo de defesa do clube vencido' : 'Prazo do clube após a decisão vencido';
      else rotulo = `Tarefa em ${nomeEtapa}`;
    } else if (finalizado) { com = PEND_ENCERRADO; rotulo = 'Caso encerrado'; }
    else if (sanc.length) { com = 'Clube'; rotulo = 'Regularização da sanção'; }
    else { com = PEND_SEM_REGISTRO; rotulo = PEND_SEM_REGISTRO; }
    // próximo prazo
    const candidatos = its.filter((p) => p.prazo).map((p) => ({ prazo: p.prazo, de: p.tipo === 'Etapa' ? 'etapa' : 'tarefa' }));
    if (!tarefasAbertas.length && com !== PEND_ENCERRADO) sanc.filter((x) => x.ate).forEach((x) => candidatos.push({ prazo: x.ate, de: 'sancao' }));
    candidatos.sort((a, b) => a.prazo.localeCompare(b.prazo));
    const prox = candidatos[0] || null;
    // Sanção em regularização sem tarefa aberta cobrindo: o clube também tem
    // o que fazer no caso, mesmo que ele esteja com outro dono.
    const clubeDeve = sanc.length > 0 && !tarefasAbertas.length && com !== PEND_ENCERRADO;
    mapa.set(caso, {
      caso, com, rotulo, principal, itens: its,
      outros: PEND_DONOS.filter((d) => d !== com && (its.some((p) => p.dono === d) || (d === 'Clube' && clubeDeve))),
      aviso: finalizado && its.length ? `Caso finalizado com ${tarefasAbertas.length ? 'tarefa' : 'etapa'} aberta` : '',
      proximoPrazo: prox ? prox.prazo : '', dias: prox ? pendDias(prox.prazo, hoje) : null, prazoDe: prox ? prox.de : '',
    });
  });
  return mapa;
}

// Situação de um caso só (para a página do caso).
function pendSituacaoDoCaso(caso, opts) {
  return pendSituacoes(opts).get(String(caso)) || { caso: String(caso), com: PEND_SEM_REGISTRO, rotulo: PEND_SEM_REGISTRO, outros: [], aviso: '', principal: null, itens: [], proximoPrazo: '', dias: null, prazoDe: '' };
}

// "Vence em 3 dias", "Vencido há 2 dias", "Vence hoje", "Sem prazo".
function pendPrazoTexto(sit) {
  if (!sit || !sit.proximoPrazo) return 'Sem prazo';
  const d = sit.dias; const data = pendBr(sit.proximoPrazo);
  const quando = d < 0 ? `vencido há ${pendPlural(-d, 'dia', 'dias')}` : (d === 0 ? 'vence hoje' : (d === 1 ? 'falta 1 dia' : `faltam ${pendPlural(d, 'dia', 'dias')}`));
  return `${data} · ${quando}${sit.prazoDe === 'sancao' ? ' · regularização da sanção' : ''}`;
}

// ---------- texto dos totais ----------

function pendPlural(n, um, varios) { return `${Number(n || 0).toLocaleString('pt-BR')} ${n === 1 ? um : varios}`; }
function pendBr(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; }

// Os dois números numa frase. `primeiro`: 'pendencias' (telas por item, como
// o Início: "113 pendências em 58 casos") ou 'casos' (telas por caso, como
// Processos e Julgamentos: "58 casos com pendência, 113 pendências").
function pendTextoTotal(resumo, primeiro = 'pendencias') {
  const r = resumo || pendenciasResumo([]);
  if (!r.pendencias) return 'Nenhuma pendência';
  return primeiro === 'casos'
    ? `${pendPlural(r.casos, 'caso com pendência', 'casos com pendência')}, ${pendPlural(r.pendencias, 'pendência', 'pendências')}`
    : `${pendPlural(r.pendencias, 'pendência', 'pendências')} em ${pendPlural(r.casos, 'caso', 'casos')}`;
}

function pendTextoVencidas(resumo, primeiro = 'pendencias') {
  const r = resumo || pendenciasResumo([]);
  if (!r.vencidas) return 'nenhuma vencida';
  return primeiro === 'casos'
    ? `${pendPlural(r.casosVencidos, 'caso com prazo vencido', 'casos com prazo vencido')}, ${pendPlural(r.vencidas, 'pendência vencida', 'pendências vencidas')}`
    : `${pendPlural(r.vencidas, 'vencida', 'vencidas')} em ${pendPlural(r.casosVencidos, 'caso', 'casos')}`;
}

// Faixa com os totais de TODA a equipe, igual em todas as telas (muda só a
// ordem dos dois números). No Dossiê a faixa é a do clube aberto: `titulo` diz
// o escopo e `equipe` (todas as pendências) acrescenta o total da equipe.
function pendFaixaTotaisHtml(itens, { primeiro = 'pendencias', titulo = 'Pendências da equipe', equipe = null } = {}) {
  const r = pendenciasResumo(itens);
  const e = typeof esc === 'function' ? esc : (x) => String(x);
  const quem = (rotulo, q) => `<span class="pend-faixa-quem"><b>${e(rotulo)}</b> ${e(primeiro === 'casos' ? `${pendPlural(q.casos, 'caso', 'casos')}, ${pendPlural(q.pendencias, 'pendência', 'pendências')}` : `${pendPlural(q.pendencias, 'pendência', 'pendências')} em ${pendPlural(q.casos, 'caso', 'casos')}`)}</span>`;
  return `<div class="pend-faixa" role="status" data-pend-faixa data-pend-pendencias="${r.pendencias}" data-pend-casos="${r.casos}" data-pend-vencidas="${r.vencidas}" data-pend-casos-vencidos="${r.casosVencidos}">
      <span class="pend-faixa-titulo">${e(titulo)}</span>
      <strong class="pend-faixa-total">${e(pendTextoTotal(r, primeiro))}</strong>
      <span class="pend-faixa-vencidas${r.vencidas ? ' tem' : ''}">${e(pendTextoVencidas(r, primeiro))}</span>
      ${r.pendencias ? `${quem('Com a ANRESF', r.anresf)}${quem('Com o clube', r.clube)}` : ''}
      ${equipe ? `<span class="pend-faixa-equipe">Equipe toda: ${e(pendTextoTotal(pendenciasResumo(equipe), primeiro))}</span>` : ''}
    </div>`;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { pendencias, pendenciasResumo, pendenciasPorCaso, pendSituacoes, pendSituacaoDoCaso, pendTipoAto, pendPrazoDoClube, pendStatusDaEtapa, pendTarefaAberta, pendIso, pendDias, pendTextoTotal, pendTextoVencidas, pendFaixaTotaisHtml };
}
