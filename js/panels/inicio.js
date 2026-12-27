// Painel inicial (Início): as pendências do usuário logado, com os filtros
// do antigo painel Prazos críticos (os dois foram unificados aqui).
// A lista aparece em COLUNAS (tabela) ou em cartões; ver "visão em colunas".
// - Analista: vê apenas as pendências cujo Responsável casa com o seu nome/e-mail.
// - Gestor e Administrador: veem TODAS, com filtro por responsável e "Só as minhas".
//
// "Pendência" = tarefa em aberto (não finalizada) + etapa com status
// "Pendente ANRESF". Os dados vêm do motor em js/panels/pendencias.js
// (tarefasCriticas/etapasCriticas) e os filtros são prazosFiltros.

const INICIO_GRUPOS = [
  { key: 'overdue', title: 'Vencidas', sub: 'O prazo final já passou', cls: 'overdue' },
  { key: 'today', title: 'Vencem hoje', sub: 'Ação imediata', cls: 'today' },
  { key: 'upcoming', title: 'À vencer', sub: 'Ainda dentro do prazo', cls: 'upcoming' },
  { key: 'no-date', title: 'Sem prazo', sub: 'Sem prazo final definido', cls: 'no-date' },
];

function inicioNormId(texto) {
  return String(texto || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// Uma pendência "é minha" quando o Responsável casa com o meu nome, o meu
// e-mail completo, ou a parte local do e-mail (antes do @).
function pendenciaDoUsuario(responsavel) {
  const alvo = inicioNormId(responsavel);
  if (!alvo || alvo === inicioNormId('Não definido')) return false;
  const nome = inicioNormId(typeof nomeAtual === 'function' ? nomeAtual() : '');
  const email = inicioNormId(typeof emailAtual === 'function' ? emailAtual() : '');
  const local = email.split('@')[0];
  return (nome && alvo === nome) || (email && alvo === email) || (local && alvo === local);
}

function inicioDiasLabel(dias) {
  if (!Number.isFinite(dias)) return 'Sem prazo';
  if (dias < 0) return `${Math.abs(dias)}d em atraso`;
  if (dias === 0) return 'Vence hoje';
  return `Faltam ${dias}d`;
}

// As pendências (js/pendencias-nucleo.js) no formato da tela, a partir dos
// registros de js/panels/pendencias.js (que já trazem série, processo, janela…).
function pendenciasTodas() {
  const registros = (typeof tarefasCriticas === 'function' ? tarefasCriticas() : [])
    .concat(typeof etapasCriticas === 'function' ? etapasCriticas() : []);
  return registros.map((r) => ({
    registro: r,
    tipo: r.tipoPrazo,
    etapaId: r.etapa_id,
    numero: r.numeroCasoPrazo,
    responsavel: r.responsavelPrazo,
    casoLabel: r.casoLabel,
    clube: r.clubePrazo,
    origem: r.origemPrazo,
    serie: r.seriePrazo,
    etapaNome: r.etapaNome,
    detalhe: r.observacaoPrazo === 'Sem observação' ? '' : r.observacaoPrazo,
    dataInicialBr: r.dataInicialPrazo,
    prazoBr: r.dataFinalPrazo,
    grupo: r.grupoPrazo,
    dias: r.diasPrazo,
  }));
}

// Regra pura de filtro (testável isolada). O recorte por papel vem primeiro:
// analista só vê o que é dele; gestor/adm veem tudo e podem filtrar por
// responsável. A origem do caso filtra para qualquer perfil.
function inicioFiltroAceita(p, { gestor, responsavel = 'todos', origem = 'todas', ehMinha }) {
  if (gestor) {
    if (responsavel !== 'todos' && p.responsavel !== responsavel) return false;
  } else if (!ehMinha(p.responsavel)) {
    return false;
  }
  if (origem !== 'todas' && p.origem !== origem) return false;
  return true;
}

// O que o perfil pode ver, antes dos filtros da tela (analista: só o seu).
function pendenciasDoPerfil(todas = pendenciasTodas()) {
  const gestor = typeof ehGestorOuAdmin === 'function' && ehGestorOuAdmin();
  return todas.filter((p) => inicioFiltroAceita(p, { gestor, ehMinha: pendenciaDoUsuario }));
}

function pendenciasVisiveis(todas = pendenciasTodas()) {
  const aceita = typeof prazosFiltrosAceitam === 'function'
    ? (p) => prazosFiltrosAceitam(p.registro, prazosFiltros)
    : () => true;
  return pendenciasDoPerfil(todas).filter(aceita);
}

function agruparPendencias(lista) {
  const grupos = {};
  INICIO_GRUPOS.forEach((g) => { grupos[g.key] = []; });
  lista.forEach((p) => { (grupos[p.grupo] || grupos['no-date']).push(p); });
  const ordenar = (a, b) => {
    const da = Number.isFinite(a.dias) ? a.dias : Number.MAX_SAFE_INTEGER;
    const db = Number.isFinite(b.dias) ? b.dias : Number.MAX_SAFE_INTEGER;
    return da - db;
  };
  Object.keys(grupos).forEach((k) => grupos[k].sort(ordenar));
  return grupos;
}

// Totais de uma lista da tela, com os dois números (pendências e casos).
function inicioResumo(lista) {
  const casos = (l) => new Set(l.map((p) => String(p.numero))).size;
  const vencidas = lista.filter((p) => p.grupo === 'overdue');
  return { pendencias: lista.length, casos: casos(lista), vencidas: vencidas.length, casosVencidos: casos(vencidas) };
}

// `lista`: o que está na tela (perfil e filtros); `total`: quantas pendências a
// equipe toda tem. Os totais da equipe ficam na faixa logo abaixo; a saudação
// só repete números quando a lista da tela é um recorte.
function inicioRenderHero(lista, total = lista.length) {
  const gestor = typeof ehGestorOuAdmin === 'function' && ehGestorOuAdmin();
  const nome = (typeof nomeAtual === 'function' && nomeAtual()) || 'usuário';
  const papel = typeof perfilLabel === 'function' ? perfilLabel() : 'Analista';
  const saudacao = gestor
    ? 'Estas são todas as pendências em aberto da equipe.'
    : 'Estas são as suas pendências em aberto.';
  const resumo = inicioResumo(lista);
  return `
    <section class="inicio-hero">
      <div>
        <p class="inicio-eyebrow">Painel inicial · ${esc(papel)}</p>
        <h2 class="inicio-title">Olá, ${esc(nome)}</h2>
        <p class="inicio-lead">${esc(saudacao)}${lista.length === total ? '' : ` Na lista abaixo: <strong>${esc(pendTextoTotal(resumo))}</strong>${resumo.pendencias ? `, ${esc(pendTextoVencidas(resumo))}` : ''}.`}</p>
      </div>
    </section>
  `;
}

// KPIs clicáveis: clicar filtra pela situação (clicar de novo desfaz).
function inicioRenderKpis(grupos) {
  const ativas = (typeof prazosFiltros !== 'undefined' && prazosFiltros.situacoes) || [];
  const kpi = (titulo, quantidade, cls) => `
    <button type="button" class="inicio-kpi ${cls}${ativas.includes(cls) ? ' ativo' : ''}" data-inicio-situacao="${cls}" aria-pressed="${ativas.includes(cls)}">
      <span class="inicio-kpi-num">${quantidade}</span>
      <span class="inicio-kpi-label">${esc(titulo)}</span>
    </button>`;
  return `
    <div class="inicio-kpis">
      ${kpi('Vencidas', grupos.overdue.length, 'overdue')}
      ${kpi('Vencem hoje', grupos.today.length, 'today')}
      ${kpi('À vencer', grupos.upcoming.length, 'upcoming')}
      ${kpi('Sem prazo', grupos['no-date'].length, 'no-date')}
    </div>
  `;
}

// Filtros do antigo painel Prazos críticos (multi-seleção, janela, chips).
// As opções vêm do que o perfil pode ver, para não oferecer valor que zera a tela.
function inicioRenderFiltro(doPerfil, totalFiltrado) {
  const gestor = typeof ehGestorOuAdmin === 'function' && ehGestorOuAdmin();
  if (typeof renderPrazosFiltros !== 'function') return '';
  return renderPrazosFiltros(doPerfil.map((p) => p.registro), totalFiltrado, { gestor });
}

function inicioRenderCard(p) {
  const gestor = typeof ehGestorOuAdmin === 'function' && ehGestorOuAdmin();
  const respLinha = gestor
    ? `<span class="inicio-card-resp">Responsável: <strong>${esc(p.responsavel)}</strong></span>`
    : '';

  // A ação (observação/objeto) é o destaque do card: é o que o analista
  // precisa fazer. Se não houver descrição, o nome da etapa vira o título.
  const temAcao = Boolean(p.detalhe);
  const acao = temAcao ? p.detalhe : p.etapaNome;
  // Contexto abaixo: etapa (quando não virou título) e o caso.
  const contexto = [temAcao ? p.etapaNome : null, p.casoLabel].filter(Boolean);

  return `
    <button type="button" class="inicio-card ${p.grupo}" data-etapa-id="${esc(p.etapaId)}" data-numero="${esc(p.numero)}">
      <div class="inicio-card-top">
        <span class="inicio-tag ${p.tipo === 'Etapa' ? 'is-etapa' : 'is-tarefa'}">${esc(p.tipo)}</span>
        <span class="inicio-card-dias ${p.grupo}">${esc(inicioDiasLabel(p.dias))}</span>
      </div>
      <p class="inicio-card-acao">${esc(acao)}</p>
      <div class="inicio-card-ctx">
        ${contexto.map((c, i) => `<span class="${i === 0 ? 'ctx-etapa' : 'ctx-caso'}">${esc(c)}</span>`).join('')}
      </div>
      <div class="inicio-card-foot">
        <span>${esc(p.clube)}${p.serie && p.serie !== '—' ? ` · Série ${esc(p.serie)}` : ''}</span>
        <span class="inicio-card-prazo">Prazo: ${esc(p.prazoBr)}</span>
      </div>
      ${respLinha}
    </button>
  `;
}

// ---------- visão em colunas ----------
// A lista de pendências pode ser vista em COLUNAS (tabela, a visão padrão) ou
// em CARTÕES. A escolha fica lembrada no navegador.
const INICIO_VISTA_STORAGE = 'anresf.inicio.vista';
let inicioVista = 'colunas';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(INICIO_VISTA_STORAGE) === 'cartoes') inicioVista = 'cartoes'; } catch (erro) { /* sem armazenamento: fica em colunas */ }
// Ordem da tabela. Coluna vazia = por urgência, separada nos grupos (Vencidas,
// Vencem hoje...). Clicar num cabeçalho ordena por aquela coluna, sem grupos.
let inicioOrdem = { coluna: '', desc: false };

const INICIO_COLUNAS = [
  { id: 'dias', rotulo: 'Faltam', dica: 'Quantos dias faltam para o prazo final' },
  { id: 'prazo', rotulo: 'Prazo', dica: 'Data do prazo final' },
  { id: 'caso', rotulo: 'Caso' },
  { id: 'partes', rotulo: 'Partes', dica: 'O clube; nas denúncias, denunciante x clube' },
  { id: 'origem', rotulo: 'Tipo do caso' },
  { id: 'serie', rotulo: 'Série' },
  { id: 'etapa', rotulo: 'Etapa', dica: 'Em que etapa do caso está a pendência' },
  { id: 'acao', rotulo: 'O que fazer', dica: 'A observação da tarefa ou o objeto da etapa' },
  { id: 'responsavel', rotulo: 'Responsável', soGestor: true },
];

// As partes do caso, sem o número e sem a origem: "SAF Botafogo", "Cuiabá x Vitória".
function inicioNomeCaso(p) {
  const partes = String(p.casoLabel || '').split(' · ');
  return partes.length > 1 ? partes[1] : (p.clube || '');
}

// Lista ordenada por uma coluna. Sem prazo vai sempre para o fim nas colunas
// de prazo; empate cai na urgência.
function inicioOrdenar(lista, coluna, desc = false) {
  const dias = (p) => (Number.isFinite(p.dias) ? p.dias : null);
  const texto = { caso: (p) => String(p.numero || ''), partes: (p) => inicioNomeCaso(p), origem: (p) => String(p.origem || ''), serie: (p) => (p.serie && p.serie !== '—' ? String(p.serie) : 'ZZZ'), etapa: (p) => String(p.etapaNome || ''), acao: (p) => String(p.detalhe || p.etapaNome || ''), responsavel: (p) => String(p.responsavel || '') }[coluna];
  const porUrgencia = (a, b) => {
    const da = dias(a); const db = dias(b);
    if (da === null || db === null) return (da === null) - (db === null);
    return da - db;
  };
  const sinal = desc ? -1 : 1;
  return lista.slice().sort((a, b) => {
    if (!texto) {
      const da = dias(a); const db = dias(b);
      if (da === null || db === null) return (da === null) - (db === null); // sem prazo no fim, nas duas direções
      return (da - db) * sinal;
    }
    return (compararCaso(texto(a), texto(b)) * sinal) || porUrgencia(a, b);
  });
}

function inicioLinhaHtml(p, gestor) {
  const acao = p.detalhe || '';
  return `
    <tr class="inicio-linha ${p.grupo}" data-etapa-id="${esc(p.etapaId)}" data-numero="${esc(p.numero)}" tabindex="0" title="Abrir no fluxograma">
      <td class="inicio-col-dias"><span class="inicio-card-dias ${p.grupo}">${esc(inicioDiasLabel(p.dias))}</span></td>
      <td class="inicio-col-prazo">${esc(p.prazoBr)}</td>
      <td class="inicio-col-caso"><b>Caso ${esc(p.numero)}</b></td>
      <td class="inicio-col-partes">${esc(inicioNomeCaso(p))}</td>
      <td class="inicio-col-origem">${esc(p.origem)}</td>
      <td class="inicio-col-serie">${p.serie && p.serie !== '—' ? esc(p.serie) : '<span class="inicio-sem">—</span>'}</td>
      <td class="inicio-col-etapa"><span class="inicio-etapa-nome">${esc(p.etapaNome)}</span><span class="inicio-tag ${p.tipo === 'Etapa' ? 'is-etapa' : 'is-tarefa'}">${esc(p.tipo)}</span></td>
      <td class="inicio-col-acao">${acao ? `<p title="${esc(acao)}">${esc(acao)}</p>` : '<span class="inicio-sem">Sem descrição</span>'}</td>
      ${gestor ? `<td class="inicio-col-resp">${esc(p.responsavel)}</td>` : ''}
    </tr>`;
}

// A tabela inteira. Na ordem padrão, um bloco por grupo de urgência, com o
// título do grupo; ordenada por uma coluna, uma lista só.
function inicioTabelaHtml(lista, gestor, ordem = inicioOrdem) {
  const colunas = INICIO_COLUNAS.filter((c) => !c.soGestor || gestor);
  const cabecalho = colunas.map((c) => {
    const ativa = ordem.coluna === c.id;
    const seta = ativa ? (ordem.desc ? ' ▼' : ' ▲') : '';
    return `<th scope="col" class="inicio-col-${c.id}"${ativa ? ` aria-sort="${ordem.desc ? 'descending' : 'ascending'}"` : ''}><button type="button" data-inicio-ordem="${c.id}" title="${esc(c.dica ? `${c.dica}. ` : '')}Clique para ordenar">${esc(c.rotulo)}${seta}</button></th>`;
  }).join('');
  let corpo;
  if (ordem.coluna) {
    corpo = `<tbody>${inicioNaOrdemDaTela(lista, ordem).map((p) => inicioLinhaHtml(p, gestor)).join('')}</tbody>`;
  } else {
    const grupos = agruparPendencias(lista);
    corpo = INICIO_GRUPOS.filter((g) => grupos[g.key].length > 0).map((g) => `<tbody>
        <tr class="inicio-tb-grupo ${g.cls}"><th colspan="${colunas.length}" scope="colgroup"><b>${esc(g.title)}</b> <span class="inicio-grupo-cont">${grupos[g.key].length}</span><small>${esc(g.sub)}</small></th></tr>
        ${grupos[g.key].map((p) => inicioLinhaHtml(p, gestor)).join('')}
      </tbody>`).join('');
  }
  return `<section class="inicio-tabela-card"><div class="inicio-tabela-rolagem"><table class="inicio-tabela"><thead><tr>${cabecalho}</tr></thead>${corpo}</table></div></section>`;
}

// As pendências na ordem em que a tela mostra: por urgência (um grupo depois
// do outro) ou pela coluna escolhida no cabeçalho.
function inicioNaOrdemDaTela(lista, ordem = inicioOrdem) {
  if (ordem.coluna) return inicioOrdenar(lista, ordem.coluna, ordem.desc);
  const grupos = agruparPendencias(lista);
  return INICIO_GRUPOS.flatMap((g) => grupos[g.key]);
}

// Excel: as mesmas colunas da tabela, na mesma ordem da tela. Como a planilha
// não tem os títulos dos grupos, a situação vira a primeira coluna; e a etiqueta
// "Tarefa"/"Etapa", que na tela fica dentro da coluna Etapa, ganha a sua.
const INICIO_SITUACAO_EXPORT = { overdue: 'Vencida', today: 'Vence hoje', upcoming: 'À vencer', 'no-date': 'Sem prazo' };
function inicioLinhasExport(lista, gestor, ordem = inicioOrdem) {
  const cabecalho = ['Situação', 'Faltam', 'Prazo', 'Caso', 'Partes', 'Tipo do caso', 'Série', 'Etapa', 'Tarefa ou etapa', 'O que fazer'];
  if (gestor) cabecalho.push('Responsável');
  const semTraco = (v) => (v && v !== '—' ? String(v) : '');
  const linhas = inicioNaOrdemDaTela(lista, ordem).map((p) => {
    const linha = [
      INICIO_SITUACAO_EXPORT[p.grupo] || '', inicioDiasLabel(p.dias), semTraco(p.prazoBr), String(p.numero ?? ''), inicioNomeCaso(p),
      semTraco(p.origem), semTraco(p.serie), semTraco(p.etapaNome), semTraco(p.tipo), semTraco(p.detalhe),
    ];
    if (gestor) linha.push(semTraco(p.responsavel));
    return linha;
  });
  return [cabecalho, ...linhas];
}

// "pendencias-anresf-2026-12-02.xlsx"; com filtro na tela, o nome avisa que o
// arquivo não tem todas as pendências. A data é a do computador, não a UTC.
function inicioNomeArquivoExport(filtrado, agora = new Date()) {
  const dia = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
  return `pendencias-anresf${filtrado ? '-filtrado' : ''}-${dia}.xlsx`;
}

// Exporta o que está na tela: os filtros e a ordem valem para o arquivo.
async function exportarInicioExcel(botao) {
  const textoOriginal = botao ? botao.textContent : '';
  if (botao) { botao.disabled = true; botao.textContent = 'Gerando…'; }
  try {
    const visiveis = pendenciasVisiveis(pendenciasTodas());
    if (!visiveis.length) { window.alert('Não há pendências para exportar.'); return; }
    const gestor = typeof ehGestorOuAdmin === 'function' && ehGestorOuAdmin();
    const filtrado = typeof prazosFiltrosVazios === 'function' && !prazosFiltrosVazios();
    const bytes = montarXlsx(inicioLinhasExport(visiveis, gestor), 'Pendências');
    baixarArquivo(bytes, inicioNomeArquivoExport(filtrado), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } catch (erro) {
    console.error('Erro ao exportar as pendências:', erro);
    window.alert('Não foi possível gerar o Excel. Tente novamente.');
  } finally {
    if (botao) { botao.disabled = false; botao.textContent = textoOriginal; }
  }
}

// Escolha da visão, o atalho para voltar à ordem por urgência e o Excel.
function inicioBarraVista(total) {
  const botao = (id, rotulo) => `<button type="button" class="${inicioVista === id ? 'ativa' : ''}" data-inicio-vista="${id}" aria-pressed="${inicioVista === id}">${rotulo}</button>`;
  const coluna = INICIO_COLUNAS.find((c) => c.id === inicioOrdem.coluna);
  const ordem = inicioVista === 'colunas' && coluna
    ? `<span class="inicio-ordem-nota">Ordenado por ${esc(coluna.rotulo.toLowerCase())}. <button type="button" data-inicio-ordem="">Voltar à ordem por urgência</button></span>`
    : (inicioVista === 'colunas' && total ? '<span class="inicio-ordem-nota">Clique no título de uma coluna para ordenar, e numa linha para abrir o caso.</span>' : '');
  const excel = total ? '<button type="button" class="inicio-exportar" data-inicio-exportar title="Baixa as pendências que estão na tela, com os filtros e a ordem atuais">Exportar Excel</button>' : '';
  return `<div class="inicio-barra-vista"><div class="inicio-vistas" role="group" aria-label="Como ver as pendências">${botao('colunas', 'Colunas')}${botao('cartoes', 'Cartões')}</div>${ordem}${excel}</div>`;
}

function inicioRenderGrupos(grupos) {
  const secoes = INICIO_GRUPOS
    .filter((g) => grupos[g.key].length > 0)
    .map((g) => `
      <section class="inicio-grupo">
        <div class="inicio-grupo-head ${g.cls}">
          <h3>${esc(g.title)} <span class="inicio-grupo-cont">${grupos[g.key].length}</span></h3>
          <span class="inicio-grupo-sub">${esc(g.sub)}</span>
        </div>
        <div class="inicio-grid">${grupos[g.key].map(inicioRenderCard).join('')}</div>
      </section>
    `).join('');
  if (!secoes) {
    return `
      <section class="inicio-vazio">
        <div class="inicio-vazio-emoji">✅</div>
        <h3>Tudo em dia!</h3>
        <p>Você não tem pendências em aberto no momento.</p>
      </section>
    `;
  }
  return secoes;
}

let inicioRenderizando = false;

async function renderInicio() {
  const panel = document.querySelector('#inicio');
  if (!panel) return;

  // Guarda de reentrância: garantir* pode disparar carregarDadosTarefas, que
  // por sua vez chama renderInicio de novo. Sem esta trava, dados vazios
  // (ex.: 401 antes do login) geram um laço infinito de requisições.
  if (inicioRenderizando) return;
  inicioRenderizando = true;
  try {
    if (typeof garantirDadosTarefasCarregados === 'function') await garantirDadosTarefasCarregados();
    if (typeof garantirDadosFluxogramaCarregados === 'function') await garantirDadosFluxogramaCarregados();
    if (typeof cbCarregar === 'function') await cbCarregar();
  } finally {
    inicioRenderizando = false;
  }

  const todas = pendenciasTodas();
  const doPerfil = pendenciasDoPerfil(todas);
  const visiveis = pendenciasVisiveis(todas);
  // KPIs contam o que o perfil vê, sem os filtros da tela (senão clicar num
  // KPI zeraria os outros).
  const grupos = agruparPendencias(visiveis);
  const gruposKpi = agruparPendencias(doPerfil);

  const gestor = typeof ehGestorOuAdmin === 'function' && ehGestorOuAdmin();
  // Sem pendências, vale o aviso de "tudo em dia" nas duas visões.
  const lista = inicioVista === 'colunas' && visiveis.length ? inicioTabelaHtml(visiveis, gestor) : inicioRenderGrupos(grupos);
  panel.innerHTML = `
    <div class="inicio-layout">
      ${inicioRenderHero(visiveis, todas.length)}
      ${pendFaixaTotaisHtml(pendencias())}
      ${inicioRenderKpis(gruposKpi)}
      ${inicioRenderFiltro(doPerfil, visiveis.length)}
      ${inicioBarraVista(visiveis.length)}
      ${lista}
    </div>
  `;

  conectarControlesInicio();
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel('inicio');
}

function conectarControlesInicio() {
  const f = typeof prazosFiltros !== 'undefined' ? prazosFiltros : null;
  if (f) {
    // KPI = filtro rápido de situação.
    document.querySelectorAll('#inicio [data-inicio-situacao]').forEach((btn) => btn.addEventListener('click', () => {
      const k = btn.dataset.inicioSituacao;
      f.situacoes = f.situacoes.includes(k) ? f.situacoes.filter((x) => x !== k) : f.situacoes.concat(k);
      renderInicio();
    }));
    // Multi-seleção: "Aplicar" lê as caixas marcadas; "Limpar" zera só aquele campo.
    document.querySelectorAll('#inicio [data-prazo-multi]').forEach((det) => {
      const campo = det.dataset.prazoMulti;
      det.querySelector('.op-multi-apply')?.addEventListener('click', () => {
        f[campo] = Array.from(det.querySelectorAll('input[type="checkbox"]:checked')).map((c) => c.value);
        renderInicio();
      });
      det.querySelector('.op-multi-clear')?.addEventListener('click', () => { f[campo] = []; renderInicio(); });
    });
    document.querySelector('#prazos-janela')?.addEventListener('change', (event) => { f.janela = event.target.value; renderInicio(); });
    document.querySelector('#prazos-somente-minhas')?.addEventListener('change', (event) => { f.somenteMinhas = event.target.checked; renderInicio(); });
    document.querySelector('#prazos-limpar')?.addEventListener('click', () => { limparFiltrosPrazos(); renderInicio(); });
    document.querySelectorAll('#inicio [data-prazo-chip]').forEach((chip) => chip.addEventListener('click', () => {
      const campo = chip.dataset.prazoChip;
      const v = chip.dataset.prazoChipValor;
      if (campo === 'janela') f.janela = 'todas';
      else if (campo === 'somenteMinhas') f.somenteMinhas = false;
      else if (Array.isArray(f[campo])) f[campo] = f[campo].filter((x) => x !== v);
      renderInicio();
    }));
  }

  document.querySelectorAll('#inicio [data-inicio-vista]').forEach((btn) => btn.addEventListener('click', () => {
    inicioVista = btn.dataset.inicioVista === 'cartoes' ? 'cartoes' : 'colunas';
    try { localStorage.setItem(INICIO_VISTA_STORAGE, inicioVista); } catch (erro) { /* a escolha vale só até recarregar */ }
    renderInicio().then(() => document.querySelector(`#inicio [data-inicio-vista="${inicioVista}"]`)?.focus());
  }));
  // Cabeçalho da tabela: primeiro clique ordena, o segundo inverte.
  document.querySelectorAll('#inicio [data-inicio-ordem]').forEach((btn) => btn.addEventListener('click', () => {
    const coluna = btn.dataset.inicioOrdem;
    inicioOrdem = !coluna ? { coluna: '', desc: false } : { coluna, desc: inicioOrdem.coluna === coluna ? !inicioOrdem.desc : false };
    renderInicio().then(() => { if (coluna) document.querySelector(`#inicio th [data-inicio-ordem="${coluna}"]`)?.focus(); });
  }));

  document.querySelector('#inicio [data-inicio-exportar]')?.addEventListener('click', (event) => exportarInicioExcel(event.currentTarget));

  // Cartão ou linha da tabela: abre o caso no fluxograma, com a etapa aberta.
  const abrir = (el) => {
    const etapaId = el.dataset.etapaId;
    const numero = el.dataset.numero;
    if (numero && typeof casoSelecionado !== 'undefined') casoSelecionado = String(numero);
    if (typeof renderizarFluxograma === 'function') renderizarFluxograma();
    const navFluxograma = document.querySelector('.nav-item[data-panel="fluxograma"]');
    if (navFluxograma && typeof activatePanel === 'function') activatePanel('fluxograma', navFluxograma);
    if (etapaId && typeof abrirDrawerEtapa === 'function') abrirDrawerEtapa(etapaId);
  };
  document.querySelectorAll('#inicio .inicio-card, #inicio .inicio-linha').forEach((el) => {
    el.addEventListener('click', () => abrir(el));
    if (el.matches('.inicio-linha')) el.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); abrir(el); } });
  });
}

navItems.forEach((item) => {
  if (item.dataset.panel !== 'inicio') return;
  item.addEventListener('click', renderInicio);
});

if (document.querySelector('#inicio')?.classList.contains('active-panel')) renderInicio();
