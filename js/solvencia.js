// Solvência: leitura da base consolidada dos ciclos de verificação, panorama
// e cruzamento entre clubes. Usado pelos painéis do grupo Solvência
// (js/panels/solvencia.js) e pelos testes.
//
// O regulamento tem três ciclos por ano, com data de corte em 28/02, 30/06 e
// 31/10. A base de cada ciclo tem uma linha por obrigação declarada:
//   * Atrasos – Empregados      (o clube deve a atletas e funcionários)
//   * Atrasos – Atletas e CT Ativos (atletas e comissão técnica em atividade;
//     a planilha separa, mas na análise conta junto com os empregados)
//   * Atrasos – Poder Público   (tributos e contribuições)
//   * Atrasos – Outros Clubes   (o clube DEVE a outro clube)
//   * Créditos – Outros Clubes  (o clube TEM A RECEBER de outro clube)
//   * Histórico de Aprovações   (sem valores; ignorado)
//
// Cruzamento: o que o devedor declarou em "Atrasos – Outros Clubes" contra o
// que o credor declarou em "Créditos – Outros Clubes". Só dá para cruzar
// quando os dois clubes entregam a declaração (séries A e B).
//
// A planilha existe em dois modelos:
//   * novo (3º ciclo de 2026 em diante): já traz "Clube Informante Padrão",
//     "Credor Padrão" e "Série Credor (Auxílio)", além da aba "Resumo";
//   * antigo: só os nomes como cada clube escreveu. Para saber que duas
//     grafias são o mesmo clube é preciso a planilha auxiliar (aba de nomes).
// Nos dois casos o nome padrão é resolvido NA LEITURA e fica gravado em cada
// linha, então panorama e cruzamento não dependem mais da planilha auxiliar.
//
// Privacidade: o CPF nunca sai da planilha, e os nomes de empregados são
// trocados por um número ("pessoa 12") já na leitura. Fica só o nome do atleta
// nas linhas entre clubes, que é o que permite cruzar.

const SOLV_TIPOS = {
  empregados: { rotulo: 'Empregados', atraso: true },
  publico: { rotulo: 'Poder público', atraso: true },
  clubes: { rotulo: 'Outros clubes', atraso: true },
  creditos: { rotulo: 'Créditos com outros clubes', atraso: false },
};
const SOLV_ORDEM_TIPOS = ['empregados', 'publico', 'clubes', 'creditos'];
const SOLV_ATRASOS = ['empregados', 'publico', 'clubes'];
const SOLV_FAIXAS = [[0, 30, 'Até 30 dias'], [31, 90, '31 a 90 dias'], [91, 180, '91 a 180 dias'], [181, 365, '181 a 365 dias'], [366, Infinity, 'Mais de 1 ano']];
const SOLV_SITUACOES = {
  confere: 'Confere',
  diferente: 'Valores diferentes',
  'so-credor': 'Só o credor declarou',
  'so-devedor': 'Só o devedor declarou',
};
const SOLV_GENERICAS = new Set(['CLUBE', 'CLUB', 'ESPORTE', 'SPORT', 'SPORTING', 'FUTEBOL', 'FOOTBALL', 'FOOT', 'BALL', 'DE', 'DO', 'DA', 'DOS', 'SAF', 'FC', 'EC', 'SC', 'SOCIEDADE', 'ANONIMA', 'ASSOCIACAO', 'ATLETICA', 'REGATAS', 'LTDA', 'S', 'A', 'SA', 'E']);
const SOLV_PARTICULAS = new Set(['DA', 'DE', 'DO', 'DAS', 'DOS', 'E']);
const SOLV_TOLERANCIA = 0.01; // valores iguais: diferença de até 1% (ou R$ 1)
const SOLV_NOTA_MINIMA = 0.82; // nomes de atleta parecidos o bastante para casar
const SOLV_SERIES_CRUZAMENTO = ['A', 'B'];
const SOLV_VERSAO_DADOS = 1;
const SOLV_COLUNAS_LINHA = 18; // tamanho de cada linha no formato compacto

function solvChave(texto) {
  return String(texto === null || texto === undefined ? '' : texto).normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

function solvTipo(texto) {
  const k = solvChave(texto);
  if (k.startsWith('CREDITOS')) return 'creditos';
  if (!k.startsWith('ATRASOS')) return '';
  // Atletas e comissão técnica ativos vêm num tipo à parte na planilha, mas
  // são dívida com empregados como as outras.
  if (k.includes('EMPREGADOS') || k.includes('ATLETAS')) return 'empregados';
  if (k.includes('PODER PUBLICO')) return 'publico';
  if (k.includes('OUTROS CLUBES')) return 'clubes';
  return '';
}

// Data da planilha -> 'aaaa-mm-dd'. Aceita o número de série do Excel, texto
// ISO e dd/mm/aaaa.
function solvDataIso(valor) {
  if (valor === null || valor === undefined || valor === '') return '';
  if (valor instanceof Date) return Number.isFinite(valor.getTime()) ? valor.toISOString().slice(0, 10) : '';
  if (typeof valor === 'number' || /^\d+(\.\d+)?$/.test(String(valor).trim())) {
    const n = Number(valor);
    if (!Number.isFinite(n) || n < 20000 || n > 80000) return '';
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000).toISOString().slice(0, 10);
  }
  const t = String(valor).trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

function solvNumero(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  const t = String(valor === null || valor === undefined ? '' : valor).trim();
  if (!t) return 0;
  const n = Number(/,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : 0;
}

function solvDias(deIso, ateIso) {
  if (!deIso || !ateIso) return null;
  return Math.round((Date.parse(`${ateIso}T00:00:00Z`) - Date.parse(`${deIso}T00:00:00Z`)) / 86400000);
}

// Status como o clube preencheu. Só acerta a grafia de "Em Aberto".
function solvStatus(texto) {
  const t = String(texto === null || texto === undefined ? '' : texto).replace(/\s+/g, ' ').trim();
  if (!t) return 'Não informado';
  return solvChave(t) === 'EM ABERTO' ? 'Em aberto' : t;
}

// Texto livre da planilha, sem nada que pareça CPF (com ou sem pontuação).
// O CPF tem coluna própria, que não é lida; isto cobre o clube que digita o
// número dentro de outro campo.
const SOLV_PADRAO_CPF = /(^|\D)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g;
function solvTexto(valor) {
  return String(valor === null || valor === undefined ? '' : valor).replace(SOLV_PADRAO_CPF, '$1').replace(/\s+/g, ' ').trim();
}

// Regime da dívida, pela Data de Registro BID: registrada até 31/12/2025 é
// do período TRANSITÓRIO; de 01/01/2026 em diante, de APLICAÇÃO PLENA.
// Dívida com o poder público não passa pelo BID: vale o vencimento (nos dois
// primeiros ciclos de 2026 a planilha já repetia o vencimento nessa coluna).
const SOLV_REGIMES = { transitoria: 'Transitória', plena: 'Aplicação plena', 'sem-data': 'Sem data de registro' };
const SOLV_INICIO_PLENA = '2026-01-01';
function solvRegime(registroIso, tipo = '', vencimentoIso = '') {
  const data = registroIso || (tipo === 'publico' ? vencimentoIso : '');
  if (!data) return 'sem-data';
  return data < SOLV_INICIO_PLENA ? 'transitoria' : 'plena';
}

function solvNucleo(texto) {
  return solvChave(texto).split(' ').filter((p) => p && !SOLV_GENERICAS.has(p));
}

// ---------- planilha auxiliar ----------

// Lê a planilha auxiliar. Recebe as abas ({ nome: matriz }) e acha, pelo
// cabeçalho, a lista de clubes que declaram (Nome, Série) e a lista de nomes
// (Clube, País, Localização, Clube Padrão).
function solvLerAuxilio(abas) {
  const matrizes = Object.values(abas || {}).filter((m) => Array.isArray(m) && m.length);
  const cabDe = (m) => (m[0] || []).map(solvChave);
  const ler = (matriz, campos) => {
    if (!matriz) return [];
    const cab = cabDe(matriz);
    const idx = Object.fromEntries(Object.entries(campos).map(([k, nome]) => [k, cab.indexOf(solvChave(nome))]));
    return matriz.slice(1).map((l) => Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, i >= 0 && l[i] !== null && l[i] !== undefined ? String(l[i]).trim() : '']))).filter((o) => Object.values(o).some(Boolean));
  };
  const abaNomes = matrizes.find((m) => cabDe(m).includes('CLUBE PADRAO') && cabDe(m).includes('CLUBE'));
  const abaInformantes = matrizes.find((m) => m !== abaNomes && cabDe(m).includes('NOME') && cabDe(m).includes('SERIE'));
  return {
    informantes: ler(abaInformantes, { nome: 'Nome', serie: 'Série', uf: 'UF' }).filter((x) => x.nome),
    nomes: ler(abaNomes, { nome: 'Clube', pais: 'País', local: 'Localização', padrao: 'Clube Padrão', serie: 'Série' }).filter((x) => x.nome && x.padrao),
  };
}

// De-para dos clubes, a partir da planilha auxiliar: todo nome que leva ao
// mesmo "clube padrão" é o mesmo clube.
function solvDePara(auxilio) {
  const padraoDe = new Map(); const localDe = new Map(); const localDoPadrao = new Map(); const serieDoPadrao = new Map();
  ((auxilio && auxilio.nomes) || []).forEach((n) => {
    const k = solvChave(n.nome); const kp = solvChave(n.padrao);
    padraoDe.set(k, n.padrao);
    if (!padraoDe.has(kp)) padraoDe.set(kp, n.padrao); // o próprio nome padrão também vale
    if (n.local) { localDe.set(k, n.local); if (!localDoPadrao.has(kp)) localDoPadrao.set(kp, n.local); }
    const serie = String(n.serie || '').trim().toUpperCase();
    if (/^[A-D]$/.test(serie) && !serieDoPadrao.has(kp)) serieDoPadrao.set(kp, serie);
  });
  const padroes = Array.from(new Set(padraoDe.values()));
  // Nome fora da lista: procura um clube padrão com o mesmo "miolo" do nome
  // (sem Esporte, Clube, SAF...). Só vale se for um só.
  const peloMiolo = (nome) => {
    const miolo = solvNucleo(nome).join(' ');
    const candidatos = padroes.filter((p) => miolo && solvNucleo(p).join(' ') === miolo);
    return candidatos.length === 1 ? candidatos[0] : '';
  };
  // A série de quem declara (lista de informantes) manda sobre a da aba de nomes.
  ((auxilio && auxilio.informantes) || []).forEach((inf) => {
    const padrao = padraoDe.get(solvChave(inf.nome)) || peloMiolo(inf.nome);
    const serie = String(inf.serie || '').trim().toUpperCase();
    if (padrao && /^[A-D]$/.test(serie)) serieDoPadrao.set(solvChave(padrao), serie);
  });
  return {
    temNomes: padraoDe.size > 0,
    padraoDe: (nome) => padraoDe.get(solvChave(nome)) || '',
    padraoAproximado: peloMiolo,
    serieDoPadrao: (padrao) => serieDoPadrao.get(solvChave(padrao)) || '',
    localDe: (nome, padrao = '') => localDe.get(solvChave(nome)) || localDoPadrao.get(solvChave(padrao)) || '',
  };
}

// ---------- leitura da base ----------

// Lê a aba "Consolidado": matriz de células, com o cabeçalho na primeira linha.
// `opcoes.auxilio`: resultado de solvLerAuxilio (obrigatório no modelo antigo).
// `opcoes.resumo`: matriz da aba "Resumo" do modelo novo, para saber quem
// entregou a declaração sem nenhuma linha.
// Devolve { corte, formato, linhas, declarantes, ignoradas, avisos }.
function solvLerBase(matriz, opcoes = {}) {
  const cab = ((matriz && matriz[0]) || []).map(solvChave);
  const col = (nome) => cab.indexOf(solvChave(nome));
  const c = {
    clube: col('Clube Informante'), clubePadrao: col('Clube Informante Padrão'), serie: col('Série'), tipo: col('Tipo'),
    credor: col('Credor'), credorPadrao: col('Credor Padrão'), credorSerie: col('Série Credor (Auxílio)'), atleta: col('Nome do Atleta'), cpf: col('CPF'),
    natureza: col('Natureza da Obrigação'), registro: col('Data de Registro BID'), corte: col('Data de Corte'), parcela: col('Parcela'), vencimento: col('Vencimento'), status: col('Status Atual'),
    moeda: col('Moeda'), valorMoeda: col('Valor Consolidado'), valor: col('Valor Total'), componente: col('Componente'),
  };
  const faltam = ['clube', 'tipo', 'credor', 'vencimento', 'valor', 'corte'].filter((k) => c[k] < 0);
  if (faltam.length) throw new Error(`A planilha não parece a base consolidada de solvência. Faltam as colunas: ${faltam.join(', ')}.`);
  const formato = c.credorPadrao >= 0 ? 'novo' : 'antigo';
  const dp = solvDePara(opcoes.auxilio);
  if (formato === 'antigo' && !dp.temNomes) {
    throw new Error('Esta planilha é do modelo antigo, sem a coluna "Credor Padrão". Escolha também a planilha auxiliar (a que tem a aba de nomes dos clubes), para o sistema saber quais nomes são do mesmo clube.');
  }
  const cel = (l, i) => (i >= 0 && l[i] !== null && l[i] !== undefined ? l[i] : '');
  const serieDe = (valor) => { const s = String(valor || '').trim().toUpperCase(); return /^[A-D]$/.test(s) ? s : ''; };

  const linhas = [];
  const pessoas = new Map(); // clube -> Map(chave da pessoa -> número)
  const cortes = new Map();
  const declarantes = new Map(); // todo clube que aparece na base, mesmo sem nenhum valor
  const rotulos = new Map(); // como o tipo veio escrito na planilha -> { tipo, linhas, valor }
  let ignoradas = 0;
  for (let i = 1; i < matriz.length; i += 1) {
    const l = matriz[i] || [];
    const tipo = solvTipo(l[c.tipo]);
    const clube = solvTexto(l[c.clube]);
    if (clube && !declarantes.has(clube)) {
      const padrao = formato === 'novo' ? solvTexto(cel(l, c.clubePadrao)) : (dp.padraoDe(clube) || dp.padraoAproximado(clube));
      declarantes.set(clube, { nome: clube, serie: serieDe(cel(l, c.serie)), padrao });
    }
    if (!tipo || !clube) { if (l.some((v) => v !== null && v !== undefined && v !== '')) ignoradas += 1; continue; }
    const corte = solvDataIso(l[c.corte]);
    cortes.set(corte, (cortes.get(corte) || 0) + 1);
    const linha = {
      clube, serie: serieDe(cel(l, c.serie)), tipo,
      natureza: solvTexto(cel(l, c.natureza)) || 'Não informada',
      vencimento: solvDataIso(l[c.vencimento]), registro: solvDataIso(cel(l, c.registro)), status: solvStatus(solvTexto(cel(l, c.status))),
      moeda: solvTexto(cel(l, c.moeda)).toUpperCase() || 'BRL', valor: solvNumero(l[c.valor]),
    };
    if (linha.moeda !== 'BRL' && c.valorMoeda >= 0) linha.valorMoeda = solvNumero(l[c.valorMoeda]);
    if (tipo === 'empregados') {
      // Sem nome e sem CPF: só um número por pessoa, dentro do clube.
      const quem = solvChave(String(cel(l, c.cpf)).replace(/\D/g, '')) || solvChave(l[c.credor]) || solvChave(cel(l, c.atleta));
      if (!pessoas.has(clube)) pessoas.set(clube, new Map());
      const doClube = pessoas.get(clube);
      if (!doClube.has(quem)) doClube.set(quem, doClube.size + 1);
      linha.pessoa = doClube.get(quem);
      const componente = solvTexto(cel(l, c.componente));
      if (componente) linha.componente = componente;
    } else {
      linha.contraparte = solvTexto(l[c.credor]);
      if (tipo !== 'publico') {
        linha.atleta = solvTexto(cel(l, c.atleta));
        linha.parcela = solvTexto(cel(l, c.parcela));
        const padrao = formato === 'novo' ? solvTexto(cel(l, c.credorPadrao)) : dp.padraoDe(linha.contraparte);
        linha.contrapartePadrao = padrao;
        linha.contraparteSerie = (formato === 'novo' ? serieDe(cel(l, c.credorSerie)) : '') || dp.serieDoPadrao(padrao);
        linha.contraparteLocal = dp.localDe(linha.contraparte, padrao);
      }
    }
    linhas.push(linha);
    const rotulo = solvTexto(l[c.tipo]);
    if (!rotulos.has(rotulo)) rotulos.set(rotulo, { rotulo, tipo, linhas: 0, valor: 0 });
    rotulos.get(rotulo).linhas += 1;
    rotulos.get(rotulo).valor += linha.valor;
  }
  const maisFrequente = Array.from(cortes.entries()).sort((a, b) => b[1] - a[1])[0];
  const corte = maisFrequente ? maisFrequente[0] : '';
  const avisos = [];
  if (!corte) throw new Error('A planilha não tem a Data de Corte preenchida. Sem ela não dá para saber de qual ciclo é a base.');
  if (cortes.size > 1) avisos.push(`A planilha traz mais de uma data de corte (${Array.from(cortes.keys()).map((d) => d || 'vazia').join(', ')}). Foi usada a mais frequente.`);

  // Quem entregou a declaração sem nenhuma linha (aba "Resumo" do modelo novo).
  solvDeclarantesDoResumo(opcoes.resumo).forEach((d) => { if (!declarantes.has(d.nome)) declarantes.set(d.nome, { ...d, padrao: dp.padraoDe(d.nome) }); });
  // Declarante sem nome padrão: procura, entre as contrapartes citadas pelos
  // outros clubes, um nome padrão DA MESMA SÉRIE que contenha o nome dele. Só
  // vale se for um só. A série evita ligar clubes diferentes com o mesmo nome.
  const usados = new Set(Array.from(declarantes.values()).map((d) => solvChave(d.padrao)).filter(Boolean));
  const citados = new Map(); // nome padrão -> série
  linhas.forEach((l) => { if (l.contrapartePadrao && l.contraparteSerie && !usados.has(solvChave(l.contrapartePadrao))) citados.set(l.contrapartePadrao, l.contraparteSerie); });
  declarantes.forEach((d) => {
    if (d.padrao || !d.serie) return;
    const miolo = solvNucleo(d.nome);
    const candidatos = Array.from(citados.entries()).filter(([p, serie]) => { const np = new Set(solvNucleo(p)); return serie === d.serie && miolo.length > 0 && miolo.every((x) => np.has(x)); });
    if (candidatos.length === 1) { d.padrao = candidatos[0][0]; d.padraoAproximado = true; }
  });
  return { corte, formato, linhas, declarantes: Array.from(declarantes.values()), ignoradas, avisos, rotulos: Array.from(rotulos.values()).map((r) => ({ ...r, valor: Math.round(r.valor) })) };
}

// Aba "Resumo" do modelo novo: uma linha por arquivo de clube. Devolve os
// clubes ("Pasta do clube") que não trouxeram nenhuma linha.
function solvDeclarantesDoResumo(matriz) {
  if (!Array.isArray(matriz) || !matriz.length) return [];
  const cab = (matriz[0] || []).map(solvChave);
  const iSerie = cab.findIndex((x) => x.startsWith('SERIE'));
  const iPasta = cab.findIndex((x) => x.startsWith('PASTA'));
  const iTotal = cab.findIndex((x) => x.startsWith('TOTAL'));
  if (iSerie < 0 || iPasta < 0 || iTotal < 0) return [];
  return matriz.slice(1).map((l) => ({ serie: String(l[iSerie] || '').trim().toUpperCase(), nome: solvTexto(l[iPasta]), total: solvNumero(l[iTotal]) }))
    .filter((x) => /^[A-D]$/.test(x.serie) && x.nome && x.total === 0)
    .map((x) => ({ nome: x.nome, serie: x.serie }));
}

function solvSoma(lista, campo = 'valor') {
  return lista.reduce((s, x) => s + (Number(x[campo]) || 0), 0);
}

function solvAgrupar(lista, chaveDe) {
  const m = new Map();
  lista.forEach((x) => { const k = chaveDe(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); });
  return m;
}

// Números que a tela mostra antes de gravar a importação, e que ficam
// guardados com o ciclo para a lista da Base de dados.
function solvResumoBase(base) {
  const porTipo = Object.fromEntries(SOLV_ORDEM_TIPOS.map((t) => { const ls = base.linhas.filter((l) => l.tipo === t); return [t, { linhas: ls.length, valor: Math.round(solvSoma(ls)) }]; }));
  const entreClubes = base.linhas.filter((l) => l.tipo === 'clubes' || l.tipo === 'creditos');
  const semPadrao = entreClubes.filter((l) => !l.contrapartePadrao);
  return {
    formato: base.formato, linhas: base.linhas.length, ignoradas: base.ignoradas,
    // Tipos da planilha que foram somados num só (ex.: Empregados + Atletas e CT Ativos).
    rotulosPorTipo: Object.fromEntries(SOLV_ORDEM_TIPOS.map((t) => [t, (base.rotulos || []).filter((r) => r.tipo === t)])),
    clubes: base.declarantes.length, clubesComLinhas: new Set(base.linhas.map((l) => l.clube)).size,
    porTipo, atraso: SOLV_ATRASOS.reduce((s, t) => s + porTipo[t].valor, 0), creditos: porTipo.creditos.valor,
    pessoas: Array.from(solvAgrupar(base.linhas.filter((l) => l.tipo === 'empregados'), (l) => l.clube).values()).reduce((s, ls) => s + new Set(ls.map((l) => l.pessoa)).size, 0),
    contrapartesSemPadrao: { linhas: semPadrao.length, valor: Math.round(solvSoma(semPadrao)), nomes: new Set(semPadrao.map((l) => solvChave(l.contraparte))).size },
    declarantesSemPadrao: base.declarantes.filter((d) => !d.padrao).map((d) => d.nome),
    temLocal: entreClubes.some((l) => l.contraparteLocal),
  };
}

// ---------- formato compacto (o que é gravado e o que trafega) ----------
// Os textos vão para um dicionário e cada linha vira uma lista de números:
// [tipo, clube, série, natureza, vencimento, registro, status, moeda, valor,
//  valor na moeda, pessoa, componente, contraparte, contraparte padrão,
//  série da contraparte, local da contraparte, atleta, parcela].
// Regime e dias de atraso não são gravados: saem das datas na leitura, então
// uma mudança de regra vale sem importar de novo.

function solvCompactar(base) {
  const dic = [''];
  const posicao = new Map([['', 0]]);
  const idx = (texto) => {
    const t = texto === null || texto === undefined ? '' : String(texto);
    if (!posicao.has(t)) { posicao.set(t, dic.length); dic.push(t); }
    return posicao.get(t);
  };
  const centavos = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const linhas = base.linhas.map((l) => [
    SOLV_ORDEM_TIPOS.indexOf(l.tipo), idx(l.clube), idx(l.serie), idx(l.natureza), idx(l.vencimento), idx(l.registro), idx(l.status), idx(l.moeda), centavos(l.valor),
    centavos(l.valorMoeda), Number(l.pessoa) || 0, idx(l.componente), idx(l.contraparte), idx(l.contrapartePadrao), idx(l.contraparteSerie), idx(l.contraparteLocal), idx(l.atleta), idx(l.parcela),
  ]);
  return { v: SOLV_VERSAO_DADOS, corte: base.corte, dic, declarantes: base.declarantes.map((d) => [d.nome, d.serie || '', d.padrao || '']), linhas };
}

// Formato compacto -> ciclo pronto para os cálculos: { corte, linhas, declarantes }.
function solvExpandir(dados) {
  if (!dados || dados.v !== SOLV_VERSAO_DADOS || !Array.isArray(dados.dic) || !Array.isArray(dados.linhas)) throw new Error('Os dados deste ciclo estão num formato que o sistema não reconhece. Importe a planilha de novo.');
  const t = (i) => dados.dic[i] || '';
  const corte = String(dados.corte || '');
  const linhas = dados.linhas.map((x) => {
    const tipo = SOLV_ORDEM_TIPOS[x[0]];
    const l = { clube: t(x[1]), serie: t(x[2]), tipo, natureza: t(x[3]), vencimento: t(x[4]), registro: t(x[5]), status: t(x[6]), moeda: t(x[7]) || 'BRL', valor: Number(x[8]) || 0 };
    l.dias = solvDias(l.vencimento, corte);
    l.regime = solvRegime(l.registro, tipo, l.vencimento);
    if (x[9]) l.valorMoeda = Number(x[9]);
    if (tipo === 'empregados') { l.pessoa = x[10]; if (x[11]) l.componente = t(x[11]); }
    else {
      l.contraparte = t(x[12]);
      if (tipo !== 'publico') { l.contrapartePadrao = t(x[13]); l.contraparteSerie = t(x[14]); l.contraparteLocal = t(x[15]); l.atleta = t(x[16]); l.parcela = t(x[17]); }
    }
    return l;
  }).filter((l) => l.tipo);
  const declarantes = (Array.isArray(dados.declarantes) ? dados.declarantes : []).map((d) => ({ nome: String(d[0] || ''), serie: String(d[1] || ''), padrao: String(d[2] || '') })).filter((d) => d.nome);
  return { corte, linhas, declarantes };
}

// Clubes que declaram no ciclo, pelo nome padrão: é assim que a contraparte
// de uma linha é reconhecida como um deles.
function solvDeclarantesPorPadrao(ciclo) {
  const mapa = new Map();
  (ciclo.declarantes || []).forEach((d) => { if (d.padrao) mapa.set(solvChave(d.padrao), d); });
  return mapa;
}

// ---------- panorama ----------
// Tudo o que a visão geral mostra de um ciclo.
// `filtro`: { series, clubes, status, regimes }, cada um uma lista de marcados.
function solvPanorama(ciclo, filtro = {}) {
  // Cada filtro é uma lista de valores marcados; lista vazia não filtra.
  const tem = (lista, valor) => !lista || !lista.length || lista.includes(valor);
  const todas = ciclo.linhas.filter((l) => tem(filtro.series, l.serie) && tem(filtro.clubes, l.clube) && tem(filtro.status, l.status) && tem(filtro.regimes, l.regime));
  const atrasos = todas.filter((l) => SOLV_TIPOS[l.tipo].atraso);
  const creditos = todas.filter((l) => l.tipo === 'creditos');
  const porTipo = Object.fromEntries(SOLV_ATRASOS.map((t) => { const ls = atrasos.filter((l) => l.tipo === t); return [t, { valor: solvSoma(ls), linhas: ls.length, clubes: new Set(ls.map((l) => l.clube)).size }]; }));
  const lista = (mapa, extra = () => ({})) => Array.from(mapa.entries()).map(([nome, ls]) => ({ nome, valor: solvSoma(ls), linhas: ls.length, ...extra(ls, nome) })).sort((a, b) => b.valor - a.valor);
  const clubes = lista(solvAgrupar(todas, (l) => l.clube), (ls) => {
    const at = ls.filter((l) => SOLV_TIPOS[l.tipo].atraso);
    return {
      serie: ls[0].serie, valor: solvSoma(at),
      empregados: solvSoma(at.filter((l) => l.tipo === 'empregados')), publico: solvSoma(at.filter((l) => l.tipo === 'publico')), clubes: solvSoma(at.filter((l) => l.tipo === 'clubes')),
      creditos: solvSoma(ls.filter((l) => l.tipo === 'creditos')),
      emAberto: solvSoma(at.filter((l) => l.status === 'Em aberto')),
      transitoria: solvSoma(at.filter((l) => l.regime === 'transitoria')), plena: solvSoma(at.filter((l) => l.regime === 'plena')),
      pessoas: new Set(at.filter((l) => l.tipo === 'empregados').map((l) => l.pessoa)).size,
    };
  });
  const faixas = SOLV_FAIXAS.map(([de, ate, rotulo]) => { const ls = atrasos.filter((l) => l.dias !== null && l.dias >= de && l.dias <= ate); return { rotulo, valor: solvSoma(ls), linhas: ls.length }; });
  // O que não tem idade: sem vencimento, ou com vencimento depois do corte.
  // Só aparecem quando existem, para as faixas somarem o total em atraso.
  [['Sem vencimento informado', (l) => l.dias === null], ['Vencimento depois da data de corte', (l) => l.dias !== null && l.dias < 0]].forEach(([rotulo, cabe]) => {
    const ls = atrasos.filter(cabe);
    if (ls.length) faixas.push({ rotulo, valor: solvSoma(ls), linhas: ls.length });
  });
  // A quem os clubes devem, entre clubes. Sem a localização (modelo novo sem
  // planilha auxiliar), o que não é série A ou B fica num grupo só.
  const porPadrao = solvDeclarantesPorPadrao(ciclo);
  const entreClubes = atrasos.filter((l) => l.tipo === 'clubes');
  const temLocal = entreClubes.some((l) => l.contraparteLocal);
  const local = (l) => {
    const declarante = porPadrao.get(solvChave(l.contrapartePadrao));
    if (SOLV_SERIES_CRUZAMENTO.includes(l.contraparteSerie || (declarante ? declarante.serie : ''))) return 'Clubes das séries A e B';
    if (!temLocal) return 'Outros clubes, do Brasil e do exterior';
    if (solvChave(l.contraparteLocal) === 'INTERNACIONAL') return 'Clubes do exterior';
    return l.contraparteLocal ? 'Outros clubes do Brasil' : 'Clubes sem localização informada';
  };
  return {
    clubesDeclarantes: new Set(todas.map((l) => l.clube)).size,
    total: solvSoma(atrasos), linhas: atrasos.length, porTipo,
    creditos: { valor: solvSoma(creditos), linhas: creditos.length, clubes: new Set(creditos.map((l) => l.clube)).size },
    pessoas: clubes.reduce((s, c) => s + c.pessoas, 0),
    porStatus: lista(solvAgrupar(atrasos, (l) => l.status || 'Não informado')),
    porRegime: Object.keys(SOLV_REGIMES).map((r) => { const ls = atrasos.filter((l) => l.regime === r); return { id: r, nome: SOLV_REGIMES[r], valor: solvSoma(ls), linhas: ls.length }; }).filter((x) => x.linhas || x.id !== 'sem-data'),
    porSerie: lista(solvAgrupar(atrasos, (l) => l.serie || 'Sem série'), (ls) => ({ clubes: new Set(ls.map((l) => l.clube)).size })).sort((a, b) => a.nome.localeCompare(b.nome)),
    porNatureza: Object.fromEntries(SOLV_ATRASOS.map((t) => [t, lista(solvAgrupar(atrasos.filter((l) => l.tipo === t), (l) => l.natureza)).slice(0, 8)])),
    porCredorDeClubes: lista(solvAgrupar(entreClubes, local)),
    faixas, clubes,
  };
}

// Compara o panorama de um ciclo com o do ciclo anterior, clube a clube.
function solvVariacao(atual, anterior) {
  if (!anterior) return null;
  const antes = new Map(anterior.clubes.map((c) => [c.nome, c.valor]));
  return {
    total: atual.total - anterior.total,
    porTipo: Object.fromEntries(SOLV_ATRASOS.map((t) => [t, atual.porTipo[t].valor - anterior.porTipo[t].valor])),
    creditos: atual.creditos.valor - anterior.creditos.valor,
    clubes: new Map(atual.clubes.map((c) => [c.nome, antes.has(c.nome) ? c.valor - antes.get(c.nome) : null])),
  };
}

// ---------- cruzamento ----------

// Nota de 0 a 1 de quanto dois nomes (já em solvChave) são a mesma pessoa.
function solvSemelhanca(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  // "da", "de", "dos" não contam: um lado escreve e o outro não.
  const semParticulas = (t) => t.split(' ').filter((p) => !SOLV_PARTICULAS.has(p));
  const ta = semParticulas(a); const tb = semParticulas(b);
  if (ta.length && ta.join(' ') === tb.join(' ')) return 0.97;
  const sa = new Set(ta); const sb = new Set(tb);
  const comuns = ta.filter((p) => sb.has(p)).length;
  const contido = ta.every((p) => sb.has(p)) || tb.every((p) => sa.has(p));
  if (comuns >= 2 && contido) return 0.95;                                   // nome curto dentro do completo
  if (comuns >= 2 && ta[0] === tb[0] && ta[ta.length - 1] === tb[tb.length - 1]) return 0.9; // mesmo primeiro e último nome
  // Letras em pares (coeficiente de Dice): pega erro de digitação.
  const pares = (t) => { const m = new Map(); for (let i = 0; i < t.length - 1; i += 1) { const p = t.slice(i, i + 2); m.set(p, (m.get(p) || 0) + 1); } return m; };
  const pa = pares(a); const pb = pares(b);
  let iguais = 0;
  pa.forEach((n, p) => { iguais += Math.min(n, pb.get(p) || 0); });
  return (2 * iguais) / Math.max(a.length - 1 + b.length - 1, 1);
}

function solvLadoDoItem(linhas) {
  return {
    valor: solvSoma(linhas),
    linhas: linhas.slice().sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento))).map((l) => ({ parcela: l.parcela || '', vencimento: l.vencimento, dias: l.dias, status: l.status, natureza: l.natureza, valor: l.valor, moeda: l.moeda, valorMoeda: l.valorMoeda })),
  };
}

// Cruza o que os devedores declararam com o que os credores declararam, só
// entre clubes das séries que entregam a declaração (A e B). Um item =
// devedor + credor + atleta.
function solvCruzamento(ciclo, series = SOLV_SERIES_CRUZAMENTO) {
  const porPadrao = solvDeclarantesPorPadrao(ciclo);
  const serieDoClube = new Map((ciclo.declarantes || []).map((d) => [d.nome, d.serie]));
  const lados = { devedor: new Map(), credor: new Map() }; // "devedor|credor" -> Map(atleta -> linhas)
  // O que não entra: contraparte que não entrega a declaração, e contraparte
  // cujo nome não foi reconhecido (sem nome padrão).
  const fora = { atrasos: 0, creditos: 0, semPadrao: { linhas: 0, valor: 0 } };
  const guardar = (lado, devedor, credor, l) => {
    const par = `${devedor}|${credor}`;
    if (!lados[lado].has(par)) lados[lado].set(par, new Map());
    const k = solvChave(l.atleta) || '(SEM ATLETA)';
    if (!lados[lado].get(par).has(k)) lados[lado].get(par).set(k, []);
    lados[lado].get(par).get(k).push(l);
  };
  ciclo.linhas.forEach((l) => {
    if (l.tipo !== 'clubes' && l.tipo !== 'creditos') return;
    const outro = l.contrapartePadrao ? porPadrao.get(solvChave(l.contrapartePadrao)) : null;
    if (!l.contrapartePadrao) { fora.semPadrao.linhas += 1; fora.semPadrao.valor += l.valor; }
    if (!outro || outro.nome === l.clube || !series.includes(outro.serie) || !series.includes(serieDoClube.get(l.clube) || l.serie)) { fora[l.tipo === 'clubes' ? 'atrasos' : 'creditos'] += l.valor; return; }
    if (l.tipo === 'clubes') guardar('devedor', l.clube, outro.nome, l);
    else guardar('credor', outro.nome, l.clube, l);
  });
  const itens = [];
  const paresChaves = Array.from(new Set([...lados.devedor.keys(), ...lados.credor.keys()])).sort();
  paresChaves.forEach((par) => {
    const [devedor, credor] = par.split('|');
    const d = lados.devedor.get(par) || new Map();
    const c = lados.credor.get(par) || new Map();
    const usadosC = new Set();
    const casados = [];
    d.forEach((_, k) => { if (c.has(k)) { casados.push([k, k, 1]); usadosC.add(k); } });
    const usadosD = new Set(casados.map((x) => x[0]));
    // Nomes diferentes: casa cada um com o mais parecido do outro lado.
    const candidatos = [];
    d.forEach((_, kd) => { if (usadosD.has(kd)) return; c.forEach((__, kc) => { if (usadosC.has(kc)) return; const nota = solvSemelhanca(kd, kc); if (nota >= SOLV_NOTA_MINIMA) candidatos.push([nota, kd, kc]); }); });
    candidatos.sort((a, b) => b[0] - a[0]).forEach(([nota, kd, kc]) => { if (usadosD.has(kd) || usadosC.has(kc)) return; casados.push([kd, kc, nota]); usadosD.add(kd); usadosC.add(kc); });
    const base = { devedor, credor, serieDevedor: serieDoClube.get(devedor) || '', serieCredor: serieDoClube.get(credor) || '' };
    const nomeDe = (ls) => ls[0].atleta || 'Sem atleta informado';
    casados.forEach(([kd, kc, nota]) => {
      const ladoDevedor = solvLadoDoItem(d.get(kd)); const ladoCredor = solvLadoDoItem(c.get(kc));
      const diferenca = ladoCredor.valor - ladoDevedor.valor;
      const igual = Math.abs(diferenca) <= Math.max(1, SOLV_TOLERANCIA * Math.max(ladoDevedor.valor, ladoCredor.valor));
      itens.push({ ...base, atleta: nomeDe(d.get(kd)), atletaNoCredor: nota < 1 ? nomeDe(c.get(kc)) : '', nota, ladoDevedor, ladoCredor, diferenca, situacao: igual ? 'confere' : 'diferente' });
    });
    d.forEach((ls, k) => { if (!usadosD.has(k)) { const lado = solvLadoDoItem(ls); itens.push({ ...base, atleta: nomeDe(ls), atletaNoCredor: '', nota: 0, ladoDevedor: lado, ladoCredor: null, diferenca: -lado.valor, situacao: 'so-devedor' }); } });
    c.forEach((ls, k) => { if (!usadosC.has(k)) { const lado = solvLadoDoItem(ls); itens.push({ ...base, atleta: nomeDe(ls), atletaNoCredor: '', nota: 0, ladoDevedor: null, ladoCredor: lado, diferenca: lado.valor, situacao: 'so-credor' }); } });
  });
  return { itens, foraDoCruzamento: fora, declarantesSemPadrao: (ciclo.declarantes || []).filter((d) => !d.padrao && series.includes(d.serie)).map((d) => d.nome) };
}

const solvValorDevedor = (i) => (i.ladoDevedor ? i.ladoDevedor.valor : 0);
const solvValorCredor = (i) => (i.ladoCredor ? i.ladoCredor.valor : 0);

// Números do cruzamento para um conjunto de itens (já filtrado ou não).
function solvResumoCruzamento(itens) {
  const porSituacao = Object.fromEntries(Object.keys(SOLV_SITUACOES).map((s) => { const ls = itens.filter((i) => i.situacao === s); return [s, { itens: ls.length, devedor: ls.reduce((t, i) => t + solvValorDevedor(i), 0), credor: ls.reduce((t, i) => t + solvValorCredor(i), 0) }]; }));
  const pares = Array.from(solvAgrupar(itens, (i) => `${i.devedor}|${i.credor}`).values()).map((ls) => {
    const situacoes = new Set(ls.map((i) => i.situacao));
    return {
      devedor: ls[0].devedor, credor: ls[0].credor, serieDevedor: ls[0].serieDevedor, serieCredor: ls[0].serieCredor, itens: ls,
      valorDevedor: ls.reduce((t, i) => t + solvValorDevedor(i), 0), valorCredor: ls.reduce((t, i) => t + solvValorCredor(i), 0),
      // A pior situação do par manda: omissão do devedor antes de tudo.
      situacao: ['so-credor', 'diferente', 'so-devedor', 'confere'].find((s) => situacoes.has(s)),
    };
  }).sort((a, b) => Math.abs(b.valorCredor - b.valorDevedor) - Math.abs(a.valorCredor - a.valorDevedor));
  // Por clube, no papel de devedor: quanto ele declarou e quanto os credores apontam.
  const devedores = Array.from(solvAgrupar(itens, (i) => i.devedor).entries()).map(([clube, ls]) => ({
    clube, serie: ls[0].serieDevedor, declarou: ls.reduce((t, i) => t + solvValorDevedor(i), 0), apontado: ls.reduce((t, i) => t + solvValorCredor(i), 0),
    naoDeclarado: ls.filter((i) => i.situacao === 'so-credor').reduce((t, i) => t + solvValorCredor(i), 0),
    itensNaoDeclarados: ls.filter((i) => i.situacao === 'so-credor').length,
  })).sort((a, b) => b.naoDeclarado - a.naoDeclarado);
  return {
    itens: itens.length, pares, devedores, porSituacao,
    valorDevedor: itens.reduce((t, i) => t + solvValorDevedor(i), 0), valorCredor: itens.reduce((t, i) => t + solvValorCredor(i), 0),
    aproximados: itens.filter((i) => i.nota > 0 && i.nota < 1).length,
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SOLV_TIPOS, SOLV_ORDEM_TIPOS, SOLV_ATRASOS, SOLV_SITUACOES, SOLV_REGIMES, SOLV_VERSAO_DADOS, SOLV_COLUNAS_LINHA,
    solvRegime, solvChave, solvTipo, solvDataIso, solvNumero, solvStatus, solvTexto, solvLerAuxilio, solvDePara, solvLerBase, solvDeclarantesDoResumo, solvResumoBase,
    solvCompactar, solvExpandir, solvPanorama, solvVariacao, solvSemelhanca, solvCruzamento, solvResumoCruzamento,
  };
}
