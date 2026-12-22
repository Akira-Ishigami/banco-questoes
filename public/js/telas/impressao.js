// Gerar avaliação: prova do aluno (versões embaralhadas), cartão-resposta e gabarito; avaliações prontas (coordenação).
import { api } from '../api.js';
import { esc, $, $$, toast, erro, confirmar, sanitizar, textoPuro, rngComSemente, embaralhar, dataBR, LETRAS } from '../ui.js';
import { estado, pode, podeGerarProva, nomeDisciplina, nomeUsuario, nomeAssunto, fmtValor, rotuloPontos, somaValores, familiaDaProva } from '../estado.js';
import { icone } from '../icones.js';
import { paraQuem, quandoAplica, situacao, etiquetaAdaptada } from './provas.js';

// ---------------------------------------------------------------------------
// Geração das versões
// ---------------------------------------------------------------------------
function gerarVersoes(prova) {
  const valores = Object.fromEntries(prova.itens.map((it) => [it.questaoId, it.valor]));
  const n = prova.opcoes.versoes || 1;
  const versoes = [];
  for (let v = 0; v < n; v++) {
    const letra = n > 1 ? 'ABCD'[v] : '';
    const rng = rngComSemente(prova.id + ':' + v);
    let itens = prova.questoes.map((q) => ({ q, valor: valores[q.id] || '' }));
    if (v > 0) itens = embaralhar(itens, rng); // versão A mantém a ordem original
    itens = itens.map(({ q, valor }) => {
      let alts = q.alternativas.map((a, i) => ({ ...a, original: i }));
      if (v > 0 && prova.opcoes.embaralharAlternativas && q.tipo === 'objetiva' && !q.alternativasNoEnunciado) alts = embaralhar(alts, rng);
      return { q, valor, alts, correta: alts.findIndex((a) => a.correta) };
    });
    versoes.push({ letra, itens });
  }
  return versoes;
}

const pts = (v) => (rotuloPontos(v) ? `(${rotuloPontos(v)})` : '');
// valor total: o informado na prova ou, se vazio, a soma dos valores das questões
const valorTotalDe = (prova) => prova.valorTotal || fmtValor(somaValores(prova.itens) || null);

const listaTurmas = (turma) => String(turma || '').split(/\s*,\s*|\s+e\s+/).filter(Boolean);
// "6º A (  )  6º B (  ) ..." — quando a prova é para várias turmas, o aluno marca a dele
const serieCurta = (prova) => String(prova.serie || '').replace(/\s*(ano|série)\s*(EF|EM)?\s*$/i, '').trim();
const nomeTurma = (prova, t) => (serieCurta(prova) ? serieCurta(prova) + ' ' + t : t);
const marcarTurmas = (prova) => listaTurmas(prova.turma)
  .map((t) => `<span class="turma-marcar">${esc(nomeTurma(prova, t))} (&nbsp;&nbsp;&nbsp;)</span>`).join(' ');
// título sem repetir o tipo: "1ª Avaliação de Artes" em vez de "Prova — 1ª Avaliação de Artes"
// a folha não leva o "— adaptada (AEE)" do nome: o aluno não precisa ver rótulo (a marca fica só no gabarito do professor)
const tituloDaProva = (prova) => {
  const t = String(prova.titulo || '').replace(/\s*—\s*adaptada \(AEE\)\s*$/i, '');
  return /prova|avalia|simulado|lista|recupera|refor|atividade|trabalho/i.test(t) ? t : `${prova.tipo} — ${t}`;
};

// conteúdo: o informado na prova ou, se vazio, os assuntos das questões
const conteudoDa = (prova) => prova.conteudo
  || [...new Set(prova.questoes.map((q) => nomeAssunto(q.assuntoId)).filter(Boolean))].join('; ');
const instrucaoDa = (prova) => prova.instrucoes || (prova.questoes.some((q) => q.tipo === 'objetiva')
  ? 'Leia com atenção as questões antes de responder e marque a opção correta em cada questão:'
  : 'Leia com atenção as questões antes de responder.');

// Cabeçalho no modelo da escola: logo | linhas da instituição | logo, linha do programa e quadro de identificação.
// centro: [linha 1, linha 2] do quadro do meio (padrão: título da prova e bimestre); instrucao: última linha do quadro
function cabecalho(prova, versao, { centro, instrucao, conteudo = true } = {}) {
  const e = estado.escola;
  const logoDir = e.logo || (e.mostrarLogoPei !== false ? '/img/logo-pei.png' : '');
  const linhas = String(e.cabecalho || e.nome || '').split('\n').filter(Boolean);
  const [c1, c2] = centro || [tituloDaProva(prova), prova.bimestre];
  const varias = listaTurmas(prova.turma).length > 1;
  const turma = varias ? marcarTurmas(prova) : esc(prova.turma ? nomeTurma(prova, prova.turma) : prova.serie || '');
  return `
  <header class="cab-prova">
    <div class="cab-topo">
      <div class="cab-logo cab-logo-esq">${e.logoEsquerda ? `<img src="${esc(e.logoEsquerda)}" alt="">` : ''}</div>
      <div class="cab-escola">${linhas.map((l) => `<div>${esc(l)}</div>`).join('')}</div>
      <div class="cab-logo cab-logo-dir">${logoDir ? `<img src="${esc(logoDir)}" alt="">` : ''}</div>
    </div>
    ${e.programa ? `<div class="cab-programa">${esc(e.programa)}</div>` : ''}
    <table class="cab-campos">
      <tr><td colspan="3"><b>Disciplina:</b> ${esc(nomeDisciplina(prova.disciplinaId))}</td></tr>
      <tr><td colspan="3"><b>Professor(a):</b> ${esc(nomeUsuario(prova.autorId))}</td></tr>
      <tr><td colspan="3"><b>Aluno (A):</b></td></tr>
      <tr><td colspan="3"><b>TURMA:</b> ${turma}</td></tr>
      <tr class="cab-linha-meio">
        <td class="cab-data"><b>DATA:</b> ${prova.data ? dataBR(prova.data + 'T12:00') : '___/___/_____'}</td>
        <td class="cab-centro"><b>${esc(String(c1 || '').toUpperCase())}${c2 ? `<br>${esc(String(c2).toUpperCase())}` : ''}</b>${versao.letra ? `<span class="cab-versao">VERSÃO ${versao.letra}</span>` : ''}</td>
        <td class="cab-nota"><b>Valor:</b> ${esc(valorTotalDe(prova)) || '_____'} &nbsp; <b>NOTA:</b>_______</td>
      </tr>
      ${conteudo ? `<tr><td colspan="3">CONTEÚDO: ${esc(conteudoDa(prova))}</td></tr>` : ''}
      <tr><td colspan="3">${esc(instrucao || instrucaoDa(prova))}</td></tr>
    </table>
  </header>`;
}

function folhaProva(prova, versao) {
  return `
  <section class="folha">
    ${cabecalho(prova, versao)}
    <div class="corpo-prova ${prova.opcoes.colunas === 2 ? 'duas-colunas' : ''}">
      ${versao.itens.map((it, i) => `
        <div class="q-prova">
          <div class="q-enunciado"><span class="q-num">${i + 1}.</span> ${prova.opcoes.mostrarBncc !== false && (it.q.bncc || []).length ? `<span class="q-bncc">(${it.q.bncc.join(', ')})</span> ` : ''}${pts(it.valor) ? `<span class="q-valor">${pts(it.valor)}</span> ` : ''}<div class="conteudo-rico">${sanitizar(it.q.enunciado)}</div></div>
          ${it.q.tipo === 'objetiva' && it.q.alternativasNoEnunciado ? ''
            : it.q.tipo === 'objetiva'
            ? `<ol class="q-alts">${it.alts.map((a, j) => `<li><span>${LETRAS[j].toLowerCase()})</span> ${esc(a.texto)}</li>`).join('')}</ol>`
            : `<div class="q-linhas">${'<div></div>'.repeat(it.q.linhas || 5)}</div>`}
        </div>`).join('')}
    </div>
    ${estado.escola.rodape ? `<footer class="rodape-prova">${esc(estado.escola.rodape)}</footer>` : ''}
  </section>`;
}

// Cartão-resposta. gabarito = true: o mesmo cartão com a bolinha certa preenchida de preto (gabarito do professor)
function folhaCartao(prova, versao, gabarito = false) {
  const objetivas = versao.itens.map((it, i) => ({ ...it, n: i + 1 }));
  // no gabarito: resposta esperada e critérios de correção das discursivas (quando o professor escreveu)
  const rubricas = gabarito ? objetivas.filter((it) => it.q.tipo === 'discursiva' && textoPuro(it.q.respostaEsperada)) : [];
  const temRubrica = (it) => rubricas.includes(it);
  return `
  <section class="folha">
    ${cabecalho(prova, versao, {
      // a marca "adaptada" vai só no gabarito do professor (a folha do aluno não leva rótulo)
      centro: [gabarito ? 'Gabarito do professor' + (prova.adaptada ? ' — adaptada' : '') : 'Cartão-resposta', tituloDaProva(prova)],
      conteudo: false,
      instrucao: gabarito ? 'Gabarito do professor — não entregar ao aluno.' : 'Preencha completamente o círculo da alternativa escolhida, com caneta azul ou preta. Não rasure.',
    })}
    <div class="cartao">
      ${objetivas.map((it) => `
        <div class="cartao-linha"><span class="cartao-n">${String(it.n).padStart(2, '0')}</span>
          ${it.q.tipo === 'objetiva'
            ? it.alts.map((_, j) => (gabarito && j === it.correta
              ? `<span class="bolha cheia" aria-label="Resposta correta: ${LETRAS[j]}">${LETRAS[j]}</span>`
              : `<span class="bolha">${LETRAS[j]}</span>`)).join('')
            : `<em class="cartao-disc">${gabarito ? (temRubrica(it) ? 'discursiva — veja os critérios abaixo' : 'discursiva — correção pelo professor') : 'discursiva — responda na prova'}</em>`}
        </div>`).join('')}
    </div>
    ${rubricas.length ? `
    <div class="gab-rubricas">
      <h3>Resposta esperada e critérios de correção (rubrica)</h3>
      ${rubricas.map((it) => `<div class="gab-rubrica"><b>Questão ${it.n}${pts(it.valor) ? ' ' + pts(it.valor) : ''}:</b><div class="conteudo-rico">${sanitizar(it.q.respostaEsperada)}</div></div>`).join('')}
    </div>` : ''}
  </section>`;
}

// ---------------------------------------------------------------------------
// Tela de impressão
// ---------------------------------------------------------------------------
const juntarE = (xs) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' e ' + xs[xs.length - 1]);

let ouvintesCtrlP = null; // um só par de ouvintes de impressão, da tela aberta por último
export async function telaImpressao(el, { params }) {
  const prova = await api.get('/provas/' + params[0]);
  const aprovada = ['aprovada', 'impressa'].includes(prova.status);
  // quem registra a geração: a coordenação (qualquer avaliação aprovada) ou o professor autor (as próprias)
  const podeRegistrar = podeGerarProva(prova);
  const recursos = (prova.adaptada && prova.adaptacao && prova.adaptacao.recursos) || [];
  const versoes = gerarVersoes(prova);
  const temObjetivas = prova.questoes.some((q) => q.tipo === 'objetiva');
  const temBncc = prova.questoes.some((q) => (q.bncc || []).length);
  const opt = {
    versao: 'todas', cartaoJunto: !!prova.opcoes.cartaoResposta && temObjetivas, bncc: prova.opcoes.mostrarBncc !== false,
    colunas: prova.opcoes.colunas, fonte: prova.opcoes.fonte || 12, espacamento: recursos.includes('espacamento'),
  };
  const letras = versoes.length > 1 ? juntarE(versoes.map((v) => v.letra)) : '';
  // linha de apoio do botão "Imprimir prova": versões e cartão junto
  const subProva = () => [letras ? 'versões ' + letras : '', opt.cartaoJunto ? (letras ? '+ cartão-resposta' : 'com cartão-resposta') : ''].filter(Boolean).join(' ') || 'imprimir ou salvar em PDF';
  const radios = (nome, itens, atual) => `<div class="opcoes-botao">${itens.map(([v, r]) => `
    <label><input type="radio" name="${nome}" value="${v}" ${String(v) === String(atual) ? 'checked' : ''}><span>${r}</span></label>`).join('')}</div>`;

  el.innerHTML = `
    <div class="modo-impressao">
      <div class="barra-impressao acp-imp">
        <div class="acp-imp-linha">
          <a class="btn" href="#/provas/${prova.id}" aria-label="Voltar para a prova">${icone('voltar')}<span class="bi-txt"> Voltar</span></a>
          <div class="acp-imp-nome"><strong>${esc(prova.titulo)}${prova.adaptada ? ' ' + etiquetaAdaptada(prova) : ''}</strong><small>${esc(situacao(prova))}${prova.copias ? ` · ${prova.copias} cópias pedidas` : ''}</small></div>
        </div>
        <div class="acp-imp-botoes">
          <button type="button" class="btn btn-caneta btn-grande" id="imprimir" data-parte="prova">${icone('impressora')} ${aprovada ? 'Gerar/Imprimir prova' : 'Imprimir prévia da prova'}<small id="imp-sub">${subProva()}</small></button>
          ${temObjetivas ? `
          <button type="button" class="btn btn-grande" id="imprimir-gabarito" data-parte="gabarito">${icone('checkCirculo')} Imprimir gabarito do professor<small>cartão com as respostas certas</small></button>
          <button type="button" class="btn btn-grande" id="imprimir-cartao" data-parte="cartao">${icone('documento')} Imprimir cartão-resposta<small>só o cartão, para os alunos</small></button>` : ''}
        </div>
        <details class="acp-imp-opcoes" id="bi-opcoes">
          <summary>Mais opções</summary>
          <div class="acp-imp-campos">
            ${versoes.length > 1 ? `<fieldset><legend>Qual versão imprimir</legend>${radios('o-versao', [['todas', 'Todas'], ...versoes.map((v) => [v.letra, 'Só a ' + v.letra])], opt.versao)}</fieldset>` : ''}
            <fieldset><legend>Colunas da prova</legend>${radios('o-colunas', [[1, '1 coluna'], [2, '2 colunas']], opt.colunas)}</fieldset>
            <fieldset><legend>Tamanho da letra</legend>${radios('o-fonte', [11, 12, 13, 14, 16, 18].map((n) => [n, n + ' pt']), opt.fonte)}</fieldset>
            <div class="acp-imp-checks">
              ${prova.adaptada ? `<label class="check"><input type="checkbox" id="o-espaco" ${opt.espacamento ? 'checked' : ''}> Mais espaço entre as linhas e entre as questões</label>` : ''}
              ${temObjetivas ? `<label class="check"><input type="checkbox" id="o-cartao" ${opt.cartaoJunto ? 'checked' : ''}> Imprimir o cartão-resposta junto com a prova</label>` : ''}
              ${temBncc ? `<label class="check"><input type="checkbox" id="o-bncc" ${opt.bncc ? 'checked' : ''}> Mostrar os códigos BNCC nas questões</label>` : ''}
            </div>
          </div>
        </details>
      </div>
      ${!aprovada ? '<div class="aviso-previa">Prévia — esta prova ainda não foi aprovada pela coordenação.</div><div class="marca-dagua">PRÉVIA · NÃO APROVADA</div>' : ''}
      <div id="folhas"></div>
    </div>`;

  // partes: 'prova' (com o cartão se marcado), 'cartao', 'gabarito'. Sem partes = prévia de tudo, com rótulos.
  const desenhar = (parte) => {
    const vs = opt.versao === 'todas' ? versoes : versoes.filter((v) => v.letra === opt.versao);
    const prov = { ...prova, opcoes: { ...prova.opcoes, colunas: opt.colunas, mostrarBncc: opt.bncc } };
    const rotulo = (t) => (parte ? '' : `<h2 class="acp-imp-rotulo">${t}</h2>`);
    const partes = [];
    if (!parte || parte === 'prova') {
      partes.push(rotulo(opt.cartaoJunto ? 'Prova e cartão-resposta — o que os alunos recebem' : 'Prova — o que os alunos recebem'));
      vs.forEach((v) => {
        partes.push(folhaProva(prov, v));
        if (opt.cartaoJunto) partes.push(folhaCartao(prov, v));
      });
    }
    if (parte === 'cartao' || (!parte && temObjetivas && !opt.cartaoJunto)) {
      partes.push(rotulo('Cartão-resposta'));
      vs.forEach((v) => partes.push(folhaCartao(prov, v)));
    }
    if (parte === 'gabarito' || (!parte && temObjetivas)) {
      partes.push(rotulo('Gabarito do professor — não entregar ao aluno'));
      vs.forEach((v) => partes.push(folhaCartao(prov, v, true)));
    }
    const folhas = $('#folhas', el);
    folhas.style.setProperty('--fonte-prova', opt.fonte + 'pt');
    folhas.style.setProperty('--familia-prova', familiaDaProva());
    folhas.classList.toggle('folhas-espacadas', !!opt.espacamento);
    folhas.innerHTML = partes.join('');
  };

  const ligar = (nome, k, conv = (x) => x) => $$(`input[name="${nome}"]`, el).forEach((c) => {
    c.onchange = () => { opt[k] = conv(c.value); desenhar(); };
  });
  ligar('o-versao', 'versao');
  ligar('o-colunas', 'colunas', Number);
  ligar('o-fonte', 'fonte', Number);
  const cartao = $('#o-cartao', el);
  if (cartao) cartao.onchange = () => {
    opt.cartaoJunto = cartao.checked;
    $('#imp-sub', el).textContent = subProva();
    desenhar();
  };
  const bncc = $('#o-bncc', el);
  if (bncc) bncc.onchange = () => { opt.bncc = bncc.checked; desenhar(); };
  const espaco = $('#o-espaco', el);
  if (espaco) espaco.onchange = () => { opt.espacamento = espaco.checked; desenhar(); };

  // Ctrl+P (sem usar os botões): imprime só a prova dos alunos, nunca o gabarito junto
  let viaBotao = false;
  let ctrlP = false;
  if (ouvintesCtrlP) { window.removeEventListener('beforeprint', ouvintesCtrlP.antes); window.removeEventListener('afterprint', ouvintesCtrlP.depois); }
  ouvintesCtrlP = {
    antes: () => {
      if (!$('#folhas', el)) return;
      if (!viaBotao) { ctrlP = true; desenhar('prova'); }
    },
    depois: () => { if (ctrlP) { ctrlP = false; if ($('#folhas', el)) desenhar(); } },
  };
  window.addEventListener('beforeprint', ouvintesCtrlP.antes);
  window.addEventListener('afterprint', ouvintesCtrlP.depois);

  // cada botão imprime só a sua parte; depois a prévia completa volta
  $$('[data-parte]', el).forEach((b) => (b.onclick = () => {
    const parte = b.dataset.parte;
    viaBotao = true;
    desenhar(parte);
    const aposImprimir = async () => {
      window.removeEventListener('afterprint', aposImprimir);
      viaBotao = false;
      desenhar();
      // só a prova dos alunos conta como geração (o gabarito e o cartão avulso não);
      // pergunta só na primeira vez — a avaliação já gerada pode ser impressa de novo sem perguntas
      if (!podeRegistrar || parte !== 'prova' || prova.status !== 'aprovada') return;
      const ok = await confirmar('Avaliação gerada?', `Terminou de imprimir ou salvar o PDF? Isso marca a avaliação como <b>gerada</b>${prova.copias ? ` (${prova.copias} cópias pedidas)` : ''}.`, 'Sim, marcar como gerada', 'btn-caneta');
      if (!ok) return;
      try {
        const p = await api.post(`/provas/${prova.id}/imprimir`, { copias: prova.copias });
        prova.status = p.status;
        const sit = $('.acp-imp-nome small', el);
        if (sit) sit.textContent = situacao(prova) + (prova.copias ? ` · ${prova.copias} cópias pedidas` : '');
        toast('Avaliação gerada.', 'ok');
      } catch (e) { erro(e); }
    };
    window.addEventListener('afterprint', aposImprimir);
    window.print();
  }));

  desenhar();
}

// ---------------------------------------------------------------------------
// Avaliações prontas (coordenação): aprovadas, para ver e baixar; o professor gera as suas
// ---------------------------------------------------------------------------
export async function telaFilaImpressao(el) {
  const provas = await api.get('/provas');
  const fila = provas.filter((p) => p.status === 'aprovada').sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999'));
  const feitas = provas.filter((p) => p.status === 'impressa').sort((a, b) => (b.impressaEm || '').localeCompare(a.impressaEm || '')).slice(0, 15);
  const totalCopias = fila.reduce((s, p) => s + (Number(p.copias) || 0), 0);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  const cartao = (p) => {
    const dias = p.data ? Math.round((new Date(p.data + 'T12:00') - new Date(new Date().toDateString() + ' 12:00')) / 864e5) : null;
    const urgente = dias != null && dias <= 2;
    return `
      <article class="card acp-fila-item">
        <div class="acp-fila-data ${urgente ? 'urgente' : ''} ${dias == null ? 'sem-data' : ''}">
          <span>Aplicação</span>
          ${p.data ? `<strong>${dataBR(p.data + 'T12:00').slice(0, 5)}</strong><small>${esc(quandoAplica(p.data))}</small>` : '<strong>—</strong><small>sem data</small>'}
        </div>
        <div class="acp-fila-info">
          <h2><a href="#/provas/${p.id}">${esc(p.titulo)}</a>${p.adaptada ? ' ' + etiquetaAdaptada(p) : ''}</h2>
          <p>${esc(paraQuem(p))}</p>
          <p class="suave">Professor(a): ${esc(nomeUsuario(p.autorId))}</p>
          <p class="acp-fila-copias">${p.copias ? `<strong>${plural(Number(p.copias), 'cópia', 'cópias')}</strong>` : '<strong>Cópias não informadas</strong>'}${p.opcoes.versoes > 1 ? ` · ${p.opcoes.versoes} versões (${juntarE('ABCD'.slice(0, p.opcoes.versoes).split(''))})` : ''}</p>
        </div>
        <a class="btn btn-caneta btn-grande acp-fila-imprimir" href="#/imprimir/${p.id}">${icone('baixar')} Ver e baixar</a>
      </article>`;
  };

  el.innerHTML = `
    <div class="cabecalho-pagina"><div><h1>Avaliações prontas</h1>
      <p>${fila.length ? `${plural(fila.length, 'avaliação aprovada ainda não gerada', 'avaliações aprovadas ainda não geradas')}${totalCopias ? ` · ${plural(totalCopias, 'cópia', 'cópias')} no total` : ''}. A de data mais próxima está em cima. O professor gera a sua; aqui você pode ver e baixar qualquer uma.` : 'As avaliações aprovadas aparecem aqui.'}</p>
    </div></div>
    <div class="acp-fila">
      ${fila.length ? fila.map(cartao).join('') : `
        <div class="vazio"><strong>${icone('checkCirculo')} Nenhuma avaliação aprovada esperando.</strong>
          Quando uma avaliação for aprovada, ela aparece aqui até o professor gerar.
          ${pode('provas.ver_todas') ? '<div class="flex mt acp-centro"><a class="btn btn-grande" href="#/provas">Ver provas da escola</a></div>' : ''}</div>`}
    </div>
    ${feitas.length ? `
      <details class="mais-opcoes card acp-feitas">
        <summary>Já geradas (${feitas.length}) <small>para ver ou baixar de novo</small></summary>
        <ul class="acp-lista-feitas">${feitas.map((p) => `
          <li>
            <div><a href="#/provas/${p.id}">${esc(p.titulo)}</a>
              <small>${p.impressaEm ? 'Gerada em ' + dataBR(p.impressaEm) + ' · ' : ''}${esc(paraQuem(p))} · ${esc(nomeUsuario(p.autorId))}</small></div>
            <a class="btn" href="#/imprimir/${p.id}">${icone('baixar')} Ver e baixar</a>
          </li>`).join('')}</ul>
      </details>` : ''}`;
}
