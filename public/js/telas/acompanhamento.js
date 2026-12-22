// Acompanhamento (coordenação e direção): avaliações por período — quem já entregou,
// o que está com a coordenação, o que está atrasado e as avaliações adaptadas (AEE).
import { api } from '../api.js';
import { esc, $, $$, erro } from '../ui.js';
import { estado, pode, nomeDisciplina, RECURSOS_ADAPTACAO } from '../estado.js';
import { icone } from '../icones.js';

// situação da avaliação com as palavras desta tela
const SITUACAO = {
  rascunho: 'Rascunho',
  em_revisao: 'Com a coordenação',
  devolvida: 'Precisa de ajuste',
  aprovada: 'Aprovada',
  impressa: 'Gerada',
};
// recursos de adaptação em palavras
export { RECURSOS_ADAPTACAO }; // mantém o nome exportado; a lista fica em estado.js

// data de hoje no computador da pessoa (AAAA-MM-DD)
const hojeLocal = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
// "2026-03-15" -> "15/03"
const diaMes = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '');
const diasEntre = (de, ate) => Math.round((new Date(ate + 'T12:00') - new Date(de + 'T12:00')) / 864e5);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// período cujo intervalo inclui hoje (senão "Todos" = '')
function periodoDeHoje() {
  const hoje = hojeLocal();
  const atual = (estado.calendario || []).filter((p) => p.inicio && p.inicio <= hoje && (!p.fim || hoje <= p.fim)).pop();
  return atual ? atual.nome : '';
}

let periodoEscolhido = null; // null = ainda não escolhido (usa o de hoje)

export async function telaAcompanhamento(el) {
  if (!pode('relatorios.ver')) {
    el.innerHTML = '<div class="vazio"><strong>Sem acesso</strong>Seu perfil não vê o acompanhamento.</div>';
    return;
  }
  const periodos = (estado.calendario || []).map((p) => p.nome);
  if (periodoEscolhido === null || (periodoEscolhido && !periodos.includes(periodoEscolhido))) periodoEscolhido = periodoDeHoje();

  el.innerHTML = `
    <div class="cabecalho-pagina">
      <div><h1>Acompanhamento</h1><p>Como estão as avaliações da escola em cada período.</p></div>
    </div>
    <div class="g-pilulas acm-periodos" id="acm-periodos" role="group" aria-label="Escolha o período">
      ${periodos.map((n) => `<button type="button" data-periodo="${esc(n)}" aria-pressed="${n === periodoEscolhido}">${esc(n)}</button>`).join('')}
      <button type="button" data-periodo="" aria-pressed="${!periodoEscolhido}">Todos</button>
    </div>
    <div id="acm-corpo" aria-live="polite"></div>`;

  $('#acm-periodos', el).onclick = (e) => {
    const b = e.target.closest('[data-periodo]');
    if (!b || b.dataset.periodo === periodoEscolhido) return;
    periodoEscolhido = b.dataset.periodo;
    $$('[data-periodo]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    carregar(el);
  };
  await carregar(el);
}

async function carregar(el) {
  const corpo = $('#acm-corpo', el);
  const pedido = periodoEscolhido;
  corpo.innerHTML = '<p class="suave acm-carregando">Carregando…</p>';
  let r;
  try {
    r = await api.get('/relatorios' + (pedido ? '?periodo=' + encodeURIComponent(pedido) : ''));
  } catch (e) {
    erro(e);
    corpo.innerHTML = '<div class="vazio"><strong>Não foi possível carregar</strong>Tente de novo daqui a pouco.</div>';
    return;
  }
  if (pedido !== periodoEscolhido) return; // a pessoa já escolheu outro período
  corpo.innerHTML = desenhar(r);
}

// ---------------------------------------------------------------------------
function desenhar(r) {
  const t = r.totais;
  const temPrazo = !!(r.periodo && r.prazo);
  return `
    ${linhaPrazo(r)}
    <div class="stats acm-numeros">
      ${numero(t.total, r.periodo ? 'Avaliações no período' : 'Avaliações (todos os períodos)', t.rascunho ? `${plural(t.rascunho, 'ainda é rascunho', 'ainda são rascunho')}` : '')}
      ${numero(t.noPrazo, temPrazo ? 'Aprovadas ou geradas no prazo' : 'Aprovadas ou geradas', '', 'acm-ok')}
      ${numero(t.em_revisao, 'Com a coordenação')}
      ${numero(t.devolvida, 'Precisam de ajuste', '', t.devolvida ? 'acm-ajuste' : '')}
      ${numero(t.atrasadas, 'Atrasadas', temPrazo ? '' : 'sem prazo definido', t.atrasadas ? 'destaque acm-atraso' : '')}
      ${numero(t.adaptadas, 'Adaptadas (AEE)')}
    </div>

    <section class="acm-secao" aria-labelledby="acm-h-prof">
      <h2 id="acm-h-prof" class="acm-h2">Por professor</h2>
      ${r.porProfessor.length ? tabela([['Professor(a)']], r.porProfessor, (p) => [esc(p.nome)]) :'<div class="vazio acm-vazio"><strong>Nenhuma avaliação feita neste período ainda.</strong>Quando os professores começarem, elas aparecem aqui.</div>'}
    </section>

    ${r.semAvaliacao.length ? `
      <section class="acm-secao card acm-sem" aria-labelledby="acm-h-sem">
        <h2 id="acm-h-sem" class="acm-h2">${icone('aviso')} Professores sem avaliação ${r.periodo ? 'neste período' : 'ainda'} <span class="acm-qtd">${r.semAvaliacao.length}</span></h2>
        <p class="suave">Ainda não começaram nenhuma avaliação${r.periodo ? ' para o ' + esc(r.periodo) : ''}.</p>
        <ul class="acm-nomes">${r.semAvaliacao.map((u) => `<li>${esc(u.nome)}</li>`).join('')}</ul>
      </section>` : ''}

    <section class="acm-secao" aria-labelledby="acm-h-turma">
      <h2 id="acm-h-turma" class="acm-h2">Por turma e componente</h2>
      ${r.porTurma.length ? tabela(
        [['Componente'], ['Série'], ['Turma']],
        r.porTurma,
        (x) => [esc(nomeDisciplina(x.disciplinaId)), esc(x.serie || '—'), esc(x.turma || '—')],
      ) : '<div class="vazio acm-vazio"><strong>Nenhuma turma com avaliação neste período.</strong></div>'}
    </section>

    <section class="acm-secao" aria-labelledby="acm-h-aee">
      <h2 id="acm-h-aee" class="acm-h2">Avaliações adaptadas (AEE)</h2>
      ${r.adaptadas.length
        ? `<ul class="acm-adaptadas">${r.adaptadas.map(itemAdaptada).join('')}</ul>`
        : '<div class="vazio acm-vazio"><strong>Nenhuma avaliação adaptada neste período.</strong>As provas marcadas como adaptadas pelo professor aparecem aqui.</div>'}
    </section>

    ${r.questoes ? `<p class="suave acm-rodape">${icone('lista')} Banco de questões: ${plural(r.questoes.aprovadas, 'questão aprovada', 'questões aprovadas')} · ${plural(r.questoes.emRevisao, 'esperando revisão', 'esperando revisão')}.</p>` : ''}`;
}

function linhaPrazo(r) {
  if (!r.periodo) return '<p class="acm-prazo">Mostrando as avaliações de todos os períodos.</p>';
  if (!r.prazo) {
    return `<p class="acm-prazo"><span>O ${esc(r.periodo)} ainda não tem prazo de entrega.${pode('config.gerenciar') ? ' Defina em <a href="#/config">Configurações › Calendário e prazos</a>.' : ''}</span></p>`;
  }
  const hoje = r.hoje || hojeLocal();
  const d = diasEntre(hoje, r.prazo);
  const quando = d > 1 ? `faltam ${d} dias` : d === 1 ? 'é amanhã' : d === 0 ? 'é hoje' : d === -1 ? 'passou ontem' : `passou há ${-d} dias`;
  const passou = d < 0;
  return `<p class="acm-prazo ${passou ? 'acm-prazo-passou' : d <= 3 ? 'acm-prazo-perto' : ''}">
    ${icone(passou ? 'aviso' : 'check')} <span>Prazo de entrega: <strong>${diaMes(r.prazo)}</strong> (${quando})</span></p>`;
}

function numero(n, rotulo, sub = '', classe = '') {
  return `<div class="stat acm-num ${classe}"><div class="num">${n}</div><div class="rot">${esc(rotulo)}</div>${sub ? `<small class="acm-sub">${esc(sub)}</small>` : ''}</div>`;
}

// tabela que vira cartões no celular. cols: colunas de texto (rótulo); linha(x) devolve o HTML delas.
function tabela(cols, linhas, linha) {
  const nums = [
    ['Avaliações', 'total'], ['Com a coordenação', 'em_revisao'], ['Precisam de ajuste', 'devolvida'],
    ['Aprovadas', 'aprovada'], ['Geradas', 'impressa'], ['Atrasadas', 'atrasadas'],
  ];
  return `
    <div class="acm-tabela-caixa">
      <table class="acm-tabela">
        <thead><tr>${cols.map(([r]) => `<th scope="col">${r}</th>`).join('')}${nums.map(([r]) => `<th scope="col" class="acm-n">${r}</th>`).join('')}</tr></thead>
        <tbody>${linhas.map((x) => {
          const textos = linha(x);
          return `<tr class="${x.atrasadas ? 'acm-linha-atraso' : ''}">
            ${textos.map((v, i) => (i === 0 ? `<th scope="row" data-rot="${cols[i][0]}">${v}</th>` : `<td data-rot="${cols[i][0]}" class="acm-txt">${v}</td>`)).join('')}
            ${nums.map(([r, k]) => `<td data-rot="${r}" class="acm-n ${k === 'atrasadas' && x[k] ? 'acm-atrasou' : ''} ${x[k] ? '' : 'acm-zero'}">${x[k] || 0}</td>`).join('')}
          </tr>`;
        }).join('')}</tbody>
      </table>
    </div>`;
}

function itemAdaptada(p) {
  const turma = [p.serie, p.turma ? 'turma ' + p.turma : ''].filter(Boolean).join(', ');
  const recursos = (p.recursos || []).map((k) => `<span class="etiqueta">${esc(RECURSOS_ADAPTACAO[k] || k)}</span>`).join('');
  return `
    <li class="card acm-adaptada">
      <div class="acm-adaptada-topo">
        <a href="#/provas/${esc(p.id)}" class="acm-adaptada-titulo">${esc(p.titulo)}</a>
        <span class="acp-sit sit-${esc(p.status)}">${esc(SITUACAO[p.status] || p.status)}</span>
      </div>
      <p class="acm-adaptada-quem">${esc([nomeDisciplina(p.disciplinaId), turma, p.autor].filter((x) => x && x !== '—').join(' · '))}</p>
      ${p.publico ? `<p class="acm-adaptada-publico"><strong>Para:</strong> ${esc(p.publico)}</p>` : ''}
      ${recursos ? `<div class="acm-recursos">${recursos}</div>` : ''}
      <a href="#/provas/${esc(p.id)}" class="btn acm-ver">${icone('avancar')} Ver a avaliação</a>
    </li>`;
}
