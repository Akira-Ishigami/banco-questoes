// Revisão pedagógica: supervisão aprova ou devolve questões e provas.
import { api } from '../api.js';
import { esc, $, $$, toast, erro, pedirTexto, confirmar, dataBR } from '../ui.js';
import { pode, cartaoQuestao, nomeUsuario } from '../estado.js';
import { icone } from '../icones.js';
import { mostrarHistorico } from './banco.js';
import { paraQuem, quandoAplica, recadoDoProfessor, ligarMenusMais } from './provas.js';

let aba = null;
let umaPorVez = true; // questões: uma de cada vez (padrão) ou todas em lista
let posicao = 0;

export async function telaRevisao(el) {
  ligarMenusMais();
  const revQ = pode('questoes.revisar');
  const revP = pode('provas.revisar');
  if (!revQ && !revP) {
    el.innerHTML = '<div class="vazio"><strong>Sem acesso</strong>Seu perfil não revisa questões nem provas.</div>';
    return;
  }
  const [qs, ps] = await Promise.all([revQ ? api.get('/questoes') : [], revP ? api.get('/provas') : []]);
  let questoes = qs.filter((q) => q.status === 'em_revisao').sort((a, b) => a.atualizadoEm.localeCompare(b.atualizadoEm));
  let provas = ps.filter((p) => p.status === 'em_revisao').sort((a, b) => a.atualizadoEm.localeCompare(b.atualizadoEm));
  if (!aba || (aba === 'questoes' && !revQ) || (aba === 'provas' && !revP)) aba = revQ && (questoes.length || !provas.length) ? 'questoes' : 'provas';
  let feito = ''; // frase "Pronto: ..." depois de decidir

  // questões da prova que ainda não foram aprovadas (a prova só pode ser aprovada depois delas)
  const pendentesDa = (p) => (revQ ? p.itens.filter((it) => {
    const q = qs.find((x) => x.id === it.questaoId);
    return q && q.status !== 'aprovada';
  }).length : 0);

  el.innerHTML = `
    <div class="cabecalho-pagina"><div><h1>Revisar</h1><p>Leia com calma. Depois aprove ou devolva para ajuste.</p></div></div>
    ${revQ && revP ? `<div class="abas acp-abas" role="group" aria-label="O que revisar">
      <button type="button" data-aba="questoes"></button>
      <button type="button" data-aba="provas"></button>
    </div>` : ''}
    <div id="corpo"></div>`;

  const atualizarAbas = () => {
    const q = $('[data-aba="questoes"]', el);
    const p = $('[data-aba="provas"]', el);
    if (q) q.textContent = `Questões (${questoes.length})`;
    if (p) p.textContent = `Provas (${provas.length})`;
    $$('[data-aba]', el).forEach((b) => {
      b.classList.toggle('ativa', b.dataset.aba === aba);
      b.setAttribute('aria-pressed', String(b.dataset.aba === aba));
    });
  };

  const vazio = (oQue) => {
    const outra = aba === 'questoes' ? (revP && provas.length ? ['provas', `Revisar as provas (${provas.length})`] : null)
      : (revQ && questoes.length ? ['questoes', `Revisar as questões (${questoes.length})`] : null);
    return `
      <div class="vazio acp-vazio">
        ${feito ? `<p class="acp-feito" role="status">${icone('check')} ${esc(feito)}</p>` : ''}
        <strong>${icone('checkCirculo')} Nada para revisar agora.</strong>
        Nenhuma ${oQue} esperando revisão.
        <div class="flex mt acp-centro">${outra ? `<button type="button" class="btn btn-caneta btn-grande" data-ir-aba="${outra[0]}">${outra[1]}</button>` : '<a class="btn btn-grande" href="#/">Voltar ao início</a>'}</div>
      </div>`;
  };

  const botoesDecisao = (id, tipo) => `
    <button type="button" class="btn btn-grande" data-a="devolver" data-decisao="devolver" data-tipo="${tipo}" data-id="${id}">${icone('voltar')} Devolver para ajuste</button>
    <button type="button" class="btn btn-caneta btn-grande" data-a="aprovar" data-decisao="aprovar" data-tipo="${tipo}" data-id="${id}">${icone('check')} Aprovar</button>`;
  const menuQuestao = (q, extra = '') => `
    <details class="menu-mais acp-mais"><summary class="btn btn-grande">Mais ${icone('baixo')}</summary><div>
      ${pode('questoes.editar_todas') ? `<a class="btn" href="#/questoes/${q.id}/editar">${icone('lapis')} Corrigir eu mesmo</a>` : ''}
      <button type="button" class="btn" data-a="historico" data-id="${q.id}">${icone('lista')} Ver histórico</button>
      ${extra}
    </div></details>`;

  // ---- questões ----
  const desenharQuestoes = (corpo) => {
    if (!questoes.length) { corpo.innerHTML = vazio('questão'); return; }
    if (umaPorVez) {
      posicao = Math.min(Math.max(posicao, 0), questoes.length - 1);
      const q = questoes[posicao];
      corpo.innerHTML = `
        ${feito ? `<p class="acp-feito" role="status">${icone('check')} ${esc(feito)}</p>` : ''}
        <div class="acp-rev-topo">
          <p class="acp-contador" aria-live="polite"><strong>Questão ${posicao + 1} de ${questoes.length}</strong></p>
          ${questoes.length > 1 ? `<button type="button" class="btn btn-fantasma" data-a="pular">Pular ${icone('avancar')}</button>` : ''}
        </div>
        <div class="acp-uma">${cartaoQuestao(q, { numero: '', mostrarStatus: false })}</div>
        <div class="barra-acao acp-decisao">
          ${menuQuestao(q, `<button type="button" class="btn" data-a="modo">${icone('lista')} Ver todas em lista</button>`)}
          <div class="acoes">${botoesDecisao(q.id, 'questao')}</div>
        </div>`;
    } else {
      corpo.innerHTML = `
        ${feito ? `<p class="acp-feito" role="status">${icone('check')} ${esc(feito)}</p>` : ''}
        <div class="acp-rev-topo">
          <p class="acp-contador"><strong>${questoes.length === 1 ? '1 questão' : questoes.length + ' questões'} esperando</strong></p>
          <button type="button" class="btn btn-fantasma" data-a="modo">Ver uma de cada vez</button>
        </div>
        ${questoes.map((q, i) => cartaoQuestao(q, {
          numero: i + 1, mostrarStatus: false,
          acoes: `${menuQuestao(q)}${botoesDecisao(q.id, 'questao')}`,
        })).join('')}`;
    }
  };

  // ---- provas ----
  const desenharProvas = (corpo) => {
    if (!provas.length) { corpo.innerHTML = vazio('prova'); return; }
    corpo.innerHTML = `
      ${feito ? `<p class="acp-feito" role="status">${icone('check')} ${esc(feito)}</p>` : ''}
      ${provas.map((p) => {
        const recado = recadoDoProfessor(p);
        const pend = pendentesDa(p);
        return `
        <article class="card acp-rev-prova" data-prova="${p.id}">
          <h2><a href="#/provas/${p.id}">${esc(p.titulo)}</a></h2>
          <p class="acp-item-quem">${esc(paraQuem(p))}</p>
          <p class="suave">${esc(nomeUsuario(p.autorId))} · ${p.itens.length} ${p.itens.length === 1 ? 'questão' : 'questões'}${p.data ? ` · aplicação ${dataBR(p.data + 'T12:00')} (${quandoAplica(p.data)})` : ''}</p>
          ${recado ? `<div class="acp-recado"><span class="acp-recado-rotulo">Recado do professor:</span><p>“${esc(recado.comentario)}”</p></div>` : ''}
          ${pend ? `<p class="aviso">${icone('aviso')} Esta prova tem ${pend === 1 ? '1 questão nova' : pend + ' questões novas'} ainda não aprovada${pend === 1 ? '' : 's'}. Aprove na aba <b>Questões</b> antes de aprovar a prova.</p>` : ''}
          <details class="mais-opcoes acp-ler" data-ler="${p.id}">
            <summary>Ler as questões da prova</summary>
            <div class="acp-ler-corpo"><p class="suave">Carregando…</p></div>
          </details>
          <div class="barra-acao acp-decisao">
            <details class="menu-mais acp-mais"><summary class="btn btn-grande">Mais ${icone('baixo')}</summary><div>
              <a class="btn" href="#/provas/${p.id}">${icone('documento')} Abrir a prova</a>
              <a class="btn" href="#/imprimir/${p.id}">${icone('impressora')} Ver como fica impressa</a>
              <button type="button" class="btn" data-a="historico-prova" data-id="${p.id}">${icone('lista')} Ver histórico</button>
            </div></details>
            <div class="acoes">${botoesDecisao(p.id, 'prova').replace('Aprovar</button>', 'Aprovar prova</button>').replace(/data-decisao="aprovar"/, pend ? 'data-decisao="aprovar" disabled' : 'data-decisao="aprovar"')}</div>
          </div>
        </article>`;
      }).join('')}`;
    // carrega as questões da prova só quando a pessoa abre "Ler as questões"
    $$('[data-ler]', corpo).forEach((d) => d.addEventListener('toggle', async () => {
      if (!d.open || d.dataset.carregado) return;
      d.dataset.carregado = '1';
      try {
        const completa = await api.get('/provas/' + d.dataset.ler);
        $('.acp-ler-corpo', d).innerHTML = completa.questoes.map((q, i) => cartaoQuestao(q, { numero: i + 1, mostrarStatus: q.status !== 'aprovada' })).join('')
          || '<p class="suave">Esta prova não tem questões.</p>';
      } catch (er) {
        delete d.dataset.carregado;
        erro(er);
      }
    }));
  };

  const desenhar = () => {
    atualizarAbas();
    const corpo = $('#corpo', el);
    if (aba === 'questoes') desenharQuestoes(corpo);
    else desenharProvas(corpo);
  };

  $$('[data-aba]', el).forEach((b) => (b.onclick = () => { aba = b.dataset.aba; feito = ''; desenhar(); }));

  $('#corpo', el).addEventListener('click', async (e) => {
    const irAba = e.target.closest('[data-ir-aba]');
    if (irAba) { aba = irAba.dataset.irAba; feito = ''; desenhar(); return; }
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const menu = b.closest('details.menu-mais');
    if (menu) menu.open = false;
    const id = b.dataset.id;
    try {
      switch (b.dataset.a) {
        case 'pular':
          posicao = (posicao + 1) % questoes.length;
          feito = '';
          desenhar();
          $('.acp-contador', el)?.focus?.();
          return;
        case 'modo':
          umaPorVez = !umaPorVez;
          feito = '';
          desenhar();
          return;
        case 'historico':
          return mostrarHistorico(questoes.find((q) => q.id === id) || {});
        case 'historico-prova':
          return mostrarHistorico(provas.find((p) => p.id === id) || {});
        case 'aprovar':
        case 'devolver': {
          const aprovar = b.dataset.a === 'aprovar';
          if (b.dataset.tipo === 'questao') {
            if (aprovar) {
              await api.post(`/questoes/${id}/revisar`, { decisao: 'aprovar' });
              feito = 'Questão aprovada. Ela já está no banco.';
            } else {
              const c = await pedirTexto('Devolver para ajuste', 'O que precisa ser ajustado?', { obrigatorio: true, textoOk: 'Devolver', classe: 'btn-caneta' });
              if (!c) return;
              await api.post(`/questoes/${id}/revisar`, { decisao: 'devolver', comentario: c });
              feito = 'Questão devolvida ao professor com o seu recado.';
            }
            const q = qs.find((x) => x.id === id);
            if (q) q.status = aprovar ? 'aprovada' : 'devolvida';
            questoes = questoes.filter((x) => x.id !== id);
          } else {
            const p = provas.find((x) => x.id === id);
            if (aprovar) {
              if (!(await confirmar('Aprovar prova', `Aprovar <strong>${esc(p.titulo)}</strong>? Depois disso o professor pode gerar a avaliação final.`, 'Aprovar', 'btn-caneta'))) return;
              await api.post(`/provas/${id}/revisar`, { decisao: 'aprovar' });
              feito = 'Prova aprovada. O professor já pode gerar a avaliação final.';
            } else {
              const c = await pedirTexto('Devolver para ajuste', 'O que o professor precisa ajustar?', { obrigatorio: true, textoOk: 'Devolver', classe: 'btn-caneta' });
              if (!c) return;
              await api.post(`/provas/${id}/revisar`, { decisao: 'devolver', comentario: c });
              feito = 'Prova devolvida ao professor com o seu recado.';
            }
            provas = provas.filter((x) => x.id !== id);
          }
          toast(feito, aprovar ? 'ok' : '');
          desenhar(); // passa sozinho para a próxima
          const alvo = $('.acp-feito', el);
          if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }
    } catch (er) {
      erro(er);
    }
  });

  desenhar();
}
