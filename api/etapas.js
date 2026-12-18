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

async function buscarCamposEtapas(supabaseUrl, headers, dadosFluxograma) {
  if (!Array.isArray(dadosFluxograma) || dadosFluxograma.length === 0) return new Map();

  const idsEtapas = Array.from(new Set(dadosFluxograma
    .map((linha) => linha.etapa_banco_id)
    .filter((id) => id !== undefined && id !== null && id !== '')));

  if (idsEtapas.length === 0) return new Map();

  const filtroIds = idsEtapas.map((id) => String(id).replace(/\)/g, '')).join(',');
  const buscar = async (campos) => {
    const resposta = await fetch(`${supabaseUrl}/rest/v1/etapas?select=${campos}&id=in.(${encodeURIComponent(filtroIds)})`, {
      method: 'GET',
      headers,
    });
    const dados = await resposta.json().catch(() => null);
    return resposta.ok && Array.isArray(dados) ? { dados } : { erro: dados };
  };
  // As colunas de COLUNAS_OPCIONAIS_LEITURA foram criadas aos poucos, cada
  // grupo com o seu comando SQL, e um banco pode ter umas e não outras. Então
  // cada coluna é tratada por si: pede todas; se o banco responder que uma não
  // existe, tira SÓ essa e pede de novo. Assim a falta de uma coluna antiga
  // (as sanções estruturadas, por exemplo) não esconde as que existem.
  let colunas = ['id', 'turma', 'responsavel', ...COLUNAS_OPCIONAIS_LEITURA];
  const ausentes = [];
  let dados = null;
  for (let i = 0; i <= COLUNAS_OPCIONAIS_LEITURA.length && !dados; i += 1) {
    const r = await buscar(colunas.join(','));
    if (r.dados) { dados = r.dados; break; }
    const texto = JSON.stringify(r.erro || '');
    const falta = colunas.find((c) => COLUNAS_OPCIONAIS_LEITURA.includes(c) && new RegExp(`(^|[^a-z_])${c}([^a-z_]|$)`).test(texto));
    if (!falta) break; // erro de outro tipo: não dá para saber o que falta
    ausentes.push(falta);
    colunas = colunas.filter((c) => c !== falta);
  }
  // Erro que não aponta coluna (rede, permissão...): fica com o mínimo, sem
  // afirmar que alguma coluna falta.
  let incerto = false;
  if (!dados) {
    const minimo = await buscar('id,turma,responsavel');
    if (!minimo.dados) return new Map();
    dados = minimo.dados;
    incerto = true;
  }

  const mapa = new Map(dados.map((etapa) => [String(etapa.id), {
    turma: etapa.turma ?? null,
    responsavel: etapa.responsavel ?? null,
    sancaoDetalhe: etapa.sancao_detalhe ?? null,
    arrecadacao: etapa.arrecadacao ?? null,
    enviadaEm: dataIsoParaBr(etapa.data_envio),
    sancoes: Array.isArray(etapa.sancoes) ? etapa.sancoes : null,
    desfecho: etapa.desfecho ?? null,
    sancoesFonte: etapa.sancoes_fonte ?? null,
    sancaoPrazos: etapa.sancao_prazos ?? null,
    certificacaoCategorias: Array.isArray(etapa.certificacao_categorias) ? etapa.certificacao_categorias : null,
    sancaoStatus: etapa.sancao_status ?? null,
  }]));
  // Colunas que o banco confirmou que não existem: o site avisa quando são as
  // das sanções do caso (a data e o status não podem ser salvos).
  mapa.colunasAusentes = incerto ? [] : ausentes;
  return mapa;
}
const COLUNAS_OPCIONAIS_LEITURA = ['sancao_detalhe', 'arrecadacao', 'data_envio', 'sancoes', 'desfecho', 'sancoes_fonte', 'sancao_prazos', 'certificacao_categorias', 'sancao_status'];

// ---- Data de envio (coluna etapas.data_envio) ----
// Dia em que a etapa foi de fato enviada/concluída. A "data da etapa" marca o
// início do prazo e o "prazo" o fim; com o envio dá para saber se a entrega
// saiu antes ou depois do prazo.
// O site recebe a data no mesmo formato das demais (dd/mm/aaaa).
function dataIsoParaBr(valor) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

// 'AAAA-MM-DD' válida, ou null para limpar. undefined = campo não enviado.
// Devolve false quando o texto não é uma data.
function lerDataEnvio(valor) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(valor).trim());
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const valida = d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  return valida ? `${m[1]}-${m[2]}-${m[3]}` : false;
}

// Grava na tabela etapas. Se uma coluna nova (sancao_detalhe, arrecadacao ou
// data_envio) ainda não existir no Supabase, grava o resto e avisa:
// detalheIgnorado, arrecadacaoIgnorada e envioIgnorado dizem o que ficou de
// fora, para o site alertar.
const COLUNAS_OPCIONAIS = ['sancao_detalhe', 'arrecadacao', 'data_envio', 'sancao_prazos', 'certificacao_categorias', 'sancao_status'];
async function gravarEtapa(url, method, headers, payload) {
  const enviar = async (corpo) => {
    const resposta = await fetch(url, { method, headers, body: JSON.stringify(corpo) });
    const dados = await resposta.json().catch(() => null);
    return { resposta, dados };
  };
  let corpo = { ...payload };
  const ignoradas = [];
  let tentativa = await enviar(corpo);
  for (let i = 0; i < COLUNAS_OPCIONAIS.length && !tentativa.resposta.ok; i += 1) {
    const erro = JSON.stringify(tentativa.dados || '');
    const falta = COLUNAS_OPCIONAIS.find((coluna) => coluna in corpo && erro.includes(coluna));
    if (!falta) break;
    const { [falta]: valor, ...resto } = corpo;
    if (valor !== null && valor !== undefined) ignoradas.push(falta);
    // Era a única coisa a gravar: não há o que salvar sem a coluna.
    if (!Object.keys(resto).length) return { ...tentativa, detalheIgnorado: false, arrecadacaoIgnorada: false, envioIgnorado: false, faltaColuna: falta };
    corpo = resto;
    tentativa = await enviar(corpo);
  }
  const ok = tentativa.resposta.ok;
  return {
    ...tentativa, detalheIgnorado: ok && ignoradas.includes('sancao_detalhe'), arrecadacaoIgnorada: ok && ignoradas.includes('arrecadacao'), envioIgnorado: ok && ignoradas.includes('data_envio'),
    prazosIgnorados: ok && ignoradas.includes('sancao_prazos'), categoriasIgnoradas: ok && ignoradas.includes('certificacao_categorias'),
    statusIgnorado: ok && ignoradas.includes('sancao_status'),
  };
}

// "Regularizar até" de cada linha da sanção por categoria (coluna
// sancao_prazos): { <chave da linha>: 'AAAA-MM-DD', livre: [{ indice, ate }] },
// só com as linhas preenchidas. Vazio vira null; undefined = não mexe.
// Devolve false quando o formato não serve.
const CHAVE_LINHA = /^[a-z_]{1,40}$/;
function lerPrazosSancao(valor) {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (typeof valor !== 'object' || Array.isArray(valor)) return false;
  const limpo = {};
  for (const [chave, data] of Object.entries(valor)) {
    if (chave === 'livre') continue;
    if (!CHAVE_LINHA.test(chave)) return false;
    if (data === null || data === '') continue;
    const iso = lerDataEnvio(data);
    if (!iso) return false;
    limpo[chave] = iso;
  }
  if (valor.livre !== undefined && valor.livre !== null) {
    if (!Array.isArray(valor.livre) || valor.livre.length > 200) return false;
    const livre = [];
    for (const l of valor.livre) {
      if (!l || typeof l !== 'object' || !Number.isInteger(l.indice) || l.indice < 0 || l.indice > 199) return false;
      if (l.ate === null || l.ate === '') continue;
      const iso = lerDataEnvio(l.ate);
      if (!iso) return false;
      if (!livre.some((x) => x.indice === l.indice)) livre.push({ indice: l.indice, ate: iso });
    }
    if (livre.length) limpo.livre = livre.sort((a, b) => a.indice - b.indice);
  }
  return Object.keys(limpo).length ? limpo : null;
}

// Status de cada linha da sanção, dado à mão (coluna sancao_status):
// { <chave da linha>: status, livre: [{ indice, status }] }. Linha sem status
// fica no cálculo automático. Vazio vira null; undefined = não mexe.
const STATUS_SANCAO = ['em_vigor', 'em_prazo', 'regularizada', 'recurso', 'executada'];
function lerStatusSancao(valor) {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (typeof valor !== 'object' || Array.isArray(valor)) return false;
  const limpo = {};
  for (const [chave, status] of Object.entries(valor)) {
    if (chave === 'livre') continue;
    if (!CHAVE_LINHA.test(chave)) return false;
    if (status === null || status === '') continue;
    if (!STATUS_SANCAO.includes(status)) return false;
    limpo[chave] = status;
  }
  if (valor.livre !== undefined && valor.livre !== null) {
    if (!Array.isArray(valor.livre) || valor.livre.length > 200) return false;
    const livre = [];
    for (const l of valor.livre) {
      if (!l || typeof l !== 'object' || !Number.isInteger(l.indice) || l.indice < 0 || l.indice > 199) return false;
      if (l.status === null || l.status === '') continue;
      if (!STATUS_SANCAO.includes(l.status)) return false;
      if (!livre.some((x) => x.indice === l.indice)) livre.push({ indice: l.indice, status: l.status });
    }
    if (livre.length) limpo.livre = livre.sort((a, b) => a.indice - b.indice);
  }
  return Object.keys(limpo).length ? limpo : null;
}

// Categorias de uma Certificação (coluna certificacao_categorias): lista de
// chaves de linha ('empregados', 'livre:0'...) ou ['todas']. Vazio vira null.
function lerCategoriasCertificacao(valor) {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (!Array.isArray(valor) || valor.length > 60) return false;
  const lista = [];
  for (const item of valor) {
    const chave = String(item === null || item === undefined ? '' : item).trim();
    if (!/^(?:todas|[a-z_]{1,40}|livre:\d{1,3})$/.test(chave)) return false;
    if (!lista.includes(chave)) lista.push(chave);
  }
  if (lista.includes('todas')) return ['todas'];
  return lista.length ? lista : null;
}

// Só aceita objeto; vazio vira null.
function normalizarDetalhe(valor) {
  if (valor === undefined) return undefined;
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return Object.keys(valor).length ? valor : null;
}


async function buscarCamposCasosFluxograma(supabaseUrl, headers, dadosFluxograma) {
  if (!Array.isArray(dadosFluxograma) || dadosFluxograma.length === 0) return new Map();

  const idsCasos = Array.from(new Set(dadosFluxograma
    .map((linha) => linha.caso_banco_id || linha.caso_id)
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
  // resumo (resumo do caso) é coluna nova: enquanto não existir, busca sem ela.
  const dados = (await buscar('id,denunciante,periodo,observacao,resumo')) || (await buscar('id,denunciante,periodo,observacao'));

  if (!dados) return new Map();

  return new Map(dados.map((caso) => [String(caso.id), {
    denunciante: caso.denunciante ?? null,
    periodo: caso.periodo ?? null,
    observacao: caso.observacao ?? null,
    resumo: caso.resumo ?? null,
  }]));
}

async function listarEtapas(req, res) {
  const { supabaseUrl } = getSupabaseConfig();
  const headers = getSupabaseHeaders(false);
  const resposta = await fetch(`${supabaseUrl}/rest/v1/v_data_fluxograma?select=*`, {
    method: 'GET',
    headers,
  });
  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    return responder(res, resposta.status, {
      erro: 'Erro ao buscar dados do fluxograma no Supabase.',
      detalhe: dados,
    });
  }

  const camposPorEtapa = await buscarCamposEtapas(supabaseUrl, headers, dados);
  const camposPorCaso = await buscarCamposCasosFluxograma(supabaseUrl, headers, dados);
  const dadosComCampos = Array.isArray(dados)
    ? dados.map((linha) => {
      const camposEtapa = camposPorEtapa.get(String(linha.etapa_banco_id));
      const camposCaso = camposPorCaso.get(String(linha.caso_banco_id || linha.caso_id));
      return {
        ...linha,
        turma: camposEtapa ? camposEtapa.turma : linha.turma,
        responsavel: camposEtapa ? camposEtapa.responsavel : linha.responsavel,
        sancaoDetalhe: camposEtapa ? camposEtapa.sancaoDetalhe : (linha.sancaoDetalhe ?? linha.sancao_detalhe ?? null),
        arrecadacao: camposEtapa ? camposEtapa.arrecadacao : (linha.arrecadacao ?? null),
        enviadaEm: camposEtapa ? camposEtapa.enviadaEm : (linha.enviadaEm ?? null),
        sancoes: camposEtapa ? camposEtapa.sancoes : null,
        desfecho: camposEtapa ? camposEtapa.desfecho : null,
        sancoesFonte: camposEtapa ? camposEtapa.sancoesFonte : null,
        sancaoPrazos: camposEtapa ? camposEtapa.sancaoPrazos : null,
        certificacaoCategorias: camposEtapa ? camposEtapa.certificacaoCategorias : null,
        sancaoStatus: camposEtapa ? camposEtapa.sancaoStatus : null,
        denunciante: camposCaso ? camposCaso.denunciante : linha.denunciante,
        periodo: camposCaso ? camposCaso.periodo : linha.periodo,
        observacaoCaso: camposCaso ? camposCaso.observacao : linha.observacaoCaso,
        resumoCaso: camposCaso ? camposCaso.resumo : (linha.resumoCaso ?? null),
      };
    })
    : dados;

  // Diz ao site quais colunas das sanções do caso faltam no banco.
  if (camposPorEtapa.colunasAusentes && camposPorEtapa.colunasAusentes.length) res.setHeader('X-Colunas-Ausentes', camposPorEtapa.colunasAusentes.join(','));
  return responder(res, 200, dadosComCampos);
}

async function criarEtapa(corpo, res) {
  if (corpo.caso_id === undefined || corpo.caso_id === null || corpo.caso_id === '') {
    return responder(res, 400, { erro: 'caso_id é obrigatório.' });
  }
  if (!ehNumero(corpo.caso_id)) {
    return responder(res, 400, { erro: 'caso_id deve ser número.' });
  }
  if (!corpo.nome_etapa) {
    return responder(res, 400, { erro: 'nome_etapa é obrigatório.' });
  }
  if (corpo.ordem === undefined || corpo.ordem === null || corpo.ordem === '') {
    return responder(res, 400, { erro: 'ordem é obrigatória.' });
  }
  if (!ehNumero(corpo.ordem)) {
    return responder(res, 400, { erro: 'ordem deve ser número.' });
  }
  if (!corpo.status_etapa) {
    return responder(res, 400, { erro: 'status_etapa é obrigatório.' });
  }

  const dataEnvio = lerDataEnvio(corpo.data_envio);
  if (dataEnvio === false) return responder(res, 400, { erro: 'data_envio deve estar no formato AAAA-MM-DD.' });
  const prazosSancao = lerPrazosSancao(corpo.sancao_prazos);
  if (prazosSancao === false) return responder(res, 400, { erro: 'sancao_prazos inválido: use { categoria: "AAAA-MM-DD", livre: [{ indice, ate }] }.' });
  const categoriasCert = lerCategoriasCertificacao(corpo.certificacao_categorias);
  if (categoriasCert === false) return responder(res, 400, { erro: 'certificacao_categorias inválido: use uma lista de categorias ou ["todas"].' });
  const statusSancao = lerStatusSancao(corpo.sancao_status);
  if (statusSancao === false) return responder(res, 400, { erro: `sancao_status inválido: use { categoria: status }, com status entre ${STATUS_SANCAO.join(', ')}.` });

  const payload = {
    caso_id: corpo.caso_id,
    nome_etapa: corpo.nome_etapa,
    ordem: corpo.ordem,
    objeto: corpo.objeto || null,
    id_etapa: corpo.id_etapa || null,
    data_etapa: corpo.data_etapa || null,
    prazo: corpo.prazo || null,
    data_envio: dataEnvio ?? null,
    observacao: corpo.observacao || null,
    sancao: corpo.sancao || null,
    sancao_detalhe: normalizarDetalhe(corpo.sancao_detalhe) ?? null,
    arrecadacao: normalizarDetalhe(corpo.arrecadacao) ?? null,
    sancao_prazos: prazosSancao ?? null,
    certificacao_categorias: categoriasCert ?? null,
    sancao_status: statusSancao ?? null,
    turma: corpo.turma || null,
    responsavel: corpo.responsavel || null,
    doc: corpo.doc || null,
    ramo: corpo.ramo ?? '',
    ramo_origem_id: corpo.ramo_origem_id || null,
    status_etapa: corpo.status_etapa,
  };

  const { supabaseUrl } = getSupabaseConfig();
  const headers = getSupabaseHeaders(true);
  // Sem arrecadação informada, o campo nem vai: a etapa é criada mesmo que a
  // coluna ainda não exista no banco.
  if (payload.arrecadacao === null) delete payload.arrecadacao;
  if (payload.data_envio === null) delete payload.data_envio; // idem para a data de envio
  if (payload.sancao_prazos === null) delete payload.sancao_prazos; // e para as colunas da cobrança
  if (payload.certificacao_categorias === null) delete payload.certificacao_categorias;
  if (payload.sancao_status === null) delete payload.sancao_status;
  const { resposta, dados, detalheIgnorado, arrecadacaoIgnorada, envioIgnorado, prazosIgnorados, categoriasIgnoradas, statusIgnorado } = await gravarEtapa(`${supabaseUrl}/rest/v1/etapas`, 'POST', headers, payload);

  if (!resposta.ok) {
    return responder(res, resposta.status, {
      erro: 'Erro ao criar etapa no Supabase.',
      detalhe: dados,
    });
  }

  if (detalheIgnorado) res.setHeader('X-Sancao-Detalhe', 'ignorado');
  if (arrecadacaoIgnorada) res.setHeader('X-Arrecadacao', 'ignorada');
  if (envioIgnorado) res.setHeader('X-Data-Envio', 'ignorada');
  if (prazosIgnorados) res.setHeader('X-Sancao-Prazos', 'ignorado');
  if (categoriasIgnoradas) res.setHeader('X-Certificacao-Categorias', 'ignorado');
  if (statusIgnorado) res.setHeader('X-Sancao-Status', 'ignorado');
  return responder(res, 201, dados);
}

async function editarEtapa(corpo, res) {
  if (corpo.id === undefined || corpo.id === null || corpo.id === '') {
    return responder(res, 400, { erro: 'id é obrigatório. Não é permitido atualizar etapa sem id.' });
  }
  if (!ehNumero(corpo.id)) {
    return responder(res, 400, { erro: 'id deve ser número.' });
  }

  const dataEnvio = lerDataEnvio(corpo.data_envio);
  if (dataEnvio === false) return responder(res, 400, { erro: 'data_envio deve estar no formato AAAA-MM-DD.' });
  const prazosSancao = lerPrazosSancao(corpo.sancao_prazos);
  if (prazosSancao === false) return responder(res, 400, { erro: 'sancao_prazos inválido: use { categoria: "AAAA-MM-DD", livre: [{ indice, ate }] }.' });
  const categoriasCert = lerCategoriasCertificacao(corpo.certificacao_categorias);
  if (categoriasCert === false) return responder(res, 400, { erro: 'certificacao_categorias inválido: use uma lista de categorias ou ["todas"].' });
  const statusSancao = lerStatusSancao(corpo.sancao_status);
  if (statusSancao === false) return responder(res, 400, { erro: `sancao_status inválido: use { categoria: status }, com status entre ${STATUS_SANCAO.join(', ')}.` });

  const payload = {
    caso_id: corpo.caso_id,
    nome_etapa: corpo.nome_etapa,
    ordem: corpo.ordem,
    objeto: corpo.objeto,
    id_etapa: corpo.id_etapa,
    data_etapa: corpo.data_etapa,
    prazo: corpo.prazo,
    data_envio: dataEnvio, // undefined = não mexe; null = limpa
    observacao: corpo.observacao,
    sancao: corpo.sancao,
    sancao_detalhe: normalizarDetalhe(corpo.sancao_detalhe),
    arrecadacao: normalizarDetalhe(corpo.arrecadacao),
    sancao_prazos: prazosSancao, // undefined = não mexe; null = limpa
    certificacao_categorias: categoriasCert,
    sancao_status: statusSancao,
    turma: corpo.turma,
    responsavel: corpo.responsavel,
    doc: corpo.doc,
    ramo: corpo.ramo,
    ramo_origem_id: corpo.ramo_origem_id,
    status_etapa: corpo.status_etapa,
  };

  Object.keys(payload).forEach((chave) => {
    if (payload[chave] === undefined) delete payload[chave];
  });

  const { supabaseUrl } = getSupabaseConfig();
  const headers = getSupabaseHeaders(true);
  const { resposta, dados, detalheIgnorado, arrecadacaoIgnorada, envioIgnorado, prazosIgnorados, categoriasIgnoradas, statusIgnorado, faltaColuna } = await gravarEtapa(`${supabaseUrl}/rest/v1/etapas?id=eq.${encodeURIComponent(corpo.id)}`, 'PATCH', headers, payload);

  // Só a data de envio foi enviada e a coluna não existe.
  if (faltaColuna === 'data_envio') {
    return responder(res, 409, { erro: 'Falta criar a coluna data_envio na tabela etapas do Supabase. Rode o comando no SQL Editor e tente de novo.', semColunaDataEnvio: true });
  }

  // Lançamento só da arrecadação (painel Arrecadação) e a coluna não existe.
  if (faltaColuna === 'arrecadacao') {
    return responder(res, 409, { erro: 'Falta criar a coluna arrecadacao na tabela etapas do Supabase. Rode o comando no SQL Editor e tente de novo.', semColunaArrecadacao: true });
  }

  if (!resposta.ok) {
    return responder(res, resposta.status, {
      erro: 'Erro ao editar etapa no Supabase.',
      detalhe: dados,
    });
  }

  if (detalheIgnorado) res.setHeader('X-Sancao-Detalhe', 'ignorado');
  if (arrecadacaoIgnorada) res.setHeader('X-Arrecadacao', 'ignorada');
  if (envioIgnorado) res.setHeader('X-Data-Envio', 'ignorada');
  if (prazosIgnorados) res.setHeader('X-Sancao-Prazos', 'ignorado');
  if (categoriasIgnoradas) res.setHeader('X-Certificacao-Categorias', 'ignorado');
  if (statusIgnorado) res.setHeader('X-Sancao-Status', 'ignorado');
  return responder(res, 200, dados);
}

async function excluirEtapa(corpo, res) {
  if (corpo.id === undefined || corpo.id === null || corpo.id === '') {
    return responder(res, 400, { erro: 'id é obrigatório. Não é permitido excluir etapa sem id.' });
  }
  if (!ehNumero(corpo.id)) {
    return responder(res, 400, { erro: 'id deve ser número.' });
  }

  const { supabaseUrl } = getSupabaseConfig();
  const headers = getSupabaseHeaders();

  const respostaDependentes = await fetch(`${supabaseUrl}/rest/v1/etapas?ramo_origem_id=eq.${encodeURIComponent(corpo.id)}&select=id`, {
    method: 'GET',
    headers,
  });
  const dependentes = await respostaDependentes.json().catch(() => []);
  if (Array.isArray(dependentes) && dependentes.length > 0) {
    return responder(res, 409, {
      erro: 'Esta etapa é a origem de uma ramificação e não pode ser excluída. Exclua ou reatribua a ramificação primeiro.',
    });
  }

  const resposta = await fetch(`${supabaseUrl}/rest/v1/etapas?id=eq.${encodeURIComponent(corpo.id)}`, {
    method: 'DELETE',
    headers,
  });

  if (!resposta.ok) {
    const dados = await resposta.json().catch(() => null);
    return responder(res, resposta.status, {
      erro: 'Erro ao excluir etapa no Supabase.',
      detalhe: dados,
    });
  }

  return responder(res, 200, { sucesso: true });
}

// ---- Sanções estruturadas (colunas sancoes, desfecho e sancoes_fonte) ----
// Gravação em lote da leitura que js/sancao-estruturada.js faz do texto
// `sancao`. Só administradores. Grava SÓ essas três colunas: o texto `sancao`
// e o resto da etapa nunca são tocados. Mandar as três como null desfaz a
// gravação daquela etapa (ela volta a ser lida do texto).
const { sxItemValido, SX_DESFECHOS } = require('../js/sancao-estruturada.js');

const SX_MAX_ETAPAS_POR_ENVIO = 200;
const SX_MAX_ITENS = 12;
const SX_MAX_FONTE = 8000;
const SX_SIMULTANEOS = 6;

// Confere um registro do lote. Devolve { erro } ou { id, payload }.
function lerRegistroSancoes(reg, posicao) {
  const onde = `Etapa ${posicao + 1} do lote`;
  if (!reg || typeof reg !== 'object' || Array.isArray(reg)) return { erro: `${onde}: formato inválido.` };
  const id = Number(reg.id);
  if (!Number.isInteger(id) || id <= 0) return { erro: `${onde}: id inválido.` };
  const desfazer = reg.sancoes === null && reg.desfecho === null && reg.sancoes_fonte === null;
  if (desfazer) return { id, payload: { sancoes: null, desfecho: null, sancoes_fonte: null } };
  if (!Array.isArray(reg.sancoes) || reg.sancoes.length > SX_MAX_ITENS || !reg.sancoes.every(sxItemValido)) return { erro: `${onde} (id ${id}): lista de sanções inválida. Os tipos aceitos são advertencia, multa, transfer_ban, exclusao_parfb, retencao_receitas e deducao_pontos.` };
  if (reg.desfecho !== null && reg.desfecho !== undefined && !SX_DESFECHOS[reg.desfecho]) return { erro: `${onde} (id ${id}): desfecho inválido. Use arquivamento, indeferimento ou sem_sancao.` };
  if (!reg.sancoes.length && !reg.desfecho) return { erro: `${onde} (id ${id}): sem sanção e sem desfecho não há o que gravar.` };
  if (typeof reg.sancoes_fonte !== 'string' || !reg.sancoes_fonte || reg.sancoes_fonte.length > SX_MAX_FONTE) return { erro: `${onde} (id ${id}): falta o texto de origem (sancoes_fonte).` };
  const sancoes = reg.sancoes.map((it) => ({ tipo: it.tipo, modalidade: it.modalidade, valor: it.valor ?? null, prazo: it.prazo || null, situacao: it.situacao || null }));
  return { id, payload: { sancoes, desfecho: reg.desfecho || null, sancoes_fonte: reg.sancoes_fonte } };
}

async function gravarSancoesLote(corpo, res, usuario) {
  if (!usuario || usuario.perfil !== 'adm') return responder(res, 403, { erro: 'Só administradores podem gravar as sanções estruturadas.' });
  const lote = corpo.etapas;
  if (!Array.isArray(lote) || !lote.length) return responder(res, 400, { erro: 'Envie a lista etapas com pelo menos uma etapa.' });
  if (lote.length > SX_MAX_ETAPAS_POR_ENVIO) return responder(res, 400, { erro: `No máximo ${SX_MAX_ETAPAS_POR_ENVIO} etapas por envio.` });
  const registros = [];
  for (let i = 0; i < lote.length; i += 1) {
    const r = lerRegistroSancoes(lote[i], i);
    if (r.erro) return responder(res, 400, { erro: r.erro });
    registros.push(r);
  }
  if (new Set(registros.map((r) => r.id)).size !== registros.length) return responder(res, 400, { erro: 'A mesma etapa aparece mais de uma vez no lote.' });

  const { supabaseUrl } = getSupabaseConfig();
  const headers = { ...getSupabaseHeaders(false), Prefer: 'return=representation' };
  const falhas = [];
  let gravadas = 0;
  let semColunas = false;
  const fila = registros.slice();
  const trabalhar = async () => {
    while (fila.length && !semColunas) {
      const r = fila.shift();
      const resposta = await fetch(`${supabaseUrl}/rest/v1/etapas?id=eq.${r.id}&select=id`, { method: 'PATCH', headers, body: JSON.stringify(r.payload) });
      const dados = await resposta.json().catch(() => null);
      if (resposta.ok && Array.isArray(dados) && dados.length) { gravadas += 1; continue; }
      if (!resposta.ok && /sancoes|desfecho/.test(JSON.stringify(dados || ''))) { semColunas = true; continue; }
      falhas.push({ id: r.id, erro: resposta.ok ? 'Etapa não encontrada.' : ((dados && (dados.message || dados.erro)) || `Erro ${resposta.status}`) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(SX_SIMULTANEOS, registros.length) }, trabalhar));
  if (semColunas) return responder(res, 409, { erro: 'Faltam as colunas sancoes, desfecho e sancoes_fonte na tabela etapas do Supabase. Rode o comando no SQL Editor e tente de novo.', semColunas: true, gravadas });
  console.log(`[sancoes-lote] ${usuario.nome || usuario.email || 'usuário'} gravou ${gravadas} etapa(s); ${falhas.length} falha(s).`);
  return responder(res, falhas.length ? 207 : 200, { sucesso: !falhas.length, gravadas, falhas });
}

const { verificarAutenticacao } = require('./_auth');
const { montarUsuario } = require('./login');

module.exports = async function handler(req, res) {
  try {
    const user = await verificarAutenticacao(req);
    if (!user) return responder(res, 401, { erro: 'Não autenticado. Faça login para continuar.' });

    if (req.method === 'GET') {
      return await listarEtapas(req, res);
    }

    if (req.method !== 'POST') {
      return responder(res, 405, { erro: 'Método não permitido. Use GET ou POST.' });
    }

    const corpo = obterCorpo(req);

    if (corpo.acao === 'editar') return await editarEtapa(corpo, res);
    if (corpo.acao === 'excluir') return await excluirEtapa(corpo, res);
    if (corpo.acao === 'sancoes-lote') return await gravarSancoesLote(corpo, res, montarUsuario(user));
    if (corpo.acao === 'criar' || !corpo.acao) return await criarEtapa(corpo, res);

    return responder(res, 400, { erro: 'acao inválida. Use "criar", "editar", "excluir" ou "sancoes-lote".' });
  } catch (erro) {
    return responder(res, 500, {
      erro: 'Erro interno ao processar etapas.',
      detalhe: erro.message,
    });
  }
};
