// Cobrança das sanções: o que é digitado à mão em cada item de cobrança
// (js/sancao-cobranca.js). Pagamentos de multa (data, valor, comprovante),
// vencimento corrigido, data de notificação e prazo informados à mão. Tudo
// fica com autor e data, e cada mudança entra no histórico do item.
//
// Tabela (criada à mão no SQL Editor do Supabase):
//   sancoes_cobranca — uma linha por item, com a chave "etapa da decisão:tipo"
//   e o que foi digitado em `dados` (jsonb).
//
// GET  /api/cobranca → { registros, perfil } (todos os itens; são poucos).
// POST { acao, chave, caso, etapa_id, ... } — qualquer usuário autenticado:
//   'pagamento'          { data, valor, comprovante: { url, nome } | null }
//   'remover-pagamento'  { id }
//   'vencimento'         { data | null, motivo }   (null volta ao calculado)
//   'notificacao'        { data | null }
//   'prazo'              { dias | null, contagem: uteis | corridos | meses }

const { verificarAutenticacao } = require('./_auth');
const { montarUsuario } = require('./login');

const TABELA = 'sancoes_cobranca';
const TIPOS = ['multa', 'transfer_ban', 'exclusao_parfb', 'retencao_receitas'];
const CONTAGENS = ['uteis', 'corridos', 'meses'];
const MAX_HISTORICO = 200;
const MAX_PAGAMENTOS = 50;
const BUCKET_ANEXOS = 'etapas-anexos';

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

function faltaTabela(r) {
  const codigo = r.dados && r.dados.code;
  return !r.ok && (codigo === 'PGRST205' || codigo === '42P01' || (r.status === 404 && /sancoes_cobranca/.test(JSON.stringify(r.dados || ''))));
}

function erroSupabase(res, r, mensagem) {
  if (faltaTabela(r)) return responder(res, 409, { erro: 'A tabela da cobrança ainda não foi criada no Supabase.', semTabela: true });
  return responder(res, r.status >= 400 ? r.status : 500, { erro: mensagem, detalhe: r.dados });
}

function dataValida(valor) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const d = new Date(`${valor}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === valor && valor >= '2020-01-01' && valor <= '2100-12-31';
}

function chaveValida(chave) {
  const m = String(chave || '').match(/^(\d+):([a-z_]+)$/);
  return m && TIPOS.includes(m[2]) ? { etapa: Number(m[1]), tipo: m[2] } : null;
}

// Comprovante: link de um arquivo do bucket de anexos do próprio sistema.
function comprovanteValido(c) {
  if (c === null || c === undefined) return null;
  if (typeof c !== 'object' || typeof c.url !== 'string' || !/^https:\/\//.test(c.url) || !c.url.includes(`/${BUCKET_ANEXOS}/`) || c.url.length > 1000) return false;
  return { url: c.url, nome: String(c.nome || '').slice(0, 200) };
}

// Aplica a ação aos dados do item. Devolve { dados, historico } ou { erro }.
function aplicar(acao, corpo, dadosAtuais, autor, agora) {
  const dados = JSON.parse(JSON.stringify(dadosAtuais || {}));
  const pagamentos = Array.isArray(dados.pagamentos) ? dados.pagamentos : [];
  let registro;
  if (acao === 'pagamento') {
    if (!dataValida(corpo.data)) return { erro: 'Data do pagamento inválida.' };
    const valor = Number(corpo.valor);
    if (!Number.isFinite(valor) || valor <= 0 || valor > 1e10) return { erro: 'Valor do pagamento inválido.' };
    const comprovante = comprovanteValido(corpo.comprovante);
    if (comprovante === false) return { erro: 'Comprovante inválido: anexe o arquivo pelo próprio sistema.' };
    if (pagamentos.length >= MAX_PAGAMENTOS) return { erro: 'Pagamentos demais neste item.' };
    const pagamento = { id: `p${Date.parse(agora)}${Math.floor(Math.random() * 1000)}`, data: corpo.data, valor: Math.round(valor * 100) / 100, comprovante, autor, em: agora };
    dados.pagamentos = pagamentos.concat([pagamento]);
    registro = { acao: 'pagamento registrado', para: `${pagamento.data} · ${pagamento.valor}`, autor, em: agora };
  } else if (acao === 'remover-pagamento') {
    const alvo = pagamentos.find((p) => p.id === corpo.id);
    if (!alvo) return { erro: 'Pagamento não encontrado.' };
    dados.pagamentos = pagamentos.filter((p) => p.id !== corpo.id);
    registro = { acao: 'pagamento removido', de: `${alvo.data} · ${alvo.valor}`, autor, em: agora };
  } else if (acao === 'vencimento' || acao === 'notificacao') {
    const campo = acao;
    if (corpo.data !== null && !dataValida(corpo.data)) return { erro: 'Data inválida.' };
    const motivo = String(corpo.motivo || '').trim().slice(0, 300);
    const antes = dados[campo] && dados[campo].data ? dados[campo].data : '';
    dados[campo] = corpo.data === null ? null : { data: corpo.data, ...(campo === 'vencimento' && motivo ? { motivo } : {}), autor, em: agora };
    registro = { acao: corpo.data === null ? `${campo === 'vencimento' ? 'vencimento' : 'notificação'} voltou ao calculado` : `${campo === 'vencimento' ? 'vencimento corrigido' : 'notificação informada'}`, de: antes, para: corpo.data || '', ...(motivo ? { motivo } : {}), autor, em: agora };
  } else if (acao === 'prazo') {
    if (corpo.dias === null) dados.prazo = null;
    else {
      const dias = Number(corpo.dias);
      if (!Number.isInteger(dias) || dias < 1 || dias > 3650) return { erro: 'Prazo inválido: informe um número inteiro de dias (ou meses).' };
      if (!CONTAGENS.includes(corpo.contagem)) return { erro: 'Contagem inválida: use dias úteis, dias corridos ou meses.' };
      dados.prazo = { dias, contagem: corpo.contagem, autor, em: agora };
    }
    registro = { acao: corpo.dias === null ? 'prazo voltou ao do texto' : 'prazo informado', para: corpo.dias === null ? '' : `${corpo.dias} ${corpo.contagem}`, autor, em: agora };
  } else {
    return { erro: 'acao inválida.' };
  }
  dados.historico = (Array.isArray(dados.historico) ? dados.historico : []).concat([registro]).slice(-MAX_HISTORICO);
  return { dados };
}

async function listar(res, usuario) {
  const r = await rest(`${TABELA}?select=chave,caso,etapa_id,tipo,dados,atualizado_em,atualizado_por&order=chave.asc`);
  if (!r.ok) {
    if (faltaTabela(r)) return responder(res, 200, { registros: [], semTabela: true, perfil: usuario.perfil });
    return erroSupabase(res, r, 'Erro ao ler a cobrança.');
  }
  return responder(res, 200, { registros: Array.isArray(r.dados) ? r.dados : [], perfil: usuario.perfil });
}

async function gravar(corpo, res, usuario) {
  const chave = chaveValida(corpo.chave);
  if (!chave) return responder(res, 400, { erro: 'chave inválida.' });
  const atual = await rest(`${TABELA}?select=chave,dados&chave=eq.${encodeURIComponent(corpo.chave)}`);
  if (!atual.ok) return erroSupabase(res, atual, 'Erro ao ler a cobrança.');
  const linha = Array.isArray(atual.dados) ? atual.dados[0] : null;
  const autor = usuario.nome || usuario.email || 'usuário';
  const agora = new Date().toISOString();
  const r = aplicar(corpo.acao, corpo, linha ? linha.dados : {}, autor, agora);
  if (r.erro) return responder(res, 400, { erro: r.erro });
  const registro = { chave: corpo.chave, caso: String(corpo.caso || '').slice(0, 40) || null, etapa_id: chave.etapa, tipo: chave.tipo, dados: r.dados, atualizado_em: agora, atualizado_por: autor };
  const g = await rest(`${TABELA}?on_conflict=chave`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: [registro] });
  if (!g.ok) return erroSupabase(res, g, 'Erro ao gravar a cobrança.');
  return responder(res, 200, { sucesso: true, registro });
}

module.exports = async function handler(req, res) {
  try {
    const user = await verificarAutenticacao(req);
    if (!user) return responder(res, 401, { erro: 'Não autenticado. Faça login para continuar.' });
    const usuario = montarUsuario(user);
    if (req.method === 'GET') return await listar(res, usuario);
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Método não permitido. Use GET ou POST.' });
    return await gravar(obterCorpo(req), res, usuario);
  } catch (erro) {
    return responder(res, 500, { erro: 'Erro interno ao processar a cobrança.', detalhe: erro.message });
  }
};

module.exports.aplicar = aplicar;
module.exports.chaveValida = chaveValida;
