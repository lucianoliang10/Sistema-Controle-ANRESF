// Cobrança e prazos das sanções que dependem do clube.
//
// Cada sanção aplicada em 1ª instância (js/sancao-estruturada.js) que exige
// algo do clube vira um ITEM DE COBRANÇA:
//   * multa (direta ou condicional);
//   * transfer ban, exclusão do PARF-B e retenção de receitas condicionais.
// O item tem um bloco de cumprimento, calculado a partir das etapas do caso:
//   * inicio: data da notificação, o envio (data_envio) da Ordem de
//     Cumprimento ou, sem ela, do acórdão. Sem envio, fica o alerta;
//   * prazo: dias e contagem (úteis ou corridos), do texto da sanção ou da
//     Ordem; a Ordem de multa sem prazo vale 10 dias úteis. Sem contagem no
//     texto, conta em dias úteis (RI, art. 34, § 2º): começa no 1º dia útil
//     depois da notificação e, se terminar em dia não útil, passa para o
//     próximo dia útil. Dias úteis pelo calendário de js/prazo-calculo.js;
//   * vencimento, nesta ordem: o corrigido à mão (sancoes_cobranca); o
//     "Regularizar até" da linha da sanção por categoria (o mais próximo entre
//     as linhas em aberto); o calculado do prazo do texto ou da Ordem; ou
//     nenhum. O "Prazo final" da etapa não entra: ele é o prazo da etapa;
//   * certificação: a de Cumprimento encerra o item quando alcança todas as
//     linhas dele (sem categoria ou com "Todas", alcança todas); a de
//     Descumprimento vale para o item quando alcança alguma linha dele;
//   * status: em_prazo | vence_em_breve (7 dias ou menos) |
//     vencido_sem_comprovacao | pago | cumprido | executado | suspenso;
//   * pagamentos (só multa): os registrados à mão e, sem eles, o "quanto já
//     foi pago" da Ordem de Cumprimento (arrecadação), sem data;
//   * vinculos: as etapas que alimentam o item.
// O que é digitado à mão (pagamento, vencimento, notificação, prazo) vem de
// /api/cobranca, por item (chave "etapa da decisão:tipo"), com autor e data.
//
// Usa funções globais de js/sancao-estruturada.js, js/panels/operacional.js,
// js/arrecadacao.js e js/prazo-calculo.js.

const CB_STATUS = {
  vencido_sem_comprovacao: 'Vencido sem comprovação',
  vence_em_breve: 'Vence em breve',
  em_prazo: 'Em prazo',
  suspenso: 'Suspenso',
  pago: 'Pago',
  cumprido: 'Cumprido',
  executado: 'Executado',
};
const CB_ORDEM_STATUS = Object.keys(CB_STATUS);
const CB_ABERTOS = ['vencido_sem_comprovacao', 'vence_em_breve', 'em_prazo'];
const CB_DIAS_ALERTA = 7;
const CB_PRAZO_ORDEM = { dias: 10, contagem: 'uteis' }; // recolhimento da multa da Ordem
const CB_TIPOS_CONDICIONAIS = ['transfer_ban', 'exclusao_parfb', 'retencao_receitas'];
const CB_CONTAGENS = { uteis: 'dias úteis', corridos: 'dias corridos', meses: 'meses' };

// ---------- datas ----------

// "dd/mm/aaaa" ou "aaaa-mm-dd" → "aaaa-mm-dd" ('' se não for data).
function cbIso(valor) {
  const t = String(valor || '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}
function cbBr(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; }
function cbData(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
function cbParaIso(d) { return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : ''; }
function cbDiasEntre(deIso, ateIso) {
  const a = cbData(deIso); const b = cbData(ateIso);
  return a && b ? Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000) : null;
}
function cbHojeIso() { return cbParaIso(new Date()); }
function cbDiaUtil(d) { return typeof prazoEhDiaUtil === 'function' ? prazoEhDiaUtil(d) : (d.getDay() !== 0 && d.getDay() !== 6); }
// O próprio dia, se útil; senão o próximo dia útil.
function cbProximoUtil(iso) {
  const d = cbData(iso);
  if (!d) return '';
  while (!cbDiaUtil(d)) d.setDate(d.getDate() + 1);
  return cbParaIso(d);
}

// Vencimento pela regra do RI, art. 34, § 2º.
//   * úteis: conta só dias úteis, a partir do dia seguinte à notificação;
//   * corridos: começa no 1º dia útil depois da notificação, conta dias
//     corridos e, se cair em dia não útil, passa para o próximo dia útil;
//   * meses: mesmo dia do mês, N meses depois, empurrado para dia útil.
function cbCalcularVencimento(inicioIso, dias, contagem) {
  const base = cbData(inicioIso);
  const n = Number(dias);
  if (!base || !Number.isFinite(n) || n <= 0) return '';
  if (contagem === 'meses') return cbProximoUtil(cbParaIso(new Date(base.getFullYear(), base.getMonth() + n, base.getDate())));
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  if (contagem === 'corridos') {
    d.setDate(d.getDate() + 1);
    while (!cbDiaUtil(d)) d.setDate(d.getDate() + 1); // 1º dia útil = dia 1
    d.setDate(d.getDate() + n - 1);
    return cbProximoUtil(cbParaIso(d));
  }
  let faltam = n;
  while (faltam > 0) { d.setDate(d.getDate() + 1); if (cbDiaUtil(d)) faltam -= 1; }
  return cbParaIso(d);
}

// "45 dias corridos" → { dias: 45, contagem: 'corridos' }; "10 dias" → úteis.
function cbLerPrazo(texto) {
  const t = String(texto || '');
  const m = t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/(\d+)\s*(dias?|mes|meses)\s*(uteis|corridos)?/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!n) return null;
  if (m[2].startsWith('mes')) return { dias: n, contagem: 'meses', explicito: true };
  return { dias: n, contagem: m[3] === 'corridos' ? 'corridos' : 'uteis', explicito: Boolean(m[3]) };
}
function cbTextoPrazo(p) { return p ? `${p.dias} ${p.contagem === 'meses' ? (p.dias === 1 ? 'mês' : 'meses') : CB_CONTAGENS[p.contagem]}` : ''; }

// ---------- etapas do processo ----------

function cbRotuloEtapa(row) { return row ? `${row.etapa}${row.id ? ` ${String(row.id).trim()}` : ''}` : ''; }
function cbDataEtapa(row) { return cbIso(row && (row.dataEnvio || row.dataEtapa)); }
const cbEhAdmissao = (row) => typeof arrTipoEtapa === 'function' && arrTipoEtapa(row.etapa) === 'recurso';
const cbEhOrdem = (row) => typeof arrTipoEtapa === 'function' && arrTipoEtapa(row.etapa) === 'cumprimento';
const cbDepois = (a, b) => (typeof sxAntes === 'function' ? sxAntes(a, b) : (Number(a.ordem) || 0) < (Number(b.ordem) || 0));

// Suspensão: Admissão de Recurso com efeito suspensivo ainda sem julgamento,
// ou Decisão da Presidência que suspende a exigibilidade.
function cbSuspensao(p, decisaoRow) {
  const julgados = p.filhos.filter((f) => f.papel === 'recurso' && isFinalizada(f.row)).map((f) => f.row);
  const admissao = p.rows.filter((r) => cbEhAdmissao(r) && cbDepois(decisaoRow, r) && isFinalizada(r))
    .find((r) => { const d = typeof arrDaLinha === 'function' ? arrDaLinha(r) : null; return d && d.efeito === 'suspensivo' && !julgados.some((j) => cbDepois(r, j)); });
  if (admissao) return { row: admissao, motivo: 'Recurso admitido com efeito suspensivo' };
  const presid = p.rows.find((r) => normStatus(r.etapa).includes('presidencia') && cbDepois(decisaoRow, r) && isFinalizada(r) && /suspen/.test(normStatus(r.sancao || '')) && !/revog|levant|cessa/.test(normStatus(r.sancao || '')));
  return presid ? { row: presid, motivo: 'Decisão que suspende a exigibilidade' } : null;
}

// Efeito registrado em cada Admissão de Recurso (para a linha do tempo).
function cbEfeitoAdmissao(row) {
  const d = typeof arrDaLinha === 'function' ? arrDaLinha(row) : null;
  return d && d.efeito === 'suspensivo' ? 'efeito suspensivo' : (d && d.efeito === 'devolutivo' ? 'só efeito devolutivo' : 'efeito não informado (vale só devolutivo)');
}

// ---------- um item ----------

function cbItem(p, d, it, manual, hojeIso) {
  const ehMulta = it.tipo === 'multa';
  const chave = `${d.row.etapa_banco_id}:${it.tipo}`;
  const m = manual || {};
  const pend = [];
  // Fase: recolhimento (multa exigível) ou regularização (medida condicional).
  const executadaPor = it.executadaPor || null;
  const ordemDaMulta = ehMulta ? (executadaPor && cbEhOrdem(executadaPor) ? executadaPor
    : p.filhos.map((f) => f.row).find((r) => cbEhOrdem(r) && !sxEhAguardando(r) && typeof arrDaLinha === 'function' && arrDaLinha(r) && arrDaLinha(r).multa)) : null;
  const recolhimento = ehMulta && (it.modalidade === 'direta' || it.situacao === 'executada');
  const base = recolhimento && ordemDaMulta ? ordemDaMulta : d.row;
  if (recolhimento && !ordemDaMulta) pend.push('sem Ordem de Cumprimento');

  // Notificação.
  let inicio = { data: '', origem: '' };
  if (m.notificacao && m.notificacao.data) inicio = { data: m.notificacao.data, origem: 'informada à mão', autor: m.notificacao.autor, em: m.notificacao.em };
  else if (cbIso(base.enviadaEm)) inicio = { data: cbIso(base.enviadaEm), origem: `envio ${base === d.row ? 'do acórdão' : 'da Ordem de Cumprimento'}` };

  // Prazo.
  let prazo = null;
  if (m.prazo && m.prazo.dias) prazo = { dias: m.prazo.dias, contagem: m.prazo.contagem || 'uteis', origem: 'informado à mão', autor: m.prazo.autor, em: m.prazo.em };
  else if (base !== d.row) {
    const doTexto = cbLerPrazo(base.sancao);
    prazo = doTexto ? { ...doTexto, origem: 'texto da Ordem de Cumprimento' } : { ...CB_PRAZO_ORDEM, origem: 'padrão da Ordem de multa' };
  } else {
    const doTexto = cbLerPrazo(it.prazo);
    if (doTexto) prazo = { ...doTexto, origem: doTexto.explicito ? 'texto da sanção' : 'texto da sanção, contado em dias úteis (RI, art. 34, § 2º)' };
  }

  // Certificações de Cumprimento que alcançam o item, e as linhas cumpridas.
  const certsCumprimento = p.certificacoes.filter((r) => isFinalizada(r) && cbDepois(d.row, r) && sxCertificacaoAlcanca(r, it));
  const linhas = it.linhas || [];
  const linhaCumprida = (l) => l.situacao === 'sem_efeito' || certsCumprimento.some((r) => { const cats = sxCategoriasCertificacao(r); return !cats || cats.has(l.chave); });
  const linhasAbertas = linhas.filter((l) => !linhaCumprida(l));
  const cumpridoTodo = certsCumprimento.length > 0 && (!linhas.length || !linhasAbertas.length);

  // Vencimento: à mão > "Regularizar até" da linha > calculado > nenhum.
  const calculado = prazo && inicio.data ? cbCalcularVencimento(inicio.data, prazo.dias, prazo.contagem) : '';
  const regularizar = sxRegularizarAte({ linhas: linhasAbertas.length || !linhas.length ? linhasAbertas : linhas });
  const deLinha = regularizar ? {
    data: regularizar.data,
    origem: `regularizar até · ${regularizar.linha.rotulo} · ${regularizar.linha.decisao ? cbRotuloEtapa(regularizar.linha.decisao) : 'decisão'}`,
    linha: regularizar.linha, outras: regularizar.outras,
  } : null;
  let vencimento = { data: '', origem: '' };
  if (m.vencimento && m.vencimento.data) vencimento = { data: m.vencimento.data, origem: 'corrigido à mão', autor: m.vencimento.autor, em: m.vencimento.em, motivo: m.vencimento.motivo || '', calculado: (deLinha && deLinha.data) || calculado };
  else if (deLinha) vencimento = { ...deLinha, calculado };
  else if (calculado) vencimento = { data: calculado, origem: `${cbTextoPrazo(prazo)} a partir de ${cbBr(inicio.data)} (${prazo.origem})` };

  // Valor e pagamentos (só multa).
  const valor = ehMulta ? (it.diaria ? null : (it.valorExecutado || it.valor || (ordemDaMulta && arrDaLinha(ordemDaMulta) ? arrDaLinha(ordemDaMulta).multa : null) || null)) : null;
  if (ehMulta && it.diaria) pend.push('multa diária: valor total a definir');
  else if (ehMulta && !valor) pend.push('multa sem valor');
  let pagamentos = Array.isArray(m.pagamentos) ? m.pagamentos.map((x) => ({ ...x, origem: 'registrado' })) : [];
  if (ehMulta && !pagamentos.length && ordemDaMulta) {
    const doOc = arrDaLinha(ordemDaMulta);
    if (doOc && doOc.multaPaga > 0) pagamentos = [{ id: 'arrecadacao', data: '', valor: doOc.multaPaga, origem: 'arrecadação da Ordem de Cumprimento', comprovante: null }];
  }
  const pago = pagamentos.reduce((s, x) => s + (Number(x.valor) || 0), 0);
  const saldo = valor ? Math.max(Math.round((valor - pago) * 100) / 100, 0) : 0;
  const pagoEm = pagamentos.map((x) => x.data).filter(Boolean).sort().pop() || '';

  // Certificações, Ordem e recurso.
  const certificacao = cumpridoTodo ? certsCumprimento[certsCumprimento.length - 1] : null;
  if (certsCumprimento.length && !cumpridoTodo) pend.push(`cumprimento certificado só em parte (${linhas.filter(linhaCumprida).map((l) => l.rotulo).join(', ')}); falta ${linhasAbertas.map((l) => l.rotulo).join(', ')}`);
  const descumprimento = (p.descumprimentos || []).find((r) => cbDepois(d.row, r) && sxCertificacaoAlcanca(r, it));
  const suspensao = cbSuspensao(p, d.row);

  let status;
  let encerradoEm = '';
  if (suspensao) status = 'suspenso';
  else if (recolhimento) {
    if (valor && pago >= valor - 0.5) { status = 'pago'; encerradoEm = pagoEm; }
  } else if (!ehMulta && it.situacao === 'executada') { status = 'executado'; encerradoEm = cbIso(it.executadaEm); }
  else if (certificacao || (it.situacao === 'sem_efeito' && it.motivo === 'cumprimento')) {
    status = 'cumprido'; encerradoEm = certificacao ? cbDataEtapa(certificacao) : '';
    if (descumprimento && certificacao && cbDepois(certificacao, descumprimento)) pend.push(`${isFinalizada(descumprimento) ? 'Certificação de Descumprimento' : 'Certificação de Descumprimento em aberto'} depois da de Cumprimento (${cbRotuloEtapa(descumprimento)})`);
  }
  else if (descumprimento) {
    status = 'vencido_sem_comprovacao';
    pend.push(isFinalizada(descumprimento) ? 'Descumprimento certificado; falta a Ordem de Cumprimento' : 'Certificação de Descumprimento em aberto');
  }
  const dias = vencimento.data ? cbDiasEntre(hojeIso, vencimento.data) : null;
  if (!status) {
    if (dias === null) status = 'em_prazo';
    else if (dias < 0) status = 'vencido_sem_comprovacao';
    else if (dias <= CB_DIAS_ALERTA) status = 'vence_em_breve';
    else status = 'em_prazo';
  }
  const aberto = CB_ABERTOS.includes(status);
  if (aberto && !inicio.data && !vencimento.data) pend.push('sem data de notificação');
  if (aberto && !prazo && !vencimento.data) pend.push('sem prazo');

  // Vínculos e linha do tempo.
  const vinculos = [{ papel: 'Decisão', row: d.row }];
  const categorias = (r) => { const cats = sxCategoriasCertificacao(r); return cats ? ` · ${linhas.filter((l) => cats.has(l.chave)).map((l) => l.rotulo).join(', ') || 'outras categorias'}` : ''; };
  p.certificacoes.filter((r) => sxCertificacaoAlcanca(r, it)).forEach((r) => vinculos.push({ papel: `Certificação de Cumprimento${categorias(r)}`, row: r }));
  (p.descumprimentos || []).filter((r) => sxCertificacaoAlcanca(r, it)).forEach((r) => vinculos.push({ papel: `Certificação de Descumprimento${categorias(r)}`, row: r }));
  p.filhos.forEach((f) => { if (cbEhOrdem(f.row) || f.row === executadaPor) vinculos.push({ papel: cbEhOrdem(f.row) ? 'Ordem de Cumprimento' : 'Execução', row: f.row }); });
  p.rows.filter((r) => cbEhAdmissao(r) && cbDepois(d.row, r)).forEach((r) => vinculos.push({ papel: `Admissão de Recurso (${cbEfeitoAdmissao(r)})`, row: r }));
  p.filhos.filter((f) => f.papel === 'recurso').forEach((f) => vinculos.push({ papel: 'Recurso', row: f.row }));
  if (suspensao && !vinculos.some((v) => v.row === suspensao.row)) vinculos.push({ papel: 'Suspensão', row: suspensao.row });

  const eventos = vinculos.map((v) => ({ data: cbDataEtapa(v.row), titulo: v.papel, texto: `${cbRotuloEtapa(v.row)}${isFinalizada(v.row) ? '' : ` · ${v.row.statusEtapa || 'em aberto'}`}`, row: v.row }));
  if (inicio.data) eventos.push({ data: inicio.data, titulo: 'Notificação', texto: inicio.origem });
  if (vencimento.data) eventos.push({ data: vencimento.data, titulo: 'Vencimento', texto: vencimento.origem });
  pagamentos.forEach((x) => eventos.push({ data: x.data || '', titulo: 'Pagamento', texto: `R$ ${Number(x.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} · ${x.origem}${x.autor ? ` · por ${x.autor}` : ''}`, pagamento: x }));
  const linhaDoTempo = eventos.sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999'));

  return {
    chave, etapaId: d.row.etapa_banco_id, caso: p.caso, clube: p.clube, serie: p.serie, origem: p.origem, processo: p.rotulo,
    decisao: d, item: it, tipo: it.tipo, modalidade: it.modalidade, fase: recolhimento ? 'recolhimento' : 'regularizacao',
    base, ordem: ordemDaMulta, inicio, prazo, vencimento, valor, pagamentos, pago, saldo, pagoEm,
    status, aberto, dias, encerradoEm, suspensao, certificacao, descumprimento, pendencias: pend, vinculos, linhaDoTempo,
    linhas: linhas.map((l) => ({ ...l, cumprida: linhaCumprida(l) })), situacaoPor: it.certificadaPor || it.descumprimentoPor || certificacao || descumprimento || certsCumprimento[certsCumprimento.length - 1] || null,
    historico: Array.isArray(m.historico) ? m.historico : [],
  };
}

// ---------- todos ----------

// Itens de cobrança de tudo o que o motor montou (sxMontar). `manuais`:
// Map chave → registro de /api/cobranca.
function cbMontar(montado, manuais = new Map(), hojeIso = cbHojeIso()) {
  const itens = [];
  (montado.processos || []).forEach((p) => {
    const d = p.vigente;
    if (!d || d.substituida) return;
    d.itens.forEach((it) => {
      if (!it.situacao) return;
      if (it.situacao === 'sem_efeito' && it.motivo !== 'cumprimento') return; // afastada em recurso ou substituída
      const entra = it.tipo === 'multa' || (it.modalidade === 'condicional' && CB_TIPOS_CONDICIONAIS.includes(it.tipo));
      if (!entra) return;
      itens.push(cbItem(p, d, it, manuais.get(`${d.row.etapa_banco_id}:${it.tipo}`), hojeIso));
    });
  });
  return itens;
}

// Multas: exigíveis (fase de recolhimento e não suspensas), pagas, em aberto
// e vencidas.
function cbResumoMultas(itens) {
  const exig = itens.filter((x) => x.tipo === 'multa' && x.fase === 'recolhimento' && x.status !== 'suspenso' && x.valor);
  const soma = (l, k) => Math.round(l.reduce((s, x) => s + (Number(x[k]) || 0), 0) * 100) / 100;
  const abertas = exig.filter((x) => x.saldo > 0);
  const vencidas = abertas.filter((x) => x.status === 'vencido_sem_comprovacao');
  return {
    exigiveis: soma(exig, 'valor'), pagas: soma(exig, 'pago'), emAberto: soma(abertas, 'saldo'), vencidas: soma(vencidas, 'saldo'),
    n: { exigiveis: exig.length, abertas: abertas.length, vencidas: vencidas.length, pagas: exig.filter((x) => x.status === 'pago').length },
    suspensas: soma(itens.filter((x) => x.tipo === 'multa' && x.status === 'suspenso'), 'valor'),
  };
}

// As três listas da faixa "Cobrança e prazos".
function cbListas(itens, hojeIso = cbHojeIso()) {
  const vencidos = itens.filter((x) => x.status === 'vencido_sem_comprovacao').sort((a, b) => (a.dias ?? 0) - (b.dias ?? 0));
  const proximos = itens.filter((x) => (x.status === 'em_prazo' || x.status === 'vence_em_breve') && x.dias !== null && x.dias >= 0 && x.dias <= 15).sort((a, b) => a.dias - b.dias);
  const encerrados = itens.filter((x) => (x.status === 'pago' || x.status === 'cumprido') && x.encerradoEm && cbDiasEntre(x.encerradoEm, hojeIso) !== null && cbDiasEntre(x.encerradoEm, hojeIso) <= 30 && cbDiasEntre(x.encerradoEm, hojeIso) >= 0)
    .sort((a, b) => b.encerradoEm.localeCompare(a.encerradoEm));
  return { vencidos, proximos, encerrados };
}

// "vencida há 22 dias", "vence em 12/12", "paga em 03/11", "cumprido".
function cbTextoSituacao(x) {
  const fem = x.tipo === 'multa' || x.tipo === 'exclusao_parfb' || x.tipo === 'retencao_receitas';
  const a = fem ? 'a' : 'o';
  if (x.status === 'pago') return `${x.tipo === 'multa' ? 'paga' : 'pago'}${x.pagoEm ? ` em ${cbBr(x.pagoEm).slice(0, 5)}` : ''}`;
  if (x.status === 'cumprido') return `cumprid${a}${x.encerradoEm ? ` em ${cbBr(x.encerradoEm).slice(0, 5)}` : ''}`;
  if (x.status === 'executado') return `executad${a}${x.encerradoEm ? ` em ${cbBr(x.encerradoEm).slice(0, 5)}` : ''}`;
  if (x.status === 'suspenso') return `suspens${a} (recurso)`;
  if (x.dias === null) return x.pendencias.includes('sem Ordem de Cumprimento') ? 'sem vencimento, sem Ordem' : 'sem vencimento';
  if (x.dias < 0) return `vencid${a} há ${-x.dias} ${x.dias === -1 ? 'dia' : 'dias'}`;
  if (x.dias === 0) return x.vencimento.linha ? 'regularizar até hoje' : 'vence hoje';
  // Data do "Regularizar até" da decisão: com o ano, como na decisão.
  if (x.vencimento.linha) return `regularizar até ${cbBr(x.vencimento.data)}`;
  return `vence em ${cbBr(x.vencimento.data).slice(0, 5)}`;
}

// Situação de uma linha da decisão: a dada à mão ("Sanções do caso") ou a
// calculada pelas etapas.
function cbSituacaoLinha(l) {
  if (l.definidaAMao && typeof SX_STATUS_MANUAL !== 'undefined' && SX_STATUS_MANUAL[l.manual]) return `${SX_STATUS_MANUAL[l.manual].rotulo.toLowerCase()}, definida à mão`;
  if (l.cumprida) return `cumprida${l.certificadaPor ? ` · ${cbRotuloEtapa(l.certificadaPor)}` : ''}`;
  return l.situacao === 'executada' ? 'executada' : 'em aberto';
}

// Linhas do item para o painel e o detalhe: "Empregados: regularizar até
// 13/11/2026 · cumprida (Certificação de Cumprimento 012/2026)".
function cbTextoLinhas(x) {
  return (x.linhas || []).map((l) => {
    const sit = cbSituacaoLinha(l);
    return `${l.rotulo}: ${l.ate ? `regularizar até ${cbBr(l.ate)}` : 'sem data'} · ${sit}`;
  });
}

// Texto curto para a Diretoria (WhatsApp ou e-mail).
function cbResumoDiretoria(itens, { hojeIso = cbHojeIso(), recursosPendentes = [] } = {}) {
  const reais = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
  const r = cbResumoMultas(itens);
  const linhas = [`*Sanções: cobrança e prazos* (${cbBr(hojeIso)})`, '', `*Multas:* exigíveis ${reais(r.exigiveis)} · pagas ${reais(r.pagas)} · em aberto ${reais(r.emAberto)} (vencidas ${reais(r.vencidas)})`];
  const porClube = new Map();
  itens.filter((x) => x.tipo === 'multa' && x.fase === 'recolhimento' && x.valor && x.status !== 'suspenso').forEach((x) => {
    const c = porClube.get(x.clube) || { exig: 0, pago: 0, aberto: 0, vencido: 0 };
    c.exig += x.valor; c.pago += x.pago; c.aberto += x.saldo; if (x.status === 'vencido_sem_comprovacao') c.vencido += x.saldo;
    porClube.set(x.clube, c);
  });
  Array.from(porClube.entries()).sort((a, b) => b[1].aberto - a[1].aberto || a[0].localeCompare(b[0], 'pt-BR')).forEach(([clube, c]) => {
    linhas.push(`• ${clube}: exigível ${reais(c.exig)} · pago ${reais(c.pago)}${c.aberto ? ` · em aberto ${reais(c.aberto)}${c.vencido ? ' (vencida)' : ''}` : ''}`);
  });
  const executadas = itens.filter((x) => x.status === 'executado');
  if (executadas.length) {
    linhas.push('', '*Medidas executadas:*');
    executadas.forEach((x) => linhas.push(`• ${x.clube}: ${SX_TIPOS[x.tipo].rotulo}${x.encerradoEm ? ` (${cbBr(x.encerradoEm)})` : ''}`));
  }
  const suspensos = itens.filter((x) => x.status === 'suspenso');
  if (recursosPendentes.length || suspensos.length) {
    linhas.push('', '*Recursos pendentes:*');
    recursosPendentes.forEach((p) => linhas.push(`• ${p.clube} (Caso ${p.caso})${suspensos.some((x) => x.caso === p.caso) ? ': cobrança suspensa' : ': sem efeito suspensivo'}`));
  }
  const { vencidos, proximos } = cbListas(itens, hojeIso);
  if (vencidos.length) {
    linhas.push('', '*Vencidos sem comprovação:*');
    vencidos.forEach((x) => linhas.push(`• ${x.clube}: ${SX_TIPOS[x.tipo].rotulo}${x.saldo ? ` ${reais(x.saldo)}` : ''}, ${cbTextoSituacao(x)}`));
  }
  if (proximos.length) {
    linhas.push('', '*Próximos vencimentos (15 dias):*');
    proximos.forEach((x) => linhas.push(`• ${x.clube}: ${SX_TIPOS[x.tipo].rotulo}${x.saldo ? ` ${reais(x.saldo)}` : ''}, vence em ${cbBr(x.vencimento.data)}`));
  }
  return linhas.join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CB_STATUS, CB_ORDEM_STATUS, CB_ABERTOS, cbIso, cbBr, cbTextoLinhas, cbCalcularVencimento, cbLerPrazo, cbTextoPrazo, cbMontar, cbResumoMultas, cbListas, cbTextoSituacao, cbResumoDiretoria };
}
