function responder(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function getSupabaseConfig() {
  const rawUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_KEY;

  if (!rawUrl || !supabaseKey) {
    throw new Error('Variáveis de ambiente do Supabase não configuradas.');
  }

  const supabaseUrl = rawUrl
    .trim()
    .replace(/\/rest\/v1\/?$/, '')
    .replace(/\/$/, '');

  return { supabaseUrl, supabaseKey };
}

function getSupabaseHeaders(preferRepresentation) {
  const { supabaseKey } = getSupabaseConfig();
  const headers = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json',
  };

  if (preferRepresentation) {
    headers.Prefer = 'return=representation';
  }

  return headers;
}

function obterCorpo(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') return JSON.parse(req.body);
  return req.body;
}

function ehNumero(valor) {
  return typeof valor === 'number' && Number.isFinite(valor);
}

async function buscarCamposCasos(supabaseUrl, headers, casos) {
  if (!Array.isArray(casos) || casos.length === 0) return new Map();

  const idsCasos = Array.from(new Set(casos
    .map((caso) => caso.id || caso.caso_banco_id)
    .filter((id) => id !== undefined && id !== null && id !== '')));

  if (idsCasos.length === 0) return new Map();

  const filtroIds = idsCasos.map((id) => String(id).replace(/\)/g, '')).join(',');
  const buscar = async (colunas) => {
    const resposta = await fetch(`${supabaseUrl}/rest/v1/casos?select=${colunas}&id=in.(${encodeURIComponent(filtroIds)})`, {
      method: 'GET',
      headers,
    });
    const dados = await resposta.json().catch(() => null);
    return resposta.ok && Array.isArray(dados) ? dados : null;
  };
  // resumo é coluna nova: enquanto não existir no banco, busca sem ela.
  const dados = (await buscar('id,denunciante,periodo,observacao,resumo')) || (await buscar('id,denunciante,periodo,observacao'));

  if (!dados) return new Map();

  return new Map(dados.map((caso) => [String(caso.id), {
    denunciante: caso.denunciante ?? null,
    periodo: caso.periodo ?? null,
    observacao: caso.observacao ?? null,
    resumo: caso.resumo ?? null,
  }]));
}

// ---- Resumo do caso (coluna casos.resumo, jsonb) ----
// Quatro tópicos de texto livre, mais quem atualizou e quando. Tudo vazio
// vira null (o caso fica sem resumo).
const RESUMO_TOPICOS = ['trata', 'pontos', 'decisao', 'atencao'];
const RESUMO_LIMITE = 6000;

function normalizarResumo(bruto) {
  const resumo = {};
  RESUMO_TOPICOS.forEach((chave) => {
    const texto = String((bruto && bruto[chave]) ?? '').replace(/\r\n?/g, '\n').trim().slice(0, RESUMO_LIMITE);
    if (texto) resumo[chave] = texto;
  });
  return Object.keys(resumo).length ? resumo : null;
}

async function salvarResumoCaso(corpo, res, usuario) {
  if (!ehNumero(corpo.id)) return responder(res, 400, { erro: 'id do caso é obrigatório e deve ser número.' });
  if (corpo.resumo !== null && (typeof corpo.resumo !== 'object' || Array.isArray(corpo.resumo))) {
    return responder(res, 400, { erro: 'resumo deve ser um objeto com os tópicos, ou null para apagar.' });
  }

  const resumo = normalizarResumo(corpo.resumo);
  if (resumo) {
    resumo.atualizado_em = new Date().toISOString();
    resumo.atualizado_por = (usuario && (usuario.nome || usuario.email)) || '';
  }

  const { supabaseUrl } = getSupabaseConfig();
  const resposta = await fetch(`${supabaseUrl}/rest/v1/casos?id=eq.${encodeURIComponent(corpo.id)}`, {
    method: 'PATCH',
    headers: getSupabaseHeaders(true),
    body: JSON.stringify({ resumo }),
  });
  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    if (/resumo/.test(JSON.stringify(dados || ''))) {
      return responder(res, 409, { erro: 'Falta criar a coluna resumo na tabela casos do Supabase. Rode o comando no SQL Editor e tente de novo.', semColunaResumo: true });
    }
    return responder(res, resposta.status, { erro: 'Erro ao salvar o resumo do caso no Supabase.', detalhe: dados });
  }
  if (Array.isArray(dados) && dados.length === 0) return responder(res, 404, { erro: 'Caso não encontrado.' });

  return responder(res, 200, { sucesso: true, id: corpo.id, resumo });
}

async function listarCasos(req, res) {
  const { supabaseUrl } = getSupabaseConfig();
  const headers = getSupabaseHeaders(false);
  const resposta = await fetch(`${supabaseUrl}/rest/v1/v_lista_casos?select=*`, {
    method: 'GET',
    headers,
  });
  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    return responder(res, resposta.status, {
      erro: 'Erro ao buscar lista de casos no Supabase.',
      detalhe: dados,
    });
  }

  const camposPorCaso = await buscarCamposCasos(supabaseUrl, headers, dados);
  const dadosComCamposCaso = Array.isArray(dados)
    ? dados.map((caso) => {
      const campos = camposPorCaso.get(String(caso.id));
      return {
        ...caso,
        denunciante: campos ? campos.denunciante : caso.denunciante,
        periodo: campos ? campos.periodo : caso.periodo,
        observacao: campos ? campos.observacao : caso.observacao,
        resumo: campos ? campos.resumo : (caso.resumo ?? null),
      };
    })
    : dados;

  return responder(res, 200, dadosComCamposCaso);
}

async function criarCaso(corpo, res) {
  if (corpo.numero_caso === undefined || corpo.numero_caso === null || corpo.numero_caso === '') {
    return responder(res, 400, { erro: 'numero_caso é obrigatório.' });
  }
  if (!ehNumero(corpo.numero_caso)) {
    return responder(res, 400, { erro: 'numero_caso deve ser número.' });
  }
  if (!corpo.clube) {
    return responder(res, 400, { erro: 'clube é obrigatório.' });
  }
  if (!corpo.status_caso) {
    return responder(res, 400, { erro: 'status_caso é obrigatório.' });
  }
  if (!corpo.periodo) {
    return responder(res, 400, { erro: 'periodo é obrigatório.' });
  }

  const payload = {
    numero_caso: corpo.numero_caso,
    origem: corpo.origem || null,
    clube: corpo.clube,
    periodo: corpo.periodo,
    serie: corpo.serie || null,
    status_caso: corpo.status_caso,
    observacao: corpo.observacao || null,
  };

  if (corpo.denunciante !== undefined) payload.denunciante = corpo.denunciante || null;
  if (corpo.observacao !== undefined) payload.observacao = corpo.observacao || null;

  const { supabaseUrl } = getSupabaseConfig();
  const headers = getSupabaseHeaders(true);
  const resposta = await fetch(`${supabaseUrl}/rest/v1/casos`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    return responder(res, resposta.status, {
      erro: 'Erro ao criar caso no Supabase.',
      detalhe: dados,
    });
  }

  return responder(res, 201, dados);
}

async function editarCaso(corpo, res) {
  if (corpo.id === undefined || corpo.id === null || corpo.id === '') {
    return responder(res, 400, { erro: 'id é obrigatório. Não é permitido atualizar caso sem id.' });
  }
  if (!ehNumero(corpo.id)) {
    return responder(res, 400, { erro: 'id deve ser número.' });
  }

  const payload = {
    numero_caso: corpo.numero_caso,
    origem: corpo.origem,
    clube: corpo.clube,
    periodo: corpo.periodo,
    serie: corpo.serie,
    status_caso: corpo.status_caso,
    observacao: corpo.observacao,
  };

  if (corpo.denunciante !== undefined) payload.denunciante = corpo.denunciante || null;
  if (corpo.observacao !== undefined) payload.observacao = corpo.observacao || null;

  Object.keys(payload).forEach((chave) => {
    if (payload[chave] === undefined) delete payload[chave];
  });

  const { supabaseUrl } = getSupabaseConfig();
  const headers = getSupabaseHeaders(true);
  const resposta = await fetch(`${supabaseUrl}/rest/v1/casos?id=eq.${encodeURIComponent(corpo.id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    return responder(res, resposta.status, {
      erro: 'Erro ao editar caso no Supabase.',
      detalhe: dados,
    });
  }

  return responder(res, 200, dados);
}

async function supabaseGet(supabaseUrl, headers, caminho) {
  const resposta = await fetch(`${supabaseUrl}/rest/v1/${caminho}`, { method: 'GET', headers });
  const dados = await resposta.json().catch(() => null);
  return { ok: resposta.ok, status: resposta.status, dados };
}

async function supabaseInsert(supabaseUrl, headers, tabela, payload) {
  const resposta = await fetch(`${supabaseUrl}/rest/v1/${tabela}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const dados = await resposta.json().catch(() => null);
  return { ok: resposta.ok, status: resposta.status, dados };
}

// Normalização e tipo-base da etapa (espelha o front: tudo antes do " - ").
// Usado para renumerar os IDs das etapas na duplicação, respeitando a unicidade
// de ID por tipo (Acórdão - PSS/PSO, Decisão da Presidência - …, etc.).
function normStatusServer(s) {
  return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-');
}
function tipoBaseEtapaServer(nome) {
  return normStatusServer(String(nome || '').split(/\s+[-–—]\s+/)[0]);
}

// Mesma leitura de js/id-etapa.js (idEtapaLer): "NNN/AAAA" ou, na etapa
// complementar, "NNN-L/AAAA". Devolve null para o que não segue o padrão.
function lerIdEtapaServer(texto) {
  const m = String(texto === null || texto === undefined ? '' : texto).match(/^\s*(\d+)\s*(?:[-–—]\s*)?([A-Za-z]{1,2})?\s*\/\s*(\d{4})\s*$/);
  if (!m) return null;
  return { numero: Number(m[1]), sufixo: (m[2] || '').toUpperCase(), ano: Number(m[3]) };
}

// Desfaz uma cópia que parou no meio: apaga as tarefas e as etapas já criadas
// no caso novo e o próprio caso. O original não é tocado.
async function desfazerCopia(supabaseUrl, headers, novoCasoId) {
  const apagar = (caminho) => fetch(`${supabaseUrl}/rest/v1/${caminho}`, { method: 'DELETE', headers }).catch(() => null);
  const etapasNovas = await supabaseGet(supabaseUrl, headers, `etapas?caso_id=eq.${encodeURIComponent(novoCasoId)}&select=id`);
  const ids = Array.isArray(etapasNovas.dados) ? etapasNovas.dados.map((e) => e.id).filter((id) => id !== null && id !== undefined) : [];
  if (ids.length) await apagar(`tarefas?etapa_id=in.(${ids.join(',')})`);
  await apagar(`etapas?caso_id=eq.${encodeURIComponent(novoCasoId)}`);
  await apagar(`casos?id=eq.${encodeURIComponent(novoCasoId)}`);
}

// Texto que a tela mostra quando a cópia é desfeita, com o motivo do banco.
function mensagemCopiaDesfeita(oQue, detalhe) {
  const motivo = detalhe && (detalhe.message || detalhe.hint || detalhe.details);
  return `Não foi possível copiar ${oQue}. A cópia foi desfeita e nenhum caso novo foi criado.${motivo ? ` Motivo: ${motivo}` : ''}`;
}

// Duplica um caso: cria uma cópia do caso (com um novo numero_caso, para não
// se fundir com o original no fluxograma), de todas as suas etapas e de todas
// as tarefas dessas etapas. As referências internas de ramificação
// (ramo_origem_id) são remapeadas para as novas etapas. Os IDs das etapas são
// RENUMERADOS para o próximo ID vago de cada tipo (duplicação inteligente).
async function duplicarCaso(corpo, res) {
  if (!ehNumero(corpo.id)) {
    return responder(res, 400, { erro: 'id do caso é obrigatório e deve ser número.' });
  }

  const { supabaseUrl } = getSupabaseConfig();
  const headers = getSupabaseHeaders(false);
  const headersRep = getSupabaseHeaders(true);
  const idOriginal = corpo.id;

  // 1) Caso original
  const orig = await supabaseGet(supabaseUrl, headers, `casos?id=eq.${encodeURIComponent(idOriginal)}&select=*`);
  if (!orig.ok) return responder(res, orig.status, { erro: 'Erro ao buscar o caso original.', detalhe: orig.dados });
  if (!Array.isArray(orig.dados) || orig.dados.length === 0) {
    return responder(res, 404, { erro: 'Caso não encontrado.' });
  }
  const original = orig.dados[0];

  // 2) Novo numero_caso = maior existente + 1
  const maxRes = await supabaseGet(supabaseUrl, headers, 'casos?select=numero_caso&order=numero_caso.desc&limit=1');
  const maiorNumero = Array.isArray(maxRes.dados) && maxRes.dados[0] ? Number(maxRes.dados[0].numero_caso) || 0 : 0;
  const novoNumero = maiorNumero + 1;

  // 3) Novo caso
  const novoCasoRes = await supabaseInsert(supabaseUrl, headersRep, 'casos', {
    numero_caso: novoNumero,
    origem: original.origem,
    clube: original.clube,
    denunciante: original.denunciante,
    periodo: original.periodo,
    serie: original.serie,
    status_caso: original.status_caso,
    observacao: original.observacao,
  });
  if (!novoCasoRes.ok || !Array.isArray(novoCasoRes.dados) || !novoCasoRes.dados[0]) {
    return responder(res, novoCasoRes.status || 500, { erro: 'Erro ao duplicar o caso.', detalhe: novoCasoRes.dados });
  }
  const novoCaso = novoCasoRes.dados[0];

  // 4) Etapas do caso original
  const etapasRes = await supabaseGet(supabaseUrl, headers, `etapas?caso_id=eq.${encodeURIComponent(idOriginal)}&select=*&order=ordem.asc`);
  if (!etapasRes.ok) return responder(res, etapasRes.status, { erro: 'Erro ao buscar etapas do caso.', detalhe: etapasRes.dados });
  const etapas = Array.isArray(etapasRes.dados) ? etapasRes.dados : [];

  // Renumeração inteligente dos IDs das etapas: para cada tipo (texto antes do
  // primeiro " - ") e ano, achamos o menor ID vago para atribuir às cópias, de
  // modo que a duplicata não colida com os IDs já existentes no sistema.
  const todasRes = await supabaseGet(supabaseUrl, headers, 'etapas?select=nome_etapa,id_etapa');
  const usadosPorTipo = new Map(); // `${tipoBase}|${ano}` -> Set<number>
  (Array.isArray(todasRes.dados) ? todasRes.dados : []).forEach((e) => {
    const p = lerIdEtapaServer(e.id_etapa);
    if (!p) return;
    const chave = `${tipoBaseEtapaServer(e.nome_etapa)}|${p.ano}`;
    if (!usadosPorTipo.has(chave)) usadosPorTipo.set(chave, new Set());
    usadosPorTipo.get(chave).add(p.numero); // a complementar ocupa o número da origem
  });
  // Etapa e suas complementares ("021/2026", "021-A/2026") recebem o MESMO
  // número novo na cópia: `${tipoBase}|${ano}|${número antigo}` -> número novo.
  const numeroNovo = new Map();
  function novoIdEtapa(nome, idAntigo) {
    const p = lerIdEtapaServer(idAntigo);
    if (!p) return idAntigo || null; // mantém IDs fora do padrão NNN/AAAA
    const chave = `${tipoBaseEtapaServer(nome)}|${p.ano}`;
    const chaveNumero = `${chave}|${p.numero}`;
    if (!numeroNovo.has(chaveNumero)) {
      if (!usadosPorTipo.has(chave)) usadosPorTipo.set(chave, new Set());
      const usados = usadosPorTipo.get(chave);
      let n = 1;
      while (usados.has(n)) n += 1;
      usados.add(n); // reserva para não repetir entre etapas do mesmo tipo/ano
      numeroNovo.set(chaveNumero, n);
    } else if (!p.sufixo) {
      // Segunda etapa sem letra com o mesmo número antigo (ID que já estava
      // repetido no original): cada uma ganha o seu número, como antes.
      const usados = usadosPorTipo.get(chave);
      let n = 1;
      while (usados.has(n)) n += 1;
      usados.add(n);
      return `${String(n).padStart(3, '0')}/${p.ano}`;
    }
    return `${String(numeroNovo.get(chaveNumero)).padStart(3, '0')}${p.sufixo ? `-${p.sufixo}` : ''}/${p.ano}`;
  }

  const mapaEtapas = {}; // id antigo -> id novo
  let totalEtapas = 0;
  let totalTarefas = 0;

  if (etapas.length > 0) {
    // Insere as etapas sem ramo_origem_id (para não apontar para ids antigos).
    // Primeiro as etapas sem letra, para a complementar herdar o número novo
    // da sua origem mesmo que venha antes dela na ordem do caso.
    etapas.filter((e) => { const p = lerIdEtapaServer(e.id_etapa); return p && !p.sufixo; }).forEach((e) => { e._idNovo = novoIdEtapa(e.nome_etapa, e.id_etapa); });
    // No envio em lote o Supabase exige as MESMAS chaves em todas as linhas.
    // Por isso sancao_detalhe vai em todas as etapas (null nas que não têm) ou
    // em nenhuma: mandar só em algumas fazia a cópia das etapas falhar e o
    // caso novo ficar vazio.
    const temDetalhe = etapas.some((e) => e.sancao_detalhe);
    const montarEtapas = (comDetalhe) => etapas.map((e) => ({
      caso_id: novoCaso.id,
      nome_etapa: e.nome_etapa,
      ordem: e.ordem,
      objeto: e.objeto,
      id_etapa: e._idNovo !== undefined ? e._idNovo : novoIdEtapa(e.nome_etapa, e.id_etapa),
      data_etapa: e.data_etapa,
      prazo: e.prazo,
      observacao: e.observacao,
      sancao: e.sancao,
      ...(comDetalhe ? { sancao_detalhe: e.sancao_detalhe || null } : {}),
      turma: e.turma,
      responsavel: e.responsavel,
      // Cópia nasce limpa: sem os anexos do original e com todas as etapas
      // "Aguardando etapa anterior", para o fluxo ser refeito do zero.
      doc: null,
      ramo: e.ramo,
      ramo_origem_id: null,
      status_etapa: 'Aguardando etapa anterior',
    }));
    let novasEtapasRes = await supabaseInsert(supabaseUrl, headersRep, 'etapas', montarEtapas(temDetalhe));
    // Banco ainda sem a coluna sancao_detalhe: copia sem o detalhe por categoria.
    if (!novasEtapasRes.ok && temDetalhe) novasEtapasRes = await supabaseInsert(supabaseUrl, headersRep, 'etapas', montarEtapas(false));
    if (!novasEtapasRes.ok || !Array.isArray(novasEtapasRes.dados)) {
      // Sem as etapas a cópia não serve: desfaz o caso novo em vez de deixar
      // um caso vazio para trás.
      await desfazerCopia(supabaseUrl, headers, novoCaso.id);
      return responder(res, novasEtapasRes.status || 500, { erro: 'Erro ao duplicar as etapas.', detalhe: mensagemCopiaDesfeita('as etapas', novasEtapasRes.dados) });
    }
    const novasEtapas = novasEtapasRes.dados;
    // PostgREST devolve a representação na mesma ordem em que foi inserida.
    etapas.forEach((e, i) => { if (novasEtapas[i]) mapaEtapas[e.id] = novasEtapas[i].id; });
    totalEtapas = novasEtapas.length;

    // Remapeia ramo_origem_id nas novas etapas (ramificações internas do caso).
    for (let i = 0; i < etapas.length; i += 1) {
      const origem = etapas[i].ramo_origem_id;
      const novaId = novasEtapas[i] && novasEtapas[i].id;
      if (origem && mapaEtapas[origem] && novaId) {
        await fetch(`${supabaseUrl}/rest/v1/etapas?id=eq.${encodeURIComponent(novaId)}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ ramo_origem_id: mapaEtapas[origem] }),
        });
      }
    }

    // 5) Tarefas de todas as etapas originais
    const idsAntigos = etapas.map((e) => e.id).join(',');
    const tarefasRes = await supabaseGet(supabaseUrl, headers, `tarefas?etapa_id=in.(${idsAntigos})&select=*`);
    const tarefas = Array.isArray(tarefasRes.dados) ? tarefasRes.dados : [];
    if (tarefas.length > 0) {
      const payloadTarefas = tarefas
        .filter((t) => mapaEtapas[t.etapa_id])
        .map((t) => ({
          etapa_id: mapaEtapas[t.etapa_id],
          data_inicial: t.data_inicial,
          data_final: t.data_final,
          observacao: t.observacao,
          responsavel: t.responsavel,
          anexo_url: null,
          anexo_nome: null,
          conclusao: t.conclusao,
          status_tarefa: t.status_tarefa,
        }));
      if (payloadTarefas.length > 0) {
        const novasTarefasRes = await supabaseInsert(supabaseUrl, headersRep, 'tarefas', payloadTarefas);
        if (!novasTarefasRes.ok) {
          await desfazerCopia(supabaseUrl, headers, novoCaso.id);
          return responder(res, novasTarefasRes.status || 500, { erro: 'Erro ao duplicar as tarefas.', detalhe: mensagemCopiaDesfeita('as tarefas', novasTarefasRes.dados) });
        }
        totalTarefas = Array.isArray(novasTarefasRes.dados) ? novasTarefasRes.dados.length : payloadTarefas.length;
      }
    }
  }

  return responder(res, 201, {
    sucesso: true,
    caso: novoCaso,
    numero_caso: novoNumero,
    etapas: totalEtapas,
    tarefas: totalTarefas,
  });
}

// Exclui um caso por completo: primeiro as tarefas de todas as suas etapas,
// depois as etapas e por fim o próprio caso (respeitando as FKs).
async function excluirCaso(corpo, res) {
  if (!ehNumero(corpo.id)) {
    return responder(res, 400, { erro: 'id do caso é obrigatório e deve ser número.' });
  }

  const { supabaseUrl } = getSupabaseConfig();
  const headers = getSupabaseHeaders(false);
  const id = corpo.id;

  // 1) Etapas do caso
  const etapasRes = await supabaseGet(supabaseUrl, headers, `etapas?caso_id=eq.${encodeURIComponent(id)}&select=id`);
  if (!etapasRes.ok) return responder(res, etapasRes.status, { erro: 'Erro ao buscar etapas do caso.', detalhe: etapasRes.dados });
  const idsEtapas = (Array.isArray(etapasRes.dados) ? etapasRes.dados : []).map((e) => e.id);

  // 2) Tarefas dessas etapas
  if (idsEtapas.length > 0) {
    const rDelTar = await fetch(`${supabaseUrl}/rest/v1/tarefas?etapa_id=in.(${idsEtapas.join(',')})`, { method: 'DELETE', headers });
    if (!rDelTar.ok) {
      const d = await rDelTar.json().catch(() => null);
      return responder(res, rDelTar.status, { erro: 'Erro ao excluir tarefas do caso.', detalhe: d });
    }
  }

  // 3) Etapas do caso
  const rDelEtapas = await fetch(`${supabaseUrl}/rest/v1/etapas?caso_id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers });
  if (!rDelEtapas.ok) {
    const d = await rDelEtapas.json().catch(() => null);
    return responder(res, rDelEtapas.status, { erro: 'Erro ao excluir etapas do caso.', detalhe: d });
  }

  // 4) O próprio caso
  const rDelCaso = await fetch(`${supabaseUrl}/rest/v1/casos?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers });
  if (!rDelCaso.ok) {
    const d = await rDelCaso.json().catch(() => null);
    return responder(res, rDelCaso.status, { erro: 'Erro ao excluir o caso.', detalhe: d });
  }

  return responder(res, 200, { sucesso: true, etapas: idsEtapas.length });
}

const { verificarAutenticacao } = require('./_auth');
const { montarUsuario } = require('./login');

module.exports = async function handler(req, res) {
  try {
    const user = await verificarAutenticacao(req);
    if (!user) return responder(res, 401, { erro: 'Não autenticado. Faça login para continuar.' });

    if (req.method === 'GET') {
      return await listarCasos(req, res);
    }

    if (req.method !== 'POST') {
      return responder(res, 405, { erro: 'Método não permitido. Use GET ou POST.' });
    }

    const corpo = obterCorpo(req);

    if (corpo.acao === 'resumo') return await salvarResumoCaso(corpo, res, montarUsuario(user));
    if (corpo.acao === 'editar') return await editarCaso(corpo, res);
    if (corpo.acao === 'duplicar') return await duplicarCaso(corpo, res);
    if (corpo.acao === 'excluir') return await excluirCaso(corpo, res);
    if (corpo.acao === 'criar' || !corpo.acao) return await criarCaso(corpo, res);

    return responder(res, 400, { erro: 'acao inválida. Use "criar", "editar", "resumo", "duplicar" ou "excluir".' });
  } catch (erro) {
    return responder(res, 500, {
      erro: 'Erro interno ao processar casos.',
      detalhe: erro.message,
    });
  }
};
