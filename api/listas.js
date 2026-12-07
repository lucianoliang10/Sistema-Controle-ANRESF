// Listas suspensas do sistema que a equipe edita no painel Administração ›
// Listas suspensas:
//   * sancoes: sanções dos campos de sanção das etapas;
//   * etapas:  nomes de etapa do formulário de etapa;
//   * origens: origens do formulário de caso.
// Ficam na tabela de pares chave/valor que os Indicadores já usam
// (indicadores_config), uma chave por lista (LISTAS), com o valor
// { itens: [...] }. Assim não é preciso criar tabela nova.
//
// GET  /api/listas → { sancoes, etapas, origens }, cada uma
//      { itens, atualizado_em, atualizado_por } ou null.
//      null = ninguém salvou a lista ainda (o site usa a base automática).
// POST { acao: 'salvar', lista, itens: [...] } → grava a lista inteira.
//      { acao: 'restaurar', lista } → apaga a lista salva (volta à automática).
//      { acao: 'salvar-sancoes', itens } continua valendo (= salvar sancoes).
//
// Qualquer usuário autenticado lê e grava, como o restante de Administração.

const { verificarAutenticacao } = require('./_auth');
const { montarUsuario } = require('./login');

const TABELA = 'indicadores_config';
const CHAVE_SANCOES = 'sancoes_lista';
const LISTAS = {
  sancoes: { chave: CHAVE_SANCOES, nome: 'a lista padrão de sanções', um: 'uma sanção' },
  etapas: { chave: 'lista_etapas', nome: 'a lista de nomes de etapa', um: 'um nome de etapa' },
  origens: { chave: 'lista_origens', nome: 'a lista de origens', um: 'uma origem' },
};
const MAX_ITENS = 200;
const MAX_TEXTO = 80;

function responder(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function getSupabaseConfig() {
  const rawUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_KEY;
  if (!rawUrl || !supabaseKey) throw new Error('Variáveis de ambiente do Supabase não configuradas.');
  return { supabaseUrl: rawUrl.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, ''), supabaseKey };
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

function faltaTabela(r) {
  const codigo = r.dados && r.dados.code;
  return !r.ok && (codigo === 'PGRST205' || codigo === '42P01' || (r.status === 404 && /indicadores_config/.test(JSON.stringify(r.dados || ''))));
}

function obterCorpo(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') return JSON.parse(req.body);
  return req.body;
}

function chaveTexto(texto) {
  return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Itens limpos: texto aparado, sem repetição (ignorando acento e caixa) e sem
// o sinal "+", que no campo de sanção separa uma sanção da outra.
function normalizarItens(itens) {
  const vistos = new Set();
  const limpos = [];
  (Array.isArray(itens) ? itens : []).forEach((bruto) => {
    if (typeof bruto !== 'string') return;
    const texto = bruto.replace(/\s+/g, ' ').replace(/\+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO).trim();
    const chave = chaveTexto(texto);
    if (!chave || vistos.has(chave)) return;
    vistos.add(chave);
    limpos.push(texto);
  });
  return limpos.slice(0, MAX_ITENS);
}

async function ler(res) {
  const chaves = Object.values(LISTAS).map((l) => l.chave).join(',');
  const r = await rest(`${TABELA}?select=chave,valor,atualizado_em,atualizado_por&chave=in.(${chaves})`);
  const vazio = Object.fromEntries(Object.keys(LISTAS).map((id) => [id, null]));
  // Sem a tabela, o site segue com as bases automáticas; o painel avisa.
  if (faltaTabela(r)) return responder(res, 200, { ...vazio, semTabela: true });
  if (!r.ok) return responder(res, r.status >= 400 ? r.status : 500, { erro: 'Erro ao ler as listas suspensas.', detalhe: r.dados });
  const linhas = Array.isArray(r.dados) ? r.dados : [];
  const resposta = { ...vazio };
  Object.entries(LISTAS).forEach(([id, def]) => {
    const linha = linhas.find((l) => l.chave === def.chave);
    const itens = linha ? normalizarItens(linha.valor && linha.valor.itens) : [];
    if (itens.length) resposta[id] = { itens, atualizado_em: linha.atualizado_em || null, atualizado_por: linha.atualizado_por || null };
  });
  return responder(res, 200, resposta);
}

async function salvar(id, corpo, res, usuario) {
  const def = LISTAS[id];
  if (!def) return responder(res, 400, { erro: `lista inválida. Use ${Object.keys(LISTAS).join(', ')}.` });
  if (!Array.isArray(corpo.itens)) return responder(res, 400, { erro: 'itens deve ser a lista.' });
  const itens = normalizarItens(corpo.itens);
  if (!itens.length) return responder(res, 400, { erro: id === 'sancoes' ? 'A lista precisa ter pelo menos uma sanção.' : `A lista precisa ter pelo menos ${def.um}.` });
  const registro = { chave: def.chave, valor: { itens }, atualizado_em: new Date().toISOString(), atualizado_por: usuario.nome || usuario.email || null };
  const r = await rest(`${TABELA}?on_conflict=chave`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: [registro] });
  if (faltaTabela(r)) {
    return responder(res, 409, { erro: 'Falta criar a tabela indicadores_config no Supabase. Rode o comando no SQL Editor e tente de novo.', semTabela: true });
  }
  if (!r.ok) return responder(res, r.status >= 400 ? r.status : 500, { erro: `Erro ao salvar ${def.nome}.`, detalhe: r.dados });
  return responder(res, 200, { sucesso: true, lista: id, [id]: { itens, atualizado_em: registro.atualizado_em, atualizado_por: registro.atualizado_por } });
}

// Apaga a lista salva: a lista suspensa volta à base automática.
async function restaurar(id, res) {
  const def = LISTAS[id];
  if (!def) return responder(res, 400, { erro: `lista inválida. Use ${Object.keys(LISTAS).join(', ')}.` });
  const r = await rest(`${TABELA}?chave=eq.${def.chave}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  if (faltaTabela(r)) return responder(res, 200, { sucesso: true, lista: id, [id]: null, semTabela: true });
  if (!r.ok) return responder(res, r.status >= 400 ? r.status : 500, { erro: `Erro ao restaurar ${def.nome}.`, detalhe: r.dados });
  return responder(res, 200, { sucesso: true, lista: id, [id]: null });
}

module.exports = async function handler(req, res) {
  try {
    const user = await verificarAutenticacao(req);
    if (!user) return responder(res, 401, { erro: 'Não autenticado. Faça login para continuar.' });
    if (req.method === 'GET') return await ler(res);
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Método não permitido. Use GET ou POST.' });
    const corpo = obterCorpo(req);
    if (corpo.acao === 'salvar-sancoes') return await salvar('sancoes', corpo, res, montarUsuario(user));
    if (corpo.acao === 'salvar') return await salvar(String(corpo.lista || ''), corpo, res, montarUsuario(user));
    if (corpo.acao === 'restaurar') return await restaurar(String(corpo.lista || ''), res);
    return responder(res, 400, { erro: 'acao inválida. Use "salvar" ou "restaurar".' });
  } catch (erro) {
    return responder(res, 500, { erro: 'Erro interno ao processar as listas.', detalhe: erro.message });
  }
};

module.exports.normalizarItens = normalizarItens;
