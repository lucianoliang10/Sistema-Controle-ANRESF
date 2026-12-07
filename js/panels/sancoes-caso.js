// Janela "Sanções do caso" (Fluxograma).
//
// Um só lugar para lançar a sanção do caso na decisão: escolhe-se a decisão
// (Acórdão, Decisão da Presidência, Reconsideração ou Plenário) e, linha a
// linha, a sanção, o "Regularizar até" e o status. É o mesmo bloco "Sanção por
// categoria" do formulário de etapa (js/sancao-categorias.js) e grava nos
// mesmos campos da etapa (sancao, sancao_detalhe, sancao_prazos,
// sancao_status): nada aqui muda prazo ou status de etapa.
//
// A janela fica dentro do painel Fluxograma (o HTML é montado junto com ele) e
// é religada a cada remontagem (ligarModalSancoesCaso).

const scUI = { caso: '', etapaId: '', sujo: false, salvando: false };

function scEsc(texto) { return typeof esc === 'function' ? esc(texto) : String(texto); }

function sancoesCasoModalHtml() {
  return `
    <div class="modal-backdrop" id="modal-sancoes-caso" hidden>
      <div class="modal wide sc-modal" role="dialog" aria-modal="true" aria-labelledby="titulo-sancoes-caso">
        <div class="modal-head">
          <div><p class="eyebrow">Fluxograma</p><h3 id="titulo-sancoes-caso">Sanções do caso</h3><p class="sc-sub" data-sc-sub></p></div>
          <button type="button" class="icon-btn" data-close-modal="sancoes-caso" aria-label="Fechar">×</button>
        </div>
        <form id="form-sancoes-caso" class="modal-form">
          <input type="hidden" name="id"><input type="hidden" name="caso_id"><input type="hidden" name="nome_etapa">
          <section class="sc-secao">
            <h4>1. Em qual decisão</h4>
            <p class="sanc-ajuda">A sanção fica na etapa de decisão. No painel de Sanções vale a lista da última decisão sancionadora: o acórdão ou, se houver recurso julgado, a Reconsideração ou o Plenário.</p>
            <div class="sc-decisoes" data-sc-decisoes role="radiogroup" aria-label="Decisão"></div>
          </section>
          <section class="sc-secao" data-sc-edicao>
            <h4>2. Sanção, prazo para regularizar e status</h4>
            <div class="sc-falta" data-sc-falta hidden></div>
            <div class="form-grid two">${typeof sancBlocoHtml === 'function' ? sancBlocoHtml() : ''}</div>
            <ul class="sc-legenda" data-sc-legenda></ul>
          </section>
          <details class="sc-arvore" data-sc-arvore><summary>Como o painel de Sanções lê este caso hoje</summary><div data-sc-arvore-corpo></div></details>
          <div class="modal-feedback" id="feedback-sancoes-caso"></div>
          <div class="modal-actions"><button type="button" class="btn ghost" data-close-modal="sancoes-caso">Fechar</button><button type="submit" class="btn" data-sc-salvar>Salvar sanções</button></div>
        </form>
      </div>
    </div>`;
}

// Comando para criar as colunas das sanções do caso (roda sem risco: só cria
// o que falta).
const SC_SQL = `alter table etapas add column if not exists sancao_prazos jsonb;
alter table etapas add column if not exists certificacao_categorias jsonb;
alter table etapas add column if not exists sancao_status jsonb;
notify pgrst, 'reload schema';`;

// Colunas que faltam no Supabase para a data e o status serem salvos.
function scColunasFaltando() {
  const ausentes = typeof colunasEtapasAusentes !== 'undefined' && Array.isArray(colunasEtapasAusentes) ? colunasEtapasAusentes : [];
  return ausentes.filter((c) => c === 'sancao_prazos' || c === 'sancao_status');
}

// Aviso dentro da janela: o que não será (ou não foi) salvo e o comando que
// resolve, com o botão de copiar.
function scAvisoFaltaHtml(colunas, depoisDeSalvar) {
  const oQue = [colunas.includes('sancao_prazos') ? 'a data de "Regularizar até"' : '', colunas.includes('sancao_status') ? 'o status' : ''].filter(Boolean).join(' e ');
  const verbo = colunas.length > 1 ? (depoisDeSalvar ? 'não foram salvos' : 'ainda não podem ser salvos') : (depoisDeSalvar ? (colunas[0] === 'sancao_prazos' ? 'não foi salva' : 'não foi salvo') : (colunas[0] === 'sancao_prazos' ? 'ainda não pode ser salva' : 'ainda não pode ser salvo'));
  return `<b>${depoisDeSalvar ? 'A sanção foi salva, mas ' : 'Atenção: '}${oQue} ${verbo}.</b>
    <span>Falta criar ${colunas.length > 1 ? 'colunas' : 'uma coluna'} na tabela <code>etapas</code> do Supabase (${scEsc(colunas.join(', '))}). Rode o comando abaixo no SQL Editor do Supabase, recarregue esta página e salve de novo.</span>
    <pre data-sc-sql>${scEsc(SC_SQL)}</pre>
    <button type="button" class="btn ghost" data-sc-copiar-sql>Copiar o comando</button>`;
}

function scMostrarFalta(colunas, depoisDeSalvar) {
  const caixa = document.querySelector('#modal-sancoes-caso [data-sc-falta]');
  if (!caixa) return;
  caixa.hidden = !colunas.length;
  caixa.classList.toggle('erro', !!depoisDeSalvar);
  caixa.innerHTML = colunas.length ? scAvisoFaltaHtml(colunas, depoisDeSalvar) : '';
}

// Linhas do caso aberto no Fluxograma e o resumo que o motor de sanções usa.
function scRows() { return typeof linhasDoCasoSelecionado === 'function' ? linhasDoCasoSelecionado().filter((r) => r.etapa_banco_id) : []; }
function scCasoResumo(rows) {
  const primeira = rows[0] || {};
  return { caso: String(scUI.caso || primeira.casoRaiz || ''), rows, clube: primeira.clube || '', serie: primeira.serie || '', origem: primeira.origem || '' };
}

// Etapas em que a sanção é aplicada, na ordem do caso.
function scDecisoes(rows) {
  return rows.filter((r) => typeof sancTipoEtapa === 'function' && sancTipoEtapa(r.etapa) === 'aplicada')
    .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || (Number(a.etapa_banco_id) || 0) - (Number(b.etapa_banco_id) || 0));
}

function scResolver(rows) {
  if (typeof sxResolverCaso !== 'function' || !rows.length) return null;
  try { return sxResolverCaso(scCasoResumo(rows)); } catch (erro) { return null; }
}

// Papel de cada decisão no processo, para a pessoa saber qual vale.
function scPapel(resolvido, row) {
  const d = resolvido && resolvido.decisoes.find((x) => String(x.row.etapa_banco_id) === String(row.etapa_banco_id));
  if (!d) return { texto: 'decisão', vale: false };
  const p = d.processo;
  const recursos = p ? p.filhos.filter((f) => f.papel === 'recurso' && isFinalizada(f.row) && (sxLinhasDaEtapa(f.row).length || sxLerTexto(f.row.sancao).itens.length)).map((f) => f.row) : [];
  const ultimoRecurso = recursos[recursos.length - 1];
  const vale = d.papel === 'recurso' ? ultimoRecurso === d.row : (d.papel === 'primeira' && p && p.vigente === d && !ultimoRecurso);
  const nome = { primeira: '1ª instância', recurso: 'recurso', execucao: 'execução', cumprimento: 'cumprimento', administrativa: 'administrativa' }[d.papel] || 'decisão';
  return { texto: `${nome}${d.substituida ? ', substituída' : ''}${!d.finalizada ? ', ainda não finalizada' : ''}`, vale, papel: d.papel };
}

// Decisão que abre selecionada: a que vale no painel; senão, a última.
function scDecisaoPadrao(rows, resolvido) {
  const decisoes = scDecisoes(rows);
  return decisoes.slice().reverse().find((r) => scPapel(resolvido, r).vale) || decisoes.slice().reverse().find((r) => ['primeira', 'recurso'].includes(scPapel(resolvido, r).papel)) || decisoes[decisoes.length - 1] || null;
}

const SC_SITUACAO = { aplicada: 'em vigor', em_prazo: 'aguardando regularização', executada: 'executada' };
function scTextoSituacao(situacao, motivo) {
  if (situacao === 'sem_efeito') return motivo === 'cumprimento' ? 'regularizada' : (motivo === 'substituida' ? 'decisão substituída' : 'retirada em recurso');
  return SC_SITUACAO[situacao] || '';
}

// O que o sistema calcula hoje para cada linha da decisão, sem os status
// dados à mão: Map chave da linha → "em vigor", "aguardando regularização"...
function scAutomaticoPorLinha(rows, row) {
  const mapa = new Map();
  const semManual = rows.map((r) => ({ ...r, sancaoStatus: null, sancao_status: null }));
  const resolvido = scResolver(semManual);
  if (!resolvido) return mapa;
  resolvido.processos.forEach((p) => (p.vigente ? p.vigente.itens : []).forEach((it) => (it.linhas || []).forEach((l) => {
    if (!l.decisao || String(l.decisao.etapa_banco_id) !== String(row.etapa_banco_id)) return;
    const texto = scTextoSituacao(l.situacao || it.situacao, l.situacao ? l.motivo : it.motivo);
    if (!texto) return;
    const atual = mapa.get(l.chave) || [];
    if (!atual.includes(texto)) atual.push(texto);
    mapa.set(l.chave, atual);
  })));
  return mapa;
}

function scForm() { return document.querySelector('#form-sancoes-caso'); }

function scRenderDecisoes(rows, resolvido) {
  const area = document.querySelector('#modal-sancoes-caso [data-sc-decisoes]');
  if (!area) return;
  const decisoes = scDecisoes(rows);
  if (!decisoes.length) {
    area.innerHTML = '<div class="sc-vazio"><b>Este caso ainda não tem etapa de decisão.</b><span>Crie a etapa do Acórdão (ou da Decisão da Presidência) e volte aqui para lançar a sanção.</span><button type="button" class="btn" data-sc-nova-etapa>Nova etapa</button></div>';
    return;
  }
  area.innerHTML = decisoes.map((r) => {
    const papel = scPapel(resolvido, r);
    const ativa = String(r.etapa_banco_id) === String(scUI.etapaId);
    const resumo = String(r.sancao || '').trim();
    return `<button type="button" class="sc-decisao${ativa ? ' ativa' : ''}" role="radio" aria-checked="${ativa}" data-sc-decisao="${scEsc(r.etapa_banco_id)}">
        <b>${scEsc(r.etapa || '')}${r.id && !r.semId ? ` ${scEsc(r.id)}` : ''}</b>
        <span>${scEsc(r.dataEnvio || 'sem data')} · ${scEsc(r.statusEtapa || '')} · ${scEsc(papel.texto)}</span>
        <small>${resumo ? scEsc(resumo) : 'sem sanção lançada'}</small>
        ${papel.vale ? '<em>vale no painel de Sanções</em>' : ''}
      </button>`;
  }).join('');
}

// Preenche o bloco com a decisão escolhida e escreve, em cada lista de status,
// o que o "Automático" dá hoje.
function scPreencher(rows) {
  const form = scForm();
  const edicao = document.querySelector('#modal-sancoes-caso [data-sc-edicao]');
  const row = rows.find((r) => String(r.etapa_banco_id) === String(scUI.etapaId));
  if (edicao) edicao.hidden = !row;
  const salvar = form && form.querySelector('[data-sc-salvar]');
  if (salvar) salvar.hidden = !row;
  if (!form || !row) return;
  form.id.value = row.etapa_banco_id;
  form.caso_id.value = row.caso_banco_id || '';
  form.nome_etapa.value = row.etapa || '';
  if (typeof ligarBlocoSancao === 'function') ligarBlocoSancao(form);
  if (typeof preencherBlocoSancao === 'function') preencherBlocoSancao(form, row);
  const auto = scAutomaticoPorLinha(rows, row);
  const livres = Array.from(form.querySelectorAll('[data-sanc-livre]'));
  // Abaixo de cada lista, o que as etapas do caso dão hoje para a linha.
  const dica = (campo, t) => { if (campo && t) campo.insertAdjacentHTML('afterend', `<small class="sc-auto" data-sc-auto>Pelas etapas: ${scEsc(t.join(', '))}</small>`); };
  form.querySelectorAll('[data-sc-auto]').forEach((x) => x.remove());
  form.querySelectorAll('[data-sanc-status]').forEach((campo) => dica(campo, auto.get(campo.dataset.sancStatus)));
  livres.forEach((el, i) => dica(el.querySelector('[data-sanc-livre-status]'), auto.get(`livre:${i}`)));
  const legenda = document.querySelector('#modal-sancoes-caso [data-sc-legenda]');
  const comStatus = form.querySelector('[data-sanc-linhas]')?.dataset.sancComPrazo === '1';
  if (legenda) {
    legenda.hidden = !comStatus;
    legenda.innerHTML = comStatus && typeof SANC_STATUS !== 'undefined'
      ? `<li><b>Automático</b><span>O sistema calcula pelas etapas do caso: recurso julgado, Certificação e Ordem de Cumprimento.</span></li>${SANC_STATUS.map((x) => `<li><b>${scEsc(x.rotulo)}</b><span>${scEsc(x.ajuda)}</span></li>`).join('')}`
      : '';
  }
  scUI.sujo = false;
}

function scRenderArvore(resolvido) {
  const corpo = document.querySelector('#modal-sancoes-caso [data-sc-arvore-corpo]');
  const caixa = document.querySelector('#modal-sancoes-caso [data-sc-arvore]');
  if (!corpo || !caixa) return;
  const linhas = resolvido && typeof sxArvore === 'function' ? sxArvore(resolvido) : [];
  caixa.hidden = !linhas.length;
  corpo.innerHTML = linhas.map((l) => `<p class="sc-nivel-${l.nivel}${l.alerta ? ' alerta' : ''}">${scEsc(l.texto)}</p>`).join('');
}

function scRender() {
  const modal = document.querySelector('#modal-sancoes-caso');
  if (!modal) return;
  const rows = scRows();
  const resolvido = scResolver(rows);
  if (!scDecisoes(rows).some((r) => String(r.etapa_banco_id) === String(scUI.etapaId))) {
    const padrao = scDecisaoPadrao(rows, resolvido);
    scUI.etapaId = padrao ? String(padrao.etapa_banco_id) : '';
  }
  const primeira = rows[0] || {};
  const sub = modal.querySelector('[data-sc-sub]');
  if (sub) sub.textContent = `${typeof tituloCaso === 'function' ? tituloCaso(scUI.caso) : `Caso ${scUI.caso}`} · ${primeira.clube || ''}${primeira.origem ? ` · ${primeira.origem}` : ''}`;
  scRenderDecisoes(rows, resolvido);
  scPreencher(rows);
  scMostrarFalta(scColunasFaltando(), false);
  scRenderArvore(resolvido);
}

function abrirModalSancoesCaso(etapaId) {
  const modal = document.querySelector('#modal-sancoes-caso');
  if (!modal) return;
  scUI.caso = typeof casoSelecionado !== 'undefined' ? String(casoSelecionado || '') : '';
  scUI.etapaId = etapaId ? String(etapaId) : '';
  scUI.sujo = false;
  if (typeof mostrarFeedbackModal === 'function') mostrarFeedbackModal('#feedback-sancoes-caso', '', '');
  modal.removeAttribute('hidden');
  scRender();
  modal.querySelector('.sc-decisao.ativa, [data-sc-nova-etapa]')?.focus();
}

function fecharModalSancoesCaso(forcar) {
  const modal = document.querySelector('#modal-sancoes-caso');
  if (!modal || modal.hidden) return;
  if (!forcar && scUI.sujo && !window.confirm('Há alterações não salvas nas sanções. Fechar mesmo assim?')) return;
  modal.setAttribute('hidden', '');
  scUI.sujo = false;
  if (typeof renderizarSePendente === 'function') setTimeout(renderizarSePendente, 0);
}

async function scSalvar(event) {
  event.preventDefault();
  const form = scForm();
  if (!form || scUI.salvando || !form.id.value) return;
  const sancao = lerBlocoSancao(form);
  const payload = { acao: 'editar', id: Number(form.id.value), sancao: sancao.resumo || null, sancao_detalhe: sancao.detalhe };
  if (form.querySelector('[data-sanc-linhas]')?.dataset.sancComPrazo === '1') { payload.sancao_prazos = sancao.prazos; payload.sancao_status = sancao.status; }
  scUI.salvando = true;
  const botao = form.querySelector('[data-sc-salvar]');
  if (botao) { botao.disabled = true; botao.textContent = 'Salvando…'; }
  try {
    const resposta = await fetch('/api/etapas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    await tratarRespostaApi(resposta, 'Erro ao salvar as sanções.');
    const aviso = typeof avisoSancaoDetalheIgnorado === 'function' ? avisoSancaoDetalheIgnorado(resposta, sancao) : '';
    // A data ou o status ficaram de fora por falta de coluna no banco: a
    // janela continua aberta, com o aviso e o comando que resolve.
    const naoSalvas = [resposta.headers.get('X-Sancao-Prazos') === 'ignorado' ? 'sancao_prazos' : '', resposta.headers.get('X-Sancao-Status') === 'ignorado' ? 'sancao_status' : ''].filter(Boolean);
    const caso = scUI.caso;
    scUI.salvando = false;
    if (naoSalvas.length) {
      if (botao) { botao.disabled = false; botao.textContent = 'Salvar sanções'; }
      scUI.sujo = false;
      scMostrarFalta(naoSalvas, true);
      document.querySelector('#modal-sancoes-caso [data-sc-falta]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      mostrarFeedbackModal('#feedback-sancoes-caso', 'erro', 'A sanção foi salva, mas a data ou o status não: veja o aviso acima.');
      // Recarrega por trás (a tela só é refeita quando a janela fechar), para
      // o que foi salvo aparecer ao reabrir.
      recarregarFluxograma(caso);
      return;
    }
    fecharModalSancoesCaso(true);
    await recarregarFluxograma(caso);
    mostrarMensagemFluxograma(aviso ? 'erro' : 'sucesso', aviso || 'Sanções do caso salvas.');
  } catch (erro) {
    scUI.salvando = false;
    if (botao) { botao.disabled = false; botao.textContent = 'Salvar sanções'; }
    mostrarFeedbackModal('#feedback-sancoes-caso', 'erro', erro.message || 'Erro ao salvar as sanções.');
  }
}

// Liga os eventos da janela. Chamada a cada remontagem do Fluxograma.
function ligarModalSancoesCaso() {
  const modal = document.querySelector('#modal-sancoes-caso');
  const form = scForm();
  if (!modal || !form || modal.dataset.scLigado) return;
  modal.dataset.scLigado = '1';
  document.querySelector('#flux-sancoes-caso')?.addEventListener('click', () => abrirModalSancoesCaso());
  modal.querySelectorAll('[data-close-modal="sancoes-caso"]').forEach((b) => b.addEventListener('click', () => fecharModalSancoesCaso(false)));
  form.addEventListener('submit', scSalvar);
  form.addEventListener('input', (e) => { if (e.target.closest('[data-sanc-bloco]')) scUI.sujo = true; });
  form.addEventListener('change', (e) => { if (e.target.closest('[data-sanc-bloco]')) scUI.sujo = true; });
  modal.addEventListener('click', (e) => {
    const decisao = e.target.closest('[data-sc-decisao]');
    if (decisao) {
      if (String(decisao.dataset.scDecisao) === String(scUI.etapaId)) return;
      if (scUI.sujo && !window.confirm('Há alterações não salvas nesta decisão. Trocar de decisão mesmo assim?')) return;
      scUI.etapaId = decisao.dataset.scDecisao;
      scRender();
      Array.from(modal.querySelectorAll('[data-sc-decisao]')).find((b) => b.dataset.scDecisao === scUI.etapaId)?.focus();
      return;
    }
    if (e.target.closest('[data-sc-copiar-sql]')) {
      const botao = e.target.closest('[data-sc-copiar-sql]');
      const feito = () => { botao.textContent = 'Comando copiado'; };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(SC_SQL).then(feito).catch(() => { botao.textContent = 'Selecione o texto e copie'; }); else botao.textContent = 'Selecione o texto e copie';
      return;
    }
    if (e.target.closest('[data-sc-nova-etapa]')) { fecharModalSancoesCaso(true); if (typeof abrirModalNovaEtapa === 'function') abrirModalNovaEtapa(); }
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { scDecisoes, scTextoSituacao };
}
