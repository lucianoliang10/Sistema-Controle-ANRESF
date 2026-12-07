// Sanções estruturadas.
//
// O campo `sancao` das etapas é texto livre: a mesma sanção aparece com vários
// nomes ("Advertência", "Advertência Pública"), as combinações viram uma
// categoria só e os separadores variam ("+", ";", espaço). Este módulo lê esse
// texto e devolve uma lista de itens com forma fixa:
//   { tipo, modalidade, valor, prazo, situacao }
//   * tipo: advertencia | multa | transfer_ban | exclusao_parfb |
//     retencao_receitas | deducao_pontos (lista fechada, SX_TIPOS);
//   * modalidade: direta | condicional ("prospectivo": vale só se o clube não
//     regularizar no prazo);
//   * valor: em reais na multa; número de pontos na dedução de pontos;
//   * prazo: texto ("45 dias corridos"), quando o texto da etapa traz;
//   * situacao: aplicada | em_prazo | executada | sem_efeito (gravações
//     antigas podem trazer "cumprida", que continua aceita).
// Desfecho sem sanção não é item: vai em `desfecho` (arquivamento |
// indeferimento | sem_sancao).
//
// O texto `sancao` continua sendo a fonte e nunca é alterado. Uma etapa pode
// ter a leitura gravada nas colunas `sancoes`, `desfecho` e `sancoes_fonte`
// (ver a tela Administração › Listas suspensas). A gravação só vale enquanto o
// texto da etapa for o mesmo que ela leu (`sancoes_fonte`): se alguém mudar o
// texto depois, a etapa volta a ser lida do texto.
//
// A SITUAÇÃO depende do processo inteiro e muda com o tempo, então é sempre
// recalculada na leitura (sxResolverCaso, mais abaixo):
//   * item direto da decisão de 1ª instância → aplicada (em vigor);
//   * item condicional → em_prazo, até o processo ter
//       - execução (Ordem de Cumprimento, ou Decisão da Presidência que
//         executa a medida) → executada;
//       - cumprimento (Decisão da Presidência após a Certificação de
//         Cumprimento) → sem_efeito, motivo cumprimento (continua contando);
//   * recurso que afasta → sem_efeito, motivo recurso (deixa de contar).
// Sanção "prevista" (decisão ainda não finalizada, ou texto com "prevista")
// não conta como aplicada.
//
// Órgão, turma e relator são de cada decisão (sxRelatoriaDecisao,
// sxOrgaoDaDecisao).
//
// Usa funções globais de js/panels/operacional.js (ehAcordao,
// processosSancionadoresDoCaso...) e de js/arrecadacao.js; a leitura do texto
// (sxLerTexto) não depende de nada e roda em qualquer lugar.

const SX_TIPOS = {
  advertencia: { rotulo: 'Advertência', plural: 'Advertências' },
  multa: { rotulo: 'Multa', plural: 'Multas' },
  transfer_ban: { rotulo: 'Transfer ban', plural: 'Transfer ban' },
  exclusao_parfb: { rotulo: 'Exclusão do PARF-B', plural: 'Exclusões do PARF-B' },
  retencao_receitas: { rotulo: 'Retenção de receitas', plural: 'Retenções de receitas' },
  deducao_pontos: { rotulo: 'Dedução de pontos', plural: 'Deduções de pontos' },
};
const SX_ORDEM_TIPOS = Object.keys(SX_TIPOS);
const SX_MODALIDADES = ['direta', 'condicional'];
// Da mais forte para a mais fraca: quando um processo tem o mesmo tipo em mais
// de uma situação, vale a primeira desta lista.
const SX_SITUACOES = {
  executada: 'Executada',
  aplicada: 'Em vigor',
  em_prazo: 'Condicional em prazo',
  sem_efeito: 'Sem efeito',
};
// Por que a sanção ficou sem efeito: afastada em recurso, cumprida pelo
// clube (Decisão da Presidência após a Certificação de Cumprimento) ou
// decisão substituída por outra de 1ª instância do mesmo processo.
const SX_MOTIVOS_SEM_EFEITO = { recurso: 'afastada em recurso', cumprimento: 'cumprida pelo clube', substituida: 'decisão substituída' };
const SX_ORDEM_SITUACOES = Object.keys(SX_SITUACOES);
// Situações que fazem do processo um "processo com sanção" (a decisão aplicou
// sanção; o que aconteceu depois não apaga isso).
const SX_SITUACOES_COM_SANCAO = ['executada', 'aplicada', 'em_prazo'];
// A sanção nasceu na decisão de 1ª instância e continua de pé (mesmo que já
// cumprida pelo clube). Afastada em recurso não conta.
function sxItemConta(it) { return !!it && (SX_SITUACOES_COM_SANCAO.includes(it.situacao) || (it.situacao === 'sem_efeito' && it.motivo === 'cumprimento')); }
const SX_DESFECHOS = { arquivamento: 'Arquivamento', indeferimento: 'Indeferimento', sem_sancao: 'Sem sanção' };

// Relatores e turmas. Quando o acórdão não traz a turma, ela sai daqui.
const SX_RELATORES = [
  { nome: 'Cesar Grafietti', turma: '1ª Turma' },
  { nome: 'José Fausto Moreira Filho', turma: '1ª Turma' },
  { nome: 'Igor Mauler Santiago', turma: '2ª Turma' },
  { nome: 'Vantuil Gonçalves Junior', turma: '2ª Turma' },
  { nome: 'Pedro Henrique Martins de Araújo Filho', turma: '2ª Turma' },
];
const SX_ORGAOS = ['1ª Turma', '2ª Turma', 'Presidência', 'Plenário', 'Turma não informada'];

// Rótulos de relatoria quando não há relator.
const SX_RELATORIA = {
  presidencia: 'Sem relatoria – Presidência',
  pss_sumario: 'Sem relatoria – PSS sumário',
  nao_registrado: 'Relator não registrado',
  aguardando: 'Aguardando distribuição',
};
const SX_PAPEIS = { primeira: '1ª instância', recurso: 'Recurso', execucao: 'Execução', cumprimento: 'Cumprimento' };

// ---------- leitura do texto ----------

// Mesmo tamanho do texto original: minúsculas, sem acento, e tudo que não é
// letra ou número vira espaço. Permite achar uma palavra na chave e recortar o
// mesmo trecho no texto original (para ler o "R$ 100.000,00").
function sxChaveFixa(texto) {
  return String(texto === null || texto === undefined ? '' : texto).split('').map((ch) => {
    const base = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    return /^[a-z0-9]$/.test(base) ? base : ' ';
  }).join('');
}
function sxChave(texto) { return sxChaveFixa(texto).replace(/\s+/g, ' ').trim(); }

const SX_PADROES = [
  ['advertencia', /\badvert[a-z]*/g],
  ['multa', /\bmultas?\b/g],
  ['transfer_ban', /\btransfer\s?ban[a-z]*/g],
  ['exclusao_parfb', /\b(?:exclus[a-z]*\s+(?:d[oa]s?\s+)?)?parf\s?b?\b/g],
  ['retencao_receitas', /\breten[a-z]*\s+(?:d[aeo]s?\s+)?receit[a-z]*/g],
  ['deducao_pontos', /\b(?:dedu[a-z]*|perda|subtra[a-z]*)\s+(?:de\s+)?(?:\d+\s+)?pontos?\b/g],
];
const SX_PADROES_DESFECHO = [
  ['indeferimento', /\bindefer[a-z]*/],
  ['arquivamento', /\barquiv[a-z]*/],
  ['sem_sancao', /\bsem\s+sanc[a-z]*/],
];
const SX_CONDICIONAL = /\b(?:prospectiv|condiciona)[a-z]*/;
const SX_CONDICIONAL_PLURAL = /\b(?:prospectiv(?:os|as)|condiciona(?:is|dos|das))\b/;
const SX_PREVISTA = /\bprevist[ao]s?\b/;

// Número escrito em português: "100.000,00", "100000", "1,5" (com "mil" ou
// "milhões" depois, se houver).
function sxNumero(texto, escala) {
  let t = String(texto || '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  const e = String(escala || '').toLowerCase();
  const mult = /^mil$|^k$/.test(e) ? 1e3 : (/^mi/.test(e) ? 1e6 : 1);
  return Math.round(n * mult * 100) / 100;
}

// Valor em reais de um trecho: primeiro o que vem depois de "R$"; senão, o
// primeiro número que não seja de dias, meses, pontos ou percentual.
function sxValor(trecho) {
  const t = String(trecho || '').replace(/\s+/g, ' ');
  const comCifrao = t.match(/R\$\s*(\d[\d.]*(?:,\d{1,2})?)\s*(mil|milh(?:õ|o)es|milh(?:ã|a)o|mi|k)?\b/i);
  if (comCifrao) return sxNumero(comCifrao[1], comCifrao[2]);
  const re = /(?<![\d.,])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)(?![\d])\s*(mil|milh(?:õ|o)es|milh(?:ã|a)o|mi|k)?\b/gi;
  for (const m of t.matchAll(re)) {
    const depois = t.slice(m.index + m[0].length);
    if (/^\s*(?:\(|dias?\b|m[eê]s|meses|pontos?\b|%|ano)/i.test(depois)) continue;
    const v = sxNumero(m[1], m[2]);
    if (v) return v;
  }
  return null;
}

// "45 dias corridos", "10 dias úteis", "6 meses". Aceita o número por extenso
// entre parênteses: "45 (quarenta e cinco) dias corridos".
function sxPrazo(chave) {
  const extenso = '(?:um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|e)';
  const m = String(chave || '').match(new RegExp(`\\b(\\d+)\\s+(?:${extenso}\\s+){0,6}(dias?|mes|meses)\\b(?:\\s+(uteis|corridos))?`));
  if (!m) return '';
  const unidade = m[2].startsWith('dia') ? (m[1] === '1' ? 'dia' : 'dias') : (m[1] === '1' ? 'mês' : 'meses');
  return [m[1], unidade, m[3] === 'uteis' ? 'úteis' : m[3] || ''].filter(Boolean).join(' ');
}

// Lê um texto de sanção. Devolve:
//   { texto, itens, desfecho, prevista, naoReconhecido, notas }
// `naoReconhecido`: trechos que não são nenhum tipo nem desfecho.
function sxLerTexto(texto) {
  const original = String(texto === null || texto === undefined ? '' : texto).replace(/\s+/g, ' ').trim();
  const r = { texto: original, itens: [], desfecho: null, prevista: false, naoReconhecido: [], notas: [] };
  if (!original) return r;
  if (SX_PREVISTA.test(sxChave(original))) r.prevista = true;
  const desfechos = [];
  original.split(/\s*[+;\n]\s*|\s+\/\s+|\s+[–—]\s+/).map((p) => p.trim()).filter(Boolean).forEach((pedaco) => {
    const k = sxChaveFixa(pedaco);
    const achados = [];
    SX_PADROES.forEach(([tipo, re]) => { for (const m of k.matchAll(re)) achados.push({ tipo, ini: m.index }); });
    achados.sort((a, b) => a.ini - b.ini);
    SX_PADROES_DESFECHO.forEach(([d, re]) => { if (re.test(k)) desfechos.push(d); });
    if (!achados.length) {
      const sobra = sxChave(pedaco).replace(/\b(?:[ivxlc]+|e|de|da|do|com|sem|previst[ao]s?|prospectiv[a-z]*)\b/g, '').trim();
      if (sobra && !SX_PADROES_DESFECHO.some(([, re]) => re.test(k))) r.naoReconhecido.push(pedaco);
      return;
    }
    // "Multa e Transferban prospectivos": o plural vale para todos do trecho.
    const plural = SX_CONDICIONAL_PLURAL.test(k);
    achados.forEach((a, i) => {
      const fim = i + 1 < achados.length ? achados[i + 1].ini : pedaco.length;
      const ks = k.slice(a.ini, fim);
      const condicional = SX_CONDICIONAL.test(ks) || (plural && a.tipo !== 'advertencia');
      const item = { tipo: a.tipo, modalidade: condicional ? 'condicional' : 'direta', valor: null, prazo: sxPrazo(ks) };
      if (a.tipo === 'multa') {
        item.valor = sxValor(pedaco.slice(a.ini, fim));
        if (/\b(?:por dia|diari[ao]s?|ao dia)\b/.test(ks)) item.diaria = true;
      }
      if (a.tipo === 'deducao_pontos') {
        const p = ks.match(/\b(\d+)\s+pontos?\b/);
        item.valor = p ? Number(p[1]) : null;
      }
      r.itens.push(item);
    });
  });
  // O mesmo tipo e modalidade duas vezes ("Advertência + Advertência pública")
  // vira um item só.
  const unicos = [];
  r.itens.forEach((it) => {
    const igual = unicos.find((u) => u.tipo === it.tipo && u.modalidade === it.modalidade);
    if (!igual) { unicos.push(it); return; }
    if (igual.valor === null && it.valor !== null) igual.valor = it.valor;
    if (!igual.prazo && it.prazo) igual.prazo = it.prazo;
  });
  r.itens = unicos;
  // Prazo escrito uma vez no fim vale para as condicionais sem prazo.
  const prazoGeral = sxPrazo(sxChave(original));
  if (prazoGeral) r.itens.forEach((it) => { if (it.modalidade === 'condicional' && !it.prazo) it.prazo = prazoGeral; });
  if (desfechos.length) {
    if (r.itens.length) r.notas.push(`"${SX_DESFECHOS[desfechos[0]]}" no mesmo texto das sanções: valem as sanções`);
    else r.desfecho = desfechos[0];
  }
  return r;
}

// ---------- itens: validação e forma gravada ----------

function sxItemValido(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  if (!SX_TIPOS[item.tipo] || !SX_MODALIDADES.includes(item.modalidade)) return false;
  if (item.valor !== null && item.valor !== undefined && !(typeof item.valor === 'number' && Number.isFinite(item.valor) && item.valor >= 0)) return false;
  if (item.prazo !== null && item.prazo !== undefined && (typeof item.prazo !== 'string' || item.prazo.length > 80)) return false;
  if (item.situacao !== null && item.situacao !== undefined && !SX_SITUACOES[item.situacao] && item.situacao !== 'cumprida') return false;
  return true;
}

// Forma que vai para o banco (coluna sancoes): só os cinco campos.
function sxItemParaGravar(item) {
  return { tipo: item.tipo, modalidade: item.modalidade, valor: item.valor ?? null, prazo: item.prazo || null, situacao: item.situacao || null };
}

// Tipo da etapa para este módulo: 'ordem' (Ordem de Cumprimento), 'decisao'
// (acórdão, Decisão da Presidência com sanção, Plenário, Reconsideração,
// Indeferimento) ou ''.
function sxTipoEtapa(row) {
  if (!row) return '';
  if (typeof arrTipoEtapa === 'function' && arrTipoEtapa(row.etapa) === 'cumprimento') return 'ordem';
  if (typeof ehAutoInfracao === 'function' && ehAutoInfracao(row.etapa)) return '';
  if (typeof ehAcordao === 'function' && ehAcordao(row.etapa, row.sancao)) return 'decisao';
  return '';
}

// O que a gravação leu da etapa. Se mudar, a gravação deixa de valer.
function sxFonte(row) {
  const texto = String((row && row.sancao) || '').replace(/\s+/g, ' ').trim();
  const ordem = sxTipoEtapa(row) === 'ordem' && typeof arrDaLinha === 'function' ? arrDaLinha(row) : null;
  return JSON.stringify([texto, ordem]);
}

function sxCompararGravado(row) {
  return Array.isArray(row && row.sancoes) && row.sancoesFonte === sxFonte(row) && row.sancoes.every(sxItemValido);
}

// Itens da Ordem de Cumprimento: o que foi marcado nela (arrecadacao) e, se
// houver, o texto da etapa. O valor marcado vale sobre o do texto.
function sxItensDaOrdem(row) {
  const lido = sxLerTexto(row && row.sancao);
  const dado = typeof arrDaLinha === 'function' ? arrDaLinha(row) : null;
  const marcados = [];
  if (dado) {
    if (dado.multa) marcados.push({ tipo: 'multa', valor: dado.multa });
    if (dado.transferban) marcados.push({ tipo: 'transfer_ban', valor: null });
    if (dado.parfb) marcados.push({ tipo: 'exclusao_parfb', valor: null });
    if (dado.pontos) marcados.push({ tipo: 'deducao_pontos', valor: dado.pontos });
  }
  const itens = marcados.map((m) => ({ tipo: m.tipo, modalidade: 'direta', valor: m.valor, prazo: '' }));
  lido.itens.forEach((it) => {
    const ja = itens.find((x) => x.tipo === it.tipo);
    if (!ja) itens.push({ ...it, modalidade: 'direta' });
    else if (ja.valor === null && it.valor !== null) ja.valor = it.valor;
  });
  return { ...lido, itens, desfecho: itens.length ? null : lido.desfecho };
}

// Leitura de uma etapa de decisão ou de ordem: a gravada (se ainda vale) ou a
// do texto. { origem: 'gravado'|'texto', itens, desfecho, prevista, naoReconhecido, notas }
function sxLerEtapa(row) {
  const tipo = sxTipoEtapa(row);
  if (!tipo) return null;
  if (sxCompararGravado(row)) {
    const desfecho = SX_DESFECHOS[row.desfecho] ? row.desfecho : null;
    return { origem: 'gravado', texto: String(row.sancao || '').trim(), itens: row.sancoes.map((it) => ({ tipo: it.tipo, modalidade: it.modalidade, valor: it.valor ?? null, prazo: it.prazo || '' })), desfecho, prevista: SX_PREVISTA.test(sxChave(row.sancao)), naoReconhecido: [], notas: [] };
  }
  const lido = tipo === 'ordem' ? sxItensDaOrdem(row) : sxLerTexto(row.sancao);
  // Decisão de Indeferimento sem texto: o desfecho é o indeferimento.
  if (tipo === 'decisao' && !lido.itens.length && !lido.desfecho && typeof ehIndeferimento === 'function' && ehIndeferimento(row.etapa)) lido.desfecho = 'indeferimento';
  return { origem: 'texto', ...lido };
}

// ---------- linhas da sanção por categoria ----------
//
// Com a sanção por categoria (sancao_detalhe, js/sancao-categorias.js), cada
// item da decisão sabe de quais LINHAS veio (categoria de dívida, período,
// omissão, Geral ou linha livre) e a data "Regularizar até" de cada linha
// (coluna sancao_prazos: { <chave>: 'aaaa-mm-dd', livre: [{ indice, ate }] }).
// As Certificações podem dizer a que linhas se referem (coluna
// certificacao_categorias: lista de chaves, ou 'todas'). Sem esses dados, tudo
// funciona como antes: o item vale para o processo inteiro.

const SX_ROTULOS_LINHA = {
  transicao: 'Transição', empregados: 'Empregados', clubes_nacionais: 'Clubes nacionais', clubes_estrangeiros: 'Clubes estrangeiros', poder_publico: 'Poder público',
  transitorio: 'Período transitório', plena: 'Aplicação plena', omissao: 'Omissão', geral: 'Geral',
};
const SX_ORDEM_LINHAS = Object.keys(SX_ROTULOS_LINHA);

function sxObjetoJson(valor) {
  let obj = valor;
  if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch (e) { return null; } }
  return obj && typeof obj === 'object' ? obj : null;
}
function sxDataIso(valor) {
  const m = String(valor || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? m[0] : '';
}

// "Regularizar até" de cada linha da etapa: Map chave → 'aaaa-mm-dd'.
function sxPrazosDasLinhas(row) {
  const obj = sxObjetoJson(row && (row.sancaoPrazos !== undefined ? row.sancaoPrazos : row.sancao_prazos));
  const mapa = new Map();
  if (!obj || Array.isArray(obj)) return mapa;
  Object.keys(obj).forEach((k) => { if (k !== 'livre' && sxDataIso(obj[k])) mapa.set(k, obj[k]); });
  if (Array.isArray(obj.livre)) obj.livre.forEach((l) => { if (l && Number.isInteger(l.indice) && sxDataIso(l.ate)) mapa.set(`livre:${l.indice}`, l.ate); });
  return mapa;
}

// Status dado à mão a cada linha (coluna sancao_status): Map chave → status.
// Vale sobre a situação calculada pelas etapas.
const SX_STATUS_MANUAL = {
  em_vigor: { situacao: 'aplicada', rotulo: 'Em vigor' },
  em_prazo: { situacao: 'em_prazo', rotulo: 'Aguardando regularização' },
  regularizada: { situacao: 'sem_efeito', motivo: 'cumprimento', rotulo: 'Regularizada (sanção caiu)' },
  recurso: { situacao: 'sem_efeito', motivo: 'recurso', rotulo: 'Retirada em recurso' },
  executada: { situacao: 'executada', rotulo: 'Executada' },
};
function sxStatusDasLinhas(row) {
  const obj = sxObjetoJson(row && (row.sancaoStatus !== undefined ? row.sancaoStatus : row.sancao_status));
  const mapa = new Map();
  if (!obj || Array.isArray(obj)) return mapa;
  Object.keys(obj).forEach((k) => { if (k !== 'livre' && SX_STATUS_MANUAL[obj[k]]) mapa.set(k, obj[k]); });
  if (Array.isArray(obj.livre)) obj.livre.forEach((l) => { if (l && Number.isInteger(l.indice) && SX_STATUS_MANUAL[l.status]) mapa.set(`livre:${l.indice}`, l.status); });
  return mapa;
}

// Aplica o status dado à mão nas linhas de um item e recalcula a situação do
// item: a mais forte entre as linhas (a linha sem status manual fica com a
// calculada). A advertência não tem prazo nem execução: só muda com "Em
// vigor" e "Retirada em recurso".
function sxAplicarStatusManual(it) {
  const linhas = (it.linhas || []).filter((l) => l.manual && SX_STATUS_MANUAL[l.manual] && (it.tipo !== 'advertencia' || l.manual === 'em_vigor' || l.manual === 'recurso'));
  if (!linhas.length || !it.situacao) return false;
  const auto = { situacao: it.situacao, motivo: it.motivo || '' };
  linhas.forEach((l) => { const m = SX_STATUS_MANUAL[l.manual]; l.situacaoAuto = l.situacao || auto.situacao; l.situacao = m.situacao; l.motivo = m.motivo || ''; l.definidaAMao = true; });
  const efetivas = it.linhas.map((l) => ({ situacao: l.situacao || auto.situacao, motivo: l.situacao ? (l.motivo || '') : auto.motivo }));
  const forte = efetivas.slice().sort((a, b) => SX_ORDEM_SITUACOES.indexOf(a.situacao) - SX_ORDEM_SITUACOES.indexOf(b.situacao))[0];
  it.situacaoAuto = auto.situacao; it.motivoAuto = auto.motivo;
  it.situacao = forte.situacao;
  it.motivo = forte.situacao === 'sem_efeito' ? (efetivas.some((e) => e.situacao === 'sem_efeito' && e.motivo === 'cumprimento') ? 'cumprimento' : (forte.motivo || 'recurso')) : '';
  it.manual = true;
  return true;
}

// Linhas preenchidas da sanção por categoria de uma etapa:
// [{ chave, rotulo, texto, ate, itens }]. As linhas livres contam só as
// preenchidas, na ordem (o mesmo índice de sancao_prazos.livre).
function sxLinhasDaEtapa(row) {
  const det = sxObjetoJson(row && (row.sancaoDetalhe !== undefined ? row.sancaoDetalhe : row.sancao_detalhe));
  if (!det || Array.isArray(det)) return [];
  const prazos = sxPrazosDasLinhas(row);
  const status = sxStatusDasLinhas(row);
  const linhas = [];
  const fixa = (k) => { const t = String(det[k] === null || det[k] === undefined ? '' : det[k]).trim(); if (t) linhas.push({ chave: k, rotulo: SX_ROTULOS_LINHA[k], texto: t }); };
  SX_ORDEM_LINHAS.filter((k) => k !== 'geral').forEach(fixa);
  (Array.isArray(det.livre) ? det.livre : [])
    .map((l) => ({ motivo: String((l && l.motivo) || '').trim(), sancao: String((l && l.sancao) || '').trim() }))
    .filter((l) => l.motivo || l.sancao)
    .forEach((l, i) => { if (l.sancao) linhas.push({ chave: `livre:${i}`, rotulo: l.motivo || `Linha ${i + 1}`, texto: l.sancao }); });
  fixa('geral');
  return linhas.map((l) => ({ ...l, ate: prazos.get(l.chave) || '', manual: status.get(l.chave) || '', itens: sxLerTexto(l.texto).itens }));
}

// Linhas de onde veio um item: as que têm o mesmo tipo e modalidade (ou, na
// falta, o mesmo tipo). Cada uma com a situação própria (null = a do item).
function sxLinhasDoItem(linhas, it, decisaoRow) {
  const mesmas = linhas.filter((l) => l.itens.some((x) => x.tipo === it.tipo && x.modalidade === it.modalidade));
  const doTipo = mesmas.length ? mesmas : linhas.filter((l) => l.itens.some((x) => x.tipo === it.tipo));
  return doTipo.map((l) => ({ chave: l.chave, rotulo: l.rotulo, ate: l.ate, manual: l.manual || '', decisao: decisaoRow, situacao: null, motivo: '', certificadaPor: null }));
}

// Categorias de uma Certificação: null = vale para o processo todo (sem
// categoria, ou "Todas"); senão, o Set das chaves marcadas.
function sxCategoriasCertificacao(row) {
  let lista = row && (row.certificacaoCategorias !== undefined ? row.certificacaoCategorias : row.certificacao_categorias);
  if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch (e) { lista = null; } }
  if (!Array.isArray(lista)) return null;
  const chaves = lista.map((x) => String(x || '').trim()).filter(Boolean);
  if (!chaves.length || chaves.includes('todas')) return null;
  return new Set(chaves);
}
// A Certificação alcança o item? Sem categorias, sim. Com categorias, só as
// linhas marcadas; item sem linhas (decisão sem sanção por categoria) é
// alcançado, como antes.
function sxLinhasAlcancadas(certRow, it) {
  const cats = sxCategoriasCertificacao(certRow);
  const linhas = (it && it.linhas) || [];
  if (!cats || !linhas.length) return linhas.slice();
  return linhas.filter((l) => cats.has(l.chave));
}
function sxCertificacaoAlcanca(certRow, it) {
  const cats = sxCategoriasCertificacao(certRow);
  return !cats || !((it && it.linhas) || []).length || sxLinhasAlcancadas(certRow, it).length > 0;
}

// Linhas ainda em aberto de um item (sem cumprimento registrado na linha).
function sxLinhasAbertas(it) { return ((it && it.linhas) || []).filter((l) => l.situacao !== 'sem_efeito'); }

// "Regularizar até" do item: a data mais próxima entre as linhas em aberto, e
// as outras. { data, linha, outras: [{ rotulo, ate }] } ou null.
function sxRegularizarAte(it) {
  const comData = sxLinhasAbertas(it).filter((l) => l.ate).sort((a, b) => a.ate.localeCompare(b.ate));
  if (!comData.length) return null;
  return { data: comData[0].ate, linha: comData[0], outras: comData.slice(1).map((l) => ({ rotulo: l.rotulo, ate: l.ate })) };
}

// ---------- relatoria, turma e órgão ----------

const SX_PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
function sxTokens(nome) { return sxChave(nome).split(' ').filter((t) => t && !SX_PARTICULAS.has(t)); }

// Relator da lista fixa que corresponde ao nome lançado ("Jose Fausto" →
// José Fausto Moreira Filho). Só quando um único relator serve.
function sxRelatorConhecido(nome) {
  const t = sxTokens(nome);
  if (!t.length) return null;
  const candidatos = SX_RELATORES.filter((r) => { const rt = sxTokens(r.nome); return rt[0] === t[0] && t.every((x) => rt.includes(x)); });
  return candidatos.length === 1 ? candidatos[0] : null;
}

function sxNomeRelator(nome) {
  const n = String(nome || '').trim();
  if (!n) return '';
  const conhecido = sxRelatorConhecido(n);
  if (conhecido) return conhecido.nome;
  return typeof sancNomeRelator === 'function' ? sancNomeRelator(n) : n;
}
function sxTurmaDoRelator(nome) {
  const conhecido = sxRelatorConhecido(nome);
  return conhecido ? conhecido.turma : '';
}

// "Turma 01", "1ª Turma", "Primeira Turma" → "1ª Turma".
function sxTurmaNormal(turma) {
  const k = sxChave(turma);
  if (!k) return '';
  if (/\b(?:0?1|1a|primeira)\b/.test(k)) return '1ª Turma';
  if (/\b(?:0?2|2a|segunda)\b/.test(k)) return '2ª Turma';
  return String(turma).trim();
}

// Órgão que decidiu: Presidência, Plenário ou a turma (da etapa ou, sem ela,
// a do relator).
function sxOrgaoDaDecisao(row, relatoria) {
  const n = normStatus((row && row.etapa) || '');
  if (n.includes('presidencia') || ehIndeferimento(row && row.etapa)) return 'Presidência';
  if (n.includes('plenario')) return 'Plenário';
  return sxTurmaNormal(row && row.turma) || (relatoria && relatoria.nome ? sxTurmaDoRelator(relatoria.nome) : '') || 'Turma não informada';
}

// "Ac. 090", "Dec. Pres. 012", "OC 004": o tipo da decisão e o número do ID.
function sxIdCurto(row) {
  const n = normStatus((row && row.etapa) || '');
  const num = String((row && row.id) || '').split('/')[0].trim();
  let tipo = 'Decisão';
  if (sxTipoEtapa(row) === 'ordem') tipo = 'OC';
  else if (n.includes('plenario')) tipo = 'Plenário';
  else if (n.includes('reconsidera')) tipo = 'Reconsid.';
  else if (n.includes('indeferimento')) tipo = 'Indef.';
  else if (n.includes('presidencia')) tipo = 'Dec. Pres.';
  else if (n.includes('acordao')) tipo = 'Ac.';
  return num ? `${tipo} ${num}` : tipo;
}

// ---------- o caso inteiro: processos e decisões ----------
//
// Caso → processos sancionadores → decisões.
//   * Processo sancionador = um Auto de Infração (PSS, PSO ou sem sufixo).
//     Caso sem auto (denúncia) tem um processo implícito.
//   * Cada etapa pertence a um processo: primeiro pelo ramo (as etapas de um
//     ramo seguem o auto do próprio ramo ou, sem ele, o processo da etapa de
//     onde o ramo saiu); depois pela ordem: o último auto anterior ainda sem
//     decisão de 1ª instância. Acórdão PSS casa com auto PSS; acórdão PSO, com
//     auto PSO ou sem sufixo.
//   * Papel de cada decisão: 1ª instância (acórdão da turma, ou Decisão da
//     Presidência que decide o mérito), recurso (Plenário, Pedido de
//     Reconsideração), execução (Ordem de Cumprimento, ou Decisão da
//     Presidência que executa medida condicional) e cumprimento (Decisão da
//     Presidência após Certificação de Cumprimento). Recurso, execução e
//     cumprimento alteram a decisão de 1ª instância do mesmo processo.
//   * A sanção nasce na 1ª instância; o resto só muda a situação dela.

// "Exclusão do PARF-B" → "exclusão do PARF-B", para o meio da frase.
function sxMinusculo(rotulo) { return rotulo.charAt(0).toLowerCase() + rotulo.slice(1); }

function sxMs(row) { return typeof opMs === 'function' ? opMs((row && (row.dataEnvio || row.dataEtapa)) || '') : 0; }
function sxOrdem(row) { return Number(row && row.ordem) || 0; }
// "Certificação de Cumprimento" encerra; "Certificação de Descumprimento" abre
// caminho para a Ordem de Cumprimento. As duas têm "cumpriment" no nome.
function sxEhDescumprimento(row) { const n = normStatus((row && row.etapa) || ''); return n.includes('certifica') && n.includes('descumpriment'); }
function sxEhCertificacao(row) { const n = normStatus((row && row.etapa) || ''); return n.includes('certifica') && n.includes('cumpriment') && !n.includes('descumpriment'); }
function sxEhAguardando(row) { return normStatus((row && row.statusEtapa) || '').startsWith('aguardando'); }

// O que a etapa é, pelo nome.
function sxClasse(row) {
  const nome = (row && row.etapa) || '';
  const n = normStatus(nome);
  if (ehAutoInfracao(nome)) return 'auto';
  if (typeof arrTipoEtapa === 'function' && arrTipoEtapa(nome) === 'cumprimento') return 'ordem';
  if (sxEhDescumprimento(row)) return 'descumprimento';
  if (sxEhCertificacao(row)) return 'certificacao';
  if (n.includes('despacho')) return 'outra';
  if (ehReconsideracao(nome) || ehPlenario(nome) || (n.includes('acordao') && ehEtapaRecursal(nome))) return 'recurso';
  if (ehIndeferimento(nome) || n.includes('presidencia')) return 'presidencia';
  if (n.includes('acordao')) return 'acordao';
  return 'outra';
}

function sxRotuloProcesso(auto, sufixo) {
  if (!auto) return 'Processo sem auto de infração';
  return `Auto ${sufixo ? `${sufixo} ` : 'de Infração '}${String(auto.id || '').trim() || 's/nº'}`.replace(/\s+/g, ' ').trim();
}

// Resultado de um recurso em relação à decisão recorrida.
// { resultado: 'mantida'|'reformada_parte'|'reformada'|'indefinido', itens }
//   * mantida: as mesmas sanções (recurso desprovido, não conhecido...);
//   * reformada em parte: parte das sanções fica, parte sai ou muda de valor;
//   * reformada: nenhuma sanção da decisão recorrida fica (afastada ou trocada).
const SX_RESULTADOS_RECURSO = { mantida: 'mantida', reformada_parte: 'reformada em parte', reformada: 'reformada', indefinido: 'resultado a conferir' };
function sxEfeitoRecurso(row, itensOriginais) {
  const texto = String((row && row.sancao) || '').trim();
  const k = sxChave(texto);
  const lido = sxLerTexto(texto);
  if (!texto) return { resultado: 'indefinido', itens: [], motivo: 'Recurso finalizado sem o resultado escrito na sanção' };
  // "Provido em parte para afastar o transfer ban": os tipos citados junto de
  // "afastar" saem; os demais da decisão recorrida ficam.
  const afastados = new Set(); const citados = new Set();
  texto.split(/\s*[+;,\n]\s*|\s+\/\s+/).forEach((pedaco) => {
    const destino = /\b(?:afast|cancelad|excluid|retirad|anulad|revogad|suprimid)/.test(sxChave(pedaco)) ? afastados : citados;
    sxLerTexto(pedaco).itens.forEach((it) => destino.add(it.tipo));
  });
  const tiposAntes = new Set(itensOriginais.map((it) => it.tipo));
  if (afastados.size && [...afastados].some((t) => tiposAntes.has(t)) && [...citados].every((t) => tiposAntes.has(t) && !afastados.has(t))) {
    const ficam = itensOriginais.filter((it) => !afastados.has(it.tipo));
    return { resultado: ficam.length ? 'reformada_parte' : 'reformada', itens: ficam.map((it) => ({ ...it })) };
  }
  if (/\b(?:desprovid|improvid|nao provid|negad|mantid|nao conhec|rejeitad|indeferid)/.test(k)) return { resultado: 'mantida', itens: [] };
  if (!lido.itens.length && (lido.desfecho || /\b(?:afastad|anulad|absolvid|cancelad|reformad[ao] para afastar)/.test(k))) return { resultado: 'reformada', itens: [] };
  if (lido.itens.length) {
    const antes = new Map(itensOriginais.map((it) => [it.tipo, it]));
    const ficam = lido.itens.filter((it) => antes.has(it.tipo));
    if (!ficam.length) return { resultado: 'reformada', itens: lido.itens };
    const mudouValor = ficam.some((it) => it.valor && antes.get(it.tipo).valor && it.valor !== antes.get(it.tipo).valor);
    const iguais = ficam.length === antes.size && ficam.length === lido.itens.length && !mudouValor;
    return { resultado: iguais ? 'mantida' : 'reformada_parte', itens: lido.itens };
  }
  return { resultado: 'indefinido', itens: [], motivo: `Resultado do recurso não reconhecido: "${texto}"` };
}

// Concordância: "advertência mantida", "transfer ban mantido",
// "advertência e transfer ban mantidos".
const SX_MASCULINOS = new Set(['transfer_ban']);
function sxComAdjetivo(tipos, raiz) {
  if (!tipos.length) return '';
  const nomes = tipos.map((t) => sxMinusculo(SX_TIPOS[t].rotulo));
  const lista = nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}` : nomes[0];
  const masc = tipos.some((t) => SX_MASCULINOS.has(t));
  return `${lista} ${raiz}${masc ? 'o' : 'a'}${tipos.length > 1 ? 's' : ''}`;
}

// a vem antes de b? No mesmo ramo, pela ordem; entre ramos, pela data.
function sxAntes(a, b) {
  if (String(a.ramo || '') === String(b.ramo || '')) return sxOrdem(a) < sxOrdem(b) || (sxOrdem(a) === sxOrdem(b) && (Number(a.etapa_banco_id) || 0) < (Number(b.etapa_banco_id) || 0));
  const ma = sxMs(a); const mb = sxMs(b);
  return ma && mb ? ma < mb : sxOrdem(a) < sxOrdem(b);
}

// Relatoria de uma decisão: o Despacho do Relator do mesmo processo que vem
// antes dela (e, num recurso, depois da decisão recorrida, ou com "recurso"
// no nome), ou o motivo de não haver relator.
// { tipo: 'relator'|'presidencia'|'pss_sumario'|'nao_registrado'|'aguardando'|'nenhuma', nome, rotulo, alerta }
function sxRelatoriaDecisao(row, processo, recorrida) {
  const classe = sxClasse(row);
  if (classe === 'ordem') return { tipo: 'nenhuma', nome: '', rotulo: '', alerta: false };
  if (classe === 'presidencia') return { tipo: 'presidencia', nome: '', rotulo: SX_RELATORIA.presidencia, alerta: false };
  const recurso = classe === 'recurso';
  const despachos = processo.rows.filter((r) => ehDespachoRelator(r.etapa) && r !== row && sxAntes(r, row)
    && (recurso
      ? (ehEtapaRecursal(r.etapa) || (recorrida && sxAntes(recorrida, r)))
      : (!ehEtapaRecursal(r.etapa) && !processo.primeiras.some((x) => x !== row && sxAntes(x, r) && sxAntes(x, row)))));
  const comNome = despachos.slice().reverse().find((r) => String(r.responsavel || '').trim());
  if (comNome) { const nome = sxNomeRelator(comNome.responsavel); return { tipo: 'relator', nome, rotulo: nome, alerta: false }; }
  if (despachos.length) return { tipo: 'nao_registrado', nome: '', rotulo: SX_RELATORIA.nao_registrado, alerta: true, motivo: 'Despacho do Relator sem o nome do relator' };
  // PSS sumário não tem relator: nem no acórdão nem no Pedido de
  // Reconsideração, que volta à mesma turma.
  if ((!recurso || ehReconsideracao(row.etapa)) && (serieSancao(row.etapa) === 'PSS' || processo.sufixo === 'PSS')) return { tipo: 'pss_sumario', nome: '', rotulo: SX_RELATORIA.pss_sumario, alerta: false };
  return { tipo: 'nao_registrado', nome: '', rotulo: SX_RELATORIA.nao_registrado, alerta: true, motivo: recurso ? 'Sem Despacho do Relator no rito recursal' : 'Sem Despacho do Relator no processo' };
}

// Relatoria de um processo ainda sem decisão.
function sxRelatoriaPendente(processo) {
  const despachos = processo.rows.filter((r) => ehDespachoRelator(r.etapa) && !ehEtapaRecursal(r.etapa));
  const comNome = despachos.find((r) => String(r.responsavel || '').trim());
  if (comNome) { const nome = sxNomeRelator(comNome.responsavel); return { tipo: 'relator', nome, rotulo: nome, alerta: false }; }
  if (!processo.rows.some((r) => ehDespachoDistribuicao(r.etapa))) return { tipo: processo.sufixo === 'PSS' ? 'pss_sumario' : 'aguardando', nome: '', rotulo: processo.sufixo === 'PSS' ? SX_RELATORIA.pss_sumario : SX_RELATORIA.aguardando, alerta: false };
  return { tipo: 'nao_registrado', nome: '', rotulo: SX_RELATORIA.nao_registrado, alerta: despachos.length > 0 };
}

// Uma decisão (etapa) já lida, ainda sem papel definido.
function sxNovaDecisao(row, c) {
  const leitura = sxClasse(row) === 'ordem' ? sxLerEtapa({ ...row }) || { origem: 'texto', ...sxItensDaOrdem(row) } : (sxLerEtapa(row) || { origem: 'texto', ...sxLerTexto(row.sancao) });
  const d = {
    row, classe: sxClasse(row), caso: c.caso, clube: c.clube, serie: c.serie, origem: c.origem,
    ms: sxMs(row), data: row.dataEnvio || row.dataEtapa || '', finalizada: isFinalizada(row), leitura, prevista: !!leitura.prevista,
    itens: leitura.itens.map((it) => ({ ...it, situacao: null })), desfecho: leitura.desfecho, ambiguos: [], notas: (leitura.notas || []).slice(),
    papel: '', alvo: null, filhos: [], efeito: '', substituida: false, processo: null,
  };
  (leitura.naoReconhecido || []).forEach((t) => d.ambiguos.push(`Texto não reconhecido: "${t}"`));
  // Linhas da sanção por categoria (não há na Ordem de Cumprimento).
  d.linhas = d.classe === 'ordem' ? [] : sxLinhasDaEtapa(row);
  d.itens.forEach((it) => { it.linhas = sxLinhasDoItem(d.linhas, it, row); });
  return d;
}

// Resolve um caso (um item de caseSummaries(): { caso, rows, clube, serie, origem }).
// Devolve { caso, processos, decisoes, ambiguos, atribuicao }.
function sxResolverCaso(c) {
  const rows = (c.rows || []).slice();
  const ambiguidades = []; // atribuição de etapas a processos
  const processos = [];
  const doRow = new Map(); // row -> processo
  const novoProcesso = (auto, lane) => {
    const sufixo = auto ? serieSancao(auto.etapa) : null;
    const p = { caso: c.caso, clube: c.clube, serie: c.serie, origem: c.origem, auto, sufixo, lane, rotulo: sxRotuloProcesso(auto, sufixo), rows: [], primeiras: [], filhos: [], certificacoes: [], descumprimentos: [] };
    p.chave = `${c.caso}|${auto ? `a${auto.etapa_banco_id || auto.id}` : `i${processos.length}`}`;
    processos.push(p);
    return p;
  };
  const anexar = (p, row) => { p.rows.push(row); doRow.set(row, p); };

  // Faixas: a principal (sem ramo) e uma por ramo, cada uma pela ordem.
  const faixas = new Map();
  rows.forEach((r) => { const k = r.ramo ? String(r.ramo) : ''; if (!faixas.has(k)) faixas.set(k, []); faixas.get(k).push(r); });
  faixas.forEach((lista) => lista.sort((a, b) => (sxOrdem(a) - sxOrdem(b)) || (Number(a.etapa_banco_id) || 0) - (Number(b.etapa_banco_id) || 0)));
  const porId = new Map(rows.map((r) => [String(r.etapa_banco_id), r]));
  const textoId = (row) => `${row.etapa}${row.id ? ` ${row.id}` : ''}`;

  // Decisão da Presidência: executa (medidas que eram condicionais na 1ª
  // instância do processo), cumpre (depois da certificação) ou decide o mérito.
  const papelPresidencia = (row, ultimo, abertos) => {
    if (ehIndeferimento(row.etapa)) return 'primeira';
    const lido = sxLerTexto(row.sancao);
    const vig = ultimo && ultimo.primeiras[ultimo.primeiras.length - 1];
    if (ultimo && ultimo.certificacoes.length) return 'cumprimento';
    // Sanções da decisão do processo: as da 1ª instância e as dos recursos.
    const daDecisao = vig ? [vig, ...ultimo.filhos.filter((f) => f.papel === 'recurso').map((f) => f.row)].flatMap((r) => sxLerTexto(r.sancao).itens) : [];
    if (vig && lido.itens.length && lido.itens.every((it) => daDecisao.some((x) => x.tipo === it.tipo && x.modalidade === 'condicional'))) return 'execucao';
    // Sem auto aberto à espera de decisão, a Decisão da Presidência que só
    // traz sanções que a decisão do processo já aplicou executa essas sanções:
    // não substitui a lista (ex.: só "Transferban" depois do acórdão).
    if (vig && !abertos.length && lido.itens.length && lido.itens.every((it) => daDecisao.some((x) => x.tipo === it.tipo))) return 'execucao';
    if (!lido.itens.length && !lido.desfecho) return 'administrativa';
    return 'primeira';
  };

  const percorrer = (lista, contexto) => {
    const abertos = contexto.abertos.slice();
    let ultimo = contexto.ultimo;
    let preambulo = [];
    const temAutoNaFaixa = lista.some((r) => sxClasse(r) === 'auto');
    lista.forEach((row) => {
      const classe = sxClasse(row);
      if (classe === 'auto') {
        const p = novoProcesso(row, contexto.chave);
        preambulo.forEach((r) => anexar(p, r)); preambulo = [];
        anexar(p, row);
        abertos.push(p);
        return;
      }
      // "Alteração de PSS para PSO" (Decisão da Presidência): o auto PSS
      // aberto passa a seguir o rito PSO e casa com o acórdão PSO.
      if (classe === 'presidencia' && /\bpss para pso\b/.test(sxChave(row.sancao))) {
        const pss = abertos.slice().reverse().find((x) => x.sufixo === 'PSS');
        if (pss) { pss.sufixo = 'PSO'; pss.reclassificado = true; pss.rotulo = `${pss.rotulo} (reclassificado para PSO)`; anexar(pss, row); return; }
      }
      let papel = '';
      if (classe === 'acordao') papel = 'primeira';
      if (classe === 'presidencia') papel = papelPresidencia(row, ultimo, abertos);
      if (papel === 'primeira') {
        const suf = serieSancao(row.etapa);
        const candidatos = abertos.filter((p) => (suf === 'PSS' ? p.sufixo === 'PSS' : suf === 'PSO' ? (p.sufixo === 'PSO' || !p.sufixo) : true));
        let p = candidatos[candidatos.length - 1] || null;
        if (candidatos.length > 1) ambiguidades.push({ caso: c.caso, clube: c.clube, motivo: `${textoId(row)}: há ${candidatos.length} autos abertos que servem (${candidatos.map((x) => x.rotulo).join(', ')}); foi ligado ao último, ${p.rotulo}.` });
        if (!p && abertos.length) {
          p = abertos[abertos.length - 1];
          ambiguidades.push({ caso: c.caso, clube: c.clube, motivo: `${textoId(row)} (${suf || 'sem sufixo'}) foi ligado a ${p.rotulo}, de sufixo diferente. Pode ser reclassificação.` });
        }
        if (!p && ultimo && (temAutoNaFaixa || ultimo.auto)) {
          p = ultimo;
          ambiguidades.push({ caso: c.caso, clube: c.clube, motivo: `${textoId(row)}: o ${p.rotulo} já tinha decisão de 1ª instância. Foi tratada como nova decisão do mesmo processo, que substitui a anterior.` });
        }
        if (!p) { p = novoProcesso(null, contexto.chave); preambulo.forEach((r) => anexar(p, r)); preambulo = []; }
        anexar(p, row);
        p.primeiras.push(row);
        const i = abertos.indexOf(p); if (i >= 0) abertos.splice(i, 1);
        ultimo = p;
        return;
      }
      if (classe === 'recurso' || classe === 'ordem' || classe === 'certificacao' || classe === 'descumprimento' || papel === 'execucao' || papel === 'cumprimento') {
        const p = ultimo || abertos[abertos.length - 1] || null;
        if (!p) { ambiguidades.push({ caso: c.caso, clube: c.clube, motivo: `${textoId(row)} não tem decisão de 1ª instância anterior a que se ligar.` }); preambulo.push(row); return; }
        anexar(p, row);
        if (classe === 'certificacao') p.certificacoes.push(row);
        else if (classe === 'descumprimento') p.descumprimentos.push(row);
        else p.filhos.push({ row, papel: classe === 'recurso' ? 'recurso' : (classe === 'ordem' ? 'execucao' : papel) });
        return;
      }
      // Instrução (despachos, pareceres, defesas) e decisão administrativa da
      // Presidência: ficam com o último auto aberto, ou com o último decidido.
      const p = abertos[abertos.length - 1] || ultimo;
      if (p) anexar(p, row); else preambulo.push(row);
    });
    return { abertos, ultimo };
  };

  // Faixa principal primeiro; depois cada ramo, a partir do processo da etapa
  // de origem (um ramo pode sair de outro ramo).
  const feitas = new Set();
  const contextoDe = (lista) => {
    const origem = porId.get(String(lista[0].ramo_origem_id || ''));
    const p = origem ? doRow.get(origem) : null;
    if (!p) return null;
    const decidido = p.primeiras.length > 0 && p.primeiras.some((r) => sxOrdem(r) <= sxOrdem(origem) || r === origem);
    return { abertos: decidido ? [] : [p], ultimo: decidido ? p : (p.primeiras.length ? p : null) };
  };
  if (faixas.has('')) { percorrer(faixas.get(''), { abertos: [], ultimo: null, chave: '' }); feitas.add(''); }
  for (let volta = 0; volta < faixas.size + 1; volta += 1) {
    faixas.forEach((lista, k) => {
      if (feitas.has(k)) return;
      const ctx = contextoDe(lista);
      if (!ctx && lista[0].ramo_origem_id && porId.has(String(lista[0].ramo_origem_id)) && volta < faixas.size) return; // origem ainda não resolvida
      if (!ctx && lista[0].ramo_origem_id && !lista.some((r) => sxClasse(r) === 'auto')) ambiguidades.push({ caso: c.caso, clube: c.clube, motivo: `Ramo ${k}: a etapa de origem não foi encontrada; as etapas do ramo foram lidas sozinhas.` });
      percorrer(lista, { ...(ctx || { abertos: [], ultimo: null }), chave: k });
      feitas.add(k);
    });
  }

  // Denúncia não tem Auto de Infração: o processo começa na Denúncia e na
  // Nota de Admissibilidade.
  processos.filter((p) => !p.auto).forEach((p) => {
    const den = p.rows.find((r) => /denuncia|admissibilidade/.test(normStatus(r.etapa))) || (normStatus(c.origem).includes('denuncia') ? rows.find((r) => /denuncia|admissibilidade/.test(normStatus(r.etapa))) : null);
    if (den || normStatus(c.origem).includes('denuncia')) {
      p.denuncia = true;
      const rowDen = den && normStatus(den.etapa).includes('denuncia') ? den : (rows.find((r) => normStatus(r.etapa).includes('denuncia')) || den);
      p.rotulo = `Denúncia${rowDen && rowDen.id ? ` ${String(rowDen.id).trim()}` : ''}`;
    }
  });

  // Decisões, papéis e efeitos, processo a processo.
  const decisoes = [];
  const ambiguosTexto = [];
  processos.forEach((p) => {
    const primeiras = p.primeiras.map((row) => { const d = sxNovaDecisao(row, c); d.papel = 'primeira'; d.processo = p; return d; });
    const finalizadas = primeiras.filter((d) => d.finalizada && !d.prevista);
    const vigente = finalizadas[finalizadas.length - 1] || null;
    finalizadas.slice(0, -1).forEach((d) => { d.substituida = true; d.itens.forEach((it) => { it.situacao = 'sem_efeito'; it.motivo = 'substituida'; }); });
    p.decisoes = primeiras;
    p.vigente = vigente;
    p.pendente = primeiras.find((d) => !d.finalizada) || null;
    if (vigente) vigente.itens.forEach((it) => { it.situacao = it.modalidade === 'condicional' ? 'em_prazo' : 'aplicada'; });

    // Ordens do processo, para a multa sem valor.
    const ordemComMulta = p.filhos.map((f) => f.row).find((r) => sxClasse(r) === 'ordem' && typeof arrDaLinha === 'function' && arrDaLinha(r) && arrDaLinha(r).multa);
    primeiras.forEach((d) => d.itens.filter((it) => it.tipo === 'multa' && !it.valor).forEach((it) => {
      if (ordemComMulta) { it.valor = arrDaLinha(ordemComMulta).multa; d.notas.push('Valor da multa tirado da Ordem de Cumprimento do processo'); }
      else d.ambiguos.push('Multa sem valor, e o processo não tem Ordem de Cumprimento com valor');
    }));
    primeiras.forEach((d) => { if (d.finalizada && !d.itens.length && !d.desfecho && !d.leitura.naoReconhecido.length) d.ambiguos.push('Decisão finalizada sem sanção nem desfecho escrito'); });

    p.recursoEmAndamento = false;
    p.filhos.sort((a, b) => (sxOrdem(a.row) - sxOrdem(b.row)) || (sxMs(a.row) - sxMs(b.row))).forEach((f) => {
      const d = sxNovaDecisao(f.row, c);
      d.papel = f.papel; d.processo = p; d.alvo = vigente || primeiras[primeiras.length - 1] || null;
      if (d.alvo) d.alvo.filhos.push(d);
      if (f.papel === 'recurso') {
        if (!d.finalizada) { p.recursoEmAndamento = true; d.efeito = 'recurso em andamento'; return; }
        if (!vigente) { d.efeito = 'recurso sem decisão de 1ª instância finalizada'; return; }
        const r = sxEfeitoRecurso(f.row, vigente.itens.filter((it) => it.situacao !== 'sem_efeito'));
        const antes = vigente.itens.filter((it) => it.situacao !== 'sem_efeito').map((it) => it.tipo);
        d.resultadoRecurso = r.resultado;
        // "Recurso desprovido" não é sanção: com o resultado lido, o texto
        // não fica como "não reconhecido".
        if (r.resultado !== 'indefinido') d.ambiguos = d.ambiguos.filter((x) => !x.startsWith('Texto não reconhecido'));
        if (r.motivo) d.ambiguos.push(r.motivo);
        const alterados = [];
        const tira = (it) => { if (it.situacao !== 'sem_efeito') { it.situacao = 'sem_efeito'; it.motivo = 'recurso'; it.alteradoPor = f.row; } };
        if (r.resultado === 'reformada' || r.resultado === 'reformada_parte') {
          const novos = new Map(r.itens.map((x) => [x.tipo, x]));
          vigente.itens.forEach((it) => { if (!novos.has(it.tipo)) tira(it); else if (novos.get(it.tipo).valor && it.valor !== novos.get(it.tipo).valor) { it.valorOriginal = it.valor; it.valor = novos.get(it.tipo).valor; alterados.push(it.tipo); } });
          r.itens.filter((x) => !vigente.itens.some((it) => it.tipo === x.tipo)).forEach((x) => vigente.itens.push({ ...x, situacao: x.modalidade === 'condicional' ? 'em_prazo' : 'aplicada', porRecurso: f.row }));
        }
        // Resumo para a linha do recurso: "advertência mantida",
        // "reformada em parte: multa afastada; advertência mantida".
        const ficaram = vigente.itens.filter((it) => it.situacao !== 'sem_efeito').map((it) => it.tipo);
        const sairam = antes.filter((t) => !ficaram.includes(t));
        const entraram = ficaram.filter((t) => !antes.includes(t));
        const mantidas = ficaram.filter((t) => antes.includes(t) && !alterados.includes(t));
        if (r.resultado === 'mantida') d.efeito = sxComAdjetivo(antes, 'mantid') || 'mantida';
        else if (r.resultado === 'indefinido') d.efeito = SX_RESULTADOS_RECURSO.indefinido;
        else d.efeito = `${SX_RESULTADOS_RECURSO[r.resultado]}: ${[sxComAdjetivo(sairam, 'afastad'), sxComAdjetivo(alterados, 'alterad'), sxComAdjetivo(entraram, 'incluíd'), sxComAdjetivo(mantidas, 'mantid')].filter(Boolean).join('; ') || 'valores alterados'}`;
        // A lista vale a da última decisão sancionadora: com sanção por
        // categoria no recurso, as linhas (e o "Regularizar até") passam a ser
        // as dele.
        if (d.linhas.length) {
          vigente.itens.filter((it) => it.situacao && it.situacao !== 'sem_efeito').forEach((it) => {
            const novas = sxLinhasDoItem(d.linhas, it, f.row);
            if (novas.length) { it.linhas = novas; it.linhasDe = f.row; }
          });
        }
        vigente.itens.filter((it) => it.porRecurso === f.row && !it.linhasDe).forEach((it) => { it.linhas = sxLinhasDoItem(d.linhas, it, f.row); it.linhasDe = f.row; });
        // As sanções como ficaram depois deste recurso.
        d.itensDepois = vigente.itens.filter((it) => it.situacao).map((it) => ({ ...it }));
        vigente.recursos = (vigente.recursos || []).concat([d]);
        vigente.resultadoRecurso = r.resultado;
        return;
      }
      if (f.papel === 'execucao') {
        if (sxClasse(f.row) === 'ordem' && sxEhAguardando(f.row)) { d.efeito = 'ordem ainda não expedida'; return; }
        if (sxClasse(f.row) !== 'ordem' && !d.finalizada) { d.efeito = 'execução pendente'; return; }
        const feitas = [];
        d.itens.forEach((m) => {
          m.situacao = 'executada';
          const alvo = vigente && (vigente.itens.find((it) => it.tipo === m.tipo && it.modalidade === 'condicional' && it.situacao === 'em_prazo') || vigente.itens.find((it) => it.tipo === m.tipo && it.situacao === 'aplicada'));
          if (alvo) {
            alvo.situacao = 'executada'; alvo.executadaEm = d.data; alvo.executadaPor = f.row; alvo.valorExecutado = m.valor || alvo.valor || null;
            // Certificação de Descumprimento com categorias: a execução é das
            // linhas marcadas; as outras continuam como estavam.
            const descs = (p.descumprimentos || []).filter((r) => sxAntes(r, f.row));
            if (descs.length) {
              alvo.descumprimentoPor = descs[descs.length - 1];
              const linhasDesc = descs.some((r) => !sxCategoriasCertificacao(r)) ? sxLinhasAbertas(alvo) : sxLinhasAbertas(alvo).filter((l) => descs.some((r) => sxCategoriasCertificacao(r).has(l.chave)));
              linhasDesc.forEach((l) => { l.situacao = 'executada'; l.executadaPor = f.row; });
            }
            m.absorvido = true; feitas.push(sxMinusculo(SX_TIPOS[m.tipo].rotulo));
          } else {
            d.ambiguos.push(`${SX_TIPOS[m.tipo].rotulo}: a execução não tem sanção correspondente na decisão de 1ª instância`);
          }
        });
        d.efeito = feitas.length ? `executa ${feitas.join(', ')}` : 'execução sem sanção correspondente';
        return;
      }
      if (f.papel === 'cumprimento') {
        if (!d.finalizada) { d.efeito = 'cumprimento pendente'; return; }
        // Certificações de Cumprimento que levam a esta decisão. Sem
        // categoria (ou com "Todas"), valem para o processo todo, como antes;
        // com categorias, só as linhas marcadas saem.
        const antesDela = p.certificacoes.filter((r) => sxAntes(r, f.row));
        const certs = antesDela.length ? antesDela : p.certificacoes.slice();
        const ultimaCert = certs[certs.length - 1] || null;
        const escopo = !certs.length || certs.some((r) => !sxCategoriasCertificacao(r)) ? null : new Set(certs.flatMap((r) => [...sxCategoriasCertificacao(r)]));
        const certDaLinha = (chave) => certs.slice().reverse().find((r) => { const cats = sxCategoriasCertificacao(r); return !cats || cats.has(chave); }) || ultimaCert;
        const afetadas = []; const parciais = [];
        (vigente ? vigente.itens.filter((it) => it.situacao === 'em_prazo') : []).forEach((it) => {
          const linhas = it.linhas || [];
          const alcancadas = escopo && linhas.length ? linhas.filter((l) => escopo.has(l.chave)) : linhas;
          alcancadas.forEach((l) => { l.situacao = 'sem_efeito'; l.motivo = 'cumprimento'; l.certificadaPor = certDaLinha(l.chave); l.alteradoPor = f.row; });
          if (escopo && linhas.length && linhas.some((l) => l.situacao !== 'sem_efeito')) { if (alcancadas.length) { it.cumprimentoParcial = true; parciais.push(it); } return; }
          if (escopo && !linhas.length) d.notas.push(`${SX_TIPOS[it.tipo].rotulo}: a Certificação indica categorias, mas a decisão não tem sanção por categoria; vale para o processo todo`);
          it.situacao = 'sem_efeito'; it.motivo = 'cumprimento'; it.alteradoPor = f.row; it.certificadaPor = ultimaCert;
          afetadas.push(it);
        });
        d.itensDepois = afetadas.map((it) => ({ ...it }));
        d.efeito = afetadas.length ? `cumprimento: ${afetadas.map((it) => sxMinusculo(SX_TIPOS[it.tipo].rotulo)).join(', ')} sem efeito` : 'cumprimento registrado';
        if (parciais.length) d.efeito += `; em parte: ${parciais.map((it) => `${sxMinusculo(SX_TIPOS[it.tipo].rotulo)} (${it.linhas.filter((l) => l.situacao === 'sem_efeito').map((l) => l.rotulo).join(', ')})`).join('; ')}`;
      }
    });
    if (p.certificacoes.length && vigente && vigente.itens.some((it) => it.situacao === 'em_prazo')) vigente.notas.push('Certificação de Cumprimento registrada; falta a Decisão da Presidência para encerrar as condicionais');

    // Status dado à mão nas linhas da decisão: vale sobre o que as etapas
    // calcularam (retirada em recurso, regularizada pelo clube, executada...).
    if (vigente) vigente.itens.forEach((it) => { if (sxAplicarStatusManual(it) && it.situacao !== 'executada') { it.executadaEm = it.situacaoAuto === 'executada' ? '' : it.executadaEm; } });

    // Itens do processo: um por tipo, na situação mais forte.
    const porTipo = new Map();
    (vigente ? vigente.itens : []).forEach((it) => {
      if (!it.situacao) return;
      const atual = porTipo.get(it.tipo);
      if (!atual || SX_ORDEM_SITUACOES.indexOf(it.situacao) < SX_ORDEM_SITUACOES.indexOf(atual.situacao)) porTipo.set(it.tipo, it);
    });
    p.itens = SX_ORDEM_TIPOS.filter((t) => porTipo.has(t)).map((t) => porTipo.get(t));
    p.comSancao = !!vigente && vigente.itens.some(sxItemConta);
    p.desfecho = vigente && !vigente.itens.length ? vigente.desfecho : null;
    p.afastadaEmRecurso = !!vigente && vigente.itens.length > 0 && vigente.itens.every((it) => it.situacao === 'sem_efeito' && it.motivo === 'recurso');

    // Em recurso: há etapa do rito recursal (Recurso Ordinário, Admissão de
    // Recurso, Pedido de Reconsideração...) depois da decisão de 1ª instância
    // e nenhum recurso julgado depois dela.
    if (vigente) {
      const julgados = p.filhos.filter((f) => f.papel === 'recurso' && isFinalizada(f.row)).map((f) => f.row);
      const recursais = p.rows.filter((r) => (ehEtapaRecursal(r.etapa) || ehReconsideracao(r.etapa)) && sxAntes(vigente.row, r)
        && !julgados.includes(r));
      p.emRecurso = recursais.some((r) => !julgados.some((j) => sxAntes(r, j)));
      // Resultado do último recurso julgado sobre a decisão em vigor.
      p.resultadoRecurso = vigente.resultadoRecurso || '';
      vigente.emRecurso = p.emRecurso;
      vigente.mantidaEmRecurso = !p.emRecurso && p.resultadoRecurso === 'mantida';
      vigente.alteradaEmRecurso = !p.emRecurso && (p.resultadoRecurso === 'reformada' || p.resultadoRecurso === 'reformada_parte');
    }

    // Órgão e relator: de cada decisão.
    const todas = [...primeiras, ...primeiras.flatMap((d) => d.filhos)];
    todas.forEach((d) => {
      d.relatoria = sxRelatoriaDecisao(d.row, p, d.alvo && d.alvo.row);
      d.orgao = d.classe === 'ordem' ? 'Ordem de Cumprimento' : sxOrgaoDaDecisao(d.row, d.relatoria);
      d.processoChave = p.chave;
      d.recursoEmAndamento = d === vigente && p.recursoEmAndamento;
      decisoes.push(d);
      d.ambiguos.forEach((motivo) => ambiguosTexto.push({ decisao: d, caso: c.caso, clube: c.clube, motivo }));
    });
    p.relatoria = vigente ? vigente.relatoria : sxRelatoriaPendente(p);
  });
  return { caso: c.caso, clube: c.clube, processos, decisoes, ambiguos: ambiguosTexto, atribuicao: ambiguidades };
}

// Texto de um item com a situação: "Transfer ban condicional: executada em 20/06/2026".
function sxItemTexto(it) {
  const valor = it.tipo === 'multa' && (it.valorExecutado || it.valor) ? ` R$ ${Number(it.valorExecutado || it.valor).toLocaleString('pt-BR')}` : (it.tipo === 'deducao_pontos' && it.valor ? ` ${it.valor} pontos` : '');
  const sit = it.situacao === 'sem_efeito' && it.motivo ? `sem efeito, ${SX_MOTIVOS_SEM_EFEITO[it.motivo] || it.motivo}` : (it.situacao === 'em_prazo' ? 'em prazo' : (SX_SITUACOES[it.situacao] || 'prevista').toLowerCase());
  return `${SX_TIPOS[it.tipo].rotulo}${it.modalidade === 'condicional' ? ' condicional' : ''}${valor}: ${sit}${it.executadaEm ? ` em ${it.executadaEm}` : ''}`;
}

// Árvore de um caso resolvido: processo, decisões de 1ª instância e, abaixo
// de cada uma, o que a altera. [{ nivel: 0|1|2, texto, alerta }]
function sxArvore(resolvido) {
  const linhas = [];
  const quem = (d) => (d.classe === 'ordem' ? '' : [d.orgao, d.relatoria && d.relatoria.rotulo].filter(Boolean).join(' · '));
  const quando = (d) => `${sxIdCurto(d.row)} de ${d.data || 'sem data'}`;
  resolvido.processos.forEach((p) => {
    const estado = (p.vigente ? (p.comSancao ? 'com sanção' : (p.afastadaEmRecurso ? 'sanção afastada em recurso' : 'sem sanção')) : (p.pendente ? 'decisão pendente' : 'sem decisão')) + (p.emRecurso ? ', em recurso' : '');
    linhas.push({ nivel: 0, texto: `${p.rotulo}: ${estado}`, alerta: false });
    p.decisoes.forEach((d) => {
      const efeito = !d.finalizada || d.prevista ? 'prevista, ainda não finalizada'
        : (d.itens.length ? d.itens.map(sxItemTexto).join('; ') : (SX_DESFECHOS[d.desfecho] || 'sem texto de sanção'));
      linhas.push({ nivel: 1, texto: `1ª instância: ${d.row.etapa} ${quando(d)} · ${quem(d)} · ${efeito}${d.substituida ? ' (substituída)' : ''}`, alerta: d.ambiguos.length > 0 || !!(d.relatoria && d.relatoria.alerta) });
      d.filhos.forEach((f) => {
        linhas.push({ nivel: 2, texto: `${SX_PAPEIS[f.papel]}: ${f.row.etapa} ${quando(f)}${quem(f) ? ` · ${quem(f)}` : ''} · ${f.efeito || (f.finalizada ? '—' : 'pendente')}`, alerta: f.ambiguos.length > 0 });
      });
    });
  });
  return linhas;
}

// Rótulo de um processo do painel antigo (para a comparação antes/depois).
function sxRotuloAntigo(p) { return `${p.processoLabel} (${p.acordao ? sxIdCurto(p.acordao) : 'sem decisão'})`; }

// Todos os casos: processos, decisões, ambiguidades e a comparação com a
// contagem anterior (Panorama), caso a caso.
function sxMontar(casos) {
  const lista = casos || [];
  const resolvidos = lista.map(sxResolverCaso);
  const processos = resolvidos.flatMap((r) => r.processos);
  const decisoes = resolvidos.flatMap((r) => r.decisoes);
  const ambiguos = resolvidos.flatMap((r) => r.ambiguos);
  const atribuicao = resolvidos.flatMap((r) => r.atribuicao);
  const autos = lista.flatMap((c) => c.rows.filter((r) => ehAutoInfracao(r.etapa)).map((row) => ({ row, caso: c.caso, clube: c.clube, serie: c.serie })));
  // Antes (regra antiga, a do Panorama: processos por sufixo PSS/PSO) e
  // depois (um processo por auto), caso a caso.
  const casosComparados = lista.map((c, i) => {
    const antes = processosSancionadoresDoCaso(c).filter((p) => p.situacao === 'aplicada');
    const depois = resolvidos[i].processos.filter((p) => p.comSancao);
    return {
      caso: c.caso, clube: c.clube, serie: c.serie,
      antes: antes.map(sxRotuloAntigo),
      depois: depois.map((p) => `${p.rotulo} (${sxIdCurto(p.vigente.row)})`),
    };
  });
  const comparacao = casosComparados.filter((x) => x.antes.length !== x.depois.length);
  const arvores = resolvidos.filter((r) => r.decisoes.filter((d) => d.finalizada || d.papel !== 'primeira').length > 1);
  return {
    decisoes, processos, ambiguos, atribuicao, autos, comparacao, casosComparados, arvores,
    totalAntes: lista.reduce((s, c) => s + processosSancionadoresDoCaso(c).filter((p) => p.situacao === 'aplicada').length, 0),
    totalDepois: processos.filter((p) => p.comSancao).length,
  };
}

// ---------- sanções lançadas (página Casos › Sanções) ----------
//
// A página de Sanções mostra o que foi lançado em "Sanções do caso"
// (Fluxograma): uma linha por sanção de cada linha da decisão que vale no
// processo, com o "Regularizar até" e o status. O status é o dado à mão ou, em
// "Automático", o calculado pelas etapas. Decisão antiga, só com o texto, entra
// com uma linha sem categoria.

// Status da página, na ordem em que aparecem. As chaves são as de
// SX_STATUS_MANUAL (e de SANC_STATUS, em js/sancao-categorias.js).
const SX_STATUS_PAGINA = {
  em_vigor: 'Em vigor',
  em_prazo: 'Aguardando regularização',
  regularizada: 'Regularizada',
  recurso: 'Retirada em recurso',
  executada: 'Executada',
};
function sxStatusDaSituacao(situacao, motivo) {
  if (situacao === 'aplicada') return 'em_vigor';
  if (situacao === 'em_prazo') return 'em_prazo';
  if (situacao === 'executada') return 'executada';
  if (situacao === 'sem_efeito') return motivo === 'cumprimento' ? 'regularizada' : (motivo === 'recurso' ? 'recurso' : '');
  return '';
}

// "Multa R$ 100.000", "Transfer ban", "Dedução de pontos (3)".
function sxRotuloItem(it) {
  const valor = it.tipo === 'multa' && (it.valorExecutado || it.valor) ? ` R$ ${Number(it.valorExecutado || it.valor).toLocaleString('pt-BR')}${it.diaria ? ' por dia' : ''}` : (it.tipo === 'deducao_pontos' && it.valor ? ` (${it.valor})` : '');
  return `${SX_TIPOS[it.tipo].rotulo}${valor}`;
}

// Linhas da página. { linhas, semSancao }:
//   * linhas: [{ caso, clube, serie, origem, processo, decisao (row da etapa
//     em que a linha foi lançada), vigente (row da 1ª instância), categoria,
//     chaveLinha, tipo, modalidade, rotulo, valor, ate, dias, status,
//     aMao, statusAuto, item }];
//   * semSancao: decisões de 1ª instância finalizadas sem sanção nem desfecho
//     lançados.
function sxSancoesLancadas(montado, hojeIso) {
  const linhas = [];
  const dias = (ate) => {
    const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ate || ''); const h = /^(\d{4})-(\d{2})-(\d{2})$/.exec(hojeIso || '');
    return a && h ? Math.round((Date.UTC(+a[1], +a[2] - 1, +a[3]) - Date.UTC(+h[1], +h[2] - 1, +h[3])) / 86400000) : null;
  };
  (montado.processos || []).forEach((p) => {
    const d = p.vigente;
    if (!d || d.substituida) return;
    d.itens.forEach((it) => {
      if (!it.situacao || (it.situacao === 'sem_efeito' && it.motivo === 'substituida')) return;
      const partes = (it.linhas && it.linhas.length) ? it.linhas : [null];
      partes.forEach((l) => {
        const status = sxStatusDaSituacao(l && l.situacao ? l.situacao : it.situacao, l && l.situacao ? l.motivo : it.motivo);
        if (!status) return;
        const aMao = !!(l && l.definidaAMao);
        const ate = l ? l.ate || '' : '';
        linhas.push({
          caso: p.caso, clube: p.clube, serie: p.serie, origem: p.origem, processo: p.rotulo,
          decisao: (l && l.decisao) || it.porRecurso || d.row, vigente: d.row,
          categoria: l ? l.rotulo : '', chaveLinha: l ? l.chave : '',
          tipo: it.tipo, modalidade: it.modalidade, rotulo: sxRotuloItem(it), valor: it.tipo === 'multa' ? (it.valorExecutado || it.valor || null) : null,
          ate, dias: status === 'em_prazo' ? dias(ate) : null, status, aMao,
          statusAuto: aMao ? sxStatusDaSituacao(l.situacaoAuto, l.situacaoAuto === 'sem_efeito' ? (it.motivoAuto || 'cumprimento') : '') : '',
          item: it,
        });
      });
    });
  });
  const semSancao = (montado.decisoes || []).filter((d) => d.papel === 'primeira' && d.finalizada && !d.prevista && !d.substituida && !d.itens.length && !d.desfecho);
  return { linhas, semSancao };
}

// ---------- gravação ----------

// Lista para a gravação: uma entrada por etapa de decisão ou de ordem que tem
// leitura segura (sem ambiguidade). `situacao` vai com o valor de hoje, como
// registro; a tela sempre recalcula.
function sxParaGravar(montado) {
  return montado.decisoes
    .filter((d) => d.row && d.row.etapa_banco_id && !d.ambiguos.length && (d.itens.length || d.desfecho))
    .map((d) => ({
      id: d.row.etapa_banco_id,
      sancoes: d.itens.filter((it) => !it.porRecurso).map(sxItemParaGravar),
      desfecho: d.desfecho || null,
      sancoes_fonte: sxFonte(d.row),
    }))
    .filter((g, i, lista) => lista.findIndex((x) => x.id === g.id) === i);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SX_TIPOS, SX_ORDEM_TIPOS, SX_MODALIDADES, SX_SITUACOES, SX_ORDEM_SITUACOES, SX_SITUACOES_COM_SANCAO, SX_DESFECHOS, SX_RELATORES, SX_RELATORIA, SX_ORGAOS, SX_PAPEIS, SX_MOTIVOS_SEM_EFEITO,
    sxChave, sxChaveFixa, sxLerTexto, SX_STATUS_PAGINA, sxStatusDaSituacao, sxSancoesLancadas, SX_STATUS_MANUAL, sxStatusDasLinhas, sxLinhasDaEtapa, sxPrazosDasLinhas, sxCategoriasCertificacao, sxRegularizarAte, sxItemTexto, sxValor, sxPrazo, sxItemValido, sxItemParaGravar, sxRelatorConhecido, sxNomeRelator, sxTurmaDoRelator, sxTurmaNormal,
  };
}
