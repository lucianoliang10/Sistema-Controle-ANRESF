// Menu "Pilares": Solvência e Indicadores, cada um com as suas telas em abas
// em vez de itens soltos no menu.
//
// Cada aba continua sendo um painel próprio (<section class="panel">), com o
// mesmo desenho de antes. O que muda é a navegação:
//   * no menu há um item por pilar; ele abre a última aba usada daquele pilar;
//   * acima do painel aparece a barra de abas do pilar;
//   * quem abre um desses painéis por outro caminho (busca, botão "Ver
//     panorama") continua com o item do pilar marcado no menu.

const PILARES = {
  solvencia: {
    rotulo: 'Solvência',
    abas: [['solv-panorama', 'Panorama'], ['solv-cruzamento', 'Cruzamento A × B'], ['solv-elenco', 'Custo de elenco'], ['solv-base', 'Base de dados']],
  },
  indicadores: {
    rotulo: 'Indicadores',
    abas: [['ind-resultado', 'Resultado da operação'], ['ind-elenco', 'Custo com elenco'], ['ind-endividamento', 'Endividamento'], ['ind-base', 'Base de dados']],
  },
};

function pilarDoPainel(painelId) {
  return Object.keys(PILARES).find((k) => PILARES[k].abas.some(([id]) => id === painelId)) || '';
}

// Item do menu de um painel: o do pilar, se o painel for uma aba.
function pilarNavDoPainel(painelId) {
  const pilar = pilarDoPainel(painelId);
  if (pilar) return document.querySelector(`.nav-item[data-pilar="${pilar}"]`);
  return document.querySelector(`.nav-item[data-panel="${painelId}"]`);
}

function pilarRenderizar(painelId) {
  const pilar = pilarDoPainel(painelId);
  if (pilar === 'solvencia' && typeof renderSolvencia === 'function') renderSolvencia(painelId);
  if (pilar === 'indicadores' && typeof renderIndicadores === 'function') renderIndicadores(painelId);
}

// Desenha a barra de abas do painel ativo (ou a esconde) e faz o item do
// menu lembrar a aba.
function pilarAtualizarAbas(painelId) {
  const barra = document.querySelector('#pilar-abas');
  if (!barra) return;
  const pilar = pilarDoPainel(painelId);
  if (!pilar) { barra.hidden = true; barra.innerHTML = ''; return; }
  const nav = document.querySelector(`.nav-item[data-pilar="${pilar}"]`);
  if (nav) { nav.dataset.panel = painelId; nav.setAttribute('aria-controls', painelId); }
  const { rotulo, abas } = PILARES[pilar];
  barra.hidden = false;
  barra.setAttribute('aria-label', `Abas de ${rotulo}`);
  barra.innerHTML = `<span class="pilar-nome">${rotulo}</span><div class="pilar-lista" role="tablist" aria-label="${rotulo}">${abas.map(([id, nome]) => {
    const ativa = id === painelId;
    return `<button type="button" role="tab" class="pilar-aba${ativa ? ' ativa' : ''}" id="aba-${id}" data-pilar-aba="${id}" aria-controls="${id}" aria-selected="${ativa}" tabindex="${ativa ? 0 : -1}">${nome}</button>`;
  }).join('')}</div>`;
  const painel = document.querySelector(`#${painelId}`);
  if (painel) painel.setAttribute('aria-labelledby', `aba-${painelId}`);
}

function pilarAbrirAba(painelId, focar = false) {
  const nav = pilarNavDoPainel(painelId);
  if (typeof activatePanel === 'function') activatePanel(painelId, nav);
  pilarRenderizar(painelId);
  if (focar) document.querySelector(`#pilar-abas [data-pilar-aba="${painelId}"]`)?.focus();
}

(() => {
  if (typeof document === 'undefined' || typeof activatePanel !== 'function') return;
  // Toda troca de painel passa por aqui: marca o item do pilar no menu e
  // atualiza a barra de abas.
  const ativarOriginal = activatePanel;
  activatePanel = function activatePanelComPilares(painelId, item) {
    const nav = pilarDoPainel(painelId) ? (pilarNavDoPainel(painelId) || item) : item;
    ativarOriginal(painelId, nav);
    pilarAtualizarAbas(painelId);
  };

  const barra = document.querySelector('#pilar-abas');
  if (barra) {
    barra.addEventListener('click', (event) => {
      const aba = event.target.closest('[data-pilar-aba]');
      if (!aba || aba.classList.contains('ativa')) return;
      pilarAbrirAba(aba.dataset.pilarAba);
    });
    // Setas e Home/End andam entre as abas, como numa lista de abas.
    barra.addEventListener('keydown', (event) => {
      const aba = event.target.closest('[data-pilar-aba]');
      if (!aba) return;
      const abas = Array.from(barra.querySelectorAll('[data-pilar-aba]'));
      const i = abas.indexOf(aba);
      const destino = { ArrowRight: abas[(i + 1) % abas.length], ArrowLeft: abas[(i - 1 + abas.length) % abas.length], Home: abas[0], End: abas[abas.length - 1] }[event.key];
      if (!destino) return;
      event.preventDefault();
      pilarAbrirAba(destino.dataset.pilarAba, true);
    });
  }
  // Sistema aberto direto numa aba (ex.: depois de recarregar).
  const ativo = document.querySelector('.panel.active-panel');
  if (ativo) pilarAtualizarAbas(ativo.id);
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PILARES, pilarDoPainel };
}
