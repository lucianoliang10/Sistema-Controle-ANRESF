const assert = require('node:assert/strict');
const test = require('node:test');

// /api/cobranca: pagamentos, vencimento, notificação e prazo informados à
// mão, com autor e histórico. O Supabase é simulado; os dados são inventados.
process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'chave';
const handler = require('../api/cobranca.js');
const BASE = 'https://exemplo.supabase.co/storage/v1/object/public/etapas-anexos/';

function banco({ perfil = 'analista', semTabela = false, linhas = [] } = {}) {
  const tabela = new Map(linhas.map((l) => [l.chave, l]));
  const log = [];
  const r = (status, dados) => ({ ok: status < 400, status, json: async () => dados });
  global.fetch = async (url, opcoes = {}) => {
    const u = String(url); const metodo = opcoes.method || 'GET';
    if (u.includes('/auth/v1/user')) return r(200, { id: 'u1', email: 'ana.prado@exemplo.org', user_metadata: { perfil, nome: 'Ana Prado' } });
    const caminho = decodeURIComponent(u.split('/rest/v1/')[1]);
    log.push(`${metodo} ${caminho}`);
    if (semTabela) return r(404, { code: 'PGRST205', message: "Could not find the table 'public.sancoes_cobranca'" });
    if (metodo === 'POST') { JSON.parse(opcoes.body).forEach((l) => tabela.set(l.chave, l)); return r(201, null); }
    const chave = (caminho.match(/chave=eq\.([^&]+)/) || [])[1];
    return r(200, chave ? (tabela.has(chave) ? [tabela.get(chave)] : []) : Array.from(tabela.values()));
  };
  return { tabela, log };
}
async function chamar(method, body) {
  const res = { statusCode: 0, corpo: '', setHeader() {}, end(t) { this.corpo = t; } };
  await handler({ method, url: '/api/cobranca', body, headers: { authorization: 'Bearer t' } }, res);
  return { status: res.statusCode, dados: JSON.parse(res.corpo) };
}

test('lista: tabela ainda não criada vira aviso, não erro', async () => {
  banco({ semTabela: true });
  const r = await chamar('GET');
  assert.deepEqual(r.dados, { registros: [], semTabela: true, perfil: 'analista' });
});

test('qualquer perfil registra pagamento, com autor, data e comprovante do bucket', async () => {
  const { tabela } = banco({ perfil: 'analista' });
  const r = await chamar('POST', { acao: 'pagamento', chave: '120:multa', caso: '31', data: '2026-11-20', valor: 50000, comprovante: { url: `${BASE}123-guia.pdf`, nome: 'guia.pdf' } });
  assert.equal(r.status, 200);
  const l = tabela.get('120:multa');
  assert.deepEqual([l.etapa_id, l.tipo, l.caso, l.atualizado_por], [120, 'multa', '31', 'Ana Prado']);
  assert.deepEqual([l.dados.pagamentos[0].valor, l.dados.pagamentos[0].autor, l.dados.pagamentos[0].comprovante.nome], [50000, 'Ana Prado', 'guia.pdf']);
  assert.equal(l.dados.historico[0].acao, 'pagamento registrado');
});

test('vencimento corrigido e depois de volta ao calculado: tudo fica no histórico', async () => {
  const { tabela } = banco();
  await chamar('POST', { acao: 'vencimento', chave: '120:transfer_ban', data: '2026-12-15', motivo: 'Notificação recebida em 01/12' });
  await chamar('POST', { acao: 'vencimento', chave: '120:transfer_ban', data: null });
  const l = tabela.get('120:transfer_ban');
  assert.equal(l.dados.vencimento, null);
  assert.deepEqual(l.dados.historico.map((h) => `${h.acao}|${h.de || ''}|${h.para || ''}`), ['vencimento corrigido||2026-12-15', 'vencimento voltou ao calculado|2026-12-15|']);
});

test('recusa chave, data, valor, prazo e comprovante inválidos', async () => {
  banco();
  const casos = [
    { acao: 'pagamento', chave: '120:advertencia', data: '2026-11-20', valor: 10 },
    { acao: 'pagamento', chave: '120:multa', data: '20/11/2026', valor: 10 },
    { acao: 'pagamento', chave: '120:multa', data: '2026-11-20', valor: -5 },
    { acao: 'pagamento', chave: '120:multa', data: '2026-11-20', valor: 10, comprovante: { url: 'https://outro.site/x.pdf' } },
    { acao: 'prazo', chave: '120:multa', dias: 10, contagem: 'semanas' },
    { acao: 'apagar-tudo', chave: '120:multa' },
  ];
  for (const corpo of casos) assert.equal((await chamar('POST', corpo)).status, 400, JSON.stringify(corpo));
});

test('remover pagamento', async () => {
  const { tabela } = banco({ linhas: [{ chave: '7:multa', dados: { pagamentos: [{ id: 'p1', data: '2026-11-01', valor: 100 }] } }] });
  assert.equal((await chamar('POST', { acao: 'remover-pagamento', chave: '7:multa', id: 'p1' })).status, 200);
  assert.deepEqual(tabela.get('7:multa').dados.pagamentos, []);
  assert.equal((await chamar('POST', { acao: 'remover-pagamento', chave: '7:multa', id: 'p1' })).status, 400);
});
