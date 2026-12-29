// O último caso aberto fica guardado no navegador: ao voltar ao sistema, o
// Fluxograma reabre onde a pessoa parou, em vez de sempre no primeiro caso.
const FLUX_CASO_STORAGE = 'anresf.fluxograma.caso';

function lembrarCasoSelecionado(caso) {
  try { if (caso) localStorage.setItem(FLUX_CASO_STORAGE, String(caso)); } catch (e) { /* sem storage */ }
  // Alimenta os "Recentes" da busca global (Ctrl+K).
  if (caso && typeof buscaRegistrarRecente === 'function') buscaRegistrarRecente(caso);
}

function casoLembrado() {
  try { return localStorage.getItem(FLUX_CASO_STORAGE) || ''; } catch (e) { return ''; }
}

// Caso recém-criado ainda não tem etapa, então não aparece em dadosFluxograma
// (que vem das etapas). Para ele existir no Fluxograma, cada caso da lista de
// casos (/api/casos) que não tem etapa vira uma linha "de apresentação", com os
// dados do caso e semEtapas = true. Essas linhas só valem aqui dentro: os
// outros painéis seguem lendo dadosFluxograma, sem contar etapa a mais.
function linhaCasoSemEtapas(caso) {
  return {
    casoRaiz: casoRaizDoCaso(caso), numero_caso: caso.numero_caso, caso_banco_id: caso.id,
    clube: caso.clube || '', denunciante: caso.denunciante || '', origem: caso.origem || '',
    serie: caso.serie || '', periodo: caso.periodo || '', statusCaso: caso.status_caso || caso.statusCaso || 'Em andamento',
    observacaoCaso: caso.observacao || '', etapa: '', etapa_banco_id: null, ramo: '', semEtapas: true,
  };
}

function casosSemEtapasFluxograma(etapas = dadosFluxograma, casos) {
  const fonte = casos !== undefined ? casos : (typeof casosDisponiveis !== 'undefined' ? casosDisponiveis : []);
  const lista = Array.isArray(fonte) ? fonte : [];
  const comEtapa = new Set((Array.isArray(etapas) ? etapas : []).map((row) => numeroCaso(row)));
  return lista.filter((caso) => casoRaizDoCaso(caso) && !comEtapa.has(casoRaizDoCaso(caso))).map(linhaCasoSemEtapas);
}

function linhasFluxograma() {
  const etapas = Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
  return etapas.concat(casosSemEtapasFluxograma(etapas));
}

async function carregarListaCasosFluxograma() {
  try {
    const resposta = await fetch('/api/casos');
    if (!resposta.ok) return;
    const dados = await resposta.json();
    casosDisponiveis = Array.isArray(dados) ? dados : [];
  } catch (erro) {
    console.warn('Não foi possível carregar a lista de casos.', erro);
  }
}

function linhasDoCasoSelecionado() {
  const grupos = groupBy(linhasFluxograma(), (row) => numeroCaso(row));
  const chaves = Array.from(grupos.keys()).sort(compararCaso);

  if (!casoSelecionado || !grupos.has(casoSelecionado)) {
    const lembrado = casoLembrado();
    casoSelecionado = (lembrado && grupos.has(lembrado)) ? lembrado : (chaves[0] || '');
  }
  lembrarCasoSelecionado(casoSelecionado);

  return grupos.get(casoSelecionado) || [];
}

function valorFluxo(valorOriginal, fallback = '—') {
  return valor(valorOriginal, fallback);
}

function numeroCasoFluxograma(row = {}) {
  return valorFluxo(row.casoRaiz || row.numero_caso || row.caso_banco_id || row.caso, 'Caso');
}

function tituloCaso(numero) {
  const texto = String(numero || '').trim();
  return /^caso\b/i.test(texto) ? texto : `Caso ${texto || '—'}`;
}

function clubeFluxograma(row = {}) {
  return valorFluxo(row.clube, 'Sem clube');
}

// Nome pelo qual o caso é identificado ao lado do número. Caso de Denúncia é
// "Denunciante x Clube" (ex.: "Atleta Heber x América MG"); os demais, só o
// clube. Sem denunciante cadastrado, cai para o clube.
function parteCasoFluxograma(row = {}) {
  const clube = clubeFluxograma(row);
  const denunciante = String(row.denunciante || '').trim();
  return casoEhDenuncia(row.origem) && denunciante ? `${denunciante} x ${clube}` : clube;
}

function origemFluxograma(row = {}) {
  return valorFluxo(row.origem, 'Sem origem');
}

function textoNormalizadoFluxo(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function plural(qtd, singular, pluralTexto) {
  return `${qtd} ${qtd === 1 ? singular : pluralTexto}`;
}

function etapasComObservacao(rows) {
  return rows.filter((row) => row.observacao).length;
}

function totalRamificacoes(rows) {
  return Math.max(0, groupBy(rows, (row) => casoDaEtapa(row)).size - 1);
}

function dataOrdenavel(valorData) {
  if (!valorData) return 0;
  const texto = String(valorData);
  const br = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return new Date(`${br[3]}-${br[2]}-${br[1]}T00:00:00`).getTime();
  const parsed = new Date(texto).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function prazoFinalMaximo(rows) {
  const prazos = rows
    .map((row) => row.prazoFinal)
    .filter(Boolean)
    .sort((a, b) => dataOrdenavel(b) - dataOrdenavel(a));
  return prazos[0] || '';
}

function tempoDoCaso(rows) {
  const datas = rows
    .map((row) => dataOrdenavel(row.dataEtapa || row.dataEnvio || row.created_at))
    .filter(Boolean);

  if (datas.length === 0) return '';

  const dias = Math.max(0, Math.floor((Math.max(...datas) - Math.min(...datas)) / 86400000));
  return `${dias} dia${dias === 1 ? '' : 's'}`;
}

function statusCasoFluxo(rows) {
  if (typeof casoIndeferido === 'function' && casoIndeferido(rows)) return 'Finalizado'; // indeferimento encerra o caso
  const informado = rows.find((row) => row.statusCaso)?.statusCaso;
  if (informado) return informado;
  if (rows.length === 0) return '';
  if (rows.every(isFinalizada)) return 'Finalizado';
  return currentRows(rows).statusEtapa || 'Em andamento';
}

function aplicarFiltros(rows) {
  return rows.filter((row) => {
    const statusOk = filtroStatus === 'todos' || normStatus(row.statusEtapa) === filtroStatus;
    const busca = termoBusca.trim().toLowerCase();

    if (!statusOk) return false;
    if (!busca) return true;

    return [row.etapa, row.objeto, row.observacao, row.id, row.doc]
      .some((campo) => String(campo || '').toLowerCase().includes(busca));
  });
}

function labelCasoFluxograma(caso, rows) {
  const primeira = rows[0] || {};
  const numero = numeroCasoFluxograma(primeira) || caso;
  const origem = origemFluxograma(primeira);
  const periodo = primeira.periodo || '';
  const partes = [tituloCaso(numero), parteCasoFluxograma(primeira)];

  if (origem) partes.push(origem);
  if (periodo) partes.push(periodo);

  return partes.join(' · ');
}

function renderToolbar(rows) {
  const gruposCasos = Array.from(groupBy(linhasFluxograma(), (row) => numeroCaso(row)).entries())
    .sort(([casoA], [casoB]) => compararCaso(casoA, casoB));
  const statuses = Array.from(new Set(rows.map((row) => row.statusEtapa).filter(Boolean))).sort();

  return `
    <section class="flux-toolbar" aria-label="Filtros do Fluxograma">
      <div class="flux-field case-field">
        <label class="flux-label" for="caseSelect">CASO</label>
        <select id="caseSelect" class="case-selector-select">
          ${gruposCasos.length > 0
            ? gruposCasos.map(([caso, linhas]) => `<option value="${esc(caso)}" ${caso === casoSelecionado ? 'selected' : ''}>${esc(labelCasoFluxograma(caso, linhas))}</option>`).join('')
            : '<option value="">Nenhum caso disponível</option>'}
        </select>
      </div>
      <div class="flux-field status-field">
        <label class="flux-label" for="flux-status">STATUS</label>
        <select id="flux-status">
          <option value="todos">Todos os status</option>
          ${statuses.map((status) => `<option value="${esc(normStatus(status))}" ${normStatus(status) === filtroStatus ? 'selected' : ''}>${esc(status)}</option>`).join('')}
        </select>
      </div>
      <div class="flux-field search-field">
        <label class="flux-label" for="flux-busca">BUSCA</label>
        <input id="flux-busca" type="search" value="${esc(termoBusca)}" placeholder="Buscar etapa, objeto, observação…" aria-label="Buscar no fluxograma">
      </div>
      <div class="toolbar-actions" aria-label="Navegação do caso">
        <button type="button" class="btn ghost" id="flux-prev">← Anterior</button>
        <button type="button" class="btn ghost" id="flux-next">Próximo →</button>
        <button type="button" class="btn" id="flux-download-files">Baixar arquivos</button>
        ${filtroStatus !== 'todos' || termoBusca.trim() ? '<button type="button" class="btn ghost" id="flux-clear">Limpar filtros</button>' : ''}
      </div>
    </section>
  `;
}

// ---------- menu "…" ----------
// Editar, Duplicar, Excluir e a troca de status ficam num menu por etapa e
// por caso, em vez de botões soltos em cada cartão. Os itens são <button>
// com as mesmas classes e ids de antes (.edit-step, #flux-edit-case…), para
// quem os procura por esses nomes continuar achando.
function acoesItem(rotulo, atributos, { perigo = false, marcado = false, desabilitado = false, classe = '' } = {}) {
  return `<button type="button" role="menuitem" class="acoes-item${perigo ? ' perigo' : ''}${marcado ? ' marcado' : ''}${classe ? ` ${classe}` : ''}" ${atributos}${desabilitado ? ' disabled' : ''}>${marcado ? '<span class="acoes-marca" aria-hidden="true">✓</span>' : ''}${esc(rotulo)}</button>`;
}
function acoesMenuHtml(rotulo, itens) {
  return `<details class="acoes-menu"><summary class="acoes-btn" aria-label="${esc(rotulo)}" title="${esc(rotulo)}"><span aria-hidden="true">⋯</span></summary><div class="acoes-lista" role="menu" aria-label="${esc(rotulo)}">${itens.filter(Boolean).join('')}</div></details>`;
}
function acoesTitulo(texto) { return `<span class="acoes-titulo">${esc(texto)}</span>`; }

const STATUS_CASO_OPCOES = ['Em andamento', 'Julgado', 'Em fase de recurso', 'Finalizado'];

// Menu do caso: editar, mudar o status, duplicar, copiar o resumo e excluir.
function casoMenuHtml(rows) {
  const registro = registroCasoSelecionado(rows);
  const semRegistro = !registro;
  const atual = registro ? (registro.statusCaso || 'Em andamento') : '';
  return acoesMenuHtml('Mais ações do caso', [
    acoesItem('Editar caso', 'id="flux-edit-case"', { desabilitado: semRegistro }),
    acoesItem('Duplicar caso', 'id="flux-duplicate-case"', { desabilitado: semRegistro }),
    acoesItem('Copiar resumo', 'id="flux-copy"'),
    semRegistro ? '' : acoesTitulo('Status do caso'),
    ...(semRegistro ? [] : STATUS_CASO_OPCOES.map((op) => acoesItem(op, `data-status-caso="${esc(op)}"`, { marcado: op === atual }))),
    '<span class="acoes-sep" role="separator"></span>',
    acoesItem('Excluir caso', 'id="flux-delete-case"', { perigo: true, desabilitado: semRegistro }),
  ]);
}

// Menu da etapa: editar, mudar o status e excluir.
function etapaMenuHtml(row) {
  if (!row || !row.etapa_banco_id) return '';
  const id = esc(row.etapa_banco_id);
  const atual = String(row.statusEtapa || '').trim();
  const opcoes = STATUS_ETAPA_OPCOES.includes(atual) || !atual ? STATUS_ETAPA_OPCOES : [atual, ...STATUS_ETAPA_OPCOES];
  return acoesMenuHtml(`Ações da etapa ${valor(row.etapa)}`, [
    acoesItem('Editar', `data-acao-etapa="editar" data-etapa-id="${id}"`, { classe: 'edit-step' }),
    acoesTitulo('Status da etapa'),
    ...opcoes.map((op) => acoesItem(op, `data-status-novo="${esc(op)}" data-etapa-id="${id}" data-status-anterior="${esc(atual)}"`, { marcado: op === atual })),
    '<span class="acoes-sep" role="separator"></span>',
    acoesItem('Excluir', `data-acao-etapa="excluir" data-etapa-id="${id}"`, { perigo: true, classe: 'excluir-step' }),
  ]);
}

// Menu da tarefa, no histórico.
function tarefaMenuHtml(tarefa, finalizada) {
  const id = esc(tarefa.id);
  return acoesMenuHtml('Ações da tarefa', [
    finalizada ? '' : acoesItem('Editar', `data-acao-tarefa="editar" data-tarefa-id="${id}"`, { classe: 'edit-tarefa-hist' }),
    finalizada ? '' : acoesItem('Finalizar', `data-acao-tarefa="finalizar" data-tarefa-id="${id}"`, { classe: 'finalizar-tarefa-hist' }),
    acoesItem('Excluir', `data-acao-tarefa="excluir" data-tarefa-id="${id}"`, { perigo: true, classe: 'excluir-tarefa-hist' }),
  ]);
}

function renderHero(rows) {
  const primeira = rows[0] || {};
  const etapas = rows.filter((row) => !row.semEtapas);
  const numero = numeroCasoFluxograma(primeira);
  const clube = parteCasoFluxograma(primeira);
  const observacoes = etapasComObservacao(etapas);
  const ramificacoes = totalRamificacoes(etapas);

  return `
    <section class="hero">
      <div>
        <div class="hero-pills">
          ${origemPill(origemFluxograma(primeira))}
          ${seriePill(primeira.serie)}
          ${statusPill(statusCasoFluxo(rows))}
        </div>
        <h2>${esc(tituloCaso(numero))} · ${esc(clube)}</h2>
        <p class="hero-subtitle">${etapas.length ? `${plural(etapas.length, 'etapa no total', 'etapas no total')} · ${plural(ramificacoes, 'ramificação', 'ramificações')} · ${plural(observacoes, 'registro com observação', 'registros com observação')}` : 'Caso sem etapas ainda'}</p>
      </div>
      <div class="hero-actions" aria-label="Ações do caso selecionado">
        <div class="hero-actions-row">
          <button type="button" class="btn" id="flux-new-case">+ Novo caso</button>
          <button type="button" class="btn" id="flux-new-step">+ Nova etapa</button>
        </div>
        <div class="hero-actions-row">
          <button type="button" class="btn sancoes-caso" id="flux-sancoes-caso" ${registroCasoSelecionado(rows) && typeof abrirModalSancoesCaso === 'function' ? '' : 'disabled'} title="Lançar a sanção do caso na decisão, com o prazo para regularizar e o status de cada sanção"><span aria-hidden="true">⚖</span> Sanções do caso</button>
          <button type="button" class="btn ghost" id="flux-resumo-caso" data-resumo-abrir="${esc(typeof opCaso === 'function' ? opCaso(primeira) : numero)}" ${registroCasoSelecionado(rows) && typeof abrirResumoCaso === 'function' ? '' : 'disabled'} title="Resumo do caso para os Diretores, com PDF">Resumo do caso</button>
          ${casoMenuHtml(rows)}
        </div>
      </div>
    </section>
  `;
}

// Próxima ação do caso, tirada da pendência principal (a mesma que define
// "com quem está"): o que falta fazer, por quem, e em qual etapa.
const FLUX_ARTIGO_DONO = { 'Presidência': 'a Presidência', Relator: 'o Relator', Turma: 'a Turma', 'Plenário': 'o Plenário', 'Comissão Especial': 'a Comissão Especial' };
function fluxProximaAcao(situacao) {
  if (!situacao) return { texto: '—', quem: '', etapaId: null };
  const p = situacao.principal;
  if (!p) {
    if (situacao.com === 'Encerrado') return { texto: 'Nenhuma: caso encerrado', quem: '', etapaId: null };
    if (situacao.com === 'Clube') return { texto: 'Acompanhar a regularização da sanção pelo clube', quem: '', etapaId: null };
    return { texto: 'Nenhuma pendência registrada. Veja se falta lançar a próxima etapa.', quem: '', etapaId: null };
  }
  const nomeEtapa = (p.row && p.row.etapa) || (p.tarefa && p.tarefa.nome_etapa) || 'etapa';
  let texto;
  if (p.dono === 'Clube') {
    if (p.prazoDoClube === 'defesa') texto = 'Aguardar a defesa do clube';
    else if (p.prazoDoClube === 'decisao') texto = 'Aguardar o clube cumprir a decisão';
    else texto = `Aguardar o clube: ${nomeEtapa}`;
  } else if (FLUX_ARTIGO_DONO[p.dono]) texto = `Aguardar ${FLUX_ARTIGO_DONO[p.dono]}: ${nomeEtapa}`;
  else if (p.tipo === 'Etapa') texto = `Concluir ${nomeEtapa}`;
  else if (p.prazoDoClube && p.vencida) texto = `${p.prazoDoClube === 'defesa' ? 'Prazo de defesa do clube vencido' : 'Prazo do clube após a decisão vencido'}: dar andamento ao caso`;
  else texto = String((p.tarefa && p.tarefa.observacao) || '').trim() || `Concluir a tarefa em ${nomeEtapa}`;
  return { texto, quem: p.dono === 'Clube' ? '' : (p.responsavel || ''), etapaId: p.etapaId || null };
}

function renderResumo(rows) {
  const primeira = rows[0] || {};
  const atual = currentRows(rows);
  const sancoes = rows.filter((row) => row.sancao).length;
  // Com quem está o caso e o próximo prazo, pela regra única
  // (js/pendencias-nucleo.js): etapas pendentes e tarefas abertas. Um caso com
  // tarefa aberta nunca aparece como concluído.
  const situacao = typeof pendSituacaoDoCaso === 'function' && primeira.etapa_banco_id ? pendSituacaoDoCaso(numeroCaso(primeira)) : null;
  const comQuem = situacao
    ? `${situacao.com}${situacao.outros.length ? ` (também: ${situacao.outros.join(', ')})` : ''}`
    : responsavel(atual.statusEtapa);
  const acao = fluxProximaAcao(situacao);
  // Resumo escrito do caso ("Do que trata o caso"), quando existe.
  const numero = typeof opCaso === 'function' ? opCaso(primeira) : numeroCasoFluxograma(primeira);
  const resumo = typeof resumoDoCaso === 'function' ? resumoDoCaso(rows) : null;
  const textoResumo = resumo ? (resumo.trata || resumo.pontos || resumo.decisao || resumo.atencao || '') : '';
  const podeResumo = Boolean(registroCasoSelecionado(rows)) && typeof abrirResumoCaso === 'function';
  const vencido = situacao && situacao.dias !== null && situacao.dias < 0;
  // De qual etapa ou tarefa é o próximo prazo (pode não ser a da próxima ação).
  const itemDoPrazo = situacao && situacao.proximoPrazo && situacao.prazoDe !== 'sancao' ? situacao.itens.find((p) => p.prazo === situacao.proximoPrazo) : null;
  const prazoDe = itemDoPrazo ? `${itemDoPrazo.tipo === 'Tarefa' ? 'Tarefa em ' : ''}${(itemDoPrazo.row && itemDoPrazo.row.etapa) || (itemDoPrazo.tarefa && itemDoPrazo.tarefa.nome_etapa) || 'etapa'}` : '';

  return `
    <section class="card fluxo-card caso-topo" aria-label="Situação do caso">
      <div class="card-body caso-topo-grade">
        <div class="caso-resumo">
          <span class="caso-rotulo">Resumo</span>
          ${textoResumo ? `<p class="caso-resumo-texto">${esc(textoResumo)}</p>` : '<p class="caso-resumo-texto vazio">Este caso ainda não tem resumo escrito.</p>'}
          ${podeResumo ? `<button type="button" class="caso-link" ${textoResumo ? 'data-resumo-abrir' : 'data-resumo-editar'}="${esc(numero)}">${textoResumo ? 'Abrir o resumo completo' : 'Escrever o resumo'}</button>` : ''}
        </div>
        <div class="meta-item caso-destaque" data-com-quem="${esc(situacao ? situacao.com : '')}"><span>Com quem está</span><strong>${esc(comQuem)}</strong>${situacao && situacao.aviso ? `<small class="meta-aviso">${esc(situacao.aviso)}</small>` : ''}</div>
        <div class="meta-item caso-destaque${vencido ? ' vencido' : ''}" data-proximo-prazo="${esc(situacao ? situacao.proximoPrazo : '')}"><span>Próximo prazo</span><strong>${esc(situacao ? pendPrazoTexto(situacao) : '—')}</strong>${prazoDe ? `<small class="meta-sub">${esc(prazoDe)}</small>` : ''}</div>
        <div class="meta-item caso-destaque" data-proxima-acao><span>Próxima ação</span><strong>${esc(acao.texto)}</strong>${acao.quem ? `<small class="meta-sub">Responsável: ${esc(acao.quem)}</small>` : ''}${acao.etapaId ? `<button type="button" class="caso-link abrir-tarefas" data-etapa-id="${esc(acao.etapaId)}">Abrir a etapa</button>` : ''}</div>
      </div>
      <details class="caso-mais"${fluxMaisDadosAberto ? ' open' : ''}>
        <summary>Mais dados do caso</summary>
        <div class="meta">
          <div class="meta-item"><span>Status do caso</span><strong>${esc(statusCasoFluxo(rows))}</strong></div>
          <div class="meta-item"><span>Etapa atual</span><strong>${esc(valor(atual.etapa))}</strong></div>
          <div class="meta-item"><span>Tempo do caso</span><strong>${esc(valor(tempoDoCaso(rows)))}</strong></div>
          <div class="meta-item"><span>Início do caso</span><strong>${esc(valor(primeira.dataEnvio || primeira.dataEtapa || primeira.created_at))}</strong></div>
          <div class="meta-item"><span>Prazo final máximo</span><strong>${esc(valor(prazoFinalMaximo(rows)))}</strong></div>
          <div class="meta-item"><span>Sanções preenchidas</span><strong>${esc(sancoes || '—')}</strong></div>
        </div>
      </details>
      ${primeira.observacaoCaso ? `<div class="card-body caso-observacao"><span class="caso-obs-label">Observação do caso</span><p>${esc(primeira.observacaoCaso)}</p></div>` : ''}
    </section>
  `;
}

// O que a pessoa abriu na página do caso fica como está enquanto ela navega
// (a tela é remontada a cada gravação): "mais dados", etapas futuras e as
// etapas finalizadas que ela expandiu.
let fluxMaisDadosAberto = false;
let fluxMostrarFuturas = false;
// Etapas finalizadas: recolhidas (uma linha) ou expandidas (cartão inteiro).
// O botão do cabeçalho do fluxo vale para todas; a seta de cada etapa muda só
// aquela. `fluxEtapasExpandidas` guarda as que a pessoa mudou uma a uma, ou
// seja, as que estão diferentes do que o botão diz.
let fluxFinalizadasAbertas = false;
const fluxEtapasExpandidas = new Set();
function fluxBotaoFinalizadasHtml(rows) {
  const total = rows.filter((row) => row.etapa_banco_id && isFinalizada(row)).length;
  if (!total) return '';
  return `<button type="button" class="btn ghost flux-futuras" id="flux-finalizadas" aria-pressed="${fluxFinalizadasAbertas}" title="${fluxFinalizadasAbertas ? 'Mostrar cada etapa finalizada em uma linha' : 'Mostrar o cartão inteiro de cada etapa finalizada'}">${fluxFinalizadasAbertas ? 'Recolher etapas finalizadas' : `Expandir etapas finalizadas (${total})`}</button>`;
}

// Etapa futura: ainda "Aguardando etapa anterior".
function etapaFutura(row) {
  return normStatus(row && row.statusEtapa).startsWith('aguardando');
}
// As futuras ficam fora da tela até a pessoa pedir. Com filtro de status ou
// busca, valem o filtro e a busca; e um caso só de etapas futuras mostra todas.
function fluxOcultarFuturas(rows) {
  if (fluxMostrarFuturas || filtroStatus !== 'todos' || termoBusca.trim()) return false;
  const etapas = rows.filter((row) => !row.semEtapas);
  return etapas.some(etapaFutura) && !etapas.every(etapaFutura);
}
function fluxEtapasVisiveis(rows) {
  const filtradas = aplicarFiltros(rows);
  return fluxOcultarFuturas(rows) ? filtradas.filter((row) => !etapaFutura(row)) : filtradas;
}
function fluxBotaoFuturasHtml(rows) {
  const total = rows.filter((row) => !row.semEtapas && etapaFutura(row)).length;
  if (!total || filtroStatus !== 'todos' || termoBusca.trim() || rows.filter((row) => !row.semEtapas).every(etapaFutura)) return '';
  return `<button type="button" class="btn ghost flux-futuras" id="flux-futuras" aria-pressed="${fluxMostrarFuturas}">${fluxMostrarFuturas ? 'Ocultar etapas futuras' : `Mostrar etapas futuras (${total})`}</button>`;
}

// A ramificação já é evidente pelo desenho do fluxo (a seta que desce da etapa
// de origem), então o card não repete isso em texto.
// Status da etapa como um <select> com a cara da pill: trocar aqui salva na
// hora, sem abrir a edição. Etapa sem id de banco fica com a pill fixa.
const STATUS_ETAPA_OPCOES = ['Pendente ANRESF', 'Pendente Clube', 'Aguardando etapa anterior', 'Finalizado'];

function statusPillEditavel(row) {
  if (!row?.etapa_banco_id) return statusPill(row?.statusEtapa);
  const atual = String(row.statusEtapa || '').trim();
  const opcoes = STATUS_ETAPA_OPCOES.includes(atual) || !atual ? STATUS_ETAPA_OPCOES : [atual, ...STATUS_ETAPA_OPCOES];
  const classe = /class="pill ([a-z]+)"/.exec(statusPill(atual))?.[1] || 'gold';
  // A pill mostra o texto do status atual e a seta; o <select> fica
  // transparente por cima, do tamanho da pill. Assim a pill tem a largura do
  // status escolhido — um select nativo se alarga até a opção mais longa.
  return `<span class="pill pill-select ${classe}" title="Trocar o status desta etapa">`
    + `<span class="pill-select-texto">${esc(valor(atual))}</span><span class="pill-select-seta" aria-hidden="true">▾</span>`
    + `<select data-status-etapa="${esc(row.etapa_banco_id)}" data-status-anterior="${esc(atual)}" aria-label="Status da etapa ${esc(valor(row.etapa))}">`
    + opcoes.map((op) => `<option value="${esc(op)}" ${op === atual ? 'selected' : ''}>${esc(op)}</option>`).join('')
    + `</select></span>`;
}

// Tarefas ainda abertas de uma etapa (o prazo do clube costuma morar numa
// tarefa de etapa já finalizada).
function tarefasAbertasDaEtapa(row) {
  if (!row || !row.etapa_banco_id || typeof tarefasDaEtapa !== 'function') return [];
  return tarefasDaEtapa(row.etapa_banco_id).filter((t) => !(typeof tarefaFinalizada === 'function' && tarefaFinalizada(t)));
}

// Etapa finalizada: uma linha só, com número, nome, data e anexo. A seta abre
// os detalhes; o clique na linha abre as tarefas, como no cartão inteiro.
function renderStepCompacto(row, atual, ehOrigemRamificacao) {
  const id = esc(row.etapa_banco_id);
  const temDoc = row.doc && /^https?:\/\//i.test(row.doc);
  const data = row.enviadaEm || row.dataEnvio || row.dataEtapa;
  const abertas = tarefasAbertasDaEtapa(row).length;
  return `
    <article class="${stepClass(row, atual)} step-compacta step-clickable" data-etapa-id="${id}" role="button" tabindex="0" aria-label="Abrir tarefas da etapa ${esc(valor(row.etapa))}">
      <span class="step-id">${esc(documento(row))}</span>
      <span class="step-title-text" title="${esc(valor(row.etapa))}">${esc(valor(row.etapa))}</span>
      <span class="step-data" title="${row.enviadaEm ? 'Data de envio' : 'Início'}">${esc(valor(data))}</span>
      ${temDoc ? `<a class="step-anexo" href="${esc(row.doc)}" target="_blank" rel="noopener" title="Ver anexo" aria-label="Ver anexo de ${esc(valor(row.etapa))}">📎</a>` : ''}
      <button type="button" class="step-expandir" data-etapa-expandir="${id}" aria-expanded="false" title="Mostrar os detalhes desta etapa" aria-label="Mostrar os detalhes de ${esc(valor(row.etapa))}">▾</button>
      ${etapaMenuHtml(row)}
      ${abertas || row.sancao || ehOrigemRamificacao ? `<span class="step-marcas">${abertas ? `<span class="step-marca tarefa">${plural(abertas, 'tarefa aberta', 'tarefas abertas')}</span>` : ''}${row.sancao ? '<span class="step-marca">⚖ Sanção</span>' : ''}${ehOrigemRamificacao ? '<span class="step-marca ramo">↘ Ramificação</span>' : ''}</span>` : ''}
    </article>
  `;
}

// Etapa finalizada que a pessoa não expandiu: aparece em uma linha.
function fluxEtapaCompacta(row) {
  if (!row || !row.etapa_banco_id || !isFinalizada(row)) return false;
  const mudada = fluxEtapasExpandidas.has(String(row.etapa_banco_id));
  return fluxFinalizadasAbertas ? mudada : !mudada;
}

function renderStep(row, atual, ehOrigemRamificacao) {
  const clicavel = Boolean(row.etapa_banco_id);
  const finalizada = clicavel && isFinalizada(row);
  if (fluxEtapaCompacta(row)) return renderStepCompacto(row, atual, ehOrigemRamificacao);
  return `
    <article class="${stepClass(row, atual)}${clicavel ? ' step-clickable' : ''}" ${clicavel ? `data-etapa-id="${esc(row.etapa_banco_id)}" role="button" tabindex="0" aria-label="Abrir tarefas da etapa ${esc(valor(row.etapa))}"` : ''}>
      <div class="step-top">
        <span class="step-actions">
          ${statusPill(row.statusEtapa)}
          ${finalizada ? `<button type="button" class="step-expandir" data-etapa-expandir="${esc(row.etapa_banco_id)}" aria-expanded="true" title="Recolher esta etapa" aria-label="Recolher ${esc(valor(row.etapa))}">▴</button>` : ''}
          ${clicavel ? etapaMenuHtml(row) : '<span class="muted small">Sem edição</span>'}
        </span>
      </div>
      <h4 class="step-title"><span class="step-id">${esc(documento(row))}</span><span class="step-title-text">${esc(valor(row.etapa))}</span></h4>
      <p class="step-text">${esc(valor(row.objeto, 'Objeto não informado'))}</p>
      <div class="side-list">
        <div class="side-item"><span>Início</span><strong>${esc(valor(row.dataEnvio || row.dataEtapa))}</strong></div>
        <div class="side-item"><span>Prazo</span><strong>${esc(valor(row.prazoFinal))}</strong></div>
        <div class="side-item"><span>Envio</span><strong>${esc(valor(row.enviadaEm))}${typeof petSeloHtml === 'function' ? petSeloHtml(row) : ''}</strong></div>
        <div class="side-item"><span>Documento</span><strong class="${row.doc ? 'doc-link' : ''}">${row.doc ? `<a href="${esc(row.doc)}" target="_blank" rel="noopener">Ver anexo</a>` : esc(valor(row.doc))}</strong></div>
      </div>
      ${row.observacao ? `<p class="note">${esc(row.observacao)}</p>` : ''}
      ${sancaoHtmlEtapa(row)}
      ${typeof arrAplicadoHtmlEtapa === 'function' ? arrAplicadoHtmlEtapa(row) : ''}
      ${ehOrigemRamificacao ? '<span class="branch-flag" title="Esta etapa dá origem a uma ramificação">↘ Ramificação</span>' : ''}
    </article>
  `;
}

function montarGradeFluxo(rows, filtradas) {
  const lanesMap = groupBy(filtradas, (row) => casoDaEtapa(row));
  const casoRaiz = numeroCaso(rows[0] || {});
  const chaves = Array.from(lanesMap.keys());
  const chaveMainLane = lanesMap.has(casoRaiz) ? casoRaiz : (chaves[0] || casoRaiz);

  const posicaoPorId = new Map();
  const ocupacao = [];
  const celulas = [];
  const lanesPosicionadas = new Set();

  function proximaLinhaLivre(linhaMinima, colInicio, colFim) {
    let linha = linhaMinima % 2 === 0 ? linhaMinima + 1 : linhaMinima;
    while (ocupacao.some((o) => o.linha === linha && !(colFim < o.colInicio || colInicio > o.colFim))) {
      linha += 2;
    }
    return linha;
  }

  function posicionarLane(chaveLane, linhaMinima, colunaInicial) {
    if (lanesPosicionadas.has(chaveLane)) return;
    const etapas = lanesMap.get(chaveLane);
    if (!etapas || etapas.length === 0) return;
    lanesPosicionadas.add(chaveLane);

    // Etapas finalizadas seguidas dividem uma coluna só, uma linha por etapa
    // (a "pilha"); as demais ocupam uma coluna cada, com o cartão inteiro.
    const blocos = [];
    etapas.forEach((row) => {
      const compacta = fluxEtapaCompacta(row);
      const ultimo = blocos[blocos.length - 1];
      if (compacta && ultimo && ultimo.compacto) ultimo.rows.push(row);
      else blocos.push({ compacto: compacta, rows: [row] });
    });

    const colFim = colunaInicial + (blocos.length - 1) * 2;
    const linha = proximaLinhaLivre(linhaMinima, colunaInicial, colFim);
    ocupacao.push({ linha, colInicio: colunaInicial, colFim });

    blocos.forEach((bloco, indice) => {
      const coluna = colunaInicial + indice * 2;
      bloco.rows.forEach((row) => {
        if (row.etapa_banco_id) posicaoPorId.set(String(row.etapa_banco_id), { linha, coluna });
      });
      celulas.push(bloco.compacto
        ? { tipo: 'pilha', linha, coluna, rows: bloco.rows }
        : { tipo: 'card', linha, coluna, row: bloco.rows[0] });
      if (indice < blocos.length - 1) {
        celulas.push({ tipo: 'seta', linha, coluna: coluna + 1 });
      }
    });

    etapas.forEach((row) => {
      const idEtapa = row.etapa_banco_id ? String(row.etapa_banco_id) : null;
      if (!idEtapa) return;
      const posOrigem = posicaoPorId.get(idEtapa);
      if (!posOrigem) return;

      chaves
        .filter((chave) => !lanesPosicionadas.has(chave))
        .filter((chave) => String(lanesMap.get(chave)?.[0]?.ramo_origem_id) === idEtapa)
        .forEach((chaveFilha) => {
          celulas.push({ tipo: 'seta-baixo', linha: posOrigem.linha + 1, coluna: posOrigem.coluna });
          posicionarLane(chaveFilha, posOrigem.linha + 2, posOrigem.coluna);
        });
    });
  }

  posicionarLane(chaveMainLane, 1, 1);

  chaves.forEach((chave) => {
    if (lanesPosicionadas.has(chave)) return;
    const maxLinha = ocupacao.reduce((m, o) => Math.max(m, o.linha), -1);
    posicionarLane(chave, maxLinha + 2, 1);
  });

  return celulas;
}

function renderFlow(rows) {
  const filtradas = fluxEtapasVisiveis(rows).sort(stageSort);
  const atual = currentRows(rows);

  if (filtradas.length === 0) {
    return '<div class="empty">Nenhuma etapa encontrada para os filtros selecionados.</div>';
  }

  const origensRamificacao = new Set(rows.map((row) => row.ramo_origem_id).filter(Boolean).map(String));
  const celulas = montarGradeFluxo(rows, filtradas);
  const maxCol = celulas.reduce((m, c) => Math.max(m, c.coluna), 1);
  const maxLinha = celulas.reduce((m, c) => Math.max(m, c.linha), 1);
  // Coluna só de etapas em uma linha é mais larga, para o nome da etapa caber.
  const colunasDeCartao = new Set(celulas.filter((c) => c.tipo === 'card').map((c) => c.coluna));
  const colunasDePilha = new Set(celulas.filter((c) => c.tipo === 'pilha').map((c) => c.coluna));
  const templateColunas = Array.from({ length: maxCol }, (_, i) => (i % 2 === 0 ? (colunasDePilha.has(i + 1) && !colunasDeCartao.has(i + 1) ? '460px' : '372px') : '44px')).join(' ');
  const templateLinhas = Array.from({ length: maxLinha }, (_, i) => (i % 2 === 0 ? 'auto' : '36px')).join(' ');

  const conteudo = celulas.map((celula) => {
    if (celula.tipo === 'card') {
      return `<div class="flow-cell" style="grid-column:${celula.coluna};grid-row:${celula.linha}">${renderStep(celula.row, atual, origensRamificacao.has(String(celula.row.etapa_banco_id)))}</div>`;
    }
    if (celula.tipo === 'pilha') {
      return `<div class="flow-cell flow-pilha" style="grid-column:${celula.coluna};grid-row:${celula.linha}">${celula.rows.map((row) => renderStep(row, atual, origensRamificacao.has(String(row.etapa_banco_id)))).join('')}</div>`;
    }
    if (celula.tipo === 'seta') {
      return `<span class="arrow" style="grid-column:${celula.coluna};grid-row:${celula.linha}">→</span>`;
    }
    return `<span class="arrow arrow-baixo" style="grid-column:${celula.coluna};grid-row:${celula.linha}">↓</span>`;
  }).join('');

  return `
    <section class="lane fluxo-lane">
      <div class="lane-title">Fluxo do caso · ${esc(tituloCaso(numeroCaso(rows[0] || {})))}</div>
      <div class="flow-grid" style="grid-template-columns:${templateColunas};grid-template-rows:${templateLinhas}">
        ${conteudo}
      </div>
    </section>
  `;
}

// Monta a lista única de eventos (etapas + suas tarefas) ordenada por data de envio.
// Prazo da tarefa como número, para ordenar; sem prazo vai para o fim.
function prazoTarefaMs(tarefa) {
  return dataOrdenavel(isoToBrDate(tarefa?.data_final)) || Number.MAX_SAFE_INTEGER;
}

function eventosDoHistorico(rows) {
  const filtradas = fluxEtapasVisiveis(rows);
  const eventos = [];

  filtradas.forEach((row) => {
    const etapaMs = dataOrdenavel(row.dataEnvio || row.dataEtapa) || Number.MAX_SAFE_INTEGER;
    eventos.push({ tipo: 'etapa', ms: etapaMs, etapaRow: row, row });

    const tarefas = typeof tarefasDaEtapa === 'function' ? tarefasDaEtapa(row.etapa_banco_id) : [];
    tarefas.forEach((tarefa) => {
      // Datas de tarefa vêm em ISO (yyyy-mm-dd) do banco; convertidas para o mesmo
      // formato BR das etapas antes de comparar, para que o mesmo dia do calendário
      // sempre produza o mesmo "ms" (senão o fuso horário faz eventos do mesmo dia
      // caírem em instantes diferentes e o desempate por tipo nunca dispara).
      const dataTarefaBr = isoToBrDate(tarefa.data_inicial) || isoToBrDate(tarefa.data_final);
      const tarefaMs = dataOrdenavel(dataTarefaBr) || Number.MAX_SAFE_INTEGER;
      eventos.push({ tipo: 'tarefa', ms: tarefaMs, tarefa, etapaRow: row });
    });
  });

  // Ordenação estritamente por data de envio. Empatando na mesma data, a etapa
  // vem antes das suas tarefas (e cada tarefa fica agrupada logo após a sua
  // etapa); entre tarefas do mesmo dia, a de prazo menor primeiro.
  return eventos.sort((a, b) => {
    if (a.ms !== b.ms) return a.ms - b.ms;
    if (a.etapaRow !== b.etapaRow) {
      return (ordemNumero(a.etapaRow) - ordemNumero(b.etapaRow))
        || (Number(a.etapaRow.etapa_banco_id || 0) - Number(b.etapaRow.etapa_banco_id || 0));
    }
    if (a.tipo !== b.tipo) return a.tipo === 'etapa' ? -1 : 1;
    // Duas tarefas iniciadas no mesmo dia: a de prazo mais curto vem antes
    // (sem prazo fica por último); só então a ordem de cadastro.
    return (prazoTarefaMs(a.tarefa) - prazoTarefaMs(b.tarefa))
      || (Number(a.tarefa?.id || 0) - Number(b.tarefa?.id || 0));
  });
}

function tarefaStatusPill(tarefa) {
  const concluida = typeof tarefaFinalizada === 'function' && tarefaFinalizada(tarefa);
  const situacao = !concluida && typeof tarefaSituacaoLabel === 'function' ? tarefaSituacaoLabel(tarefa) : '';
  // Padroniza o rótulo: tarefa concluída também aparece como "Finalizado".
  const rotulo = concluida ? 'Finalizado' : valor(tarefa.status_tarefa, 'Pendente');
  return `<span class="pill ${concluida ? 'green' : 'orange'}">${esc(rotulo)}</span>${situacao ? `<span class="hist-sub">${esc(situacao)}</span>` : ''}`;
}

function linhaHistoricoEtapa(evento) {
  const row = evento.row;
  const temDoc = row.doc && /^https?:\/\//i.test(row.doc);
  const editavel = !!row.etapa_banco_id;
  return `
    <tr class="hist-row hist-etapa${editavel ? ' hist-clickable' : ''}"${editavel ? ` data-etapa-id="${esc(row.etapa_banco_id)}"` : ''}>
      <td class="hist-data">${esc(valor(row.dataEnvio || row.dataEtapa))}</td>
      <td class="hist-registro">
        <div class="hist-linha1"><span class="hist-badge">${esc(documento(row))}</span><strong>${esc(valor(row.etapa))}</strong></div>
        <span class="hist-caso">Caso ${esc(casoDaEtapa(row))}</span>
      </td>
      <td class="hist-detalhes">
        <p>${esc(valor(row.objeto))}</p>
        ${row.observacao ? `<p class="hist-sub">${esc(row.observacao)}</p>` : ''}
        ${sancaoHtmlEtapa(row, 'hist-sancao')}
        ${typeof arrAplicadoHtmlEtapa === 'function' ? arrAplicadoHtmlEtapa(row, 'hist-sancao') : ''}
        ${temDoc ? `<a class="hist-anexo" href="${esc(row.doc)}" target="_blank" rel="noopener">📎 Ver anexo</a>` : ''}
      </td>
      <td class="hist-prazo">${esc(valor(row.prazoFinal))}${row.enviadaEm ? `<span class="hist-envio">Envio ${esc(row.enviadaEm)}</span>${typeof petSeloHtml === 'function' ? petSeloHtml(row) : ''}` : ''}</td>
      <td>${statusPill(row.statusEtapa)}</td>
      <td class="hist-acoes"><span class="hist-acoes-in">${editavel ? etapaMenuHtml(row) : '<span class="muted small">Indisponível</span>'}</span></td>
    </tr>
  `;
}

function etapaEhPendenteAnresf(status) {
  return normStatus(status).includes('anresf');
}


function linhaHistoricoTarefa(evento) {
  const tarefa = evento.tarefa;
  const finalizada = typeof tarefaFinalizada === 'function' && tarefaFinalizada(tarefa);
  const etapaDrawerId = tarefa.etapa_id || evento.etapaRow.etapa_banco_id;
  return `
    <tr class="hist-row hist-tarefa hist-clickable" data-drawer-etapa-id="${esc(etapaDrawerId)}">
      <td class="hist-data">${esc(valor(isoToBrDate(tarefa.data_inicial)))}</td>
      <td class="hist-registro">
        <div class="hist-linha1"><span class="hist-badge tarefa">Tarefa</span><strong>${esc(valor(tarefa.responsavel, 'Sem responsável'))}</strong></div>
        <span class="hist-caso">de ${esc(valor(evento.etapaRow.etapa, 'etapa'))}</span>
      </td>
      <td class="hist-detalhes">
        <p>${esc(valor(tarefa.observacao))}</p>
        ${tarefa.conclusao ? `<p class="hist-sub">Conclusão: ${esc(tarefa.conclusao)}</p>` : ''}
        ${tarefa.anexo_url ? `<a class="hist-anexo" href="${esc(tarefa.anexo_url)}" target="_blank" rel="noopener">📎 Ver anexo</a>` : ''}
      </td>
      <td class="hist-prazo">${esc(valor(isoToBrDate(tarefa.data_final)))}</td>
      <td>${tarefaStatusPill(tarefa)}</td>
      <td class="hist-acoes"><span class="hist-acoes-in">${tarefaMenuHtml(tarefa, finalizada)}</span></td>
    </tr>
  `;
}

function renderHistorico(rows) {
  const eventos = eventosDoHistorico(rows);
  const linhas = eventos
    .map((evento) => (evento.tipo === 'etapa' ? linhaHistoricoEtapa(evento) : linhaHistoricoTarefa(evento)))
    .join('');

  return `
    <section class="card fluxo-card">
      <div class="card-head"><h3>Histórico do caso selecionado</h3><span class="muted">${eventos.length} registros · por data de envio</span></div>
      <div class="card-body table-wrap history-card">
        ${eventos.length === 0 ? '<div class="empty">Nenhum registro encontrado para os filtros selecionados.</div>' : `
          <table class="tbl hist-tbl">
            <thead>
              <tr><th title="Etapa: início do prazo">Data</th><th>Registro</th><th>Detalhes</th><th>Prazo e envio</th><th>Status</th><th>Ações</th></tr>
            </thead>
            <tbody>${linhas}</tbody>
          </table>
        `}
      </div>
    </section>
  `;
}

// Remontar o painel destrói os modais (eles ficam dentro dele). Se a pessoa
// abriu outra etapa para ver enquanto a gravação anterior terminava, a recarga
// fecharia o que ela está vendo. Então, com um modal aberto, a remontagem fica
// pendente e acontece quando o modal fechar (renderizarSePendente).
let renderFluxogramaPendente = false;

function modalFluxogramaAberto() {
  return !!document.querySelector('#fluxograma .modal-backdrop:not([hidden])');
}

function renderizarSePendente() {
  if (!renderFluxogramaPendente) return;
  renderFluxogramaPendente = false;
  renderizarFluxograma();
}

function renderizarFluxograma() {
  const panel = document.querySelector('#fluxograma');
  if (!panel) return;
  if (modalFluxogramaAberto()) { renderFluxogramaPendente = true; return; }

  const rows = linhasDoCasoSelecionado().sort(stageSort);
  const atual = currentRows(rows);

  if (!rows.length) {
    panel.innerHTML = `
      <div class="flux-layout">
        ${renderToolbar(rows)}
        <section class="card fluxo-card">
          <div class="card-body">
            <div class="empty">Nenhum dado do Fluxograma foi encontrado. Tente atualizar a página ou verificar a conexão com a API.</div>
          </div>
        </section>
        <div id="flux-message" class="flux-message" role="status" aria-live="polite"></div>
        ${renderModaisFluxograma()}
      </div>
    `;
    conectarControlesFluxograma();
    if (typeof atualizarDrawerSeAberto === 'function') atualizarDrawerSeAberto();
    return;
  }

  // Caso cadastrado sem nenhuma etapa: cabeçalho do caso + convite para criar
  // a primeira etapa (o botão "+ Nova etapa" do cabeçalho já vem com ele).
  if (rows.every((row) => row.semEtapas)) {
    panel.innerHTML = `
      <div class="flux-layout">
        ${renderToolbar(rows)}
        ${renderHero(rows)}
        <section class="card fluxo-card">
          <div class="card-head"><div><h3>Fluxograma do caso</h3><p class="muted">Nenhuma etapa cadastrada</p></div>${statusPill(statusCasoFluxo(rows))}</div>
          <div class="card-body"><div class="empty">Este caso ainda não tem etapas. Use <strong>+ Nova etapa</strong> para cadastrar a primeira.</div></div>
        </section>
        <div id="flux-message" class="flux-message" role="status" aria-live="polite"></div>
        ${renderModaisFluxograma()}
      </div>
    `;
    conectarControlesFluxograma();
    if (typeof atualizarDrawerSeAberto === 'function') atualizarDrawerSeAberto();
    return;
  }

  panel.innerHTML = `
    <div class="flux-layout">
      ${renderToolbar(rows)}
      ${renderHero(rows)}
      ${renderResumo(rows)}

      <section class="card fluxo-card">
        <div class="card-head">
          <div><h3>Fluxograma do caso</h3><p class="muted">Etapa atual: ${esc(valor(atual.etapa))}</p></div>
          <div class="flux-head-acoes">${fluxBotaoFinalizadasHtml(rows)}${fluxBotaoFuturasHtml(rows)}${statusPill(statusCasoFluxo(rows))}</div>
        </div>
        <div class="card-body flow-wrap">${renderFlow(rows)}</div>
      </section>

      ${renderHistorico(rows)}
      <div id="flux-message" class="flux-message" role="status" aria-live="polite"></div>
      ${renderModaisFluxograma()}
    </div>
  `;

  conectarControlesFluxograma();
  // O drawer fica fora do painel: só atualiza o conteúdo, sem fechar.
  if (typeof atualizarDrawerSeAberto === 'function') atualizarDrawerSeAberto();
}

// Colunas da tabela etapas que as sanções do caso usam e ainda não existem no
// Supabase (a API avisa pelo cabeçalho X-Colunas-Ausentes). Sem elas, o
// "Regularizar até", o status e as categorias da Certificação não são salvos.
let colunasEtapasAusentes = [];
function lerColunasAusentes(resposta) {
  const cab = resposta?.headers?.get?.('X-Colunas-Ausentes') || '';
  colunasEtapasAusentes = cab.split(',').map((c) => c.trim()).filter(Boolean);
}

async function carregarDadosFluxograma() {
  // A lista de casos vem junto: é ela que traz os casos ainda sem etapa.
  const casosPromessa = carregarListaCasosFluxograma();
  try {
    const resposta = await fetch('/api/etapas');

    if (!resposta.ok) throw new Error('Falha ao buscar dados do Supabase');
    lerColunasAusentes(resposta);

    const dados = await resposta.json();

    if (Array.isArray(dados) && dados.length > 0) {
      DATA = dados;
      dadosFluxograma = dados;
      console.log('Dados carregados do Supabase para o Fluxograma');
    } else {
      DATA = [];
      dadosFluxograma = [];
      console.warn('A API do Fluxograma retornou uma lista vazia.');
    }
  } catch (erro) {
    DATA = [];
    dadosFluxograma = [];
    console.warn('Não foi possível carregar dados do Fluxograma.', erro);
  }
  await casosPromessa;

  renderizarFluxograma();
  if (typeof atualizarListaResponsaveis === 'function') atualizarListaResponsaveis();
  if (typeof atualizarListasEtapa === 'function') atualizarListasEtapa();
  if (document.querySelector('#inicio')?.classList.contains('active-panel') && typeof renderInicio === 'function') {
    renderInicio();
  }
}

function moverCaso(direcao) {
  const casos = Array.from(groupBy(linhasFluxograma(), (row) => numeroCaso(row)).keys()).sort(compararCaso);
  const atual = casos.indexOf(casoSelecionado);
  const proximo = atual + direcao;

  if (proximo >= 0 && proximo < casos.length) {
    casoSelecionado = casos[proximo];
    renderizarFluxograma();
  }
}


function nomeArquivoSeguro(texto, fallback = 'arquivo') {
  const nome = String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 120);
  return nome || fallback;
}

function nomeArquivoDaUrl(url, fallback = 'arquivo') {
  try {
    const pathname = new URL(url).pathname;
    const nome = decodeURIComponent(pathname.split('/').filter(Boolean).pop() || '');
    return nomeArquivoSeguro(nome, fallback);
  } catch (erro) {
    return nomeArquivoSeguro(fallback);
  }
}

function anexosDoProcessoSelecionado() {
  const rows = linhasDoCasoSelecionado();
  const etapaIds = new Set(rows.map((row) => String(row.etapa_banco_id || '')).filter(Boolean));
  const anexos = [];

  rows.forEach((row) => {
    if (!row.doc || !/^https?:\/\//i.test(row.doc)) return;
    const id = nomeArquivoSeguro(documento(row), `etapa-${row.etapa_banco_id || anexos.length + 1}`);
    const etapa = nomeArquivoSeguro(row.etapa, 'etapa');
    anexos.push({
      url: row.doc,
      nome: `${id}-${etapa}-${nomeArquivoDaUrl(row.doc, 'anexo-etapa')}`,
    });
  });

  (Array.isArray(dadosTarefas) ? dadosTarefas : [])
    .filter((tarefa) => etapaIds.has(String(tarefa.etapa_id)) && tarefa.anexo_url && /^https?:\/\//i.test(tarefa.anexo_url))
    .forEach((tarefa) => {
      const id = nomeArquivoSeguro(`tarefa-${tarefa.id || anexos.length + 1}`);
      anexos.push({
        url: tarefa.anexo_url,
        nome: `${id}-${nomeArquivoSeguro(tarefa.anexo_nome || nomeArquivoDaUrl(tarefa.anexo_url, 'anexo-tarefa'))}`,
      });
    });

  return anexos;
}

async function baixarUrlComoEntradaZip(anexo) {
  const resposta = await fetch(anexo.url);
  if (!resposta.ok) throw new Error(`Falha ao baixar ${anexo.nome} (HTTP ${resposta.status}).`);
  const buffer = new Uint8Array(await resposta.arrayBuffer());
  return { nome: anexo.nome, dados: buffer };
}

function baixarBlob(blob, nome) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function baixarArquivosProcessoSelecionado() {
  const botao = document.querySelector('#flux-download-files');
  const textoOriginal = botao ? botao.textContent : '';
  if (botao) { botao.disabled = true; botao.textContent = 'Baixando…'; }

  try {
    if (typeof garantirDadosTarefasCarregados === 'function') await garantirDadosTarefasCarregados();
    const anexos = anexosDoProcessoSelecionado();
    if (anexos.length === 0) {
      mostrarMensagemFluxograma('erro', 'Este processo não possui arquivos para baixar.');
      return;
    }

    mostrarMensagemFluxograma('sucesso', `Preparando ${plural(anexos.length, 'arquivo', 'arquivos')} para download…`);
    const entradas = [];
    for (const anexo of anexos) entradas.push(await baixarUrlComoEntradaZip(anexo));

    const zipBytes = montarZip(entradas);
    const numero = nomeArquivoSeguro(casoSelecionado || numeroCasoFluxograma(linhasDoCasoSelecionado()[0] || {}), 'processo');
    baixarBlob(new Blob([zipBytes], { type: 'application/zip' }), `processo-${numero}-arquivos.zip`);
    mostrarMensagemFluxograma('sucesso', 'Download dos arquivos preparado.');
  } catch (erro) {
    console.error('Erro ao baixar arquivos do processo:', erro);
    mostrarMensagemFluxograma('erro', erro.message || 'Erro ao baixar arquivos do processo.');
  } finally {
    if (botao) { botao.disabled = false; botao.textContent = textoOriginal; }
  }
}

function copiarResumo() {
  const rows = linhasDoCasoSelecionado();
  const primeira = rows[0] || {};
  const atual = currentRows(rows);
  const resumo = `${valor(primeira.caso, `Caso ${casoSelecionado}`)} · ${parteCasoFluxograma(primeira)} · Etapa atual: ${valor(atual.etapa)} · Prazo: ${valor(atual.prazoFinal)}`;

  if (navigator.clipboard) {
    navigator.clipboard.writeText(resumo);
  }
}

function renderModaisFluxograma() {
  return `
    <div class="modal-backdrop" id="modal-novo-caso" hidden>
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="titulo-novo-caso">
        <div class="modal-head">
          <div><p class="eyebrow">Fluxograma</p><h3 id="titulo-novo-caso">Incluir novo caso</h3></div>
          <button type="button" class="icon-btn" data-close-modal="caso" aria-label="Fechar">×</button>
        </div>
        <form id="form-novo-caso" class="modal-form">
          <div class="form-grid">
            <label>Número do caso<input type="number" name="numero_caso" min="1" required></label>
            <label>Origem<input type="text" name="origem" list="lista-origens-casos" autocomplete="off" placeholder="Ex.: Denúncia, Solvência"></label>
            <label>Período<input type="text" name="periodo" required placeholder="Ex.: Monitoramento 2026"></label>
            <label>Clube<input type="text" name="clube" required list="lista-clubes-casos" autocomplete="off"><span class="field-hint">Escolha uma sugestão ou digite um clube livremente.</span></label>
            <label id="novo-caso-denunciante-wrap" hidden>Denunciante<input type="text" name="denunciante" list="lista-clubes-casos" autocomplete="off" placeholder="Clube denunciante"><span class="field-hint">Preencha quando a origem do caso for Denúncia.</span></label>
            <label>Série<select name="serie"><option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option><option value="Outra">Outra</option></select></label>
            <label>Status do caso<select name="status_caso" required><option value="Em andamento">Em andamento</option><option value="Julgado">Julgado</option><option value="Em fase de recurso">Em fase de recurso</option><option value="Finalizado">Finalizado</option></select></label>
            <label class="full">Observação<textarea name="observacao" rows="3" placeholder="Observação geral do caso"></textarea></label>
          </div>
          <div class="modal-feedback" id="feedback-novo-caso"></div>
          <div class="modal-actions"><button type="button" class="btn ghost" data-close-modal="caso">Cancelar</button><button type="submit" class="btn">Salvar</button></div>
        </form>
      </div>
    </div>

    <div class="modal-backdrop" id="modal-nova-etapa" hidden>
      <div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="titulo-nova-etapa">
        <div class="modal-head">
          <div><p class="eyebrow">Fluxograma</p><h3 id="titulo-nova-etapa">Incluir nova etapa</h3></div>
          <button type="button" class="icon-btn" data-close-modal="etapa" aria-label="Fechar">×</button>
        </div>
        <form id="form-nova-etapa" class="modal-form">
          <div class="form-grid two">
            <label>Caso vinculado<select name="caso_id" id="etapa-caso-id" required><option value="">Carregando casos...</option></select></label>
            <label>Nome da etapa<input type="text" name="nome_etapa" required list="lista-etapas-padrao" autocomplete="off" placeholder="Selecione ou digite o nome da etapa"><span class="field-hint">Use os nomes padronizados (Auto de Infração/Acórdão - PSS ou PSO) para alimentar o painel de Sanções, ou digite um nome livre.</span></label>
            <label>Ordem<input type="number" name="ordem" id="etapa-ordem" min="1" required></label>
            <label>ID da etapa<input type="text" name="id_etapa" list="lista-ids-vagos" autocomplete="off" placeholder="Ex.: 001/2026"><span class="field-hint">Sugere o menor ID vago; a lista mostra os IDs vagos (menor e maior disponíveis). Etapa complementar usa o número da etapa de origem com uma letra, como 021-A/2026.</span><span class="field-hint id-aviso" id="etapa-id-aviso" hidden></span></label>
            <label>Início do prazo<input type="date" name="data_etapa"><span class="field-hint">Dia em que o prazo começa a contar.</span></label>
            <label>Prazo final<input type="date" name="prazo" data-prazo-base="data_etapa"></label>
            <label>Status da etapa<select name="status_etapa" required><option value="Aguardando etapa anterior" selected>Aguardando etapa anterior</option><option value="Pendente ANRESF">Pendente ANRESF</option><option value="Pendente Clube">Pendente Clube</option><option value="Finalizado">Finalizado</option></select><span class="field-hint">Etapa nova começa como "Aguardando etapa anterior".</span></label>
            <label>Data de envio<input type="date" name="data_envio"><span class="field-hint" data-envio-dica>Dia em que a etapa foi de fato enviada. Fica em branco até o envio.</span><span class="field-hint pet-aviso" data-envio-aviso hidden></span></label>
            <label id="etapa-responsavel-wrap" class="field-under-status">Responsável<input type="text" name="responsavel" placeholder="Informe o responsável pela etapa" list="lista-responsaveis"><span class="field-hint">Fica registrado no histórico do caso. Etapas Pendente ANRESF com responsável também aparecem em Prazos críticos.</span></label>
            <label id="etapa-turma-wrap" hidden>Turma de julgamento<input type="text" name="turma" placeholder="Ex.: Turma 01"><span class="field-hint">Informe a Turma responsável pela decisão do acórdão.</span></label>
            <label>Ramifica a partir da etapa<select name="ramo_origem_id" id="etapa-ramo-origem"><option value="">Nenhuma (fluxo principal)</option></select><span class="field-hint">Escolha uma etapa para criar um fluxo paralelo (ramificação) a partir dela.</span></label>
            <label>Nome da ramificação<input type="text" name="ramo" id="etapa-ramo" placeholder="Preenchido automaticamente"><span class="field-hint">Preenchido ao escolher a etapa de origem. Pode personalizar (ex.: "Recurso").</span></label>
            <label class="full">Objeto<input type="text" name="objeto" data-sugestoes="objeto" autocomplete="off" placeholder="Digite ou escolha um objeto já usado em etapas deste tipo"></label>
            <label class="full">Observação<textarea name="observacao" rows="3" data-sugestoes="observacao" placeholder="Digite ou escolha uma observação já usada em etapas deste tipo"></textarea></label>
            ${typeof sancBlocoHtml === 'function' ? sancBlocoHtml() : ''}
            ${typeof certBlocoHtml === 'function' ? certBlocoHtml() : ''}
            ${typeof arrBlocoHtml === 'function' ? arrBlocoHtml() : ''}
            <label class="full">Anexos<input type="file" name="anexo_pdf" multiple><span class="field-hint">Pode selecionar vários documentos — eles viram um único .zip para download.</span></label>
          </div>
          <div class="modal-feedback" id="feedback-nova-etapa"></div>
          <div class="modal-actions"><button type="button" class="btn ghost" data-close-modal="etapa">Cancelar</button><button type="submit" class="btn">Salvar</button></div>
        </form>
      </div>
    </div>

    <div class="modal-backdrop" id="modal-editar-caso" hidden>
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="titulo-editar-caso">
        <div class="modal-head">
          <div><p class="eyebrow">Fluxograma</p><h3 id="titulo-editar-caso">Editar caso</h3></div>
          <button type="button" class="icon-btn" data-close-modal="editar-caso" aria-label="Fechar">×</button>
        </div>
        <form id="form-editar-caso" class="modal-form">
          <input type="hidden" name="id">
          <div class="form-grid">
            <label>Número do caso<input type="number" name="numero_caso" min="1" required></label>
            <label>Origem<input type="text" name="origem" list="lista-origens-casos" autocomplete="off"></label>
            <label>Período<input type="text" name="periodo" required placeholder="Ex.: Monitoramento 2026"></label>
            <label>Clube<input type="text" name="clube" required list="lista-clubes-casos" autocomplete="off"></label>
            <label id="editar-caso-denunciante-wrap" hidden>Denunciante<input type="text" name="denunciante" list="lista-clubes-casos" autocomplete="off" placeholder="Clube denunciante"><span class="field-hint">Preencha quando a origem do caso for Denúncia.</span></label>
            <label>Série<select name="serie"><option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option><option value="Outra">Outra</option></select></label>
            <label>Status do caso<select name="status_caso" required><option value="Em andamento">Em andamento</option><option value="Julgado">Julgado</option><option value="Em fase de recurso">Em fase de recurso</option><option value="Finalizado">Finalizado</option></select></label>
            <label class="full">Observação<textarea name="observacao" rows="3" placeholder="Observação geral do caso"></textarea></label>
          </div>
          <div class="modal-feedback" id="feedback-editar-caso"></div>
          <div class="modal-actions"><button type="button" class="btn ghost" data-close-modal="editar-caso">Cancelar</button><button type="submit" class="btn">Salvar</button></div>
        </form>
      </div>
    </div>

    <div class="modal-backdrop" id="modal-editar-etapa" hidden>
      <div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="titulo-editar-etapa">
        <div class="modal-head">
          <div><p class="eyebrow">Fluxograma</p><h3 id="titulo-editar-etapa">Editar etapa</h3></div>
          <button type="button" class="icon-btn" data-close-modal="editar-etapa" aria-label="Fechar">×</button>
        </div>
        <form id="form-editar-etapa" class="modal-form">
          <input type="hidden" name="id">
          <div class="form-grid two">
            <label>Caso vinculado<select name="caso_id" id="editar-etapa-caso-id" required><option value="">Carregando casos...</option></select></label>
            <label>Nome da etapa<input type="text" name="nome_etapa" required list="lista-etapas-padrao" autocomplete="off"><span class="field-hint">Use os nomes padronizados (Auto de Infração/Acórdão - PSS ou PSO) para alimentar o painel de Sanções, ou digite um nome livre.</span></label>
            <label>Ordem<input type="number" name="ordem" min="1" required></label>
            <label>ID da etapa<input type="text" name="id_etapa"><span class="field-hint id-aviso" id="editar-etapa-id-aviso" hidden></span></label>
            <label>Início do prazo<input type="date" name="data_etapa"><span class="field-hint">Dia em que o prazo começa a contar.</span></label>
            <label>Prazo final<input type="date" name="prazo" data-prazo-base="data_etapa"></label>
            <label>Status da etapa<select name="status_etapa" required><option value="Pendente ANRESF">Pendente ANRESF</option><option value="Pendente Clube">Pendente Clube</option><option value="Aguardando etapa anterior">Aguardando etapa anterior</option><option value="Finalizado">Finalizado</option></select></label>
            <label>Data de envio<input type="date" name="data_envio"><span class="field-hint" data-envio-dica>Dia em que a etapa foi de fato enviada. Fica em branco até o envio.</span><span class="field-hint pet-aviso" data-envio-aviso hidden></span></label>
            <label id="editar-etapa-responsavel-wrap" class="field-under-status">Responsável<input type="text" name="responsavel" placeholder="Informe o responsável pela etapa" list="lista-responsaveis"><span class="field-hint">Fica registrado no histórico do caso. Etapas Pendente ANRESF com responsável também aparecem em Prazos críticos.</span></label>
            <label id="editar-etapa-turma-wrap" hidden>Turma de julgamento<input type="text" name="turma" placeholder="Ex.: Turma 01"><span class="field-hint">Informe a Turma responsável pela decisão do acórdão.</span></label>
            <label>Ramifica a partir da etapa<select name="ramo_origem_id" id="editar-etapa-ramo-origem"><option value="">Nenhuma (fluxo principal)</option></select><span class="field-hint">Escolha uma etapa para criar um fluxo paralelo (ramificação) a partir dela.</span></label>
            <label>Nome da ramificação<input type="text" name="ramo" id="editar-etapa-ramo" placeholder="Preenchido automaticamente"><span class="field-hint">Preenchido ao escolher a etapa de origem. Pode personalizar (ex.: "Recurso").</span></label>
            <label class="full">Objeto<input type="text" name="objeto" data-sugestoes="objeto" autocomplete="off" placeholder="Digite ou escolha um objeto já usado em etapas deste tipo"></label>
            <label class="full">Observação<textarea name="observacao" rows="3" data-sugestoes="observacao" placeholder="Digite ou escolha uma observação já usada em etapas deste tipo"></textarea></label>
            ${typeof sancBlocoHtml === 'function' ? sancBlocoHtml() : ''}
            ${typeof certBlocoHtml === 'function' ? certBlocoHtml() : ''}
            ${typeof arrBlocoHtml === 'function' ? arrBlocoHtml() : ''}
            <label class="full">Anexos<input type="file" name="anexo_pdf" multiple><span class="field-hint">Pode selecionar vários documentos — eles viram um único .zip para download.</span><span class="field-hint" id="editar-etapa-anexo-atual"></span></label>
          </div>
          <div class="modal-feedback" id="feedback-editar-etapa"></div>
          <div class="modal-actions"><button type="button" class="btn ghost" data-close-modal="editar-etapa">Cancelar</button><button type="submit" class="btn">Salvar</button></div>
        </form>
      </div>
    </div>

    ${typeof sancoesCasoModalHtml === 'function' ? sancoesCasoModalHtml() : ''}

    ${renderDatalistOrigens('lista-origens-casos')}
    ${renderDatalistClubes('lista-clubes-casos')}
  `;
}


// Lista suspensa "Origem": a salva em Administração › Listas suspensas, na
// ordem salva; sem ela, a base automática (as padrão e as já usadas).
function origensDisponiveisFluxograma() {
  const base = origensBaseFluxograma();
  return typeof listaItens === 'function' ? listaItens('origens', base) : base;
}

function origensBaseFluxograma() {
  const origens = ['Denúncia', 'Solvência', 'Monitoramento', 'DF', 'Evento de Insolvência', 'Omissão'];
  (Array.isArray(dadosFluxograma) ? dadosFluxograma : []).forEach((row) => {
    if (row.origem) origens.push(row.origem);
  });
  (Array.isArray(casosDisponiveis) ? casosDisponiveis : []).forEach((caso) => {
    if (caso.origem) origens.push(caso.origem);
  });
  return Array.from(new Set(origens.map((origem) => String(origem).trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function renderDatalistOrigens(id) {
  return `<datalist id="${esc(id)}">${origensDisponiveisFluxograma().map((origem) => `<option value="${esc(origem)}"></option>`).join('')}</datalist>`;
}

function atualizarDatalistOrigensNovoCaso() {
  const datalist = document.querySelector('#lista-origens-casos');
  if (!datalist) return;
  datalist.innerHTML = origensDisponiveisFluxograma().map((origem) => `<option value="${esc(origem)}"></option>`).join('');
}

function clubesDisponiveisFluxograma() {
  const clubes = [];
  (Array.isArray(dadosFluxograma) ? dadosFluxograma : []).forEach((row) => {
    if (row.clube) clubes.push(row.clube);
  });
  (Array.isArray(casosDisponiveis) ? casosDisponiveis : []).forEach((caso) => {
    if (caso.clube) clubes.push(caso.clube);
  });
  return Array.from(new Set(clubes.map((clube) => String(clube).trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function renderDatalistClubes(id) {
  return `<datalist id="${esc(id)}">${clubesDisponiveisFluxograma().map((clube) => `<option value="${esc(clube)}"></option>`).join('')}</datalist>`;
}

function atualizarDatalistClubesNovoCaso() {
  const datalist = document.querySelector('#lista-clubes-casos');
  if (!datalist) return;
  datalist.innerHTML = clubesDisponiveisFluxograma().map((clube) => `<option value="${esc(clube)}"></option>`).join('');
}

function proximoNumeroCasoDisponivel() {
  const numeros = [];
  (Array.isArray(casosDisponiveis) ? casosDisponiveis : []).forEach((caso) => {
    const numero = Number(caso.numero_caso || caso.casoRaiz || caso.caso_raiz);
    if (Number.isFinite(numero)) numeros.push(numero);
  });
  (Array.isArray(dadosFluxograma) ? dadosFluxograma : []).forEach((row) => {
    const numero = Number(row.numero_caso || row.casoRaiz || numeroCaso(row));
    if (Number.isFinite(numero)) numeros.push(numero);
  });
  if (numeros.length === 0) return '';
  return String(Math.max(...numeros) + 1);
}

function casoEhDenuncia(origem) {
  return textoNormalizadoFluxo(origem) === 'denuncia';
}

function atualizarCampoDenuncianteCaso(formId, wrapId) {
  const form = document.querySelector(formId);
  const wrap = document.querySelector(wrapId);
  if (!form || !wrap) return;
  const mostrar = casoEhDenuncia(form.origem.value);
  wrap.hidden = !mostrar;
  if (!mostrar && form.denunciante) form.denunciante.value = '';
}

function atualizarCampoDenuncianteNovoCaso() {
  atualizarCampoDenuncianteCaso('#form-novo-caso', '#novo-caso-denunciante-wrap');
}

function atualizarCampoDenuncianteEditarCaso() {
  atualizarCampoDenuncianteCaso('#form-editar-caso', '#editar-caso-denunciante-wrap');
}

async function prepararFormularioNovoCaso() {
  const form = document.querySelector('#form-novo-caso');
  if (!form) return;

  try {
    await carregarCasosParaSelectEtapa();
  } catch (erro) {
    console.warn('Não foi possível carregar casos para sugerir o número do novo caso.', erro);
  }

  atualizarDatalistOrigensNovoCaso();
  atualizarDatalistClubesNovoCaso();
  form.numero_caso.value = proximoNumeroCasoDisponivel();
  atualizarCampoDenuncianteNovoCaso();
}

function mostrarFeedbackModal(id, tipo, texto) {
  const el = document.querySelector(id);
  if (!el) return;
  el.className = `modal-feedback ${tipo}`;
  el.textContent = texto || '';
}

// acao (opcional): { rotulo, aoClicar } vira um botão na mensagem — usado
// pelo "Desfazer" das ações rápidas. A mensagem some sozinha em alguns
// segundos (mais tempo quando tem ação, para dar chance de clicar).
function mostrarMensagemFluxograma(tipo, texto, acao) {
  const el = document.querySelector('#flux-message');
  if (!el) return;
  const marca = String(Date.now()) + Math.random();
  el.className = `flux-message ${tipo}`;
  el.dataset.marca = marca;
  el.textContent = texto;
  if (texto && acao?.rotulo && typeof acao.aoClicar === 'function') {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'flux-message-acao';
    botao.textContent = acao.rotulo;
    botao.addEventListener('click', () => { el.textContent = ''; el.className = 'flux-message'; acao.aoClicar(); });
    el.appendChild(botao);
  }
  if (texto) setTimeout(() => {
    if (el.dataset.marca === marca) { el.textContent = ''; el.className = 'flux-message'; }
  }, acao ? 9000 : 5000);
}

async function abrirModalNovoCaso() {
  const modal = document.querySelector('#modal-novo-caso');
  modal?.removeAttribute('hidden');
  mostrarFeedbackModal('#feedback-novo-caso', '', '');
  await prepararFormularioNovoCaso();
  document.querySelector('#form-novo-caso input[name="numero_caso"]')?.focus();
}

function fecharModalNovoCaso() {
  document.querySelector('#modal-novo-caso')?.setAttribute('hidden', '');
  document.querySelector('#form-novo-caso')?.reset();
  mostrarFeedbackModal('#feedback-novo-caso', '', '');
  setTimeout(renderizarSePendente, 0); // depois do modal sumir da tela
}

function casoRaizSelecionadoEmForm(selectId) {
  const select = document.querySelector(selectId);
  return select?.selectedOptions[0]?.dataset.casoRaiz || casoSelecionado;
}

async function abrirModalNovaEtapa(prefill) {
  const modal = document.querySelector('#modal-nova-etapa');
  modal?.removeAttribute('hidden');
  mostrarFeedbackModal('#feedback-nova-etapa', '', '');
  await carregarCasosParaSelectEtapa();

  const selectCaso = document.querySelector('#etapa-caso-id');
  if (prefill?.casoId && selectCaso) selectCaso.value = String(prefill.casoId);

  popularSelectOrigemRamo('#etapa-ramo-origem', casoRaizSelecionadoEmForm('#etapa-caso-id'));

  const selectOrigem = document.querySelector('#etapa-ramo-origem');
  const inputRamo = document.querySelector('#etapa-ramo');
  if (prefill?.ramoOrigemId && selectOrigem) selectOrigem.value = String(prefill.ramoOrigemId);
  if (prefill?.ramoSugerido && inputRamo) inputRamo.value = prefill.ramoSugerido;

  preencherSugestaoOrdemEtapa();
  const campoStatus = document.querySelector('#form-nova-etapa select[name="status_etapa"]');
  if (campoStatus) campoStatus.value = 'Aguardando etapa anterior';
  atualizarCampoTurma('#form-nova-etapa', '#etapa-turma-wrap');
  atualizarCampoResponsavelEtapa('#form-nova-etapa', '#etapa-responsavel-wrap');
  limparBlocoSancao(document.querySelector('#form-nova-etapa'));
  if (typeof atualizarBlocoArrecadacao === 'function') atualizarBlocoArrecadacao(document.querySelector('#form-nova-etapa'), document.querySelector('#form-nova-etapa')?.nome_etapa?.value || '', null, false);
  if (typeof atualizarListasEtapa === 'function') atualizarListasEtapa();
  prepararCampoEnvio(document.querySelector('#form-nova-etapa'), '');
  // O início do prazo começa em hoje (o caso mais comum); dá para trocar.
  const campoData = document.querySelector('#form-nova-etapa input[name="data_etapa"]');
  if (campoData && !campoData.value && typeof hojeIso === 'function') campoData.value = hojeIso();
  document.querySelector('#etapa-caso-id')?.focus();
}

function proximoRamoSugerido(casoRaiz) {
  const ramosExistentes = new Set(
    dadosFluxograma
      .filter((row) => numeroCaso(row) === casoRaiz && row.ramo)
      .map((row) => row.ramo)
  );
  let contador = 2;
  while (ramosExistentes.has(String(contador))) contador += 1;
  return String(contador);
}

async function abrirModalNovaEtapaRamificacao(row) {
  const casoRaiz = numeroCaso(row);
  await abrirModalNovaEtapa({
    casoId: row.caso_banco_id,
    ramoOrigemId: row.etapa_banco_id,
    ramoSugerido: proximoRamoSugerido(casoRaiz),
  });
}

function fecharModalNovaEtapa() {
  document.querySelector('#modal-nova-etapa')?.setAttribute('hidden', '');
  document.querySelector('#form-nova-etapa')?.reset();
  mostrarFeedbackModal('#feedback-nova-etapa', '', '');
  setTimeout(renderizarSePendente, 0); // depois do modal sumir da tela
}

function labelCaso(caso) {
  const numero = caso.numero_caso || caso.casoRaiz || caso.caso_raiz || caso.id;
  const partes = [`Caso ${valor(numero, '')}`];
  if (caso.clube) partes.push(parteCasoFluxograma(caso));
  if (caso.origem) partes.push(caso.origem);
  if (caso.periodo) partes.push(caso.periodo);
  const labelMontado = partes.filter(Boolean).join(' · ');
  return labelMontado || caso.label || caso.nome || caso.caso || caso.numero_caso_label || 'Caso';
}

function casoRaizDoCaso(caso) {
  return String(caso.casoRaiz || caso.caso_raiz || caso.numero_caso || caso.id || '');
}

async function carregarCasosParaSelectEtapa() {
  const select = document.querySelector('#etapa-caso-id');
  if (!select) return;

  try {
    const resposta = await fetch('/api/casos');
    if (!resposta.ok) throw new Error('Falha ao carregar casos.');
    const dados = await resposta.json();
    casosDisponiveis = Array.isArray(dados) ? dados : [];

    if (casosDisponiveis.length === 0) {
      select.innerHTML = '<option value="">Nenhum caso disponível</option>';
      return;
    }

    select.innerHTML = casosDisponiveis.map((caso) => `
      <option value="${esc(caso.id)}" data-caso-raiz="${esc(casoRaizDoCaso(caso))}">${esc(labelCaso(caso))}</option>
    `).join('');

    const casoAtual = casosDisponiveis.find((caso) => casoRaizDoCaso(caso) === casoSelecionado);
    if (casoAtual?.id) select.value = String(casoAtual.id);
  } catch (erro) {
    select.innerHTML = '<option value="">Erro ao carregar casos</option>';
    mostrarFeedbackModal('#feedback-nova-etapa', 'erro', erro.message);
  }
}

function preencherSugestaoOrdemEtapa() {
  const select = document.querySelector('#etapa-caso-id');
  const inputOrdem = document.querySelector('#etapa-ordem');
  const inputRamo = document.querySelector('#etapa-ramo');
  if (!select || !inputOrdem) return;

  const option = select.selectedOptions[0];
  const casoRaiz = option?.dataset.casoRaiz || casoSelecionado;
  const ramo = inputRamo?.value.trim();
  const laneAlvo = ramo ? `${casoRaiz}.${ramo}` : casoRaiz;
  const etapasDaLane = dadosFluxograma.filter((row) => numeroCaso(row) === casoRaiz && casoDaEtapa(row) === laneAlvo);
  const ultimaOrdem = etapasDaLane.reduce((max, row) => Math.max(max, ordemNumero(row)), 0);
  inputOrdem.value = String(ultimaOrdem + 1);
}

function idEtapaFmt(n) { return `${String(n).padStart(3, '0')}/${new Date().getFullYear()}`; }

// Números de ID já usados por um TIPO-base de etapa, no ano corrente.
function idsUsadosEtapa(nomeEtapa) {
  const base = typeof tipoBaseEtapa === 'function' ? tipoBaseEtapa(nomeEtapa) : String(nomeEtapa || '').trim().toLowerCase();
  const usados = new Set();
  if (!base) return usados;
  const ano = new Date().getFullYear();
  (Array.isArray(dadosFluxograma) ? dadosFluxograma : []).forEach((row) => {
    const baseRow = typeof tipoBaseEtapa === 'function' ? tipoBaseEtapa(row.etapa) : String(row.etapa || '').trim().toLowerCase();
    if (baseRow !== base || row.semId || !row.id) return;
    // A complementar ("021-A/2026") também ocupa o número da sua origem.
    const p = idEtapaLer(row.id);
    if (p && p.ano === ano) usados.add(p.numero);
  });
  return usados;
}

// O ID digitado já pertence a outra etapa do mesmo tipo? Se sim, devolve essa
// etapa e o ID que uma etapa COMPLEMENTAR dela deve usar ("021-A/2026", ou a
// próxima letra livre). `ignorarEtapaId` é a própria etapa, na edição.
function complementarSugerida(nomeEtapa, idDigitado, ignorarEtapaId = null) {
  const p = idEtapaLer(idDigitado);
  const base = typeof tipoBaseEtapa === 'function' ? tipoBaseEtapa(nomeEtapa) : String(nomeEtapa || '').trim().toLowerCase();
  if (!p || !base) return null;
  const doTipo = (Array.isArray(dadosFluxograma) ? dadosFluxograma : []).filter((row) => {
    if (row.semId || !row.id || (ignorarEtapaId !== null && String(row.etapa_banco_id) === String(ignorarEtapaId))) return false;
    const baseRow = typeof tipoBaseEtapa === 'function' ? tipoBaseEtapa(row.etapa) : String(row.etapa || '').trim().toLowerCase();
    if (baseRow !== base) return false;
    const q = idEtapaLer(row.id);
    return q && q.numero === p.numero && q.ano === p.ano;
  });
  const repetida = doTipo.find((row) => idEtapaLer(row.id).sufixo === p.sufixo);
  if (!repetida) return null;
  const letra = idEtapaProximoSufixo(doTipo.map((row) => idEtapaLer(row.id).sufixo));
  return { existente: repetida, idSugerido: letra ? idEtapaMontar(p.numero, letra, p.ano) : '' };
}

// Aviso logo abaixo do campo de ID: se o ID já está em uso naquele tipo de
// etapa, oferece o ID de etapa complementar com um clique.
function atualizarAvisoIdEtapa(seletorForm, seletorAviso, ignorarEtapaId = null) {
  const form = document.querySelector(seletorForm);
  const aviso = document.querySelector(seletorAviso);
  if (!form || !aviso) return;
  const s = complementarSugerida(form.nome_etapa?.value, form.id_etapa?.value, ignorarEtapaId);
  if (!s) { aviso.hidden = true; aviso.innerHTML = ''; return; }
  const caso = typeof numeroCaso === 'function' ? numeroCaso(s.existente) : (s.existente.casoRaiz || '');
  aviso.hidden = false;
  aviso.innerHTML = `Este ID já é de “${esc(s.existente.etapa)}” no caso ${esc(caso)}${s.existente.clube ? ` (${esc(s.existente.clube)})` : ''}.${s.idSugerido ? ` Se esta for uma etapa complementar, use <button type="button" class="id-complementar" data-id-complementar="${esc(s.idSugerido)}">${esc(s.idSugerido)}</button>` : ''}`;
}

// IDs VAGOS do tipo (no ano): todas as lacunas entre 1 e o maior usado, MAIS o
// número logo acima do maior. Ex.: usados {2,6,9} -> [1,3,4,5,7,8,10].
// Sem usados -> [1]. Limitado a ~40 opções para a lista não ficar enorme.
function idsVagosEtapa(nomeEtapa) {
  const base = typeof tipoBaseEtapa === 'function' ? tipoBaseEtapa(nomeEtapa) : String(nomeEtapa || '').trim().toLowerCase();
  if (!base) return [];
  const usados = idsUsadosEtapa(nomeEtapa);
  const maior = usados.size ? Math.max(...usados) : 0;
  const vagos = [];
  for (let n = 1; n <= maior; n += 1) if (!usados.has(n)) vagos.push(n);
  vagos.push(maior + 1);
  return vagos.length > 40 ? [...vagos.slice(0, 39), vagos[vagos.length - 1]] : vagos;
}

// Próximo ID sugerido = o MENOR número vago do tipo (formato NNN/AAAA).
function proximoIdEtapa(nomeEtapa) {
  const vagos = idsVagosEtapa(nomeEtapa);
  return vagos.length ? idEtapaFmt(vagos[0]) : '';
}

// Preenche o ID sugerido (menor vago) e a lista suspensa de IDs vagos no
// formulário de nova etapa. Não sobrescreve um ID que o usuário tenha digitado.
function preencherSugestaoIdEtapa() {
  const form = document.querySelector('#form-nova-etapa');
  const inputId = form?.id_etapa;
  const nome = form?.nome_etapa?.value;
  if (!inputId || !nome) return;
  const dl = document.querySelector('#lista-ids-vagos');
  if (dl) dl.innerHTML = idsVagosEtapa(nome).map((n) => `<option value="${esc(idEtapaFmt(n))}"></option>`).join('');
  if (inputId.value.trim() && inputId.dataset.sugerido !== '1') return;
  const sugestao = proximoIdEtapa(nome);
  inputId.value = sugestao;
  inputId.dataset.sugerido = sugestao ? '1' : '';
  atualizarAvisoIdEtapa('#form-nova-etapa', '#etapa-id-aviso');
}

// Etapas decididas por uma turma (têm o campo "Turma de julgamento"): acórdão,
// Pedido de Reconsideração e Plenário.
function etapaEhAcordao(nomeEtapa) {
  const n = normStatus(nomeEtapa);
  return n.includes('acordao') || n.includes('reconsidera') || n.includes('plenario');
}

function atualizarCampoTurma(formId, wrapId) {
  const form = document.querySelector(formId);
  const wrap = document.querySelector(wrapId);
  if (!form || !wrap) return;

  const mostrar = etapaEhAcordao(form.nome_etapa.value);
  wrap.hidden = !mostrar;
  if (!mostrar) form.turma.value = '';
}

function atualizarCampoResponsavelEtapa(formId, wrapId) {
  // O campo Responsável fica SEMPRE visível (independe do status), para não se
  // perder o rastro do responsável pela etapa. O valor nunca é apagado aqui.
  const wrap = document.querySelector(wrapId);
  if (wrap) wrap.hidden = false;
}

function autoPreencherRamo(inputRamoId, selectOrigemId, casoRaizGetter) {
  const inputRamo = document.querySelector(inputRamoId);
  const selectOrigem = document.querySelector(selectOrigemId);
  if (!inputRamo || !selectOrigem) return;

  if (selectOrigem.value && !inputRamo.value.trim()) {
    inputRamo.value = proximoRamoSugerido(casoRaizGetter());
    if (inputRamoId === '#etapa-ramo') preencherSugestaoOrdemEtapa();
  }
}

function popularSelectOrigemRamo(selectId, casoRaiz, etapaIdParaExcluir) {
  const select = document.querySelector(selectId);
  if (!select) return;

  const etapasDoCaso = dadosFluxograma
    .filter((row) => numeroCaso(row) === casoRaiz && String(row.etapa_banco_id) !== String(etapaIdParaExcluir || ''))
    .sort(stageSort);

  const valorAtual = select.value;
  select.innerHTML = `
    <option value="">Nenhuma (fluxo principal)</option>
    ${etapasDoCaso.map((row) => `<option value="${esc(row.etapa_banco_id)}">${esc(casoDaEtapa(row))} · ${esc(valor(row.etapa))}</option>`).join('')}
  `;
  select.value = valorAtual;
}

// Decisão de Indeferimento finalizada encerra o caso: além de os painéis
// tratarem assim, o status do caso é gravado como Finalizado no banco. Devolve
// true quando gravou (o Fluxograma é recarregado em seguida pelo chamador).
async function finalizarCasoSeIndeferido(casoId, nomeEtapa, statusEtapa) {
  if (typeof ehIndeferimento !== 'function' || !ehIndeferimento(nomeEtapa) || !isFinalizada({ statusEtapa })) return false;
  const caso = (Array.isArray(casosDisponiveis) ? casosDisponiveis : []).find((c) => String(c.id) === String(casoId));
  if (caso && normStatus(caso.status_caso || caso.statusCaso).includes('finalizado')) return false;
  try {
    const resposta = await fetch('/api/casos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'editar', id: Number(casoId), status_caso: 'Finalizado' }) });
    if (!resposta.ok) return false;
    if (caso) caso.status_caso = 'Finalizado';
    await recarregarFluxograma(casoSelecionado);
    return true;
  } catch (erro) {
    console.warn('Não foi possível finalizar o caso após o indeferimento.', erro);
    return false;
  }
}

// A API grava a sanção por categoria na coluna sancao_detalhe. Se a coluna
// ainda não existir no Supabase, ela salva o resto e avisa por este cabeçalho.
function avisoSancaoDetalheIgnorado(resposta, sancao) {
  const avisos = [];
  if (sancao?.detalhe && resposta?.headers?.get?.('X-Sancao-Detalhe') === 'ignorado') {
    avisos.push('Etapa salva, mas a sanção por categoria não foi gravada: falta criar a coluna sancao_detalhe no Supabase. O resumo da sanção foi salvo.');
  }
  // Mesmo aviso para a arrecadação (coluna arrecadacao).
  if (resposta?.headers?.get?.('X-Arrecadacao') === 'ignorada') {
    avisos.push('Etapa salva, mas a arrecadação não foi gravada: falta criar a coluna arrecadacao na tabela etapas do Supabase.');
  }
  if (resposta?.headers?.get?.('X-Data-Envio') === 'ignorada') {
    avisos.push('Etapa salva, mas a data de envio não foi gravada: falta criar a coluna data_envio na tabela etapas do Supabase.');
  }
  if (resposta?.headers?.get?.('X-Sancao-Prazos') === 'ignorado') {
    avisos.push('Etapa salva, mas o "Regularizar até" não foi gravado: falta criar a coluna sancao_prazos na tabela etapas do Supabase.');
  }
  if (resposta?.headers?.get?.('X-Sancao-Status') === 'ignorado') {
    avisos.push('Etapa salva, mas o status da sanção não foi gravado: falta criar a coluna sancao_status na tabela etapas do Supabase.');
  }
  if (resposta?.headers?.get?.('X-Certificacao-Categorias') === 'ignorado') {
    avisos.push('Etapa salva, mas as categorias da certificação não foram gravadas: falta criar a coluna certificacao_categorias na tabela etapas do Supabase.');
  }
  return avisos.join(' ');
}

// ---- Data de envio nos formulários de etapa ----
// O campo começa com o valor salvo. Ao marcar a etapa como Finalizado sem
// envio informado, ele recebe a data de hoje (dá para trocar); se o status
// voltar atrás, a data posta automaticamente é retirada.
const ENVIO_DICA_PADRAO = 'Dia em que a etapa foi de fato enviada. Fica em branco até o envio.';
function prepararCampoEnvio(form, valorIso) {
  if (!form?.data_envio) return;
  form.data_envio.value = valorIso || '';
  delete form.data_envio.dataset.automatica;
  const dica = form.querySelector('[data-envio-dica]');
  if (dica) dica.textContent = ENVIO_DICA_PADRAO;
  atualizarAvisoEnvio(form);
}

function atualizarAvisoEnvio(form) {
  const aviso = form?.querySelector('[data-envio-aviso]');
  if (!aviso || typeof petAvisoDatas !== 'function') return;
  const texto = petAvisoDatas(form.data_etapa.value, form.prazo.value, form.data_envio.value);
  aviso.textContent = texto;
  aviso.hidden = !texto;
}

function ligarCampoEnvio(form) {
  if (!form?.data_envio || form.dataset.envioLigado) return;
  form.dataset.envioLigado = '1';
  form.status_etapa.addEventListener('change', () => {
    const campo = form.data_envio;
    const dica = form.querySelector('[data-envio-dica]');
    const finalizando = normStatus(form.status_etapa.value) === 'finalizado';
    if (finalizando && !campo.value) {
      campo.value = hojeIso();
      campo.dataset.automatica = campo.value;
      if (dica) dica.textContent = 'Preenchida com a data de hoje. Ajuste se o envio foi em outro dia.';
    } else if (!finalizando && campo.dataset.automatica && campo.dataset.automatica === campo.value) {
      campo.value = '';
      delete campo.dataset.automatica;
      if (dica) dica.textContent = ENVIO_DICA_PADRAO;
    }
    atualizarAvisoEnvio(form);
  });
  ['data_etapa', 'prazo', 'data_envio'].forEach((nome) => ['input', 'change'].forEach((tipo) => form[nome].addEventListener(tipo, () => atualizarAvisoEnvio(form))));
}

async function tratarRespostaApi(resposta, mensagemPadrao) {
  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    const detalheSupabase = dados?.detalhe;
    const mensagem = (typeof detalheSupabase === 'string' && detalheSupabase)
      || detalheSupabase?.message
      || detalheSupabase?.hint
      || (typeof dados?.erro === 'string' && dados.erro)
      || mensagemPadrao;
    throw new Error(mensagem);
  }
  return dados;
}

async function recarregarFluxograma(casoParaSelecionar) {
  // Se o usuário navegar para outro caso durante o recarregamento, não o
  // trazemos de volta à força: só aplicamos a seleção se ele continuar no
  // mesmo caso em que estava quando o recarregamento começou.
  const selecaoNoInicio = casoSelecionado;
  const casosPromessa = carregarListaCasosFluxograma();
  try {
    const resposta = await fetch('/api/etapas');
    if (!resposta.ok) throw new Error('Falha ao recarregar Fluxograma.');
    lerColunasAusentes(resposta);
    const dados = await resposta.json();
    DATA = Array.isArray(dados) ? dados : [];
    dadosFluxograma = DATA;
    if (casoParaSelecionar && casoSelecionado === selecaoNoInicio) casoSelecionado = String(casoParaSelecionar);
  } catch (erro) {
    console.warn('Não foi possível recarregar o Fluxograma.', erro);
    if (!Array.isArray(dadosFluxograma)) dadosFluxograma = [];
  }
  await casosPromessa;

  renderizarFluxograma();
}

async function salvarNovoCaso(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const numero = Number(form.numero_caso.value);
  const clube = form.clube.value.trim();
  const status = form.status_caso.value;
  const periodo = form.periodo.value.trim();
  const origem = form.origem.value.trim();
  const denunciante = casoEhDenuncia(origem) ? form.denunciante.value.trim() : '';
  const observacao = form.observacao.value.trim();

  if (!numero || !Number.isFinite(numero)) return mostrarFeedbackModal('#feedback-novo-caso', 'erro', 'Número do caso é obrigatório e deve ser numérico.');
  if (!clube) return mostrarFeedbackModal('#feedback-novo-caso', 'erro', 'Clube é obrigatório.');
  if (!periodo) return mostrarFeedbackModal('#feedback-novo-caso', 'erro', 'Período é obrigatório.');
  if (casoEhDenuncia(origem) && !denunciante) return mostrarFeedbackModal('#feedback-novo-caso', 'erro', 'Denunciante é obrigatório para casos de Denúncia.');
  if (!status) return mostrarFeedbackModal('#feedback-novo-caso', 'erro', 'Status do caso é obrigatório.');

  try {
    const payload = {
      acao: 'criar',
      numero_caso: numero,
      origem,
      clube,
      periodo,
      serie: form.serie.value,
      status_caso: status,
      observacao,
    };
    if (casoEhDenuncia(origem)) payload.denunciante = denunciante;

    const resposta = await fetch('/api/casos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const dados = await tratarRespostaApi(resposta, 'Erro ao criar caso.');
    const criado = Array.isArray(dados) ? dados[0] : dados;
    fecharModalNovoCaso();
    await carregarCasosParaSelectEtapa();
    await recarregarFluxograma(criado?.numero_caso || numero);
    mostrarMensagemFluxograma('sucesso', 'Caso criado com sucesso.');
  } catch (erro) {
    mostrarFeedbackModal('#feedback-novo-caso', 'erro', erro.message);
  }
}

async function enviarAnexoEtapa(inputArquivo) {
  const prep = await prepararArquivoAnexo(inputArquivo?.files || [], 'documentos-etapa');
  if (!prep) return null;
  return enviarArquivoParaStorage(prep);
}

async function salvarNovaEtapa(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const casoAntes = casoSelecionado; // onde o usuário estava ao salvar
  const casoId = Number(form.caso_id.value);
  const ordem = Number(form.ordem.value);
  const nomeEtapa = form.nome_etapa.value.trim();
  const statusEtapa = form.status_etapa.value;

  if (!casoId || !Number.isFinite(casoId)) return mostrarFeedbackModal('#feedback-nova-etapa', 'erro', 'Caso vinculado é obrigatório.');
  if (!nomeEtapa) return mostrarFeedbackModal('#feedback-nova-etapa', 'erro', 'Nome da etapa é obrigatório.');
  if (!ordem || !Number.isFinite(ordem)) return mostrarFeedbackModal('#feedback-nova-etapa', 'erro', 'Ordem é obrigatória e deve ser numérica.');
  if (!statusEtapa) return mostrarFeedbackModal('#feedback-nova-etapa', 'erro', 'Status da etapa é obrigatório.');
  const erroArrecadacaoNova = typeof arrErroDoBloco === 'function' ? arrErroDoBloco(form) : '';
  if (erroArrecadacaoNova) return mostrarFeedbackModal('#feedback-nova-etapa', 'erro', erroArrecadacaoNova);

  try {
    const qtdAnexos = form.anexo_pdf?.files?.length || 0;
    if (qtdAnexos > 0) mostrarFeedbackModal('#feedback-nova-etapa', '', `Enviando ${plural(qtdAnexos, 'anexo', 'anexos')}…`);
    const urlAnexo = await enviarAnexoEtapa(form.anexo_pdf);
    const sancao = lerBlocoSancao(form);
    const certificacao = typeof lerBlocoCertificacao === 'function' ? lerBlocoCertificacao(form) : { visivel: false, categorias: null };

    const resposta = await fetch('/api/etapas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        acao: 'criar',
        caso_id: casoId,
        nome_etapa: nomeEtapa,
        ordem,
        objeto: form.objeto.value.trim(),
        id_etapa: idEtapaNormalizar(form.id_etapa.value) || null,
        data_etapa: form.data_etapa.value || null,
        prazo: form.prazo.value || null,
        data_envio: form.data_envio.value || null,
        observacao: form.observacao.value.trim(),
        // Sanção só em Auto de Infração / Acórdão / Decisão da Presidência.
        sancao: sancao.resumo || null,
        sancao_detalhe: sancao.detalhe,
        // "Regularizar até" por linha e categorias da Certificação.
        sancao_prazos: sancao.prazos,
        sancao_status: sancao.status,
        certificacao_categorias: certificacao.visivel ? certificacao.categorias : null,
        arrecadacao: typeof lerBlocoArrecadacao === 'function' ? lerBlocoArrecadacao(form) : null,
        turma: etapaEhAcordao(nomeEtapa) ? form.turma.value.trim() || null : null,
        responsavel: form.responsavel.value.trim() || null,
        doc: urlAnexo,
        ramo: form.ramo.value.trim(),
        ramo_origem_id: form.ramo_origem_id.value ? Number(form.ramo_origem_id.value) : null,
        status_etapa: statusEtapa,
      }),
    });
    await tratarRespostaApi(resposta, 'Erro ao criar etapa.');
    const avisoSancao = avisoSancaoDetalheIgnorado(resposta, sancao);
    const option = form.caso_id.selectedOptions[0];
    const casoRaiz = option?.dataset.casoRaiz || casoAntes;
    fecharModalNovaEtapa();
    await carregarCasosParaSelectEtapa();
    // Só volta para o caso editado se o usuário não navegou para outro durante
    // o salvamento; se navegou, mantém onde ele está (alvo = null).
    const alvo = (casoSelecionado === casoAntes) ? casoRaiz : null;
    await recarregarFluxograma(alvo);
    const encerrou = await finalizarCasoSeIndeferido(casoId, nomeEtapa, statusEtapa);
    mostrarMensagemFluxograma(avisoSancao ? 'erro' : 'sucesso', avisoSancao || (encerrou ? 'Etapa criada. Decisão de Indeferimento finalizada: o caso foi encerrado como arquivado.' : 'Etapa criada com sucesso.'));
  } catch (erro) {
    console.error('Erro ao criar etapa:', erro);
    mostrarFeedbackModal('#feedback-nova-etapa', 'erro', erro.message || 'Erro ao criar etapa.');
  }
}

function registroCasoSelecionado(rows = linhasDoCasoSelecionado()) {
  return rows.find((row) => row.caso_banco_id) || null;
}

function brToIsoDate(valorData) {
  if (!valorData) return '';
  const valorTexto = String(valorData).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(valorTexto)) return valorTexto;
  const partes = valorTexto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!partes) return '';
  const [, dia, mes, ano] = partes;
  return `${ano}-${mes}-${dia}`;
}

function isoToBrDate(valorData) {
  if (!valorData) return '';
  const valorTexto = String(valorData).trim();
  const partes = valorTexto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!partes) return '';
  const [, ano, mes, dia] = partes;
  return `${dia}/${mes}/${ano}`;
}

function normalizarSerie(serie) {
  const valorSerie = String(serie || '').trim();
  return ['A', 'B', 'C', 'D'].includes(valorSerie) ? valorSerie : 'Outra';
}

// Põe no formulário de edição os dados gravados do caso.
function preencherFormularioEditarCaso(form, registro) {
  form.id.value = registro.caso_banco_id;
  form.numero_caso.value = registro.numero_caso || registro.casoRaiz || '';
  form.origem.value = registro.origem || '';
  form.periodo.value = registro.periodo || '';
  form.clube.value = registro.clube || '';
  form.denunciante.value = registro.denunciante || '';
  form.serie.value = normalizarSerie(registro.serie);
  form.status_caso.value = registro.statusCaso || 'Em andamento';
  form.observacao.value = registro.observacaoCaso || '';
}

function abrirModalEditarCaso() {
  const rows = linhasDoCasoSelecionado();
  const registro = registroCasoSelecionado(rows);

  if (!registro) {
    mostrarMensagemFluxograma('erro', 'Este caso não possui identificador de banco para edição.');
    return;
  }

  casoEmEdicao = registro;
  const form = document.querySelector('#form-editar-caso');
  if (!form) return;

  preencherFormularioEditarCaso(form, registro);
  atualizarDatalistOrigensNovoCaso();
  atualizarDatalistClubesNovoCaso();
  atualizarCampoDenuncianteEditarCaso();
  mostrarFeedbackModal('#feedback-editar-caso', '', '');
  document.querySelector('#modal-editar-caso')?.removeAttribute('hidden');
  form.numero_caso.focus();
}

function fecharModalEditarCaso() {
  document.querySelector('#modal-editar-caso')?.setAttribute('hidden', '');
  document.querySelector('#form-editar-caso')?.reset();
  casoEmEdicao = null;
  mostrarFeedbackModal('#feedback-editar-caso', '', '');
  setTimeout(renderizarSePendente, 0); // depois do modal sumir da tela
}

async function duplicarCasoSelecionado() {
  const rows = linhasDoCasoSelecionado();
  const registro = registroCasoSelecionado(rows);
  if (!registro) {
    mostrarMensagemFluxograma('erro', 'Este caso não possui identificador de banco para duplicação.');
    return;
  }

  const numeroOriginal = registro.numero_caso || registro.casoRaiz || '';
  if (!window.confirm(`Duplicar o caso ${numeroOriginal} (${registro.clube || ''})?\n\nSerá criado um novo caso com as mesmas etapas, para começar do zero: sem sanções, sem datas, sem tarefas e sem anexos.`)) return;

  const botao = document.querySelector('#flux-duplicate-case');
  const textoOriginal = botao ? botao.textContent : '';
  if (botao) { botao.disabled = true; botao.textContent = 'Duplicando…'; }

  try {
    const resposta = await fetch('/api/casos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao: 'duplicar', id: Number(registro.caso_banco_id) }),
    });
    const dados = await tratarRespostaApi(resposta, 'Erro ao duplicar o caso.');

    await carregarCasosParaSelectEtapa();
    await recarregarFluxograma(dados?.numero_caso);
    mostrarMensagemFluxograma('sucesso', `Caso duplicado como nº ${dados?.numero_caso}, com ${plural(dados?.etapas || 0, 'etapa copiada', 'etapas copiadas')}. Sanções, datas e tarefas não foram copiadas.`);
  } catch (erro) {
    console.error('Erro ao duplicar caso:', erro);
    mostrarMensagemFluxograma('erro', erro.message || 'Erro ao duplicar o caso.');
  } finally {
    if (botao) { botao.disabled = false; botao.textContent = textoOriginal; }
  }
}

async function excluirCasoSelecionado() {
  const rows = linhasDoCasoSelecionado();
  const registro = registroCasoSelecionado(rows);
  if (!registro) {
    mostrarMensagemFluxograma('erro', 'Este caso não possui identificador de banco para exclusão.');
    return;
  }

  const numeroOriginal = registro.numero_caso || registro.casoRaiz || '';
  const qtdEtapas = rows.filter((row) => row.etapa_banco_id).length;
  if (!window.confirm(`Excluir o caso ${numeroOriginal} (${registro.clube || ''})?\n\nSerão apagadas ${plural(qtdEtapas, 'etapa', 'etapas')} e todas as suas tarefas. Esta ação não pode ser desfeita.`)) return;

  const botao = document.querySelector('#flux-delete-case');
  const textoOriginal = botao ? botao.textContent : '';
  if (botao) { botao.disabled = true; botao.textContent = 'Excluindo…'; }

  try {
    const resposta = await fetch('/api/casos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao: 'excluir', id: Number(registro.caso_banco_id) }),
    });
    await tratarRespostaApi(resposta, 'Erro ao excluir o caso.');

    casoSelecionado = '';
    await carregarCasosParaSelectEtapa();
    await recarregarFluxograma();
    mostrarMensagemFluxograma('sucesso', `Caso ${numeroOriginal} excluído.`);
  } catch (erro) {
    console.error('Erro ao excluir caso:', erro);
    mostrarMensagemFluxograma('erro', erro.message || 'Erro ao excluir o caso.');
  } finally {
    if (botao) { botao.disabled = false; botao.textContent = textoOriginal; }
  }
}

function buscarRegistroEtapaPorId(etapaBancoId) {
  return dadosFluxograma.find((row) => String(row.etapa_banco_id) === String(etapaBancoId));
}

async function carregarCasosParaSelectEdicao(casoIdSelecionado) {
  const select = document.querySelector('#editar-etapa-caso-id');
  if (!select) return;

  try {
    if (casosDisponiveis.length === 0) {
      const resposta = await fetch('/api/casos');
      if (!resposta.ok) throw new Error('Falha ao carregar casos.');
      const dados = await resposta.json();
      casosDisponiveis = Array.isArray(dados) ? dados : [];
    }

    if (casosDisponiveis.length === 0) {
      select.innerHTML = '<option value="">Nenhum caso disponível</option>';
      return;
    }

    select.innerHTML = casosDisponiveis.map((caso) => `
      <option value="${esc(caso.id)}" data-caso-raiz="${esc(casoRaizDoCaso(caso))}">${esc(labelCaso(caso))}</option>
    `).join('');

    if (casoIdSelecionado) select.value = String(casoIdSelecionado);
  } catch (erro) {
    select.innerHTML = '<option value="">Erro ao carregar casos</option>';
    mostrarFeedbackModal('#feedback-editar-etapa', 'erro', erro.message);
  }
}

function preencherFormularioEditarEtapa(registro) {
  const form = document.querySelector('#form-editar-etapa');
  if (!form || !registro) return;

  form.id.value = registro.etapa_banco_id || '';
  form.nome_etapa.value = registro.etapa || '';
  form.ordem.value = registro.ordem || '';
  form.objeto.value = registro.objeto || '';
  form.id_etapa.value = registro.semId ? '' : (registro.id || '');
  form.data_etapa.value = brToIsoDate(registro.dataEnvio || registro.data_etapa || '');
  prepararCampoEnvio(form, brToIsoDate(registro.enviadaEm || ''));
  form.prazo.value = brToIsoDate(registro.prazoFinal || registro.prazo || '');
  form.observacao.value = registro.observacao || '';
  form.turma.value = registro.turma || '';
  form.ramo.value = registro.ramo || '';
  form.ramo_origem_id.value = registro.ramo_origem_id || '';
  form.status_etapa.value = registro.statusEtapa || 'Pendente ANRESF';
  form.responsavel.value = registro.responsavel || '';
  atualizarCampoTurma('#form-editar-etapa', '#editar-etapa-turma-wrap');
  atualizarCampoResponsavelEtapa('#form-editar-etapa', '#editar-etapa-responsavel-wrap');
  preencherBlocoSancao(form, registro);
  if (typeof atualizarBlocoArrecadacao === 'function') atualizarBlocoArrecadacao(form, registro.etapa, registro.arrecadacao || null,
    typeof arrRecursosNaoAdmitidos === 'function' && typeof dadosFluxograma !== 'undefined' && arrRecursosNaoAdmitidos(dadosFluxograma).has(String(registro.etapa_banco_id)));

  form.dataset.docAtual = registro.doc || '';
  form.dataset.removerAnexo = '';
  atualizarHintAnexoEtapa();
}

// Mostra o anexo atual da etapa em edição, com opção de remover / desfazer.
function atualizarHintAnexoEtapa() {
  const hint = document.querySelector('#editar-etapa-anexo-atual');
  const form = document.querySelector('#form-editar-etapa');
  if (!hint || !form) return;
  const doc = form.dataset.docAtual || '';
  if (!doc) { hint.innerHTML = 'Nenhum anexo enviado ainda.'; return; }
  if (form.dataset.removerAnexo === '1') {
    hint.innerHTML = 'Anexo será removido ao salvar. <button type="button" class="link-btn" data-desfazer-anexo>Desfazer</button>';
  } else {
    hint.innerHTML = `<a href="${esc(doc)}" target="_blank" rel="noopener">Ver anexo atual</a> — envie outro para substituir ou <button type="button" class="link-btn danger" data-remover-anexo>✕ remover</button>.`;
  }
}

async function excluirEtapa(etapaBancoId) {
  const registro = buscarRegistroEtapaPorId(etapaBancoId);
  const nomeEtapa = registro?.etapa || 'esta etapa';

  if (!window.confirm(`Excluir "${nomeEtapa}"? Esta ação não pode ser desfeita.`)) return;

  try {
    const resposta = await fetch('/api/etapas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao: 'excluir', id: Number(etapaBancoId) }),
    });
    await tratarRespostaApi(resposta, 'Erro ao excluir etapa.');
    await recarregarFluxograma(casoSelecionado);
    mostrarMensagemFluxograma('sucesso', 'Etapa excluída com sucesso.');
  } catch (erro) {
    mostrarMensagemFluxograma('erro', erro.message);
  }
}

async function finalizarEtapa(etapaBancoId) {
  const id = Number(etapaBancoId);
  if (!id || !Number.isFinite(id)) return;
  const registro = buscarRegistroEtapaPorId(etapaBancoId);
  const nomeEtapa = registro?.etapa || 'esta etapa';

  if (!window.confirm(`Finalizar "${nomeEtapa}"? O status passará para "Finalizado".`)) return;

  try {
    // Finalizar sem data de envio registra o envio de hoje.
    const envio = registro && !registro.enviadaEm ? hojeIso() : null;
    const resposta = await fetch('/api/etapas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao: 'editar', id, status_etapa: 'Finalizado', ...(envio ? { data_envio: envio } : {}) }),
    });
    const envioGravado = envio && resposta.headers?.get?.('X-Data-Envio') !== 'ignorada';
    await tratarRespostaApi(resposta, 'Erro ao finalizar etapa.');
    await recarregarFluxograma(casoSelecionado);
    mostrarMensagemFluxograma('sucesso', `Etapa finalizada.${envioGravado ? ` Envio registrado em ${isoToBrDate(envio)}; se foi em outro dia, ajuste em Editar.` : ''}`);
  } catch (erro) {
    console.error('Erro ao finalizar etapa:', erro);
    mostrarMensagemFluxograma('erro', erro.message || 'Erro ao finalizar etapa.');
  }
}

// Troca só o status da etapa (ação rápida do card/histórico/drawer). Mostra
// "Desfazer" para voltar ao status anterior sem abrir a edição.
// Ao finalizar uma etapa que ainda não tem data de envio, o envio de hoje é
// registrado junto; "Desfazer" retira a data que foi posta aqui.
async function alterarStatusEtapa(etapaBancoId, novoStatus, statusAnterior, { desfazendo = false, limparEnvio = false } = {}) {
  const id = Number(etapaBancoId);
  if (!id || !Number.isFinite(id) || !novoStatus) return;
  const registro = buscarRegistroEtapaPorId(etapaBancoId);
  const nomeEtapa = registro?.etapa || 'etapa';
  const envio = !desfazendo && normStatus(novoStatus) === 'finalizado' && registro && !registro.enviadaEm ? hojeIso() : null;
  try {
    const resposta = await fetch('/api/etapas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao: 'editar', id, status_etapa: novoStatus, ...(envio ? { data_envio: envio } : {}), ...(limparEnvio ? { data_envio: null } : {}) }),
    });
    const envioGravado = Boolean(envio) && resposta.headers?.get?.('X-Data-Envio') !== 'ignorada';
    await tratarRespostaApi(resposta, 'Erro ao alterar o status da etapa.');
    await recarregarFluxograma(casoSelecionado);
    if (typeof atualizarDrawerSeAberto === 'function') atualizarDrawerSeAberto();
    if (typeof reRenderPainelAtivo === 'function') reRenderPainelAtivo();
    const texto = desfazendo ? `Status de "${nomeEtapa}" restaurado para ${novoStatus}.` : `"${nomeEtapa}" agora está ${novoStatus}.${envioGravado ? ` Envio registrado em ${isoToBrDate(envio)}.` : ''}`;
    const acao = !desfazendo && statusAnterior && statusAnterior !== novoStatus
      ? { rotulo: 'Desfazer', aoClicar: () => alterarStatusEtapa(id, statusAnterior, novoStatus, { desfazendo: true, limparEnvio: envioGravado }) }
      : undefined;
    mostrarMensagemFluxograma('sucesso', texto, acao);
  } catch (erro) {
    console.error('Erro ao alterar status da etapa:', erro);
    renderizarFluxograma(); // volta o select ao valor salvo
    if (typeof atualizarDrawerSeAberto === 'function') atualizarDrawerSeAberto();
    mostrarMensagemFluxograma('erro', erro.message || 'Erro ao alterar o status da etapa.');
  }
}

// Um ouvinte só, no documento: os selects ficam em telas re-renderizadas
// (cards, histórico) e no drawer de tarefas, fora do painel.
document.addEventListener('change', (event) => {
  const select = event.target.closest('select[data-status-etapa]');
  if (!select) return;
  const anterior = select.dataset.statusAnterior || '';
  const novo = select.value;
  if (novo === anterior) return;
  select.disabled = true;
  alterarStatusEtapa(select.dataset.statusEtapa, novo, anterior);
});

async function abrirModalEditarEtapa(etapaBancoId) {
  const registro = buscarRegistroEtapaPorId(etapaBancoId);

  if (!registro?.etapa_banco_id) {
    mostrarMensagemFluxograma('erro', 'Esta etapa não possui identificador de banco para edição.');
    return;
  }

  etapaEmEdicao = registro;
  mostrarFeedbackModal('#feedback-editar-etapa', '', '');
  document.querySelector('#modal-editar-etapa')?.removeAttribute('hidden');
  await carregarCasosParaSelectEdicao(registro.caso_banco_id);
  popularSelectOrigemRamo('#editar-etapa-ramo-origem', numeroCaso(registro), registro.etapa_banco_id);
  if (typeof atualizarListasEtapa === 'function') atualizarListasEtapa();
  preencherFormularioEditarEtapa(registro);
  atualizarAvisoIdEtapa('#form-editar-etapa', '#editar-etapa-id-aviso', registro.etapa_banco_id);
  document.querySelector('#form-editar-etapa input[name="nome_etapa"]')?.focus();
}

function fecharModalEditarEtapa() {
  document.querySelector('#modal-editar-etapa')?.setAttribute('hidden', '');
  document.querySelector('#form-editar-etapa')?.reset();
  etapaEmEdicao = null;
  mostrarFeedbackModal('#feedback-editar-etapa', '', '');
  setTimeout(renderizarSePendente, 0); // depois do modal sumir da tela
}

// Grava o caso com o que está no formulário de edição. Lança erro com a
// mensagem para a pessoa quando falta um campo ou a API recusa.
async function enviarEdicaoCaso(form) {
  const id = Number(form.id.value);
  const numero = Number(form.numero_caso.value);
  const clube = form.clube.value.trim();
  const status = form.status_caso.value;
  const periodo = form.periodo.value.trim();
  const origem = form.origem.value.trim();
  const denunciante = casoEhDenuncia(origem) ? form.denunciante.value.trim() : '';
  const observacao = form.observacao.value.trim();

  if (!id || !Number.isFinite(id)) throw new Error('ID do caso é obrigatório para edição.');
  if (!numero || !Number.isFinite(numero)) throw new Error('Número do caso é obrigatório e deve ser numérico.');
  if (!clube) throw new Error('Clube é obrigatório.');
  if (!periodo) throw new Error('Período é obrigatório.');
  if (casoEhDenuncia(origem) && !denunciante) throw new Error('Denunciante é obrigatório para casos de Denúncia.');
  if (!status) throw new Error('Status do caso é obrigatório.');

  const payload = {
    acao: 'editar',
    id,
    numero_caso: numero,
    origem,
    clube,
    periodo,
    serie: form.serie.value,
    status_caso: status,
    observacao,
  };
  payload.denunciante = casoEhDenuncia(origem) ? denunciante : null;

  const resposta = await fetch('/api/casos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  await tratarRespostaApi(resposta, 'Erro ao editar caso.');
  return numero;
}

async function salvarEdicaoCaso(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const casoAtual = casoSelecionado;

  try {
    const numero = await enviarEdicaoCaso(form);
    fecharModalEditarCaso();
    await carregarCasosParaSelectEtapa();
    await recarregarFluxograma(casoAtual || numero);
    mostrarMensagemFluxograma('sucesso', 'Caso atualizado com sucesso.');
  } catch (erro) {
    mostrarFeedbackModal('#feedback-editar-caso', 'erro', erro.message);
  }
}

// Troca só o status do caso, pelo menu "…". Grava pelo mesmo caminho da
// janela "Editar caso": os outros campos vão como estão gravados.
async function alterarStatusCaso(novoStatus) {
  const registro = registroCasoSelecionado();
  const form = document.querySelector('#form-editar-caso');
  if (!registro || !form || !novoStatus) return;
  const anterior = registro.statusCaso || 'Em andamento';
  if (novoStatus === anterior) return;
  const numero = registro.numero_caso || registro.casoRaiz || '';
  if (!window.confirm(`Mudar o status do Caso ${numero} de "${anterior}" para "${novoStatus}"?`)) return;
  const casoAtual = casoSelecionado;
  try {
    preencherFormularioEditarCaso(form, registro);
    form.status_caso.value = novoStatus;
    await enviarEdicaoCaso(form);
    form.reset();
    await carregarCasosParaSelectEtapa();
    await recarregarFluxograma(casoAtual || numero);
    if (typeof reRenderPainelAtivo === 'function') reRenderPainelAtivo();
    mostrarMensagemFluxograma('sucesso', `Caso ${numero} agora está ${novoStatus}.`);
  } catch (erro) {
    console.error('Erro ao alterar o status do caso:', erro);
    form.reset();
    mostrarMensagemFluxograma('erro', erro.message || 'Erro ao alterar o status do caso.');
  }
}

async function salvarEdicaoEtapa(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const casoAntes = casoSelecionado; // onde o usuário estava ao salvar
  const id = Number(form.id.value);
  const casoId = Number(form.caso_id.value);
  const ordem = Number(form.ordem.value);
  const nomeEtapa = form.nome_etapa.value.trim();
  const statusEtapa = form.status_etapa.value;

  if (!id || !Number.isFinite(id)) return mostrarFeedbackModal('#feedback-editar-etapa', 'erro', 'ID da etapa é obrigatório para edição.');
  if (!casoId || !Number.isFinite(casoId)) return mostrarFeedbackModal('#feedback-editar-etapa', 'erro', 'Caso vinculado é obrigatório.');
  if (!nomeEtapa) return mostrarFeedbackModal('#feedback-editar-etapa', 'erro', 'Nome da etapa é obrigatório.');
  if (!ordem || !Number.isFinite(ordem)) return mostrarFeedbackModal('#feedback-editar-etapa', 'erro', 'Ordem é obrigatória e deve ser numérica.');
  if (!statusEtapa) return mostrarFeedbackModal('#feedback-editar-etapa', 'erro', 'Status da etapa é obrigatório.');
  const erroArrecadacaoEdicao = typeof arrErroDoBloco === 'function' ? arrErroDoBloco(form) : '';
  if (erroArrecadacaoEdicao) return mostrarFeedbackModal('#feedback-editar-etapa', 'erro', erroArrecadacaoEdicao);

  try {
    const qtdAnexos = form.anexo_pdf?.files?.length || 0;
    if (qtdAnexos > 0) mostrarFeedbackModal('#feedback-editar-etapa', '', `Enviando ${plural(qtdAnexos, 'anexo', 'anexos')}…`);
    const urlAnexo = await enviarAnexoEtapa(form.anexo_pdf);
    const payload = {
      acao: 'editar',
      id,
      caso_id: casoId,
      nome_etapa: nomeEtapa,
      ordem,
      objeto: form.objeto.value.trim(),
      id_etapa: idEtapaNormalizar(form.id_etapa.value) || null,
      data_etapa: form.data_etapa.value || null,
      prazo: form.prazo.value || null,
      data_envio: form.data_envio.value || null,
      observacao: form.observacao.value.trim(),
      turma: etapaEhAcordao(nomeEtapa) ? form.turma.value.trim() || null : null,
      responsavel: form.responsavel.value.trim() || null,
      ramo: form.ramo.value.trim(),
      ramo_origem_id: form.ramo_origem_id.value ? Number(form.ramo_origem_id.value) : null,
      status_etapa: statusEtapa,
    };
    if (urlAnexo) payload.doc = urlAnexo;
    else if (form.dataset.removerAnexo === '1') payload.doc = null;
    // Etapa sem sanção (o bloco fica escondido): não mexe no que já está gravado.
    const sancao = lerBlocoSancao(form);
    if (sancao.visivel) {
      payload.sancao = sancao.resumo || null;
      payload.sancao_detalhe = sancao.detalhe;
      // Só manda o "Regularizar até" quando ele aparece (etapas que aplicam
      // sanção): no Auto de Infração não mexe no que estiver gravado.
      if (form.querySelector('[data-sanc-linhas]')?.dataset.sancComPrazo === '1') { payload.sancao_prazos = sancao.prazos; payload.sancao_status = sancao.status; }
    }
    const certificacao = typeof lerBlocoCertificacao === 'function' ? lerBlocoCertificacao(form) : { visivel: false };
    if (certificacao.visivel) payload.certificacao_categorias = certificacao.categorias;
    // Arrecadação: vai sempre, para limpar o dado se a etapa mudou de tipo.
    if (typeof lerBlocoArrecadacao === 'function') payload.arrecadacao = lerBlocoArrecadacao(form);

    const resposta = await fetch('/api/etapas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    await tratarRespostaApi(resposta, 'Erro ao editar etapa.');
    const avisoSancao = avisoSancaoDetalheIgnorado(resposta, sancao);
    const option = form.caso_id.selectedOptions[0];
    const casoRaiz = option?.dataset.casoRaiz || casoAntes;
    fecharModalEditarEtapa();
    await carregarCasosParaSelectEtapa();
    // Só volta para o caso editado se o usuário não navegou para outro durante
    // o salvamento; se navegou, mantém onde ele está (alvo = null).
    const alvo = (casoSelecionado === casoAntes) ? casoRaiz : null;
    await recarregarFluxograma(alvo);
    const encerrou = await finalizarCasoSeIndeferido(casoId, nomeEtapa, statusEtapa);
    mostrarMensagemFluxograma(avisoSancao ? 'erro' : 'sucesso', avisoSancao || (encerrou ? 'Etapa atualizada. Decisão de Indeferimento finalizada: o caso foi encerrado como arquivado.' : 'Etapa atualizada com sucesso.'));
  } catch (erro) {
    console.error('Erro ao editar etapa:', erro);
    mostrarFeedbackModal('#feedback-editar-etapa', 'erro', erro.message || 'Erro ao editar etapa.');
  }
}

function conectarControlesFluxograma() {
  const selectCaso = document.querySelector('#caseSelect');
  const selectStatus = document.querySelector('#flux-status');
  const inputBusca = document.querySelector('#flux-busca');
  const btnPrev = document.querySelector('#flux-prev');
  const btnNext = document.querySelector('#flux-next');
  const btnDownloadFiles = document.querySelector('#flux-download-files');
  const btnCopy = document.querySelector('#flux-copy');
  const btnClear = document.querySelector('#flux-clear');
  const btnNewCase = document.querySelector('#flux-new-case');
  const btnNewStep = document.querySelector('#flux-new-step');
  const btnEditCase = document.querySelector('#flux-edit-case');
  const btnDuplicateCase = document.querySelector('#flux-duplicate-case');
  const btnDeleteCase = document.querySelector('#flux-delete-case');
  const formNovoCaso = document.querySelector('#form-novo-caso');
  const formNovaEtapa = document.querySelector('#form-nova-etapa');
  const selectEtapaCaso = document.querySelector('#etapa-caso-id');
  const selectEtapaRamoOrigem = document.querySelector('#etapa-ramo-origem');
  const inputEtapaRamo = document.querySelector('#etapa-ramo');
  const selectEditarEtapaRamoOrigem = document.querySelector('#editar-etapa-ramo-origem');
  const formEditarCaso = document.querySelector('#form-editar-caso');
  const formEditarEtapa = document.querySelector('#form-editar-etapa');

  selectCaso?.addEventListener('change', (event) => {
    casoSelecionado = event.target.value;
    renderizarFluxograma();
  });

  selectStatus?.addEventListener('change', (event) => {
    filtroStatus = event.target.value;
    renderizarFluxograma();
  });

  inputBusca?.addEventListener('input', (event) => {
    termoBusca = event.target.value;
    renderizarFluxograma();
  });

  btnNewCase?.addEventListener('click', abrirModalNovoCaso);
  btnNewStep?.addEventListener('click', abrirModalNovaEtapa);
  btnEditCase?.addEventListener('click', abrirModalEditarCaso);
  btnDuplicateCase?.addEventListener('click', duplicarCasoSelecionado);
  btnDeleteCase?.addEventListener('click', excluirCasoSelecionado);
  formNovoCaso?.addEventListener('submit', salvarNovoCaso);
  formNovoCaso?.origem?.addEventListener('input', atualizarCampoDenuncianteNovoCaso);
  formNovoCaso?.origem?.addEventListener('change', atualizarCampoDenuncianteNovoCaso);
  formEditarCaso?.origem?.addEventListener('input', atualizarCampoDenuncianteEditarCaso);
  formEditarCaso?.origem?.addEventListener('change', atualizarCampoDenuncianteEditarCaso);
  formNovaEtapa?.addEventListener('submit', salvarNovaEtapa);
  if (typeof ligarSugestoesEtapa === 'function') { ligarSugestoesEtapa(formNovaEtapa); ligarSugestoesEtapa(formEditarEtapa); }
  ligarBlocoSancao(formNovaEtapa);
  ligarBlocoSancao(formEditarEtapa);
  ligarCampoEnvio(formNovaEtapa);
  ligarCampoEnvio(formEditarEtapa);
  if (typeof ligarBlocoArrecadacao === 'function') {
    ligarBlocoArrecadacao(formNovaEtapa, () => formNovaEtapa?.nome_etapa?.value || '');
    ligarBlocoArrecadacao(formEditarEtapa, () => formEditarEtapa?.nome_etapa?.value || '');
  }
  formEditarCaso?.addEventListener('submit', salvarEdicaoCaso);
  formEditarEtapa?.addEventListener('submit', salvarEdicaoEtapa);
  selectEtapaCaso?.addEventListener('change', () => {
    popularSelectOrigemRamo('#etapa-ramo-origem', casoRaizSelecionadoEmForm('#etapa-caso-id'));
    preencherSugestaoOrdemEtapa();
  });
  selectEtapaRamoOrigem?.addEventListener('change', () => {
    autoPreencherRamo('#etapa-ramo', '#etapa-ramo-origem', () => casoRaizSelecionadoEmForm('#etapa-caso-id'));
  });
  inputEtapaRamo?.addEventListener('input', preencherSugestaoOrdemEtapa);
  formNovaEtapa?.nome_etapa?.addEventListener('input', () => { atualizarCampoTurma('#form-nova-etapa', '#etapa-turma-wrap'); preencherSugestaoIdEtapa(); atualizarAvisoIdEtapa('#form-nova-etapa', '#etapa-id-aviso'); });
  formNovaEtapa?.status_etapa?.addEventListener('change', () => atualizarCampoResponsavelEtapa('#form-nova-etapa', '#etapa-responsavel-wrap'));
  formNovaEtapa?.id_etapa?.addEventListener('input', (event) => { event.target.dataset.sugerido = ''; atualizarAvisoIdEtapa('#form-nova-etapa', '#etapa-id-aviso'); });
  // Etapa complementar: o aviso de ID repetido traz o ID com letra; um clique aplica.
  const idEmEdicao = () => (etapaEmEdicao ? etapaEmEdicao.etapa_banco_id : null);
  const avisarEdicao = () => atualizarAvisoIdEtapa('#form-editar-etapa', '#editar-etapa-id-aviso', idEmEdicao());
  formEditarEtapa?.id_etapa?.addEventListener('input', avisarEdicao);
  formEditarEtapa?.nome_etapa?.addEventListener('input', avisarEdicao);
  [[formNovaEtapa, '#form-nova-etapa', '#etapa-id-aviso', () => null], [formEditarEtapa, '#form-editar-etapa', '#editar-etapa-id-aviso', idEmEdicao]].forEach(([form, selForm, selAviso, ignorar]) => {
    form?.addEventListener('click', (event) => {
      const botao = event.target.closest('[data-id-complementar]');
      if (!botao) return;
      event.preventDefault();
      form.id_etapa.value = botao.dataset.idComplementar;
      form.id_etapa.dataset.sugerido = '';
      atualizarAvisoIdEtapa(selForm, selAviso, ignorar());
      form.id_etapa.focus();
    });
  });
  formEditarEtapa?.nome_etapa?.addEventListener('input', () => atualizarCampoTurma('#form-editar-etapa', '#editar-etapa-turma-wrap'));
  formEditarEtapa?.status_etapa?.addEventListener('change', () => atualizarCampoResponsavelEtapa('#form-editar-etapa', '#editar-etapa-responsavel-wrap'));
  document.querySelector('#editar-etapa-anexo-atual')?.addEventListener('click', (event) => {
    const form = document.querySelector('#form-editar-etapa');
    if (!form) return;
    if (event.target.closest('[data-remover-anexo]')) { form.dataset.removerAnexo = '1'; atualizarHintAnexoEtapa(); }
    else if (event.target.closest('[data-desfazer-anexo]')) { form.dataset.removerAnexo = ''; atualizarHintAnexoEtapa(); }
  });
  selectEditarEtapaRamoOrigem?.addEventListener('change', () => {
    autoPreencherRamo('#editar-etapa-ramo', '#editar-etapa-ramo-origem', () => casoRaizSelecionadoEmForm('#editar-etapa-caso-id'));
  });
  document.querySelectorAll('[data-close-modal="caso"]').forEach((btn) => btn.addEventListener('click', fecharModalNovoCaso));
  document.querySelectorAll('[data-close-modal="etapa"]').forEach((btn) => btn.addEventListener('click', fecharModalNovaEtapa));
  document.querySelectorAll('[data-close-modal="editar-caso"]').forEach((btn) => btn.addEventListener('click', fecharModalEditarCaso));
  document.querySelectorAll('[data-close-modal="editar-etapa"]').forEach((btn) => btn.addEventListener('click', fecharModalEditarEtapa));
  if (typeof ligarModalSancoesCaso === 'function') ligarModalSancoesCaso();
  // Menu "…" da etapa, do caso e da tarefa.
  document.querySelectorAll('#fluxograma [data-acao-etapa]').forEach((btn) => btn.addEventListener('click', () => {
    if (btn.dataset.acaoEtapa === 'editar') abrirModalEditarEtapa(btn.dataset.etapaId);
    else if (btn.dataset.acaoEtapa === 'excluir') excluirEtapa(btn.dataset.etapaId);
  }));
  document.querySelectorAll('#fluxograma [data-status-novo]').forEach((btn) => btn.addEventListener('click', () => {
    if (btn.dataset.statusNovo === btn.dataset.statusAnterior) return;
    alterarStatusEtapa(btn.dataset.etapaId, btn.dataset.statusNovo, btn.dataset.statusAnterior);
  }));
  document.querySelectorAll('#fluxograma [data-status-caso]').forEach((btn) => btn.addEventListener('click', () => alterarStatusCaso(btn.dataset.statusCaso)));
  document.querySelectorAll('#fluxograma [data-acao-tarefa]').forEach((btn) => btn.addEventListener('click', () => {
    const id = Number(btn.dataset.tarefaId);
    if (btn.dataset.acaoTarefa === 'editar' && typeof abrirModalEditarTarefa === 'function') abrirModalEditarTarefa(id);
    else if (btn.dataset.acaoTarefa === 'finalizar' && typeof abrirModalConclusaoTarefa === 'function') abrirModalConclusaoTarefa(id);
    else if (btn.dataset.acaoTarefa === 'excluir' && typeof excluirTarefaDrawer === 'function') excluirTarefaDrawer(id);
  }));
  // Etapa finalizada: a seta abre e recolhe os detalhes.
  document.querySelectorAll('#fluxograma [data-etapa-expandir]').forEach((btn) => btn.addEventListener('click', () => {
    const id = String(btn.dataset.etapaExpandir);
    if (fluxEtapasExpandidas.has(id)) fluxEtapasExpandidas.delete(id); else fluxEtapasExpandidas.add(id);
    renderizarFluxograma();
    document.querySelector(`#fluxograma [data-etapa-expandir="${id}"]`)?.focus();
  }));
  document.querySelector('#flux-finalizadas')?.addEventListener('click', () => {
    fluxFinalizadasAbertas = !fluxFinalizadasAbertas;
    fluxEtapasExpandidas.clear();
    renderizarFluxograma();
    document.querySelector('#flux-finalizadas')?.focus();
  });
  document.querySelector('#flux-futuras')?.addEventListener('click', () => {
    fluxMostrarFuturas = !fluxMostrarFuturas;
    renderizarFluxograma();
    document.querySelector('#flux-futuras')?.focus();
  });
  document.querySelector('#fluxograma .caso-mais')?.addEventListener('toggle', (event) => { fluxMaisDadosAberto = event.currentTarget.open; });

  document.querySelectorAll('.abrir-tarefas').forEach((btn) => btn.addEventListener('click', () => {
    if (typeof abrirDrawerEtapa === 'function') abrirDrawerEtapa(btn.dataset.etapaId);
  }));


  // Linha do histórico clicável: etapa abre a edição; tarefa abre o drawer
  // lateral da etapa em que ela está (com a tarefa listada lá dentro).
  document.querySelectorAll('.hist-row.hist-clickable').forEach((linha) => {
    linha.addEventListener('click', (event) => {
      if (event.target.closest('button, a, select, .pill-select, .acoes-menu')) return;
      if (linha.dataset.drawerEtapaId && typeof abrirDrawerEtapa === 'function') abrirDrawerEtapa(linha.dataset.drawerEtapaId);
      else if (linha.dataset.etapaId) abrirModalEditarEtapa(linha.dataset.etapaId);
    });
  });

  document.querySelectorAll('.step-clickable').forEach((card) => {
    card.addEventListener('click', (event) => {
      if (event.target.closest('button, a, select, .pill-select, .acoes-menu')) return;
      abrirDrawerEtapa(card.dataset.etapaId);
    });
    card.addEventListener('keydown', (event) => {
      if (event.target !== card || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      abrirDrawerEtapa(card.dataset.etapaId);
    });
  });

  btnPrev?.addEventListener('click', () => moverCaso(-1));
  btnNext?.addEventListener('click', () => moverCaso(1));
  btnDownloadFiles?.addEventListener('click', baixarArquivosProcessoSelecionado);
  btnCopy?.addEventListener('click', copiarResumo);
  btnClear?.addEventListener('click', () => {
    filtroStatus = 'todos';
    termoBusca = '';
    renderizarFluxograma();
  });
}

// ---------- menu "…": abrir, posicionar e fechar ----------
// A lista fica presa à janela (position: fixed), para não ser cortada pela
// área de rolagem do fluxo nem da tabela do histórico. Abre para baixo, ou
// para cima quando não cabe.
function acoesFecharMenus(exceto) {
  document.querySelectorAll('.acoes-menu[open]').forEach((menu) => { if (menu !== exceto) menu.open = false; });
}
function acoesPosicionar(menu) {
  const botao = menu.querySelector('summary');
  const lista = menu.querySelector('.acoes-lista');
  if (!botao || !lista) return;
  const r = botao.getBoundingClientRect();
  const largura = lista.offsetWidth;
  const altura = lista.offsetHeight;
  const esquerda = Math.max(8, Math.min(r.right - largura, window.innerWidth - largura - 8));
  const cabeAbaixo = r.bottom + 6 + altura <= window.innerHeight - 8;
  lista.style.left = `${esquerda}px`;
  lista.style.top = `${cabeAbaixo ? r.bottom + 6 : Math.max(8, r.top - altura - 6)}px`;
}
if (typeof document !== 'undefined' && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // "toggle" não sobe pela árvore: o ouvinte vai na captura.
  document.addEventListener('toggle', (event) => {
    const menu = event.target;
    if (!menu || !menu.classList || !menu.classList.contains('acoes-menu') || !menu.open) return;
    acoesFecharMenus(menu);
    acoesPosicionar(menu);
  }, true);
  document.addEventListener('click', (event) => {
    const dentro = event.target.closest && event.target.closest('.acoes-menu');
    // Clique fora fecha; clique num item fecha depois de a ação rodar.
    if (!dentro) acoesFecharMenus();
    else if (event.target.closest('.acoes-item')) acoesFecharMenus();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const aberto = document.querySelector('.acoes-menu[open]');
    if (!aberto) return;
    aberto.open = false;
    aberto.querySelector('summary')?.focus();
  });
  // Rolar a página fecha o menu (a lista não acompanha o botão); rolar a própria lista, não.
  window.addEventListener('scroll', (event) => {
    if (event.target && event.target.closest && event.target.closest('.acoes-lista')) return;
    acoesFecharMenus();
  }, true);
  window.addEventListener('resize', () => acoesFecharMenus());
}

// Tecla ESC fecha a janela (modal) do Fluxograma que estiver aberta.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const modais = [
    ['#modal-nova-etapa', fecharModalNovaEtapa],
    ['#modal-editar-etapa', fecharModalEditarEtapa],
    ['#modal-novo-caso', fecharModalNovoCaso],
    ['#modal-editar-caso', fecharModalEditarCaso],
  ];
  for (const [sel, fechar] of modais) {
    const el = document.querySelector(sel);
    if (el && !el.hasAttribute('hidden')) { fechar(); return; }
  }
});

carregarDadosFluxograma();
