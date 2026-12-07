// Administração › Listas suspensas › Sanções › "Sanções estruturadas": o teste e a
// gravação da leitura estruturada das sanções (js/sancao-estruturada.js).
//
// Antes de gravar qualquer coisa, a seção mostra (modo de teste):
//   * o relatório "texto original → itens", agrupado por texto;
//   * a lista do que ficou ambíguo e não será gravado;
//   * processos e decisões: o total de processos com sanção antes (regra
//     antiga, por sufixo) e agora (um processo por auto), com a diferença caso
//     a caso; as etapas cuja atribuição a um processo ficou ambígua; e a
//     árvore processo → decisões dos casos com mais de uma decisão;
//   * a conferência de transfer ban, multas e exclusão do PARF-B.
// Gravar escreve só as colunas sancoes, desfecho e sancoes_fonte das etapas
// lidas com segurança; o texto `sancao` nunca é alterado. "Desfazer gravação"
// limpa essas três colunas, e a leitura volta a vir do texto.

const SX_MIG_LOTE = 150;
const sxMig = { aberto: '', gravando: false, aviso: null, mostrarTodos: false, arvore: '' };

function sxMigMontado() {
  if (typeof sxDados === 'function') return sxDados();
  return sxMontar(caseSummaries());
}

function sxMigItensTexto(itens) {
  if (!itens.length) return '';
  return itens.map((it) => {
    const partes = [SX_TIPOS[it.tipo].rotulo, it.modalidade === 'condicional' ? 'condicional' : 'direta'];
    if (it.valor) partes.push(it.tipo === 'multa' ? sxReais(it.valor) : `${it.valor} pontos`);
    if (it.prazo) partes.push(it.prazo);
    return partes.join(' · ');
  }).join(' | ');
}

// Relatório agrupado: cada texto diferente uma vez, com quantas etapas e casos.
function sxMigRelatorio(m) {
  const grupos = new Map();
  m.decisoes.forEach((d) => {
    const tipo = d.classe === 'ordem' ? 'ordem' : 'decisao';
    const chave = `${tipo}|${d.leitura.texto}|${tipo === 'ordem' ? JSON.stringify(typeof arrDaLinha === 'function' ? arrDaLinha(d.row) : null) : ''}`;
    if (!grupos.has(chave)) grupos.set(chave, { tipo, texto: d.leitura.texto, itens: d.leitura.itens, desfecho: d.desfecho, prevista: d.prevista, ambiguos: new Set(), notas: new Set(), casos: new Set(), etapas: [], gravadas: 0 });
    const g = grupos.get(chave);
    g.casos.add(d.caso);
    g.etapas.push(d);
    d.ambiguos.forEach((a) => g.ambiguos.add(a));
    d.notas.forEach((n) => g.notas.add(n));
    if (d.leitura.origem === 'gravado') g.gravadas += 1;
  });
  return Array.from(grupos.values()).sort((a, b) => (b.etapas.length - a.etapas.length) || a.texto.localeCompare(b.texto, 'pt-BR'));
}

// Conferência processo a processo, nos termos da sua checagem: transfer ban,
// multas e exclusão do PARF-B. Cada processo conta uma vez por tipo.
function sxMigConferencia(m) {
  const medidas = m.processos.flatMap((p) => p.itens.map((it) => ({ p, it, sit: it.situacao === 'sem_efeito' && it.motivo === 'cumprimento' ? 'cumprida' : it.situacao })));
  const porTipo = (tipo, situacoes) => medidas.filter(({ it, sit }) => it.tipo === tipo && situacoes.includes(sit));
  const linha = ({ p, it }) => `${opCasoTitulo(p.caso)} · ${p.clube} · ${p.rotulo}${it.tipo === 'multa' && (it.valorExecutado || it.valor) ? ` · ${sxReais(it.valorExecutado || it.valor)}` : ''}`;
  const tb = porTipo('transfer_ban', ['executada', 'aplicada', 'em_prazo', 'cumprida']);
  return {
    comSancao: m.totalDepois, antigo: m.totalAntes, diferencas: m.comparacao,
    blocos: [
      { titulo: 'Transfer ban', resumo: `${sxPlural(new Set(tb.map((x) => x.p.clube)).size, 'clube', 'clubes')} com processo`, grupos: [
        ['Em vigor ou executado', porTipo('transfer_ban', ['executada', 'aplicada']).map(linha)],
        ['Condicional em prazo', porTipo('transfer_ban', ['em_prazo']).map(linha)],
        ['Cumprido pelo clube', porTipo('transfer_ban', ['cumprida']).map(linha)],
      ] },
      { titulo: 'Multas', resumo: '', grupos: [
        ['Executadas', porTipo('multa', ['executada']).map(linha)],
        ['Condicionais em prazo', porTipo('multa', ['em_prazo']).map(linha)],
        ['Diretas em vigor', porTipo('multa', ['aplicada']).map(linha)],
      ] },
      { titulo: 'Exclusão do PARF-B', resumo: '', grupos: [
        ['Executada', porTipo('exclusao_parfb', ['executada']).map(linha)],
        ['Condicional em prazo', porTipo('exclusao_parfb', ['em_prazo']).map(linha)],
        ['Em vigor', porTipo('exclusao_parfb', ['aplicada']).map(linha)],
      ] },
    ],
  };
}

// Processos e decisões: antes e depois, atribuição ambígua e as árvores.
function sxMigProcessosHtml(m) {
  const dif = m.comparacao.map((x) => `<tr><td><button type="button" class="sx-mig-abrir" data-sx-mig-caso="${esc(x.caso)}">${esc(opCasoTitulo(x.caso))} · ${esc(x.clube)}</button></td><td class="lst-num">${x.antes.length}</td><td>${esc(x.antes.join('; ') || '—')}</td><td class="lst-num">${x.depois.length}</td><td>${esc(x.depois.join('; ') || '—')}</td></tr>`).join('');
  const atrib = m.atribuicao.map((a) => `<tr><td><button type="button" class="sx-mig-abrir" data-sx-mig-caso="${esc(a.caso)}">${esc(opCasoTitulo(a.caso))} · ${esc(a.clube)}</button></td><td>${esc(a.motivo)}</td></tr>`).join('');
  const arvores = m.arvores.map((r) => {
    const linhas = sxArvore(r);
    const alerta = linhas.some((l) => l.alerta);
    return `<details class="sx-mig-arvore"${sxMig.arvore === String(r.caso) ? ' open' : ''} data-sx-mig-arvore="${esc(r.caso)}"><summary><b>${esc(opCasoTitulo(r.caso))} · ${esc(r.clube)}</b> <small class="lst-dim">${sxPlural(r.processos.length, 'processo', 'processos')} · ${sxPlural(r.processos.filter((p) => p.comSancao).length, 'com sanção', 'com sanção')}</small>${alerta ? ' <span class="op-pill orange">a conferir</span>' : ''}</summary><ul>${linhas.map((l) => `<li class="n${l.nivel}${l.alerta ? ' alerta' : ''}">${esc(l.texto)}</li>`).join('')}</ul></details>`;
  }).join('');
  return `<h4 class="sx-mig-sub">Processos e decisões <small class="lst-dim">cada Auto de Infração é um processo; órgão e relator são de cada decisão</small></h4>
    <div class="sx-mig-conf ${m.comparacao.length ? 'alerta' : 'ok'}"><b>Processos com sanção:</b> ${m.totalDepois} agora · ${m.totalAntes} pela regra antiga (Panorama, que junta os processos pelo sufixo PSS ou PSO). ${m.comparacao.length ? `Diferença em ${sxPlural(m.comparacao.length, 'caso', 'casos')}, abaixo.` : 'Iguais.'}</div>
    ${dif ? `<div class="lst-tabela"><table class="lst-tbl"><thead><tr><th>Caso</th><th class="lst-num">Antes</th><th>Processos com sanção antes</th><th class="lst-num">Agora</th><th>Processos com sanção agora</th></tr></thead><tbody>${dif}</tbody></table></div>` : ''}
    <h4 class="sx-mig-sub">Atribuição ambígua <small class="lst-dim">etapas que a regra ligou a um processo sem certeza. Decida e, se for o caso, ajuste o ramo da etapa no Fluxograma.</small></h4>
    ${atrib ? `<div class="lst-tabela"><table class="lst-tbl"><thead><tr><th>Caso</th><th>O que ficou ambíguo</th></tr></thead><tbody>${atrib}</tbody></table></div>` : '<div class="op-empty">Nenhuma atribuição ambígua.</div>'}
    <h4 class="sx-mig-sub">Casos com mais de uma decisão <small class="lst-dim">${sxPlural(m.arvores.length, 'caso', 'casos')}. Abra para ver processo, decisões, órgão, relator e o efeito de cada uma.</small></h4>
    <div class="sx-mig-arvores">${arvores || '<div class="op-empty">Nenhum.</div>'}</div>`;
}

function sxMigHtml() {
  if (typeof sxMontar !== 'function' || typeof caseSummaries !== 'function') return '';
  const rows = typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
  if (!rows.length) return '<section class="op-card sx-mig"><div class="op-card-body"><div class="op-empty">Carregando as etapas para a leitura das sanções…</div></div></section>';
  const m = sxMigMontado();
  const relatorio = sxMigRelatorio(m);
  const conf = sxMigConferencia(m);
  const gravar = sxParaGravar(m);
  const gravadas = m.decisoes.filter((d) => d.leitura.origem === 'gravado');
  const desatualizadas = m.decisoes.filter((d) => d.leitura.origem === 'texto' && Array.isArray(d.row.sancoes));
  const pendentes = gravar.filter((g) => !gravadas.some((d) => d.row.etapa_banco_id === g.id));
  const adm = typeof perfilAtual === 'function' && perfilAtual() === 'adm';
  const aviso = sxMig.aviso ? `<div class="ind-aviso ${sxMig.aviso.tipo === 'erro' ? 'erro' : 'ok'}" role="status">${esc(sxMig.aviso.texto)}</div>` : '';
  const numero = (n, rotulo, cls = '') => `<div class="sx-mig-num ${cls}"><strong>${Number(n).toLocaleString('pt-BR')}</strong><span>${esc(rotulo)}</span></div>`;

  const visiveis = sxMig.mostrarTodos ? relatorio : relatorio.slice(0, 40);
  const linhas = visiveis.map((g, i) => {
    const alvo = `g${i}`;
    const aberto = sxMig.aberto === alvo;
    const resultado = g.itens.length ? sxMigItensTexto(g.itens) : (g.desfecho ? `Desfecho: ${SX_DESFECHOS[g.desfecho]}` : '—');
    const marca = g.ambiguos.size ? '<span class="op-pill orange">ambíguo</span>' : (g.prevista ? '<span class="op-pill">prevista</span>' : (g.gravadas === g.etapas.length ? '<span class="op-pill green">gravado</span>' : ''));
    return `<tr${aberto ? ' class="aberto"' : ''}>
      <td>${g.tipo === 'ordem' ? '<small class="lst-dim">Ordem de Cumprimento</small><br>' : ''}<b>${esc(g.texto || (g.tipo === 'ordem' ? '(sem texto: vale o que foi marcado na ordem)' : '(sem texto)'))}</b></td>
      <td>${esc(resultado)}${g.notas.size ? `<br><small class="lst-dim">${esc(Array.from(g.notas).join(' · '))}</small>` : ''}${g.ambiguos.size ? `<br><small class="sx-mig-amb">${esc(Array.from(g.ambiguos).join(' · '))}</small>` : ''}</td>
      <td class="lst-num"><button type="button" class="lst-uso" data-sx-mig-ver="${alvo}" aria-expanded="${aberto}">${sxPlural(g.etapas.length, 'etapa', 'etapas')}</button></td>
      <td>${marca}</td>
    </tr>${aberto ? `<tr class="lst-det"><td colspan="4"><ul class="sx-mig-etapas">${g.etapas.map((d) => `<li><button type="button" class="sx-mig-abrir" data-sx-mig-caso="${esc(d.caso)}" data-sx-mig-etapa="${esc(d.row.etapa_banco_id)}">${esc(opCasoTitulo(d.caso))} · ${esc(d.clube)} · ${esc(d.row.etapa)}${d.row.id ? ` ${esc(d.row.id)}` : ''}</button>${d.finalizada ? '' : ' <small class="lst-dim">(não finalizada)</small>'}</li>`).join('')}</ul></td></tr>` : ''}`;
  }).join('');

  const ambiguos = m.ambiguos.map((a) => `<tr><td>${esc(opCasoTitulo(a.decisao.caso))} · ${esc(a.decisao.clube)}</td><td>${esc(a.decisao.row.etapa)}${a.decisao.row.id ? ` ${esc(a.decisao.row.id)}` : ''}</td><td><b>${esc(a.decisao.leitura.texto || '(sem texto)')}</b></td><td>${esc(a.motivo)}</td><td class="lst-acao"><button type="button" class="op-btn" data-sx-mig-caso="${esc(a.decisao.caso)}" data-sx-mig-etapa="${esc(a.decisao.row.etapa_banco_id)}">Abrir etapa</button></td></tr>`).join('');

  const blocos = conf.blocos.map((b) => `<div class="sx-mig-bloco"><h4>${esc(b.titulo)}${b.resumo ? ` <small>${esc(b.resumo)}</small>` : ''}</h4>${b.grupos.map(([rotulo, itens]) => `<p><b>${esc(rotulo)} (${itens.length}):</b> ${itens.length ? esc(itens.join('; ')) : '<span class="lst-dim">nenhum</span>'}</p>`).join('')}</div>`).join('');

  const botoes = adm
    ? `<button type="button" class="op-btn" data-sx-mig-acao="exportar">Exportar relatório</button>${gravadas.length || desatualizadas.length ? `<button type="button" class="op-btn" data-sx-mig-acao="desfazer" ${sxMig.gravando ? 'disabled' : ''}>Desfazer gravação</button>` : ''}<button type="button" class="op-btn lst-btn-primario" data-sx-mig-acao="gravar" ${pendentes.length && !sxMig.gravando ? '' : 'disabled'}>${sxMig.gravando ? 'Gravando…' : `Gravar ${sxPlural(pendentes.length, 'etapa', 'etapas')}`}</button>`
    : '<button type="button" class="op-btn" data-sx-mig-acao="exportar">Exportar relatório</button>';

  return `<section class="op-card sx-mig" id="sx-mig">
    <div class="op-card-head"><div><h3>Sanções estruturadas</h3><p class="op-muted">Como o sistema lê o texto de sanção de cada decisão e de cada Ordem de Cumprimento. Confira aqui antes de gravar. Gravar não muda o texto da etapa: só guarda a leitura ao lado dele.</p></div><div class="op-actions">${botoes}</div></div>
    <div class="op-card-body sx-mig-corpo">
      ${aviso}
      <div class="sx-mig-nums">
        ${numero(m.decisoes.length, 'decisões e ordens lidas')}
        ${numero(m.decisoes.length - m.ambiguos.reduce((s, a, i, l) => s + (l.findIndex((x) => x.decisao === a.decisao) === i ? 1 : 0), 0), 'lidas com segurança')}
        ${numero(new Set(m.ambiguos.map((a) => a.decisao)).size, 'ambíguas, não serão gravadas', m.ambiguos.length ? 'alerta' : '')}
        ${numero(gravadas.length, 'já gravadas')}
        ${numero(pendentes.length, 'a gravar')}
        ${desatualizadas.length ? numero(desatualizadas.length, 'gravadas com texto alterado depois', 'alerta') : ''}
      </div>
      ${sxMigProcessosHtml(m)}
      <h4 class="sx-mig-sub">Transfer ban, multas e PARF-B <small class="lst-dim">por processo</small></h4>
      <div class="sx-mig-blocos">${blocos}</div>
      <h4 class="sx-mig-sub">Texto original → itens <small class="lst-dim">${sxPlural(relatorio.length, 'texto diferente', 'textos diferentes')}</small></h4>
      <div class="lst-tabela"><table class="lst-tbl sx-mig-tbl"><thead><tr><th>Texto na etapa</th><th>Leitura</th><th class="lst-num">Uso</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>
      ${relatorio.length > 40 ? `<p><button type="button" class="op-btn" data-sx-mig-acao="todos">${sxMig.mostrarTodos ? 'Mostrar só os 40 mais usados' : `Mostrar os ${relatorio.length} textos`}</button></p>` : ''}
      <h4 class="sx-mig-sub">Ambíguos <small class="lst-dim">não são gravados; continuam sendo lidos do texto. Corrija o texto da etapa e eles saem desta lista.</small></h4>
      ${ambiguos ? `<div class="lst-tabela"><table class="lst-tbl"><thead><tr><th>Caso</th><th>Etapa</th><th>Texto</th><th>Motivo</th><th></th></tr></thead><tbody>${ambiguos}</tbody></table></div>` : '<div class="op-empty">Nada ambíguo.</div>'}
    </div>
  </section>`;
}

// Relatório em Excel: leitura de cada etapa, ambíguos e conferência.
function sxMigExportar() {
  const m = sxMigMontado();
  const n = (v) => (v === null || v === undefined || v === '' ? '' : { n: Number(v) });
  const leitura = [['Caso', 'Clube', 'Processo', 'Papel', 'Etapa', 'ID', 'Órgão', 'Relatoria', 'Finalizada', 'Texto original', 'Origem da leitura', 'Tipo', 'Modalidade', 'Valor (R$) ou pontos', 'Prazo', 'Situação hoje', 'Desfecho', 'Ambiguidade', 'Observação']];
  m.decisoes.forEach((d) => {
    const base = [opCasoTitulo(d.caso), d.clube, d.processo.rotulo, SX_PAPEIS[d.papel] || '', d.row.etapa, d.row.id || '', d.orgao, d.relatoria ? d.relatoria.rotulo : '', d.finalizada ? 'Sim' : 'Não', d.leitura.texto, d.leitura.origem === 'gravado' ? 'Gravada' : 'Texto'];
    const fim = [d.ambiguos.join(' · '), d.notas.join(' · ')];
    if (!d.itens.length) { leitura.push([...base, '', '', '', '', '', SX_DESFECHOS[d.desfecho] || '', ...fim]); return; }
    d.itens.forEach((it) => leitura.push([...base, SX_TIPOS[it.tipo].rotulo, it.modalidade, n(it.valor), it.prazo || '', it.situacao ? `${SX_SITUACOES[it.situacao]}${it.situacao === 'sem_efeito' && it.motivo ? ` (${SX_MOTIVOS_SEM_EFEITO[it.motivo]})` : ''}` : (d.finalizada ? '' : 'Prevista'), SX_DESFECHOS[d.desfecho] || '', ...fim]));
  });
  const conf = sxMigConferencia(m);
  const conferencia = [['Bloco', 'Grupo', 'Quantidade', 'Processos'], ['Processos com sanção', 'Agora (um processo por auto)', { n: conf.comSancao, inteiro: true }, ''], ['Processos com sanção', 'Regra antiga (Panorama)', { n: conf.antigo, inteiro: true }, '']];
  conf.blocos.forEach((b) => b.grupos.forEach(([rotulo, itens]) => conferencia.push([b.titulo, rotulo, { n: itens.length, inteiro: true }, itens.join('; ')])));
  const antesDepois = [['Caso', 'Clube', 'Antes', 'Processos com sanção antes', 'Agora', 'Processos com sanção agora'], ...m.comparacao.map((x) => [opCasoTitulo(x.caso), x.clube, { n: x.antes.length, inteiro: true }, x.antes.join('; '), { n: x.depois.length, inteiro: true }, x.depois.join('; ')])];
  const atribuicao = [['Caso', 'Clube', 'O que ficou ambíguo'], ...m.atribuicao.map((a) => [opCasoTitulo(a.caso), a.clube, a.motivo])];
  const arvores = [['Caso', 'Clube', 'Nível', 'Linha', 'A conferir']];
  m.arvores.forEach((r) => sxArvore(r).forEach((l) => arvores.push([opCasoTitulo(r.caso), r.clube, ['Processo', 'Decisão', 'Altera a decisão'][l.nivel], l.texto, l.alerta ? 'Sim' : ''])));
  const hoje = new Date();
  const dia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  baixarArquivo(montarXlsx([{ nome: 'Leitura', linhas: leitura }, { nome: 'Antes e depois', linhas: antesDepois }, { nome: 'Atribuição ambígua', linhas: atribuicao }, { nome: 'Processos e decisões', linhas: arvores }, { nome: 'Conferência', linhas: conferencia }]), `sancoes-estruturadas-relatorio-${dia}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

async function sxMigEnviar(etapas) {
  let gravadas = 0;
  const falhas = [];
  for (let i = 0; i < etapas.length; i += SX_MIG_LOTE) {
    const resposta = await fetch('/api/etapas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'sancoes-lote', etapas: etapas.slice(i, i + SX_MIG_LOTE) }) });
    const json = await resposta.json().catch(() => null);
    if (!resposta.ok && resposta.status !== 207) throw new Error((json && json.erro) || 'Não foi possível gravar.');
    gravadas += (json && json.gravadas) || 0;
    ((json && json.falhas) || []).forEach((f) => falhas.push(f));
  }
  return { gravadas, falhas };
}

async function sxMigRecarregar() {
  if (typeof sxUI !== 'undefined') sxUI.cache = null;
  if (typeof recarregarFluxograma === 'function') await recarregarFluxograma();
  if (typeof sxUI !== 'undefined') sxUI.cache = null;
}

async function sxMigGravar(desfazer) {
  const m = sxMigMontado();
  const etapas = desfazer
    ? m.decisoes.filter((d) => Array.isArray(d.row.sancoes) || d.row.desfecho || d.row.sancoesFonte).map((d) => ({ id: d.row.etapa_banco_id, sancoes: null, desfecho: null, sancoes_fonte: null }))
    : sxParaGravar(m).filter((g) => !m.decisoes.some((d) => d.row.etapa_banco_id === g.id && d.leitura.origem === 'gravado'));
  if (!etapas.length) return;
  const pergunta = desfazer
    ? `Desfazer a gravação de ${sxPlural(etapas.length, 'etapa', 'etapas')}?\n\nAs colunas de sanção estruturada voltam a ficar vazias e a leitura volta a vir do texto. O texto das etapas não muda.`
    : `Gravar a leitura de ${sxPlural(etapas.length, 'etapa', 'etapas')}?\n\nSó as colunas novas (sancoes, desfecho e sancoes_fonte) são escritas. O texto da sanção das etapas não muda, e dá para desfazer depois.`;
  if (!window.confirm(pergunta)) return;
  sxMig.gravando = true;
  sxMig.aviso = null;
  lstRender();
  try {
    const r = await sxMigEnviar(etapas);
    await sxMigRecarregar();
    sxMig.aviso = r.falhas.length
      ? { tipo: 'erro', texto: `${desfazer ? 'Desfeitas' : 'Gravadas'} ${r.gravadas}; ${r.falhas.length} não ${r.falhas.length === 1 ? 'foi' : 'foram'}: ${r.falhas.slice(0, 5).map((f) => `etapa ${f.id} (${f.erro})`).join('; ')}.` }
      : { tipo: 'ok', texto: desfazer ? `Gravação desfeita em ${sxPlural(r.gravadas, 'etapa', 'etapas')}. A leitura volta a vir do texto.` : `${sxPlural(r.gravadas, 'etapa gravada', 'etapas gravadas')}. O texto das etapas não mudou.` };
  } catch (erro) {
    sxMig.aviso = { tipo: 'erro', texto: erro.message || 'Não foi possível gravar.' };
  }
  sxMig.gravando = false;
  lstRender();
}

(() => {
  if (typeof document === 'undefined') return;
  const painel = document.querySelector('#listas');
  if (!painel) return;
  // Árvore aberta continua aberta quando a seção é redesenhada.
  painel.addEventListener('toggle', (event) => {
    const det = event.target;
    if (!det.matches || !det.matches('[data-sx-mig-arvore]')) return;
    if (det.open) sxMig.arvore = det.dataset.sxMigArvore;
    else if (sxMig.arvore === det.dataset.sxMigArvore) sxMig.arvore = '';
  }, true);
  painel.addEventListener('click', (event) => {
    const b = event.target.closest('button');
    if (!b || !b.closest('#sx-mig')) return;
    const d = b.dataset;
    if (d.sxMigAcao === 'exportar') { sxMigExportar(); return; }
    if (d.sxMigAcao === 'gravar') { sxMigGravar(false); return; }
    if (d.sxMigAcao === 'desfazer') { sxMigGravar(true); return; }
    if (d.sxMigAcao === 'todos') { sxMig.mostrarTodos = !sxMig.mostrarTodos; lstRender(); return; }
    if (d.sxMigVer !== undefined) { sxMig.aberto = sxMig.aberto === d.sxMigVer ? '' : d.sxMigVer; lstRender(); return; }
    if (d.sxMigCaso !== undefined && d.sxMigEtapa === undefined) { if (typeof opGoCaso === 'function') opGoCaso(d.sxMigCaso); return; }
    if (d.sxMigEtapa !== undefined) {
      if (typeof opGoCaso === 'function') opGoCaso(d.sxMigCaso);
      if (typeof abrirModalEditarEtapa === 'function') abrirModalEditarEtapa(d.sxMigEtapa);
    }
  });
})();
