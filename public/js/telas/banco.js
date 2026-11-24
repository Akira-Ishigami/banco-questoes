// Banco de questões / Minhas questões: busca e 3 filtros no topo, questões em cartões limpos.
// Em "Minhas questões", as devolvidas ("Precisam de ajuste") aparecem em destaque no topo.
// "Pôr na prova" só aparece quando há uma prova sendo montada.
import { api } from '../api.js';
import { esc, $, $$, toast, erro, confirmar, modal, textoPuro, dataHoraBR, sanitizar, LETRAS } from '../ui.js';
import {
  estado, pode, montagem, fmtValor, rotuloPontos, numValor, disciplinasAtivas, assuntosDa, nomeDisciplina, nomeUsuario, DIFICULDADE, ORIGENS,
} from '../estado.js';
import { ir } from '../nav.js';
import { icone } from '../icones.js';
import { descricaoBncc } from '../bncc.js';

const POR_PAGINA = 20;
const filtrosSalvos = {}; // mantém filtros ao voltar para a tela (por escopo)

// Situação em palavras do dia a dia (quem escreveu vê "com a coordenação"; quem revisa vê "esperando revisão")
const SITUACAO = { rascunho: 'Rascunho', em_revisao: 'Com a coordenação', aprovada: 'Aprovada', devolvida: 'Precisa de ajuste', impressa: 'Impressa' };
const SITUACAO_REVISOR = { ...SITUACAO, em_revisao: 'Esperando revisão', devolvida: 'Devolvida' };

// Montagem manual: abre o banco já filtrado pela disciplina, série e dificuldade da prova
export function filtrarBancoPara({ disciplinaId = '', serie = '', dificuldade = '', bncc = [] }) {
  filtrosSalvos.banco = {
    texto: '', assuntoId: '', tipo: '', origem: '', status: '', autorId: '', gabarito: true, _iniciado: true,
    bncc: (bncc || []).join(' '), // várias habilidades: o banco mostra questões de qualquer uma delas
    disciplinaId, serie, dificuldade: dificuldade === 'mista' ? '' : String(dificuldade || ''),
  };
}

// último pedido de ajuste da coordenação (comentário de quem devolveu)
function pedidoDeAjuste(q) {
  return [...(q.historico || [])].reverse().find((h) => h.comentario && /devolveu|reabriu/.test(h.acao)) || null;
}

// fecha os menus "Mais" abertos ao clicar fora deles (um único ouvinte para o app todo)
let menusLigados = false;
let ouvirMontagem = null; // ouvinte "montagem-mudou" da tela do banco aberta
function ligarFecharMenus() {
  if (menusLigados) return;
  menusLigados = true;
  document.addEventListener('click', (e) => document.querySelectorAll('#conteudo details.menu-mais[open]').forEach((d) => {
    if (!d.contains(e.target)) d.open = false;
  }));
}

const resumo = (q, max = 150) => {
  const t = textoPuro(q.enunciado).replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max).replace(/\s\S*$/, '') + '…' : t || 'Questão sem texto (só imagem)';
};

export async function telaBanco(el, { query }) {
  const escopo = query.escopo === 'minhas' ? 'minhas' : query.escopo === 'todas' ? 'todas' : 'banco';
  const revisor = pode('questoes.revisar') || pode('questoes.editar_todas');
  const situacao = escopo === 'todas' ? SITUACAO_REVISOR : SITUACAO;
  let todas = await api.get('/questoes');
  const f = (filtrosSalvos[escopo] = filtrosSalvos[escopo] || {
    texto: '', disciplinaId: '', assuntoId: '', serie: '', tipo: '', dificuldade: '', origem: '', status: '', autorId: '', bncc: '', gabarito: true,
  });
  // professor: começa filtrando pela 1ª disciplina dele
  if (!f._iniciado) {
    f._iniciado = true;
    if (escopo === 'banco' && estado.eu.disciplinas.length === 1) f.disciplinaId = estado.eu.disciplinas[0];
  }
  let pagina = 1;
  const montando = () => { const m = montagem.ler(); return !!(m.itens.length || (m.dados && m.dados.disciplinaId)); };
  const criaQuestoes = pode('questoes.criar') && estado.eu.perfil !== 'direcao';

  const cabecalho = {
    banco: ['Banco de questões', 'Questões aprovadas pela coordenação, prontas para usar nas provas.'],
    minhas: ['Minhas questões', 'As questões que você enviou e a situação de cada uma.'],
    todas: ['Todas as questões', 'Todas as questões da escola, em qualquer situação.'],
  }[escopo];

  // pílulas de situação (Minhas e Todas)
  const pilulas = escopo === 'banco' ? [] : [
    ['', 'Todas'],
    ['devolvida', escopo === 'minhas' ? 'Precisam de ajuste' : 'Devolvidas'],
    ['em_revisao', escopo === 'minhas' ? 'Com a coordenação' : 'Esperando revisão'],
    ['aprovada', 'Aprovadas'],
    ['rascunho', 'Rascunho'],
  ];

  el.innerHTML = `
    <div class="cabecalho-pagina">
      <div><h1>${cabecalho[0]}</h1><p>${cabecalho[1]}</p></div>
      <div class="acoes">
        ${criaQuestoes ? `<a class="btn ${escopo === 'minhas' ? 'btn-caneta btn-grande' : ''} ${escopo === 'banco' && montando() ? 'oculto' : ''}" id="enviar-questoes" href="#/questoes/importar">${icone('documento')} Enviar questões</a>
          ${escopo === 'minhas' ? `<details class="menu-mais"><summary class="btn">Mais</summary><div>
            <a class="btn" href="#/questoes/nova">${icone('lapis')} Escrever uma questão</a>
          </div></details>` : ''}` : ''}
      </div>
    </div>
    ${revisor ? `<div class="g-pilulas g-escopos" role="group" aria-label="Quais questões ver">
      <button type="button" data-escopo="banco" aria-pressed="${escopo === 'banco'}">Aprovadas</button>
      <button type="button" data-escopo="todas" aria-pressed="${escopo === 'todas'}">Todas</button>
      ${pode('questoes.criar') ? `<button type="button" data-escopo="minhas" aria-pressed="${escopo === 'minhas'}">Minhas</button>` : ''}</div>` : ''}
    <div id="ajustes"></div>
    <div class="card filtros-topo">
      <div class="filtros-linha">
        <label class="campo filtro-busca"><span class="sr">Buscar</span><input type="search" id="f-texto" placeholder="Buscar por uma palavra da questão" value="${esc(f.texto)}"></label>
        <label class="campo"><span class="sr">Disciplina</span><select id="f-disciplinaId"><option value="">Todas as disciplinas</option>
          ${disciplinasAtivas().map((d) => `<option value="${d.id}">${esc(d.nome)}</option>`).join('')}</select></label>
        <label class="campo"><span class="sr">Série / ano</span><select id="f-serie"><option value="">Todas as séries</option>
          ${estado.series.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
        <label class="campo"><span class="sr">Dificuldade</span><select id="f-dificuldade"><option value="">Qualquer dificuldade</option>
          ${Object.entries(DIFICULDADE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      </div>
      <details class="mais-opcoes" id="mais-filtros" ${['assuntoId', 'tipo', 'origem', 'autorId', 'bncc'].some((k) => f[k]) || !f.gabarito ? 'open' : ''}>
        <summary>Mais filtros</summary>
        <div class="grade mt">
          <label class="campo"><span>Assunto</span><select id="f-assuntoId"></select></label>
          <label class="campo"><span>Tipo de questão</span><select id="f-tipo"><option value="">Todos</option><option value="objetiva">Múltipla escolha</option><option value="discursiva">Resposta escrita (discursiva)</option></select></label>
          <label class="campo"><span>Habilidade BNCC</span><input type="search" id="f-bncc" list="lista-bncc" placeholder="Ex.: EF69AR04" value="${esc(f.bncc || '')}" autocomplete="off">
            <datalist id="lista-bncc">${[...new Set(todas.flatMap((q) => q.bncc || []))].sort().map((c) => `<option value="${c}">${esc(descricaoBncc(c).slice(0, 90))}</option>`).join('')}</datalist></label>
          <label class="campo"><span>De onde veio</span><select id="f-origem"><option value="">Todas</option>${ORIGENS.map((o) => `<option>${o}</option>`).join('')}</select></label>
          ${escopo !== 'minhas' && revisor ? `<label class="campo"><span>Quem escreveu</span><select id="f-autorId"><option value="">Todos</option>
            ${estado.usuarios.map((u) => `<option value="${u.id}">${esc(u.nome)}</option>`).join('')}</select></label>` : ''}
        </div>
        <div class="flex entre">
          <label class="check"><input type="checkbox" id="f-gabarito" ${f.gabarito ? 'checked' : ''}> Mostrar a resposta certa</label>
          <button type="button" class="btn btn-fantasma btn-sm" id="limpar">Limpar filtros</button>
        </div>
      </details>
    </div>
    ${pilulas.length ? '<div class="g-pilulas g-situacoes" id="situacoes" role="group" aria-label="Situação das questões"></div>' : ''}
    <div class="resultado-topo"><strong id="contagem" aria-live="polite"></strong>
      ${pode('provas.criar') ? '<button type="button" class="btn btn-sm oculto" id="add-todas">' + icone('mais') + ' Pôr todas desta página na prova</button>' : ''}</div>
    <div id="lista"></div>
    <div class="flex" style="justify-content:center"><button type="button" class="btn oculto" id="mais">Mostrar mais questões</button></div>
    <div id="barra"></div>`;

  // aplica valores salvos nos selects
  ['disciplinaId', 'serie', 'tipo', 'dificuldade', 'origem', 'autorId'].forEach((k) => {
    const s = $('#f-' + k, el);
    if (s) s.value = f[k];
  });
  if (!pilulas.some(([k]) => k === f.status)) f.status = '';
  const preencherAssuntos = () => {
    const sel = $('#f-assuntoId', el);
    const lista = f.disciplinaId ? assuntosDa(f.disciplinaId) : [];
    sel.innerHTML = `<option value="">${f.disciplinaId ? 'Todos' : 'Escolha a disciplina primeiro'}</option>` + lista.map((a) => `<option value="${a.id}">${esc(a.nome)}</option>`).join('');
    sel.disabled = !f.disciplinaId;
    if (!lista.some((a) => a.id === f.assuntoId)) f.assuntoId = '';
    sel.value = f.assuntoId;
  };
  preencherAssuntos();

  $$('[data-escopo]', el).forEach((b) => (b.onclick = () => ir('/banco' + (b.dataset.escopo === 'banco' ? '' : '?escopo=' + b.dataset.escopo))));

  // fecha o menu "Mais" ao clicar fora dele
  ligarFecharMenus();

  function filtradas({ semSituacao = false } = {}) {
    const termo = f.texto.trim().toLowerCase();
    // aceita o código completo (EF69AR04), só o começo (EF69AR = todas de Arte do 6º ao 9º)
    // ou vários códigos separados por espaço/vírgula (questões de qualquer um deles)
    const filtrosBncc = String(f.bncc || '').toUpperCase().split(/[\s,;]+/).filter(Boolean);
    return todas
      .filter((q) => {
        if (escopo === 'banco' && q.status !== 'aprovada') return false;
        if (escopo === 'minhas' && q.autorId !== estado.eu.id) return false;
        if (f.disciplinaId && q.disciplinaId !== f.disciplinaId) return false;
        if (f.assuntoId && q.assuntoId !== f.assuntoId) return false;
        if (f.serie && q.serie !== f.serie) return false;
        if (f.tipo && q.tipo !== f.tipo) return false;
        if (f.dificuldade && String(q.dificuldade) !== f.dificuldade) return false;
        if (f.origem && q.origem !== f.origem) return false;
        if (filtrosBncc.length && !(q.bncc || []).some((c) => filtrosBncc.some((p) => c.startsWith(p)))) return false;
        if (!semSituacao && f.status && q.status !== f.status) return false;
        if (f.autorId && q.autorId !== f.autorId) return false;
        if (termo) {
          const alvo = (q.codigo + ' ' + textoPuro(q.enunciado) + ' ' + q.alternativas.map((a) => a.texto).join(' ')).toLowerCase();
          if (!alvo.includes(termo)) return false;
        }
        return true;
      })
      .sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
  }

  // ---------- ações de cada cartão: poucas e claras ----------
  function acoesDe(q) {
    const dono = q.autorId === estado.eu.id;
    const principais = [];
    const mais = [];
    // "Pôr na prova" só aparece quando há uma prova sendo montada
    if (pode('provas.criar') && montando() && (q.status === 'aprovada' || dono)) {
      const na = montagem.tem(q.id);
      principais.push(na
        ? `<button type="button" class="btn g-na-prova" data-acao="prova" aria-pressed="true" title="Clique para tirar da prova">${icone('check')} Está na prova</button>`
        : `<button type="button" class="btn btn-caneta" data-acao="prova" aria-pressed="false">${icone('mais')} Pôr na prova</button>`);
    }
    const devolvidaMinha = dono && q.status === 'devolvida';
    const podeEditar = (dono && q.status !== 'em_revisao') || pode('questoes.editar_todas');
    // devolvida: o principal é corrigir; mandar de novo sem mudar fica como segunda opção
    if (devolvidaMinha && podeEditar) principais.push(`<a class="btn btn-primario" href="#/questoes/${q.id}/editar">${icone('lapis')} Corrigir</a>`);
    if (dono && ['rascunho', 'devolvida'].includes(q.status)) principais.push(`<button type="button" class="btn ${devolvidaMinha ? '' : 'btn-primario'}" data-acao="enviar">${icone('avancar')} Mandar para a coordenação</button>`);
    if (pode('questoes.revisar') && q.status === 'em_revisao') principais.push(`<a class="btn btn-primario" href="#/revisao">${icone('checkCirculo')} Revisar</a>`);
    if (podeEditar && !devolvidaMinha) principais.push(`<a class="btn" href="#/questoes/${q.id}/editar">${icone('lapis')} Editar</a>`);
    if ((dono && q.status !== 'aprovada') || pode('questoes.excluir_todas')) mais.push(`<button type="button" class="btn btn-perigo" data-acao="excluir">Excluir questão</button>`);
    if (revisor) mais.push(`<button type="button" class="btn" data-acao="historico">Ver histórico</button>`);
    if (mais.length) principais.push(`<details class="menu-mais"><summary class="btn">Mais</summary><div>${mais.join('')}</div></details>`);
    return principais.join('');
  }

  // cartão limpo: matéria e série em cima, a questão, a resposta certa (se ligada) e as ações
  function cartao(q) {
    const dono = q.autorId === estado.eu.id;
    const bncc = q.bncc || [];
    const meta = [
      `<span>${esc(nomeDisciplina(q.disciplinaId))}</span>`,
      q.serie ? `<span>${esc(q.serie)}</span>` : '',
      DIFICULDADE[q.dificuldade] ? `<span>${DIFICULDADE[q.dificuldade]}</span>` : '',
      q.tipo === 'discursiva' ? '<span>Resposta escrita</span>' : '',
      montando() && numValor(q.valor) != null ? `<span>${rotuloPontos(q.valor)}</span>` : '',
    ].filter(Boolean).join('<span class="g-sep" aria-hidden="true">·</span>');
    const certa = q.alternativas.findIndex((a) => a.correta);
    const alternativas = q.tipo !== 'objetiva' ? ''
      : q.alternativasNoEnunciado
        ? `<div class="gabarito-box"><span class="rotulo">Resposta certa:</span> <strong>${LETRAS[certa] || '?'}</strong> <small>(as alternativas estão no texto da questão)</small></div>`
        : `<ol class="alternativas">${q.alternativas.map((a, i) => `<li class="${a.correta ? 'correta' : ''}"><span class="letra">${LETRAS[i]})</span><span>${esc(a.texto)}</span>${a.correta ? '<span class="g-certa">resposta certa</span>' : ''}</li>`).join('')}</ol>`;
    const resposta = q.tipo === 'discursiva'
      ? (textoPuro(q.respostaEsperada) ? `<div class="gabarito-box"><span class="rotulo">Resposta esperada:</span> <div class="conteudo-rico">${sanitizar(q.respostaEsperada)}</div></div>` : '')
      : q.resolucao ? `<div class="gabarito-box"><span class="rotulo">Explicação:</span> ${esc(q.resolucao)}</div>` : '';
    const pedido = q.status === 'devolvida' ? pedidoDeAjuste(q) : null;
    return `
    <article class="questao g-cartao ${f.gabarito ? '' : 'ocultar-gabarito'} ${montagem.tem(q.id) ? 'selecionada' : ''}" data-id="${q.id}">
      <div class="g-cartao-topo">
        <div class="g-meta">${meta}</div>
        ${escopo !== 'banco' ? `<span class="status st-${q.status}">${situacao[q.status] || q.status}</span>` : ''}
      </div>
      <div class="enunciado conteudo-rico">${sanitizar(q.enunciado)}</div>
      ${alternativas}
      ${resposta}
      ${pedido ? `<div class="comentario-revisao"><span class="rotulo">A coordenação pediu:</span> ${esc(pedido.comentario)} <small>— ${esc(pedido.usuarioNome)}</small></div>` : ''}
      ${bncc.length ? `<div class="g-bncc">${bncc.map((c) => `<span class="etiqueta etiqueta-bncc" title="BNCC ${c}: ${esc(descricaoBncc(c))}">${c}</span>`).join(' ')}</div>` : ''}
      <div class="rodape-q g-rodape">
        <small>${dono ? '' : 'Escrita por ' + esc(nomeUsuario(q.autorId))}</small>
        <div class="acoes">${acoesDe(q)}</div>
      </div>
    </article>`;
  }

  // ---------- "Precisam de ajuste" (só em Minhas questões) ----------
  function desenharAjustes() {
    const alvo = $('#ajustes', el);
    if (escopo !== 'minhas' || f.status === 'devolvida') return (alvo.innerHTML = '');
    const devolvidas = todas.filter((q) => q.autorId === estado.eu.id && q.status === 'devolvida')
      .sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    if (!devolvidas.length) return (alvo.innerHTML = '');
    const mostrar = devolvidas.slice(0, 3);
    alvo.innerHTML = `
      <section class="card g-ajustes" aria-labelledby="titulo-ajustes">
        <h2 id="titulo-ajustes">${icone('aviso', { tamanho: 22 })} ${devolvidas.length === 1 ? '1 questão precisa de ajuste' : devolvidas.length + ' questões precisam de ajuste'}</h2>
        <p>A coordenação devolveu ${devolvidas.length === 1 ? 'esta questão' : 'estas questões'}. Leia o pedido e clique em "Corrigir".</p>
        <ul class="g-ajustes-lista">${mostrar.map((q) => {
          const p = pedidoDeAjuste(q);
          return `<li>
            <div class="g-ajuste-txt">
              <strong>${esc(resumo(q))}</strong>
              <small>${esc(nomeDisciplina(q.disciplinaId))}${q.serie ? ' · ' + esc(q.serie) : ''}</small>
              ${p ? `<div class="g-pedido"><span class="rotulo">Pedido da coordenação:</span> ${esc(p.comentario)}</div>` : ''}
            </div>
            <a class="btn btn-caneta" href="#/questoes/${q.id}/editar">${icone('lapis')} Corrigir</a>
          </li>`;
        }).join('')}</ul>
        ${devolvidas.length > mostrar.length ? `<button type="button" class="btn btn-sm mt" id="ver-ajustes">Ver as ${devolvidas.length} questões que precisam de ajuste</button>` : ''}
      </section>`;
    const ver = $('#ver-ajustes', alvo);
    if (ver) ver.onclick = () => { f.status = 'devolvida'; pagina = 1; desenhar(); };
  }

  function desenharSituacoes() {
    const caixa = $('#situacoes', el);
    if (!caixa) return;
    const base = filtradas({ semSituacao: true });
    caixa.innerHTML = pilulas.map(([k, rot]) => {
      const n = k ? base.filter((q) => q.status === k).length : base.length;
      return `<button type="button" data-situacao="${k}" aria-pressed="${f.status === k}" class="${k === 'devolvida' && n ? 'g-alerta' : ''}">${rot} <span class="g-num">${n}</span></button>`;
    }).join('');
  }

  function desenhar() {
    const lista = filtradas();
    const visiveis = lista.slice(0, pagina * POR_PAGINA);
    desenharAjustes();
    desenharSituacoes();
    $('#contagem', el).textContent = lista.length === 1 ? '1 questão' : `${lista.length} questões`;
    const addTodas = $('#add-todas', el);
    if (addTodas) addTodas.classList.toggle('oculto', !montando() || !visiveis.length);
    const enviarQ = $('#enviar-questoes', el);
    if (enviarQ && escopo === 'banco') enviarQ.classList.toggle('oculto', montando());
    const filtrando = ['texto', 'disciplinaId', 'assuntoId', 'serie', 'tipo', 'dificuldade', 'origem', 'autorId', 'bncc', 'status'].some((k) => f[k]);
    $('#lista', el).innerHTML = visiveis.length
      ? visiveis.map(cartao).join('')
      : escopo === 'minhas' && !filtrando
        ? `<div class="vazio"><strong>Você ainda não tem questões</strong>Mande um arquivo do Word com as suas questões. O sistema separa cada uma para você conferir.
            ${criaQuestoes ? `<p class="mt"><a class="btn btn-caneta btn-grande" href="#/questoes/importar">${icone('documento')} Enviar questões</a></p>` : ''}</div>`
        : `<div class="vazio"><strong>Nenhuma questão encontrada</strong>Tente buscar outra palavra ou limpar os filtros.
            <p class="mt"><button type="button" class="btn" data-limpar>Limpar filtros</button></p></div>`;
    $('#mais', el).classList.toggle('oculto', visiveis.length >= lista.length);
    desenharBarra();
  }

  // ---------- barra "prova em montagem" ----------
  function desenharBarra() {
    const m = montagem.ler();
    const barra = $('#barra', el);
    if (!barra) return;
    if (!pode('provas.criar') || !montando()) return (barra.innerHTML = '');
    const n = m.itens.length;
    barra.innerHTML = `
      <div class="barra-montagem g-barra" role="region" aria-label="Prova em montagem">
        <span class="g-barra-txt">
          <strong>${m.provaId ? 'Você está mudando uma prova' : 'Você está montando uma prova'}${m.dados && m.dados.titulo ? `: <em>${esc(m.dados.titulo)}</em>` : ''}</strong>
          <span>${n ? `<span class="qtd">${n}</span> ${n === 1 ? 'questão escolhida' : 'questões escolhidas'}` : 'Clique em "Pôr na prova" nas questões que quiser.'}</span>
        </span>
        <span class="g-barra-acoes">
          <button type="button" class="btn btn-sm btn-fantasma" id="limpar-montagem">${n ? 'Esvaziar' : 'Parar de montar'}</button>
          <a class="btn btn-caneta" href="#/provas/montar">Abrir a prova ${icone('avancar')}</a>
        </span>
      </div>`;
    $('#limpar-montagem', el).onclick = async () => {
      if (n && !(await confirmar('Esvaziar a prova', 'Tirar todas as questões da prova que você está montando? (Provas já salvas não mudam.)', 'Esvaziar', 'btn-caneta'))) return;
      montagem.limpar();
      desenhar();
    };
  }

  // ---------- eventos dos filtros ----------
  const aoMudar = () => { pagina = 1; desenhar(); };
  const limparFiltros = () => {
    Object.assign(f, { texto: '', disciplinaId: '', assuntoId: '', serie: '', tipo: '', dificuldade: '', origem: '', status: '', autorId: '', bncc: '' });
    telaBanco(el, { query });
  };
  let timer;
  $('#f-texto', el).oninput = (e) => { f.texto = e.target.value; clearTimeout(timer); timer = setTimeout(aoMudar, 200); };
  $('#f-bncc', el).oninput = (e) => { f.bncc = e.target.value; clearTimeout(timer); timer = setTimeout(aoMudar, 200); };
  ['disciplinaId', 'assuntoId', 'serie', 'tipo', 'dificuldade', 'origem', 'autorId'].forEach((k) => {
    const s = $('#f-' + k, el);
    if (!s) return;
    s.onchange = () => {
      f[k] = s.value;
      if (k === 'disciplinaId') preencherAssuntos();
      aoMudar();
    };
  });
  const situacoes = $('#situacoes', el);
  if (situacoes) situacoes.onclick = (e) => {
    const b = e.target.closest('[data-situacao]');
    if (!b) return;
    f.status = b.dataset.situacao;
    aoMudar();
  };
  $('#f-gabarito', el).onchange = (e) => { f.gabarito = e.target.checked; desenhar(); };
  $('#limpar', el).onclick = limparFiltros;
  $('#mais', el).onclick = () => { pagina++; desenhar(); };
  const addTodas = $('#add-todas', el);
  if (addTodas) addTodas.onclick = () => {
    const m = montagem.ler();
    let n = 0;
    filtradas().slice(0, pagina * POR_PAGINA).filter((q) => q.status === 'aprovada' || q.autorId === estado.eu.id).forEach((q) => {
      if (!m.itens.some((i) => i.questaoId === q.id)) { m.itens.push({ questaoId: q.id, valor: fmtValor(q.valor) }); n++; }
    });
    m.alterada = true;
    montagem.salvar(m);
    toast(n ? (n === 1 ? '1 questão foi para a prova.' : `${n} questões foram para a prova.`) : 'Todas já estavam na prova.', 'ok');
    desenhar();
  };

  // ---------- ações dos cartões ----------
  $('#lista', el).addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-limpar]')) return limparFiltros();
    const b = ev.target.closest('[data-acao]');
    if (!b) return;
    const id = b.closest('.questao').dataset.id;
    const q = todas.find((x) => x.id === id);
    const menu = b.closest('details.menu-mais');
    if (menu) menu.open = false;
    try {
      if (b.dataset.acao === 'prova') {
        const entrou = montagem.alternar(id, q.valor);
        toast(entrou ? 'A questão foi para a prova.' : 'A questão saiu da prova.', entrou ? 'ok' : '');
        desenhar();
      } else if (b.dataset.acao === 'enviar') {
        const nova = await api.post(`/questoes/${id}/enviar`);
        Object.assign(q, nova);
        toast('Pronto! A questão foi para a coordenação. Se precisar de ajuste, ela volta para você.', 'ok');
        desenhar();
      } else if (b.dataset.acao === 'excluir') {
        if (!(await confirmar('Excluir questão', `Excluir esta questão?<br><em>${esc(resumo(q, 120))}</em><br>Isso não pode ser desfeito.`, 'Excluir', 'btn-caneta'))) return;
        await api.del('/questoes/' + id);
        todas = todas.filter((x) => x.id !== id);
        if (montagem.tem(id)) montagem.alternar(id);
        toast('Questão excluída.');
        desenhar();
      } else if (b.dataset.acao === 'historico') {
        mostrarHistorico(q);
      }
    } catch (e) {
      erro(e);
    }
  });

  // um só ouvinte por vez: o da tela do banco desenhada por último
  if (ouvirMontagem) window.removeEventListener('montagem-mudou', ouvirMontagem);
  ouvirMontagem = function ouvir() {
    if (!$('#barra', el)) { window.removeEventListener('montagem-mudou', ouvir); ouvirMontagem = null; return; }
    desenharBarra();
  };
  window.addEventListener('montagem-mudou', ouvirMontagem);

  desenhar();
}

export function mostrarHistorico(obj) {
  modal({
    titulo: 'Histórico — ' + (obj.codigo || obj.titulo),
    corpo: `<ul class="historico">${(obj.historico || []).slice().reverse().map((h) => `
      <li><div><strong>${esc(h.usuarioNome)}</strong> ${esc(h.acao)}</div>
      ${h.comentario ? `<div class="coment">“${esc(h.comentario)}”</div>` : ''}
      <div class="quando">${dataHoraBR(h.data)}</div></li>`).join('') || '<li>Sem registros.</li>'}</ul>`,
    botoes: [{ texto: 'Fechar' }],
    largura: 520,
  });
}
