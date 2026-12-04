// Solvência: bases consolidadas dos ciclos de verificação (28/02, 30/06 e
// 31/10 de cada ano), usadas pelos painéis Panorama e Cruzamento.
//
// Tabela (criada à mão no SQL Editor do Supabase):
//   * solvencia_ciclos — uma linha por ciclo, com a data de corte como chave e
//     a base inteira em `dados` (jsonb), no formato compacto de js/solvencia.js:
//     um dicionário de textos e uma lista de números por obrigação declarada.
//
// A planilha é lida no navegador de quem importa. O que chega aqui já vem sem
// CPF e sem nome de empregado (cada pessoa é um número dentro do clube); esta
// rota confere o formato e recusa a carga se achar algo com cara de CPF.
//
// GET  /api/solvencia                  → lista dos ciclos (sem as linhas) e o perfil.
// GET  /api/solvencia?corte=AAAA-MM-DD → a base de um ciclo.
// POST { acao: 'importar', corte, arquivo, formato, dados } → grava o ciclo,
//        substituindo o da mesma data de corte; só administradores.
// POST { acao: 'excluir', corte }      → apaga o ciclo; só administradores.
// POST { acao: 'importar-elenco', corte, arquivo, elenco, pessoas } → grava a
//        folha e as luvas de atletas e comissão técnica do ciclo: os totais
//        por clube na coluna `elenco` e o detalhe por pessoa (nome, sem CPF)
//        em `elenco_pessoas`; só administradores. O ciclo já precisa ter a
//        base consolidada importada.
// GET  /api/solvencia?corte=AAAA-MM-DD&parte=pessoas → o detalhe por pessoa.
// POST { acao: 'excluir-elenco', corte } → apaga só a folha e as luvas.
//
// A coluna `elenco` (jsonb) é criada à mão no SQL Editor. Enquanto não
// existir, a lista continua funcionando e a importação da folha avisa.

const { verificarAutenticacao } = require('./_auth');
const { montarUsuario } = require('./login');
const { solvElencoConferir, solvElencoConferirPessoas } = require('../js/solvencia-elenco.js');

const TABELA = 'solvencia_ciclos';
const VERSAO_DADOS = 1;
const COLUNAS_LINHA = 18;
const TIPOS = ['empregados', 'publico', 'clubes', 'creditos'];
const MAX_LINHAS = 100000;
const MAX_TEXTOS = 100000;
const MAX_TEXTO = 400;
const MAX_DECLARANTES = 500;
const MAX_BYTES = 4 * 1024 * 1024; // a Vercel recusa corpo acima de 4,5 MB
// Colunas de cada linha que apontam para o dicionário de textos.
const COLUNAS_DE_TEXTO = [1, 2, 3, 4, 5, 6, 7, 11, 12, 13, 14, 15, 16, 17];
const PADRAO_CPF = /(^|\D)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/;

function responder(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function getSupabaseConfig() {
  const rawUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_KEY;
  if (!rawUrl || !supabaseKey) throw new Error('Variáveis de ambiente do Supabase não configuradas.');
  const supabaseUrl = rawUrl.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  return { supabaseUrl, supabaseKey };
}

function obterCorpo(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') return JSON.parse(req.body);
  return req.body;
}

async function rest(caminho, opcoes = {}) {
  const { supabaseUrl, supabaseKey } = getSupabaseConfig();
  const resposta = await fetch(`${supabaseUrl}/rest/v1/${caminho}`, {
    method: opcoes.method || 'GET',
    headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
    body: opcoes.body === undefined ? undefined : JSON.stringify(opcoes.body),
  });
  const dados = await resposta.json().catch(() => null);
  return { ok: resposta.ok, status: resposta.status, dados };
}

// A tabela ainda não foi criada no Supabase?
function faltaTabela(r) {
  const codigo = r.dados && r.dados.code;
  return !r.ok && (codigo === 'PGRST205' || codigo === '42P01' || (r.status === 404 && /solvencia_/.test(JSON.stringify(r.dados || ''))));
}

// A coluna `elenco` ainda não foi criada?
function faltaColunaElenco(r) {
  const d = r.dados || {};
  return !r.ok && (d.code === '42703' || d.code === 'PGRST204') && /elenco/.test(JSON.stringify(d));
}
function faltaColunaPessoas(r) {
  const d = r.dados || {};
  return !r.ok && (d.code === '42703' || d.code === 'PGRST204') && /elenco_pessoas/.test(JSON.stringify(d));
}

function erroSupabase(res, r, mensagem) {
  if (faltaTabela(r)) return responder(res, 409, { erro: 'A tabela da solvência ainda não foi criada no Supabase.', semTabela: true });
  return responder(res, r.status >= 400 ? r.status : 500, { erro: mensagem, detalhe: r.dados });
}

// 'AAAA-MM-DD' de uma data que existe.
function corteValido(valor) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const d = new Date(`${valor}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === valor;
}

// Confere a base no formato compacto. Devolve { erro } ou { resumo }, com os
// números contados aqui (não os que o navegador mandou).
function conferirDados(dados, corte) {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return { erro: 'dados deve ser um objeto.' };
  if (dados.v !== VERSAO_DADOS) return { erro: 'Versão dos dados não reconhecida. Recarregue a página e importe de novo.' };
  if (dados.corte !== corte) return { erro: 'A data de corte dos dados não é a mesma informada.' };
  const { dic, linhas } = dados;
  const declarantes = dados.declarantes === undefined ? [] : dados.declarantes;
  if (!Array.isArray(dic) || dic.length === 0 || dic.length > MAX_TEXTOS || dic[0] !== '') return { erro: 'Dicionário de textos inválido.' };
  if (!dic.every((t) => typeof t === 'string' && t.length <= MAX_TEXTO)) return { erro: 'Dicionário de textos inválido: há texto longo demais ou que não é texto.' };
  if (dic.some((t) => PADRAO_CPF.test(t))) return { erro: 'A carga foi recusada: há um texto com formato de CPF. O CPF não pode ser gravado no sistema.' };
  if (!Array.isArray(linhas) || linhas.length === 0) return { erro: 'A base não tem nenhuma linha.' };
  if (linhas.length > MAX_LINHAS) return { erro: `A base tem linhas demais (máximo de ${MAX_LINHAS}).` };
  if (!Array.isArray(declarantes) || declarantes.length > MAX_DECLARANTES || !declarantes.every((d) => Array.isArray(d) && d.length === 3 && d.every((x) => typeof x === 'string' && x.length <= MAX_TEXTO && !PADRAO_CPF.test(x)))) return { erro: 'Lista de clubes declarantes inválida.' };

  const porTipo = Object.fromEntries(TIPOS.map((t) => [t, { linhas: 0, valor: 0 }]));
  for (let i = 0; i < linhas.length; i += 1) {
    const l = linhas[i];
    if (!Array.isArray(l) || l.length !== COLUNAS_LINHA || !l.every((x) => typeof x === 'number' && Number.isFinite(x))) return { erro: `Linha ${i + 1} da base em formato inválido.` };
    if (!Number.isInteger(l[0]) || l[0] < 0 || l[0] >= TIPOS.length) return { erro: `Linha ${i + 1} da base com tipo inválido.` };
    if (!COLUNAS_DE_TEXTO.every((c) => Number.isInteger(l[c]) && l[c] >= 0 && l[c] < dic.length)) return { erro: `Linha ${i + 1} da base aponta para um texto que não existe.` };
    if (!Number.isInteger(l[10]) || l[10] < 0) return { erro: `Linha ${i + 1} da base com número de pessoa inválido.` };
    porTipo[TIPOS[l[0]]].linhas += 1;
    porTipo[TIPOS[l[0]]].valor += l[8];
  }
  TIPOS.forEach((t) => { porTipo[t].valor = Math.round(porTipo[t].valor); });
  return {
    resumo: {
      linhas: linhas.length, clubes: declarantes.length, porTipo,
      atraso: porTipo.empregados.valor + porTipo.publico.valor + porTipo.clubes.valor, creditos: porTipo.creditos.valor,
    },
  };
}

// ---------- leitura ----------

async function listar(req, res, usuario) {
  const url = new URL(req.url || '/', 'http://local');
  const corte = url.searchParams.get('corte');
  if (corte && url.searchParams.get('parte') === 'pessoas') {
    if (!corteValido(corte)) return responder(res, 400, { erro: 'corte inválido. Use AAAA-MM-DD.' });
    const r = await rest(`${TABELA}?select=corte,elenco_pessoas&corte=eq.${corte}`);
    if (faltaColunaPessoas(r)) return responder(res, 200, { corte, pessoas: null, semColunaPessoas: true });
    if (!r.ok) return erroSupabase(res, r, 'Erro ao ler o detalhe por pessoa.');
    const linha = Array.isArray(r.dados) ? r.dados[0] : null;
    if (!linha) return responder(res, 404, { erro: 'Não há base importada para esta data de corte.' });
    return responder(res, 200, { corte, pessoas: linha.elenco_pessoas || null });
  }
  if (corte) {
    if (!corteValido(corte)) return responder(res, 400, { erro: 'corte inválido. Use AAAA-MM-DD.' });
    const r = await rest(`${TABELA}?select=corte,dados&corte=eq.${corte}`);
    if (!r.ok) return erroSupabase(res, r, 'Erro ao ler a base do ciclo.');
    const linha = Array.isArray(r.dados) ? r.dados[0] : null;
    if (!linha) return responder(res, 404, { erro: 'Não há base importada para esta data de corte.' });
    return responder(res, 200, { corte: linha.corte, dados: linha.dados });
  }
  // A folha e as luvas (por clube, pequenas) vêm junto da lista.
  let r = await rest(`${TABELA}?select=corte,arquivo,resumo,importado_em,importado_por,elenco&order=corte.asc`);
  let semColunaElenco = false;
  if (faltaColunaElenco(r)) {
    semColunaElenco = true;
    r = await rest(`${TABELA}?select=corte,arquivo,resumo,importado_em,importado_por&order=corte.asc`);
  }
  if (!r.ok) {
    if (faltaTabela(r)) return responder(res, 200, { ciclos: [], semTabela: true, perfil: usuario.perfil });
    return erroSupabase(res, r, 'Erro ao ler os ciclos de solvência.');
  }
  return responder(res, 200, { ciclos: Array.isArray(r.dados) ? r.dados : [], perfil: usuario.perfil, ...(semColunaElenco ? { semColunaElenco: true } : {}) });
}

// ---------- gravação ----------

async function importar(corpo, res, usuario) {
  if (!corteValido(corpo.corte)) return responder(res, 400, { erro: 'corte inválido. Use AAAA-MM-DD.' });
  const conferido = conferirDados(corpo.dados, corpo.corte);
  if (conferido.erro) return responder(res, 400, { erro: conferido.erro });
  if (Buffer.byteLength(JSON.stringify(corpo.dados), 'utf8') > MAX_BYTES) return responder(res, 413, { erro: 'A base é grande demais para ser gravada de uma vez.' });
  const registro = {
    corte: corpo.corte,
    arquivo: String(corpo.arquivo || '').slice(0, 200) || null,
    resumo: { ...conferido.resumo, formato: corpo.formato === 'antigo' ? 'antigo' : 'novo' },
    dados: corpo.dados,
    importado_em: new Date().toISOString(),
    importado_por: usuario.nome || usuario.email || null,
  };
  const r = await rest(`${TABELA}?on_conflict=corte`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: [registro] });
  if (!r.ok) return erroSupabase(res, r, 'Erro ao gravar a base do ciclo.');
  const { dados, ...semDados } = registro;
  return responder(res, 200, { sucesso: true, ciclo: semDados });
}

// Folha e luvas de um ciclo que já existe.
async function gravarElenco(corpo, res, usuario, apagar) {
  if (!corteValido(corpo.corte)) return responder(res, 400, { erro: 'corte inválido. Use AAAA-MM-DD.' });
  let elenco = null;
  let pessoas = null;
  if (!apagar) {
    const conferido = solvElencoConferir(corpo.elenco, corpo.corte);
    if (conferido.erro) return responder(res, 400, { erro: conferido.erro });
    if (corpo.pessoas !== undefined && corpo.pessoas !== null) {
      const confP = solvElencoConferirPessoas(corpo.pessoas, corpo.corte);
      if (confP.erro) return responder(res, 400, { erro: confP.erro });
      pessoas = corpo.pessoas;
    }
    if (Buffer.byteLength(JSON.stringify([corpo.elenco, pessoas]), 'utf8') > MAX_BYTES) return responder(res, 413, { erro: 'A folha é grande demais para ser gravada.' });
    elenco = {
      ...corpo.elenco,
      resumo: conferido.resumo,
      arquivo: String(corpo.arquivo || '').slice(0, 200) || null,
      importadoEm: new Date().toISOString(),
      importadoPor: usuario.nome || usuario.email || null,
    };
  }
  // O detalhe por pessoa vai junto; sem a coluna nova, grava só os totais e avisa.
  let r = await rest(`${TABELA}?corte=eq.${corpo.corte}&select=corte`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { elenco, elenco_pessoas: pessoas } });
  let semColunaPessoas = false;
  if (faltaColunaPessoas(r)) {
    semColunaPessoas = true;
    r = await rest(`${TABELA}?corte=eq.${corpo.corte}&select=corte`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { elenco } });
  }
  if (faltaColunaElenco(r)) return responder(res, 409, { erro: 'Falta criar a coluna "elenco" na tabela solvencia_ciclos do Supabase.', semColunaElenco: true });
  if (!r.ok) return erroSupabase(res, r, apagar ? 'Erro ao apagar a folha do ciclo.' : 'Erro ao gravar a folha do ciclo.');
  if (!Array.isArray(r.dados) || r.dados.length === 0) return responder(res, 404, { erro: 'Não há base importada para esta data de corte. Importe primeiro a planilha consolidada do ciclo.' });
  return responder(res, 200, { sucesso: true, corte: corpo.corte, ...(elenco ? { resumo: elenco.resumo } : {}), ...(pessoas && !semColunaPessoas ? { pessoas: true } : {}), ...(semColunaPessoas ? { semColunaPessoas: true } : {}) });
}

async function excluir(corpo, res) {
  if (!corteValido(corpo.corte)) return responder(res, 400, { erro: 'corte inválido. Use AAAA-MM-DD.' });
  const r = await rest(`${TABELA}?corte=eq.${corpo.corte}&select=corte`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
  if (!r.ok) return erroSupabase(res, r, 'Erro ao excluir a base do ciclo.');
  if (!Array.isArray(r.dados) || r.dados.length === 0) return responder(res, 404, { erro: 'Não há base importada para esta data de corte.' });
  return responder(res, 200, { sucesso: true, corte: corpo.corte });
}

module.exports = async function handler(req, res) {
  try {
    const user = await verificarAutenticacao(req);
    if (!user) return responder(res, 401, { erro: 'Não autenticado. Faça login para continuar.' });
    const usuario = montarUsuario(user);

    if (req.method === 'GET') return await listar(req, res, usuario);
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Método não permitido. Use GET ou POST.' });

    const corpo = obterCorpo(req);
    const acoes = ['importar', 'excluir', 'importar-elenco', 'excluir-elenco'];
    if (!acoes.includes(corpo.acao)) return responder(res, 400, { erro: 'acao inválida. Use "importar", "excluir", "importar-elenco" ou "excluir-elenco".' });
    if (usuario.perfil !== 'adm') return responder(res, 403, { erro: 'Só administradores podem importar ou excluir a base de solvência.' });
    if (corpo.acao === 'importar') return await importar(corpo, res, usuario);
    if (corpo.acao === 'importar-elenco') return await gravarElenco(corpo, res, usuario, false);
    if (corpo.acao === 'excluir-elenco') return await gravarElenco(corpo, res, usuario, true);
    return await excluir(corpo, res);
  } catch (erro) {
    return responder(res, 500, { erro: 'Erro interno ao processar a solvência.', detalhe: erro.message });
  }
};

module.exports.conferirDados = conferirDados;
module.exports.corteValido = corteValido;
