// Provas: lista e detalhe com fluxo de aprovação. (A montagem fica em prova-montar.js)
import { api } from '../api.js';
import { esc, $, $$, toast, erro, confirmar, pedirTexto, dataBR } from '../ui.js';
import {
  estado, pode, podeGerarProva, nomeDisciplina, nomeUsuario, montagem, cartaoQuestao, DIFICULDADE_PROVA,
  fmtValor, rotuloPontos, somaValores, RECURSOS_ADAPTACAO,
} from '../estado.js';
import { ir } from '../nav.js';
import { icone } from '../icones.js';
import { mostrarHistorico } from './banco.js';

// ---------------------------------------------------------------------------
// Textos compartilhados (também usados na revisão e na impressão)
// ---------------------------------------------------------------------------
const listaTurmas = (t) => String(t || '').split(/\s*,\s*|\s+e\s+/).filter(Boolean);
const juntarE = (xs) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' e ' + xs[xs.length - 1]);

// "Matemática · 7º ano EF, turmas A e B"
export function paraQuem(p) {
  const ts = listaTurmas(p.turma);
  const turma = ts.length ? (ts.length > 1 ? 'turmas ' : 'turma ') + juntarE(ts) : '';
  return [nomeDisciplina(p.disciplinaId), [p.serie, turma].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
}

// data de aplicação em frase: "hoje", "amanhã", "em 3 dias", "há 2 dias"
export function quandoAplica(data) {
  if (!data) return '';
  const alvo = new Date(data + 'T12:00');
  const hoje = new Date();
  hoje.setHours(12, 0, 0, 0);
  const dias = Math.round((alvo - hoje) / 864e5);
  if (dias === 0) return 'hoje';
  if (dias === 1) return 'amanhã';
  if (dias === -1) return 'ontem';
  return dias > 0 ? `em ${dias} dias` : `há ${-dias} dias`;
}

// situação da prova em frase, do ponto de vista de quem está vendo
export function situacao(p) {
  const autor = p.autorId === estado.eu.id;
  const revisor = pode('provas.revisar');
  const frases = {
    rascunho: autor ? 'Rascunho — só você vê' : 'Rascunho do professor',
    em_revisao: revisor ? 'Esperando revisão' : 'Com a coordenação',
    devolvida: autor ? 'Precisa de ajuste' : 'Devolvida ao professor',
    aprovada: autor && pode('provas.gerar') ? 'Aprovada — pronta para gerar' : 'Aprovada',
    impressa: 'Gerada',
  };
  return frases[p.status] || p.status;
}
export const pilulaSituacao = (p) => `<span class="acp-sit sit-${p.status}">${esc(situacao(p))}</span>`;
// etiqueta das avaliações adaptadas (AEE / inclusão) — não repete quando o nome já diz "adaptada (AEE)"
export const etiquetaAdaptada = (p) => (p && p.adaptada && !/adaptada \(AEE\)/i.test(p.titulo || '') ? '<span class="etiqueta etiqueta-aee">Adaptada (AEE)</span>' : '');
// recursos marcados, em rótulos: "Letra ampliada, Com ledor"
export const recursosDa = (p) => ((p.adaptacao && p.adaptacao.recursos) || []).map((r) => RECURSOS_ADAPTACAO[r]).filter(Boolean);

// último comentário de quem devolveu/reabriu
function comentarioDevolucao(p) {
  return [...(p.historico || [])].reverse().find((h) => h.comentario && /devolveu|reabriu/.test(h.acao));
}
// recado que o professor mandou junto com a prova
export function recadoDoProfessor(p) {
  const h = [...(p.historico || [])].reverse().find((x) => x.acao.startsWith('enviou'));
  return h && h.comentario ? h : null;
}

// fecha os menus "Mais" ao clicar fora ou apertar Esc
let menusLigados = false;
export function ligarMenusMais() {
  if (menusLigados) return;
  menusLigados = true;
  document.addEventListener('click', (e) => {
    $$('details.menu-mais[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    $$('details.menu-mais[open]').forEach((d) => { d.open = false; d.querySelector('summary').focus(); });
  });
}

function telaSucesso(el, titulo, frase, botoes, verProva) {
  el.innerHTML = `
    <div class="card tela-sucesso" role="status">
      ${icone('checkCirculo', { tamanho: '56px' })}
      <h2>${titulo}</h2>
      <p>${frase}</p>
      <div class="flex">${botoes}</div>
    </div>`;
  const b = el.querySelector('.tela-sucesso .btn-caneta') || el.querySelector('.tela-sucesso .btn');
  if (b) b.focus();
  const ver = el.querySelector('[data-ver-prova]');
  if (ver && verProva) ver.onclick = verProva;
}

// ---------------------------------------------------------------------------
// Lista
// ---------------------------------------------------------------------------
let filtroStatus = '';
const ORDEM_FILTROS = ['devolvida', 'rascunho', 'em_revisao', 'aprovada', 'impressa'];

// o que precisa de atenção de quem está vendo vem primeiro
function prioridade(p) {
  const autor = p.autorId === estado.eu.id;
  if (autor && p.status === 'devolvida') return 0;
  if (pode('provas.revisar') && p.status === 'em_revisao') return 0;
  if (autor && pode('provas.gerar') && p.status === 'aprovada') return 0;
  if (autor && p.status === 'rascunho') return 1;
  return 2;
}

export async function telaProvas(el) {
  ligarMenusMais();
  const provas = (await api.get('/provas'))
    .sort((a, b) => prioridade(a) - prioridade(b) || b.atualizadoEm.localeCompare(a.atualizadoEm));
  // filtro: uma situação ou 'adaptada' (avaliações AEE)
  const passa = (p, s) => !s || (s === 'adaptada' ? !!p.adaptada : p.status === s);
  if (filtroStatus && !provas.some((p) => passa(p, filtroStatus))) filtroStatus = '';
  const contar = (s) => provas.filter((p) => passa(p, s)).length;
  const existentes = ORDEM_FILTROS.filter((s) => contar(s));
  const nAdaptadas = contar('adaptada');
  const escola = pode('provas.ver_todas');
  const podeCriar = pode('provas.criar') && estado.eu.perfil !== 'direcao';
  // rótulo do filtro = a mesma frase que aparece na prova
  const rotuloFiltro = (s) => situacao({ status: s, autorId: escola ? '' : estado.eu.id });

  const item = (p) => {
    const outro = p.autorId !== estado.eu.id;
    const quando = p.status === 'impressa' && p.impressaEm ? 'Gerada em ' + dataBR(p.impressaEm)
      : p.data ? `Aplicação ${dataBR(p.data + 'T12:00')} (${quandoAplica(p.data)})` : '';
    return `
      <li class="acp-item sit-borda-${p.status}">
        <a href="#/provas/${p.id}">
          <span class="acp-item-texto">
            <strong class="acp-item-titulo">${esc(p.titulo)}${p.adaptada ? ' ' + etiquetaAdaptada(p) : ''}</strong>
            <span class="acp-item-quem">${esc(paraQuem(p))}${outro ? ' · ' + esc(nomeUsuario(p.autorId)) : ''}</span>
            ${quando ? `<span class="acp-item-quando">${esc(quando)}</span>` : ''}
          </span>
          ${pilulaSituacao(p)}
          ${icone('avancar', { classe: 'acp-seta' })}
        </a>
      </li>`;
  };

  const desenhar = () => {
    const lista = provas.filter((p) => passa(p, filtroStatus));
    $('#lista', el).innerHTML = lista.length
      ? `<ul class="acp-lista lista-provas">${lista.map(item).join('')}</ul>`
      : `<div class="vazio"><strong>${escola ? 'Nenhuma prova ainda.' : 'Você ainda não fez nenhuma prova.'}</strong>
          ${podeCriar ? '<a class="btn btn-caneta btn-grande mt" href="#/provas/nova">' + icone('mais') + ' Gerar prova</a>' : ''}</div>`;
    $$('.acp-filtros button', el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === filtroStatus)));
  };

  el.innerHTML = `
    <div class="cabecalho-pagina">
      <div><h1>${escola ? 'Provas da escola' : 'Minhas provas'}</h1>
        ${provas.length ? `<p>Clique numa prova para ver o que fazer com ela.</p>` : ''}</div>
      <div class="acoes">${podeCriar && provas.length ? '<a class="btn btn-caneta btn-grande" href="#/provas/nova">' + icone('mais') + ' Gerar prova</a>' : ''}</div>
    </div>
    ${existentes.length > 1 || nAdaptadas ? `
      <div class="acp-filtros" role="group" aria-label="Mostrar provas por situação">
        <button type="button" data-s="">Todas (${contar('')})</button>
        ${existentes.length > 1 ? existentes.map((s) => `<button type="button" data-s="${s}">${esc(rotuloFiltro(s))} (${contar(s)})</button>`).join('') : ''}
        ${nAdaptadas ? `<button type="button" data-s="adaptada">Adaptadas (AEE) (${nAdaptadas})</button>` : ''}
      </div>` : ''}
    <div id="lista"></div>`;
  $$('.acp-filtros button', el).forEach((b) => (b.onclick = () => { filtroStatus = b.dataset.s; desenhar(); }));
  desenhar();
}

// ---------------------------------------------------------------------------
// Detalhe
// ---------------------------------------------------------------------------
export async function telaProvaDetalhe(el, { params }) {
  ligarMenusMais();
  const p = await api.get('/provas/' + params[0]);
  const eu = estado.eu.id;
  const autor = p.autorId === eu;
  const editavel = autor && ['rascunho', 'devolvida'].includes(p.status);
  const revisor = pode('provas.revisar');
  const aprovada = ['aprovada', 'impressa'].includes(p.status);
  // gerar a versão final: o professor (as próprias) ou a coordenação (qualquer uma), só depois de aprovada
  const podeGerar = podeGerarProva(p);
  const revisando = revisor && p.status === 'em_revisao';
  // questões ainda não aprovadas (a prova só pode ser aprovada depois delas)
  const pendentes = p.snapshot ? [] : p.questoes.filter((q) => q.status !== 'aprovada');

  // ---- todas as ações possíveis (mesmas regras de antes) ----
  const acoes = {
    enviar: editavel && `<button class="btn" data-a="enviar">${icone('avancar')} ${p.status === 'devolvida' ? 'Mandar de novo para a coordenação' : 'Mandar para a coordenação'}</button>`,
    editar: editavel && `<button class="btn" data-a="editar">${icone('lapis')} ${p.status === 'devolvida' ? 'Corrigir a prova' : 'Mudar a prova'}</button>`,
    retirar: autor && p.status === 'em_revisao' && `<button class="btn" data-a="retirar">${icone('voltar')} Pegar de volta para mudar</button>`,
    reabrir: revisor && aprovada && `<button class="btn" data-a="reabrir">${icone('cadeadoAberto')} Reabrir para o professor ajustar</button>`,
    imprimir: `<a class="btn" href="#/imprimir/${p.id}">${icone('impressora')} ${!podeGerar ? 'Ver como fica no papel'
      : autor ? (p.status === 'impressa' ? 'Gerar de novo' : 'Gerar avaliação') : 'Ver e baixar a avaliação'}</a>`,
    adaptar: pode('provas.criar') && !p.adaptada && `<button class="btn" data-a="adaptar">${icone('documento')} Criar versão adaptada (AEE)</button>`,
    duplicar: pode('provas.criar') && `<button class="btn" data-a="duplicar">${icone('camadas')} Fazer uma cópia</button>`,
    historico: `<button class="btn" data-a="historico">${icone('lista')} Ver histórico</button>`,
    excluir: ((autor && editavel) || pode('config.gerenciar')) && `<button class="btn btn-perigo" data-a="excluir">${icone('fechar')} Excluir prova</button>`,
  };

  // ---- a situação em frase, o que fazer agora e a ação principal ----
  let titulo = situacao(p);
  let texto = '';
  let principal = '';
  let usada = '';
  const grande = (html) => html.replace('class="btn"', 'class="btn btn-caneta btn-grande"');
  const devolucao = comentarioDevolucao(p);
  const recado = recadoDoProfessor(p);

  if (revisando) {
    titulo = 'Esperando sua revisão';
    if (pendentes.length) {
      texto = `Esta prova tem ${pendentes.length === 1 ? '1 questão nova que ainda não foi aprovada' : pendentes.length + ' questões novas que ainda não foram aprovadas'}. Aprove ${pendentes.length === 1 ? 'essa questão' : 'essas questões'} primeiro; depois volte aqui para aprovar a prova.`;
      principal = `<a class="btn btn-caneta btn-grande" href="#/revisao" id="acao-principal">${icone('checkCirculo')} Revisar as questões novas</a>`;
    } else {
      texto = 'Leia as questões abaixo. No fim da página, aprove a prova ou devolva para o professor ajustar.';
      principal = `<button class="btn btn-caneta btn-grande" data-a="ir-questoes" id="acao-principal">${icone('baixo')} Revisar agora</button>`;
    }
  } else if (editavel && p.status === 'rascunho') {
    texto = 'A prova ainda não foi para a coordenação. Confira as questões abaixo. Quando estiver tudo certo, mande para a coordenação aprovar.';
    usada = 'enviar';
  } else if (editavel && p.status === 'devolvida') {
    texto = 'A coordenação pediu um ajuste. Corrija a prova e depois mande de novo para a coordenação.';
    usada = 'editar';
  } else if (p.status === 'em_revisao') {
    texto = autor
      ? 'A coordenação vai ler a prova. Se estiver tudo certo, ela aprova e você gera a avaliação final. Se precisar mudar algo, a prova volta para você com um recado.'
      : 'A coordenação vai ler a prova. Depois de aprovada, o professor gera a avaliação final.';
  } else if (p.status === 'aprovada') {
    texto = podeGerar && autor ? 'A coordenação aprovou. Agora gere a avaliação: sai a prova dos alunos, o cartão-resposta e o gabarito, prontos para imprimir ou salvar em PDF.'
      : podeGerar ? 'A coordenação aprovou. O professor gera a versão final. Você também pode ver e baixar a avaliação.'
        : 'A coordenação aprovou. O professor gera a versão final para aplicar.';
    if (podeGerar) usada = 'imprimir';
  } else if (p.status === 'impressa') {
    texto = (p.impressaEm ? `Avaliação gerada em ${dataBR(p.impressaEm)}.` : 'A avaliação já foi gerada.')
      + (podeGerar ? (autor ? ' Se precisar de mais folhas, gere de novo.' : ' Você pode ver e baixar de novo.') : '');
    if (podeGerar) usada = 'imprimir';
  } else if (p.status === 'rascunho') {
    texto = 'O professor ainda não mandou esta prova para a coordenação.';
  } else if (p.status === 'devolvida') {
    texto = 'A prova voltou para o professor ajustar.';
  }
  if (!principal) {
    if (!usada) usada = 'imprimir';
    principal = grande(acoes[usada]).replace(/^<(a|button) /, '<$1 id="acao-principal" ');
  }
  const mais = Object.entries(acoes).filter(([k, v]) => v && k !== usada).map(([, v]) => v);

  const caixaComentario = devolucao && p.status === 'devolvida' ? `
    <div class="acp-recado acp-recado-ajuste">
      <span class="acp-recado-rotulo">${autor ? 'A coordenação pediu' : 'Pedido da coordenação'} — ${esc(devolucao.usuarioNome)}:</span>
      <p>“${esc(devolucao.comentario)}”</p>
    </div>` : '';
  const caixaRecado = revisando && recado ? `
    <div class="acp-recado">
      <span class="acp-recado-rotulo">Recado do professor:</span>
      <p>“${esc(recado.comentario)}”</p>
    </div>` : '';

  const valores = Object.fromEntries(p.itens.map((it) => [it.questaoId, it.valor]));
  const soma = somaValores(p.itens);
  const info = [
    ['Professor(a)', nomeUsuario(p.autorId)], ['Disciplina', nomeDisciplina(p.disciplinaId)], ['Série', p.serie], ['Turma', p.turma],
    ['Tipo', p.tipo], ['Etapa', p.bimestre], ['Data da aplicação', p.data ? dataBR(p.data + 'T12:00') : ''],
    ['Dificuldade', DIFICULDADE_PROVA[p.dificuldade] || ''], ['Como foi montada', p.modo === 'auto' ? 'O sistema sorteou as questões' : 'O professor escolheu as questões'],
    ['Valor total', p.valorTotal ? p.valorTotal + ' pontos' : ''], ['Soma dos valores das questões', soma ? fmtValor(soma) + ' pontos' : ''],
    ['Cópias', p.copias || ''], ['Versões', p.opcoes.versoes > 1 ? `${p.opcoes.versoes} (${'ABCD'.slice(0, p.opcoes.versoes).split('').join(', ')})` : 'Uma só'],
    ['Número', `${p.tipo} nº ${p.numero}`],
  ].filter(([, v]) => v);
  const recursos = recursosDa(p);
  const caixaAdaptada = p.adaptada ? `
    <section class="card acp-adaptada" aria-labelledby="titulo-aee">
      <h2 id="titulo-aee">${icone('usuarios')} Avaliação adaptada (AEE / inclusão)</h2>
      <dl class="acp-dados">
        ${p.adaptacao && p.adaptacao.publico ? `<div><dt>Para quem</dt><dd>${esc(p.adaptacao.publico)}</dd></div>` : ''}
        <div><dt>Recursos</dt><dd>${recursos.length ? esc(recursos.join(', ')) : 'Nenhum recurso marcado'}</dd></div>
      </dl>
      ${p.adaptacao && p.adaptacao.observacoes ? `<p class="acp-instrucoes"><strong>Observações:</strong> ${esc(p.adaptacao.observacoes)}</p>` : ''}
      ${p.origemId ? `<p class="suave"><a href="#/provas/${esc(p.origemId)}">${icone('voltar')} Ver a prova original</a></p>` : ''}
    </section>` : '';
  const sub = [paraQuem(p), p.data ? `aplicação ${dataBR(p.data + 'T12:00')} (${quandoAplica(p.data)})` : ''].filter(Boolean).join(' · ');

  el.innerHTML = `
    <div class="acp-detalhe">
      <a class="acp-voltar" href="#/provas">${icone('voltar')} ${pode('provas.ver_todas') ? 'Provas da escola' : 'Minhas provas'}</a>
      <div class="cabecalho-pagina acp-topo">
        <div><h1>${esc(p.titulo)}</h1>${etiquetaAdaptada(p) ? `<p class="acp-topo-aee">${etiquetaAdaptada(p)}</p>` : ''}<p>${esc(sub)}${autor ? '' : ' · ' + esc(nomeUsuario(p.autorId))}</p></div>
      </div>

      <section class="acp-situacao sit-caixa-${p.status}" aria-labelledby="sit-titulo">
        <h2 id="sit-titulo">${esc(titulo)}</h2>
        <p class="acp-sit-texto">${esc(texto)}</p>
        ${caixaComentario}${caixaRecado}
        ${aprovada ? `<p class="acp-sit-nota">${icone('cadeado')} Mudanças no banco de questões não alteram esta prova.</p>` : ''}
        <div class="acp-sit-acoes">
          ${principal}
          ${mais.length ? `<details class="menu-mais" id="mais-prova"><summary class="btn btn-grande">Mais ${icone('baixo')}</summary><div>${mais.join('')}</div></details>` : ''}
        </div>
      </section>
      ${caixaAdaptada}

      <details class="mais-opcoes card acp-detalhes" id="detalhes-prova">
        <summary>Detalhes da prova <small>data, valor, cópias, instruções</small></summary>
        <dl class="acp-dados">${info.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        ${p.instrucoes ? `<p class="acp-instrucoes"><strong>Instruções para os alunos:</strong> ${esc(p.instrucoes)}</p>` : ''}
      </details>

      <h2 class="acp-h2" id="titulo-questoes" tabindex="-1">Questões (${p.questoes.length})${p.valorTotal ? ` <small>· vale ${esc(p.valorTotal)} pontos</small>` : ''}</h2>
      <div id="questoes">${p.questoes.map((q, i) => cartaoQuestao(q, {
        numero: i + 1, mostrarStatus: !p.snapshot && q.status !== 'aprovada', // questão ainda não aprovada fica visível ao revisor
        acoes: rotuloPontos(valores[q.id]) ? `<span class="etiqueta etiqueta-valor">Vale ${rotuloPontos(valores[q.id])}</span>` : '',
      })).join('') || '<div class="vazio"><strong>Esta prova ainda não tem questões.</strong></div>'}</div>

      ${revisando ? `
        <div class="barra-acao acp-decisao" id="decisao">
          <div><strong>Terminou de ler?</strong><br><small>${pendentes.length ? 'Aprove as questões novas antes de aprovar a prova.' : 'Aprove a prova ou devolva para o professor ajustar.'}</small></div>
          <div class="acoes">
            <button class="btn btn-grande" data-a="devolver" data-decisao="devolver">${icone('voltar')} Devolver para ajuste</button>
            <button class="btn btn-caneta btn-grande" data-a="aprovar" data-decisao="aprovar" ${pendentes.length ? 'disabled' : ''}>${icone('check')} Aprovar prova</button>
          </div>
        </div>` : ''}
    </div>`;

  el.querySelector('.acp-detalhe').addEventListener('click', acao);

  async function acao(e) {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const menu = b.closest('details.menu-mais');
    if (menu) menu.open = false;
    try {
      switch (b.dataset.a) {
        case 'ir-questoes': {
          const alvo = $('#titulo-questoes', el);
          alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
          alvo.focus({ preventScroll: true });
          return;
        }
        case 'editar': {
          const atual = montagem.ler();
          // já estava mudando esta mesma prova: continua de onde parou, sem apagar o que não foi salvo
          if (atual.provaId === p.id && atual.alterada) return ir('/provas/montar');
          if (atual.itens.length && atual.alterada && atual.provaId !== p.id) {
            if (!(await confirmar('Prova em montagem', `Você tem outra prova em montagem com ${atual.itens.length} questão(ões) não salva(s). Substituir pela edição desta prova?`, 'Substituir', 'btn-caneta'))) return;
          }
          const { titulo: t, tipo, disciplinaId, serie, turma, dificuldade, modo, auto, bimestre, data, valorTotal, valorTotalAuto, conteudo, instrucoes, copias, opcoes, adaptada, adaptacao, origemId } = p;
          montagem.salvar({ provaId: p.id, dados: { titulo: t, tipo, disciplinaId, serie, turma, dificuldade, modo, auto, bimestre, data, valorTotal, valorTotalAuto, conteudo, instrucoes, copias, opcoes, adaptada: !!adaptada, adaptacao: adaptacao || null, origemId: origemId || '' }, itens: p.itens.map((x) => ({ ...x, valor: fmtValor(x.valor) })), alterada: false });
          return ir('/provas/montar');
        }
        case 'enviar': {
          const comentario = await pedirTexto('Mandar para a coordenação', 'Recado para a coordenação (se quiser)', { textoOk: 'Mandar', classe: 'btn-caneta' });
          if (comentario === null) return;
          await api.post(`/provas/${p.id}/enviar`, { comentario });
          return telaSucesso(el, 'Prova enviada para a coordenação',
            'A coordenação vai ler a prova. Quando ela aprovar, você gera a avaliação final. Se precisar de ajuste, volta para você com um recado.',
            `<a class="btn btn-caneta btn-grande" href="#/provas">Ver minhas provas</a><button type="button" class="btn btn-grande" data-ver-prova>Ver esta prova</button>`, () => telaProvaDetalhe(el, { params }));
        }
        case 'retirar':
          if (!(await confirmar('Pegar a prova de volta', 'A prova sai da coordenação e volta a ser rascunho. Depois de mudar, mande de novo.', 'Pegar de volta', 'btn-caneta'))) return;
          await api.post(`/provas/${p.id}/reabrir`, {});
          toast('A prova voltou para você como rascunho.');
          break;
        case 'aprovar':
          if (!(await confirmar('Aprovar prova', 'Aprovar esta prova? Depois disso o professor pode gerar a avaliação final.', 'Aprovar', 'btn-caneta'))) return;
          await api.post(`/provas/${p.id}/revisar`, { decisao: 'aprovar' });
          return telaSucesso(el, 'Prova aprovada', 'O professor já pode gerar a avaliação final: a prova, o cartão-resposta e o gabarito.',
            `<a class="btn btn-caneta btn-grande" href="#/revisao">Revisar a próxima</a><button type="button" class="btn btn-grande" data-ver-prova>Ver esta prova</button>`, () => telaProvaDetalhe(el, { params }));
        case 'devolver': {
          const c = await pedirTexto('Devolver para ajuste', 'O que o professor precisa ajustar?', { obrigatorio: true, textoOk: 'Devolver', classe: 'btn-caneta' });
          if (!c) return;
          await api.post(`/provas/${p.id}/revisar`, { decisao: 'devolver', comentario: c });
          return telaSucesso(el, 'Prova devolvida ao professor', 'O professor vai ver o seu recado, ajustar a prova e mandar de novo.',
            `<a class="btn btn-caneta btn-grande" href="#/revisao">Revisar a próxima</a><button type="button" class="btn btn-grande" data-ver-prova>Ver esta prova</button>`, () => telaProvaDetalhe(el, { params }));
        }
        case 'reabrir': {
          const c = await pedirTexto('Reabrir prova', 'Por que reabrir? (o professor verá este recado)', { obrigatorio: true, textoOk: 'Reabrir', classe: 'btn-caneta' });
          if (!c) return;
          await api.post(`/provas/${p.id}/reabrir`, { comentario: c });
          toast('Prova reaberta e devolvida ao professor.');
          break;
        }
        case 'adaptar': {
          const nova = await api.post(`/provas/${p.id}/duplicar`, { adaptada: true });
          toast('Versão adaptada criada. Ela já vem com letra maior e mais espaço. Se quiser, troque questões por outras mais simples.', 'ok');
          return ir('/provas/' + nova.id);
        }
        case 'duplicar': {
          const nova = await api.post(`/provas/${p.id}/duplicar`);
          toast('Cópia criada. Ela é um rascunho seu.', 'ok');
          return ir('/provas/' + nova.id);
        }
        case 'historico':
          return mostrarHistorico(p);
        case 'excluir':
          if (!(await confirmar('Excluir prova', `Excluir <strong>${esc(p.titulo)}</strong>? Isso não pode ser desfeito.`, 'Excluir', 'btn-caneta'))) return;
          await api.del('/provas/' + p.id);
          toast('Prova excluída.');
          return ir('/provas');
      }
      telaProvaDetalhe(el, { params });
    } catch (er) {
      erro(er);
    }
  }
}
