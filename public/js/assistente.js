// Assistente de acessibilidade: diz, em poucos passos, o que fazer na tela atual,
// aponta onde clicar, lê em voz alta e reúne os ajustes de leitura (tamanho do texto, alto contraste).
// Fica sempre aberto para quem tem "assistente" ligado (pela direção ou pelo próprio usuário).
import { api } from './api.js';
import { estado, montagem } from './estado.js';
import { icone } from './icones.js';
import { esc } from './ui.js';

const $ = (s, r = document) => r.querySelector(s);
const tem = (s) => !!document.querySelector(s);

// ---------------------------------------------------------------------------
// Guias: [rota, função que devolve { titulo, passos: [{ texto, alvo? }] }]
// As funções olham a tela na hora, então os passos acompanham o que a pessoa já fez.
// ---------------------------------------------------------------------------
const GUIAS = [
  [/^\/$/, () => {
    const p = estado.eu.perfil;
    if (p === 'direcao') return { titulo: 'Início', passos: [
      { texto: 'Clique em "Imprimir provas" para ver as provas aprovadas que precisam ser impressas.', alvo: '.acao-grande[href="#/impressao"]' },
      { texto: 'Em "Usuários" você cadastra professores e troca senhas.', alvo: '.acao-grande[href="#/usuarios"]' },
      { texto: 'Em "Configurações" ficam os dados da escola e o cabeçalho das provas.', alvo: '.acao-grande[href="#/config"]' },
    ] };
    if (p === 'supervisao') return { titulo: 'Início', passos: [
      { texto: 'Clique em "Revisar" para ver as questões e provas que esperam a sua aprovação.', alvo: '.acao-grande[href="#/revisao"]' },
      { texto: 'Em "Provas da escola" você acompanha todas as provas.', alvo: '.acao-grande[href="#/provas"]' },
    ] };
    return { titulo: 'Início', passos: [
      { texto: 'O sistema tem duas partes: o Banco de questões, onde as questões ficam guardadas, e o Gerador de provas, que monta provas, simulados e reforço com elas.', alvo: '#area-banco' },
      { texto: 'Para guardar questões no banco, clique na caixa "Enviar questões" e escolha o arquivo do Word.', alvo: '#painel-soltar' },
      { texto: 'Em "Minhas questões" você vê as questões que mandou e as que voltaram para ajuste.', alvo: '.acao-grande[href="#/banco?escopo=minhas"]' },
      { texto: 'Para montar uma prova com as questões do banco, clique em "Gerar prova". Para simulado, reforço ou lista, use os botões logo abaixo.', alvo: '#area-gerador' },
    ] };
  }],
  [/^\/questoes\/importar$/, () => {
    if (tem('.imp-sucesso')) return { titulo: 'Enviar questões', passos: [
      { texto: 'Pronto! As questões foram salvas.' },
      { texto: 'Para mandar mais questões, clique em "Enviar outro arquivo".', alvo: '#outro' },
    ] };
    if (tem('#passo-2:not(.oculto)')) return { titulo: 'Para quem são as questões', passos: [
      { texto: 'Confira a disciplina e a série.', alvo: '#b-disciplinaId' },
      tem('#b-dificuldade')
        ? { texto: 'Escolha a dificuldade: Fácil, Média ou Difícil. Dica: se escrever "(Fácil)", "(Média)" ou "(Difícil)" em cada questão do arquivo, o sistema já entende sozinho.', alvo: '#b-dificuldade' }
        : { texto: 'A dificuldade de cada questão já veio do arquivo. Você confere no próximo passo.' },
      { texto: 'Clique em "Continuar".', alvo: '#continuar' },
    ] };
    if (!tem('.imp-q')) return { titulo: 'Enviar questões', passos: [
      { texto: 'Clique em "Escolher arquivo" e escolha o arquivo do Word com as questões. Também pode arrastar o arquivo para a caixa.', alvo: '#soltar' },
      { texto: 'Pode ser a prova inteira, com as respostas certas no fim. O sistema separa as questões sozinho.' },
      ...(tem('#drive:not(.oculto)') ? [{ texto: 'Os arquivos colocados na pasta da escola no Google Drive aparecem aqui. Clique em "Puxar" (ou "Puxar todos os novos") para trazer as questões.', alvo: '#drive' }] : []),
      { texto: 'Não tem o arquivo? Clique em "Cole o texto".', alvo: '.imp-colar' },
    ] };
    const passos = [{ texto: 'Leia o resumo. Se alguma questão precisa de você, clique em "Ver a próxima que precisa de você".', alvo: '#imp-resumo' }];
    if (tem('.imp-q.atencao')) passos.push({ texto: 'A questão com aviso amarelo precisa de ajuste: leia a frase e corrija.', alvo: '.imp-q.atencao' });
    passos.push(
      { texto: 'A resposta certa fica verde. Se estiver errada, clique na letra certa.', alvo: '.imp-q .cad-alt' },
      { texto: 'Para mudar o texto de uma questão, clique em "Corrigir". Para não salvar uma questão, desmarque "Usar esta questão".', alvo: '.imp-q [data-c="editar"]' },
      { texto: 'No fim, marque "Conferi" e clique no botão verde "Salvar".', alvo: '#conferi' },
    );
    return { titulo: 'Conferir as questões', passos };
  }],
  [/^\/questoes\/nova$/, () => (tem('.tela-sucesso')
    ? { titulo: 'Questão salva', passos: [{ texto: 'Pronto! Escolha o próximo passo.', alvo: '.tela-sucesso .btn-caneta' }] }
    : { titulo: 'Escrever questão', passos: [
      { texto: 'Escolha a disciplina, a série e a dificuldade.', alvo: '#fq select[name="disciplinaId"]' },
      { texto: 'Escreva ou cole a questão. Se colar junto com as alternativas a), b), c), o sistema separa sozinho.', alvo: '#ed-enunciado' },
      { texto: 'Clique na letra da resposta certa. Ela fica verde.', alvo: '#alternativas' },
      { texto: 'Clique em "Salvar e mandar para a coordenação".', alvo: '[data-enviar="1"]' },
    ] })],
  [/^\/questoes\/[\w-]+\/editar$/, () => ({ titulo: 'Corrigir questão', passos: [
    { texto: 'Se a questão voltou da coordenação, leia o comentário no topo.', alvo: '.cad-devolvida' },
    { texto: 'Faça as mudanças e clique no botão verde para salvar.', alvo: '[data-enviar="1"]' },
  ] })],
  [/^\/banco$/, () => {
    const minhas = location.hash.includes('escopo=minhas');
    const m = montagem.ler();
    const montando = m.itens.length || (m.dados && m.dados.disciplinaId);
    if (minhas) {
      const passos = [];
      if (tem('.g-ajustes')) passos.push({ texto: 'As questões que precisam de ajuste aparecem no topo: leia o pedido da coordenação e clique em "Corrigir".', alvo: '.g-ajustes .btn-caneta' });
      passos.push(
        { texto: 'Use os botões de situação para ver as questões por situação.', alvo: '#situacoes' },
        { texto: 'Numa questão em rascunho, clique em "Mandar para a coordenação".', alvo: '[data-acao="enviar"]' },
        { texto: 'Para mandar questões novas, clique em "Enviar questões".', alvo: '#enviar-questoes' },
      );
      return { titulo: 'Minhas questões', passos };
    }
    const passos = [{ texto: 'Use a busca e os filtros do topo para achar questões.', alvo: '.filtros-topo' }];
    if (montando) passos.push(
      { texto: 'Você está montando uma prova: clique em "Pôr na prova" nas questões que quiser.', alvo: '[data-acao="prova"]' },
      { texto: 'Quando terminar, clique em "Abrir a prova" na barra de baixo.', alvo: '.g-barra a[href="#/provas/montar"], .barra-montagem' },
    );
    if (tem('.g-escopos')) passos.push({ texto: 'Clique em "Todas" para ver também as questões que ainda não foram aprovadas.', alvo: '.g-escopos' });
    return { titulo: 'Banco de questões', passos };
  }],
  [/^\/provas\/nova$/, () => (tem('[data-passo="2"]:not(.oculto)')
    ? { titulo: 'Gerar prova — passo 2', passos: [
      { texto: 'Escolha quem escolhe as questões: o sistema ou você.', alvo: '.escolhas-modo' },
      { texto: 'Escolha a dificuldade.', alvo: '.escolhas-dif' },
      ...(tem('#painel-auto:not(.oculto) .contadores') ? [{ texto: 'Diga quantas questões de múltipla escolha e quantas discursivas você quer.', alvo: '#painel-auto .contadores' }] : []),
      { texto: 'Clique no botão verde para sortear ou para abrir o banco.', alvo: '#continuar' },
    ] }
    : { titulo: 'Gerar prova — passo 1', passos: [
      { texto: 'Escolha o que quer gerar: prova, simulado, recuperação, reforço, lista…', alvo: '#g-tipo' },
      { texto: 'Escolha a disciplina.', alvo: '#g-disciplina' },
      { texto: 'Escolha a série e a turma. Pode marcar mais de uma turma.', alvo: '#g-serie' },
      { texto: 'Se quiser, abra "Quer focar em habilidades da BNCC?" e marque as habilidades.', alvo: '#bloco-bncc' },
      { texto: 'Clique em "Continuar".', alvo: '#passo1-continuar' },
    ] })],
  [/^\/provas\/montar$/, () => (tem('.tela-sucesso')
    ? { titulo: 'Prova salva', passos: [{ texto: 'Pronto! Escolha o próximo passo.', alvo: '.tela-sucesso .btn-caneta' }] }
    : { titulo: 'Prova em montagem', passos: [
      { texto: 'Confira as questões. "Trocar" põe outra parecida no lugar; "Tirar" remove.', alvo: '.item-prova' },
      { texto: 'Confira os pontos de cada questão e o total.', alvo: '#soma-valores' },
      { texto: 'Para mudar o nome, a turma, a data ou a impressão, use "Mais".', alvo: '#menu-mais' },
      { texto: 'Quando terminar, clique em "Salvar e mandar para a coordenação".', alvo: '#salvar-enviar' },
    ] })],
  [/^\/provas$/, () => ({ titulo: 'Provas', passos: [
    { texto: 'Clique numa prova para ver o que fazer com ela.', alvo: '.acp-item a, .lista-provas a' },
    { texto: 'A frase colorida mostra a situação: Precisa de ajuste, Rascunho, Com a coordenação, Aprovada (pronta para gerar) ou Gerada.', alvo: '.acp-item .acp-sit' },
    ...(tem('.acp-filtros') ? [{ texto: 'Use os botões do topo para ver só uma situação.', alvo: '.acp-filtros' }] : []),
  ] })],
  [/^\/provas\/[\w-]+$/, () => (tem('.tela-sucesso')
    ? { titulo: 'Pronto', passos: [{ texto: 'Escolha o próximo passo.', alvo: '.tela-sucesso .btn-caneta' }] }
    : { titulo: 'Prova', passos: [
      { texto: 'A caixa do topo diz a situação da prova e o que fazer agora.', alvo: '.acp-situacao' },
      ...(tem('.acp-recado-ajuste') ? [{ texto: 'A prova voltou: leia o pedido da coordenação.', alvo: '.acp-recado-ajuste' }] : []),
      { texto: 'Clique no botão verde para fazer o próximo passo.', alvo: '#acao-principal' },
      ...(tem('#decisao') ? [{ texto: 'Depois de ler as questões, aprove ou devolva no fim da página.', alvo: '#decisao' }] : []),
      { texto: 'Outras ações (fazer uma cópia, histórico, excluir) ficam em "Mais".', alvo: '#mais-prova' },
    ] })],
  [/^\/revisao$/, () => ({ titulo: 'Revisar', passos: [
    { texto: 'Escolha: Questões ou Provas.', alvo: '.acp-abas' },
    { texto: 'Leia a questão (ou clique em "Ler as questões da prova").', alvo: '.acp-uma .questao, .acp-ler' },
    { texto: 'Está certa? Clique em "Aprovar".', alvo: '[data-decisao="aprovar"]' },
    { texto: 'Precisa mudar? Clique em "Devolver para ajuste" e escreva o que ajustar.', alvo: '[data-decisao="devolver"]' },
  ] })],
  [/^\/imprimir\/[\w-]+$/, () => ({ titulo: 'Imprimir', passos: [
    { texto: 'Clique em "Imprimir prova" para imprimir as folhas dos alunos.', alvo: '#imprimir' },
    { texto: 'Para você corrigir, imprima o gabarito do professor.', alvo: '#imprimir-gabarito' },
    { texto: 'Versão, colunas, tamanho da letra e códigos BNCC ficam em "Mais opções".', alvo: '#bi-opcoes' },
    { texto: 'Depois de imprimir, confirme para a prova sair da fila.' },
  ] })],
  [/^\/impressao$/, () => ({ titulo: 'Imprimir provas', passos: [
    { texto: 'A prova com a data mais próxima está em cima. Clique em "Imprimir".', alvo: '.acp-fila-imprimir' },
    { texto: 'Veja a data de aplicação e o número de cópias.', alvo: '.acp-fila-data' },
    { texto: 'Precisa imprimir de novo? Abra "Já impressas".', alvo: '.acp-feitas' },
  ] })],
  [/^\/usuarios$/, () => ({ titulo: 'Usuários', passos: [
    { texto: 'Para cadastrar um professor, clique em "Cadastrar professor(a)".', alvo: '#novo-usuario' },
    { texto: 'Para trocar a senha ou ligar o assistente de alguém, clique em "Editar" na pessoa.', alvo: '.g-pessoa [data-id]' },
    { texto: 'Use os botões do topo para ver só professores, coordenação ou direção.', alvo: '#filtro-perfil' },
  ] })],
  [/^\/acompanhamento$/, () => ({ titulo: 'Acompanhamento', passos: [
    { texto: 'Escolha o bimestre (ou "Todos") nos botões do topo.', alvo: '#acm-periodos' },
    { texto: 'Veja o prazo de entrega do período e os números: aprovadas no prazo, com a coordenação, precisam de ajuste e atrasadas.', alvo: '.acm-prazo' },
    ...(tem('#acm-h-prof') ? [{ texto: 'Em "Por professor", as linhas com faixa laranja têm avaliações atrasadas.', alvo: '#acm-h-prof' }] : []),
    ...(tem('#acm-h-aee') ? [{ texto: 'No fim, as avaliações adaptadas (AEE): para quem é e quais recursos usa.', alvo: '#acm-h-aee' }] : []),
  ] })],
  [/^\/config$/, () => ({ titulo: 'Configurações', passos: [
    { texto: 'Escolha o que quer mudar nas abas do topo.', alvo: '.g-abas' },
    { texto: 'Na aba "Calendário e prazos", defina os bimestres e até quando as avaliações de cada um devem estar aprovadas.', alvo: '[data-aba="calendario"]' },
    ...(tem('#previa') ? [{ texto: 'Na aba da escola, a prévia mostra como o topo da prova vai sair.', alvo: '#previa' }] : []),
    { texto: 'Depois de mudar, clique no botão verde "Salvar".', alvo: '.barra-acao .btn-caneta' },
    { texto: 'Para guardar uma cópia de tudo, abra "Cópia de segurança" e clique em "Baixar".', alvo: '[data-aba="dados"]' },
  ] })],
  [/^\/conta$/, () => ({ titulo: 'Minha conta', passos: [
    { texto: 'Digite a senha de agora e a nova senha duas vezes.', alvo: '#f-senha' },
    { texto: 'Clique em "Salvar a nova senha".', alvo: '#salvar-senha' },
  ] })],
  [/^\/tutorial$/, () => ({ titulo: 'Ajuda', passos: [
    { texto: 'Clique na tarefa que você quer fazer.', alvo: '#tarefas' },
    { texto: 'Leia os passos e clique em "Ir para essa tela".', alvo: '#ir-tela' },
    { texto: 'Dúvidas comuns estão em "Perguntas frequentes".', alvo: '.faq' },
  ] })],
];

// ---------------------------------------------------------------------------
// Preferências de leitura (por computador)
// ---------------------------------------------------------------------------
const TAMANHOS = [['100', 'A', 'Texto normal'], ['112.5', 'A+', 'Texto grande'], ['125', 'A++', 'Texto maior']];
const ler = (k, padrao) => { try { return localStorage.getItem(k) ?? padrao; } catch { return padrao; } };
const gravar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };
const prefs = {
  tamanho: ler('tamanho-texto', '100'),
  contraste: ler('alto-contraste', '0') === '1',
  falar: ler('falar-avisos', '0') === '1',
};
function aplicarPrefs() {
  if (!TAMANHOS.some(([v]) => v === prefs.tamanho)) prefs.tamanho = '100';
  document.documentElement.style.fontSize = prefs.tamanho + '%';
  document.documentElement.classList.toggle('alto-contraste', prefs.contraste);
}
aplicarPrefs();

// ---------------------------------------------------------------------------
// Voz
// ---------------------------------------------------------------------------
const temVoz = 'speechSynthesis' in window;
function falar(texto) {
  if (!temVoz || !texto) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = 'pt-BR';
  u.rate = 0.95;
  const voz = speechSynthesis.getVoices().find((v) => /pt[-_]BR/i.test(v.lang));
  if (voz) u.voice = voz;
  speechSynthesis.speak(u);
}
window.addEventListener('aviso', (e) => { if (prefs.falar) falar(e.detail.msg); });

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------
let painel = null;
let aberto = false;
let caminhoAtual = '/';
let observador = null;
let espera = null;

function guiaAtual() {
  const achado = GUIAS.find(([re]) => re.test(caminhoAtual));
  if (!achado) return { titulo: (document.querySelector('#conteudo h1') || {}).textContent || 'Esta tela', passos: [] };
  const g = achado[1]();
  return { ...g, passos: g.passos };
}

function desenhar() {
  if (!painel) return;
  painel.classList.toggle('aberto', aberto);
  document.body.classList.toggle('com-assistente', aberto);
  $('#assistente-botao').classList.toggle('oculto', aberto);
  if (!aberto) return;
  const g = guiaAtual();
  const html = `
    <p class="assist-onde">Você está em: <b>${esc(g.titulo)}</b></p>
    ${g.passos.length ? `<ol class="assist-passos">${g.passos.map((p, i) => `
      <li><span>${esc(p.texto)}</span>${p.alvo && document.querySelector(p.alvo) ? `<button type="button" class="assist-mostrar" data-passo="${i}">${icone('avancar')} Mostrar onde</button>` : ''}</li>`).join('')}</ol>`
      : '<p class="suave">Nesta tela não há passos especiais.</p>'}
    <div class="assist-botoes">
      ${temVoz ? `<button type="button" class="btn btn-sm" id="assist-ouvir">${icone('som')} Ouvir</button>` : ''}
      <a class="btn btn-sm btn-fantasma" href="#/tutorial">Ajuda completa</a>
    </div>`;
  const corpo = $('.assist-corpo', painel);
  if (corpo._html !== html) { corpo.innerHTML = html; corpo._html = html; }
  painel._passos = g.passos;
  painel._titulo = g.titulo;
  const ouvir = $('#assist-ouvir', painel);
  if (ouvir) ouvir.onclick = () => falar(`Você está em ${g.titulo}. ` + g.passos.map((p, i) => `${i + 1}. ${p.texto}`).join(' '));
}

function destacar(seletor) {
  const alvo = document.querySelector(seletor);
  if (!alvo) return;
  // no celular o assistente ocupa a parte de baixo: leva o item para o alto da tela
  const celular = window.matchMedia('(max-width: 900px)').matches;
  alvo.style.scrollMarginTop = celular ? '76px' : '';
  alvo.scrollIntoView({ behavior: 'smooth', block: celular ? 'start' : 'center' });
  document.querySelectorAll('.assistente-destaque').forEach((x) => x.classList.remove('assistente-destaque'));
  alvo.classList.add('assistente-destaque');
  setTimeout(() => alvo.classList.remove('assistente-destaque'), 3500);
}

function montar() {
  if (painel || !estado.eu) return;
  painel = document.createElement('aside');
  painel.className = 'assistente';
  painel.setAttribute('aria-label', 'Assistente');
  painel.innerHTML = `
    <div class="assist-cab">
      <strong>${icone('ajuda')} Assistente</strong>
      <button type="button" class="btn btn-fantasma btn-sm btn-icone" id="assist-fechar" aria-label="Fechar o assistente">${icone('fechar')}</button>
    </div>
    <div class="assist-corpo" aria-live="polite"></div>
    <details class="assist-acess">
      <summary>Acessibilidade</summary>
      <div class="assist-linha"><span>Tamanho do texto</span>
        <span class="tamanho-texto" role="group" aria-label="Tamanho do texto">${TAMANHOS.map(([v, r, d]) => `<button type="button" data-tamanho="${v}" aria-label="${d}" aria-pressed="${prefs.tamanho === v}">${r}</button>`).join('')}</span></div>
      <label class="check"><input type="checkbox" id="assist-contraste" ${prefs.contraste ? 'checked' : ''}> Alto contraste</label>
      ${temVoz ? `<label class="check"><input type="checkbox" id="assist-falar" ${prefs.falar ? 'checked' : ''}> Ler os avisos em voz alta</label>` : ''}
      <label class="check"><input type="checkbox" id="assist-sempre" ${estado.eu.assistente ? 'checked' : ''}> Abrir o assistente em todas as telas</label>
    </details>`;
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.id = 'assistente-botao';
  botao.className = 'assistente-botao';
  botao.innerHTML = `${icone('ajuda', { tamanho: 22 })}<span>Assistente</span>`;
  botao.onclick = () => abrir();
  document.body.append(painel, botao);

  $('#assist-fechar', painel).onclick = fechar;
  painel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-passo]');
    if (b) destacar(painel._passos[Number(b.dataset.passo)].alvo);
    const t = e.target.closest('[data-tamanho]');
    if (t) {
      prefs.tamanho = t.dataset.tamanho;
      gravar('tamanho-texto', prefs.tamanho);
      painel.querySelectorAll('[data-tamanho]').forEach((x) => x.setAttribute('aria-pressed', String(x === t)));
      aplicarPrefs();
    }
  });
  $('#assist-contraste', painel).onchange = (e) => { prefs.contraste = e.target.checked; gravar('alto-contraste', prefs.contraste ? '1' : '0'); aplicarPrefs(); };
  const falarCx = $('#assist-falar', painel);
  if (falarCx) falarCx.onchange = (e) => { prefs.falar = e.target.checked; gravar('falar-avisos', prefs.falar ? '1' : '0'); if (prefs.falar) falar('Os avisos serão lidos em voz alta.'); };
  $('#assist-sempre', painel).onchange = async (e) => {
    try {
      const eu = await api.put('/minhas-preferencias', { assistente: e.target.checked });
      estado.eu.assistente = eu.assistente;
    } catch { e.target.checked = !e.target.checked; }
  };
  aberto = !!estado.eu.assistente || ler('assistente-aberto', '0') === '1';
  desenhar();
}

function abrir() {
  montar();
  aberto = true;
  gravar('assistente-aberto', '1');
  desenhar();
  painel.querySelector('#assist-fechar').focus();
}
function fechar() {
  aberto = false;
  gravar('assistente-aberto', '0');
  if (temVoz) speechSynthesis.cancel();
  desenhar();
  $('#assistente-botao')?.focus();
}

// chamado pelo roteador a cada troca de tela
function mudouTela(caminho) {
  montar();
  caminhoAtual = caminho;
  if (temVoz) speechSynthesis.cancel();
  // a tela muda depois de carregar (ex.: arquivo lido): acompanha com um pequeno atraso
  if (observador) observador.disconnect();
  const conteudo = document.getElementById('conteudo');
  if (conteudo) {
    observador = new MutationObserver(() => { clearTimeout(espera); espera = setTimeout(desenhar, 400); });
    observador.observe(conteudo, { childList: true, subtree: true });
  }
  desenhar();
  clearTimeout(espera);
  espera = setTimeout(desenhar, 600);
}

function desmontar() {
  if (observador) observador.disconnect();
  painel?.remove();
  $('#assistente-botao')?.remove();
  document.body.classList.remove('com-assistente');
  painel = null;
}

export const assistente = { montar, abrir, fechar, mudouTela, desmontar };
