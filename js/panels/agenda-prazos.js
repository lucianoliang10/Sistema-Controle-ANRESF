// Agenda › Prazos: "o que vence quando".
//
// Calendário das MESMAS pendências do Início (pendenciasTodas, de
// js/panels/inicio.js, que vem de js/pendencias-nucleo.js). Aqui nada é
// calculado de novo e nada é gravado: é só leitura e exibição.
//
//   * Cada dia mostra quantos CASOS têm prazo vencendo nele e a divisão por
//     quem está com o prazo: clube, equipe ou decisão. A divisão é a dos
//     blocos do Início (inicioBlocoDe). Um caso com pendências de grupos
//     diferentes no mesmo dia conta uma vez em cada grupo e uma vez no dia.
//   * Na grade só entram prazos de hoje em diante. Vencidas ficam numa linha
//     no alto, com o caminho para o Início; pendências sem prazo e prazos em
//     dia não útil ficam no rodapé "Para conferir".
//   * Vencidas + na grade + sem prazo = total do Início, no mesmo recorte.
//   * Camadas opcionais (sessões de julgamento e vencimentos de sanção)
//     aparecem como marcações e não entram na contagem de casos.

const AGP_VISTA_STORAGE = 'anresf.agenda.vista';
const AGP_GRUPOS = [
  { key: 'clube', rotulo: 'clube', titulo: 'Aguardando o clube' },
  { key: 'equipe', rotulo: 'equipe', titulo: 'Com a equipe' },
  { key: 'decisao', rotulo: 'decisão', titulo: 'Aguardando decisão' },
];
const AGP_SEMANA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const AGP_DIA_EXTENSO = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const AGP_MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
// Quantos prazos iguais num dia já contam como concentração (resumo do dia).
const AGP_CONCENTRACAO = 3;

const agpUI = {
  vista: 'semana',      // 'semana' (duas semanas) | 'mes'
  ancora: '',           // dia de referência da grade; '' = hoje
  dia: '',              // dia com a lista aberta; '' = hoje, se estiver na grade
  filtrosAbertos: false,
  camadas: { sessoes: false, sancoes: false }, // desligadas por padrão
  abertos: new Set(),   // casos com as pendências do dia à mostra: "dia|caso"
};
try {
  if (typeof localStorage !== 'undefined' && localStorage.getItem(AGP_VISTA_STORAGE) === 'mes') agpUI.vista = 'mes';
} catch (erro) { /* sem armazenamento: abre na semana */ }

// Filtros da aba: os mesmos campos do Início, com estado próprio (filtrar aqui
// não mexe no Início). Situação e janela de prazo não entram: o calendário já
// é a janela.
const agpFiltros = { situacoes: [], responsaveis: [], clubes: [], origens: [], series: [], etapas: [], tipos: [], processos: [], janela: 'todas', somenteMinhas: false };
const AGP_FILTRO_CAMPOS = ['responsaveis', 'clubes', 'origens', 'series', 'etapas', 'tipos', 'processos'];
function agpFiltrosAtivos(f = agpFiltros) { return AGP_FILTRO_CAMPOS.reduce((n, campo) => n + (f[campo] || []).length, 0); }
function agpLimparFiltros(f = agpFiltros) { AGP_FILTRO_CAMPOS.forEach((campo) => { f[campo] = []; }); }

// ---------- datas ----------
function agpIso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function agpData(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
function agpHojeIso() { return typeof pendHojeIso === 'function' ? pendHojeIso() : agpIso(new Date()); }
function agpSomar(iso, dias) { const d = agpData(iso); d.setDate(d.getDate() + dias); return agpIso(d); }
// Segunda-feira da semana do dia.
function agpSegunda(iso) { const d = agpData(iso); return agpSomar(iso, -((d.getDay() + 6) % 7)); }
function agpBr(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; }
function agpBrCurto(iso) { return agpBr(iso).slice(0, 5); }
function agpDiaUtil(iso) { const d = agpData(iso); return typeof prazoEhDiaUtil === 'function' ? prazoEhDiaUtil(d) : (d.getDay() !== 0 && d.getDay() !== 6); }
// Por que o dia não é útil: 'fim de semana', 'feriado' ou ''.
function agpMotivoNaoUtil(iso) {
  if (agpDiaUtil(iso)) return '';
  const d = agpData(iso);
  return d.getDay() === 0 || d.getDay() === 6 ? 'fim de semana' : 'feriado';
}

// Dias da grade. Semana: duas semanas, a do dia de referência e a seguinte.
// Mês: as semanas inteiras que cobrem o mês.
function agpPeriodo(vista, ancoraIso) {
  const ancora = agpData(ancoraIso);
  let inicio; let total; let titulo; let mes = null;
  if (vista === 'mes') {
    const primeiro = agpIso(new Date(ancora.getFullYear(), ancora.getMonth(), 1));
    const ultimo = agpIso(new Date(ancora.getFullYear(), ancora.getMonth() + 1, 0));
    inicio = agpSegunda(primeiro);
    const fim = agpSomar(agpSegunda(ultimo), 6);
    total = Math.round((agpData(fim) - agpData(inicio)) / 86400000) + 1;
    mes = ancora.getMonth();
    titulo = `${AGP_MESES[mes]} de ${ancora.getFullYear()}`;
  } else {
    inicio = agpSegunda(ancoraIso);
    total = 14;
    const fim = agpSomar(inicio, 13);
    const a = agpData(inicio); const b = agpData(fim);
    const curto = (d, comAno) => `${d.getDate()} ${AGP_MESES[d.getMonth()].slice(0, 3)}${comAno ? ` ${d.getFullYear()}` : ''}`;
    titulo = `${curto(a, a.getFullYear() !== b.getFullYear())} a ${curto(b, true)}`;
  }
  const dias = Array.from({ length: total }, (_, i) => agpSomar(inicio, i));
  return { dias, titulo, mes };
}
// Para onde as setas levam: uma semana na visão Semana, um mês na visão Mês.
function agpNavegar(vista, ancoraIso, sentido) {
  if (vista === 'mes') { const d = agpData(ancoraIso); return agpIso(new Date(d.getFullYear(), d.getMonth() + sentido, 1)); }
  return agpSomar(ancoraIso, 7 * sentido);
}

// ---------- regra ----------
// Com quem está o prazo, pela mesma classificação dos blocos do Início:
// "Aguardando o clube", "Aguardando decisão" ou "Com a equipe". (O bloco
// "Rever ou encerrar" é só para vencidas há mais de 30 dias, que não entram
// na grade; por isso a idade do prazo é deixada de fora aqui.)
function agpGrupoDe(p) {
  const bloco = typeof inicioBlocoDe === 'function' ? inicioBlocoDe({ ...p, dias: 0 }) : (p.dono === 'Clube' ? 'clube' : (p.dono && p.dono !== 'UT' ? 'decisao' : 'urgente'));
  return bloco === 'clube' || bloco === 'decisao' ? bloco : 'equipe';
}
function agpIsoDe(p) { return typeof pendIso === 'function' ? pendIso(p.prazoBr) : ''; }

// Separa as pendências em: vencidas, sem prazo e as da grade (por dia).
//   dias: Map 'aaaa-mm-dd' → { iso, itens, casos: Set, grupos: { clube, equipe, decisao: Set } }
function agpMontar(lista, hojeIso = agpHojeIso()) {
  const dias = new Map();
  const vencidas = []; const semPrazo = []; const naGrade = [];
  (lista || []).forEach((p) => {
    const iso = agpIsoDe(p);
    if (!iso) { semPrazo.push(p); return; }
    if (iso < hojeIso) { vencidas.push(p); return; }
    naGrade.push(p);
    if (!dias.has(iso)) dias.set(iso, { iso, itens: [], casos: new Set(), grupos: { clube: new Set(), equipe: new Set(), decisao: new Set() } });
    const dia = dias.get(iso);
    dia.itens.push(p);
    dia.casos.add(String(p.numero));
    dia.grupos[agpGrupoDe(p)].add(String(p.numero));
  });
  const naoUtil = naGrade.filter((p) => !agpDiaUtil(agpIsoDe(p)));
  return { dias, vencidas, semPrazo, naGrade, naoUtil, total: (lista || []).length };
}
function agpCasos(itens) { return new Set((itens || []).map((p) => String(p.numero))).size; }

// Destaque do dia, de 0 a 4, proporcional ao número de casos.
function agpNivel(casos, maximo) {
  if (!casos || !maximo) return 0;
  return Math.max(1, Math.min(4, Math.ceil((casos / maximo) * 4)));
}

// Etapa seguinte do mesmo caso: mesmo ramo, a próxima na ordem, ainda não
// finalizada. null quando não há etapa seguinte cadastrada.
function agpProxima(p, linhas = (typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : [])) {
  const row = linhas.find((r) => r && r.etapa_banco_id && String(r.etapa_banco_id) === String(p.etapaId));
  if (!row) return null;
  const caso = typeof numeroCaso === 'function' ? numeroCaso(row) : String(row.casoRaiz);
  const ordem = Number(row.ordem) || 0;
  const seguinte = linhas
    .filter((r) => r && r.etapa_banco_id && (typeof numeroCaso === 'function' ? numeroCaso(r) : String(r.casoRaiz)) === caso && String(r.ramo || '') === String(row.ramo || '') && (Number(r.ordem) || 0) > ordem)
    .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0))[0];
  if (!seguinte || (typeof isFinalizada === 'function' && isFinalizada(seguinte))) return null;
  return { id: seguinte.etapa_banco_id, nome: String(seguinte.etapa || '').trim(), prazo: typeof pendIso === 'function' ? pendIso(seguinte.prazoFinal) : '' };
}
// Nome curto do prazo do clube: o rótulo que o Início já usa ("Prazo de
// defesa", "Prazo após a decisão") ou, sem ele, o nome da etapa.
function agpRotuloPrazoDoClube(p) {
  if (p.prazoDoClube === 'defesa') return 'defesa';
  if (p.prazoDoClube === 'decisao') return 'prazo após a decisão';
  return String(p.etapaNome || 'prazo do clube');
}
// "defesa até 29/12 → Parecer Técnico Conclusivo até 13/01". '' quando o
// prazo não está com o clube ou não há etapa seguinte cadastrada.
function agpGeraTexto(p, linhas) {
  if (agpGrupoDe(p) !== 'clube') return '';
  const prox = agpProxima(p, linhas);
  if (!prox || !prox.nome) return '';
  return `${agpRotuloPrazoDoClube(p)} até ${agpBrCurto(agpIsoDe(p))} → ${prox.nome}${prox.prazo ? ` até ${agpBrCurto(prox.prazo)}` : ''}`;
}
// Resumo do dia quando há concentração: "14 defesas vencem → 14 Parecer
// Técnico Conclusivo na sequência". Quando um caso tem mais de um prazo igual
// no dia, o texto diz em quantos casos ("16 defesas em 11 casos vencem").
function agpGeraResumo(itens, linhas) {
  const grupos = new Map();
  (itens || []).forEach((p) => {
    if (agpGrupoDe(p) !== 'clube') return;
    const prox = agpProxima(p, linhas);
    if (!prox || !prox.nome) return;
    const tipo = p.prazoDoClube === 'defesa' ? 'defesa' : (p.prazoDoClube === 'decisao' ? 'decisao' : 'outro');
    const chave = `${tipo}|${prox.nome}`;
    if (!grupos.has(chave)) grupos.set(chave, { tipo, nome: prox.nome, prazos: 0, casos: new Set(), etapas: new Set() });
    const g = grupos.get(chave);
    g.prazos += 1;
    g.casos.add(String(p.numero));
    g.etapas.add(String(prox.id));
  });
  const nome = { defesa: ['defesa', 'defesas'], decisao: ['prazo após decisão', 'prazos após decisão'], outro: ['prazo do clube', 'prazos do clube'] };
  return Array.from(grupos.values())
    .filter((g) => g.prazos >= AGP_CONCENTRACAO)
    .sort((a, b) => b.prazos - a.prazos)
    .map((g) => `${g.prazos} ${nome[g.tipo][g.prazos === 1 ? 0 : 1]}${g.casos.size !== g.prazos ? ` em ${agpPlural(g.casos.size, 'caso', 'casos')}` : ''} ${g.prazos === 1 ? 'vence' : 'vencem'} → ${g.etapas.size} ${g.nome} na sequência`);
}

// Lista do dia: uma linha por caso, com as pendências dele agrupadas.
function agpLinhasDoDia(itens) {
  const porCaso = new Map();
  (itens || []).forEach((p) => {
    const k = String(p.numero);
    if (!porCaso.has(k)) porCaso.set(k, { numero: k, partes: typeof inicioNomeCaso === 'function' ? inicioNomeCaso(p) : (p.clube || ''), origem: p.origem || '', serie: p.serie || '', itens: [] });
    porCaso.get(k).itens.push(p);
  });
  const ordemGrupo = { clube: 0, equipe: 1, decisao: 2 };
  return Array.from(porCaso.values())
    .map((c) => ({ ...c, itens: c.itens.slice().sort((a, b) => ordemGrupo[agpGrupoDe(a)] - ordemGrupo[agpGrupoDe(b)]), grupos: AGP_GRUPOS.map((g) => g.key).filter((g) => c.itens.some((p) => agpGrupoDe(p) === g)) }))
    .sort((a, b) => (typeof compararCaso === 'function' ? compararCaso(a.numero, b.numero) : a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true })));
}

// ---------- camadas opcionais ----------
// Sessões de julgamento com data marcada (as da aba Julgamentos):
// Map dia → [{ caso, clube, texto }].
function agpCamadaSessoes() {
  const mapa = new Map();
  if (typeof julgamentosProntos !== 'function') return mapa;
  let lista = [];
  try { lista = julgamentosProntos() || []; } catch (erro) { return mapa; }
  lista.forEach((j) => {
    const iso = typeof pendIso === 'function' ? pendIso(j.dataJulgamento) : '';
    if (!iso) return;
    if (!mapa.has(iso)) mapa.set(iso, []);
    const quem = [j.turma && j.turma !== '—' ? j.turma : '', j.relator && j.relator !== '—' ? `relator ${j.relator}` : ''].filter(Boolean).join(' · ');
    mapa.get(iso).push({ caso: String(j.caso), clube: j.clube || '', texto: quem || j.situacaoLabel || 'Julgamento' });
  });
  return mapa;
}
// Vencimentos de sanção: o "Regularizar até" das sanções em prazo e os
// vencimentos em aberto da cobrança (painel de Sanções). Map dia → [{ caso,
// clube, texto }]. A mesma sanção com a mesma data entra uma vez só.
function agpCamadaSancoes(hojeIso = agpHojeIso()) {
  const mapa = new Map();
  const vistos = new Set();
  const por = (iso, caso, clube, tipo, texto) => {
    if (!iso) return;
    const chave = `${caso}|${iso}|${tipo}`;
    if (vistos.has(chave)) return;
    vistos.add(chave);
    if (!mapa.has(iso)) mapa.set(iso, []);
    mapa.get(iso).push({ caso: String(caso), clube: clube || '', texto });
  };
  try {
    if (typeof sxSancoesLancadas === 'function' && typeof sxDados === 'function') {
      (sxSancoesLancadas(sxDados(), hojeIso).linhas || []).filter((l) => l.status === 'em_prazo' && l.ate).forEach((l) => {
        por(typeof pendIso === 'function' ? pendIso(l.ate) : l.ate, l.caso, l.clube, l.tipo, `Regularizar até: ${l.rotulo || 'sanção'}`);
      });
    }
    if (typeof cbDadosPagina === 'function' && typeof CB_ABERTOS !== 'undefined') {
      (cbDadosPagina().itens || []).filter((x) => CB_ABERTOS.includes(x.status) && x.vencimento && x.vencimento.data).forEach((x) => {
        const rotulo = typeof SX_TIPOS !== 'undefined' && SX_TIPOS[x.tipo] ? SX_TIPOS[x.tipo].rotulo : 'sanção';
        por(x.vencimento.data, x.caso, x.clube, x.tipo, `Vencimento da cobrança: ${rotulo}`);
      });
    }
  } catch (erro) { /* sem o motor de sanções carregado, a camada fica vazia */ }
  return mapa;
}

// ---------- o que está na tela ----------
function agpListaDoEscopo() {
  if (typeof pendenciasTodas !== 'function' || typeof pendenciasDoPerfil !== 'function') return [];
  return pendenciasDoPerfil(pendenciasTodas());
}
function agpListaVisivel(doEscopo = agpListaDoEscopo(), filtros = agpFiltros) {
  if (typeof prazosFiltrosAceitam !== 'function') return doEscopo;
  return doEscopo.filter((p) => prazosFiltrosAceitam(p.registro, filtros));
}

// ---------- Excel ----------
// Uma linha por pendência, com as colunas do Excel do Início mais "Com quem".
function agpLinhasExport(lista, gestor) {
  const ordem = { coluna: '', desc: false };
  const naOrdem = inicioNaOrdemDaTela(lista, ordem);
  const tabela = inicioLinhasExport(lista, gestor, ordem);
  return [tabela[0].concat('Com quem')].concat(tabela.slice(1).map((linha, i) => linha.concat(naOrdem[i].dono || '')));
}
function agpNomeArquivoExport(filtrado, agora = new Date()) {
  return `prazos-anresf${filtrado ? '-filtrado' : ''}-${agpIso(agora)}.xlsx`;
}
async function exportarAgendaPrazosExcel(botao) {
  const textoOriginal = botao ? botao.textContent : '';
  if (botao) { botao.disabled = true; botao.textContent = 'Gerando…'; }
  try {
    const lista = agpListaVisivel();
    if (!lista.length) { window.alert('Não há pendências para exportar.'); return; }
    const gestor = inicioEscopo() === 'equipe';
    const bytes = montarXlsx(agpLinhasExport(lista, gestor), 'Prazos');
    baixarArquivo(bytes, agpNomeArquivoExport(agpFiltrosAtivos() > 0), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } catch (erro) {
    console.error('Erro ao exportar os prazos:', erro);
    window.alert('Não foi possível gerar o Excel. Tente novamente.');
  } finally {
    if (botao) { botao.disabled = false; botao.textContent = textoOriginal; }
  }
}

// ---------- tela ----------
function agpPlural(n, um, varios) { return `${n} ${n === 1 ? um : varios}`; }

function agpTopoHtml(montado) {
  const escopo = typeof inicioEscopo === 'function' ? inicioEscopo() : 'equipe';
  const botao = (id, rotulo, dica) => `<button type="button" class="${escopo === id ? 'ativa' : ''}" data-agp-escopo="${id}" aria-pressed="${escopo === id}" title="${esc(dica)}">${rotulo}</button>`;
  const conta = `${agpPlural(montado.total, 'pendência', 'pendências')} em ${agpPlural(agpCasos(montado.naGrade.concat(montado.vencidas, montado.semPrazo)), 'caso', 'casos')}`;
  return `
    <header class="agp-topo">
      <div>
        <p class="agp-eyebrow">Agenda · Prazos</p>
        <h2>O que vence quando</h2>
        <p class="agp-sub" data-agp-total="${montado.total}"><strong>${conta}</strong> ${escopo === 'equipe' ? 'da equipe' : 'com você'}${agpFiltrosAtivos() ? ', com os filtros da tela' : ''}:
          <span data-agp-conta="grade">${montado.naGrade.length} com prazo de hoje em diante</span> ·
          <span data-agp-conta="vencidas">${agpPlural(montado.vencidas.length, 'vencida', 'vencidas')}</span> ·
          <span data-agp-conta="sem-prazo">${montado.semPrazo.length} sem prazo</span>
        </p>
      </div>
      <div class="agp-vistas agp-escopo" role="group" aria-label="De quem são as pendências">${botao('minhas', 'Só as minhas', 'As pendências em que você é o responsável')}${botao('equipe', 'Equipe', 'As pendências de toda a equipe')}</div>
    </header>`;
}

// Vencidas: uma linha, com o caminho para o Início. A lista não se repete aqui.
function agpVencidasHtml(montado) {
  if (!montado.vencidas.length) return '<p class="agp-vencidas sem" data-agp-vencidas="0">Nenhuma pendência vencida neste recorte.</p>';
  return `<p class="agp-vencidas" data-agp-vencidas="${montado.vencidas.length}"><strong>${agpPlural(montado.vencidas.length, 'vencida', 'vencidas')} em ${agpPlural(agpCasos(montado.vencidas), 'caso', 'casos')}</strong> <span aria-hidden="true">·</span> <button type="button" class="agp-link" data-agp-inicio>ver no Início</button></p>`;
}

function agpBarraHtml(periodo) {
  const vista = (id, rotulo) => `<button type="button" class="${agpUI.vista === id ? 'ativa' : ''}" data-agp-vista="${id}" aria-pressed="${agpUI.vista === id}">${rotulo}</button>`;
  const camada = (id, rotulo, dica, disponivel) => (disponivel
    ? `<label class="agp-camada ${id}" title="${esc(dica)}"><input type="checkbox" data-agp-camada="${id}" ${agpUI.camadas[id] ? 'checked' : ''}><span>${rotulo}</span></label>`
    : '');
  const ativos = agpFiltrosAtivos();
  return `
    <div class="agp-barra">
      <div class="agp-vistas" role="group" aria-label="Período da grade">${vista('semana', 'Semana')}${vista('mes', 'Mês')}</div>
      <div class="agp-nav">
        <button type="button" class="agp-seta" data-agp-nav="-1" aria-label="${agpUI.vista === 'mes' ? 'Mês anterior' : 'Semana anterior'}">‹</button>
        <button type="button" class="agp-hoje-btn" data-agp-nav="0">Hoje</button>
        <button type="button" class="agp-seta" data-agp-nav="1" aria-label="${agpUI.vista === 'mes' ? 'Próximo mês' : 'Próxima semana'}">›</button>
        <strong class="agp-periodo" aria-live="polite">${esc(periodo.titulo)}</strong>
      </div>
      <div class="agp-camadas-escolha" role="group" aria-label="Camadas opcionais">
        ${camada('sessoes', 'Sessões de julgamento', 'Julgamentos com data marcada, da aba Julgamentos. Não entram na contagem de casos.', typeof julgamentosProntos === 'function')}
        ${camada('sancoes', 'Vencimentos de sanção', 'O "Regularizar até" e os vencimentos da cobrança, do painel de Sanções. Não entram na contagem de casos.', typeof sxSancoesLancadas === 'function' && typeof sxDados === 'function')}
      </div>
      <button type="button" class="agp-botao" data-agp-filtros aria-expanded="${agpUI.filtrosAbertos}">Filtros${ativos ? ` (${ativos})` : ''} <span aria-hidden="true">${agpUI.filtrosAbertos ? '▴' : '▾'}</span></button>
      <button type="button" class="agp-botao" data-agp-exportar title="Uma linha por pendência, com tudo o que está no recorte">Exportar Excel</button>
    </div>`;
}

function agpFiltrosHtml(doEscopo, totalFiltrado) {
  if (!agpUI.filtrosAbertos || typeof prazoMultiSelect !== 'function') return '';
  const f = agpFiltros;
  const registros = doEscopo.map((p) => p.registro);
  const campo = (rotulo, conteudo) => `<div class="deadline-field"><span class="deadline-label">${esc(rotulo)}</span>${conteudo}</div>`;
  const opcoes = (chave, ordenar) => prazoOpcoesDe(registros, chave, ordenar);
  const equipe = inicioEscopo() === 'equipe';
  const chips = [];
  const chip = (c, v, rotulo) => chips.push(`<button type="button" class="prazos-chip" data-agp-chip="${esc(c)}" data-agp-chip-valor="${esc(v)}" aria-label="Remover filtro ${esc(rotulo)}">${esc(rotulo)} <span aria-hidden="true">×</span></button>`);
  AGP_FILTRO_CAMPOS.forEach((c) => f[c].forEach((v) => chip(c, v, c === 'series' ? `Série ${v}` : v)));
  return `
    <section class="op-filter-grid" aria-label="Filtros dos prazos">
      ${equipe ? campo('Responsável', prazoMultiSelect('responsaveis', opcoes('responsavelPrazo'), f.responsaveis, 'Todos')) : ''}
      ${campo('Clube', prazoMultiSelect('clubes', opcoes('clubePrazo'), f.clubes, 'Todos'))}
      ${campo('Origem', prazoMultiSelect('origens', opcoes('origemPrazo'), f.origens, 'Todas'))}
      ${campo('Série', prazoMultiSelect('series', opcoes('seriePrazo', compararCaso), f.series, 'Todas'))}
      ${campo('Etapa', prazoMultiSelect('etapas', opcoes('etapaBasePrazo'), f.etapas, 'Todas'))}
      ${campo('Tipo', prazoMultiSelect('tipos', PRAZO_TIPOS.map((t) => [t, t]), f.tipos, 'Tarefas e etapas'))}
      ${campo('Processo', prazoMultiSelect('processos', PRAZO_PROCESSOS.map((x) => [x, x]), f.processos, 'Todos'))}
      <div class="prazos-filtros-foot">
        <div class="prazos-chips">${chips.join('') || '<span class="quick-filter-note">Nenhum filtro ativo.</span>'}</div>
        <div class="prazos-filtros-resumo">
          <span class="quick-filter-note"><strong>${esc(totalFiltrado)}</strong> de ${esc(doEscopo.length)} pendências</span>
          ${agpFiltrosAtivos() ? '<button type="button" class="prazos-limpar" data-agp-limpar>Limpar filtros</button>' : ''}
        </div>
      </div>
    </section>`;
}

function agpDiaHtml(iso, { montado, periodo, hojeIso, selecionado, maximo, sessoes, sancoes }) {
  const d = agpData(iso);
  const dia = montado.dias.get(iso);
  const casos = dia ? dia.casos.size : 0;
  const motivo = agpMotivoNaoUtil(iso);
  const passado = iso < hojeIso;
  const foraDoMes = periodo.mes !== null && d.getMonth() !== periodo.mes;
  const classes = ['agp-dia', `nivel-${agpNivel(casos, maximo)}`];
  if (iso === hojeIso) classes.push('hoje');
  if (motivo) classes.push('nao-util');
  if (passado) classes.push('passado');
  if (foraDoMes) classes.push('fora-do-mes');
  if (iso === selecionado) classes.push('selecionado');
  const grupos = dia ? AGP_GRUPOS.filter((g) => dia.grupos[g.key].size).map((g) => `<span class="agp-g ${g.key}" title="${esc(g.titulo)}">${dia.grupos[g.key].size} ${g.rotulo}</span>`).join('') : '';
  const nSessoes = sessoes ? (sessoes.get(iso) || []).length : 0;
  const nSancoes = sancoes ? (sancoes.get(iso) || []).length : 0;
  const camadas = [
    nSessoes ? `<span class="agp-c sessoes" title="Sessões de julgamento. Não entram na contagem de casos.">⚖ ${agpPlural(nSessoes, 'sessão', 'sessões')}</span>` : '',
    nSancoes ? `<span class="agp-c sancoes" title="Vencimentos de sanção. Não entram na contagem de casos.">◆ ${agpPlural(nSancoes, 'sanção', 'sanções')}</span>` : '',
  ].join('');
  const rotulo = `${AGP_DIA_EXTENSO[d.getDay()]}, ${agpBr(iso)}${iso === hojeIso ? ', hoje' : ''}${motivo ? `, ${motivo}` : ''}: ${casos ? `${agpPlural(casos, 'caso vence', 'casos vencem')}` : 'nenhum prazo'}`;
  return `
    <button type="button" class="${classes.join(' ')}" data-agp-dia="${iso}" data-agp-casos="${casos}" aria-pressed="${iso === selecionado}" aria-label="${esc(rotulo)}">
      <span class="agp-dia-topo"><span class="agp-dia-num">${d.getDate()}</span>${d.getDate() === 1 || iso === periodo.dias[0] ? `<span class="agp-dia-mes">${AGP_MESES[d.getMonth()].slice(0, 3)}</span>` : ''}${iso === hojeIso ? '<span class="agp-etq hoje">hoje</span>' : ''}${motivo ? `<span class="agp-etq nu">${motivo}</span>` : ''}</span>
      ${casos ? `<span class="agp-dia-casos"><strong>${casos}</strong> ${casos === 1 ? 'caso' : 'casos'}</span><span class="agp-dia-grupos">${grupos}</span>` : ''}
      ${casos && motivo ? '<span class="agp-aviso">⚠ prazo em dia não útil</span>' : ''}
      ${camadas ? `<span class="agp-dia-camadas">${camadas}</span>` : ''}
    </button>`;
}

function agpGradeHtml(ctx) {
  const { periodo } = ctx;
  return `
    <section class="agp-grade ${agpUI.vista}" aria-label="Prazos por dia, ${esc(periodo.titulo)}">
      <div class="agp-cabecalho" aria-hidden="true">${AGP_SEMANA.map((n) => `<span>${n}</span>`).join('')}</div>
      <div class="agp-dias">${periodo.dias.map((iso) => agpDiaHtml(iso, ctx)).join('')}</div>
      <p class="agp-legenda"><span class="agp-g clube">clube</span><span class="agp-g equipe">equipe</span><span class="agp-g decisao">decisão</span><span class="agp-legenda-nota">O número grande é de casos, não de pendências. Dias mais carregados ficam mais escuros.</span></p>
    </section>`;
}

function agpItemHtml(p, linhas, equipe) {
  const grupo = AGP_GRUPOS.find((g) => g.key === agpGrupoDe(p));
  const gera = agpGeraTexto(p, linhas);
  return `
    <li class="agp-item" data-numero="${esc(p.numero)}" data-etapa-id="${esc(p.etapaId ?? '')}">
      <span class="agp-tag ${p.tipo === 'Tarefa' ? 'is-tarefa' : 'is-etapa'}">${esc(p.tipo)}</span>
      <span class="agp-item-etapa">${esc(p.etapaNome || '—')}${p.detalhe ? `<small>${esc(p.detalhe)}</small>` : ''}${gera ? `<small class="agp-gera">${esc(gera)}</small>` : ''}</span>
      <span class="agp-g ${grupo.key}" title="${esc(grupo.titulo)}">${esc(p.dono === 'UT' || !p.dono ? 'Equipe' : p.dono)}</span>
      ${equipe ? `<span class="agp-item-resp">${esc(p.responsavel || '—')}</span>` : ''}
    </li>`;
}

function agpLinhaHtml(c, iso, linhas, equipe) {
  const varias = c.itens.length > 1;
  const chave = `${iso}|${c.numero}`;
  const aberta = varias && agpUI.abertos.has(chave);
  const primeira = c.itens[0];
  const etapas = Array.from(new Set(c.itens.map((p) => p.etapaNome || '—')));
  const responsaveis = Array.from(new Set(c.itens.map((p) => p.responsavel || '—')));
  const gera = !varias ? agpGeraTexto(primeira, linhas) : '';
  const grupos = c.grupos.map((g) => { const def = AGP_GRUPOS.find((x) => x.key === g); return `<span class="agp-g ${g}" title="${esc(def.titulo)}">${def.rotulo}</span>`; }).join('');
  return `
    <tr class="agp-linha" tabindex="0" role="button" data-numero="${esc(c.numero)}" data-etapa-id="${esc(primeira.etapaId ?? '')}" aria-label="Abrir o Caso ${esc(c.numero)}">
      <td class="agp-col-abre">${varias ? `<button type="button" class="agp-expande" data-agp-expande="${esc(chave)}" aria-expanded="${aberta}" aria-label="${aberta ? 'Recolher' : 'Mostrar'} as ${c.itens.length} pendências do Caso ${esc(c.numero)} neste dia">${aberta ? '▾' : '▸'}</button>` : ''}</td>
      <td class="agp-col-caso"><strong>Caso ${esc(c.numero)}</strong></td>
      <td>${esc(c.partes || '—')}</td>
      <td>${esc(c.origem || '—')}</td>
      <td class="agp-col-serie">${esc(c.serie || '—')}</td>
      <td>${varias ? `<strong class="agp-varias">${c.itens.length} pendências</strong><small>${esc(etapas.join(' · '))}</small>` : `${esc(primeira.etapaNome || '—')}${gera ? `<small class="agp-gera">${esc(gera)}</small>` : ''}`}</td>
      ${equipe ? `<td>${esc(responsaveis.join(', '))}</td>` : ''}
      <td class="agp-col-grupos">${grupos}</td>
    </tr>
    ${aberta ? `<tr class="agp-sub"><td></td><td colspan="${equipe ? 7 : 6}"><ul class="agp-itens">${c.itens.map((p) => agpItemHtml(p, linhas, equipe)).join('')}</ul></td></tr>` : ''}`;
}

function agpMarcacoesHtml(titulo, classe, lista) {
  if (!lista || !lista.length) return '';
  return `<div class="agp-marcacoes ${classe}"><h4>${esc(titulo)} <small>não entram na contagem de casos</small></h4><ul>${lista.map((m) => `<li><button type="button" class="agp-link" data-agp-caso="${esc(m.caso)}">Caso ${esc(m.caso)}</button>${m.clube ? ` · ${esc(m.clube)}` : ''} · ${esc(m.texto)}</li>`).join('')}</ul></div>`;
}

function agpListaDoDiaHtml(iso, { montado, hojeIso, sessoes, sancoes }) {
  if (!iso) return '<section class="agp-lista vazia"><p>Clique num dia da grade para ver os casos que vencem nele.</p></section>';
  const d = agpData(iso);
  const dia = montado.dias.get(iso);
  const linhas = typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
  const equipe = inicioEscopo() === 'equipe';
  const casos = dia ? agpLinhasDoDia(dia.itens) : [];
  const motivo = agpMotivoNaoUtil(iso);
  const titulo = `${AGP_DIA_EXTENSO[d.getDay()]}, ${d.getDate()} de ${AGP_MESES[d.getMonth()]} de ${d.getFullYear()}`;
  const resumo = dia ? agpGeraResumo(dia.itens, linhas) : [];
  const grupos = dia ? AGP_GRUPOS.filter((g) => dia.grupos[g.key].size).map((g) => `<span class="agp-g ${g.key}" title="${esc(g.titulo)}">${dia.grupos[g.key].size} ${g.rotulo}</span>`).join('') : '';
  const corpo = casos.length
    ? `<div class="agp-tabela-wrap"><table class="agp-tabela">
        <thead><tr><th class="agp-col-abre" aria-label="Mostrar as pendências do caso"></th><th>Caso</th><th>Partes</th><th>Tipo do caso</th><th>Série</th><th>Etapa</th>${equipe ? '<th>Responsável</th>' : ''}<th>Com quem</th></tr></thead>
        <tbody>${casos.map((c) => agpLinhaHtml(c, iso, linhas, equipe)).join('')}</tbody>
      </table></div>`
    : `<p class="agp-vazio">${iso < hojeIso ? 'Dia já passado: o que venceu nele está nas vencidas, no Início.' : 'Nenhum prazo vence neste dia.'}</p>`;
  return `
    <section class="agp-lista" data-agp-lista="${iso}" aria-label="Prazos de ${esc(agpBr(iso))}">
      <header class="agp-lista-head">
        <div>
          <h3>${esc(titulo)}${iso === hojeIso ? ' <span class="agp-etq hoje">hoje</span>' : ''}</h3>
          ${dia ? `<p class="agp-lista-conta"><strong>${agpPlural(dia.casos.size, 'caso', 'casos')}</strong> · ${agpPlural(dia.itens.length, 'pendência', 'pendências')} ${grupos}</p>` : ''}
        </div>
        ${motivo ? `<p class="agp-aviso grande">⚠ ${motivo === 'feriado' ? 'Feriado' : 'Fim de semana'}${dia ? ': há prazo marcado em dia não útil. Confira a data.' : ''}</p>` : ''}
      </header>
      ${resumo.length ? `<ul class="agp-gera-resumo">${resumo.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${corpo}
      ${agpMarcacoesHtml('Sessões de julgamento neste dia', 'sessoes', sessoes ? sessoes.get(iso) : null)}
      ${agpMarcacoesHtml('Vencimentos de sanção neste dia', 'sancoes', sancoes ? sancoes.get(iso) : null)}
    </section>`;
}

// Rodapé: o que não cabe na grade ou merece conferência.
function agpConferirHtml(montado) {
  const casosDe = (itens, comData) => {
    const porCaso = new Map();
    itens.forEach((p) => { const k = String(p.numero); if (!porCaso.has(k)) porCaso.set(k, new Set()); if (comData) porCaso.get(k).add(agpBrCurto(agpIsoDe(p))); });
    return Array.from(porCaso.entries())
      .sort((a, b) => (typeof compararCaso === 'function' ? compararCaso(a[0], b[0]) : 0))
      .map(([caso, datas]) => `<button type="button" class="agp-caso-chip" data-agp-caso="${esc(caso)}">Caso ${esc(caso)}${datas.size ? ` · ${esc(Array.from(datas).join(', '))}` : ''}</button>`).join('');
  };
  const linha = (rotulo, itens, comData, chave) => (itens.length
    ? `<div class="agp-conferir-linha" data-agp-conferir="${chave}"><p><strong>${rotulo}:</strong> ${agpPlural(itens.length, 'pendência', 'pendências')} em ${agpPlural(agpCasos(itens), 'caso', 'casos')}</p><div class="agp-caso-chips">${casosDe(itens, comData)}</div></div>`
    : `<div class="agp-conferir-linha" data-agp-conferir="${chave}"><p><strong>${rotulo}:</strong> nenhuma.</p></div>`);
  return `
    <section class="agp-conferir" aria-label="Para conferir">
      <h3>Para conferir</h3>
      ${linha('Sem prazo', montado.semPrazo, false, 'sem-prazo')}
      ${linha('Prazo em dia não útil', montado.naoUtil, true, 'nao-util')}
    </section>`;
}

let agpRenderizando = false;
async function renderAgendaPrazos() {
  const panel = document.querySelector('#agenda-prazos');
  if (!panel) return;
  if (agpRenderizando) return;
  agpRenderizando = true;
  try {
    if (typeof garantirDadosTarefasCarregados === 'function') await garantirDadosTarefasCarregados();
    if (typeof garantirDadosFluxogramaCarregados === 'function') await garantirDadosFluxogramaCarregados();
    if (typeof cbCarregar === 'function') await cbCarregar();
  } finally {
    agpRenderizando = false;
  }

  const hojeIso = agpHojeIso();
  const doEscopo = agpListaDoEscopo();
  const lista = agpListaVisivel(doEscopo);
  const montado = agpMontar(lista, hojeIso);
  const periodo = agpPeriodo(agpUI.vista, agpUI.ancora || hojeIso);
  // Sem escolha, a lista aberta é a de hoje (quando hoje está na grade).
  const selecionado = agpUI.dia && periodo.dias.includes(agpUI.dia) ? agpUI.dia : (periodo.dias.includes(hojeIso) && !agpUI.dia ? hojeIso : (periodo.dias.includes(agpUI.dia) ? agpUI.dia : ''));
  const maximo = periodo.dias.reduce((m, iso) => Math.max(m, montado.dias.has(iso) ? montado.dias.get(iso).casos.size : 0), 0);
  const sessoes = agpUI.camadas.sessoes ? agpCamadaSessoes() : null;
  const sancoes = agpUI.camadas.sancoes ? agpCamadaSancoes(hojeIso) : null;
  const ctx = { montado, periodo, hojeIso, selecionado, maximo, sessoes, sancoes };

  panel.innerHTML = `
    <div class="agp-layout" data-agp-vista-atual="${agpUI.vista}">
      ${agpTopoHtml(montado)}
      ${agpVencidasHtml(montado)}
      ${agpBarraHtml(periodo)}
      ${agpFiltrosHtml(doEscopo, lista.length)}
      ${agpGradeHtml(ctx)}
      ${agpListaDoDiaHtml(selecionado, ctx)}
      ${agpConferirHtml(montado)}
    </div>`;
  conectarControlesAgendaPrazos();
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel('agenda-prazos');
}

// Abre o caso na página do caso, com a etapa da pendência aberta (como no Início).
function agpAbrirCaso(numero, etapaId) {
  if (numero && typeof casoSelecionado !== 'undefined') casoSelecionado = String(numero);
  if (typeof renderizarFluxograma === 'function') renderizarFluxograma();
  const nav = document.querySelector('.nav-item[data-panel="fluxograma"]');
  if (nav && typeof activatePanel === 'function') activatePanel('fluxograma', nav);
  if (etapaId && typeof abrirDrawerEtapa === 'function') abrirDrawerEtapa(etapaId);
}

function conectarControlesAgendaPrazos() {
  const painel = document.querySelector('#agenda-prazos');
  if (!painel) return;
  const todos = (seletor) => painel.querySelectorAll(seletor);
  const redesenhar = (foco) => renderAgendaPrazos().then(() => { if (foco) document.querySelector(`#agenda-prazos ${foco}`)?.focus(); });

  // Escopo: o mesmo "Só as minhas / Equipe" do Início (a escolha é uma só).
  todos('[data-agp-escopo]').forEach((btn) => btn.addEventListener('click', () => {
    inicioEscopoEscolhido = btn.dataset.agpEscopo === 'equipe' ? 'equipe' : 'minhas';
    try { localStorage.setItem(INICIO_ESCOPO_STORAGE, inicioEscopoEscolhido); } catch (erro) { /* a escolha vale só até recarregar */ }
    if (inicioEscopoEscolhido === 'minhas') {
      agpFiltros.responsaveis = []; // o filtro por responsável só existe na visão da equipe
      if (typeof prazosFiltros !== 'undefined') prazosFiltros.responsaveis = [];
    }
    redesenhar(`[data-agp-escopo="${inicioEscopoEscolhido}"]`);
  }));
  todos('[data-agp-inicio]').forEach((btn) => btn.addEventListener('click', () => document.querySelector('.nav-item[data-panel="inicio"]')?.click()));

  todos('[data-agp-vista]').forEach((btn) => btn.addEventListener('click', () => {
    agpUI.vista = btn.dataset.agpVista === 'mes' ? 'mes' : 'semana';
    try { localStorage.setItem(AGP_VISTA_STORAGE, agpUI.vista); } catch (erro) { /* vale até recarregar */ }
    redesenhar(`[data-agp-vista="${agpUI.vista}"]`);
  }));
  todos('[data-agp-nav]').forEach((btn) => btn.addEventListener('click', () => {
    const sentido = Number(btn.dataset.agpNav);
    if (!sentido) { agpUI.ancora = ''; agpUI.dia = ''; }
    else agpUI.ancora = agpNavegar(agpUI.vista, agpUI.ancora || agpHojeIso(), sentido);
    redesenhar(`[data-agp-nav="${btn.dataset.agpNav}"]`);
  }));
  todos('[data-agp-camada]').forEach((caixa) => caixa.addEventListener('change', () => {
    agpUI.camadas[caixa.dataset.agpCamada] = caixa.checked;
    redesenhar(`[data-agp-camada="${caixa.dataset.agpCamada}"]`);
  }));

  todos('[data-agp-filtros]').forEach((btn) => btn.addEventListener('click', () => { agpUI.filtrosAbertos = !agpUI.filtrosAbertos; redesenhar('[data-agp-filtros]'); }));
  todos('[data-prazo-multi]').forEach((det) => {
    const campo = det.dataset.prazoMulti;
    det.querySelector('.op-multi-apply')?.addEventListener('click', () => {
      agpFiltros[campo] = Array.from(det.querySelectorAll('input[type="checkbox"]:checked')).map((caixa) => caixa.value);
      redesenhar();
    });
    det.querySelector('.op-multi-clear')?.addEventListener('click', () => { agpFiltros[campo] = []; redesenhar(); });
  });
  todos('[data-agp-chip]').forEach((chip) => chip.addEventListener('click', () => {
    const campo = chip.dataset.agpChip;
    if (Array.isArray(agpFiltros[campo])) agpFiltros[campo] = agpFiltros[campo].filter((v) => v !== chip.dataset.agpChipValor);
    redesenhar();
  }));
  todos('[data-agp-limpar]').forEach((btn) => btn.addEventListener('click', () => { agpLimparFiltros(); redesenhar('[data-agp-filtros]'); }));
  todos('[data-agp-exportar]').forEach((btn) => btn.addEventListener('click', (event) => exportarAgendaPrazosExcel(event.currentTarget)));

  // Dia da grade: abre a lista daquele dia, abaixo.
  todos('[data-agp-dia]').forEach((btn) => btn.addEventListener('click', () => {
    agpUI.dia = btn.dataset.agpDia;
    redesenhar(`[data-agp-dia="${agpUI.dia}"]`);
  }));
  // Caso com mais de uma pendência no dia: a seta mostra e esconde.
  todos('[data-agp-expande]').forEach((btn) => btn.addEventListener('click', (event) => {
    event.stopPropagation();
    const chave = btn.dataset.agpExpande;
    if (agpUI.abertos.has(chave)) agpUI.abertos.delete(chave); else agpUI.abertos.add(chave);
    renderAgendaPrazos().then(() => Array.from(document.querySelectorAll('#agenda-prazos [data-agp-expande]')).find((b) => b.dataset.agpExpande === chave)?.focus());
  }));
  // Linha do caso (ou uma pendência dele): abre o caso.
  todos('.agp-linha, .agp-item').forEach((el) => {
    const abrir = () => agpAbrirCaso(el.dataset.numero, el.dataset.etapaId);
    el.addEventListener('click', (event) => { if (event.target.closest('[data-agp-expande]')) return; abrir(); });
    if (el.matches('.agp-linha')) el.addEventListener('keydown', (event) => { if (event.target === el && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); abrir(); } });
  });
  todos('[data-agp-caso]').forEach((btn) => btn.addEventListener('click', () => agpAbrirCaso(btn.dataset.agpCaso, '')));
}

if (typeof navItems !== 'undefined') {
  navItems.forEach((item) => {
    if (item.dataset.panel !== 'agenda-prazos') return;
    item.addEventListener('click', renderAgendaPrazos);
  });
}
if (typeof document !== 'undefined' && document.querySelector('#agenda-prazos')?.classList.contains('active-panel')) renderAgendaPrazos();
