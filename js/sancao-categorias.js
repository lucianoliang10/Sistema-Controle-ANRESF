// Sanção por categoria. Só existe nas etapas que decidem ou propõem sanção:
//   * Auto de Infração → sanção PROPOSTA;
//   * Acórdão e Decisão da Presidência → sanção APLICADA.
//
// O formato das linhas depende da ORIGEM do caso (sancModoOrigem):
//   * 'categorias' (Solvência, Monitoramento): uma linha por categoria de dívida
//     (transição, empregados, clubes nacionais, clubes estrangeiros, poder
//     público) + Geral;
//   * 'periodo' (Denúncia): o atraso é do período transitório ou da aplicação
//     plena → duas linhas + Geral;
//   * 'unico' (Omissão): a sanção recai sobre a própria omissão → uma linha só;
//   * 'livre' (DF, Evento de Insolvência e origens não previstas): linhas
//     "motivo → sanção" que o usuário adiciona à vontade.
//
// Cada etapa guarda:
//   * sancao_detalhe (jsonb no banco, sancaoDetalhe na linha do fluxograma):
//     { <chave da categoria>: 'texto', ..., livre: [{ motivo, sancao }, ...] },
//     só com o que foi preenchido;
//   * sancao (texto): o RESUMO, cada sanção uma vez ("Advertência +
//     Transferban + Exclusão PARF-B"). É o texto que Sanções, Julgamentos e
//     Panorama já leem, então esses painéis seguem funcionando como antes.
// Etapa antiga só tem o texto: ao editar, ele aparece na linha "Geral" (ou na
// primeira linha livre).
//
// Nas etapas que APLICAM sanção (Acórdão, Decisão da Presidência,
// Reconsideração, Plenário), cada linha tem também "Regularizar até": o prazo
// dado ao clube para aquela linha. Fica na coluna sancao_prazos, com as mesmas
// chaves: { <chave>: 'aaaa-mm-dd', livre: [{ indice, ate }] }, só com as
// linhas preenchidas. No Auto de Infração (sanção só proposta) não aparece, e
// fica desligado na linha vazia ou só com advertência.
//
// Ao lado do "Regularizar até", cada linha tem o STATUS (coluna sancao_status,
// mesmas chaves: { <chave>: 'regularizada', livre: [{ indice, status }] }).
// "Automático" deixa o sistema calcular pelas etapas (recurso, certificação,
// Ordem de Cumprimento); os outros valores (SANC_STATUS) valem sobre o cálculo:
// a sanção foi retirada em recurso, o clube regularizou e a sanção caiu...
//
// As Certificações de Cumprimento e de Descumprimento dizem a que linhas se
// referem (coluna certificacao_categorias: lista de chaves, ou ['todas']).
// Sem nada marcado, valem para o processo todo, como antes.

const SANC_CATEGORIAS_DIVIDA = [
  { chave: 'transicao', rotulo: 'Dívida em transição', curto: 'Transição' },
  { chave: 'empregados', rotulo: 'Dívida com empregados', curto: 'Empregados' },
  { chave: 'clubes_nacionais', rotulo: 'Dívida com clubes nacionais', curto: 'Clubes nacionais' },
  { chave: 'clubes_estrangeiros', rotulo: 'Dívida com clubes estrangeiros', curto: 'Clubes estrangeiros' },
  { chave: 'poder_publico', rotulo: 'Dívida com poder público', curto: 'Poder público' },
];
const SANC_CATEGORIAS_PERIODO = [
  { chave: 'transitorio', rotulo: 'Atraso no período transitório', curto: 'Período transitório' },
  { chave: 'plena', rotulo: 'Atraso na aplicação plena', curto: 'Aplicação plena' },
];
const SANC_CATEGORIA_OMISSAO = { chave: 'omissao', rotulo: 'Sanção pela omissão', curto: 'Omissão' };
const SANC_GERAL = { chave: 'geral', rotulo: 'Geral (processo todo)', curto: 'Geral' };
const SANC_MODOS = {
  categorias: { rotulo: 'por categoria de dívida', categorias: [...SANC_CATEGORIAS_DIVIDA, SANC_GERAL] },
  periodo: { rotulo: 'por período da infração', categorias: [...SANC_CATEGORIAS_PERIODO, SANC_GERAL] },
  unico: { rotulo: 'pela omissão', categorias: [SANC_CATEGORIA_OMISSAO] },
  livre: { rotulo: 'por motivo', categorias: [] },
};
// Todas as chaves fixas conhecidas, para exibir qualquer etapa seja qual for a origem.
const SANC_CATEGORIAS = [...SANC_CATEGORIAS_DIVIDA, ...SANC_CATEGORIAS_PERIODO, SANC_CATEGORIA_OMISSAO, SANC_GERAL];
const SANC_CHAVES = SANC_CATEGORIAS.map((c) => c.chave);
const SANC_LIVRE_MIN = 2;
// Status que se pode dar a uma linha de sanção à mão. `situacao` e `motivo`
// são os do motor (js/sancao-estruturada.js).
const SANC_STATUS = [
  { chave: 'em_vigor', rotulo: 'Em vigor', ajuda: 'A sanção está valendo.', situacao: 'aplicada' },
  { chave: 'em_prazo', rotulo: 'Aguardando regularização', ajuda: 'Sanção condicional: o clube ainda está no prazo para regularizar.', situacao: 'em_prazo' },
  { chave: 'regularizada', rotulo: 'Regularizada (sanção caiu)', ajuda: 'O clube regularizou no prazo e a sanção condicional ficou sem efeito.', situacao: 'sem_efeito', motivo: 'cumprimento' },
  { chave: 'recurso', rotulo: 'Retirada em recurso', ajuda: 'A sanção foi afastada no julgamento de um recurso.', situacao: 'sem_efeito', motivo: 'recurso' },
  { chave: 'executada', rotulo: 'Executada', ajuda: 'O clube não regularizou e a sanção foi executada.', situacao: 'executada' },
];
const SANC_STATUS_CHAVES = SANC_STATUS.map((x) => x.chave);

// Aceita objeto ou JSON; devolve { <chave>: status, livre: [{ indice, status }] }
// só com status conhecidos, ou null.
function sancStatusLimpo(valor) {
  let obj = valor;
  if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch (e) { return null; } }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const limpo = {};
  SANC_CHAVES.forEach((k) => { if (SANC_STATUS_CHAVES.includes(obj[k])) limpo[k] = obj[k]; });
  const livre = (Array.isArray(obj.livre) ? obj.livre : []).filter((l) => l && Number.isInteger(l.indice) && SANC_STATUS_CHAVES.includes(l.status)).map((l) => ({ indice: l.indice, status: l.status }));
  if (livre.length) limpo.livre = livre;
  return Object.keys(limpo).length ? limpo : null;
}

// Modo do bloco pela origem do caso.
function sancModoOrigem(origem) {
  const n = normStatus(origem);
  if (n.includes('denuncia')) return 'periodo';
  if (n.includes('omiss')) return 'unico';
  if (n.includes('insolv')) return 'livre'; // "Evento de Insolvência" também contém "solv"
  if (n.includes('solv') || n.includes('monitor')) return 'categorias';
  return 'livre'; // DF e o que mais aparecer
}

function sancCategoriasDoModo(modo) {
  return (SANC_MODOS[modo] || SANC_MODOS.livre).categorias;
}

// 'proposta' (auto), 'aplicada' (acórdão/decisão) ou null (etapa sem sanção).
function sancTipoEtapa(nomeEtapa) {
  const n = normStatus(nomeEtapa);
  if (!n || n.includes('despacho')) return null;
  if (n.includes('auto-de-infracao') || n.includes('auto-infracao')) return 'proposta';
  if (n.includes('acordao') || n.includes('decisao-da-presidencia') || n.includes('decisao-presidencia') || n.includes('indeferimento') || n.includes('reconsidera') || n.includes('plenario')) return 'aplicada';
  return null;
}

// Aceita objeto ou JSON em texto; devolve só as chaves conhecidas e
// preenchidas (e as linhas livres com motivo ou sanção), ou null se vazio.
function sancDetalheLimpo(valor) {
  let obj = valor;
  if (typeof obj === 'string') {
    try { obj = JSON.parse(obj); } catch (e) { return null; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const limpo = {};
  SANC_CHAVES.forEach((k) => {
    const v = String(obj[k] ?? '').trim();
    if (v) limpo[k] = v;
  });
  if (Array.isArray(obj.livre)) {
    const livre = obj.livre.map((l) => ({ motivo: String(l?.motivo ?? '').trim(), sancao: String(l?.sancao ?? '').trim() }))
      .filter((l) => l.motivo || l.sancao);
    if (livre.length) limpo.livre = livre;
  }
  return Object.keys(limpo).length ? limpo : null;
}

function sancDetalheDaLinha(row) {
  return sancDetalheLimpo(row?.sancaoDetalhe ?? row?.sancao_detalhe);
}

// "(i) Exclusão PARF-B" → "Exclusão PARF-B": a numeração dos textos antigos
// marcava a categoria; agora a categoria tem campo próprio.
function sancParteLimpa(parte) {
  return String(parte || '').trim().replace(/^\(\s*[ivxlc]+\s*\)\s*/i, '').trim();
}

function sancPartesDoTexto(texto) {
  return String(texto || '').split('+').map(sancParteLimpa).filter(Boolean);
}

// Textos de sanção do detalhe, na ordem de exibição: Geral primeiro (é onde
// costuma ficar a Advertência), depois as categorias fixas, depois as livres.
function sancTextosDetalhe(det) {
  if (!det) return [];
  const fixas = ['geral', ...SANC_CHAVES.filter((k) => k !== 'geral')].map((k) => det[k]).filter(Boolean);
  return [...fixas, ...(det.livre || []).map((l) => l.sancao)];
}

// Resumo para o campo sancao: cada sanção uma vez.
function sancResumoDetalhe(detalhe) {
  const det = sancDetalheLimpo(detalhe);
  if (!det) return '';
  const vistos = new Set();
  const partes = [];
  sancTextosDetalhe(det).forEach((texto) => sancPartesDoTexto(texto).forEach((p) => {
    const chave = normStatus(p);
    if (vistos.has(chave)) return;
    vistos.add(chave);
    partes.push(p);
  }));
  return partes.join(' + ');
}

// Linhas para exibir: [{ chave, rotulo, curto, valor }]. Categorias fixas na
// ordem conhecida (Geral por último), depois as linhas livres com o motivo
// como rótulo.
function sancLinhasDetalhe(detalhe) {
  const det = sancDetalheLimpo(detalhe);
  if (!det) return [];
  const fixas = SANC_CATEGORIAS.filter((c) => c.chave !== 'geral' && det[c.chave]).map((c) => ({ ...c, valor: det[c.chave] }));
  const livres = (det.livre || []).map((l, i) => ({ chave: `livre:${i}`, rotulo: l.motivo || 'Sem motivo', curto: l.motivo || 'Sem motivo', valor: l.sancao || '—' }));
  const geral = det.geral ? [{ ...SANC_GERAL, valor: det.geral }] : [];
  return [...fixas, ...livres, ...geral];
}

// Sugestões do histórico para um campo, só de etapas do mesmo tipo
// (tipoBaseEtapa, igual ao Objeto):
//   * categoria fixa: primeiro o que já foi usado NESSA categoria, depois as
//     sanções avulsas (inclusive dos textos antigos, partidos no "+");
//   * 'motivo': os motivos das linhas livres;
//   * 'sancao' (linha livre): as sanções avulsas.
// Mais usados primeiro.
function sancSugestoesCategoria(rows, nomeEtapa, categoria) {
  const lista = Array.isArray(rows) ? rows : [];
  const tipo = String(nomeEtapa || '').trim() ? tipoBaseEtapa(nomeEtapa) : '';
  const daCategoria = new Map();
  const avulsas = new Map();
  const somar = (mapa, texto) => {
    const t = String(texto || '').trim();
    if (!t) return;
    const k = normStatus(t);
    const atual = mapa.get(k);
    if (atual) atual.n += 1; else mapa.set(k, { texto: t, n: 1 });
  };
  lista.forEach((row) => {
    if (!sancTipoEtapa(row.etapa)) return;
    if (tipo && tipoBaseEtapa(row.etapa) !== tipo) return;
    const det = sancDetalheDaLinha(row);
    if (det) {
      if (categoria === 'motivo') (det.livre || []).forEach((l) => somar(daCategoria, l.motivo));
      else if (categoria !== 'livre') somar(daCategoria, det[categoria]);
      sancTextosDetalhe(det).forEach((v) => sancPartesDoTexto(v).forEach((p) => somar(avulsas, p)));
    } else {
      sancPartesDoTexto(row.sancao).forEach((p) => somar(avulsas, p));
    }
  });
  const ordenar = (mapa) => Array.from(mapa.values())
    .sort((a, b) => (b.n - a.n) || a.texto.localeCompare(b.texto, 'pt-BR', { sensitivity: 'base' }))
    .map((i) => i.texto);
  if (categoria === 'motivo') return ordenar(daCategoria);
  const primeiras = ordenar(daCategoria);
  const jaTem = new Set(primeiras.map(normStatus));
  return [...primeiras, ...ordenar(avulsas).filter((t) => !jaTem.has(normStatus(t)))];
}

// Auto de Infração do mesmo caso que serve de referência para um acórdão:
// prefere o do mesmo processo (PSS/PSO); entre vários, o mais recente.
function sancAutoDeReferencia(rows, casoBancoId, nomeEtapa) {
  if (casoBancoId === undefined || casoBancoId === null || casoBancoId === '') return null;
  const autos = (Array.isArray(rows) ? rows : []).filter((r) => String(r.caso_banco_id) === String(casoBancoId)
    && sancTipoEtapa(r.etapa) === 'proposta' && (sancDetalheDaLinha(r) || String(r.sancao || '').trim()));
  if (!autos.length) return null;
  const proc = (nome) => { const n = normStatus(nome); return n.includes('pss') ? 'PSS' : n.includes('pso') ? 'PSO' : ''; };
  const alvo = proc(nomeEtapa);
  const mesmos = alvo ? autos.filter((r) => proc(r.etapa) === alvo) : [];
  const candidatos = mesmos.length ? mesmos : autos;
  const ms = (r) => { const m = String(r.dataEnvio || r.dataEtapa || '').match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0; };
  return [...candidatos].sort((a, b) => ms(b) - ms(a))[0];
}

// ---------- exibição (card e histórico) ----------

// HTML da sanção de uma etapa: por categoria quando houver detalhe; senão, o
// texto antigo. `classe` escolhe o visual (card ou histórico).
function sancaoHtmlEtapa(row, classe = 'sancao') {
  const linhas = sancLinhasDetalhe(sancDetalheDaLinha(row));
  if (linhas.length) {
    return `<div class="${classe} sancao-cat">${linhas.map((l) => `<span class="sancao-cat-linha"><span>${esc(l.curto)}</span><strong>${esc(l.valor)}</strong></span>`).join('')}</div>`;
  }
  if (!String(row?.sancao || '').trim()) return '';
  return classe === 'sancao' ? `<p class="sancao">${esc(row.sancao)}</p>` : `<span class="${classe}">${esc(row.sancao)}</span>`;
}

// ---------- formulário ----------

function sancBlocoHtml() {
  return `
          <fieldset class="full sanc-bloco" data-sanc-bloco hidden>
            <legend data-sanc-titulo>Sanção</legend>
            <p class="sanc-ajuda" data-sanc-ajuda></p>
            <div class="sanc-ref-auto" data-sanc-ref-auto hidden></div>
            <p class="sanc-ajuda sanc-ate-ajuda" data-sanc-ate-ajuda hidden><b>Regularizar até:</b> o prazo que a decisão deu ao clube em cada linha. Deixe em branco se não houver prazo. Fica desligado na linha vazia ou só com advertência. Não muda o "Prazo final" da etapa. <b>Status:</b> em <i>Automático</i> o sistema calcula pelas etapas do caso; escolha outro valor quando souber a situação da sanção, por exemplo retirada em recurso ou regularizada pelo clube.</p>
            <div class="sanc-cab" data-sanc-cab hidden><span>Categoria</span><span>Sanção</span><span>Regularizar até</span><span>Status</span></div>
            <div class="sanc-linhas" data-sanc-linhas></div>
            <p class="sanc-resumo" data-sanc-resumo hidden></p>
          </fieldset>`;
}

// Campo "Regularizar até" de uma linha (escondido fora das etapas que
// aplicam sanção).
function sancAteHtml(atributo, rotulo, valor = '') {
  return `<span class="sanc-ate" data-sanc-ate-wrap hidden><input type="date" ${atributo} aria-label="Regularizar até: ${esc(rotulo)}" title="Regularizar até" value="${esc(valor)}"></span>`;
}

// Lista suspensa do status de uma linha.
function sancStatusHtml(atributo, rotulo, valor = '') {
  return `<span class="sanc-status" data-sanc-status-wrap hidden><select ${atributo} aria-label="Status da sanção: ${esc(rotulo)}" title="Status da sanção"><option value="">Automático</option>${SANC_STATUS.map((x) => `<option value="${x.chave}" title="${esc(x.ajuda)}"${x.chave === valor ? ' selected' : ''}>${esc(x.rotulo)}</option>`).join('')}</select></span>`;
}

function sancLinhaFixaHtml(c) {
  return `
      <div class="sanc-linha${c.chave === 'geral' ? ' sanc-linha-geral' : ''}">
        <label class="sanc-rotulo" for="sanc-${c.chave}-${sancSeq}">${esc(c.rotulo)}</label>
        <span class="sanc-campo">
          <input type="text" id="sanc-${c.chave}-${sancSeq}" name="sanc_${c.chave}" data-sanc-cat="${c.chave}" data-sugestoes="sancao:${c.chave}" data-sugestoes-partes autocomplete="off" placeholder="${c.chave === 'geral' ? 'Ex.: Advertência, Arquivamento' : c.chave === 'omissao' ? 'Ex.: Advertência + Multa 20k' : 'Nenhuma'}">
          <small class="sanc-ref" data-sanc-ref="${c.chave}" hidden></small>
        </span>
        ${sancAteHtml(`data-sanc-ate="${c.chave}"`, c.rotulo)}
        ${sancStatusHtml(`data-sanc-status="${c.chave}"`, c.rotulo)}
      </div>`;
}
let sancSeq = 0;

function sancLinhaLivreHtml(i, motivo = '', sancao = '', ate = '', status = '') {
  return `
      <div class="sanc-linha sanc-linha-livre" data-sanc-livre="${i}">
        <span class="sanc-campo">
          <input type="text" data-sanc-livre-motivo data-sugestoes="sancao:motivo" autocomplete="off" placeholder="Motivo (ex.: Atraso na entrega das DFs)" aria-label="Motivo da sanção" value="${esc(motivo)}">
        </span>
        <span class="sanc-campo">
          <input type="text" data-sanc-livre-sancao data-sugestoes="sancao:livre" data-sugestoes-partes autocomplete="off" placeholder="Sanção" aria-label="Sanção" value="${esc(sancao)}">
        </span>
        ${sancAteHtml('data-sanc-livre-ate', motivo || `linha ${i + 1}`, ate)}
        ${sancStatusHtml('data-sanc-livre-status', motivo || `linha ${i + 1}`, status)}
        <button type="button" class="icon-btn sanc-remover" data-sanc-remover title="Remover linha" aria-label="Remover linha">×</button>
      </div>`;
}

function sancLivreRodapeHtml() {
  return `<div class="sanc-livre-acoes"><button type="button" class="mini-action" data-sanc-adicionar>+ Adicionar linha</button></div>`;
}

const SANC_AJUDA = {
  categorias: 'Preencha só as categorias com sanção. Mais de uma sanção na mesma categoria: separe com <b>+</b>. Escolha na lista padrão que abre ao clicar no campo.',
  periodo: 'Caso de Denúncia: informe a sanção conforme o atraso seja do período transitório ou da aplicação plena. Mais de uma: separe com <b>+</b>.',
  unico: 'Caso de Omissão: a sanção recai sobre a própria omissão. Mais de uma: separe com <b>+</b>.',
  livre: 'Uma linha por motivo: o que gerou a sanção à esquerda, a sanção à direita. Adicione quantas linhas precisar.',
};

function sancCampos(form) {
  return Array.from(form?.querySelectorAll('[data-sanc-cat]') || []);
}

function sancLinhasLivres(form) {
  return Array.from(form?.querySelectorAll('[data-sanc-livre]') || []).map((el) => ({
    motivo: el.querySelector('[data-sanc-livre-motivo]')?.value || '',
    sancao: el.querySelector('[data-sanc-livre-sancao]')?.value || '',
    ate: el.querySelector('[data-sanc-livre-ate]')?.value || '',
    status: el.querySelector('[data-sanc-livre-status]')?.value || '',
  }));
}

// A linha pede prazo? Só quando tem alguma sanção além da advertência (e não
// é só arquivamento, indeferimento ou "sem sanção").
function sancLinhaPedePrazo(texto) {
  const t = String(texto || '').trim();
  if (!t) return false;
  if (typeof sxLerTexto === 'function') return sxLerTexto(t).itens.some((it) => it.tipo !== 'advertencia');
  return sancPartesDoTexto(t).some((p) => !/^(advert|arquiv|indefer|sem-sanc)/.test(normStatus(p)));
}

// "Regularizar até" do formulário: { <chave>: data, livre: [{ indice, ate }] }
// ou null. Só as linhas ligadas e preenchidas; o índice das livres conta só
// as linhas preenchidas (o mesmo de sancao_detalhe.livre).
function lerPrazosDoForm(form) {
  const area = form?.querySelector('[data-sanc-linhas]');
  if (!area || area.dataset.sancComPrazo !== '1') return null;
  const obj = {};
  area.querySelectorAll('[data-sanc-ate]').forEach((campo) => { if (!campo.disabled && campo.value) obj[campo.dataset.sancAte] = campo.value; });
  const livre = [];
  sancLinhasLivres(form).filter((l) => l.motivo.trim() || l.sancao.trim()).forEach((l, indice) => { if (l.ate && sancLinhaPedePrazo(l.sancao)) livre.push({ indice, ate: l.ate }); });
  if (livre.length) obj.livre = livre;
  return Object.keys(obj).length ? obj : null;
}

// Status do formulário, no formato de sancao_status, ou null. Só das linhas
// com sanção e fora do "Automático".
function lerStatusDoForm(form) {
  const area = form?.querySelector('[data-sanc-linhas]');
  if (!area || area.dataset.sancComPrazo !== '1') return null;
  const obj = {};
  area.querySelectorAll('[data-sanc-status]').forEach((campo) => { if (!campo.disabled && campo.value) obj[campo.dataset.sancStatus] = campo.value; });
  const livre = [];
  sancLinhasLivres(form).filter((l) => l.motivo.trim() || l.sancao.trim()).forEach((l, indice) => { if (l.status && l.sancao.trim()) livre.push({ indice, status: l.status }); });
  if (livre.length) obj.livre = livre;
  return sancStatusLimpo(obj);
}

// Liga ou desliga o "Regularizar até" de cada linha conforme o texto.
function sancAtualizarCamposAte(form) {
  const area = form?.querySelector('[data-sanc-linhas]');
  if (!area) return;
  const comPrazo = area.dataset.sancComPrazo === '1';
  area.classList.toggle('com-prazo', comPrazo);
  const cab = form.querySelector('[data-sanc-cab]');
  if (cab) cab.hidden = !comPrazo;
  const ajuda = form.querySelector('[data-sanc-ate-ajuda]');
  if (ajuda) ajuda.hidden = !comPrazo;
  area.querySelectorAll('[data-sanc-ate-wrap]').forEach((wrap) => {
    wrap.hidden = !comPrazo;
    const linha = wrap.closest('.sanc-linha');
    const texto = linha?.querySelector('[data-sanc-cat],[data-sanc-livre-sancao]')?.value || '';
    const campo = wrap.querySelector('input');
    const pede = comPrazo && sancLinhaPedePrazo(texto);
    if (campo) { campo.disabled = !pede; campo.title = pede ? 'Regularizar até' : 'Sem prazo: a linha está vazia ou só tem advertência'; }
  });
  // O status vale para qualquer linha com sanção (a advertência também pode
  // ser retirada em recurso).
  area.querySelectorAll('[data-sanc-status-wrap]').forEach((wrap) => {
    wrap.hidden = !comPrazo;
    const texto = wrap.closest('.sanc-linha')?.querySelector('[data-sanc-cat],[data-sanc-livre-sancao]')?.value || '';
    const campo = wrap.querySelector('select');
    if (campo) { campo.disabled = !(comPrazo && texto.trim()); campo.classList.toggle('manual', !campo.disabled && !!campo.value); }
  });
}

function lerDetalheDoForm(form) {
  const obj = {};
  sancCampos(form).forEach((campo) => { obj[campo.dataset.sancCat] = campo.value; });
  obj.livre = sancLinhasLivres(form);
  return sancDetalheLimpo(obj);
}

// { visivel, detalhe, resumo }: o que o submit grava.
function lerBlocoSancao(form) {
  const bloco = form?.querySelector('[data-sanc-bloco]');
  const visivel = !!bloco && !bloco.hidden;
  const detalhe = visivel ? lerDetalheDoForm(form) : null;
  return { visivel, detalhe, resumo: detalhe ? sancResumoDetalhe(detalhe) : '', prazos: visivel && detalhe ? lerPrazosDoForm(form) : null, status: visivel && detalhe ? lerStatusDoForm(form) : null };
}

function atualizarResumoSancao(form) {
  const el = form?.querySelector('[data-sanc-resumo]');
  if (!el) return;
  const detalhe = lerDetalheDoForm(form);
  const resumo = sancResumoDetalhe(detalhe);
  // Com lista padrão salva, avisa (sem bloquear) o que foi digitado fora dela.
  const listaSalva = typeof sancListaEstado !== 'undefined' && sancListaEstado.salva ? sancListaEstado.salva.itens : null;
  const fora = listaSalva && detalhe && typeof sancListaForaDoPadrao === 'function' ? sancListaForaDoPadrao(sancTextosDetalhe(sancDetalheLimpo(detalhe)), listaSalva) : [];
  el.hidden = !resumo;
  el.innerHTML = resumo ? `<b>Resumo nos painéis</b> ${esc(resumo)}${fora.length ? `<span class="sanc-fora">Fora da lista padrão: ${esc(fora.join(', '))}. Confira a grafia ou inclua em Administração › Listas suspensas.</span>` : ''}` : '';
}

function sancCasoBancoIdDoForm(form) {
  return form?.caso_id?.value || '';
}

// Origem do caso escolhido no formulário: pela lista de casos do select ou,
// na falta, pelas etapas já carregadas do caso.
function sancOrigemDoForm(form) {
  const id = sancCasoBancoIdDoForm(form);
  if (!id) return '';
  const casos = typeof casosDisponiveis !== 'undefined' && Array.isArray(casosDisponiveis) ? casosDisponiveis : [];
  const caso = casos.find((c) => String(c.id) === String(id));
  if (caso?.origem) return caso.origem;
  const rows = typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
  return rows.find((r) => String(r.caso_banco_id) === String(id) && r.origem)?.origem || '';
}

// (Re)monta as linhas do bloco para o modo, mantendo o que já estava digitado
// nas chaves que continuam existindo. `det` preenche a partir de um registro.
function montarLinhasSancao(form, modo, det, prazos, status) {
  const area = form?.querySelector('[data-sanc-linhas]');
  if (!area) return;
  const atual = det || lerDetalheDoForm(form) || {};
  // Datas: as do registro (ao editar) ou as já digitadas.
  const datas = {};
  if (prazos) {
    Object.keys(prazos).forEach((k) => { if (k !== 'livre') datas[k] = prazos[k]; });
    (Array.isArray(prazos.livre) ? prazos.livre : []).forEach((l) => { datas[`livre:${l.indice}`] = l.ate; });
  } else {
    area.querySelectorAll('[data-sanc-ate]').forEach((campo) => { if (campo.value) datas[campo.dataset.sancAte] = campo.value; });
    sancLinhasLivres(form).filter((l) => l.motivo.trim() || l.sancao.trim()).forEach((l, i) => { if (l.ate) datas[`livre:${i}`] = l.ate; });
  }
  // Status: os do registro ou os já escolhidos.
  const situ = {};
  if (status) {
    Object.keys(status).forEach((k) => { if (k !== 'livre') situ[k] = status[k]; });
    (Array.isArray(status.livre) ? status.livre : []).forEach((l) => { situ[`livre:${l.indice}`] = l.status; });
  } else {
    area.querySelectorAll('[data-sanc-status]').forEach((campo) => { if (campo.value) situ[campo.dataset.sancStatus] = campo.value; });
    sancLinhasLivres(form).filter((l) => l.motivo.trim() || l.sancao.trim()).forEach((l, i) => { if (l.status) situ[`livre:${i}`] = l.status; });
  }
  area.dataset.sancModo = modo;
  sancSeq += 1;
  const cats = sancCategoriasDoModo(modo);
  let html = cats.map(sancLinhaFixaHtml).join('');
  if (modo === 'livre') {
    const livres = (atual.livre && atual.livre.length) ? atual.livre.slice() : [];
    while (livres.length < SANC_LIVRE_MIN) livres.push({ motivo: '', sancao: '' });
    html += livres.map((l, i) => sancLinhaLivreHtml(i, l.motivo, l.sancao, datas[`livre:${i}`] || '', situ[`livre:${i}`] || '')).join('') + sancLivreRodapeHtml();
  }
  area.innerHTML = html;
  cats.forEach((c) => {
    const campo = area.querySelector(`[data-sanc-cat="${c.chave}"]`); if (campo && atual[c.chave]) campo.value = atual[c.chave];
    const data = area.querySelector(`[data-sanc-ate="${c.chave}"]`); if (data && datas[c.chave]) data.value = datas[c.chave];
    const st = area.querySelector(`[data-sanc-status="${c.chave}"]`); if (st && situ[c.chave]) st.value = situ[c.chave];
  });
  sancAtualizarCamposAte(form);
  if (typeof ligarSugestoesEtapa === 'function') ligarSugestoesEtapa(form);
}

function sancAdicionarLinhaLivre(form, motivo = '', sancao = '') {
  const area = form?.querySelector('[data-sanc-linhas]');
  const rodape = area?.querySelector('.sanc-livre-acoes');
  if (!area || !rodape) return;
  const i = area.querySelectorAll('[data-sanc-livre]').length;
  rodape.insertAdjacentHTML('beforebegin', sancLinhaLivreHtml(i, motivo, sancao));
  sancAtualizarCamposAte(form);
  if (typeof ligarSugestoesEtapa === 'function') ligarSugestoesEtapa(form);
  area.querySelector(`[data-sanc-livre="${i}"] [data-sanc-livre-motivo]`)?.focus();
}

function sancRemoverLinhaLivre(form, botao) {
  const linha = botao.closest('[data-sanc-livre]');
  const area = form?.querySelector('[data-sanc-linhas]');
  if (!linha || !area) return;
  if (area.querySelectorAll('[data-sanc-livre]').length <= 1) {
    linha.querySelectorAll('input').forEach((i) => { i.value = ''; });
  } else {
    linha.remove();
  }
  sancAtualizarCamposAte(form);
  atualizarResumoSancao(form);
}

// Mostra/esconde o bloco conforme o nome da etapa, monta as linhas conforme a
// origem do caso e, no acórdão, mostra a sanção proposta no Auto de Infração.
function atualizarBlocoSancao(form, det, prazos, status) {
  const bloco = form?.querySelector('[data-sanc-bloco]');
  if (!bloco) return;
  const nome = form.nome_etapa?.value || '';
  const tipo = sancTipoEtapa(nome);
  bloco.hidden = !tipo;
  const origem = sancOrigemDoForm(form);
  const modo = sancModoOrigem(origem);
  const area = bloco.querySelector('[data-sanc-linhas]');
  // "Regularizar até" só onde a sanção é aplicada (não no Auto de Infração
  // nem na Decisão de Indeferimento).
  if (area) area.dataset.sancComPrazo = tipo === 'aplicada' && !normStatus(nome).includes('indeferimento') ? '1' : '';
  if (det !== undefined || area?.dataset.sancModo !== modo) montarLinhasSancao(form, modo, det || undefined, prazos, status);
  else sancAtualizarCamposAte(form);

  const titulo = bloco.querySelector('[data-sanc-titulo]');
  if (titulo) titulo.textContent = `${tipo === 'aplicada' ? 'Sanção aplicada' : 'Sanção proposta'} · ${SANC_MODOS[modo].rotulo}${origem ? ` (${origem})` : ''}`;
  const ajuda = bloco.querySelector('[data-sanc-ajuda]');
  if (ajuda) ajuda.innerHTML = SANC_AJUDA[modo];

  const refAuto = bloco.querySelector('[data-sanc-ref-auto]');
  const refs = bloco.querySelectorAll('[data-sanc-ref]');
  refs.forEach((r) => { r.hidden = true; r.textContent = ''; });
  if (refAuto) { refAuto.hidden = true; refAuto.innerHTML = ''; }
  if (tipo === 'aplicada' && refAuto) {
    const rows = typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
    const auto = sancAutoDeReferencia(rows, sancCasoBancoIdDoForm(form), nome);
    if (auto) {
      const detAuto = sancDetalheDaLinha(auto);
      const quando = auto.dataEnvio || auto.dataEtapa || '';
      refAuto.innerHTML = `<span>Proposta no ${esc(auto.etapa || 'Auto de Infração')}${quando ? ` (${esc(quando)})` : ''}:</span> <strong>${esc(detAuto ? sancResumoDetalhe(detAuto) : auto.sancao)}</strong>`
        + (detAuto ? ' <button type="button" class="mini-action" data-sanc-copiar>Copiar proposta</button>' : '');
      refAuto.hidden = false;
      if (detAuto) {
        refs.forEach((r) => {
          const v = detAuto[r.dataset.sancRef];
          if (v) { r.textContent = `Proposta: ${v}`; r.hidden = false; }
        });
      }
    }
  }
  atualizarResumoSancao(form);
  if (typeof atualizarBlocoCertificacao === 'function') atualizarBlocoCertificacao(form);
}

function limparBlocoSancao(form) {
  atualizarBlocoSancao(form, {}, {}, {});
  atualizarBlocoCertificacao(form, []);
}

// Preenche ao editar. Etapa antiga (só texto) vai inteira para "Geral" ou,
// no modo livre, para a sanção da primeira linha.
function preencherBlocoSancao(form, registro) {
  let det = sancDetalheDaLinha(registro);
  // Decisão de Indeferimento sem sanção escrita: o desfecho é "Arquivado".
  const texto = String(registro?.sancao || '').trim() || (normStatus(registro?.etapa).includes('indeferimento') ? 'Arquivado' : '');
  if (!det && texto) {
    const modo = sancModoOrigem(sancOrigemDoForm(form));
    det = modo === 'livre' ? { livre: [{ motivo: '', sancao: texto }] } : modo === 'unico' ? { omissao: texto } : { geral: texto };
  }
  let prazos = registro?.sancaoPrazos ?? registro?.sancao_prazos ?? null;
  if (typeof prazos === 'string') { try { prazos = JSON.parse(prazos); } catch (e) { prazos = null; } }
  atualizarBlocoSancao(form, det || {}, prazos && typeof prazos === 'object' ? prazos : {}, sancStatusLimpo(registro?.sancaoStatus ?? registro?.sancao_status) || {});
  atualizarBlocoCertificacao(form, registro?.certificacaoCategorias ?? registro?.certificacao_categorias ?? []);
}

function copiarPropostaDoAuto(form) {
  const rows = typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
  const auto = sancAutoDeReferencia(rows, sancCasoBancoIdDoForm(form), form.nome_etapa?.value || '');
  const det = sancDetalheDaLinha(auto);
  if (!det) return;
  // Só preenche o que está vazio: não apaga o que já foi digitado.
  sancCampos(form).forEach((campo) => {
    if (!campo.value.trim() && det[campo.dataset.sancCat]) campo.value = det[campo.dataset.sancCat];
  });
  if (det.livre && form.querySelector('[data-sanc-linhas]')?.dataset.sancModo === 'livre') {
    const existentes = sancLinhasLivres(form).filter((l) => l.motivo || l.sancao);
    if (!existentes.length) montarLinhasSancao(form, 'livre', { livre: det.livre });
    else det.livre.forEach((l) => { if (!existentes.some((e) => normStatus(e.motivo) === normStatus(l.motivo))) sancAdicionarLinhaLivre(form, l.motivo, l.sancao); });
  }
  atualizarResumoSancao(form);
}

// Liga os eventos do bloco. Idempotente.
function ligarBlocoSancao(form) {
  if (!form || form.dataset.sancLigado) return;
  form.dataset.sancLigado = '1';
  form.addEventListener('input', (e) => {
    const t = e.target;
    if (t?.dataset && ('sancCat' in t.dataset || 'sancLivreMotivo' in t.dataset || 'sancLivreSancao' in t.dataset)) { atualizarResumoSancao(form); sancAtualizarCamposAte(form); }
    if (t?.name === 'nome_etapa') atualizarBlocoSancao(form);
  });
  form.addEventListener('change', (e) => {
    if (e.target?.name === 'caso_id' || e.target?.name === 'nome_etapa') atualizarBlocoSancao(form);
    if (e.target?.dataset && 'certCat' in e.target.dataset) certMarcar(form, e.target);
    if (e.target?.dataset && ('sancStatus' in e.target.dataset || 'sancLivreStatus' in e.target.dataset)) sancAtualizarCamposAte(form);
  });
  form.addEventListener('click', (e) => {
    if (e.target?.closest?.('[data-sanc-copiar]')) { e.preventDefault(); copiarPropostaDoAuto(form); }
    else if (e.target?.closest?.('[data-sanc-adicionar]')) { e.preventDefault(); sancAdicionarLinhaLivre(form); }
    else if (e.target?.closest?.('[data-sanc-remover]')) { e.preventDefault(); sancRemoverLinhaLivre(form, e.target.closest('[data-sanc-remover]')); }
  });
}

// ---------- Certificações: a que categorias se referem ----------

function certBlocoHtml() {
  return `
          <fieldset class="full sanc-bloco cert-bloco" data-cert-bloco hidden>
            <legend data-cert-titulo>Categorias certificadas</legend>
            <p class="sanc-ajuda" data-cert-ajuda></p>
            <div class="cert-opcoes" data-cert-opcoes></div>
          </fieldset>`;
}

function certEhCertificacao(nome) {
  const n = normStatus(nome);
  return n.includes('certifica') && n.includes('cumpriment');
}

// Última decisão do caso com sanção por categoria (para mostrar o que cada
// linha tinha e, no modo livre, quais linhas existem).
function certDecisaoDeReferencia(form) {
  const id = sancCasoBancoIdDoForm(form);
  const rows = typeof dadosFluxograma !== 'undefined' && Array.isArray(dadosFluxograma) ? dadosFluxograma : [];
  const editando = form.id?.value ? String(form.id.value) : '';
  const decisoes = rows.filter((r) => String(r.caso_banco_id) === String(id) && String(r.etapa_banco_id) !== editando && sancTipoEtapa(r.etapa) === 'aplicada' && sancDetalheDaLinha(r));
  return decisoes.sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0)).pop() || null;
}

// Opções: as categorias do modo de origem do caso (ou as linhas livres da
// decisão), mais "Todas".
function certOpcoes(form) {
  const modo = sancModoOrigem(sancOrigemDoForm(form));
  const ref = certDecisaoDeReferencia(form);
  const det = ref ? sancDetalheDaLinha(ref) : null;
  if (modo === 'livre') {
    return { modo, ref, opcoes: ((det && det.livre) || []).filter((l) => l.sancao).map((l, i) => ({ chave: `livre:${i}`, rotulo: l.motivo || `Linha ${i + 1}`, texto: l.sancao })) };
  }
  return { modo, ref, opcoes: sancCategoriasDoModo(modo).map((c) => ({ chave: c.chave, rotulo: c.rotulo, texto: det ? det[c.chave] || '' : '' })) };
}

function atualizarBlocoCertificacao(form, marcadas) {
  const bloco = form?.querySelector('[data-cert-bloco]');
  if (!bloco) return;
  const nome = form.nome_etapa?.value || '';
  const visivel = certEhCertificacao(nome);
  bloco.hidden = !visivel;
  if (!visivel) return;
  let lista = marcadas;
  if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch (e) { lista = []; } }
  const atuais = Array.isArray(lista) ? lista.map(String) : Array.from(bloco.querySelectorAll('[data-cert-cat]:checked')).map((c) => c.value);
  const { opcoes, ref } = certOpcoes(form);
  const descumpre = normStatus(nome).includes('descumpriment');
  const titulo = bloco.querySelector('[data-cert-titulo]');
  if (titulo) titulo.textContent = descumpre ? 'Categorias descumpridas' : 'Categorias cumpridas';
  const ajuda = bloco.querySelector('[data-cert-ajuda]');
  if (ajuda) {
    ajuda.innerHTML = `Marque as categorias a que esta certificação se refere. ${descumpre ? 'Só as sanções condicionais dessas linhas seguem para execução.' : 'Só as sanções condicionais dessas linhas ficam sem efeito por cumprimento.'} As outras linhas continuam como estão. Sem nada marcado, ou com <b>Todas</b>, vale para o processo todo.`
      + (ref ? ` <span class="cert-ref">Decisão de referência: ${esc(ref.etapa)}${ref.id ? ` ${esc(ref.id)}` : ''}.</span>` : '');
  }
  const todas = atuais.includes('todas');
  const caixa = (chave, rotulo, texto) => `<label class="cert-opcao${texto ? '' : ' sem-sancao'}"><input type="checkbox" value="${esc(chave)}" data-cert-cat${atuais.includes(chave) || (todas && chave === 'todas') ? ' checked' : ''}><span><b>${esc(rotulo)}</b>${texto ? `<small>${esc(texto)}</small>` : chave === 'todas' ? '<small>vale para o processo todo</small>' : '<small>sem sanção nesta linha</small>'}</span></label>`;
  const area = bloco.querySelector('[data-cert-opcoes]');
  area.innerHTML = caixa('todas', 'Todas', '') + (opcoes.length ? opcoes.map((o) => caixa(o.chave, o.rotulo, o.texto)).join('') : '<p class="sanc-ajuda">A decisão do caso não tem linhas por motivo: a certificação vale para o processo todo.</p>');
}

// "Todas" desmarca as outras, e qualquer outra desmarca "Todas".
function certMarcar(form, caixa) {
  const bloco = form?.querySelector('[data-cert-bloco]');
  if (!bloco || !caixa.checked) return;
  bloco.querySelectorAll('[data-cert-cat]').forEach((c) => { if (c !== caixa && (caixa.value === 'todas' || c.value === 'todas')) c.checked = false; });
}

// { visivel, categorias: null | ['todas'] | [chaves] }
function lerBlocoCertificacao(form) {
  const bloco = form?.querySelector('[data-cert-bloco]');
  const visivel = !!bloco && !bloco.hidden;
  if (!visivel) return { visivel, categorias: null };
  const marcadas = Array.from(bloco.querySelectorAll('[data-cert-cat]:checked')).map((c) => c.value);
  return { visivel, categorias: marcadas.includes('todas') ? ['todas'] : (marcadas.length ? marcadas : null) };
}
