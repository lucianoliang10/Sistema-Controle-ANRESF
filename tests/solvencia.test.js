const assert = require('node:assert/strict');
const test = require('node:test');

// Solvência: leitura da base consolidada (modelo novo e antigo), privacidade,
// formato compacto, panorama e cruzamento. Todos os clubes, pessoas e valores
// daqui são inventados.
const S = require('../js/solvencia.js');

const CAB_NOVO = ['Clube Informante', 'Clube Informante Padrão', 'Série Informante (Auxílio)', 'Série', 'Número de Protocolo', 'Status da Solvência', 'Tipo', 'Credor', 'Credor Padrão', 'Série Credor (Auxílio)',
  'Nome do Atleta', 'CPF', 'Registro BID', 'Natureza da Obrigação', 'Tipo de Negociação', 'Data de Registro BID', 'Data de Corte', 'Parcela', 'Vencimento', 'Dias de Atraso', 'Status Atual', 'Moeda', 'Valor Consolidado', 'Valor Total',
  'Tipo de Pessoa', 'CNPJ', 'Componente', 'Origem do Vencimento'];
const CLUBES = { Aurora: ['Aurora Futebol Clube', 'A'], Boreal: ['Clube Boreal SAF', 'A'], Cedro: ['Cedro Esporte Clube', 'B'], 'Lótus': ['Associação Lótus', 'B'] };
const CORTE = '2026-10-31';

// Uma linha da planilha no modelo novo, a partir de um objeto com os campos que importam.
function linhaNova(o) {
  const [padrao, serie] = CLUBES[o.clube];
  const v = {
    'Clube Informante': o.clube, 'Clube Informante Padrão': padrao, 'Série Informante (Auxílio)': serie, 'Série': serie, 'Número de Protocolo': 'P-1', 'Status da Solvência': 'Concluída',
    Tipo: o.tipo, Credor: o.credor, 'Credor Padrão': o.credorPadrao || '', 'Série Credor (Auxílio)': o.credorSerie || '', 'Nome do Atleta': o.atleta || '', CPF: o.cpf || '',
    'Natureza da Obrigação': o.natureza || 'Valor Fixo', 'Data de Registro BID': o.registro || '', 'Data de Corte': o.corte || CORTE, Parcela: o.parcela || '', Vencimento: o.vencimento,
    'Status Atual': o.status === undefined ? 'Em Aberto' : o.status, Moeda: o.moeda || 'BRL', 'Valor Consolidado': o.valorMoeda || o.valor, 'Valor Total': o.valor, Componente: o.componente || '', 'Origem do Vencimento': 'Declarado',
  };
  return CAB_NOVO.map((c) => (v[c] === undefined ? '' : v[c]));
}

const EMP = 'Atrasos – Empregados'; const PUB = 'Atrasos – Poder Público'; const CLU = 'Atrasos – Outros Clubes'; const CRE = 'Créditos – Outros Clubes';
const LINHAS = [
  // empregados: João aparece duas vezes (mesmo CPF), Maria uma
  { clube: 'Aurora', tipo: EMP, credor: 'João Silva', atleta: 'João Silva', cpf: '111.222.333-44', natureza: 'Salário CLT', registro: '2025-03-01', vencimento: '2026-09-05', valor: 10000, componente: 'Salário CLT' },
  { clube: 'Aurora', tipo: EMP, credor: 'João Silva', atleta: 'João Silva', cpf: '11122233344', natureza: 'Salário CLT', registro: '2025-03-01', vencimento: '2026-10-05', valor: 10000, componente: 'Salário CLT' },
  { clube: 'Aurora', tipo: EMP, credor: 'Maria Souza', atleta: 'Maria Souza', cpf: '555.666.777-88', natureza: 'Direitos de Imagem', registro: '2026-02-01', vencimento: '2026-10-05', valor: 5000, status: 'Pago após data de corte' },
  { clube: 'Cedro', tipo: EMP, credor: 'Pedro Lima', atleta: 'Pedro Lima', cpf: '999.888.777-66', natureza: 'Salário CLT', registro: '2024-05-10', vencimento: '2026-08-05', valor: 8000 },
  // poder público: sem registro no BID, vale o vencimento
  { clube: 'Aurora', tipo: PUB, credor: 'Federal', natureza: 'INSS', vencimento: '2025-11-20', valor: 100000 },
  { clube: 'Aurora', tipo: PUB, credor: 'Federal', natureza: 'FGTS', vencimento: '2026-08-20', valor: 50000 },
  { clube: 'Cedro', tipo: PUB, credor: 'Municipal', natureza: 'ISS', vencimento: '2026-09-30', valor: 20000, status: 'Renegociado' },
  // o clube deve a outro clube
  { clube: 'Aurora', tipo: CLU, credor: 'Boreal', credorPadrao: 'Clube Boreal SAF', credorSerie: 'A', atleta: 'Carlos Eduardo da Silva', registro: '2025-07-01', parcela: '1/2', vencimento: '2026-06-30', valor: 300000 },
  { clube: 'Aurora', tipo: CLU, credor: 'Boreal', credorPadrao: 'Clube Boreal SAF', credorSerie: 'A', atleta: 'Carlos Eduardo da Silva', registro: '2025-07-01', parcela: '2/2', vencimento: '2026-09-30', valor: 300000 },
  { clube: 'Aurora', tipo: CLU, credor: 'Cedro EC', credorPadrao: 'Cedro Esporte Clube', credorSerie: 'B', atleta: 'Rafael Nunes', registro: '2026-03-01', vencimento: '2026-07-31', valor: 80000 },
  { clube: 'Lótus', tipo: CLU, credor: 'Aurora F.C.', credorPadrao: 'Aurora Futebol Clube', credorSerie: 'A', atleta: 'Bruno Alves', registro: '2025-01-15', vencimento: '2026-05-31', valor: 50000 },
  { clube: 'Aurora', tipo: CLU, credor: 'Sporting Fictício', credorPadrao: 'Sporting Fictício SAD', atleta: 'Luis Peña', registro: '2025-08-01', vencimento: '2026-03-31', valor: 600000, moeda: 'EUR', valorMoeda: 100000 },
  { clube: 'Cedro', tipo: CLU, credor: 'Opala', credorPadrao: 'Opala Futebol Clube', credorSerie: 'B', atleta: 'Tiago Reis', registro: '2026-01-10', vencimento: '2026-09-15', valor: 40000 },
  // o clube tem a receber de outro clube (a coluna Credor traz o devedor)
  { clube: 'Boreal', tipo: CRE, credor: 'Aurora F.C.', credorPadrao: 'Aurora Futebol Clube', credorSerie: 'A', atleta: 'Carlos Eduardo Silva', registro: '2025-07-01', vencimento: '2026-06-30', valor: 650000 },
  { clube: 'Aurora', tipo: CRE, credor: 'Lotus', credorPadrao: 'Associação Lótus', credorSerie: 'B', atleta: 'Bruno Alves', registro: '2025-01-15', vencimento: '2026-05-31', valor: 50000 },
  { clube: 'Cedro', tipo: CRE, credor: 'Boreal', credorPadrao: 'Clube Boreal SAF', credorSerie: 'A', atleta: 'Diego Maia', registro: '2025-09-01', vencimento: '2026-04-30', valor: 70000 },
  { clube: 'Boreal', tipo: CRE, credor: 'Granada FC', credorPadrao: 'Granada Futebol Clube', atleta: 'Ivo Paz', registro: '2025-02-01', vencimento: '2026-02-28', valor: 30000 },
];
const RESUMO = [
  ['Série (pasta)', 'Pasta do clube', 'Arquivo', 'Clube Informante (declarado)', 'Atrasos – Outros Clubes', 'Atrasos – Empregados', 'Atrasos – Poder Público', 'Créditos – Outros Clubes', 'Total de linhas'],
  ['A', 'Aurora', 'aurora.xlsx', 'Aurora', 5, 3, 2, 1, 11], ['A', 'Boreal', 'boreal.xlsx', 'Boreal', 0, 0, 0, 2, 2], ['B', 'Cedro', 'cedro.xlsx', 'Cedro', 1, 1, 1, 1, 4], ['B', 'Lótus', 'lotus.xlsx', 'Lótus', 1, 0, 0, 0, 1],
  ['B', 'Opala', 'opala.xlsx', '(sem linhas na aba Consolidado)', 0, 0, 0, 0, 0], ['Total', '', '', '', 7, 4, 3, 4, 18], ['Fonte: arquivos dos clubes.'],
];
const matrizNova = (linhas = LINHAS) => [CAB_NOVO, ...linhas.map(linhaNova)];
const lerNova = (linhas, opcoes = { resumo: RESUMO }) => S.solvLerBase(matrizNova(linhas), opcoes);
const cicloDe = (lida) => S.solvExpandir(JSON.parse(JSON.stringify(S.solvCompactar(lida))));

// Modelo antigo: a mesma base, sem as colunas de nome padrão, e a planilha auxiliar.
const COLUNAS_SO_DO_NOVO = ['Clube Informante Padrão', 'Série Informante (Auxílio)', 'Credor Padrão', 'Série Credor (Auxílio)', 'Status da Solvência', 'Tipo de Negociação'];
function matrizAntiga() {
  const manter = CAB_NOVO.map((c, i) => (COLUNAS_SO_DO_NOVO.includes(c) ? -1 : i)).filter((i) => i >= 0);
  const cab = manter.map((i) => (CAB_NOVO[i] === 'Tipo' ? 'tipo' : CAB_NOVO[i]));
  const historico = manter.map((i) => ({ 'Clube Informante': 'Opala', 'Série': 'B', Tipo: 'Histórico de Aprovações', 'Data de Corte': CORTE }[CAB_NOVO[i]] || ''));
  return [cab, ...LINHAS.map(linhaNova).map((l) => manter.map((i) => l[i])), historico];
}
const AUXILIO = {
  Plan1: [['Nome', 'CNPJ', 'Série', 'UF', 'Status'], ['Aurora', '', 'A', 'SP', ''], ['Boreal', '', 'A', 'RJ', ''], ['Cedro', '', 'B', 'MG', ''], ['Lótus', '', 'B', 'PR', ''], ['Opala', '', 'B', 'SC', ''], ['Granada', '', 'C', 'GO', '']],
  Clubes: [['Clube', 'País', 'Localização', 'Clube Padrão', 'Série', 'Confiança'],
    ['Aurora', 'Brasil', 'Nacional', 'Aurora Futebol Clube', 'A', 'Alta'], ['Aurora F.C.', 'Brasil', 'Nacional', 'Aurora Futebol Clube', 'A', 'Alta'],
    ['Boreal', 'Brasil', 'Nacional', 'Clube Boreal SAF', 'A', 'Alta'], ['Cedro', 'Brasil', 'Nacional', 'Cedro Esporte Clube', 'B', 'Alta'], ['Cedro EC', 'Brasil', 'Nacional', 'Cedro Esporte Clube', 'B', 'Alta'],
    ['Lótus', 'Brasil', 'Nacional', 'Associação Lótus', 'B', 'Alta'], ['Lotus', 'Brasil', 'Nacional', 'Associação Lótus', 'B', 'Alta'], ['Opala', 'Brasil', 'Nacional', 'Opala Futebol Clube', 'B', 'Alta'],
    ['Granada FC', 'Brasil', 'Nacional', 'Granada Futebol Clube', 'C', 'Alta'], ['Sporting Fictício', 'Portugal', 'Internacional', 'Sporting Fictício SAD', '', 'Alta']],
  Ptax: [[null, null]],
};

test('utilitários: tipo da linha, datas da planilha e status', () => {
  assert.equal(S.solvTipo('Atrasos – Empregados'), 'empregados');
  assert.equal(S.solvTipo('Atrasos – Atletas e CT Ativos'), 'empregados', 'atletas e comissão técnica ativos contam como empregados');
  assert.equal(S.solvTipo('Atrasos - Poder Público'), 'publico');
  assert.equal(S.solvTipo('ATRASOS – OUTROS CLUBES'), 'clubes');
  assert.equal(S.solvTipo('Créditos – Outros Clubes'), 'creditos');
  assert.equal(S.solvTipo('Histórico de Aprovações'), '');
  assert.equal(S.solvDataIso(46326), '2026-10-31', 'número de série do Excel');
  assert.equal(S.solvDataIso('2026-10-31 00:00:00'), '2026-10-31');
  assert.equal(S.solvDataIso('5/3/2026'), '2026-03-05');
  assert.equal(S.solvDataIso(12), '', 'número pequeno não é data válida');
  assert.equal(S.solvDataIso(''), '');
  assert.equal(S.solvStatus('Em Aberto'), 'Em aberto');
  assert.equal(S.solvStatus('  Em litígio '), 'Em litígio');
  assert.equal(S.solvStatus(''), 'Não informado');
});

test('regime: pela data de registro; no poder público, pelo vencimento', () => {
  assert.equal(S.solvRegime('2025-12-31'), 'transitoria');
  assert.equal(S.solvRegime('2026-01-01'), 'plena');
  assert.equal(S.solvRegime(''), 'sem-data');
  assert.equal(S.solvRegime('', 'publico', '2025-11-20'), 'transitoria', 'poder público sem registro: vale o vencimento');
  assert.equal(S.solvRegime('', 'publico', '2026-08-20'), 'plena');
  assert.equal(S.solvRegime('', 'clubes', '2026-08-20'), 'sem-data', 'entre clubes o vencimento não substitui o registro');
  assert.equal(S.solvRegime('2025-01-01', 'publico', '2026-08-20'), 'transitoria', 'havendo registro, ele manda');
});

test('leitura do modelo novo: data de corte, linhas e clubes que declaram', () => {
  const lida = lerNova();
  assert.equal(lida.corte, CORTE);
  assert.equal(lida.formato, 'novo');
  assert.equal(lida.linhas.length, 17);
  assert.equal(lida.ignoradas, 0);
  assert.deepEqual(lida.avisos, []);
  assert.deepEqual(lida.declarantes.map((d) => `${d.nome}|${d.serie}|${d.padrao}`), [
    'Aurora|A|Aurora Futebol Clube', 'Cedro|B|Cedro Esporte Clube', 'Lótus|B|Associação Lótus', 'Boreal|A|Clube Boreal SAF', 'Opala|B|Opala Futebol Clube',
  ]);
  const opala = lida.declarantes.find((d) => d.nome === 'Opala');
  assert.equal(opala.padraoAproximado, true, 'veio da aba Resumo, sem linhas; o nome padrão saiu de quem o citou como credor');
  const clubes = lida.linhas.find((l) => l.tipo === 'clubes');
  assert.deepEqual({ contraparte: clubes.contraparte, padrao: clubes.contrapartePadrao, serie: clubes.contraparteSerie, atleta: clubes.atleta, parcela: clubes.parcela }, { contraparte: 'Boreal', padrao: 'Clube Boreal SAF', serie: 'A', atleta: 'Carlos Eduardo da Silva', parcela: '1/2' });
  const emEuro = lida.linhas.find((l) => l.moeda === 'EUR');
  assert.equal(emEuro.valor, 600000);
  assert.equal(emEuro.valorMoeda, 100000);
});

test('leitura: datas como número de série do Excel e valor em texto com vírgula', () => {
  const lida = lerNova([{ clube: 'Aurora', tipo: PUB, credor: 'Federal', natureza: 'INSS', vencimento: 46300, corte: 46326, valor: '1.234,56' }], {});
  assert.equal(lida.corte, '2026-10-31');
  assert.equal(lida.linhas[0].vencimento, '2026-10-05');
  assert.equal(lida.linhas[0].valor, 1234.56);
});

test('leitura: planilha de outro tipo, sem data de corte ou com duas datas de corte', () => {
  assert.throws(() => S.solvLerBase([['Clube', 'Valor'], ['Aurora', 10]]), /não parece a base consolidada de solvência\. Faltam as colunas: clube, tipo, credor, vencimento, valor, corte/);
  assert.throws(() => S.solvLerBase([CAB_NOVO]), /não tem a Data de Corte preenchida/);
  const duas = lerNova([LINHAS[4], LINHAS[5], { ...LINHAS[6], corte: '2026-06-30' }], {});
  assert.equal(duas.corte, CORTE, 'vale a data mais frequente');
  assert.match(duas.avisos[0], /mais de uma data de corte \(2026-10-31, 2026-06-30\)/);
});

test('privacidade: o CPF não é lido e o empregado vira um número dentro do clube', () => {
  const lida = lerNova();
  const empregados = lida.linhas.filter((l) => l.tipo === 'empregados');
  assert.deepEqual(empregados.map((l) => `${l.clube}:${l.pessoa}`), ['Aurora:1', 'Aurora:1', 'Aurora:2', 'Cedro:1'], 'João (mesmo CPF, com e sem pontuação) é a pessoa 1; Maria, a 2');
  empregados.forEach((l) => { assert.equal('contraparte' in l, false); assert.equal('atleta' in l, false); });
  const gravado = JSON.stringify(S.solvCompactar(lida));
  assert.doesNotMatch(gravado, /João|Maria|Souza|Pedro|Lima/, 'nenhum nome de empregado');
  assert.doesNotMatch(gravado, /111\.?222\.?333|555\.?666\.?777|999\.?888\.?777|11122233344/, 'nenhum CPF');
  assert.match(gravado, /Carlos Eduardo da Silva/, 'o nome do atleta fica nas linhas entre clubes');
});

test('privacidade: CPF digitado dentro de outro campo é retirado', () => {
  assert.equal(S.solvTexto('Bruno Alves CPF 123.456.789-09'), 'Bruno Alves CPF');
  assert.equal(S.solvTexto('12345678909 Bruno'), 'Bruno');
  assert.equal(S.solvTexto('Processo 0001234-56.2025.8.26.0100'), 'Processo 0001234-56.2025.8.26.0100', 'número de processo não é CPF');
  assert.equal(S.solvTexto('CNPJ 12.345.678/0001-90'), 'CNPJ 12.345.678/0001-90');
  const lida = lerNova([{ ...LINHAS[7], atleta: 'Carlos Eduardo da Silva 123.456.789-09', natureza: 'Valor Fixo (CPF 98765432100)' }], {});
  assert.equal(lida.linhas[0].atleta, 'Carlos Eduardo da Silva');
  assert.equal(lida.linhas[0].natureza, 'Valor Fixo (CPF )');
});

test('formato compacto: ida e volta sem perder nada, com regime e dias calculados na leitura', () => {
  const lida = lerNova();
  const compacto = S.solvCompactar(lida);
  assert.equal(compacto.v, 1);
  assert.equal(compacto.corte, CORTE);
  assert.equal(compacto.dic[0], '');
  assert.equal(compacto.linhas.length, 17);
  compacto.linhas.forEach((l) => { assert.equal(l.length, S.SOLV_COLUNAS_LINHA); l.forEach((x) => assert.equal(typeof x, 'number')); });
  const ciclo = cicloDe(lida);
  assert.equal(ciclo.corte, CORTE);
  assert.deepEqual(ciclo.declarantes.map((d) => d.nome), ['Aurora', 'Cedro', 'Lótus', 'Boreal', 'Opala']);
  const campos = ['clube', 'serie', 'tipo', 'natureza', 'vencimento', 'registro', 'status', 'moeda', 'valor', 'valorMoeda', 'pessoa', 'componente', 'contraparte', 'contrapartePadrao', 'contraparteSerie', 'contraparteLocal', 'atleta', 'parcela'];
  const so = (l) => Object.fromEntries(campos.filter((c) => l[c] !== undefined && l[c] !== '').map((c) => [c, l[c]]));
  assert.deepEqual(ciclo.linhas.map(so), lida.linhas.map(so));
  const inss = ciclo.linhas.find((l) => l.natureza === 'INSS');
  assert.equal(inss.dias, 345, 'de 20/11/2025 a 31/10/2026');
  assert.equal(inss.regime, 'transitoria');
  assert.throws(() => S.solvExpandir({ v: 99, dic: [], linhas: [] }), /formato que o sistema não reconhece/);
});

test('panorama: totais, tipos, regime, status e pessoas', () => {
  const p = S.solvPanorama(cicloDe(lerNova()));
  assert.equal(p.total, 1573000);
  assert.deepEqual(Object.fromEntries(Object.entries(p.porTipo).map(([t, x]) => [t, x.valor])), { empregados: 33000, publico: 170000, clubes: 1370000 });
  assert.equal(p.porTipo.clubes.clubes, 3);
  assert.deepEqual(p.creditos, { valor: 800000, linhas: 4, clubes: 3 });
  assert.equal(p.pessoas, 3, 'João, Maria e Pedro');
  assert.equal(p.clubesDeclarantes, 4);
  assert.deepEqual(p.porRegime.map((r) => `${r.id}:${r.valor}`), ['transitoria:1378000', 'plena:195000'], 'sem linhas sem data, o grupo não aparece');
  assert.deepEqual(p.porStatus.map((s) => `${s.nome}:${s.valor}`), ['Em aberto:1548000', 'Renegociado:20000', 'Pago após data de corte:5000']);
  assert.deepEqual(p.porSerie.map((s) => `${s.nome}:${s.valor}:${s.clubes}`), ['A:1455000:1', 'B:118000:2']);
  const aurora = p.clubes.find((c) => c.nome === 'Aurora');
  assert.deepEqual({ valor: aurora.valor, empregados: aurora.empregados, publico: aurora.publico, clubes: aurora.clubes, creditos: aurora.creditos, pessoas: aurora.pessoas, transitoria: aurora.transitoria, plena: aurora.plena },
    { valor: 1455000, empregados: 25000, publico: 150000, clubes: 1280000, creditos: 50000, pessoas: 2, transitoria: 1320000, plena: 135000 });
  assert.equal(p.clubes.find((c) => c.nome === 'Boreal').valor, 0, 'só tem créditos: aparece, com atraso zero');
  assert.deepEqual(p.faixas.map((f) => f.valor), [15000, 428000, 430000, 700000, 0], 'até 30 dias, 31 a 90, 91 a 180, 181 a 365 e mais de um ano');
});

test('panorama: cada filtro é uma lista de marcados, e lista vazia não filtra', () => {
  const ciclo = cicloDe(lerNova());
  assert.equal(S.solvPanorama(ciclo, { series: ['B'] }).total, 118000);
  assert.equal(S.solvPanorama(ciclo, { series: ['A', 'B'] }).total, 1573000);
  assert.equal(S.solvPanorama(ciclo, { clubes: ['Cedro', 'Lótus'] }).total, 118000);
  assert.equal(S.solvPanorama(ciclo, { status: ['Renegociado'] }).total, 20000);
  assert.equal(S.solvPanorama(ciclo, { regimes: ['plena'] }).total, 195000);
  assert.equal(S.solvPanorama(ciclo, { regimes: ['plena'], clubes: ['Aurora'] }).total, 135000);
  assert.equal(S.solvPanorama(ciclo, { series: [], clubes: [], status: [], regimes: [] }).total, 1573000);
});

test('panorama: a quem os clubes devem, com e sem a localização do credor', () => {
  const semLocal = S.solvPanorama(cicloDe(lerNova()));
  assert.deepEqual(semLocal.porCredorDeClubes.map((x) => `${x.nome}:${x.valor}`), ['Clubes das séries A e B:770000', 'Outros clubes, do Brasil e do exterior:600000']);
  const comLocal = S.solvPanorama(cicloDe(lerNova(LINHAS, { resumo: RESUMO, auxilio: S.solvLerAuxilio(AUXILIO) })));
  assert.deepEqual(comLocal.porCredorDeClubes.map((x) => `${x.nome}:${x.valor}`), ['Clubes das séries A e B:770000', 'Clubes do exterior:600000']);
});

test('panorama: variação em relação ao ciclo anterior, clube a clube', () => {
  const atual = S.solvPanorama(cicloDe(lerNova()));
  const antes = S.solvPanorama(cicloDe(lerNova([LINHAS[4], LINHAS[6], { ...LINHAS[3], valor: 18000 }], {})));
  const v = S.solvVariacao(atual, antes);
  assert.equal(v.total, 1573000 - 138000);
  assert.equal(v.porTipo.publico, 50000);
  assert.equal(v.clubes.get('Aurora'), 1355000);
  assert.equal(v.clubes.get('Cedro'), 30000);
  assert.equal(v.clubes.get('Lótus'), null, 'não estava no ciclo anterior');
  assert.equal(S.solvVariacao(atual, null), null);
});

test('cruzamento: põe lado a lado o que o devedor e o credor declararam, por atleta', () => {
  const cz = S.solvCruzamento(cicloDe(lerNova()));
  const itens = cz.itens.map((i) => `${i.devedor}>${i.credor}|${i.atleta}|${i.situacao}|${i.ladoDevedor ? i.ladoDevedor.valor : '-'}|${i.ladoCredor ? i.ladoCredor.valor : '-'}`).sort();
  assert.deepEqual(itens, [
    'Aurora>Boreal|Carlos Eduardo da Silva|diferente|600000|650000',
    'Aurora>Cedro|Rafael Nunes|so-devedor|80000|-',
    'Boreal>Cedro|Diego Maia|so-credor|-|70000',
    'Cedro>Opala|Tiago Reis|so-devedor|40000|-',
    'Lótus>Aurora|Bruno Alves|confere|50000|50000',
  ]);
  const carlos = cz.itens.find((i) => i.atleta.startsWith('Carlos'));
  assert.equal(carlos.atletaNoCredor, 'Carlos Eduardo Silva', 'nome parecido: mostra como o credor escreveu');
  assert.equal(carlos.nota, 0.97);
  assert.equal(carlos.diferenca, 50000);
  assert.deepEqual(carlos.ladoDevedor.linhas.map((l) => `${l.parcela}:${l.vencimento}:${l.valor}`), ['1/2:2026-06-30:300000', '2/2:2026-09-30:300000']);
  assert.deepEqual([carlos.serieDevedor, carlos.serieCredor], ['A', 'A']);
  assert.deepEqual(cz.foraDoCruzamento, { atrasos: 600000, creditos: 30000, semPadrao: { linhas: 0, valor: 0 } }, 'credor do exterior e clube que não declara ficam de fora');
  assert.deepEqual(cz.declarantesSemPadrao, []);
});

test('cruzamento: resumo por situação, por par e por devedor', () => {
  const r = S.solvResumoCruzamento(S.solvCruzamento(cicloDe(lerNova())).itens);
  assert.equal(r.itens, 5);
  assert.equal(r.pares.length, 5);
  assert.equal(r.valorDevedor, 770000);
  assert.equal(r.valorCredor, 770000);
  assert.equal(r.aproximados, 1);
  assert.deepEqual(Object.fromEntries(Object.entries(r.porSituacao).map(([s, x]) => [s, x.itens])), { confere: 1, diferente: 1, 'so-credor': 1, 'so-devedor': 2 });
  assert.equal(r.pares[0].devedor, 'Aurora', 'a maior diferença primeiro');
  assert.equal(r.pares[0].credor, 'Cedro');
  const boreal = r.devedores.find((d) => d.clube === 'Boreal');
  assert.deepEqual({ declarou: boreal.declarou, apontado: boreal.apontado, naoDeclarado: boreal.naoDeclarado, itens: boreal.itensNaoDeclarados }, { declarou: 0, apontado: 70000, naoDeclarado: 70000, itens: 1 });
  assert.equal(r.devedores[0].clube, 'Boreal', 'quem mais deixou de declarar vem primeiro');
});

test('cruzamento: diferença de até 1% conta como valor igual', () => {
  const base = [LINHAS[10], { ...LINHAS[14], valor: 50400 }];
  assert.equal(S.solvCruzamento(cicloDe(lerNova(base, {}))).itens[0].situacao, 'confere');
  const maior = [LINHAS[10], { ...LINHAS[14], valor: 51000 }];
  assert.equal(S.solvCruzamento(cicloDe(lerNova(maior, {}))).itens[0].situacao, 'diferente');
});

test('nomes de atleta: parecidos casam, diferentes não', () => {
  const k = S.solvChave;
  assert.equal(S.solvSemelhanca(k('Bruno Alves'), k('BRUNO ALVES')), 1);
  assert.equal(S.solvSemelhanca(k('Carlos Eduardo da Silva'), k('Carlos Eduardo Silva')), 0.97);
  assert.equal(S.solvSemelhanca(k('Carlos Eduardo Silva'), k('Carlos Silva')), 0.95);
  assert.ok(S.solvSemelhanca(k('Rafael Nunes'), k('Rafael Nunez')) >= 0.82, 'erro de digitação');
  assert.ok(S.solvSemelhanca(k('Rafael Nunes'), k('Diego Maia')) < 0.5);
  assert.equal(S.solvSemelhanca('', k('Diego Maia')), 0);
});

test('modelo antigo: sem a planilha auxiliar não lê; com ela, chega ao mesmo cruzamento', () => {
  assert.throws(() => S.solvLerBase(matrizAntiga()), /modelo antigo, sem a coluna "Credor Padrão"\. Escolha também a planilha auxiliar/);
  const auxilio = S.solvLerAuxilio(AUXILIO);
  assert.equal(auxilio.informantes.length, 6);
  assert.equal(auxilio.nomes.length, 10);
  const lida = S.solvLerBase(matrizAntiga(), { auxilio });
  assert.equal(lida.formato, 'antigo');
  assert.equal(lida.linhas.length, 17);
  assert.equal(lida.ignoradas, 1, 'a linha de histórico de aprovações');
  assert.deepEqual(lida.declarantes.map((d) => `${d.nome}|${d.serie}|${d.padrao}`), [
    'Aurora|A|Aurora Futebol Clube', 'Cedro|B|Cedro Esporte Clube', 'Lótus|B|Associação Lótus', 'Boreal|A|Clube Boreal SAF', 'Opala|B|Opala Futebol Clube',
  ], 'Opala só tem a linha de histórico, mas declara');
  const exterior = lida.linhas.find((l) => l.contraparte === 'Sporting Fictício');
  assert.deepEqual([exterior.contrapartePadrao, exterior.contraparteSerie, exterior.contraparteLocal], ['Sporting Fictício SAD', '', 'Internacional']);
  const novo = S.solvCruzamento(cicloDe(lerNova()));
  const antigo = S.solvCruzamento(cicloDe(lida));
  const chave = (i) => `${i.devedor}>${i.credor}|${i.atleta}|${i.situacao}|${i.diferenca}`;
  assert.deepEqual(antigo.itens.map(chave).sort(), novo.itens.map(chave).sort());
  assert.deepEqual(antigo.foraDoCruzamento, novo.foraDoCruzamento);
  assert.equal(S.solvPanorama(cicloDe(lida)).total, 1573000);
});

test('planilha auxiliar: as abas são achadas pelo cabeçalho, não pelo nome', () => {
  const auxilio = S.solvLerAuxilio({ 'Lista de nomes': AUXILIO.Clubes, 'Quem declara': AUXILIO.Plan1, Vazia: [] });
  assert.equal(auxilio.nomes.length, 10);
  assert.equal(auxilio.informantes.length, 6);
  const dp = S.solvDePara(auxilio);
  assert.equal(dp.padraoDe('aurora f.c.'), 'Aurora Futebol Clube', 'ignora maiúsculas, acentos e pontuação');
  assert.equal(dp.padraoDe('Aurora Futebol Clube'), 'Aurora Futebol Clube', 'o próprio nome padrão também vale');
  assert.equal(dp.padraoDe('Clube Inexistente'), '');
  assert.equal(dp.serieDoPadrao('Cedro Esporte Clube'), 'B');
  assert.equal(dp.localDe('Sporting Fictício'), 'Internacional');
  assert.equal(S.solvDePara(null).temNomes, false);
});

test('clube que declara sem nome padrão: só é ligado a um nome citado da mesma série', () => {
  // Outro "Opala", sem série (não é o que declara): não pode ser confundido.
  const homonimo = LINHAS.map((l) => (l.credor === 'Opala' ? { ...l, credorPadrao: 'Clube Esportivo Opala VG', credorSerie: '' } : l));
  const lida = lerNova(homonimo);
  assert.equal(lida.declarantes.find((d) => d.nome === 'Opala').padrao, '');
  const cz = S.solvCruzamento(cicloDe(lida));
  assert.deepEqual(cz.declarantesSemPadrao, ['Opala']);
  assert.equal(cz.itens.some((i) => i.credor === 'Opala'), false);
  assert.equal(cz.foraDoCruzamento.atrasos, 640000, 'a dívida com o homônimo fica de fora');
});

test('contraparte sem nome padrão: entra no panorama e fica fora do cruzamento', () => {
  const semPadrao = LINHAS.map((l) => (l.atleta === 'Rafael Nunes' ? { ...l, credorPadrao: '', credorSerie: '' } : l));
  const lida = lerNova(semPadrao);
  const resumo = S.solvResumoBase(lida);
  assert.deepEqual(resumo.contrapartesSemPadrao, { linhas: 1, valor: 80000, nomes: 1 });
  const ciclo = cicloDe(lida);
  assert.equal(S.solvPanorama(ciclo).total, 1573000);
  const cz = S.solvCruzamento(ciclo);
  assert.deepEqual(cz.foraDoCruzamento.semPadrao, { linhas: 1, valor: 80000 });
  assert.equal(cz.itens.some((i) => i.atleta === 'Rafael Nunes'), false);
});

test('resumo da importação: o que a tela mostra antes de gravar', () => {
  const r = S.solvResumoBase(lerNova());
  assert.equal(r.formato, 'novo');
  assert.equal(r.linhas, 17);
  assert.equal(r.clubes, 5);
  assert.equal(r.clubesComLinhas, 4);
  assert.deepEqual(r.porTipo, { empregados: { linhas: 4, valor: 33000 }, publico: { linhas: 3, valor: 170000 }, clubes: { linhas: 6, valor: 1370000 }, creditos: { linhas: 4, valor: 800000 } });
  assert.equal(r.atraso, 1573000);
  assert.equal(r.creditos, 800000);
  assert.equal(r.pessoas, 3);
  assert.deepEqual(r.declarantesSemPadrao, []);
  assert.equal(r.temLocal, false);
});

// Planilha com o tipo "Atrasos – Atletas e CT Ativos": conta junto com os empregados.
const ATL = 'Atrasos – Atletas e CT Ativos';
const COM_ATLETAS = [
  ...LINHAS,
  // João já está em Empregados (mesmo CPF); Nuno é novo; nenhuma tem data de registro
  { clube: 'Aurora', tipo: ATL, credor: 'João Silva', credorPadrao: 'João Silva', atleta: 'João Silva', cpf: '111.222.333-44', natureza: 'Direitos de Imagem', vencimento: '2026-10-10', valor: 7000, componente: 'Direitos de Imagem/PJ' },
  { clube: 'Aurora', tipo: ATL, credor: 'Nuno Braga', credorPadrao: 'Nuno Braga', atleta: 'Nuno Braga', cpf: '222.333.444-55', natureza: 'Salário CLT', vencimento: '', valor: 12000, componente: 'Salário CLT' },
  { clube: 'Lótus', tipo: ATL, credor: 'Otto Reis', credorPadrao: 'Otto Reis', atleta: 'Otto Reis', cpf: '333.444.555-66', natureza: 'Bônus de Assinatura (Luvas)', vencimento: '2026-11-15', valor: 4000, status: '' },
];

test('Atletas e CT Ativos: as linhas entram como empregados, sem perder nenhuma', () => {
  const lida = lerNova(COM_ATLETAS);
  assert.equal(lida.linhas.length, 20);
  assert.equal(lida.ignoradas, 0);
  assert.equal(lida.linhas.filter((l) => l.tipo === 'empregados').length, 7);
  assert.deepEqual(lida.rotulos.filter((r) => r.tipo === 'empregados'), [
    { rotulo: 'Atrasos – Empregados', tipo: 'empregados', linhas: 4, valor: 33000 },
    { rotulo: 'Atrasos – Atletas e CT Ativos', tipo: 'empregados', linhas: 3, valor: 23000 },
  ]);
  const r = S.solvResumoBase(lida);
  assert.deepEqual(r.porTipo.empregados, { linhas: 7, valor: 56000 });
  assert.deepEqual(r.rotulosPorTipo.empregados.map((x) => `${x.rotulo}:${x.linhas}`), ['Atrasos – Empregados:4', 'Atrasos – Atletas e CT Ativos:3']);
  assert.equal(r.rotulosPorTipo.publico.length, 1);
  assert.equal(r.atraso, 1573000 + 23000);
});

test('Atletas e CT Ativos: a mesma pessoa nos dois tipos é contada uma vez, e o nome não é gravado', () => {
  const lida = lerNova(COM_ATLETAS);
  const aurora = lida.linhas.filter((l) => l.tipo === 'empregados' && l.clube === 'Aurora');
  assert.deepEqual(aurora.map((l) => l.pessoa), [1, 1, 2, 1, 3], 'João é a pessoa 1 nos dois tipos; Nuno, a 3');
  const ciclo = cicloDe(lida);
  const p = S.solvPanorama(ciclo);
  assert.equal(p.pessoas, 5, 'João, Maria e Nuno na Aurora; Pedro no Cedro; Otto no Lótus');
  assert.equal(p.porTipo.empregados.valor, 56000);
  assert.equal(p.porTipo.empregados.clubes, 3);
  const gravado = JSON.stringify(S.solvCompactar(lida));
  assert.doesNotMatch(gravado, /Nuno|Braga|Otto|João|222\.?333\.?444|333\.?444\.?555/, 'nem o nome que veio na coluna Credor Padrão');
});

test('Atletas e CT Ativos: sem data de registro e, às vezes, sem vencimento', () => {
  const p = S.solvPanorama(cicloDe(lerNova(COM_ATLETAS)));
  assert.deepEqual(p.porRegime.map((r) => `${r.id}:${r.valor}`), ['transitoria:1378000', 'plena:195000', 'sem-data:23000'], 'sem registro no BID, não dá para dizer o regime');
  assert.deepEqual(p.faixas.map((f) => `${f.rotulo}:${f.valor}`), [
    'Até 30 dias:22000', '31 a 90 dias:428000', '91 a 180 dias:430000', '181 a 365 dias:700000', 'Mais de 1 ano:0',
    'Sem vencimento informado:12000', 'Vencimento depois da data de corte:4000',
  ]);
  assert.equal(p.faixas.reduce((s, f) => s + f.valor, 0), p.total, 'as faixas somam o total em atraso');
  assert.deepEqual(p.porStatus.map((s) => s.nome).includes('Não informado'), true, 'status em branco vira "Não informado"');
  const semExtras = S.solvPanorama(cicloDe(lerNova()));
  assert.equal(semExtras.faixas.length, 5, 'as duas faixas extras só aparecem quando há linhas nelas');
});
