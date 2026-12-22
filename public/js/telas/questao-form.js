// Escrever / corrigir uma questão (com a resposta certa).
// Uma coluna só: "Para quem é" -> "A questão" -> botão grande de salvar.
// Questão colada inteira é separada sozinha (enunciado + alternativas) e a turma é lembrada para a próxima.
import { api } from '../api.js';
import { esc, $, $$, toast, erro, editorHtml, ativarEditores, valorEditor, pedirTexto, LETRAS } from '../ui.js';
import { estado, pode, disciplinasAtivas, assuntosDa, DIFICULDADE, ORIGENS, cartaoQuestao, ultimoComentario, badge, fmtValor, nomeDisciplina } from '../estado.js';
import { montarCampoBncc, codigosNoTexto } from '../bncc.js';
import { separarUmaQuestao } from '../leitor-questoes.js';
import { icone } from '../icones.js';
import { ir, guarda } from '../nav.js';

// classificação lembrada entre um cadastro e outro (por usuário, neste computador)
const chaveLembrar = () => 'classificacao:' + estado.eu.id;
const lembrar = (dados) => { try { localStorage.setItem(chaveLembrar(), JSON.stringify(dados)); } catch { /* sem armazenamento */ } };
const lembrada = () => { try { return JSON.parse(localStorage.getItem(chaveLembrar()) || 'null'); } catch { return null; } };

export async function telaQuestaoForm(el, { params }) {
  const id = params[0];
  const q = id
    ? await api.get('/questoes/' + id)
    : {
      tipo: 'objetiva', dificuldade: '', origem: 'Autoral', fonte: '', serie: '', linhas: 5,
      disciplinaId: estado.eu.disciplinas[0] || '', assuntoId: '', enunciado: '', resolucao: '', respostaEsperada: '',
      alternativas: [0, 1, 2, 3].map(() => ({ texto: '', correta: false })),
    };
  const ehRevisor = pode('questoes.editar_todas');
  const dono = !id || q.autorId === estado.eu.id;
  if (id && !ehRevisor && !(dono && q.status !== 'em_revisao')) {
    el.innerHTML = `<div class="vazio"><strong>Esta questão não pode ser mudada agora</strong>Ela está com a coordenação para conferir.
      <p class="mt"><a class="btn" href="#/banco?escopo=minhas">Ver minhas questões</a></p></div>`;
    return;
  }

  // disciplinas do professor aparecem primeiro
  const minhas = new Set(estado.eu.disciplinas);
  const discs = disciplinasAtivas().sort((a, b) => (minhas.has(b.id) - minhas.has(a.id)) || a.nome.localeCompare(b.nome));
  const opcoesBotao = (nome, lista, rotulo) => `<div class="opcoes-botao cad-pilulas" role="radiogroup" aria-label="${rotulo}">${lista.map(([v, rot]) =>
    `<label><input type="radio" name="${nome}" value="${v}"><span>${rot}</span></label>`).join('')}</div>`;
  const temExtras = !!(q.assuntoId || q.valor != null && q.valor !== '' || (q.origem && q.origem !== 'Autoral') || q.fonte || q.resolucao
    || (q.bncc && q.bncc.length) || q.alternativasNoEnunciado);
  const podeEnviar = !id || ['rascunho', 'devolvida'].includes(q.status);

  // botões: um principal grande; o resto no "Mais"
  const principal = ehRevisor
    ? '<button type="submit" class="btn btn-caneta btn-grande" data-enviar="0">' + icone('check') + ' Salvar</button>'
    : '<button type="submit" class="btn btn-caneta btn-grande" data-enviar="1">' + icone('check') + ' Salvar e mandar para a coordenação</button>';
  const secundarios = [
    ehRevisor && podeEnviar ? '<button type="submit" class="btn" data-enviar="1">Salvar e mandar para revisão</button>' : '',
    !ehRevisor ? '<button type="submit" class="btn" data-enviar="0">Salvar como rascunho</button>' : '',
    !id ? `<button type="submit" class="btn" data-enviar="${ehRevisor ? 0 : 1}" data-outra="1">${icone('mais')} Salvar e escrever a próxima</button>` : '',
    `<a class="btn" href="#/banco?escopo=minhas">Cancelar</a>`,
  ].filter(Boolean).join('');

  el.innerHTML = `
    <div class="cad-form">
    <div class="cabecalho-pagina"><div>
      <h1>${id ? 'Corrigir questão' : 'Escrever questão'}</h1>
      ${id ? `<p>${badge(q.status)} ${ehRevisor && q.codigo ? `<small class="suave">${esc(q.codigo)}</small>` : ''}${q.status === 'aprovada' && !ehRevisor ? ' Ao salvar, ela volta para a coordenação conferir.' : ''}</p>` : ''}
    </div></div>
    ${id && q.status === 'devolvida' ? `<div class="cad-devolvida" role="note">
        <p class="cad-devolvida-tit">${icone('aviso', { tamanho: 22 })} A coordenação pediu para você corrigir esta questão</p>
        ${ultimoComentario(q) || '<p>Confira o enunciado e a resposta certa e mande de novo.</p>'}
      </div>` : ''}
    ${!id ? `<p class="cad-link-arquivo">Prefere mandar um arquivo do Word? <a href="#/questoes/importar">${icone('documento')} Enviar arquivo</a></p>` : ''}
    <form id="fq" class="cad-fq" autocomplete="off">
      <section class="card" aria-labelledby="fq-t1">
        <h2 id="fq-t1" class="cad-titulo">Para quem é</h2>
        <div class="grade">
          <label class="campo"><span>Disciplina</span><select name="disciplinaId">
            <option value="">Escolha a disciplina</option>
            ${minhas.size
    ? `<optgroup label="Suas disciplinas">${discs.filter((d) => minhas.has(d.id)).map((d) => `<option value="${d.id}">${esc(d.nome)}</option>`).join('')}</optgroup>
                 <optgroup label="Outras disciplinas">${discs.filter((d) => !minhas.has(d.id)).map((d) => `<option value="${d.id}">${esc(d.nome)}</option>`).join('')}</optgroup>`
    : discs.map((d) => `<option value="${d.id}">${esc(d.nome)}</option>`).join('')}</select></label>
          <label class="campo"><span>Série / ano</span><select name="serie"><option value="">Escolha a série</option>${estado.series.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
        </div>
        <div class="campo" id="fq-dificuldade" style="margin-bottom:0"><span>Dificuldade</span>${opcoesBotao('dificuldade', Object.entries(DIFICULDADE), 'Dificuldade')}</div>
      </section>

      <section class="card" aria-labelledby="fq-t2">
        <h2 id="fq-t2" class="cad-titulo">A questão</h2>
        <div class="campo">${opcoesBotao('tipo', [['objetiva', 'Múltipla escolha'], ['discursiva', 'Discursiva (o aluno escreve)']], 'Tipo de questão')}</div>
        <div class="campo"><span>Enunciado</span>
          ${editorHtml('ed-enunciado', q.enunciado, { placeholder: 'Escreva ou cole a questão. Se colar junto com as alternativas a) b) c), o sistema separa sozinho.' })}</div>
        <div id="aviso-separar"></div>
        <div id="bncc-detectado"></div>

        <div id="bloco-objetiva" class="cad-bloco">
          <p class="rotulo">Alternativas <small class="suave">— clique na letra da resposta certa. Ela fica verde.</small></p>
          <div id="alternativas" role="radiogroup" aria-label="Alternativas e resposta certa"></div>
          <button type="button" class="btn btn-sm" id="add-alt">${icone('mais')} Adicionar alternativa</button>
        </div>

        <div id="bloco-discursiva" class="cad-bloco">
          <label class="campo cad-linhas"><span>Linhas para o aluno responder</span><input type="number" name="linhas" min="0" max="40" value="${q.linhas || 5}"></label>
          <details class="mais-opcoes" ${q.respostaEsperada ? 'open' : ''}><summary>Resposta esperada e critérios de correção (rubrica) <small class="suave">opcional, não sai na prova do aluno</small></summary>
            <p class="suave mt">O que vale ponto: escreva a resposta certa e quanto vale cada parte. Isso sai no gabarito do professor.</p>
            <div class="mt">${editorHtml('ed-resposta', q.respostaEsperada, { placeholder: 'Ex.: cita duas causas (1 ponto cada); explica com as próprias palavras (1 ponto)…', pequeno: true })}</div></details>
        </div>
      </section>

      <details class="card mais-opcoes" id="fq-mais" ${temExtras ? 'open' : ''}>
        <summary>Mais opções <small class="suave">habilidade BNCC, assunto, valor, origem, resolução</small></summary>
        <div class="campo mt"><span>Habilidade BNCC</span><div id="campo-bncc"></div></div>
        <div class="grade">
          <label class="campo"><span>Assunto</span>
            <div class="flex" style="flex-wrap:nowrap"><select name="assuntoId"></select><button type="button" class="btn" id="novo-assunto" title="Criar um assunto novo" aria-label="Criar um assunto novo">${icone('mais')}</button></div></label>
          <label class="campo"><span>Valor (pontos)</span><input type="text" name="valor" inputmode="decimal" placeholder="Ex.: 0,5" value="${esc(fmtValor(q.valor))}" pattern="\\s*\\d{0,3}([.,]\\d{1,2})?\\s*" title="Use um número, como 0,5 ou 2"></label>
          <label class="campo"><span>Origem</span><select name="origem">${ORIGENS.map((o) => `<option>${o}</option>`).join('')}</select></label>
          <label class="campo"><span>Fonte / ano</span><input type="text" name="fonte" placeholder="Ex.: ENEM 2019, livro X p. 42" value="${esc(q.fonte)}"></label>
        </div>
        <label class="campo"><span>Resolução <small class="suave">como chegar à resposta</small></span><textarea name="resolucao" rows="3" placeholder="Explique como chegar à resposta.">${esc(q.resolucao)}</textarea></label>
        <label class="check" id="fq-so-letras"><input type="checkbox" name="alternativasNoEnunciado" ${q.alternativasNoEnunciado ? 'checked' : ''}>
          As alternativas estão numa imagem no enunciado (marcar só a letra certa)</label>
      </details>

      <details class="card mais-opcoes" id="fq-ver"><summary>Ver como fica</summary><div id="previa" class="mt"></div></details>

      <div class="barra-acao cad-barra">
        <div class="acoes">${principal}</div>
        <details class="menu-mais"><summary class="btn">Mais</summary><div>${secundarios}</div></details>
      </div>
    </form>
    </div>`;

  const f = $('#fq', el);
  f.disciplinaId.value = q.disciplinaId;
  f.serie.value = q.serie;
  f.tipo.value = q.tipo;
  f.dificuldade.value = String(q.dificuldade);
  f.origem.value = ORIGENS.includes(q.origem) ? q.origem : 'Outra';
  ativarEditores(el);

  // habilidades BNCC: sugestões seguem a disciplina e a série escolhidas
  let pronto = false; // evita redesenhar a prévia antes de tudo estar montado
  const campoBncc = montarCampoBncc($('#campo-bncc', el), {
    valores: q.bncc || [],
    contexto: () => ({ disciplina: nomeDisciplina(f.disciplinaId.value), serie: f.serie.value }),
    aoMudar: () => { if (pronto) { previa(); detectarBncc(); } },
  });
  // códigos escritos no enunciado (ex.: "(EF69AR04) Quanto à combinação...") viram sugestão de um clique
  function detectarBncc() {
    const achados = codigosNoTexto($('#ed-enunciado', el).textContent).filter((c) => !campoBncc.valor().includes(c));
    $('#bncc-detectado', el).innerHTML = achados.length
      ? `<div class="aviso cad-aviso">O enunciado tem o código da habilidade ${achados.map((c) => `<b>${c}</b>`).join(', ')}.
          <button type="button" class="btn btn-sm" id="usar-bncc-enunciado">Usar como habilidade BNCC</button></div>`
      : '';
    const b = $('#usar-bncc-enunciado', el);
    if (b) b.onclick = () => { achados.forEach((c) => campoBncc.adicionar(c)); detectarBncc(); toast('Habilidade guardada em "Mais opções".', 'ok'); };
  }

  let alternativas = q.alternativas.length ? q.alternativas.map((a) => ({ ...a })) : [{ texto: '', correta: false }, { texto: '', correta: false }];

  const preencherAssuntos = () => {
    const lista = assuntosDa(f.disciplinaId.value);
    f.assuntoId.innerHTML = `<option value="">${f.disciplinaId.value ? 'Sem assunto' : 'Escolha a disciplina antes'}</option>` + lista.map((a) => `<option value="${a.id}">${esc(a.nome)}</option>`).join('');
    if (lista.some((a) => a.id === q.assuntoId)) f.assuntoId.value = q.assuntoId;
  };
  preencherAssuntos();

  // questão nova: volta com a classificação usada da última vez
  // ("Salvar e escrever a próxima" mantém também assunto, BNCC, valor, origem e fonte)
  if (!id) {
    let ult = null;
    try {
      ult = JSON.parse(sessionStorage.getItem('ultimaClassificacao') || 'null');
      sessionStorage.removeItem('ultimaClassificacao');
    } catch { /* ignore */ }
    const base = ult || lembrada();
    if (base) {
      const campos = ult ? ['disciplinaId', 'serie', 'tipo', 'dificuldade', 'origem', 'fonte', 'valor'] : ['disciplinaId', 'serie', 'tipo', 'dificuldade'];
      campos.forEach((k) => { if (base[k] != null && base[k] !== '') f[k].value = String(base[k]); });
      if (ult) {
        q.assuntoId = ult.assuntoId;
        (ult.bncc || []).forEach((c) => campoBncc.adicionar(c));
        if (ult.assuntoId || ult.valor || ult.fonte || (ult.bncc || []).length) $('#fq-mais', el).open = true;
      }
      preencherAssuntos();
    }
  }

  f.disciplinaId.onchange = () => { q.assuntoId = ''; preencherAssuntos(); previa(); };
  f.assuntoId.onchange = () => { q.assuntoId = f.assuntoId.value; previa(); };

  $('#novo-assunto', el).onclick = async () => {
    if (!f.disciplinaId.value) return toast('Escolha a disciplina primeiro.', 'erro');
    const nome = await pedirTexto('Novo assunto', 'Nome do assunto (ex.: Frações, Ecologia)', { obrigatorio: true, textoOk: 'Criar', classe: 'btn-caneta' });
    if (!nome) return;
    try {
      const a = await api.post('/assuntos', { disciplinaId: f.disciplinaId.value, nome });
      if (!estado.assuntos.some((x) => x.id === a.id)) estado.assuntos.push(a);
      q.assuntoId = a.id;
      preencherAssuntos();
      previa();
    } catch (e) { erro(e); }
  };

  const soLetras = () => f.alternativasNoEnunciado.checked;
  f.alternativasNoEnunciado.onchange = () => {
    if (soLetras()) while (alternativas.length < 5) alternativas.push({ texto: '', correta: false });
    desenharAlternativas();
    previa();
  };

  function desenharAlternativas() {
    $('#alternativas', el).innerHTML = alternativas.map((a, i) => `
      <div class="alt-linha ${a.correta ? 'eh-correta' : ''}" data-i="${i}">
        <label class="alt-correta" title="Marcar ${LETRAS[i]} como resposta certa"><input type="radio" name="correta" ${a.correta ? 'checked' : ''} aria-label="Resposta certa: ${LETRAS[i]}"><span class="letra">${LETRAS[i]}</span></label>
        ${soLetras() ? `<span class="alt-so-letra suave">${a.correta ? icone('check') + ' resposta certa' : ''}</span>` : `<textarea rows="1" placeholder="Alternativa ${LETRAS[i]}" aria-label="Texto da alternativa ${LETRAS[i]}">${esc(a.texto)}</textarea>`}
        <button type="button" class="btn btn-fantasma btn-icone" data-remover title="Remover alternativa" aria-label="Remover alternativa ${LETRAS[i]}" ${alternativas.length <= 2 ? 'disabled' : ''}>${icone('fechar')}</button>
      </div>`).join('');
    $('#add-alt', el).disabled = alternativas.length >= 6;
    $$('#alternativas textarea', el).forEach(autoAltura);
  }
  function autoAltura(t) {
    t.style.height = 'auto';
    t.style.height = t.scrollHeight + 2 + 'px';
  }
  $('#alternativas', el).addEventListener('input', (e) => {
    if (e.target.tagName !== 'TEXTAREA') return;
    alternativas[Number(e.target.closest('.alt-linha').dataset.i)].texto = e.target.value;
    autoAltura(e.target);
    previa();
  });
  $('#alternativas', el).addEventListener('change', (e) => {
    if (e.target.name !== 'correta') return;
    const i = Number(e.target.closest('.alt-linha').dataset.i);
    alternativas.forEach((a, j) => (a.correta = j === i));
    desenharAlternativas();
    $$('#alternativas input[name="correta"]', el)[i]?.focus();
    previa();
  });
  $('#alternativas', el).addEventListener('click', (e) => {
    if (!e.target.closest('[data-remover]')) return;
    alternativas.splice(Number(e.target.closest('.alt-linha').dataset.i), 1);
    desenharAlternativas();
    previa();
  });
  // Enter na última alternativa cria a próxima (digitação rápida)
  $('#alternativas', el).addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.target.tagName !== 'TEXTAREA') return;
    e.preventDefault();
    const i = Number(e.target.closest('.alt-linha').dataset.i);
    const caixas = $$('#alternativas textarea', el);
    if (i < caixas.length - 1) return caixas[i + 1].focus();
    if (alternativas.length < 6) $('#add-alt', el).click();
  });
  $('#add-alt', el).onclick = () => { alternativas.push({ texto: '', correta: false }); desenharAlternativas(); $$('#alternativas textarea', el).pop()?.focus(); };

  // --- questão colada inteira: separa enunciado e alternativas
  const enunciadoEl = $('#ed-enunciado', el);
  const altsVazias = () => alternativas.every((a) => !a.texto.trim());
  function aplicarSeparacao(sep) {
    enunciadoEl.innerHTML = sep.enunciado;
    f.tipo.value = 'objetiva';
    f.alternativasNoEnunciado.checked = false;
    alternativas = sep.alternativas.map((a) => ({ texto: a.texto, correta: a.correta }));
    sep.bncc.forEach((c) => campoBncc.adicionar(c));
    if (sep.valor && !f.valor.value) f.valor.value = sep.valor;
    alternarTipo();
    desenharAlternativas();
    detectarBncc();
    previa();
    $('#aviso-separar', el).innerHTML = '';
    const certa = alternativas.findIndex((a) => a.correta);
    toast(`Separei ${alternativas.length} alternativas.` + (certa >= 0 ? ` Resposta certa: ${LETRAS[certa]}. Confira.` : ' Agora clique na letra da resposta certa.'), 'ok');
    if (certa < 0) $('#bloco-objetiva', el).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  // colar: se o texto tem alternativas a) b) c), separa direto
  $('[data-editor="ed-enunciado"]', el).addEventListener('paste', (e) => {
    const texto = e.clipboardData?.getData('text/plain') || '';
    if (f.tipo.value !== 'objetiva' || !altsVazias() || !texto.trim()) return;
    const sep = separarUmaQuestao(texto);
    if (sep && sep.varias) {
      toast(`O texto tem ${sep.varias} questões. Para cadastrar todas de uma vez, use "Enviar arquivo" e cole lá.`, 'erro');
      return;
    }
    if (!sep) return;
    e.preventDefault();
    e.stopPropagation();
    aplicarSeparacao(sep);
  }, true);
  // digitou as alternativas dentro do enunciado: oferece separar
  function verificarSeparar() {
    const caixa = $('#aviso-separar', el);
    const sep = f.tipo.value === 'objetiva' && altsVazias() && !/<img/i.test(enunciadoEl.innerHTML) ? separarUmaQuestao(enunciadoEl.innerText) : null;
    if (!sep || sep.varias) { caixa.innerHTML = ''; return; }
    caixa.innerHTML = `<div class="aviso cad-aviso">O enunciado parece ter ${sep.alternativas.length} alternativas.
      <button type="button" class="btn btn-sm" id="separar">Separar as alternativas</button></div>`;
    $('#separar', el).onclick = () => aplicarSeparacao(separarUmaQuestao(enunciadoEl.innerText));
  }
  enunciadoEl.addEventListener('input', () => { detectarBncc(); verificarSeparar(); });

  const alternarTipo = () => {
    const obj = f.tipo.value === 'objetiva';
    $('#bloco-objetiva', el).classList.toggle('oculto', !obj);
    $('#bloco-discursiva', el).classList.toggle('oculto', obj);
    $('#fq-so-letras', el).classList.toggle('oculto', !obj);
  };
  $$('input[name="tipo"]', el).forEach((r) => (r.onchange = () => { alternarTipo(); verificarSeparar(); previa(); }));

  function coletar() {
    return {
      disciplinaId: f.disciplinaId.value,
      assuntoId: f.assuntoId.value,
      serie: f.serie.value,
      tipo: f.tipo.value || 'objetiva',
      dificuldade: Number(f.dificuldade.value),
      origem: f.origem.value,
      fonte: f.fonte.value,
      valor: f.valor.value,
      bncc: campoBncc.valor(),
      enunciado: valorEditor('ed-enunciado', el),
      alternativasNoEnunciado: f.tipo.value === 'objetiva' && soLetras(),
      alternativas: f.tipo.value !== 'objetiva' ? []
        : soLetras() ? alternativas.map((a, i) => ({ texto: LETRAS[i], correta: a.correta }))
          : alternativas.filter((a) => a.texto.trim()),
      respostaEsperada: valorEditor('ed-resposta', el),
      linhas: Number(f.linhas.value) || 0,
      resolucao: f.resolucao.value,
    };
  }

  // "Ver como fica": só desenha quando está aberto
  function previa() {
    if (!$('#fq-ver', el).open) return;
    const d = coletar();
    if (d.tipo === 'objetiva') d.alternativas = alternativas.map((a) => ({ ...a, texto: a.texto || '…' }));
    $('#previa', el).innerHTML = cartaoQuestao({ ...q, ...d, codigo: q.codigo || 'Nova', autorId: q.autorId || estado.eu.id, status: q.status || 'rascunho', enunciado: d.enunciado || '<p class="suave">O enunciado aparece aqui…</p>' }, { mostrarStatus: false });
  }
  $('#fq-ver', el).addEventListener('toggle', previa);

  const inicial = JSON.stringify(coletar());
  let salvo = false;
  guarda.sujo = () => !salvo && JSON.stringify(coletar()) !== inicial;

  // ouvintes no próprio formulário (o #conteudo é fixo e acumularia ouvintes a cada visita)
  const raizForm = $('.cad-form', el);
  raizForm.addEventListener('input', (e) => { if (e.target.closest('.editor-area, input, select, textarea')) previa(); });
  raizForm.addEventListener('change', (e) => { if (e.target.name === 'dificuldade') previa(); });
  let enviar = false;
  let outra = false;
  $$('[data-enviar]', el).forEach((b) => (b.onclick = () => { enviar = b.dataset.enviar === '1'; outra = !!b.dataset.outra; }));
  f.onsubmit = async (e) => {
    e.preventDefault();
    $('.cad-barra .menu-mais', el).open = false;
    const dados = coletar();
    if (!dados.disciplinaId || !dados.serie) {
      $(dados.disciplinaId ? 'select[name="serie"]' : 'select[name="disciplinaId"]', el).focus();
      return toast(dados.disciplinaId ? 'Escolha a série.' : 'Escolha a disciplina.', 'erro');
    }
    if (!dados.dificuldade) {
      $('#fq-dificuldade', el).scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('#fq-dificuldade input', el).focus({ preventScroll: true });
      return toast('Escolha a dificuldade: Fácil, Média ou Difícil.', 'erro');
    }
    if (dados.tipo === 'objetiva' && !dados.alternativas.some((a) => a.correta)) {
      $('#bloco-objetiva', el).scrollIntoView({ behavior: 'smooth', block: 'center' });
      return toast('Clique na letra da resposta certa.', 'erro');
    }
    const botoes = $$('[data-enviar]', el);
    botoes.forEach((b) => (b.disabled = true));
    try {
      const salva = id ? await api.put('/questoes/' + id, { ...dados, enviar }) : await api.post('/questoes', { ...dados, enviar });
      salvo = true;
      if (!id) lembrar({ disciplinaId: dados.disciplinaId, serie: dados.serie, tipo: dados.tipo, dificuldade: dados.dificuldade });
      const foiEnviada = salva.status === 'em_revisao';
      if (!id && outra) {
        toast(`Questão salva${foiEnviada ? ' e mandada para a coordenação' : ''}. Agora escreva a próxima.`, 'ok');
        // mantém a classificação para agilizar o cadastro em sequência
        const manter = { disciplinaId: dados.disciplinaId, assuntoId: dados.assuntoId, serie: dados.serie, tipo: dados.tipo, dificuldade: dados.dificuldade, origem: dados.origem, fonte: dados.fonte, valor: dados.valor, bncc: dados.bncc };
        sessionStorage.setItem('ultimaClassificacao', JSON.stringify(manter));
        guarda.sujo = null;
        window.scrollTo(0, 0);
        await telaQuestaoForm(el, { params: [] });
        $('#ed-enunciado', el)?.focus();
        return;
      }
      guarda.sujo = null;
      mostrarSucesso(foiEnviada);
    } catch (er) {
      erro(er);
    } finally {
      botoes.forEach((b) => (b.disabled = false));
    }
  };

  // depois de salvar: tela de sucesso com o próximo passo
  function mostrarSucesso(foiEnviada) {
    const titulo = foiEnviada ? 'Questão salva e mandada para a coordenação'
      : id ? 'Questão salva' : 'Questão guardada como rascunho';
    const frase = foiEnviada ? 'A coordenação vai conferir. Se precisar mudar algo, ela volta para você com um recado.'
      : ehRevisor ? 'As mudanças já estão valendo.' : 'Ela fica em Minhas questões. Quando quiser, mande para a coordenação.';
    el.innerHTML = `
      <div class="cad-form"><div class="card tela-sucesso cad-sucesso" role="status">
        ${icone('checkCirculo', { tamanho: 56 })}
        <h2>${titulo}</h2>
        <p>${frase}</p>
        <div class="flex">
          ${pode('questoes.criar') ? `<button type="button" class="btn btn-caneta btn-grande" id="escrever-outra">${icone('lapis')} Escrever outra questão</button>` : ''}
          <a class="btn btn-grande" href="#/banco?escopo=minhas">Ver minhas questões</a>
          ${ehRevisor ? '<a class="btn btn-grande" href="#/revisao">Voltar para Revisar</a>' : ''}
        </div>
      </div></div>`;
    window.scrollTo(0, 0);
    const outraBtn = $('#escrever-outra', el);
    if (outraBtn) outraBtn.onclick = () => (id ? ir('/questoes/nova') : telaQuestaoForm(el, { params: [] }));
  }

  desenharAlternativas();
  alternarTipo();
  pronto = true;
  detectarBncc();
  previa();
}
