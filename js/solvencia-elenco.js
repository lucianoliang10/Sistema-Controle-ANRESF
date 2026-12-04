// Solvência › Custo de elenco: folha mensal (CLT e direito de imagem) e luvas
// de atletas e comissão técnica, por clube, num ciclo de verificação. A
// primeira vez que a declaração pediu esses valores foi o 3º ciclo de 2026
// (corte em 31/10/2026).
//
// Vem da planilha "Folha e Luvas – Atletas e CT Ativos", lida no navegador de
// quem importa:
//   * aba "Resumo por clube": uma linha por clube, com os totais (pessoas,
//     CLT mensal, imagem mensal, folha mensal, folha declarada nos dados
//     gerais, luvas contratadas, pagas, a vencer e em atraso);
//   * aba "Por pessoa": separa atletas de comissão técnica e dá o detalhe de
//     cada pessoa (nome, categoria, cargo, CLT e imagem com início, término e
//     atraso, luvas). CPF, código do atleta, nome do arquivo de contrato e
//     observação NÃO são lidos;
//   * aba "Luvas – parcelas": as parcelas das luvas de cada pessoa (valor,
//     vencimento e situação), ligadas pelo nome dentro do clube.
// O total de cada clube fica junto do ciclo (coluna `elenco`); o detalhe por
// pessoa, numa coluna à parte (`elenco_pessoas`), lida só quando alguém abre
// um clube.
//
// Usado por js/panels/solvencia-elenco.js (tela e importação), por
// api/solvencia.js (conferência antes de gravar) e pelos testes.

const SOLV_ELENCO_VERSAO = 1;
const SOLV_ELENCO_ABAS = { resumo: 'Resumo por clube', pessoas: 'Por pessoa', parcelas: 'Luvas – parcelas' };
const SOLV_ELENCO_ABAS_PARCELAS = ['Luvas – parcelas', 'Luvas - parcelas', 'Luvas — parcelas'];
// Colunas lidas por pessoa (as de nome exato estão em SOLV_ELENCO_EXATAS).
const SOLV_ELENCO_COLUNAS_DETALHE = {
  clube: 'pasta do clube', nome: 'nome', categoria: 'categoria', cargo: 'cargo', origem: 'origem',
  clt: 'clt valor mensal', cltIni: 'clt inicio', cltFim: 'clt termino', cltMeses: 'clt meses em atraso', cltAtraso: 'clt valor em atraso', cltSit: 'clt situacao',
  imagem: 'imagem valor mensal', imgIni: 'imagem inicio', imgFim: 'imagem termino', imgMeses: 'imagem meses em atraso', imgAtraso: 'imagem valor em atraso', imgSit: 'imagem situacao',
  luvas: 'luvas valor total', luvasParcelas: 'luvas numero de parcelas', luvasEmAtraso: 'luvas parcelas em atraso', luvasAtraso: 'luvas valor em atraso', luvasSit: 'luvas situacao',
};
const SOLV_ELENCO_COLUNAS_PARCELAS = { clube: 'pasta do clube', nome: 'nome', parcela: 'parcela', valor: 'valor', vencimento: 'vencimento', situacao: 'situacao' };
const SOLV_ELENCO_EXATAS = new Set(['serie', 'categoria', 'nome', 'cargo', 'origem', 'parcela', 'situacao', 'vencimento']);
const SOLV_ELENCO_MAX_PESSOAS = 6000;
const SOLV_ELENCO_MAX_CLUBES = 200;
const SOLV_ELENCO_MAX_TEXTO = 120;
const SOLV_ELENCO_CPF = /(^|\D)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/;

// Campos numéricos de cada clube, na ordem em que aparecem na tela.
const SOLV_ELENCO_CAMPOS = ['pessoas', 'comClt', 'comImagem', 'clt', 'imagem', 'folha', 'folhaDeclarada', 'comLuvas', 'luvasContratadas', 'luvasPagas', 'luvasAVencer', 'luvasAtraso'];
// Começo do cabeçalho de cada coluna na aba "Resumo por clube".
const SOLV_ELENCO_COLUNAS_RESUMO = {
  serie: 'serie', clube: 'pasta do clube', oficial: 'clube padrao',
  pessoas: 'pessoas declaradas', comClt: 'com clt', comImagem: 'com imagem',
  clt: 'clt mensal', imagem: 'imagem mensal', folha: 'folha mensal clt imagem', folhaDeclarada: 'folha declarada',
  comLuvas: 'com luvas', luvasContratadas: 'luvas contratadas', luvasPagas: 'luvas pagas', luvasAVencer: 'luvas a vencer', luvasAtraso: 'luvas em atraso',
};
// As únicas colunas lidas na aba "Por pessoa".
const SOLV_ELENCO_COLUNAS_PESSOAS = { clube: 'pasta do clube', categoria: 'categoria', clt: 'clt valor mensal', imagem: 'imagem valor mensal', luvas: 'luvas valor total' };
// Categorias da planilha → grupos da tela.
const SOLV_ELENCO_GRUPOS = { atletas: 'Atletas', comissao: 'Comissão técnica' };
const SOLV_ELENCO_CATEGORIAS = { 'atleta profissional': 'atletas', 'treinador principal': 'comissao', 'comissao tecnica principal': 'comissao' };

function solvElencoChave(texto) {
  return String(texto === null || texto === undefined ? '' : texto).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function solvElencoNumero(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  const t = String(valor === null || valor === undefined ? '' : valor).trim();
  if (!t) return 0;
  const n = Number(/,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : 0;
}

function solvElencoTexto(valor) {
  return String(valor === null || valor === undefined ? '' : valor).replace(/\s+/g, ' ').trim().slice(0, SOLV_ELENCO_MAX_TEXTO);
}

// Linha do cabeçalho e posição de cada coluna pedida. Cada coluna casa pelo
// começo do nome (sem acento, sem pontuação).
function solvElencoCabecalho(matriz, colunas, obrigatorias) {
  for (let i = 0; i < Math.min(matriz.length, 10); i += 1) {
    const cab = (matriz[i] || []).map(solvElencoChave);
    const pos = {};
    Object.entries(colunas).forEach(([campo, inicio]) => {
      const j = cab.findIndex((c) => (SOLV_ELENCO_EXATAS.has(inicio) ? c === inicio : c.startsWith(inicio)));
      if (j >= 0) pos[campo] = j;
    });
    if (obrigatorias.every((c) => pos[c] !== undefined)) return { linha: i, pos };
  }
  return null;
}

// Data de corte que a planilha diz ter (nas notas ou no nome do arquivo):
// "31.10.2026" ou "2026.10.31" → "2026-10-31".
function solvElencoCorteDoTexto(texto) {
  const t = String(texto || '');
  let m = t.match(/(\d{4})[.\-_](\d{2})[.\-_](\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/(\d{2})[./](\d{2})[./](\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

// Lê a planilha. `abas` = { 'Resumo por clube': matriz, 'Por pessoa': matriz }.
// Devolve { clubes, avisos, corte } (corte: o que a planilha indica, ou '').
function solvLerElenco(abas, nomeArquivo = '') {
  const resumo = abas && abas[SOLV_ELENCO_ABAS.resumo];
  if (!Array.isArray(resumo)) throw new Error(`A planilha não tem a aba "${SOLV_ELENCO_ABAS.resumo}".`);
  const cab = solvElencoCabecalho(resumo, SOLV_ELENCO_COLUNAS_RESUMO, ['serie', 'clube', 'clt', 'imagem', 'folha']);
  if (!cab) throw new Error(`A aba "${SOLV_ELENCO_ABAS.resumo}" não tem as colunas esperadas (Série, Pasta do clube, CLT mensal, Imagem mensal e Folha mensal CLT + imagem).`);
  const avisos = [];
  const clubes = [];
  let corte = '';
  resumo.slice(cab.linha + 1).forEach((linha) => {
    const serie = solvElencoTexto(linha[cab.pos.serie]).toUpperCase();
    if (!corte) corte = solvElencoCorteDoTexto(linha.find((x) => typeof x === 'string' && /declara/i.test(x)));
    if (serie !== 'A' && serie !== 'B') return; // total, notas e linhas vazias
    const clube = solvElencoTexto(linha[cab.pos.clube]);
    if (!clube) return;
    const c = { serie, clube, oficial: cab.pos.oficial !== undefined ? solvElencoTexto(linha[cab.pos.oficial]) : '' };
    SOLV_ELENCO_CAMPOS.forEach((campo) => { c[campo] = cab.pos[campo] !== undefined ? Math.round(solvElencoNumero(linha[cab.pos[campo]]) * 100) / 100 : 0; });
    if (!c.folha) c.folha = Math.round((c.clt + c.imagem) * 100) / 100;
    c.cat = {};
    clubes.push(c);
  });
  if (!clubes.length) throw new Error(`A aba "${SOLV_ELENCO_ABAS.resumo}" não tem nenhum clube das séries A ou B.`);
  if (!corte) corte = solvElencoCorteDoTexto(nomeArquivo);

  // Atletas × comissão técnica, pela aba "Por pessoa" (só clube, categoria e valores).
  const pessoas = abas[SOLV_ELENCO_ABAS.pessoas];
  const cabP = Array.isArray(pessoas) ? solvElencoCabecalho(pessoas, SOLV_ELENCO_COLUNAS_PESSOAS, ['clube', 'categoria', 'clt', 'imagem']) : null;
  if (!cabP) avisos.push(`Sem a aba "${SOLV_ELENCO_ABAS.pessoas}" com Categoria, CLT e imagem: a separação entre atletas e comissão técnica não aparece.`);
  else {
    const porNome = new Map(clubes.map((c) => [solvElencoChave(c.clube), c]));
    const semClube = new Set();
    pessoas.slice(cabP.linha + 1).forEach((linha) => {
      const nome = solvElencoChave(linha[cabP.pos.clube]);
      if (!nome) return;
      const c = porNome.get(nome);
      if (!c) { semClube.add(solvElencoTexto(linha[cabP.pos.clube])); return; }
      const grupo = SOLV_ELENCO_CATEGORIAS[solvElencoChave(linha[cabP.pos.categoria])] || 'outros';
      const clt = solvElencoNumero(linha[cabP.pos.clt]);
      const imagem = solvElencoNumero(linha[cabP.pos.imagem]);
      const luvas = cabP.pos.luvas !== undefined ? solvElencoNumero(linha[cabP.pos.luvas]) : 0;
      if (!c.cat[grupo]) c.cat[grupo] = { pessoas: 0, clt: 0, imagem: 0, luvas: 0 };
      const g = c.cat[grupo];
      // A mesma pessoa pode vir em duas linhas (a importada, com valores, e a
      // incluída pelo clube, sem valores): conta só quem tem algum valor.
      if (clt > 0 || imagem > 0 || luvas > 0) g.pessoas += 1;
      g.clt += clt; g.imagem += imagem; g.luvas += luvas;
    });
    clubes.forEach((c) => Object.values(c.cat).forEach((g) => { ['clt', 'imagem', 'luvas'].forEach((k) => { g[k] = Math.round(g[k] * 100) / 100; }); }));
    if (semClube.size) avisos.push(`Linhas da aba "${SOLV_ELENCO_ABAS.pessoas}" de clubes que não estão no resumo: ${Array.from(semClube).join(', ')}.`);
    clubes.forEach((c) => {
      const soma = Object.values(c.cat).reduce((s, g) => s + g.clt + g.imagem, 0);
      if (Math.abs(soma - c.folha) > 1) avisos.push(`${c.clube}: a soma por pessoa (${Math.round(soma).toLocaleString('pt-BR')}) não bate com a folha do resumo (${Math.round(c.folha).toLocaleString('pt-BR')}).`);
    });
  }
  clubes.forEach((c) => {
    if (c.folhaDeclarada && Math.abs(c.folhaDeclarada - c.folha) > 1) avisos.push(`${c.clube}: folha declarada nos dados gerais (${Math.round(c.folhaDeclarada).toLocaleString('pt-BR')}) diferente da soma de CLT e imagem (${Math.round(c.folha).toLocaleString('pt-BR')}).`);
  });
  const detalhe = solvElencoLerPessoas(abas, clubes);
  if (detalhe.aviso) avisos.push(detalhe.aviso);
  return { clubes, avisos, corte, pessoas: detalhe.pessoas, resumoPessoas: detalhe.resumo };
}

// "2027-12-31", 46387 (data do Excel) ou "31/12/2027" → "2027-12-31".
function solvElencoData(valor) {
  if (valor === null || valor === undefined || valor === '') return '';
  if (typeof valor === 'number' && valor > 20000 && valor < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(valor) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  if (valor instanceof Date && Number.isFinite(valor.getTime())) return valor.toISOString().slice(0, 10);
  const t = String(valor).trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

// Situação de um débito ou parcela, em código curto.
function solvElencoSituacao(texto) {
  const k = solvElencoChave(texto);
  if (!k) return '';
  if (k.includes('acordo') || k.includes('litigio')) return 'acordo';
  if (k.includes('pago apos')) return 'pago_depois';
  if (k.includes('atraso') || k.includes('em aberto')) return 'aberto';
  if (k.includes('a vencer')) return 'a_vencer';
  if (k.startsWith('paga') || k === 'pago') return 'paga';
  return '';
}

// Detalhe por pessoa: { pessoas: { clube: [pessoa] }, resumo, aviso }.
// pessoa = { n, cat, cargo, inc, clt, cltIni, cltFim, cltAtraso, img, imgIni, imgFim, imgAtraso, luvas }
//   *Atraso = { meses, valor, sit } | null; luvas = { total, n, emAtraso, atraso, sit, parcelas: [[venc, valor, sit]] } | null
function solvElencoLerPessoas(abas, clubes) {
  const matriz = abas && abas[SOLV_ELENCO_ABAS.pessoas];
  const cab = Array.isArray(matriz) ? solvElencoCabecalho(matriz, SOLV_ELENCO_COLUNAS_DETALHE, ['clube', 'nome', 'categoria', 'clt', 'imagem']) : null;
  if (!cab) return { pessoas: null, resumo: null, aviso: Array.isArray(matriz) ? `A aba "${SOLV_ELENCO_ABAS.pessoas}" não tem as colunas Nome, Categoria, CLT e imagem: o detalhe por atleta não fica disponível.` : '' };
  const nomes = new Map(clubes.map((c) => [solvElencoChave(c.clube), c.clube]));
  const v = (linha, campo) => (cab.pos[campo] === undefined ? null : linha[cab.pos[campo]]);
  const num = (x) => Math.round(solvElencoNumero(x) * 100) / 100;
  const atraso = (meses, valor, sit) => { const val = num(valor); const m = Math.round(solvElencoNumero(meses)); return val > 0 || m > 0 ? { meses: m || 0, valor: val, sit: solvElencoSituacao(sit) } : null; };
  const pessoas = {};
  let lidas = 0; let juntadas = 0;
  matriz.slice(cab.linha + 1).forEach((linha) => {
    const clube = nomes.get(solvElencoChave(v(linha, 'clube')));
    const nome = solvElencoTexto(v(linha, 'nome'));
    if (!clube || !nome) return;
    const p = {
      n: nome, cat: SOLV_ELENCO_CATEGORIAS[solvElencoChave(v(linha, 'categoria'))] || 'outros', cargo: solvElencoTexto(v(linha, 'cargo')),
      inc: /clube/.test(solvElencoChave(v(linha, 'origem'))) ? 1 : 0,
      clt: num(v(linha, 'clt')), cltIni: solvElencoData(v(linha, 'cltIni')), cltFim: solvElencoData(v(linha, 'cltFim')), cltAtraso: atraso(v(linha, 'cltMeses'), v(linha, 'cltAtraso'), v(linha, 'cltSit')),
      img: num(v(linha, 'imagem')), imgIni: solvElencoData(v(linha, 'imgIni')), imgFim: solvElencoData(v(linha, 'imgFim')), imgAtraso: atraso(v(linha, 'imgMeses'), v(linha, 'imgAtraso'), v(linha, 'imgSit')),
      luvas: null,
    };
    const totalLuvas = num(v(linha, 'luvas'));
    if (totalLuvas > 0) p.luvas = { total: totalLuvas, n: Math.round(solvElencoNumero(v(linha, 'luvasParcelas'))) || 0, emAtraso: Math.round(solvElencoNumero(v(linha, 'luvasEmAtraso'))) || 0, atraso: num(v(linha, 'luvasAtraso')), sit: solvElencoSituacao(v(linha, 'luvasSit')), parcelas: [] };
    const lista = pessoas[clube] || (pessoas[clube] = []);
    // A mesma pessoa em duas linhas (a importada, com valores, e a incluída
    // pelo clube, sem valores): fica uma só.
    const semValor = !p.clt && !p.img && !p.luvas;
    const igual = lista.find((x) => solvElencoChave(x.n) === solvElencoChave(p.n));
    if (igual && semValor) { juntadas += 1; return; }
    if (igual && !igual.clt && !igual.img && !igual.luvas) { lista.splice(lista.indexOf(igual), 1, p); juntadas += 1; return; }
    lista.push(p); lidas += 1;
  });
  // Parcelas das luvas, pelo nome dentro do clube.
  const nomeAba = SOLV_ELENCO_ABAS_PARCELAS.find((n) => Array.isArray(abas[n]));
  let semDono = 0;
  if (nomeAba) {
    const mp = abas[nomeAba];
    const cp = solvElencoCabecalho(mp, SOLV_ELENCO_COLUNAS_PARCELAS, ['clube', 'nome', 'valor', 'vencimento']);
    if (cp) {
      mp.slice(cp.linha + 1).forEach((linha) => {
        const clube = nomes.get(solvElencoChave(linha[cp.pos.clube]));
        const nome = solvElencoChave(linha[cp.pos.nome]);
        if (!clube || !nome) return;
        const p = (pessoas[clube] || []).find((x) => solvElencoChave(x.n) === nome && x.luvas);
        if (!p) { semDono += 1; return; }
        p.luvas.parcelas.push([solvElencoData(linha[cp.pos.vencimento]), num(linha[cp.pos.valor]), solvElencoSituacao(cp.pos.situacao !== undefined ? linha[cp.pos.situacao] : '')]);
      });
      Object.values(pessoas).forEach((l) => l.forEach((p) => { if (p.luvas) p.luvas.parcelas.sort((a, b) => a[0].localeCompare(b[0])); }));
    }
  }
  Object.values(pessoas).forEach((l) => l.sort((a, b) => (b.clt + b.img) - (a.clt + a.img) || a.n.localeCompare(b.n, 'pt-BR')));
  return { pessoas, resumo: { pessoas: lidas, juntadas, parcelasSemDono: semDono }, aviso: semDono ? `${semDono} parcelas de luvas não acharam a pessoa pelo nome no clube e ficaram de fora do detalhe.` : '' };
}

// O detalhe por pessoa que vai para o banco (coluna elenco_pessoas).
function solvElencoPessoasParaGravar(lido, corte) {
  return lido && lido.pessoas ? { v: SOLV_ELENCO_VERSAO, corte, clubes: lido.pessoas } : null;
}

// Confere o detalhe por pessoa antes de gravar (no servidor).
function solvElencoConferirPessoas(dados, corte) {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return { erro: 'Detalhe por pessoa em formato inválido.' };
  if (dados.v !== SOLV_ELENCO_VERSAO || dados.corte !== corte) return { erro: 'Detalhe por pessoa de outra versão ou de outra data de corte.' };
  if (Object.keys(dados).some((k) => !['v', 'corte', 'clubes'].includes(k))) return { erro: 'O detalhe por pessoa tem campos que não são esperados.' };
  const clubes = dados.clubes;
  if (!clubes || typeof clubes !== 'object' || Array.isArray(clubes) || Object.keys(clubes).length > SOLV_ELENCO_MAX_CLUBES) return { erro: 'Lista de clubes do detalhe inválida.' };
  const texto = (t) => typeof t === 'string' && t.length <= SOLV_ELENCO_MAX_TEXTO && !SOLV_ELENCO_CPF.test(t);
  const numero = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const data = (d) => d === '' || (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d));
  const sit = (x) => ['', 'aberto', 'acordo', 'pago_depois', 'a_vencer', 'paga'].includes(x);
  const atraso = (a) => a === null || (a && typeof a === 'object' && Object.keys(a).every((k) => ['meses', 'valor', 'sit'].includes(k)) && numero(a.meses) && numero(a.valor) && sit(a.sit));
  const campos = new Set(['n', 'cat', 'cargo', 'inc', 'clt', 'cltIni', 'cltFim', 'cltAtraso', 'img', 'imgIni', 'imgFim', 'imgAtraso', 'luvas']);
  let total = 0;
  for (const [clube, lista] of Object.entries(clubes)) {
    if (!texto(clube) || !Array.isArray(lista)) return { erro: 'Clube do detalhe inválido.' };
    total += lista.length;
    if (total > SOLV_ELENCO_MAX_PESSOAS) return { erro: `Pessoas demais no detalhe (máximo de ${SOLV_ELENCO_MAX_PESSOAS}).` };
    for (const p of lista) {
      const onde = `${clube}: pessoa em formato inválido.`;
      if (!p || typeof p !== 'object' || Object.keys(p).some((k) => !campos.has(k))) return { erro: onde };
      if (!texto(p.n) || !p.n || !texto(p.cargo || '') || !['atletas', 'comissao', 'outros'].includes(p.cat) || ![0, 1].includes(p.inc)) return { erro: onde };
      if (!numero(p.clt) || !numero(p.img) || ![p.cltIni, p.cltFim, p.imgIni, p.imgFim].every(data) || !atraso(p.cltAtraso) || !atraso(p.imgAtraso)) return { erro: onde };
      const l = p.luvas;
      if (l !== null && !(l && typeof l === 'object' && numero(l.total) && numero(l.n) && numero(l.emAtraso) && numero(l.atraso) && sit(l.sit) && Array.isArray(l.parcelas) && l.parcelas.length <= 200
        && l.parcelas.every((x) => Array.isArray(x) && x.length === 3 && data(x[0]) && numero(x[1]) && sit(x[2])))) return { erro: `${clube}: luvas em formato inválido.` };
    }
  }
  return { resumo: { clubes: Object.keys(clubes).length, pessoas: total } };
}

// O que vai para o banco, junto do ciclo.
function solvElencoParaGravar(lido, corte) {
  return { v: SOLV_ELENCO_VERSAO, corte, clubes: lido.clubes, avisos: lido.avisos.slice(0, 100) };
}

// Confere o formato antes de gravar (no servidor). Devolve { erro } ou { resumo }.
function solvElencoConferir(elenco, corte) {
  if (!elenco || typeof elenco !== 'object' || Array.isArray(elenco)) return { erro: 'elenco deve ser um objeto.' };
  if (elenco.v !== SOLV_ELENCO_VERSAO) return { erro: 'Versão dos dados de elenco não reconhecida. Recarregue a página e importe de novo.' };
  if (elenco.corte !== corte) return { erro: 'A data de corte da folha não é a mesma do ciclo escolhido.' };
  const { clubes } = elenco;
  if (!Array.isArray(clubes) || !clubes.length) return { erro: 'A folha não tem nenhum clube.' };
  if (clubes.length > SOLV_ELENCO_MAX_CLUBES) return { erro: `Clubes demais (máximo de ${SOLV_ELENCO_MAX_CLUBES}).` };
  const texto = (t) => typeof t === 'string' && t.length <= SOLV_ELENCO_MAX_TEXTO && !SOLV_ELENCO_CPF.test(t);
  const numero = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  for (let i = 0; i < clubes.length; i += 1) {
    const c = clubes[i];
    const nome = `Clube ${i + 1}`;
    if (!c || typeof c !== 'object') return { erro: `${nome} em formato inválido.` };
    if (c.serie !== 'A' && c.serie !== 'B') return { erro: `${nome} com série inválida.` };
    if (!texto(c.clube) || !c.clube || !texto(c.oficial || '')) return { erro: `${nome} com nome inválido.` };
    if (!SOLV_ELENCO_CAMPOS.every((k) => numero(c[k]))) return { erro: `${nome} (${c.clube}) com valor inválido.` };
    const permitidos = new Set(['serie', 'clube', 'oficial', 'cat', ...SOLV_ELENCO_CAMPOS]);
    if (Object.keys(c).some((k) => !permitidos.has(k))) return { erro: `${nome} (${c.clube}) com campo que não é esperado.` };
    const cat = c.cat || {};
    if (typeof cat !== 'object' || Array.isArray(cat)) return { erro: `${nome} (${c.clube}) com categorias inválidas.` };
    for (const [grupo, g] of Object.entries(cat)) {
      if (!['atletas', 'comissao', 'outros'].includes(grupo)) return { erro: `${nome} (${c.clube}) com categoria desconhecida.` };
      if (!g || Object.keys(g).some((k) => !['pessoas', 'clt', 'imagem', 'luvas'].includes(k)) || !['pessoas', 'clt', 'imagem', 'luvas'].every((k) => numero(g[k]))) return { erro: `${nome} (${c.clube}) com categoria em formato inválido.` };
    }
  }
  const avisos = elenco.avisos === undefined ? [] : elenco.avisos;
  if (!Array.isArray(avisos) || avisos.length > 100 || !avisos.every((a) => typeof a === 'string' && a.length <= 300 && !SOLV_ELENCO_CPF.test(a))) return { erro: 'Lista de avisos inválida.' };
  if (Object.keys(elenco).some((k) => !['v', 'corte', 'clubes', 'avisos'].includes(k))) return { erro: 'A folha tem campos que não são esperados.' };
  return { resumo: solvElencoResumo(elenco) };
}

function solvElencoSoma(lista, campo) { return lista.reduce((s, c) => s + (Number(c[campo]) || 0), 0); }
function solvElencoMediana(valores) {
  const v = valores.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return 0;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Totais de um grupo de clubes.
function solvElencoTotais(clubes) {
  const t = { clubes: clubes.length };
  SOLV_ELENCO_CAMPOS.forEach((k) => { t[k] = solvElencoSoma(clubes, k); });
  t.media = clubes.length ? t.folha / clubes.length : 0;
  t.mediana = solvElencoMediana(clubes.map((c) => c.folha));
  t.imagemSobreFolha = t.folha ? t.imagem / t.folha : 0;
  const cat = (g, k) => clubes.reduce((s, c) => s + ((c.cat && c.cat[g] && c.cat[g][k]) || 0), 0);
  t.cat = Object.fromEntries(['atletas', 'comissao', 'outros'].map((g) => [g, { pessoas: cat(g, 'pessoas'), clt: cat(g, 'clt'), imagem: cat(g, 'imagem'), luvas: cat(g, 'luvas') }]));
  return t;
}

// Resumo que acompanha o ciclo na lista (sem os clubes).
function solvElencoResumo(elenco) {
  const clubes = (elenco && elenco.clubes) || [];
  const t = solvElencoTotais(clubes);
  return { clubes: clubes.length, folha: Math.round(t.folha), luvasAVencer: Math.round(t.luvasAVencer), luvasAtraso: Math.round(t.luvasAtraso) };
}

// Linhas da tela: clubes filtrados por série, ordenados, com a posição.
// ordem: 'folha' | 'imagem' | 'luvas' | 'atraso' | 'pessoas' | 'nome'.
function solvElencoVisao(elenco, { series = [], ordem = 'folha' } = {}) {
  const todos = ((elenco && elenco.clubes) || []).map((c) => {
    const atl = (c.cat && c.cat.atletas) || null;
    const com = (c.cat && c.cat.comissao) || null;
    return {
      ...c,
      imagemSobreFolha: c.folha ? c.imagem / c.folha : 0,
      folhaAtletas: atl ? atl.clt + atl.imagem : null,
      folhaComissao: com ? com.clt + com.imagem : null,
      atletas: atl ? atl.pessoas : null,
      porPessoa: c.pessoas ? c.folha / c.pessoas : 0,
    };
  });
  const filtrados = todos.filter((c) => !series.length || series.includes(c.serie));
  const chave = { folha: 'folha', imagem: 'imagem', luvas: 'luvasContratadas', atraso: 'luvasAtraso', pessoas: 'pessoas', porPessoa: 'porPessoa', imagemSobreFolha: 'imagemSobreFolha' }[ordem];
  const linhas = filtrados.slice().sort((a, b) => (chave ? (b[chave] - a[chave]) : 0) || a.clube.localeCompare(b.clube, 'pt-BR'));
  return {
    linhas,
    total: solvElencoTotais(filtrados),
    porSerie: ['A', 'B'].map((s) => ({ serie: s, ...solvElencoTotais(todos.filter((c) => c.serie === s)) })).filter((x) => x.clubes),
    maior: linhas.length ? Math.max(...linhas.map((c) => c.folha)) : 0,
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SOLV_ELENCO_VERSAO, SOLV_ELENCO_ABAS, SOLV_ELENCO_CAMPOS, SOLV_ELENCO_GRUPOS,
    solvLerElenco, solvElencoParaGravar, solvElencoConferir, solvElencoPessoasParaGravar, solvElencoConferirPessoas, solvElencoData, solvElencoTotais, solvElencoResumo, solvElencoVisao, solvElencoCorteDoTexto, solvElencoChave,
  };
}
