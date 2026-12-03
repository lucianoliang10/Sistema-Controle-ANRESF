// Pilares › Solvência, em abas: Panorama, Cruzamento A × B, Custo de elenco
// e Base de dados (a barra de abas está em js/panels/pilares.js).
//
// Os cálculos estão em js/solvencia.js. Aqui ficam o carregamento dos ciclos
// (a lista vem primeiro; a base de cada ciclo só quando é escolhida), as
// telas e a importação da planilha, que é lida no próprio navegador. A aba
// Custo de elenco e a importação da folha estão em
// js/panels/solvencia-elenco.js.

const SOLV_PAINEIS = { 'solv-panorama': 'panorama', 'solv-cruzamento': 'cruzamento', 'solv-elenco': 'elenco', 'solv-base': 'base' };
const SOLV_TITULOS = { panorama: 'Panorama', cruzamento: 'Cruzamento A × B', elenco: 'Custo de elenco', base: 'Base de dados' };
const SOLV_PARES_VISIVEIS = 30;
const SOLV_MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// `sel` guarda o que está marcado em cada lista suspensa (vazio = todos):
// serie vale no Panorama e no Cruzamento; clube, status e regime, no Panorama.
// `menu` é a lista aberta no momento.
const solvUI = { sel: { serie: [], clube: [], status: [], regime: [] }, menu: '', ciclo: '', ordem: 'valor', situacao: '', clube: '', aproximados: false, abertos: new Set(), todosPares: false, importacao: null, aviso: null };
// `ciclos`: a lista (sem as linhas), da data de corte mais antiga para a mais
// nova. `porCorte`: a base já expandida de cada ciclo aberto nesta sessão.
const solvDados = { carregado: false, promessa: null, erro: '', semTabela: false, perfil: '', ciclos: [], porCorte: new Map(), pedidos: new Map(), erroCiclo: new Map() };

const solvEsc = (t) => String(t === null || t === undefined ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const solvReais = (v) => `R$ ${Math.round(v || 0).toLocaleString('pt-BR')}`;
// "R$ 1,16 bi", "R$ 639 mi", "R$ 125 mil": curto para caber nos quadros.
function solvCurto(v) {
  const n = Math.abs(v || 0); const sinal = v < 0 ? '−' : '';
  const f = (x, casas) => x.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  if (n >= 1e9) return `${sinal}R$ ${f(n / 1e9, 2)} bi`;
  if (n >= 1e6) return `${sinal}R$ ${f(n / 1e6, n >= 1e8 ? 0 : 1)} mi`;
  if (n >= 1e3) return `${sinal}R$ ${f(n / 1e3, 0)} mil`;
  return `${sinal}R$ ${f(n, 0)}`;
}
const solvData = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
const solvPlural = (n, um, varios) => `${Number(n || 0).toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
function solvDelta(v, base) {
  if (v === null || v === undefined) return '<span class="sv-delta">novo no ciclo</span>';
  if (Math.abs(v) < 1) return '<span class="sv-delta">sem mudança</span>';
  const pct = base ? ` (${v > 0 ? '+' : '−'}${Math.abs((v / base) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%)` : '';
  return `<span class="sv-delta ${v > 0 ? 'sobe' : 'desce'}" title="${solvEsc(solvReais(v))}">${v > 0 ? '▲' : '▼'} ${solvCurto(Math.abs(v))}${pct}</span>`;
}
function solvDataHora(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

function solvPodeImportar() { return solvDados.perfil === 'adm'; }
function solvPainelAtivo() { const id = document.querySelector('.panel.active-panel')?.id; return SOLV_PAINEIS[id] ? id : ''; }

// ---------- carregamento ----------

async function solvCarregarLista(forcar = false) {
  if (solvDados.carregado && !forcar) return undefined;
  if (solvDados.promessa && !forcar) return solvDados.promessa;
  solvDados.promessa = (async () => {
    try {
      const resposta = await fetch('/api/solvencia');
      const dados = await resposta.json().catch(() => null);
      if (!resposta.ok || !dados) throw new Error((dados && dados.erro) || 'Não foi possível carregar os ciclos de solvência.');
      solvDados.erro = '';
      solvDados.semTabela = Boolean(dados.semTabela);
      solvDados.semColunaElenco = Boolean(dados.semColunaElenco);
      solvDados.perfil = dados.perfil || (typeof perfilAtual === 'function' ? perfilAtual() : '');
      solvDados.ciclos = (Array.isArray(dados.ciclos) ? dados.ciclos : []).filter((c) => c && c.corte).sort((a, b) => String(a.corte).localeCompare(String(b.corte)));
    } catch (erro) {
      solvDados.erro = erro.message || 'Não foi possível carregar os ciclos de solvência.';
    }
    solvDados.carregado = true;
    solvDados.promessa = null;
  })();
  return solvDados.promessa;
}

// Baixa e expande a base de um ciclo, uma vez só por sessão.
function solvCarregarCiclo(corte) {
  if (solvDados.porCorte.has(corte)) return Promise.resolve();
  if (solvDados.pedidos.has(corte)) return solvDados.pedidos.get(corte);
  solvDados.erroCiclo.delete(corte);
  const pedido = (async () => {
    try {
      const resposta = await fetch(`/api/solvencia?corte=${encodeURIComponent(corte)}`);
      const dados = await resposta.json().catch(() => null);
      if (!resposta.ok || !dados) throw new Error((dados && dados.erro) || 'Não foi possível carregar a base do ciclo.');
      solvDados.porCorte.set(corte, solvExpandir(dados.dados));
    } catch (erro) {
      solvDados.erroCiclo.set(corte, erro.message || 'Não foi possível carregar a base do ciclo.');
    }
    solvDados.pedidos.delete(corte);
  })();
  solvDados.pedidos.set(corte, pedido);
  return pedido;
}

// ---------- peças comuns ----------

function solvHero(tipo, texto, acoes = '') {
  return `<section class="op-hero"><div><span class="op-pill">Solvência</span><h2>${solvEsc(SOLV_TITULOS[tipo])}</h2><p>${texto}</p></div>${acoes ? `<div class="op-actions">${acoes}</div>` : ''}</section>`;
}

function solvAviso() {
  if (!solvUI.aviso) return '';
  return `<div class="ind-aviso ${solvUI.aviso.tipo === 'erro' ? 'erro' : 'ok'}" role="status">${solvEsc(solvUI.aviso.texto)}</div>`;
}

// Estados em que não há o que mostrar: carregando, erro, sem tabela, sem ciclos.
function solvEstadoVazio(tipo) {
  let corpo = '';
  if (!solvDados.carregado) corpo = 'Carregando os ciclos de solvência…';
  else if (solvDados.erro) corpo = `${solvEsc(solvDados.erro)} <button type="button" class="op-btn" data-sv-acao="recarregar">Tentar de novo</button>`;
  else if (solvDados.semTabela) corpo = '<strong>Falta criar a tabela da solvência no Supabase.</strong><br>Rode no SQL Editor o comando de criação da tabela <code>solvencia_ciclos</code> e recarregue esta página.';
  else if (!solvDados.ciclos.length && tipo !== 'base') corpo = `<strong>Nenhum ciclo de solvência foi importado.</strong><br>${solvPodeImportar() ? 'Abra a aba <b>Base de dados</b> e use <b>Importar planilha</b> para carregar a base consolidada de um ciclo.' : 'Um administrador precisa importar a base consolidada na aba Base de dados.'}`;
  if (!corpo) return '';
  return `<div class="op-layout">${solvHero(tipo, '')}<section class="op-card"><div class="op-card-body"><div class="op-empty">${corpo}</div></div></section></div>`;
}

function solvBarras(titulo, sub, itens, cor = 'neutro') {
  const max = Math.max(...itens.map((i) => i.valor), 1);
  const total = itens.reduce((s, i) => s + i.valor, 0) || 1;
  return `<section class="sv-card"><h3>${solvEsc(titulo)}</h3>${sub ? `<p class="sv-sub">${solvEsc(sub)}</p>` : ''}
    <div class="sv-barras">${itens.map((i) => `<div class="sv-barra" title="${solvEsc(`${i.nome}: ${solvReais(i.valor)}${i.linhas !== undefined ? ` em ${solvPlural(i.linhas, 'linha', 'linhas')}` : ''}`)}">
      <span class="sv-barra-nome">${solvEsc(i.nome)}</span><span class="sv-trilho"><i class="sv-cor-${i.cor || cor}" style="width:${Math.max((i.valor / max) * 100, i.valor ? 1 : 0)}%"></i></span>
      <b>${solvCurto(i.valor)}</b><small>${Math.round((i.valor / total) * 100)}%</small></div>`).join('') || '<p class="sv-vazio">Sem valores.</p>'}</div></section>`;
}

function solvKpi(valor, rotulo, sub, cls = '') {
  return `<div class="sv-kpi ${cls}"><strong>${valor}</strong><span>${solvEsc(rotulo)}</span><small>${sub}</small></div>`;
}

// Lista suspensa com caixas de seleção: dá para marcar mais de uma opção, e a
// lista fica aberta enquanto se marca. `unica` troca para escolha única (a
// data de corte: cada corte é uma fotografia, não faz sentido somar duas).
function solvMulti(id, rotulo, todos, opcoes, marcados, unica = false) {
  const nomes = opcoes.filter(([v]) => marcados.includes(v)).map(([, r]) => r);
  const resumo = !nomes.length ? todos : (nomes.length <= 2 ? nomes.join(', ') : `${nomes.length} selecionados`);
  const aberto = solvUI.menu === id;
  return `<div class="sv-multi${nomes.length && !unica ? ' ativo' : ''}${aberto ? ' aberto' : ''}" data-sv-multi="${id}">
      <span class="sv-rotulo" id="sv-rot-${id}">${solvEsc(rotulo)}</span>
      <button type="button" class="sv-multi-botao" data-sv-abrir="${id}" aria-haspopup="true" aria-expanded="${aberto}" aria-labelledby="sv-rot-${id}" title="${solvEsc(nomes.join(', '))}"><span>${solvEsc(resumo)}</span><b aria-hidden="true">⌄</b></button>
      ${aberto ? `<div class="sv-menu" role="group" aria-labelledby="sv-rot-${id}">
        <div class="sv-menu-lista">${opcoes.map(([v, r]) => `<label class="sv-opcao"><input type="${unica ? 'radio' : 'checkbox'}" name="sv-op-${id}" data-sv-opcao="${id}" value="${solvEsc(v)}"${marcados.includes(v) ? ' checked' : ''}><span>${solvEsc(r)}</span></label>`).join('')}</div>
        <div class="sv-menu-pe">${unica ? '<span></span>' : `<button type="button" data-sv-zerar="${id}"${marcados.length ? '' : ' disabled'}>Desmarcar tudo</button>`}<button type="button" data-sv-fechar>Pronto</button></div>
      </div>` : ''}
    </div>`;
}

// Barra de filtros: data de corte e série valem no Panorama e no Cruzamento;
// `extras` são as listas próprias de cada tela.
function solvBarraFiltros(extras = '') {
  return `<div class="sv-filtros sv-listas">
      ${solvMulti('ciclo', 'Data de corte', '—', solvDados.ciclos.map((c) => [c.corte, solvData(c.corte)]), [solvUI.ciclo], true)}
      ${solvMulti('serie', 'Série', 'Todas', [['A', 'Série A'], ['B', 'Série B']], solvUI.sel.serie)}
      ${extras}</div>`;
}

// ---------- panorama ----------

// Tudo o que a tela do panorama usa, já com os filtros da tela aplicados.
function solvVisaoPanorama() {
  const cortes = solvDados.ciclos.map((c) => c.corte);
  const i = cortes.indexOf(solvUI.ciclo);
  const ciclo = solvDados.porCorte.get(cortes[i]);
  const cicloAnterior = i > 0 ? solvDados.porCorte.get(cortes[i - 1]) : null;
  // Opções das listas: o que existe no ciclo escolhido (e na série, se houver).
  const sel = solvUI.sel;
  const daSerie = (serie) => !sel.serie.length || sel.serie.includes(serie);
  const doCiclo = ciclo.linhas.filter((l) => daSerie(l.serie));
  const declarantes = ciclo.declarantes.filter((d) => daSerie(d.serie));
  const opClubes = Array.from(new Set([...declarantes.map((d) => d.nome), ...doCiclo.map((l) => l.clube)])).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const opStatus = Array.from(new Set(doCiclo.map((l) => l.status))).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const opRegimes = [['transitoria', 'Transitória (registro até 2025)'], ['plena', 'Aplicação plena (registro a partir de 2026)']];
  if (doCiclo.some((l) => l.regime === 'sem-data')) opRegimes.push(['sem-data', 'Sem data de registro']);
  // Marcado que não existe mais nas opções (mudou o corte ou a série) cai.
  sel.clube = sel.clube.filter((c) => opClubes.includes(c));
  sel.status = sel.status.filter((x) => opStatus.includes(x));
  sel.regime = sel.regime.filter((x) => opRegimes.some(([v]) => v === x));
  const filtro = { series: sel.serie, clubes: sel.clube, status: sel.status, regimes: sel.regime };
  const atual = solvPanorama(ciclo, filtro);
  const anterior = cicloAnterior ? solvPanorama(cicloAnterior, filtro) : null;
  const v = solvVariacao(atual, anterior);
  const ordenados = atual.clubes.slice().sort(solvUI.ordem === 'variacao' && v ? ((a, b) => (v.clubes.get(b.nome) || 0) - (v.clubes.get(a.nome) || 0)) : (solvUI.ordem === 'nome' ? ((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')) : ((a, b) => b.valor - a.valor)));
  return {
    corte: cortes[i], corteAnterior: i > 0 ? cortes[i - 1] : '', atual, anterior, v, ordenados, opClubes, opStatus, opRegimes,
    declarantes: sel.clube.length || declarantes.length || atual.clubesDeclarantes,
    temFiltro: Boolean(sel.serie.length || sel.clube.length || sel.status.length || sel.regime.length),
  };
}

function solvHtmlPanorama() {
  const p = solvVisaoPanorama();
  const { atual, anterior, v, ordenados } = p;
  const sel = solvUI.sel;
  const barra = `${solvMulti('clube', 'Clube', 'Todos', p.opClubes.map((c) => [c, c]), sel.clube)}
      ${solvMulti('status', 'Status', 'Todos', p.opStatus.map((x) => [x, x]), sel.status)}
      ${solvMulti('regime', 'Regime da dívida', 'Todos', p.opRegimes, sel.regime)}
      ${p.temFiltro ? '<button type="button" class="sv-chip" data-sv-acao="limpar-panorama">Limpar filtros</button>' : ''}
      <span class="sv-conta">${solvPlural(atual.linhas, 'valor em atraso', 'valores em atraso')}</span>`;
  const antes = anterior ? `em relação a ${solvData(p.corteAnterior)}` : '';
  const comAtraso = atual.clubes.filter((c) => c.valor > 0).length;
  const tipo = (t, cor) => solvKpi(solvCurto(atual.porTipo[t].valor), SOLV_TIPOS[t].rotulo, `${solvPlural(atual.porTipo[t].clubes, 'clube', 'clubes')} · ${Math.round((atual.porTipo[t].valor / (atual.total || 1)) * 100)}% do total${v ? `<br>${solvDelta(v.porTipo[t], anterior.porTipo[t].valor)}` : ''}`, `sv-borda-${cor}`);
  const max = Math.max(...atual.clubes.map((c) => c.valor), 1);
  const seg = (c, t, cor) => (c[t] > 0 ? `<i class="sv-cor-${cor}" style="width:${(c[t] / max) * 100}%" title="${solvEsc(`${SOLV_TIPOS[t].rotulo}: ${solvReais(c[t])}`)}"></i>` : '');
  const ordem = (id, nome) => `<button type="button" class="sv-chip ${solvUI.ordem === id ? 'ativa' : ''}" data-sv-ordem="${id}">${nome}</button>`;
  const num = (x) => `<td class="n" title="${solvEsc(solvReais(x))}">${x ? solvCurto(x) : '—'}</td>`;
  const serieLinha = atual.porSerie.map((s) => `<b>Série ${solvEsc(s.nome)}</b> ${solvCurto(s.valor)} em ${solvPlural(s.clubes, 'clube', 'clubes')}`).join(' · ');
  const regimeLinha = atual.porRegime.filter((x) => x.linhas).map((x) => `<b>${solvEsc(x.nome)}</b> ${solvCurto(x.valor)}`).join(' · ');
  const corpo = `<div class="sv-kpis">
      ${solvKpi(solvCurto(atual.total), 'Total em atraso', `${solvPlural(comAtraso, 'clube com atraso', 'clubes com atraso')} de ${p.declarantes} que entregaram a declaração${v ? `<br>${solvDelta(v.total, anterior.total)} ${antes}` : ''}`, 'principal')}
      ${tipo('publico', 'publico')}${tipo('clubes', 'clubes')}${tipo('empregados', 'empregados')}
      ${solvKpi(solvCurto(atual.creditos.valor), 'A receber de outros clubes', `declarado por ${solvPlural(atual.creditos.clubes, 'clube', 'clubes')}${v ? `<br>${solvDelta(v.creditos, anterior.creditos.valor)}` : ''}`)}
    </div>
    <p class="sv-nota">${serieLinha || 'Nenhum valor em atraso com esses filtros'}${regimeLinha ? `. ${regimeLinha}` : ''}. Empregados, contando atletas e comissão técnica: ${solvPlural(atual.pessoas, 'pessoa com valor em atraso', 'pessoas com valores em atraso')}.</p>
    <div class="sv-grid4">
      ${solvBarras('Transitória × aplicação plena', 'Pela Data de Registro BID: até 2025 é transitória; de 2026 em diante, aplicação plena. No poder público, que não passa pelo BID, vale o vencimento', atual.porRegime, 'neutro')}
      ${solvBarras('Status dos atrasos', 'Como cada clube preencheu', atual.porStatus, 'neutro')}
      ${solvBarras('Idade do atraso', 'Dias entre o vencimento e a data de corte', atual.faixas.map((f) => ({ nome: f.rotulo, valor: f.valor, linhas: f.linhas })), 'idade')}
      ${solvBarras('A quem os clubes devem, entre clubes', 'Credores dos atrasos com outros clubes', atual.porCredorDeClubes, 'clubes')}
    </div>
    <section class="sv-card"><h3>Clube a clube</h3><p class="sv-sub">Valor em atraso por tipo, todos na mesma escala.${v ? ` A variação compara com ${solvData(p.corteAnterior)}.` : ''}</p>
      <div class="sv-linha-controles"><p class="sv-leg"><span><i class="sv-cor-publico"></i>Poder público</span><span><i class="sv-cor-clubes"></i>Outros clubes</span><span><i class="sv-cor-empregados"></i>Empregados</span></p>
        <span class="sv-ordens"><span class="sv-rotulo">Ordenar por</span>${ordem('valor', 'Maior atraso')}${v ? ordem('variacao', 'Maior aumento') : ''}${ordem('nome', 'Nome')}</span></div>
      <div class="sv-rolagem"><table class="sv-tbl"><thead><tr><th>Clube</th><th>Série</th><th class="larga">Composição</th><th class="n">Total</th>${v ? '<th class="n">Variação</th>' : ''}<th class="n">Transitória</th><th class="n">Aplicação plena</th><th class="n">Poder público</th><th class="n">Outros clubes</th><th class="n">Empregados</th><th class="n">Pessoas</th><th class="n">A receber</th></tr></thead>
      <tbody>${ordenados.map((c) => `<tr><th scope="row">${solvEsc(c.nome)}</th><td>${solvEsc(c.serie)}</td><td class="larga"><div class="sv-pilha">${seg(c, 'publico', 'publico')}${seg(c, 'clubes', 'clubes')}${seg(c, 'empregados', 'empregados')}</div></td>
        <td class="n forte" title="${solvEsc(solvReais(c.valor))}">${c.valor ? solvCurto(c.valor) : '—'}</td>${v ? `<td class="n">${c.valor || v.clubes.get(c.nome) ? solvDelta(v.clubes.get(c.nome), 0) : '—'}</td>` : ''}${num(c.transitoria)}${num(c.plena)}${num(c.publico)}${num(c.clubes)}${num(c.empregados)}<td class="n">${c.pessoas || '—'}</td>${num(c.creditos)}</tr>`).join('') || `<tr><td colspan="${v ? 12 : 11}" class="sv-vazio">Nenhum clube com esses filtros.</td></tr>`}</tbody></table></div></section>
    <div class="sv-grid3">${[['publico', 'publico'], ['clubes', 'clubes'], ['empregados', 'empregados']].map(([t, cor]) => solvBarras(`${SOLV_TIPOS[t].rotulo}: do que é a dívida`, 'As maiores naturezas, pelo valor', atual.porNatureza[t], cor)).join('')}</div>`;
  return { barra, corpo };
}

// Excel do panorama: a tabela "Clube a clube", com os filtros e a ordem da tela.
function solvLinhasExportPanorama(p = solvVisaoPanorama()) {
  const n = (x) => ({ n: Math.round((Number(x) || 0) * 100) / 100 });
  const cab = ['Clube', 'Série', 'Total em atraso', ...(p.v ? [`Variação desde ${solvData(p.corteAnterior)}`] : []), 'Transitória', 'Aplicação plena', 'Poder público', 'Outros clubes', 'Empregados', 'Pessoas com atraso', 'A receber de outros clubes'];
  const linhas = p.ordenados.map((c) => {
    const variacao = p.v ? p.v.clubes.get(c.nome) : null;
    return [c.nome, c.serie, n(c.valor), ...(p.v ? [variacao === null || variacao === undefined ? 'novo no ciclo' : n(variacao)] : []), n(c.transitoria), n(c.plena), n(c.publico), n(c.clubes), n(c.empregados), { n: c.pessoas, inteiro: true }, n(c.creditos)];
  });
  return [cab, ...linhas];
}

// ---------- cruzamento ----------
const SOLV_SIT_CLASSE = { confere: 'ok', diferente: 'dif', 'so-credor': 'cred', 'so-devedor': 'dev' };
const solvTag = (s) => `<span class="sv-tag sv-tag-${SOLV_SIT_CLASSE[s]}">${solvEsc(SOLV_SITUACOES[s])}</span>`;

function solvLado(titulo, lado) {
  if (!lado) return `<div class="sv-lado vazio"><h5>${solvEsc(titulo)}</h5><p>Não declarou nada para este atleta.</p></div>`;
  return `<div class="sv-lado"><h5>${solvEsc(titulo)} · ${solvReais(lado.valor)}</h5><table><thead><tr><th>Parcela</th><th>Vencimento</th><th class="n">Atraso</th><th>Natureza</th><th>Situação</th><th class="n">Valor</th></tr></thead><tbody>${lado.linhas.map((l) => `<tr><td>${solvEsc(l.parcela || '—')}</td><td>${solvData(l.vencimento)}</td><td class="n">${l.dias === null ? '—' : `${l.dias} d`}</td><td>${solvEsc(l.natureza)}</td><td>${solvEsc(l.status)}</td><td class="n">${solvReais(l.valor)}${l.moeda !== 'BRL' && l.valorMoeda ? `<small> ${solvEsc(l.moeda)} ${Math.round(l.valorMoeda).toLocaleString('pt-BR')}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

// Tudo o que a tela do cruzamento usa: `geral` é o ciclo na série escolhida;
// `r`, o que sobra depois dos filtros de situação, clube e nomes parecidos.
function solvVisaoCruzamento() {
  const ciclo = solvDados.porCorte.get(solvUI.ciclo);
  const cz = solvCruzamento(ciclo);
  const series = solvUI.sel.serie;
  const daSerie = cz.itens.filter((i) => !series.length || series.includes(i.serieDevedor) || series.includes(i.serieCredor));
  const clubes = Array.from(new Set(daSerie.flatMap((i) => [i.devedor, i.credor]))).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  if (solvUI.clube && !clubes.includes(solvUI.clube)) solvUI.clube = '';
  const filtrados = daSerie.filter((i) => (!solvUI.situacao || i.situacao === solvUI.situacao) && (!solvUI.clube || i.devedor === solvUI.clube || i.credor === solvUI.clube) && (!solvUI.aproximados || (i.nota > 0 && i.nota < 1)));
  return { cz, geral: solvResumoCruzamento(daSerie), r: solvResumoCruzamento(filtrados), filtrados, clubes };
}

function solvHtmlCruzamento() {
  const { cz, geral, r, clubes } = solvVisaoCruzamento();
  const kpi = (s, sub) => { const x = geral.porSituacao[s]; return `<button type="button" class="sv-kpi sv-kpi-botao sv-sit-${SOLV_SIT_CLASSE[s]} ${solvUI.situacao === s ? 'ativa' : ''}" data-sv-situacao="${s}" aria-pressed="${solvUI.situacao === s}"><strong>${x.itens}</strong><span>${solvEsc(SOLV_SITUACOES[s])}</span><small>${sub(x)}</small></button>`; };
  const maxDev = Math.max(...geral.devedores.map((d) => Math.max(d.declarou, d.apontado)), 1);
  const devedores = geral.devedores.filter((d) => d.apontado > 0 || d.declarou > 0);
  const linhaPar = (p) => {
    const id = `${p.devedor}|${p.credor}`; const aberto = solvUI.abertos.has(id);
    const dif = p.valorCredor - p.valorDevedor;
    return `<tr class="sv-par ${aberto ? 'aberto' : ''}" data-sv-par="${solvEsc(id)}" tabindex="0" aria-expanded="${aberto}">
        <th scope="row"><b>${solvEsc(p.devedor)}</b> <span class="sv-serie">${solvEsc(p.serieDevedor)}</span> <span class="sv-seta">deve a</span> <b>${solvEsc(p.credor)}</b> <span class="sv-serie">${solvEsc(p.serieCredor)}</span><small>${solvPlural(p.itens.length, 'atleta', 'atletas')} · clique para ver</small></th>
        <td class="n" title="${solvEsc(solvReais(p.valorDevedor))}">${p.valorDevedor ? solvCurto(p.valorDevedor) : '—'}</td><td class="n" title="${solvEsc(solvReais(p.valorCredor))}">${p.valorCredor ? solvCurto(p.valorCredor) : '—'}</td>
        <td class="n forte" title="${solvEsc(solvReais(dif))}">${p.situacao === 'confere' || Math.abs(dif) < 1 ? '—' : `${dif > 0 ? '+' : ''}${solvCurto(dif)}`}</td><td>${solvTag(p.situacao)}</td></tr>
      ${aberto ? `<tr class="sv-det"><td colspan="5">${p.itens.map((it) => `<div class="sv-item"><div class="sv-item-topo"><b>${solvEsc(it.atleta)}</b>${it.atletaNoCredor ? `<span class="sv-aprox" title="Os nomes não são idênticos. Semelhança de ${Math.round(it.nota * 100)}%.">no credor: ${solvEsc(it.atletaNoCredor)} · nome parecido, conferir</span>` : ''}${solvTag(it.situacao)}${it.situacao === 'diferente' ? `<span class="sv-dif">diferença de ${solvReais(Math.abs(it.diferenca))}</span>` : ''}</div>
          <div class="sv-lados">${solvLado(`${p.devedor} declarou que deve`, it.ladoDevedor)}${solvLado(`${p.credor} declarou que tem a receber`, it.ladoCredor)}</div></div>`).join('')}</td></tr>` : ''}`;
  };
  const fora = cz.foraDoCruzamento;
  const barra = '';
  const corpo = `<p class="sv-explica">Cada clube declara <b>o que deve</b> a outros clubes e <b>o que tem a receber</b> deles. Aqui as duas declarações são postas lado a lado, só entre clubes das séries A e B, por atleta. O que o credor cobra e o devedor não declarou é o ponto de atenção.</p>
    <div class="sv-kpis sv-kpis-cruz">
      <div class="sv-kpi principal"><strong>${solvCurto(geral.valorCredor - geral.valorDevedor)}</strong><span>Diferença entre os dois lados</span><small>credores declararam ${solvCurto(geral.valorCredor)}<br>devedores declararam ${solvCurto(geral.valorDevedor)}</small></div>
      ${kpi('so-credor', (x) => `${solvCurto(x.credor)} cobrados pelo credor e não declarados pelo devedor`)}
      ${kpi('diferente', (x) => `devedor ${solvCurto(x.devedor)} × credor ${solvCurto(x.credor)}`)}
      ${kpi('so-devedor', (x) => `${solvCurto(x.devedor)} declarados pelo devedor sem cobrança do credor`)}
      ${kpi('confere', (x) => `${solvCurto(x.devedor)} iguais dos dois lados`)}
    </div>
    <div class="sv-filtros"><span class="sv-rotulo">Clube</span><select data-sv-clube aria-label="Clube"><option value="">Todos os clubes</option>${clubes.map((c) => `<option value="${solvEsc(c)}" ${solvUI.clube === c ? 'selected' : ''}>${solvEsc(c)}</option>`).join('')}</select>
      <label class="sv-check"><input type="checkbox" data-sv-aproximados ${solvUI.aproximados ? 'checked' : ''}> Só atletas casados por nome parecido (${geral.aproximados})</label>
      ${solvUI.situacao || solvUI.clube || solvUI.aproximados ? '<button type="button" class="sv-chip" data-sv-acao="limpar-cruzamento">Limpar filtros</button>' : ''}
      <span class="sv-conta">${solvPlural(r.itens, 'item', 'itens')} em ${solvPlural(r.pares.length, 'par de clubes', 'pares de clubes')}</span></div>
    <section class="sv-card"><h3>Devedores: o que declararam × o que os credores cobram</h3><p class="sv-sub">Para cada clube, no papel de devedor. A coluna "não declarado" soma o que só o credor informou. Clique num clube para ver só os pares dele.</p>
      <div class="sv-rolagem"><table class="sv-tbl"><thead><tr><th>Clube devedor</th><th>Série</th><th class="larga">Declarou × credores cobram</th><th class="n">Declarou</th><th class="n">Credores cobram</th><th class="n">Não declarado</th><th class="n">Itens</th></tr></thead>
      <tbody>${devedores.map((d) => `<tr class="sv-clicavel${solvUI.clube === d.clube ? ' marcado' : ''}" data-sv-clube-linha="${solvEsc(d.clube)}" tabindex="0"><th scope="row">${solvEsc(d.clube)}</th><td>${solvEsc(d.serie)}</td>
        <td class="larga"><div class="sv-dupla"><i class="sv-cor-dev" style="width:${(d.declarou / maxDev) * 100}%" title="Declarou: ${solvEsc(solvReais(d.declarou))}"></i><i class="sv-cor-cred" style="width:${(d.apontado / maxDev) * 100}%" title="Credores cobram: ${solvEsc(solvReais(d.apontado))}"></i></div></td>
        <td class="n" title="${solvEsc(solvReais(d.declarou))}">${d.declarou ? solvCurto(d.declarou) : '—'}</td><td class="n" title="${solvEsc(solvReais(d.apontado))}">${d.apontado ? solvCurto(d.apontado) : '—'}</td><td class="n forte" title="${solvEsc(solvReais(d.naoDeclarado))}">${d.naoDeclarado ? solvCurto(d.naoDeclarado) : '—'}</td><td class="n">${d.itensNaoDeclarados || '—'}</td></tr>`).join('') || '<tr><td colspan="7" class="sv-vazio">Nenhuma dívida entre clubes das séries A e B neste ciclo.</td></tr>'}</tbody></table></div>
      <p class="sv-leg"><span><i class="sv-cor-dev"></i>o clube declarou que deve</span><span><i class="sv-cor-cred"></i>os credores declararam que têm a receber dele</span></p></section>
    <section class="sv-card"><h3>Par a par</h3><p class="sv-sub">Da maior diferença para a menor. Clique numa linha para ver atleta por atleta, com as parcelas de cada lado.</p>
      <div class="sv-rolagem"><table class="sv-tbl sv-tbl-pares"><thead><tr><th>Devedor e credor</th><th class="n">Devedor declarou</th><th class="n">Credor declarou</th><th class="n">Diferença</th><th>Situação</th></tr></thead><tbody>${(solvUI.todosPares ? r.pares : r.pares.slice(0, SOLV_PARES_VISIVEIS)).map(linhaPar).join('') || '<tr><td colspan="5" class="sv-vazio">Nenhum par com esses filtros.</td></tr>'}</tbody></table></div>
      ${r.pares.length > SOLV_PARES_VISIVEIS ? `<button type="button" class="sv-chip" data-sv-acao="todos-pares">${solvUI.todosPares ? `Mostrar só os ${SOLV_PARES_VISIVEIS} maiores` : `Ver os outros ${r.pares.length - SOLV_PARES_VISIVEIS} pares`}</button>` : ''}</section>
    <section class="sv-card sv-pend"><h3>Qualidade dos nomes</h3>
      <p class="sv-sub">O cruzamento depende de reconhecer o mesmo clube e o mesmo atleta nas duas declarações.</p>
      <p>${geral.aproximados ? `${solvPlural(geral.aproximados, 'atleta foi casado', 'atletas foram casados')} por nome parecido, e vale conferir. Use a caixa "Só atletas casados por nome parecido" para ver quais.` : 'Todos os atletas casaram pelo nome exato.'}</p>
      ${cz.declarantesSemPadrao.length ? `<p><b>Clubes que entregaram a declaração e não foram reconhecidos entre os credores e devedores:</b> ${cz.declarantesSemPadrao.map(solvEsc).join(', ')}. O que os outros declararam com ${cz.declarantesSemPadrao.length === 1 ? 'esse clube' : 'esses clubes'} não entra no cruzamento.</p>` : ''}
      ${fora.semPadrao.linhas ? `<p><b>Contrapartes sem nome padrão:</b> ${solvPlural(fora.semPadrao.linhas, 'linha', 'linhas')}, somando ${solvCurto(fora.semPadrao.valor)}. Sem o nome padrão não dá para saber se a contraparte é um clube das séries A e B.</p>` : ''}
      <p>Ficaram de fora, por serem com clubes que não entregam a declaração: ${solvCurto(fora.atrasos)} em atrasos e ${solvCurto(fora.creditos)} em créditos.</p></section>`;
  return { barra, corpo };
}

// Excel do cruzamento: o que está na tela (série, situação, clube), em três abas.
function solvAbasExportCruzamento(visao = solvVisaoCruzamento()) {
  const n = (x) => ({ n: Math.round((Number(x) || 0) * 100) / 100 });
  const porAtleta = [['Devedor', 'Série do devedor', 'Credor', 'Série do credor', 'Atleta', 'Nome no credor (quando parecido)', 'Situação', 'Devedor declarou', 'Credor declarou', 'Diferença (credor − devedor)']];
  visao.r.pares.forEach((p) => p.itens.forEach((it) => porAtleta.push([it.devedor, it.serieDevedor, it.credor, it.serieCredor, it.atleta, it.atletaNoCredor || '', SOLV_SITUACOES[it.situacao], n(it.ladoDevedor ? it.ladoDevedor.valor : 0), n(it.ladoCredor ? it.ladoCredor.valor : 0), n(it.diferenca)])));
  const porPar = [['Devedor', 'Série do devedor', 'Credor', 'Série do credor', 'Atletas', 'Devedor declarou', 'Credor declarou', 'Diferença (credor − devedor)', 'Situação']];
  visao.r.pares.forEach((p) => porPar.push([p.devedor, p.serieDevedor, p.credor, p.serieCredor, { n: p.itens.length, inteiro: true }, n(p.valorDevedor), n(p.valorCredor), n(p.valorCredor - p.valorDevedor), SOLV_SITUACOES[p.situacao]]));
  const porDevedor = [['Clube devedor', 'Série', 'Declarou', 'Credores cobram', 'Não declarado', 'Itens não declarados']];
  visao.r.devedores.forEach((d) => porDevedor.push([d.clube, d.serie, n(d.declarou), n(d.apontado), n(d.naoDeclarado), { n: d.itensNaoDeclarados, inteiro: true }]));
  return [{ nome: 'Atleta por atleta', linhas: porAtleta }, { nome: 'Par a par', linhas: porPar }, { nome: 'Devedores', linhas: porDevedor }];
}

function solvExportar(tipo) {
  try {
    const corte = solvUI.ciclo;
    if (tipo === 'elenco') { if (typeof solvElencoExportar === 'function') solvElencoExportar(); return; }
    if (tipo === 'panorama') {
      const p = solvVisaoPanorama();
      baixarArquivo(montarXlsx(solvLinhasExportPanorama(p), 'Clube a clube'), `solvencia-panorama-${corte}${p.temFiltro ? '-filtrado' : ''}.xlsx`, SOLV_MIME_XLSX);
    } else {
      const filtrado = Boolean(solvUI.sel.serie.length || solvUI.situacao || solvUI.clube || solvUI.aproximados);
      baixarArquivo(montarXlsx(solvAbasExportCruzamento()), `solvencia-cruzamento-${corte}${filtrado ? '-filtrado' : ''}.xlsx`, SOLV_MIME_XLSX);
    }
  } catch (erro) {
    console.error('Erro ao exportar a solvência:', erro);
    window.alert('Não foi possível gerar o Excel. Tente novamente.');
  }
}

// ---------- base de dados ----------

function solvHtmlCiclos() {
  if (!solvDados.ciclos.length) {
    return `<div class="op-empty"><strong>Nenhum ciclo importado ainda.</strong><br>${solvPodeImportar() ? 'Use <b>Importar planilha</b> para carregar a base consolidada de um ciclo.' : 'Um administrador precisa importar a base consolidada.'}</div>`;
  }
  const linhas = solvDados.ciclos.slice().reverse().map((c) => {
    const r = c.resumo || {};
    const por = r.porTipo || {};
    const qtd = (t) => Number((por[t] || {}).linhas || 0).toLocaleString('pt-BR');
    return `<tr><th scope="row">${solvData(c.corte)}</th><td class="n">${Number(r.linhas || 0).toLocaleString('pt-BR')}</td><td class="n">${Number(r.clubes || 0).toLocaleString('pt-BR')}</td>
      <td class="n forte" title="${solvEsc(solvReais(r.atraso))}">${solvCurto(r.atraso)}</td><td class="n" title="${solvEsc(solvReais(r.creditos))}">${solvCurto(r.creditos)}</td>
      <td><small>Empregados ${qtd('empregados')} · Poder público ${qtd('publico')} · Outros clubes ${qtd('clubes')} · Créditos ${qtd('creditos')}</small></td>
      <td><small>${c.importado_por ? `${solvEsc(c.importado_por)}<br>` : ''}${solvEsc(solvDataHora(c.importado_em))}${c.arquivo ? `<br>${solvEsc(c.arquivo)}` : ''}</small></td>
      ${typeof solvElencoCelulaCiclo === 'function' ? solvElencoCelulaCiclo(c) : ''}
      <td class="sv-acoes"><button type="button" class="sv-chip" data-sv-acao="abrir-ciclo" data-corte="${solvEsc(c.corte)}">Ver panorama</button>${solvPodeImportar() ? `<button type="button" class="sv-chip sv-chip-perigo" data-sv-acao="excluir-ciclo" data-corte="${solvEsc(c.corte)}">Excluir</button>` : ''}</td></tr>`;
  }).join('');
  return `<div class="sv-rolagem"><table class="sv-tbl sv-tbl-ciclos"><thead><tr><th>Data de corte</th><th class="n">Linhas</th><th class="n">Clubes</th><th class="n">Em atraso</th><th class="n">A receber</th><th>Linhas por tipo</th><th>Importada</th>${typeof solvElencoCelulaCiclo === 'function' ? '<th>Folha e luvas</th>' : ''}<th></th></tr></thead><tbody>${linhas}</tbody></table></div>`;
}

function solvHtmlImportacao() {
  const imp = solvUI.importacao;
  if (!imp) return '';
  let corpo;
  let rodape = '<button type="button" class="op-btn" data-sv-acao="fechar-importacao">Fechar</button>';
  if (imp.etapa === 'escolher' || imp.etapa === 'lendo') {
    const escolhido = (arquivo) => (arquivo ? `<span class="sv-arquivo">Escolhida: <b>${solvEsc(arquivo.name)}</b></span>` : '');
    corpo = `<p>Escolha a planilha consolidada do ciclo (.xlsx), com a aba <code>Consolidado</code>. Ela é lida aqui no navegador, e você confere o resumo antes de gravar.</p>
      <label class="op-field"><span class="op-label">Planilha consolidada</span><input type="file" accept=".xlsx" data-sv-campo="arquivo-base" ${imp.etapa === 'lendo' ? 'disabled' : ''}>${escolhido(imp.base)}</label>
      <label class="op-field"><span class="op-label">Planilha auxiliar (só para o modelo antigo)</span><input type="file" accept=".xlsx" data-sv-campo="arquivo-auxilio" ${imp.etapa === 'lendo' ? 'disabled' : ''}>${escolhido(imp.auxilio)}</label>
      <p class="ind-dim">A planilha auxiliar é a que tem a aba de nomes dos clubes, com a coluna <code>Clube Padrão</code>. As planilhas do 3º ciclo de 2026 em diante já trazem o nome padrão e dispensam a auxiliar; nas anteriores ela é obrigatória. Se for escolhida junto de uma planilha nova, só acrescenta se o credor é do Brasil ou do exterior.</p>
      <p class="ind-dim"><b>O que não sai deste computador:</b> o CPF não é lido, e o nome de cada empregado é trocado por um número. O nome do atleta só é guardado nas linhas entre clubes, porque é ele que permite cruzar as duas declarações.</p>
      ${imp.etapa === 'lendo' ? '<p class="ind-dim">Lendo a planilha…</p>' : ''}
      ${imp.erro ? `<div class="ind-aviso erro">${solvEsc(imp.erro)}</div>` : ''}`;
  } else if (imp.etapa === 'conferir') {
    const r = imp.resumo;
    const existente = solvDados.ciclos.find((c) => c.corte === imp.lida.corte);
    // Quando a planilha traz mais de um tipo somado num só, mostra de onde veio cada parte.
    const partes = (t) => { const rs = (r.rotulosPorTipo && r.rotulosPorTipo[t]) || []; return rs.length > 1 ? `<small class="sv-partes">${rs.map((x) => `${solvEsc(x.rotulo)}: ${x.linhas.toLocaleString('pt-BR')} linhas, ${solvReais(x.valor)}`).join('<br>')}</small>` : ''; };
    const tipoLinha = (t, nome) => `<tr><th scope="row">${nome}${partes(t)}</th><td class="n">${r.porTipo[t].linhas.toLocaleString('pt-BR')}</td><td class="n">${solvReais(r.porTipo[t].valor)}</td></tr>`;
    const alertas = [
      ...imp.lida.avisos,
      r.contrapartesSemPadrao.linhas ? `${solvPlural(r.contrapartesSemPadrao.linhas, 'linha entre clubes está', 'linhas entre clubes estão')} com a contraparte sem nome padrão (${solvPlural(r.contrapartesSemPadrao.nomes, 'nome diferente', 'nomes diferentes')}, ${solvCurto(r.contrapartesSemPadrao.valor)}). Elas entram no panorama, mas ficam fora do cruzamento.` : '',
      r.declarantesSemPadrao.length ? `Sem nome padrão entre os clubes que declaram: ${r.declarantesSemPadrao.join(', ')}. O que os outros clubes declararam com ${r.declarantesSemPadrao.length === 1 ? 'ele' : 'eles'} fica fora do cruzamento.` : '',
      r.ignoradas ? `${solvPlural(r.ignoradas, 'linha foi ignorada', 'linhas foram ignoradas')} por não ser de atraso nem de crédito (por exemplo, o histórico de aprovações).` : '',
    ].filter(Boolean);
    corpo = `<p><b>${solvEsc(imp.base.name)}</b>${imp.auxilio ? ` · auxiliar: <b>${solvEsc(imp.auxilio.name)}</b>` : ''}</p>
      <div class="ind-conferencia">
        <div><strong>${solvData(imp.lida.corte)}</strong><span>data de corte</span></div>
        <div><strong>${r.linhas.toLocaleString('pt-BR')}</strong><span>linhas</span></div>
        <div><strong>${r.clubes}</strong><span>clubes</span></div>
      </div>
      <table class="sv-tbl sv-tbl-conferir"><thead><tr><th>Tipo</th><th class="n">Linhas</th><th class="n">Valor</th></tr></thead><tbody>
        ${tipoLinha('publico', 'Atrasos com o poder público')}${tipoLinha('clubes', 'Atrasos com outros clubes')}${tipoLinha('empregados', 'Atrasos com empregados')}${tipoLinha('creditos', 'Créditos com outros clubes')}
      </tbody></table>
      <p class="ind-dim">Total em atraso: <b>${solvReais(r.atraso)}</b> · ${solvPlural(r.pessoas, 'empregado com valor em atraso', 'empregados com valores em atraso')} · modelo ${r.formato === 'novo' ? 'novo, com o nome padrão na própria planilha' : 'antigo, com os nomes resolvidos pela planilha auxiliar'}.</p>
      ${alertas.map((a) => `<div class="ind-aviso alerta">${solvEsc(a)}</div>`).join('')}
      ${existente ? `<div class="ind-aviso alerta">Já existe uma base para ${solvData(imp.lida.corte)}, com ${Number((existente.resumo || {}).linhas || 0).toLocaleString('pt-BR')} linhas. Ela será <b>substituída por inteiro</b>.</div>` : ''}
      <p class="ind-dim">Sem CPF e sem nome de empregado: a base que vai para o servidor tem ${solvPlural(r.linhas, 'linha', 'linhas')} e ${(imp.bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} KB.</p>`;
    rodape = `<button type="button" class="op-btn" data-sv-acao="fechar-importacao">Cancelar</button><button type="button" class="op-btn ind-btn-primario" data-sv-acao="confirmar-importacao">${existente ? 'Importar e substituir' : 'Importar'}</button>`;
  } else if (imp.etapa === 'enviando') {
    corpo = '<p>Gravando a base do ciclo…</p><p class="ind-dim">Não feche esta página.</p>';
    rodape = '';
  } else if (imp.etapa === 'feito') {
    corpo = `<div class="ind-aviso ok">Base de ${solvData(imp.corte)} importada: ${Number(imp.linhas).toLocaleString('pt-BR')} linhas. O panorama e o cruzamento já estão com os dados novos.</div>`;
    rodape = '<button type="button" class="op-btn" data-sv-acao="fechar-importacao">Fechar</button><button type="button" class="op-btn ind-btn-primario" data-sv-acao="abrir-ciclo" data-corte="' + solvEsc(imp.corte) + '">Ver panorama</button>';
  } else {
    corpo = `<div class="ind-aviso erro">${solvEsc(imp.erro || 'A importação falhou.')}</div><p class="ind-dim">Nada foi alterado no sistema.</p>`;
    rodape = '<button type="button" class="op-btn" data-sv-acao="fechar-importacao">Fechar</button><button type="button" class="op-btn ind-btn-primario" data-sv-acao="importar">Tentar de novo</button>';
  }
  return `<div class="ind-modal-fundo"><div class="ind-modal" role="dialog" aria-modal="true" aria-label="Importar planilha de solvência">
    <header><div><span class="op-label">Base de dados</span><h3>Importar planilha consolidada</h3></div>${imp.etapa === 'enviando' ? '' : '<button type="button" class="ind-fechar" data-sv-acao="fechar-importacao" aria-label="Fechar">×</button>'}</header>
    <div class="ind-modal-corpo">${corpo}</div><footer>${rodape}</footer></div></div>`;
}

function solvRenderBase(painel) {
  const vazio = solvEstadoVazio('base');
  if (vazio) { painel.innerHTML = vazio; return; }
  const botao = solvPodeImportar() ? '<button type="button" class="op-btn ind-btn-primario" data-sv-acao="importar">Importar planilha</button>' : '';
  painel.innerHTML = `<div class="op-layout">
    ${solvHero('base', 'As bases consolidadas dos ciclos de verificação. O regulamento tem três ciclos por ano, com data de corte em 28/02, 30/06 e 31/10; cada um é importado aqui e alimenta o Panorama e o Cruzamento. A folha e as luvas de cada ciclo alimentam a aba Custo de elenco.', botao)}
    ${solvAviso()}
    <div class="sv">
      <section class="sv-card"><h3>Ciclos importados</h3><p class="sv-sub">Do mais recente para o mais antigo. Importar de novo a planilha de uma data de corte substitui a base daquela data.</p>${solvHtmlCiclos()}</section>
      <section class="sv-card sv-pend"><h3>Como a base é guardada</h3>
        <p><b>Empregados, atletas e comissão técnica juntos.</b> A planilha separa "Atrasos – Empregados" de "Atrasos – Atletas e CT Ativos"; nos painéis os dois contam como dívida com empregados.</p>
        <p><b>Sem CPF e sem nome de empregado.</b> A planilha é lida no navegador de quem importa. O CPF não é lido, e cada empregado vira um número dentro do clube, que só serve para contar quantas pessoas têm valor em atraso.</p>
        <p><b>Nome do atleta só entre clubes.</b> Nas dívidas e nos créditos entre clubes o nome do atleta é guardado, porque é ele que permite pôr as duas declarações lado a lado.</p>
        <p><b>Folha e luvas por clube.</b> A planilha de folha e luvas de atletas e comissão técnica é importada no ciclo a que pertence (coluna Folha e luvas) e alimenta a aba Custo de elenco. Fica só o total de cada clube: nome, CPF e código do atleta não são lidos.</p>
        <p><b>Nome padrão dos clubes.</b> As planilhas do 3º ciclo de 2026 em diante já trazem o nome padrão de cada clube. Nas anteriores, o sistema usa a planilha auxiliar, escolhida junto na importação.</p></section>
    </div>
    ${solvHtmlImportacao()}
    ${typeof solvElencoHtmlImportacao === 'function' ? solvElencoHtmlImportacao() : ''}
  </div>`;
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel('solv-base');
}

// Lê as planilhas escolhidas. Roda toda vez que uma delas muda.
async function solvLerArquivosImportacao() {
  const imp = solvUI.importacao;
  if (!imp || !imp.base) return;
  const { base, auxilio } = imp;
  solvUI.importacao = { etapa: 'lendo', base, auxilio };
  solvRender('solv-base');
  try {
    const planilha = await lerXlsx(await base.arrayBuffer(), ['Consolidado', 'Resumo']);
    if (!planilha.linhas.Consolidado) throw new Error(`A planilha não tem a aba "Consolidado". Abas encontradas: ${planilha.abas.join(', ') || 'nenhuma'}.`);
    const aux = auxilio ? solvLerAuxilio((await lerXlsx(await auxilio.arrayBuffer())).linhas) : null;
    if (aux && !aux.nomes.length) throw new Error('A planilha auxiliar não tem a aba de nomes dos clubes (colunas "Clube" e "Clube Padrão").');
    const lida = solvLerBase(planilha.linhas.Consolidado, { auxilio: aux, resumo: planilha.linhas.Resumo });
    if (!lida.linhas.length) throw new Error('A planilha não tem nenhuma linha de atraso ou de crédito.');
    const dados = solvCompactar(lida);
    solvUI.importacao = { etapa: 'conferir', base, auxilio, lida, dados, resumo: solvResumoBase(lida), bytes: new Blob([JSON.stringify(dados)]).size };
  } catch (erro) {
    solvUI.importacao = { etapa: 'escolher', base, auxilio, erro: erro.message || 'Não foi possível ler a planilha.' };
  }
  solvRender('solv-base');
}

async function solvPostar(corpo) {
  const resposta = await fetch('/api/solvencia', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok) throw new Error((dados && dados.erro) || 'Erro ao gravar no servidor.');
  return dados;
}

async function solvConfirmarImportacao() {
  const imp = solvUI.importacao;
  if (!imp || imp.etapa !== 'conferir') return;
  const { lida, dados, base } = imp;
  solvUI.importacao = { etapa: 'enviando' };
  solvRender('solv-base');
  try {
    await solvPostar({ acao: 'importar', corte: lida.corte, arquivo: base.name, formato: lida.formato, dados });
    solvDados.porCorte.delete(lida.corte);
    solvDados.erroCiclo.delete(lida.corte);
    await solvCarregarLista(true);
    solvUI.ciclo = lida.corte;
    solvUI.aviso = null;
    solvUI.importacao = { etapa: 'feito', corte: lida.corte, linhas: lida.linhas.length };
  } catch (erro) {
    solvUI.importacao = { etapa: 'erro', erro: erro.message };
  }
  solvRender('solv-base');
}

async function solvExcluirCiclo(corte) {
  const ciclo = solvDados.ciclos.find((c) => c.corte === corte);
  if (!ciclo) return;
  if (!window.confirm(`Excluir a base de ${solvData(corte)}?\n\nO panorama e o cruzamento desse ciclo deixam de existir. Para tê-los de volta será preciso importar a planilha de novo.`)) return;
  try {
    await solvPostar({ acao: 'excluir', corte });
    solvDados.porCorte.delete(corte);
    await solvCarregarLista(true);
    solvUI.aviso = { tipo: 'ok', texto: `Base de ${solvData(corte)} excluída.` };
  } catch (erro) {
    solvUI.aviso = { tipo: 'erro', texto: erro.message };
  }
  solvRender('solv-base');
}

// ---------- desenho ----------

function solvRender(painelId = solvPainelAtivo()) {
  const tipo = SOLV_PAINEIS[painelId];
  const painel = tipo ? document.querySelector(`#${painelId}`) : null;
  if (!painel) return;
  if (tipo === 'base') { solvRenderBase(painel); return; }
  if (tipo === 'elenco') { if (typeof solvRenderElenco === 'function') solvRenderElenco(painel); return; }
  const vazio = solvEstadoVazio(tipo);
  if (vazio) { painel.innerHTML = vazio; return; }

  const cortes = solvDados.ciclos.map((c) => c.corte);
  if (!cortes.includes(solvUI.ciclo)) solvUI.ciclo = cortes[cortes.length - 1];
  const i = cortes.indexOf(solvUI.ciclo);
  // O panorama compara com o ciclo anterior; o cruzamento só usa o escolhido.
  const precisa = tipo === 'panorama' && i > 0 ? [cortes[i], cortes[i - 1]] : [cortes[i]];
  const faltam = precisa.filter((c) => !solvDados.porCorte.has(c));
  const textos = {
    panorama: 'Quanto os clubes das séries A e B declararam em atraso em cada ciclo de verificação: a quem devem, há quanto tempo e o que mudou desde o ciclo anterior.',
    cruzamento: 'O que cada clube declarou que deve a outro clube, ao lado do que o credor declarou que tem a receber.',
  };
  if (faltam.length) {
    const erro = faltam.map((c) => solvDados.erroCiclo.get(c)).find(Boolean);
    const corpo = erro ? `${solvEsc(erro)} <button type="button" class="op-btn" data-sv-acao="recarregar-ciclo">Tentar de novo</button>` : `Carregando a base de ${solvData(solvUI.ciclo)}…`;
    painel.innerHTML = `<div class="op-layout">${solvHero(tipo, textos[tipo])}<div class="sv">${solvBarraFiltros()}<section class="sv-card"><div class="op-empty">${corpo}</div></section></div></div>`;
    if (!erro) Promise.all(faltam.map(solvCarregarCiclo)).then(() => { if (solvPainelAtivo() === painelId) solvRender(painelId); });
    return;
  }
  const tela = tipo === 'panorama' ? solvHtmlPanorama() : solvHtmlCruzamento();
  painel.innerHTML = `<div class="op-layout">
    ${solvHero(tipo, textos[tipo], '<button type="button" class="op-btn" data-sv-acao="exportar">Exportar Excel</button>')}
    <div class="sv">${solvBarraFiltros(tela.barra)}<div class="sv-corpo">${tela.corpo}</div></div>
  </div>`;
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel(painelId);
}

async function renderSolvencia(painelId) {
  solvRender(painelId); // mostra "carregando" na primeira vez
  await solvCarregarLista();
  if (solvPainelAtivo() === painelId || !solvPainelAtivo()) solvRender(painelId);
}

function solvIrParaPainel(painelId) {
  const nav = typeof pilarNavDoPainel === 'function' ? pilarNavDoPainel(painelId) : document.querySelector(`.nav-item[data-panel="${painelId}"]`);
  if (nav && typeof activatePanel === 'function') activatePanel(painelId, nav);
  renderSolvencia(painelId);
}

// ---------- eventos ----------

function solvAoClicar(event, painel) {
  const redesenhar = () => solvRender(painel.id);
  const alvo = (sel) => event.target.closest(sel);
  const focar = (sel) => painel.querySelector(sel)?.focus();
  if (typeof solvElencoClique === 'function' && solvElencoClique(event, painel)) return;
  let b = alvo('[data-sv-abrir]');
  if (b) { const id = b.dataset.svAbrir; solvUI.menu = solvUI.menu === id ? '' : id; redesenhar(); focar(`[data-sv-abrir="${id}"]`); return; }
  b = alvo('[data-sv-zerar]');
  if (b) { const id = b.dataset.svZerar; solvUI.sel[id] = []; redesenhar(); focar(`[data-sv-abrir="${id}"]`); return; }
  b = alvo('[data-sv-fechar]');
  if (b) { const id = solvUI.menu; solvUI.menu = ''; redesenhar(); focar(`[data-sv-abrir="${id}"]`); return; }
  if (alvo('.sv-menu')) return; // marcar opções não fecha a lista
  // Clique fora da lista aberta fecha a lista.
  const fechouLista = Boolean(solvUI.menu);
  solvUI.menu = '';

  b = alvo('[data-sv-acao]');
  if (b) {
    const acao = b.dataset.svAcao;
    if (acao === 'recarregar') { solvDados.carregado = false; renderSolvencia(painel.id); return; }
    if (acao === 'recarregar-ciclo') { solvDados.erroCiclo.clear(); redesenhar(); return; }
    if (acao === 'exportar') { solvExportar(SOLV_PAINEIS[painel.id]); return; }
    if (acao === 'limpar-panorama') { solvUI.sel = { serie: [], clube: [], status: [], regime: [] }; redesenhar(); return; }
    if (acao === 'limpar-cruzamento') { solvUI.situacao = ''; solvUI.clube = ''; solvUI.aproximados = false; redesenhar(); return; }
    if (acao === 'todos-pares') { solvUI.todosPares = !solvUI.todosPares; redesenhar(); return; }
    if (acao === 'importar') { solvUI.aviso = null; solvUI.importacao = { etapa: 'escolher' }; redesenhar(); return; }
    if (acao === 'fechar-importacao') { if (!solvUI.importacao || solvUI.importacao.etapa !== 'enviando') { solvUI.importacao = null; redesenhar(); } return; }
    if (acao === 'confirmar-importacao') { solvConfirmarImportacao(); return; }
    if (acao === 'excluir-ciclo') { solvExcluirCiclo(b.dataset.corte); return; }
    if (acao === 'abrir-ciclo') { solvUI.importacao = null; solvUI.ciclo = b.dataset.corte; solvUI.abertos.clear(); solvIrParaPainel('solv-panorama'); return; }
  }
  b = alvo('[data-sv-ordem]'); if (b) { solvUI.ordem = b.dataset.svOrdem; redesenhar(); return; }
  b = alvo('[data-sv-situacao]'); if (b) { solvUI.situacao = solvUI.situacao === b.dataset.svSituacao ? '' : b.dataset.svSituacao; redesenhar(); return; }
  b = alvo('[data-sv-clube-linha]'); if (b) { solvUI.clube = solvUI.clube === b.dataset.svClubeLinha ? '' : b.dataset.svClubeLinha; redesenhar(); return; }
  b = alvo('[data-sv-par]'); if (b) { const id = b.dataset.svPar; if (solvUI.abertos.has(id)) solvUI.abertos.delete(id); else solvUI.abertos.add(id); redesenhar(); return; }
  if (fechouLista) redesenhar();
}

function solvAoMudar(event, painel) {
  const el = event.target;
  if (typeof solvElencoMudanca === 'function' && solvElencoMudanca(event, painel)) return;
  const redesenhar = () => solvRender(painel.id);
  if (el.matches('[data-sv-opcao]')) {
    const id = el.dataset.svOpcao; const valor = el.value;
    if (id === 'ciclo') { solvUI.ciclo = valor; solvUI.abertos.clear(); solvUI.menu = ''; redesenhar(); painel.querySelector('[data-sv-abrir="ciclo"]')?.focus(); return; }
    const marcados = solvUI.sel[id];
    solvUI.sel[id] = marcados.includes(valor) ? marcados.filter((x) => x !== valor) : marcados.concat([valor]);
    redesenhar();
    // A lista continua aberta, com o foco na opção que acabou de ser marcada.
    Array.from(painel.querySelectorAll(`[data-sv-opcao="${id}"]`)).find((x) => x.value === valor)?.focus();
    return;
  }
  if (el.matches('[data-sv-clube]')) { solvUI.clube = el.value; redesenhar(); return; }
  if (el.matches('[data-sv-aproximados]')) { solvUI.aproximados = el.checked; redesenhar(); return; }
  if (el.dataset.svCampo === 'arquivo-base' || el.dataset.svCampo === 'arquivo-auxilio') {
    const arquivo = el.files && el.files[0];
    if (!arquivo || !solvUI.importacao) return;
    solvUI.importacao = { ...solvUI.importacao, erro: '', [el.dataset.svCampo === 'arquivo-base' ? 'base' : 'auxilio']: arquivo };
    if (solvUI.importacao.base) solvLerArquivosImportacao(); else redesenhar();
  }
}

(() => {
  if (typeof document === 'undefined') return;
  const paineis = Object.keys(SOLV_PAINEIS).map((id) => document.querySelector(`#${id}`)).filter(Boolean);
  if (!paineis.length) return;
  paineis.forEach((painel) => {
    painel.addEventListener('click', (event) => solvAoClicar(event, painel));
    painel.addEventListener('change', (event) => solvAoMudar(event, painel));
    painel.addEventListener('keydown', (event) => { if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-sv-par],[data-sv-clube-linha]')) { event.preventDefault(); event.target.click(); } });
  });
  // Clique fora do painel e a tecla Esc também fecham a lista aberta.
  document.addEventListener('click', (event) => {
    if (!solvUI.menu || !event.target.isConnected) return;
    const ativo = solvPainelAtivo();
    if (ativo && !document.querySelector(`#${ativo}`).contains(event.target)) { solvUI.menu = ''; solvRender(ativo); }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !solvUI.menu) return;
    const ativo = solvPainelAtivo();
    const id = solvUI.menu;
    solvUI.menu = '';
    if (ativo) { solvRender(ativo); document.querySelector(`#${ativo} [data-sv-abrir="${id}"]`)?.focus(); }
  });
  if (typeof navItems !== 'undefined') {
    navItems.forEach((item) => {
      if (!SOLV_PAINEIS[item.dataset.panel]) return;
      item.addEventListener('click', () => renderSolvencia(item.dataset.panel));
    });
  }
  // Abrir o sistema direto num painel de Solvência (ex.: após recarregar).
  if (solvPainelAtivo()) renderSolvencia(solvPainelAtivo());
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { solvUI, solvDados, solvCurto, solvData, solvLinhasExportPanorama, solvAbasExportCruzamento, solvVisaoPanorama, solvVisaoCruzamento };
}
