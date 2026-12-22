// Ajuda: "O que você quer fazer?" — cartões grandes por tarefa do perfil; cada um abre 3 a 5 passos curtos
// com o botão "Ir para essa tela". Perguntas frequentes curtas, recolhidas.
import { $, $$ } from '../ui.js';
import { estado, pode } from '../estado.js';
import { icone, comIcones } from '../icones.js';
import { assistente } from '../assistente.js';

// Cada tarefa: id, ícone, título, apoio (1 linha), passos (frases curtas), tela [href] e permissão necessária.
const TAREFAS = {
  enviar: {
    icone: 'documento', titulo: 'Enviar questões de um arquivo', apoio: 'Mande o arquivo do Word com as suas questões.',
    passos: [
      'Clique em <b>Enviar questões</b> e escolha o arquivo do Word (.docx). Pode ser a prova inteira, com as respostas.',
      'Escolha a <b>disciplina</b>, a <b>série</b> e a <b>dificuldade</b>.',
      'Confira cada questão: a resposta certa aparece em <b>verde</b> e o que falta aparece em <b>amarelo</b>.',
      'Marque <b>Conferi</b> e clique no botão verde <b>Salvar</b>. As questões vão para a coordenação.',
    ],
    tela: '#/questoes/importar', perm: 'questoes.criar',
  },
  escrever: {
    icone: 'lapis', titulo: 'Escrever uma questão', apoio: 'Digite ou cole uma questão direto na tela.',
    passos: [
      'Abra <b>Escrever uma questão</b> (em <b>Minhas questões</b>, botão <b>Mais</b>).',
      'Escolha a disciplina, a série e a dificuldade.',
      'Escreva ou cole a questão. Se colar com as alternativas a), b), c), o sistema separa sozinho.',
      'Clique na letra da <b>resposta certa</b> (ela fica verde) e depois em <b>Salvar e enviar para revisão</b>.',
    ],
    tela: '#/questoes/nova', perm: 'questoes.criar',
  },
  prova: {
    icone: 'mais', titulo: 'Gerar prova, simulado ou reforço', apoio: 'O gerador usa as questões aprovadas do banco: sorteia ou você escolhe.',
    passos: [
      'Clique em <b>Gerar prova</b> e escolha o que quer gerar: prova, simulado, recuperação, reforço, lista…',
      'Escolha a disciplina, a série, a turma e a dificuldade.',
      'Escolha quem escolhe as questões: <b>o sistema (sorteio)</b> ou <b>você</b>.',
      'Se você escolher, clique em <b>Pôr na prova</b> nas questões que quiser e depois em <b>Abrir a prova</b>.',
      'Confira a prova e clique no botão verde para mandar para a coordenação.',
    ],
    tela: '#/provas/nova', perm: 'provas.criar',
  },
  corrigir: {
    icone: 'trocar', titulo: 'Corrigir uma questão devolvida', apoio: 'A coordenação pediu um ajuste.',
    passos: [
      'Abra <b>Minhas questões</b>. As que precisam de ajuste aparecem no topo, com o pedido da coordenação.',
      'Leia o pedido e clique em <b>Corrigir</b>.',
      'Faça a mudança e clique em <b>Salvar e enviar para revisão</b>.',
    ],
    tela: '#/banco?escopo=minhas', perm: 'questoes.criar',
  },
  minhasProvas: {
    icone: 'entrada', titulo: 'Ver como estão minhas provas', apoio: 'Saiba se a prova já foi aprovada.',
    passos: [
      'Abra <b>Minhas provas</b> no menu.',
      '<b>Em revisão</b>: está com a coordenação. <b>Aprovada</b>: pronta para imprimir. <b>Devolvida</b>: precisa de ajuste.',
      'Clique no nome da prova para abrir, ver a prévia ou corrigir.',
    ],
    tela: '#/provas', perm: 'provas.criar',
  },
  revisarQuestoes: {
    icone: 'checkCirculo', titulo: 'Revisar questões', apoio: 'Aprove ou devolva o que os professores mandaram.',
    passos: [
      'Abra <b>Revisar</b>. O número amarelo no menu mostra quantas esperam por você.',
      'Leia a questão e confira a resposta certa (em verde).',
      'Está certa? Clique em <b>Aprovar</b>. Ela entra no banco para todos.',
      'Precisa mudar? Clique em <b>Devolver</b> e escreva o que ajustar. Erro pequeno: corrija você mesmo.',
    ],
    tela: '#/revisao', perm: 'questoes.revisar',
  },
  revisarProvas: {
    icone: 'documento', titulo: 'Revisar provas', apoio: 'Confira a prova antes de ir para a impressão.',
    passos: [
      'Abra <b>Revisar</b> e escolha a prova.',
      'Veja a prova completa e a prévia da folha como o aluno vai receber.',
      '<b>Aprovar</b> manda para a impressão da direção. <b>Devolver</b> volta para o professor com o seu comentário.',
      'Achou um problema numa prova já aprovada? Abra a prova e clique em <b>Reabrir</b>.',
    ],
    tela: '#/revisao', perm: 'provas.revisar',
  },
  todasQuestoes: {
    icone: 'camadas', titulo: 'Ver todas as questões da escola', apoio: 'Inclusive as que ainda não foram aprovadas.',
    passos: [
      'Abra o <b>Banco de questões</b> e clique em <b>Todas</b>.',
      'Use as pílulas de situação para ver só as que esperam revisão, as devolvidas ou os rascunhos.',
      'Em <b>Mais filtros</b>, escolha <b>Quem escreveu</b> para ver as questões de um professor.',
    ],
    tela: '#/banco?escopo=todas', perm: 'questoes.revisar',
  },
  gerar: {
    icone: 'impressora', titulo: 'Gerar a avaliação aprovada', apoio: 'Depois que a coordenação aprova, você gera a versão final.',
    passos: [
      'Abra <b>Minhas provas</b> e clique na avaliação que está como <b>Pronta para gerar</b>.',
      'Clique no botão verde <b>Gerar avaliação</b>.',
      'Escolha o que sai: a prova, o cartão-resposta ou o gabarito. Para ter um PDF, escolha <b>Salvar como PDF</b> na janela de impressão.',
      'Confirme no fim: a avaliação passa a aparecer como <b>Gerada</b>.',
    ],
    tela: '#/provas', perm: 'provas.gerar',
  },
  adaptada: {
    icone: 'usuarios', titulo: 'Fazer a versão adaptada (AEE)', apoio: 'Para estudantes que precisam de apoio.',
    passos: [
      'Abra a avaliação em <b>Minhas provas</b> e, em <b>Mais</b>, clique em <b>Criar versão adaptada (AEE)</b>.',
      'A cópia já vem com letra maior e mais espaço. Troque as questões por outras mais simples, se precisar.',
      'Em <b>Mais</b> da prova, diga para quem é e marque os recursos (ledor, tempo estendido…).',
      'Mande para a coordenação como qualquer outra avaliação.',
    ],
    tela: '#/provas', perm: 'provas.criar',
  },
  acompanhar: {
    icone: 'lista', titulo: 'Acompanhar as entregas', apoio: 'Quem já entregou, quem está atrasado e as adaptações.',
    passos: [
      'Abra <b>Acompanhamento</b> e escolha o bimestre.',
      'Veja os números do período: aprovadas no prazo, com a coordenação, precisam de ajuste e atrasadas.',
      'Mais abaixo: cada professor, cada turma e as avaliações adaptadas (AEE).',
    ],
    tela: '#/acompanhamento', perm: 'relatorios.ver',
  },
  calendario: {
    icone: 'escola', titulo: 'Definir o calendário e os prazos', apoio: 'Bimestres e a data-limite de cada um.',
    passos: [
      'Abra <b>Configurações</b>, na aba <b>Calendário</b>.',
      'Para cada bimestre, escolha o início, o fim e o <b>prazo de entrega</b> das avaliações.',
      'Clique no botão verde <b>Salvar</b>. A coordenação acompanha as entregas por esse prazo.',
    ],
    tela: '#/config', perm: 'config.gerenciar',
  },
  imprimir: {
    icone: 'impressora', titulo: 'Baixar avaliações aprovadas', apoio: 'Todas as avaliações prontas da escola.',
    passos: [
      'Abra <b>Avaliações prontas</b>. Elas aparecem pela data em que serão aplicadas.',
      'Clique na avaliação e escolha o que sai: a prova, o cartão-resposta ou o gabarito.',
      'Para ter um PDF, escolha <b>Salvar como PDF</b> na janela de impressão.',
    ],
    tela: '#/impressao', perm: 'provas.imprimir',
  },
  cadastrar: {
    icone: 'usuarios', titulo: 'Cadastrar professores', apoio: 'Crie o acesso de cada pessoa da escola.',
    passos: [
      'Abra <b>Usuários</b> e clique em <b>Cadastrar professor(a)</b>.',
      'Escreva o nome, o usuário para entrar e uma senha para o primeiro acesso.',
      'Marque as disciplinas que a pessoa dá aula e clique em <b>Cadastrar</b>.',
      'Esqueceram a senha? Clique em <b>Editar</b> na pessoa e escreva uma nova. Alguém saiu da escola? Desmarque <b>Pode entrar no sistema</b>.',
    ],
    tela: '#/usuarios', perm: 'usuarios.gerenciar',
  },
  cabecalho: {
    icone: 'escola', titulo: 'Configurar o cabeçalho da prova', apoio: 'Nome da escola, imagens e letra da prova.',
    passos: [
      'Abra <b>Configurações</b>, na aba <b>Escola e cabeçalho da prova</b>.',
      'Mude as linhas do topo e as imagens da esquerda e da direita. A prévia mostra como vai sair.',
      'Escolha a letra da prova vendo o exemplo de cada uma.',
      'Clique no botão verde <b>Salvar</b>.',
    ],
    tela: '#/config', perm: 'config.gerenciar',
  },
  copia: {
    icone: 'disco', titulo: 'Fazer a cópia de segurança', apoio: 'Uma vez por semana, para não perder nada.',
    passos: [
      'Abra <b>Configurações</b>, na aba <b>Cópia de segurança</b>.',
      'Clique em <b>Baixar a cópia de segurança</b>.',
      'Guarde o arquivo fora deste computador: pendrive ou nuvem.',
    ],
    tela: '#/config', perm: 'dados.backup',
  },
  permissoes: {
    icone: 'chave', titulo: 'Mudar quem pode fazer o quê', apoio: 'Ex.: deixar a coordenação também incluir questões.',
    passos: [
      'Abra <b>Configurações</b>, na aba <b>Quem pode fazer o quê</b>.',
      'Marque ou desmarque o que cada grupo pode fazer.',
      'Clique no botão verde <b>Salvar</b>.',
    ],
    tela: '#/config', perm: 'config.gerenciar',
  },
};

// tarefas do dia a dia de cada perfil (na ordem de uso)
const DO_PERFIL = {
  // professor: inclui, organiza e gera
  professor: ['enviar', 'escrever', 'prova', 'corrigir', 'minhasProvas', 'gerar', 'adaptada'],
  // coordenação: revisa, acompanha e cuida do banco
  supervisao: ['revisarQuestoes', 'revisarProvas', 'acompanhar', 'todasQuestoes', 'imprimir'],
  // direção: configura e consulta
  direcao: ['acompanhar', 'calendario', 'cadastrar', 'cabecalho', 'copia', 'permissoes'],
};

// links antigos "?passo=..." continuam funcionando
const PASSOS_ANTIGOS = {
  'p-painel': 'enviar', 'p-importar': 'enviar', 'p-questao': 'escrever', 'p-revisao': 'corrigir', 'p-auto': 'prova', 'p-manual': 'prova', 'p-ajustar': 'minhasProvas',
  's-fila': 'revisarQuestoes', 's-questoes': 'revisarQuestoes', 's-provas': 'revisarProvas', 's-reabrir': 'revisarProvas', 's-banco': 'todasQuestoes',
  'd-escola': 'cabecalho', 'd-series': 'cabecalho', 'd-usuarios': 'cadastrar', 'd-permissoes': 'permissoes', 'd-imprimir': 'imprimir', 'd-backup': 'copia',
};

const FAQ = [
  ['A letra está pequena. Dá para aumentar?', 'Sim. Clique no botão <b>[i:ajuda] Assistente</b>, no alto da tela, abra <b>Acessibilidade</b> e escolha <b>A+</b>. Ali também tem <b>alto contraste</b>.'],
  ['Esqueci minha senha. E agora?', 'Peça para a direção. Ela coloca uma senha nova para você. Depois, troque em <b>Minha conta</b>.'],
  ['Mandei uma questão, mas ela não aparece no banco.', 'O banco mostra só as questões <b>aprovadas</b>. Veja em <b>Minhas questões</b>: ela pode estar com a coordenação ou ter voltado para ajuste.'],
  ['A prova que eu estava montando sumiu?', 'Não. Ela fica guardada <b>neste computador</b> até você salvar. Clique em <b>Prova em montagem</b> no menu.'],
  ['Preciso mudar uma prova que já mandei.', 'Se ainda não foi revisada, abra a prova e clique em <b>Retirar da revisão</b>. Se já foi aprovada, peça para a coordenação <b>Reabrir</b>.'],
  ['O sorteio trouxe menos questões do que pedi.', 'Não há questões aprovadas suficientes com aquela escolha. Tente a dificuldade <b>Mista</b> ou marque mais assuntos.'],
  ['Como coloco figuras ou fórmulas?', 'Cole a imagem com <b>Ctrl+V</b> ou use o botão <b>[i:imagem] Imagem</b>. Fórmulas difíceis: cole como imagem.'],
  ['O que é o código BNCC (ex.: EF69AR04)?', 'É a habilidade da Base Nacional Comum Curricular que a questão trabalha. Serve para filtrar questões e montar provas.'],
  ['O que são as versões A, B, C, D?', 'A mesma prova com as questões em ordens diferentes, para evitar cola. O gabarito traz a resposta de cada versão.'],
  ['Saiu a data e o site no topo da folha impressa.', 'Na janela de impressão, abra <b>Mais configurações</b> e desmarque <b>Cabeçalhos e rodapés</b>.'],
];

const podeAlgum = (perm) => !perm || (Array.isArray(perm) ? perm.some(pode) : pode(perm));
const perfilPadrao = () => (DO_PERFIL[estado.eu.perfil] ? estado.eu.perfil : 'professor');

// ---------------------------------------------------------------------------
// Aviso no painel (mantido exportado; não é mais usado pelo Início)
// ---------------------------------------------------------------------------
const chaveBanner = () => 'tutorial-banner-oculto:' + estado.eu.id;
export function bannerTutorial() {
  try { if (localStorage.getItem(chaveBanner())) return ''; } catch { /* mostra o aviso */ }
  return `
    <div class="banner-tutorial">
      <div class="bt-icone">${icone('capelo', { tamanho: '30' })}</div>
      <div class="bt-texto"><strong>Precisa de ajuda?</strong><span>Veja o passo a passo de cada tarefa.</span></div>
      <div class="acoes"><a class="btn btn-caneta" href="#/tutorial">Abrir a ajuda</a><button class="btn btn-fantasma" data-ocultar-banner>Agora não</button></div>
    </div>`;
}
export function ligarBannerTutorial(el) {
  const b = el.querySelector('[data-ocultar-banner]');
  if (!b) return;
  b.onclick = () => {
    try { localStorage.setItem(chaveBanner(), '1'); } catch { /* ignore */ }
    b.closest('.banner-tutorial').remove();
  };
}

// ---------------------------------------------------------------------------
// Tela
// ---------------------------------------------------------------------------
export async function telaTutorial(el, { query = {} } = {}) {
  const minhas = DO_PERFIL[perfilPadrao()].filter((k) => podeAlgum(TAREFAS[k].perm));
  // outras tarefas que o perfil também pode fazer (ex.: coordenação que também faz prova)
  const outras = Object.keys(TAREFAS).filter((k) => !minhas.includes(k) && podeAlgum(TAREFAS[k].perm));
  const pedido = query.passo && (TAREFAS[query.passo] ? query.passo : PASSOS_ANTIGOS[query.passo]);

  const cartao = (k) => {
    const t = TAREFAS[k];
    return `<button type="button" class="g-tarefa" data-tarefa="${k}">
      <span class="acao-ico">${icone(t.icone, { tamanho: 28 })}</span>
      <span class="acao-txt"><strong>${t.titulo}</strong><span>${t.apoio}</span></span>
      <span class="g-tarefa-seta" aria-hidden="true">${icone('avancar')}</span>
    </button>`;
  };

  function lista() {
    el.innerHTML = `
      <div class="cabecalho-pagina"><div><h1>Ajuda</h1><p>O que você quer fazer? Clique e veja o passo a passo.</p></div></div>
      <div class="g-tarefas" id="tarefas">${minhas.map(cartao).join('')}</div>
      ${outras.length ? `
        <details class="mais-opcoes mt" id="outras-tarefas">
          <summary>Outras tarefas <small>que você também pode fazer</small></summary>
          <div class="g-tarefas mt">${outras.map(cartao).join('')}</div>
        </details>` : ''}
      <div class="card g-assist-aviso mt">
        <span class="acao-ico">${icone('ajuda', { tamanho: 28 })}</span>
        <div>
          <h2>Ajuda na hora, em qualquer tela</h2>
          <p>Clique no botão ${icone('ajuda')} <b>Assistente</b>, no alto da tela (no celular, é o ${icone('ajuda')} do topo). Ele explica a tela em que você está, <b>mostra onde clicar</b>, <b>lê em voz alta</b> e tem <b>letra maior</b> e <b>alto contraste</b>.</p>
          <button type="button" class="btn btn-primario" id="abrir-assistente">${icone('ajuda')} Abrir o assistente</button>
        </div>
      </div>
      <div class="card mt">
        <h2>Perguntas frequentes</h2>
        <div class="faq">${FAQ.map(([p, r]) => `<details><summary>${p}</summary><p>${comIcones(r)}</p></details>`).join('')}</div>
      </div>`;
    $$('[data-tarefa]', el).forEach((b) => (b.onclick = () => abrir(b.dataset.tarefa)));
    $('#abrir-assistente', el).onclick = () => assistente.abrir();
  }

  function abrir(k) {
    const t = TAREFAS[k];
    el.innerHTML = `
      <div class="cabecalho-pagina">
        <div><p><button type="button" class="btn btn-fantasma btn-sm g-voltar" id="voltar">${icone('voltar')} Voltar para a ajuda</button></p>
          <h1>${t.titulo}</h1><p>${t.apoio}</p></div>
      </div>
      <div class="card g-passo-a-passo">
        <ol class="g-passos-ajuda">${t.passos.map((p) => `<li><span>${comIcones(p)}</span></li>`).join('')}</ol>
      </div>
      <div class="barra-acao"><span class="suave">Pronto para tentar?</span>
        <div class="acoes">
          <button type="button" class="btn" id="voltar2">${icone('voltar')} Voltar</button>
          <a class="btn btn-caneta btn-grande" id="ir-tela" href="${t.tela}">Ir para essa tela ${icone('avancar')}</a>
        </div>
      </div>`;
    const voltar = () => { lista(); const b = $(`[data-tarefa="${k}"]`, el); if (b) { if (b.closest('details')) b.closest('details').open = true; b.focus(); } };
    $('#voltar', el).onclick = voltar;
    $('#voltar2', el).onclick = voltar;
    $('h1', el).setAttribute('tabindex', '-1');
    $('h1', el).focus();
    window.scrollTo(0, 0);
  }

  if (pedido && TAREFAS[pedido]) abrir(pedido);
  else lista();
}
