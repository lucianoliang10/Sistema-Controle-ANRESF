// Painel "Listas suspensas" (Administração): o controle das listas de escolha
// de todo o sistema, organizado pelo LUGAR onde cada lista aparece.
//
//   * Mapa: todas as listas, por lugar (formulário de caso, de etapa, bloco de
//     sanção, cobrança, filtros), dizendo se a lista é
//       - editável aqui (sanções, nomes de etapa, origens do caso);
//       - automática (montada com o que já existe nos dados);
//       - fixa (o sistema depende desses valores nas regras).
//   * Editor: para as editáveis. A lista começa pela base automática e a equipe
//     ajusta: renomeia, tira, acrescenta e reordena. Ao lado, o que está em uso
//     e ficou fora da lista, para decidir se entra ou se é erro de grafia.
//     Clicar em "N etapas" (ou "N casos") abre a relação, com o atalho para
//     abrir cada um.
// As listas editáveis ficam no servidor (/api/listas); as regras estão em
// js/sancao-lista.js.

// `lista`: a lista editável aberta. `ver`: a lista fixa ou automática com os
// valores à mostra. `aberto`: relação à mostra, 'item:<chave>' ou 'fora:<chave>'.
const lstUI = { lista: 'sancoes', ver: '', itens: null, origem: '', sujo: false, salvando: false, aviso: null, novo: '', aberto: '' };

function lstRows() {
  return typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
}

function lstPlural(n, um, varios) {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
}

function lstNumeroCaso(row) {
  return String(row.casoRaiz || row.numero_caso || row.caso_banco_id || '');
}

// Uma linha por caso (a primeira etapa), para as listas do formulário de caso.
function lstCasos() {
  const vistos = new Map();
  lstRows().forEach((row) => { const k = lstNumeroCaso(row); if (k && !vistos.has(k)) vistos.set(k, row); });
  return Array.from(vistos.values());
}

// ---------- listas editáveis ----------

const LST_DEFS = {
  sancoes: {
    titulo: 'Sanções', um: 'sanção', varios: 'sanções', unidade: ['etapa', 'etapas'], abrir: 'etapa',
    onde: 'Etapa › bloco "Sanção por categoria" e janela "Sanções do caso"',
    novo: 'Nova sanção. Ex.: Advertência',
    base: () => sancListaBase(lstRows()).map((b) => b.texto),
    uso: (itens) => sancListaUso(lstRows(), itens),
    inicial: (n) => `Ela foi montada com ${lstPlural(n, 'texto que já foi digitado', 'textos que já foram digitados')} nos campos de sanção das etapas, do mais usado para o menos usado. Junte as grafias repetidas, tire o que não é padrão`,
    ajuda: 'Um item vale também para textos que começam com ele: com <b>Multa</b> na lista, "Multa de R$ 40.000,00" está dentro do padrão. No campo da etapa continua valendo o <b>+</b> para mais de uma sanção.',
    foraTitulo: 'Digitado nas etapas e fora da lista',
    foraAjuda: 'Se for uma sanção válida, inclua na lista. Se for só uma grafia diferente, clique em <b>N etapas</b>, abra a etapa e corrija o texto.',
  },
  etapas: {
    titulo: 'Nomes de etapa', um: 'nome', varios: 'nomes', unidade: ['etapa', 'etapas'], abrir: 'etapa',
    onde: 'Etapa › campo "Nome da etapa" (Nova etapa e Editar etapa)',
    novo: 'Novo nome de etapa. Ex.: Diligência',
    base: () => (typeof nomesEtapaBase === 'function' ? nomesEtapaBase() : []),
    uso: (itens) => listaUsoExato(lstRows().filter((r) => r.etapa_banco_id).map((row) => ({ row, texto: row.etapa })), itens),
    inicial: (n) => `Ela tem ${lstPlural(n, 'nome', 'nomes')}: os nomes padrão do sistema e os que já foram usados nas etapas, em ordem alfabética. Tire o que não deve ser sugerido, ponha na ordem que preferir`,
    ajuda: 'O campo continua aceitando um nome digitado. <b>Atenção:</b> os painéis reconhecem as etapas pelo nome (Acórdão, Auto de Infração, Decisão da Presidência, Despacho do Relator, Certificação de Cumprimento, Ordem de Cumprimento, Plenário, Pedido de Reconsideração, com os sufixos PSS e PSO). Mudar aqui muda só a lista de sugestões; as etapas já lançadas ficam como estão.',
    foraTitulo: 'Em uso nas etapas e fora da lista',
    foraAjuda: 'Se o nome deve ser sugerido, inclua na lista. Se for uma grafia diferente, clique em <b>N etapas</b>, abra a etapa e corrija o nome.',
  },
  origens: {
    titulo: 'Origens do caso', um: 'origem', varios: 'origens', unidade: ['caso', 'casos'], abrir: 'caso',
    onde: 'Caso › campo "Origem" (Novo caso e Editar caso)',
    novo: 'Nova origem. Ex.: Solvência',
    base: () => (typeof origensBaseFluxograma === 'function' ? origensBaseFluxograma() : []),
    uso: (itens) => listaUsoExato(lstCasos().filter((r) => r.origem).map((row) => ({ row, texto: row.origem })), itens),
    inicial: (n) => `Ela tem ${lstPlural(n, 'origem', 'origens')}: as padrão do sistema e as que já foram usadas nos casos. Tire o que não deve ser sugerido`,
    ajuda: 'A origem define como a sanção é lançada: <b>Solvência</b> e <b>Monitoramento</b>, por categoria de dívida; <b>Denúncia</b>, por período; <b>Omissão</b>, numa linha só; as demais, por motivo. Esse efeito vem do texto da origem.',
    foraTitulo: 'Em uso nos casos e fora da lista',
    foraAjuda: 'Se a origem deve ser sugerida, inclua na lista. Se for uma grafia diferente, clique em <b>N casos</b>, abra o caso e corrija em "Editar caso".',
  },
};

function lstDef() { return LST_DEFS[lstUI.lista] || LST_DEFS.sancoes; }

// ---------- mapa de todas as listas ----------

// tipo: 'editavel' (id de LST_DEFS) | 'auto' | 'fixa'. `valores`: o que a
// lista mostra hoje (para as fixas e automáticas).
const LST_TIPOS = { editavel: 'Editável aqui', auto: 'Automática', fixa: 'Fixa' };
function lstMapa() {
  const rows = lstRows();
  const unicos = (lista) => Array.from(new Set(lista.map((x) => String(x || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
  const status = typeof SANC_STATUS !== 'undefined' ? SANC_STATUS : [];
  const modos = typeof SANC_MODOS !== 'undefined' ? SANC_MODOS : {};
  return [
    { grupo: 'Caso', sub: 'janelas Novo caso e Editar caso, no Fluxograma', listas: [
      { id: 'origens', nome: 'Origem', tipo: 'editavel', como: 'Você define aqui. O campo aceita também um texto digitado.' },
      { id: 'clubes', nome: 'Clube e Denunciante', tipo: 'auto', como: 'Os clubes já cadastrados nos casos. Para corrigir um nome, edite o caso; para um clube novo, digite no campo.', valores: () => unicos(rows.map((r) => r.clube)) },
      { id: 'serie', nome: 'Série', tipo: 'fixa', como: 'Os painéis filtram e somam por essas séries.', valores: () => ['A', 'B', 'C', 'D', 'Outra'] },
      { id: 'status_caso', nome: 'Status do caso', tipo: 'fixa', como: 'Os painéis contam os casos por esses status.', valores: () => ['Em andamento', 'Julgado', 'Em fase de recurso', 'Finalizado'] },
    ] },
    { grupo: 'Etapa', sub: 'janelas Nova etapa e Editar etapa, no Fluxograma', listas: [
      { id: 'etapas', nome: 'Nome da etapa', tipo: 'editavel', como: 'Você define aqui. O campo aceita também um nome digitado.' },
      { id: 'status_etapa', nome: 'Status da etapa', tipo: 'fixa', como: 'Os prazos, as pendências e o Início dependem desses quatro status.', valores: () => ['Aguardando etapa anterior', 'Pendente ANRESF', 'Pendente Clube', 'Finalizado'] },
      { id: 'responsaveis', nome: 'Responsável', tipo: 'auto', como: 'Os usuários do sistema e os nomes já usados em etapas e tarefas. Vale também para o Responsável das Tarefas.', valores: () => Array.from(document.querySelectorAll('#lista-responsaveis option')).map((o) => o.value) },
      { id: 'ids', nome: 'ID da etapa', tipo: 'auto', como: 'Sugere os IDs vagos daquele tipo de etapa: o menor e o maior disponíveis.' },
      { id: 'objeto', nome: 'Objeto e Observação', tipo: 'auto', como: 'Os textos já usados em etapas do mesmo tipo, do mais usado para o menos usado.' },
      { id: 'vinculo', nome: 'Caso vinculado e Ramifica a partir da etapa', tipo: 'auto', como: 'Os casos cadastrados e as etapas do caso escolhido.' },
      { id: 'efeito', nome: 'Efeito do recurso', tipo: 'fixa', como: 'Só na etapa Admissão de Recurso. O efeito suspensivo para a cobrança da sanção.', valores: () => ['Não informado (vale só devolutivo)', ...Object.values(typeof ARR_EFEITOS !== 'undefined' ? ARR_EFEITOS : {})] },
    ] },
    { grupo: 'Sanção', sub: 'bloco "Sanção por categoria" da etapa e janela "Sanções do caso"', listas: [
      { id: 'sancoes', nome: 'Sanção', tipo: 'editavel', como: 'Você define aqui. O campo aceita também um texto digitado; o que ficar fora da lista é avisado.' },
      { id: 'status_sancao', nome: 'Status da sanção', tipo: 'fixa', como: 'Cada status tem um efeito no painel de Sanções e na cobrança.', valores: () => ['Automático: o sistema calcula pelas etapas do caso', ...status.map((x) => `${x.rotulo}: ${x.ajuda}`)], emLinhas: true },
      { id: 'categorias', nome: 'Categorias da sanção', tipo: 'fixa', como: 'As linhas do bloco dependem da origem do caso.', valores: () => Object.entries(modos).map(([k, m]) => `${{ categorias: 'Solvência e Monitoramento', periodo: 'Denúncia', unico: 'Omissão', livre: 'DF, Evento de Insolvência e outras' }[k] || k}: ${m.categorias.length ? m.categorias.map((c) => c.curto).join(', ') : 'linhas por motivo, à vontade'}`), emLinhas: true },
      { id: 'cert', nome: 'Categorias cumpridas ou descumpridas', tipo: 'auto', como: 'Nas Certificações de Cumprimento e de Descumprimento: as mesmas categorias da sanção do caso, mais "Todas".' },
    ] },
    { grupo: 'Cobrança', sub: 'painel lateral da cobrança, em Sanções', listas: [
      { id: 'contagem', nome: 'Contagem do prazo', tipo: 'fixa', como: 'Como o prazo informado à mão é contado.', valores: () => Object.values(typeof CB_CONTAGENS !== 'undefined' ? CB_CONTAGENS : {}) },
    ] },
    { grupo: 'Filtros dos painéis', sub: 'Início, Processos, Sanções, Panorama, Julgamentos e os demais', listas: [
      { id: 'filtros', nome: 'Clube, série, origem, etapa, responsável, relator', tipo: 'auto', como: 'Cada filtro mostra o que existe nos dados naquele momento. Para mudar uma opção, corrija o caso ou a etapa.' },
    ] },
  ];
}

function lstMapaHtml() {
  const grupos = lstMapa().map((g) => {
    const linhas = g.listas.map((l) => {
      const editavel = l.tipo === 'editavel';
      const ativa = editavel && lstUI.lista === l.id;
      const aberta = !editavel && lstUI.ver === l.id;
      const valores = aberta && l.valores ? l.valores() : [];
      const salva = editavel ? listaSalva(l.id) : null;
      const itens = editavel ? listaItens(l.id, LST_DEFS[l.id].base()) : [];
      const acao = editavel
        ? `<button type="button" class="op-btn${ativa ? ' lst-btn-primario' : ''}" data-lst-abrir="${esc(l.id)}" aria-pressed="${ativa}">${ativa ? 'Editando abaixo' : 'Editar'}</button>`
        : (l.valores ? `<button type="button" class="op-btn" data-lst-ver-lista="${esc(l.id)}" aria-expanded="${aberta}">${aberta ? 'Esconder' : 'Ver opções'}</button>` : '');
      const detalhe = aberta ? `<tr class="lst-mapa-det"><td colspan="4">${valores.length ? (l.emLinhas ? `<ul class="lst-valores-linhas">${valores.map((v) => { const [a, ...b] = String(v).split(': '); return `<li><b>${esc(a)}</b>${b.length ? ` ${esc(b.join(': '))}` : ''}</li>`; }).join('')}</ul>` : `<div class="lst-valores">${valores.map((v) => `<span>${esc(v)}</span>`).join('')}</div>`) : '<span class="lst-dim">Nada para mostrar ainda.</span>'}</td></tr>` : '';
      return `<tr class="${ativa ? 'ativa' : ''}${aberta ? ' aberta' : ''}">
          <td><b>${esc(l.nome)}</b>${editavel ? `<span>${lstPlural(itens.length, 'opção', 'opções')}${salva ? '' : ' · base automática, ainda não salva'}</span>` : ''}</td>
          <td><span class="lst-tipo ${l.tipo}">${esc(LST_TIPOS[l.tipo])}</span></td>
          <td class="lst-como">${esc(l.como)}</td>
          <td class="lst-acao">${acao}</td>
        </tr>${detalhe}`;
    }).join('');
    return `<tbody><tr class="lst-mapa-grupo"><th colspan="4"><b>${esc(g.grupo)}</b><span>${esc(g.sub)}</span></th></tr>${linhas}</tbody>`;
  }).join('');
  return `<section class="op-card lst-mapa">
      <div class="op-card-head"><div><h3>Onde está cada lista</h3><p class="op-muted">Todas as listas suspensas do sistema, pelo lugar onde aparecem. <span class="lst-tipo editavel">Editável aqui</span> você muda nesta página. <span class="lst-tipo auto">Automática</span> é montada com o que já existe nos dados. <span class="lst-tipo fixa">Fixa</span> não muda, porque o sistema usa esses valores nas regras.</p></div></div>
      <div class="op-card-body"><div class="lst-tabela lst-mapa-rolagem"><table class="lst-tbl lst-mapa-tbl"><thead><tr><th>Lista</th><th>Tipo</th><th>Como é formada</th><th></th></tr></thead>${grupos}</table></div></div>
    </section>`;
}

// ---------- editor ----------

// Cópia de trabalho: parte da lista salva ou, sem ela, da base automática.
function lstIniciar(forcar) {
  if (lstUI.itens && !forcar) return;
  const salva = listaSalva(lstUI.lista);
  lstUI.itens = salva ? salva.itens.slice() : lstDef().base();
  lstUI.origem = salva ? 'salva' : 'base';
  lstUI.sujo = false;
  lstUI.novo = '';
}

// Relação de quem usa um texto: caso, etapa, o que foi digitado e o atalho
// para abrir. Em ordem de caso e, dentro dele, de etapa.
function lstEtapasHtml(etapas) {
  const def = lstDef();
  const ordenadas = etapas.slice().sort((a, b) => compararCaso(lstNumeroCaso(a.row), lstNumeroCaso(b.row)) || ((Number(a.row.ordem) || 0) - (Number(b.row.ordem) || 0)));
  const porCaso = def.abrir === 'caso';
  const linhas = ordenadas.map(({ row, texto }) => {
    const caso = lstNumeroCaso(row);
    const nome = typeof opParteCaso === 'function' ? opParteCaso(row) : (row.clube || '');
    const campo = String(row.sancao || '').trim();
    // Com mais de uma sanção no campo, mostra o campo inteiro para dar contexto.
    const inteiro = lstUI.lista === 'sancoes' && campo && sancListaChave(campo) !== sancListaChave(texto) ? `<span>no campo: ${esc(campo)}</span>` : '';
    return `<tr>
        <td><b>Caso ${esc(caso)}</b><span>${esc(nome)}</span></td>
        ${porCaso ? '' : `<td>${esc(row.etapa || '')}<span>${esc(row.dataEnvio || 'sem data')}</span></td>`}
        <td class="lst-digitado">${esc(texto)}${inteiro}</td>
        <td class="lst-acao">${porCaso
    ? `<button type="button" class="op-btn" data-lst-ir-caso="${esc(caso)}" data-lst-caso="${esc(caso)}" title="Abrir este caso no Fluxograma">Abrir caso</button>`
    : `<button type="button" class="op-btn" data-lst-etapa="${esc(row.etapa_banco_id)}" data-lst-caso="${esc(caso)}" title="Abrir esta etapa para ver ou corrigir">Abrir etapa</button>`}</td>
      </tr>`;
  }).join('');
  return `<div class="lst-etapas"><table class="lst-etapas-tbl"><thead><tr><th>Caso</th>${porCaso ? '' : '<th>Etapa</th>'}<th>Texto digitado</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>`;
}

// O selo "N etapas" vira botão quando há o que mostrar.
function lstUsoHtml(alvo, n, aberto) {
  const [um, varios] = lstDef().unidade;
  if (!n) return `<span class="lst-uso zero" title="Nenhum ${um} usa este texto">sem uso</span>`;
  return `<button type="button" class="lst-uso${aberto ? ' aberto' : ''}" data-lst-ver="${esc(alvo)}" aria-expanded="${aberto}" title="${aberto ? 'Fechar a relação' : `Ver ${varios} que usam este texto`}">${lstPlural(n, um, varios)} <i aria-hidden="true">${aberto ? '▴' : '▾'}</i></button>`;
}

function lstItemHtml(texto, i, total, etapas) {
  const alvo = `item:${sancListaChave(texto)}`;
  const aberto = etapas.length > 0 && lstUI.aberto === alvo;
  const def = lstDef();
  return `<li class="lst-item${aberto ? ' aberto' : ''}" data-lst-item="${i}">
      <span class="lst-pos">${i + 1}</span>
      <input type="text" class="lst-texto" data-lst-texto="${i}" value="${esc(texto)}" maxlength="80" aria-label="${esc(def.um)} ${i + 1}">
      ${lstUsoHtml(alvo, etapas.length, aberto)}
      <span class="lst-botoes">
        <button type="button" data-lst-subir="${i}" ${i === 0 ? 'disabled' : ''} title="Subir" aria-label="Subir ${esc(texto)}">↑</button>
        <button type="button" data-lst-descer="${i}" ${i === total - 1 ? 'disabled' : ''} title="Descer" aria-label="Descer ${esc(texto)}">↓</button>
        <button type="button" class="lst-remover" data-lst-remover="${i}" title="Tirar da lista" aria-label="Tirar ${esc(texto)} da lista">×</button>
      </span>
      ${aberto ? lstEtapasHtml(etapas) : ''}
    </li>`;
}

function lstEditorHtml() {
  const def = lstDef();
  const itens = lstUI.itens;
  const uso = def.uso(itens);
  // O uso é contado sobre a lista sem repetição; a tela mostra a cópia de
  // trabalho como está, então casa os usos pelo texto.
  const limpos = sancListaLimpar(itens);
  const etapasDe = (texto) => { const i = limpos.findIndex((l) => sancListaChave(l) === sancListaChave(texto)); return i >= 0 ? uso.etapasPorItem[i] : []; };
  const salva = listaSalva(lstUI.lista);
  const quando = salva && salva.atualizado_em ? new Date(salva.atualizado_em) : null;
  const situacao = lstUI.sujo
    ? '<span class="op-pill orange">Alterações não salvas</span>'
    : (salva ? `<span class="lst-dim">Salva${quando && Number.isFinite(quando.getTime()) ? ` em ${quando.toLocaleDateString('pt-BR')}` : ''}${salva.atualizado_por ? ` por ${esc(salva.atualizado_por)}` : ''}</span>` : '<span class="op-pill orange">Ainda não salva</span>');
  const restaurar = salva && lstUI.lista !== 'sancoes' ? `<button type="button" class="op-btn" data-lst-acao="restaurar" ${lstUI.salvando ? 'disabled' : ''} title="Apaga a lista salva; a lista suspensa volta a ser montada sozinha">Voltar à automática</button>` : '';
  const acoes = `${situacao}${restaurar}<button type="button" class="op-btn" data-lst-acao="descartar" ${lstUI.sujo && !lstUI.salvando ? '' : 'disabled'}>Descartar alterações</button><button type="button" class="op-btn lst-btn-primario" data-lst-acao="salvar" ${(lstUI.sujo || !salva) && itens.length && !lstUI.salvando ? '' : 'disabled'}>${lstUI.salvando ? 'Salvando…' : 'Salvar lista'}</button>`;
  const inicial = !salva ? `<div class="lst-inicial"><b>Esta é a base inicial.</b> ${def.inicial(itens.length)} e clique em <b>Salvar lista</b>. Até lá, a lista suspensa mostra esta base.</div>` : '';
  const fora = uso.fora;
  const [um, varios] = def.unidade;
  const linhasFora = fora.map((f) => {
    const alvo = `fora:${sancListaChave(f.texto)}`;
    const aberto = lstUI.aberto === alvo;
    return `<tr${aberto ? ' class="aberto"' : ''}>
      <td><b>${esc(f.texto)}</b></td>
      <td class="lst-num">${lstUsoHtml(alvo, f.etapas.length, aberto)}</td>
      <td class="lst-casos">${esc(f.casos.slice(0, 6).map((c) => `Caso ${c}`).join(', '))}${f.casos.length > 6 ? ` e mais ${f.casos.length - 6}` : ''}</td>
      <td class="lst-acao"><button type="button" class="op-btn" data-lst-incluir="${esc(f.texto)}">Incluir na lista</button></td>
    </tr>${aberto ? `<tr class="lst-det"><td colspan="4">${lstEtapasHtml(f.etapas)}</td></tr>` : ''}`;
  }).join('');
  return `<section class="lst-editor" data-lst-editor="${esc(lstUI.lista)}">
    <div class="lst-editor-topo"><div><span class="op-label">Editando a lista</span><h3>${esc(def.titulo)}</h3><p class="op-muted">Aparece em: ${esc(def.onde)}.</p></div><div class="op-actions">${acoes}</div></div>
    ${inicial}
    <div class="lst-grid">
      <section class="op-card">
        <div class="op-card-head"><div><h3>Opções da lista</h3><p class="op-muted">${lstPlural(itens.length, def.um, def.varios)}, na ordem em que aparecem na lista suspensa.</p></div></div>
        <div class="op-card-body">
          <ol class="lst-lista">${itens.map((texto, i) => lstItemHtml(texto, i, itens.length, etapasDe(texto))).join('') || '<li class="op-empty">A lista está vazia. Acrescente a primeira opção abaixo.</li>'}</ol>
          <form class="lst-novo" data-lst-novo><input type="text" data-lst-novo-texto maxlength="80" placeholder="${esc(def.novo)}" value="${esc(lstUI.novo)}" aria-label="${esc(def.novo)}"><button type="submit" class="op-btn">Acrescentar</button></form>
          <p class="lst-ajuda">Clique em <b>N ${esc(varios)}</b> para ver quem usa aquele texto e abrir cada ${esc(um)}. ${def.ajuda}</p>
        </div>
      </section>
      <section class="op-card">
        <div class="op-card-head"><div><h3>${esc(def.foraTitulo)}</h3><p class="op-muted">${fora.length ? `${lstPlural(fora.length, 'texto', 'textos')} que a lista não cobre.` : 'Tudo o que está em uso está coberto pela lista.'}</p></div></div>
        <div class="op-card-body">${fora.length ? `<div class="lst-tabela"><table class="lst-tbl"><thead><tr><th>Texto</th><th class="lst-num">Uso</th><th>Onde</th><th></th></tr></thead><tbody>${linhasFora}</tbody></table></div>
          <p class="lst-ajuda">${def.foraAjuda}</p>` : '<div class="op-empty">Nada fora da lista.</div>'}</div>
      </section>
    </div>
  </section>`;
}

function lstRender() {
  const painel = document.querySelector('#listas');
  if (!painel) return;
  const topo = '<section class="op-hero"><div><span class="op-pill">Administração</span><h2>Listas suspensas</h2><p>O controle das listas de escolha de todo o sistema. Veja onde cada lista aparece e mude as que são definidas pela equipe, para todo mundo escrever igual.</p></div></section>';
  if (!sancListaEstado.carregada) {
    painel.innerHTML = `<div class="op-layout">${topo}<section class="op-card"><div class="op-card-body"><div class="op-empty">${sancListaEstado.erro ? `${esc(sancListaEstado.erro)} <button type="button" class="op-btn" data-lst-acao="recarregar">Tentar de novo</button>` : 'Carregando as listas suspensas...'}</div></div></section></div>`;
    return;
  }
  lstIniciar(false);
  const aviso = lstUI.aviso ? `<div class="ind-aviso ${lstUI.aviso.tipo === 'erro' ? 'erro' : 'ok'}" role="status">${esc(lstUI.aviso.texto)}</div>` : '';
  const semTabela = sancListaEstado.semTabela ? '<div class="ind-aviso erro" role="alert">Falta criar a tabela <b>indicadores_config</b> no Supabase. Sem ela as listas não podem ser salvas; as listas suspensas seguem com a base automática.</div>' : '';
  painel.innerHTML = `<div class="op-layout">
    ${topo}
    ${lstMapaHtml()}
    ${aviso}${semTabela}
    ${lstEditorHtml()}
    ${lstUI.lista === 'sancoes' && typeof sxMigHtml === 'function' ? sxMigHtml() : ''}
  </div>`;
  if (typeof restaurarScrollPainel === 'function') restaurarScrollPainel('listas');
}

function lstMarcarSujo() {
  lstUI.sujo = true;
  lstUI.aviso = null;
}

async function lstSalvar() {
  if (lstUI.salvando) return;
  const def = lstDef();
  const itens = sancListaLimpar(lstUI.itens);
  if (!itens.length) { lstUI.aviso = { tipo: 'erro', texto: `A lista precisa ter pelo menos uma opção.` }; return lstRender(); }
  lstUI.salvando = true;
  lstUI.aviso = null;
  lstRender();
  try {
    const repetidos = lstUI.itens.filter((t) => sancListaTexto(t)).length - itens.length;
    await salvarLista(lstUI.lista, itens);
    lstUI.salvando = false;
    lstIniciar(true);
    lstUI.aviso = { tipo: 'ok', texto: `Lista "${def.titulo}" salva com ${lstPlural(itens.length, def.um, def.varios)}.${repetidos > 0 ? ` ${lstPlural(repetidos, 'item repetido foi unido', 'itens repetidos foram unidos')}.` : ''} Ela já vale na lista suspensa.` };
  } catch (erro) {
    lstUI.salvando = false;
    lstUI.aviso = { tipo: 'erro', texto: erro.message || 'Não foi possível salvar a lista.' };
  }
  lstRender();
}

async function lstRestaurar() {
  if (lstUI.salvando) return;
  const def = lstDef();
  if (!window.confirm(`Apagar a lista salva de "${def.titulo}"? A lista suspensa volta a ser montada sozinha, com os padrões do sistema e o que já foi usado.`)) return;
  lstUI.salvando = true;
  lstRender();
  try {
    await restaurarLista(lstUI.lista);
    lstUI.salvando = false;
    lstIniciar(true);
    lstUI.aviso = { tipo: 'ok', texto: `"${def.titulo}" voltou à lista automática.` };
  } catch (erro) {
    lstUI.salvando = false;
    lstUI.aviso = { tipo: 'erro', texto: erro.message || 'Não foi possível restaurar a lista.' };
  }
  lstRender();
}

// Troca a lista em edição (com aviso se houver alteração não salva).
function lstAbrirLista(id) {
  if (!LST_DEFS[id] || id === lstUI.lista) return true;
  if (lstUI.sujo && !window.confirm(`Há alterações não salvas em "${lstDef().titulo}". Trocar de lista mesmo assim?`)) return false;
  Object.assign(lstUI, { lista: id, itens: null, sujo: false, aviso: null, novo: '', aberto: '' });
  return true;
}

async function renderListas() {
  lstRender();
  await Promise.all([carregarListaSancoes(), typeof opLoad === 'function' ? opLoad() : null]);
  lstRender();
}

(() => {
  const painel = document.querySelector('#listas');
  if (!painel) return;

  painel.addEventListener('click', (event) => {
    const alvo = event.target.closest('button');
    if (!alvo) return;
    const d = alvo.dataset;
    if (d.lstAcao === 'recarregar') { carregarListaSancoes(true).then(lstRender); return; }
    if (d.lstAcao === 'salvar') { lstSalvar(); return; }
    if (d.lstAcao === 'restaurar') { lstRestaurar(); return; }
    if (d.lstAcao === 'descartar') { lstIniciar(true); lstUI.aviso = null; lstRender(); return; }
    // Mapa: abre o editor de uma lista editável, ou mostra as opções de uma
    // lista fixa ou automática.
    if (d.lstAbrir !== undefined) {
      if (lstAbrirLista(d.lstAbrir)) { lstRender(); painel.querySelector('[data-lst-editor]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      return;
    }
    if (d.lstVerLista !== undefined) { lstUI.ver = lstUI.ver === d.lstVerLista ? '' : d.lstVerLista; lstRender(); Array.from(painel.querySelectorAll('[data-lst-ver-lista]')).find((b) => b.dataset.lstVerLista === d.lstVerLista)?.focus(); return; }
    // Abre ou fecha a relação de quem usa um texto.
    if (d.lstVer !== undefined) {
      lstUI.aberto = lstUI.aberto === d.lstVer ? '' : d.lstVer;
      lstRender();
      Array.from(painel.querySelectorAll('[data-lst-ver]')).find((b) => b.dataset.lstVer === d.lstVer)?.focus();
      return;
    }
    // Vai para o caso e abre a etapa em edição, para ver ou corrigir.
    if (d.lstEtapa !== undefined) {
      if (typeof opGoCaso === 'function') opGoCaso(d.lstCaso);
      if (typeof abrirModalEditarEtapa === 'function') abrirModalEditarEtapa(d.lstEtapa);
      return;
    }
    if (d.lstIrCaso !== undefined) { if (typeof opGoCaso === 'function') opGoCaso(d.lstIrCaso); return; }
    if (!lstUI.itens) return;
    const mover = (i, para) => { const [item] = lstUI.itens.splice(i, 1); lstUI.itens.splice(para, 0, item); lstMarcarSujo(); lstRender(); painel.querySelector(`[data-lst-texto="${para}"]`)?.focus(); };
    if (d.lstSubir !== undefined) return mover(Number(d.lstSubir), Number(d.lstSubir) - 1);
    if (d.lstDescer !== undefined) return mover(Number(d.lstDescer), Number(d.lstDescer) + 1);
    if (d.lstRemover !== undefined) { lstUI.itens.splice(Number(d.lstRemover), 1); lstMarcarSujo(); lstRender(); return; }
    if (d.lstIncluir !== undefined) { lstUI.itens.push(d.lstIncluir); lstMarcarSujo(); lstRender(); }
  });

  // Digitar num item não refaz a tela (o cursor ficaria perdido); os usos são
  // recontados quando o campo perde o foco.
  painel.addEventListener('input', (event) => {
    const t = event.target;
    if (t.dataset.lstTexto !== undefined && lstUI.itens) {
      lstUI.itens[Number(t.dataset.lstTexto)] = t.value;
      if (!lstUI.sujo) { lstMarcarSujo(); const salvar = painel.querySelector('[data-lst-acao="salvar"]'); const descartar = painel.querySelector('[data-lst-acao="descartar"]'); if (salvar) salvar.disabled = false; if (descartar) descartar.disabled = false; }
    }
    if (t.dataset.lstNovoTexto !== undefined) lstUI.novo = t.value;
  });
  painel.addEventListener('change', (event) => {
    if (event.target.dataset.lstTexto === undefined || !lstUI.itens) return;
    // Item apagado até ficar vazio sai da lista.
    lstUI.itens = lstUI.itens.map(sancListaTexto).filter(Boolean);
    lstRender();
  });
  painel.addEventListener('submit', (event) => {
    if (!event.target.matches('[data-lst-novo]')) return;
    event.preventDefault();
    const texto = sancListaTexto(lstUI.novo);
    if (!texto || !lstUI.itens) return;
    if (lstUI.itens.some((t) => sancListaChave(t) === sancListaChave(texto))) { lstUI.aviso = { tipo: 'erro', texto: `"${texto}" já está na lista.` }; lstRender(); return; }
    lstUI.itens.push(texto);
    lstUI.novo = '';
    lstMarcarSujo();
    lstRender();
    painel.querySelector('[data-lst-novo-texto]')?.focus();
  });

  navItems.forEach((item) => { if (item.dataset.panel === 'listas') item.addEventListener('click', renderListas); });
  if (painel.classList.contains('active-panel')) renderListas();
})();
