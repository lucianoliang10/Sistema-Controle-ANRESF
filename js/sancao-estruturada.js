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
//   * situacao: aplicada | em_prazo | cumprida | executada | sem_efeito.
// Desfecho sem sanção não é item: vai em `desfecho` (arquivamento |
// indeferimento | sem_sancao).
//
// O texto `sancao` continua sendo a fonte e nunca é alterado. Uma etapa pode
// ter a leitura gravada nas colunas `sancoes`, `desfecho` e `sancoes_fonte`
// (ver a tela Administração › Sanções padrão). A gravação só vale enquanto o
// texto da etapa for o mesmo que ela leu (`sancoes_fonte`): se alguém mudar o
// texto depois, a etapa volta a ser lida do texto.
//
// A SITUAÇÃO depende do caso inteiro e muda com o tempo, então é sempre
// recalculada na leitura (sxResolverCaso):
//   * item direto da decisão em vigor → aplicada (em vigor);
//   * item condicional → em_prazo, até o caso ter
//       - Ordem de Cumprimento com a mesma medida → executada;
//       - em denúncia, Decisão da Presidência com Transferban → executada;
//       - Certificação de Cumprimento → cumprida;
//   * item de decisão substituída por outra posterior do mesmo processo
//     (Plenário, Reconsideração, novo acórdão) → sem_efeito.
// Sanção "prevista" (decisão ainda não finalizada, ou texto com "prevista")
// não conta como aplicada.
//
// Relatoria e turma também são derivadas (sxRelatoria, sxOrgaoDaDecisao).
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
  cumprida: 'Cumprida pelo clube',
  sem_efeito: 'Sem efeito',
};
const SX_ORDEM_SITUACOES = Object.keys(SX_SITUACOES);
// Situações que fazem do processo um "processo com sanção" (a decisão aplicou
// sanção; o que aconteceu depois não apaga isso).
const SX_SITUACOES_COM_SANCAO = ['executada', 'aplicada', 'em_prazo', 'cumprida'];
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
  sem_despacho: 'Sem relatoria – sem despacho do relator',
  aguardando: 'Aguardando distribuição',
  sem_cadastro: 'Relator não lançado',
};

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
  if (item.situacao !== null && item.situacao !== undefined && !SX_SITUACOES[item.situacao]) return false;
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

// Relatoria de um processo: o relator, ou o motivo de não haver relator.
// { tipo: 'relator'|'presidencia'|'pss_sumario'|'sem_despacho'|'aguardando'|'sem_cadastro', nome, rotulo, alerta }
function sxRelatoria(rowsDoCaso, processo, decisao) {
  const n = normStatus((decisao && decisao.etapa) || '');
  if (n.includes('presidencia') || (decisao && ehIndeferimento(decisao.etapa))) return { tipo: 'presidencia', nome: '', rotulo: SX_RELATORIA.presidencia, alerta: false };
  const recursal = !!(decisao && ehEtapaRecursal(decisao.etapa));
  const despachos = (rowsDoCaso || []).filter((r) => ehDespachoRelator(r.etapa) && ehEtapaRecursal(r.etapa) === recursal);
  if (despachos.length) {
    const comNome = despachos.find((r) => String(r.responsavel || '').trim());
    if (comNome) { const nome = sxNomeRelator(comNome.responsavel); return { tipo: 'relator', nome, rotulo: nome, alerta: false }; }
    return { tipo: 'sem_cadastro', nome: '', rotulo: SX_RELATORIA.sem_cadastro, alerta: true, despacho: despachos[0] };
  }
  if (processo === 'PSS') return { tipo: 'pss_sumario', nome: '', rotulo: SX_RELATORIA.pss_sumario, alerta: false };
  if (!(rowsDoCaso || []).some((r) => ehDespachoDistribuicao(r.etapa))) return { tipo: 'aguardando', nome: '', rotulo: SX_RELATORIA.aguardando, alerta: false };
  return { tipo: 'sem_despacho', nome: '', rotulo: SX_RELATORIA.sem_despacho, alerta: false };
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

// ---------- o caso inteiro ----------

function sxMs(row) { return typeof opMs === 'function' ? opMs((row && (row.dataEnvio || row.dataEtapa)) || '') : 0; }
function sxAntes(a, b) { return (sxMs(a) - sxMs(b)) || ((Number(a.ordem) || 0) - (Number(b.ordem) || 0)); }
function sxEhCertificacao(row) { const n = normStatus((row && row.etapa) || ''); return n.includes('certifica') && n.includes('cumpriment'); }
function sxEhAguardando(row) { return normStatus((row && row.statusEtapa) || '').startsWith('aguardando'); }

// Resolve um caso (um item de caseSummaries(): { caso, rows, clube, serie, origem }).
// Devolve:
//   decisoes: uma por etapa de decisão ou de ordem, com os itens já com situação;
//   processos: um por processo sancionador, com os itens que ele aplicou
//     (um por tipo, na situação mais forte) e a relatoria;
//   ambiguos: o que não deu para ler com certeza.
function sxResolverCaso(c) {
  const rows = c.rows || [];
  const processosAntigos = processosSancionadoresDoCaso(c);
  const processoDoCaso = julgProcessoCaso(rows);
  const chaveProcesso = (row) => serieSancao(row.etapa) || ((ehEtapaRecursal(row.etapa) || ehIndeferimento(row.etapa) || ehReconsideracao(row.etapa)) && processoDoCaso) || 'Sem PSS/PSO';
  const ehDenuncia = normStatus(c.origem).includes('denuncia');
  const ordemDoCaso = (rows.find((r) => sxTipoEtapa(r) === 'ordem' && typeof arrDaLinha === 'function' && arrDaLinha(r) && arrDaLinha(r).multa) || null);

  const decisoes = rows.map((row) => {
    const tipo = sxTipoEtapa(row);
    if (!tipo) return null;
    const leitura = sxLerEtapa(row);
    const d = {
      row, tipo, caso: c.caso, clube: c.clube, serie: c.serie, origem: c.origem, processo: tipo === 'ordem' ? '' : chaveProcesso(row),
      ms: sxMs(row), data: row.dataEnvio || row.dataEtapa || '', finalizada: isFinalizada(row), leitura,
      itens: leitura.itens.map((it) => ({ ...it, situacao: null })), desfecho: leitura.desfecho, ambiguos: [], notas: leitura.notas.slice(),
      vigente: false, substituida: false, executora: false, prevista: leitura.prevista,
    };
    leitura.naoReconhecido.forEach((t) => d.ambiguos.push(`Texto não reconhecido: "${t}"`));
    // Multa sem valor: o valor da Ordem de Cumprimento do caso; sem ela, ambíguo.
    d.itens.filter((it) => it.tipo === 'multa' && !it.valor).forEach((it) => {
      if (tipo === 'decisao' && ordemDoCaso) { it.valor = arrDaLinha(ordemDoCaso).multa; d.notas.push('Valor da multa tirado da Ordem de Cumprimento do caso'); }
      else d.ambiguos.push('Multa sem valor, e o caso não tem Ordem de Cumprimento com valor');
    });
    if (tipo === 'decisao' && d.finalizada && !d.itens.length && !d.desfecho && !leitura.naoReconhecido.length) d.ambiguos.push('Decisão finalizada sem sanção nem desfecho escrito');
    return d;
  }).filter(Boolean);

  // Decisão em vigor de cada processo: a mesma que o painel antigo usa. Quando
  // ela é a Decisão da Presidência que só executa o bloqueio, a decisão em
  // vigor é a anterior, a que trouxe o transfer ban condicional.
  const valendo = (d) => d.tipo === 'decisao' && d.finalizada && !d.prevista;
  const decisaoDaLinha = new Map(decisoes.map((d) => [d.row, d]));
  decisoes.filter(valendo).forEach((d) => {
    const n = normStatus(d.row.etapa);
    const soTb = d.itens.length > 0 && d.itens.every((it) => it.tipo === 'transfer_ban' && it.modalidade === 'direta');
    const anteriorComTb = decisoes.some((o) => o !== d && valendo(o) && sxAntes(o.row, d.row) < 0 && o.itens.some((it) => it.tipo === 'transfer_ban' && it.modalidade === 'condicional'));
    if (ehDenuncia && n.includes('presidencia') && soTb && anteriorComTb) d.executora = true;
  });
  const vigentes = new Set();
  const vigenteDoProcesso = new Map();
  processosAntigos.forEach((p) => {
    if (!p.acordao || !p.decisaoFinalizada) return;
    let d = decisaoDaLinha.get(p.acordao);
    if (d && d.executora) d = decisoes.filter((o) => valendo(o) && !o.executora && o.processo === d.processo && sxAntes(o.row, d.row) < 0).sort((a, b) => sxAntes(b.row, a.row))[0] || d;
    if (d) { d.vigente = true; vigentes.add(d); vigenteDoProcesso.set(p, d); }
  });
  // Decisão finalizada que não é a em vigor do seu processo foi substituída
  // por uma posterior (Plenário, Reconsideração, novo acórdão).
  decisoes.filter(valendo).forEach((d) => { if (!d.vigente && !d.executora) d.substituida = true; });

  vigentes.forEach((d) => d.itens.forEach((it) => { it.situacao = it.modalidade === 'condicional' ? 'em_prazo' : 'aplicada'; }));
  decisoes.filter((d) => d.substituida).forEach((d) => d.itens.forEach((it) => { it.situacao = 'sem_efeito'; }));

  // Execução: Ordens de Cumprimento (já expedidas) e a Decisão da Presidência
  // que executa o bloqueio. Cada medida executa a condicional do mesmo tipo
  // ainda em prazo; sem condicional, executa a sanção direta do mesmo tipo
  // (a ordem cobra a multa que a decisão aplicou); sem nenhuma das duas, a
  // medida conta sozinha.
  const executoras = decisoes.filter((d) => (d.tipo === 'ordem' && d.itens.length && !sxEhAguardando(d.row)) || d.executora).sort((a, b) => sxAntes(a.row, b.row));
  const emVigor = (fora) => Array.from(vigentes).filter((d) => d !== fora).flatMap((d) => d.itens.map((it) => ({ d, it })));
  executoras.forEach((ex) => ex.itens.forEach((m) => {
    m.situacao = 'executada';
    const alvo = emVigor(ex).find(({ it }) => it.tipo === m.tipo && it.modalidade === 'condicional' && it.situacao === 'em_prazo')
      || emVigor(ex).find(({ it }) => it.tipo === m.tipo && it.modalidade === 'direta' && it.situacao === 'aplicada');
    if (alvo) {
      alvo.it.situacao = 'executada';
      alvo.it.executadaEm = ex.data;
      alvo.it.executadaPor = ex.row;
      alvo.it.valorExecutado = m.valor || alvo.it.valor || null;
      m.absorvido = alvo.d;
      return;
    }
    m.valorExecutado = m.valor || null;
  }));

  // Certificação de Cumprimento: o clube regularizou; o que ainda estava em
  // prazo foi cumprido.
  const certificacao = rows.filter((r) => sxEhCertificacao(r) && isFinalizada(r)).sort(sxAntes).pop();
  if (certificacao) emVigor().forEach(({ it }) => { if (it.situacao === 'em_prazo') { it.situacao = 'cumprida'; it.cumpridaEm = certificacao.dataEnvio || certificacao.dataEtapa || ''; } });

  // Processos: os itens de cada um, um por tipo, na situação mais forte.
  const ultimoProcesso = processosAntigos.filter((p) => p.acordao).sort((a, b) => sxMs(a.acordao) - sxMs(b.acordao)).map((p) => p.processo).pop() || (processosAntigos[0] && processosAntigos[0].processo) || 'Sem PSS/PSO';
  const processos = processosAntigos.map((p) => {
    const vigente = vigenteDoProcesso.get(p) || null;
    const avulsas = p.processo === ultimoProcesso ? executoras.flatMap((ex) => ex.itens.filter((m) => !m.absorvido).map((m) => ({ ...m, decisao: ex }))) : [];
    const doVigente = vigente ? vigente.itens.map((it) => ({ ...it, decisao: vigente })) : [];
    const porTipo = new Map();
    [...doVigente, ...avulsas].forEach((it) => {
      if (!it.situacao) return;
      const atual = porTipo.get(it.tipo);
      if (!atual || SX_ORDEM_SITUACOES.indexOf(it.situacao) < SX_ORDEM_SITUACOES.indexOf(atual.situacao)) porTipo.set(it.tipo, it);
    });
    const itens = SX_ORDEM_TIPOS.filter((t) => porTipo.has(t)).map((t) => porTipo.get(t));
    const relatoria = sxRelatoria(rows, p.processo, vigente ? vigente.row : p.acordao);
    return {
      chave: `${c.caso}|${p.processo}`, caso: c.caso, clube: c.clube, serie: c.serie, origem: c.origem, processo: p.processo, antigo: p,
      vigente, itens, relatoria,
      // Medidas de ordens que não executaram nenhuma condicional nem cobraram
      // uma sanção direta: contam sozinhas.
      avulsas,
      comSancao: itens.some((it) => SX_SITUACOES_COM_SANCAO.includes(it.situacao)),
      desfecho: vigente && !vigente.itens.length ? vigente.desfecho : null,
      recursoEmAndamento: !!(p.recursoEmJulgamento || p.reconsideracaoEmJulgamento),
    };
  });
  // Cada decisão sabe a que processo e relatoria pertence (para órgão e lista).
  decisoes.forEach((d) => {
    const p = processos.find((x) => x.vigente === d) || processos.find((x) => x.processo === d.processo) || processos.find((x) => x.processo === ultimoProcesso) || null;
    d.processoChave = p ? p.chave : `${c.caso}|${d.processo || ultimoProcesso}`;
    d.relatoria = p ? p.relatoria : sxRelatoria(rows, d.processo, d.row);
    d.orgao = d.tipo === 'ordem' ? 'Ordem de Cumprimento' : sxOrgaoDaDecisao(d.row, d.relatoria);
    d.recursoEmAndamento = !!(p && p.recursoEmAndamento && d.vigente);
  });
  const ambiguos = decisoes.flatMap((d) => d.ambiguos.map((motivo) => ({ decisao: d, motivo })));
  return { caso: c.caso, decisoes, processos, ambiguos };
}

// Todos os casos: decisões, processos, itens por processo e os números de
// conferência com o painel antigo.
function sxMontar(casos) {
  const resolvidos = (casos || []).map(sxResolverCaso);
  const decisoes = resolvidos.flatMap((r) => r.decisoes);
  const processos = resolvidos.flatMap((r) => r.processos);
  const ambiguos = resolvidos.flatMap((r) => r.ambiguos);
  const autos = (casos || []).flatMap((c) => c.rows.filter((r) => ehAutoInfracao(r.etapa)).map((row) => ({ row, caso: c.caso, clube: c.clube, serie: c.serie })));
  // Divergência com o painel antigo: processo que lá tem sanção aplicada e
  // aqui não (ou o contrário). Deve ficar vazia.
  const divergentes = processos.filter((p) => (p.antigo.situacao === 'aplicada') !== p.comSancao);
  return { decisoes, processos, ambiguos, autos, divergentes };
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
      sancoes: d.itens.map(sxItemParaGravar),
      desfecho: d.desfecho || null,
      sancoes_fonte: sxFonte(d.row),
    }))
    .filter((g, i, lista) => lista.findIndex((x) => x.id === g.id) === i);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SX_TIPOS, SX_ORDEM_TIPOS, SX_MODALIDADES, SX_SITUACOES, SX_ORDEM_SITUACOES, SX_SITUACOES_COM_SANCAO, SX_DESFECHOS, SX_RELATORES, SX_RELATORIA, SX_ORGAOS,
    sxChave, sxChaveFixa, sxLerTexto, sxValor, sxPrazo, sxItemValido, sxItemParaGravar, sxRelatorConhecido, sxNomeRelator, sxTurmaDoRelator, sxTurmaNormal,
  };
}
