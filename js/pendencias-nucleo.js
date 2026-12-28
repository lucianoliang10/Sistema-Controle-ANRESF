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
// COM QUEM ESTÁ: a etapa diz pelo status (ANRESF ou Clube); a tarefa, pelo
// responsável ("Clube" → Clube; qualquer outro → ANRESF).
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

// Com quem está a tarefa, pelo responsável.
function pendComDaTarefa(tarefa) {
  return normStatus(tarefa && tarefa.responsavel).includes('clube') ? 'Clube' : 'ANRESF';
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
// { chave, tipo: 'Etapa'|'Tarefa', caso, etapaId, tarefaId, com, responsavel,
//   prazo ('aaaa-mm-dd' ou ''), dias, vencida, situacao, row, tarefa }
// situacao: 'vencida' | 'hoje' | 'a-vencer' | 'sem-prazo'.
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
    itens.push({
      chave: `tarefa:${tarefa.id}`, tipo: 'Tarefa', caso: row ? pendCasoDaEtapa(row) : String(tarefa.numero_caso === null || tarefa.numero_caso === undefined ? '' : tarefa.numero_caso),
      etapaId: tarefa.etapa_id === undefined ? null : tarefa.etapa_id, tarefaId: tarefa.id,
      com: pendComDaTarefa(tarefa), responsavel: String(tarefa.responsavel || '').trim(), prazo, dias, vencida: dias !== null && dias < 0, situacao: situacao(dias), row, tarefa,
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
  module.exports = { pendencias, pendenciasResumo, pendenciasPorCaso, pendStatusDaEtapa, pendTarefaAberta, pendComDaTarefa, pendIso, pendDias, pendTextoTotal, pendTextoVencidas, pendFaixaTotaisHtml };
}
