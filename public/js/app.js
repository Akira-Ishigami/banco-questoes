// Ponto de entrada: login, layout, roteamento e painel inicial.
import { api } from './api.js';
import { esc, $, toast, erro } from './ui.js';
import { estado, carregarBootstrap, pode, badge, nomeDisciplina, nomeUsuario, montagem, TIPOS_PROVA } from './estado.js';
import { guarda, ir, transferencia } from './nav.js';
import { icone } from './icones.js';
import { carregarBncc } from './bncc.js';
import { telaBanco } from './telas/banco.js';
import { telaQuestaoForm } from './telas/questao-form.js';
import { telaImportarQuestoes } from './telas/questoes-importar.js';
import { telaProvas, telaProvaDetalhe } from './telas/provas.js';
import { telaProvaNova, telaProvaEditor } from './telas/prova-montar.js';
import { telaRevisao } from './telas/revisao.js';
import { telaImpressao, telaFilaImpressao } from './telas/impressao.js';
import { telaUsuarios, telaConfig } from './telas/admin.js';
import { telaTutorial } from './telas/tutorial.js';
import { telaAcompanhamento } from './telas/acompanhamento.js';
import { assistente } from './assistente.js';

const app = document.getElementById('app');

const ROTAS = [
  { re: /^\/$/, tela: telaPainel, titulo: 'Início' },
  { re: /^\/banco$/, tela: telaBanco, titulo: 'Banco de questões' },
  { re: /^\/questoes\/nova$/, tela: telaQuestaoForm, perm: 'questoes.criar', titulo: 'Escrever questão' },
  { re: /^\/questoes\/importar$/, tela: telaImportarQuestoes, perm: 'questoes.criar', titulo: 'Enviar questões' },
  { re: /^\/questoes\/([\w-]+)\/editar$/, tela: telaQuestaoForm, titulo: 'Editar questão' },
  { re: /^\/provas$/, tela: telaProvas, titulo: 'Provas' },
  { re: /^\/provas\/nova$/, tela: telaProvaNova, perm: 'provas.criar', titulo: 'Nova prova' },
  { re: /^\/provas\/montar$/, tela: telaProvaEditor, perm: 'provas.criar', titulo: 'Prova em montagem' },
  { re: /^\/provas\/([\w-]+)$/, tela: telaProvaDetalhe, titulo: 'Prova' },
  { re: /^\/imprimir\/([\w-]+)$/, tela: telaImpressao, semLayout: true, titulo: 'Impressão' },
  { re: /^\/revisao$/, tela: telaRevisao, titulo: 'Revisar' },
  { re: /^\/impressao$/, tela: telaFilaImpressao, perm: 'provas.imprimir', titulo: 'Avaliações prontas' },
  { re: /^\/acompanhamento$/, tela: telaAcompanhamento, perm: 'relatorios.ver', titulo: 'Acompanhamento' },
  { re: /^\/usuarios$/, tela: telaUsuarios, perm: 'usuarios.gerenciar', titulo: 'Usuários' },
  { re: /^\/config$/, tela: telaConfig, titulo: 'Configurações' },
  { re: /^\/conta$/, tela: telaConta, titulo: 'Minha conta' },
  { re: /^\/tutorial$/, tela: telaTutorial, titulo: 'Ajuda' },
];

function lerHash() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [caminho, qs] = h.split('?');
  return { caminho, query: Object.fromEntries(new URLSearchParams(qs || '')) };
}

let hashAnterior = location.hash;
async function rotear() {
  if (guarda.sujo && guarda.sujo() && location.hash !== hashAnterior) {
    if (!window.confirm('Há alterações não salvas. Sair mesmo assim?')) {
      history.replaceState(null, '', hashAnterior || '#/');
      return;
    }
  }
  guarda.sujo = null;
  hashAnterior = location.hash;
  if (!estado.eu) return;
  const { caminho, query } = lerHash();
  const rota = ROTAS.find((r) => r.re.test(caminho));
  if (!rota) return ir('/');
  if (rota.perm && !pode(rota.perm)) {
    toast('Seu perfil não tem acesso a essa tela.', 'erro');
    return ir('/');
  }
  const params = caminho.match(rota.re).slice(1);
  let alvo;
  if (rota.semLayout) {
    app.innerHTML = '<div id="conteudo"></div>';
    alvo = $('#conteudo');
    assistente.mudouTela(caminho);
  } else {
    if (!$('.shell')) montarLayout();
    alvo = $('#conteudo');
    marcarMenu(caminho, query);
    fecharMenu();
    assistente.mudouTela(caminho);
  }
  alvo.innerHTML = '<div class="carregando">Carregando…</div>';
  window.scrollTo(0, 0);
  try {
    await rota.tela(alvo, { params, query });
  } catch (e) {
    alvo.innerHTML = `<div class="vazio"><strong>Não foi possível abrir esta tela</strong>${esc(e.message)}</div>`;
    if (e.status !== 401) console.error(e);
  }
  // título da aba: nome da tela; no detalhe da prova, o próprio nome da prova
  const h1 = alvo.querySelector('h1');
  const nomeTela = (rota.titulo === 'Prova' && h1 && h1.textContent.trim()) || rota.titulo;
  document.title = (nomeTela ? nomeTela + ' · ' : '') + 'Banco de Questões';
  atualizarContadores();
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------
const LOGO_PEI = '<img src="/img/logo-pei.png" alt="PEI — Programa de Educação Integral">';

// Menu curto: só o que cada perfil usa no dia a dia, na ordem de uso.
function itensMenu() {
  const temProvas = pode('provas.criar') || pode('provas.ver_todas') || pode('provas.revisar') || pode('provas.imprimir');
  const itens = {
    inicio: { href: '#/', rotulo: 'Início', icone: 'casa' },
    enviar: pode('questoes.criar') && { href: '#/questoes/importar', rotulo: 'Enviar questões', icone: 'documento', grupo: 'banco' },
    minhas: pode('questoes.criar') && { href: '#/banco?escopo=minhas', rotulo: 'Minhas questões', icone: 'lapis', id: 'minhas', grupo: 'banco' },
    banco: { href: '#/banco', rotulo: 'Banco de questões', icone: 'camadas', grupo: 'banco' },
    nova: pode('provas.criar') && { href: '#/provas/nova', rotulo: 'Gerar prova', icone: 'mais', grupo: 'gerador' },
    montar: pode('provas.criar') && { href: '#/provas/montar', rotulo: 'Prova em montagem', icone: 'lista', id: 'montar', soComItens: true, grupo: 'gerador' },
    provas: temProvas && { href: '#/provas', rotulo: pode('provas.ver_todas') ? 'Provas da escola' : 'Minhas provas', icone: 'entrada', grupo: 'gerador' },
    revisar: (pode('questoes.revisar') || pode('provas.revisar')) && { href: '#/revisao', rotulo: 'Revisar', icone: 'checkCirculo', id: 'revisao' },
    imprimir: pode('provas.imprimir') && { href: '#/impressao', rotulo: 'Avaliações prontas', icone: 'impressora', id: 'impressao' },
    acompanhar: pode('relatorios.ver') && { href: '#/acompanhamento', rotulo: 'Acompanhamento', icone: 'lista' },
    usuarios: pode('usuarios.gerenciar') && { href: '#/usuarios', rotulo: 'Usuários', icone: 'usuarios' },
    config: (pode('config.gerenciar') || pode('config.ver') || pode('dados.backup')) && { href: '#/config', rotulo: 'Configurações', icone: 'escola' },
    ajuda: { href: '#/tutorial', rotulo: 'Ajuda', icone: 'ajuda' },
  };
  const ordem = {
    // professor: inclui questões, organiza e gera as avaliações
    professor: ['inicio', 'enviar', 'minhas', 'banco', 'nova', 'montar', 'provas', 'revisar', 'acompanhar', 'imprimir', 'usuarios', 'config', 'ajuda'],
    // coordenação: revisa, acompanha as entregas e cuida do banco de questões
    supervisao: ['inicio', 'revisar', 'acompanhar', 'banco', 'enviar', 'minhas', 'nova', 'montar', 'provas', 'imprimir', 'usuarios', 'config', 'ajuda'],
    // direção: visão geral, acessos e configurações
    direcao: ['inicio', 'acompanhar', 'revisar', 'banco', 'provas', 'imprimir', 'usuarios', 'config', 'ajuda'],
  }[estado.eu.perfil] || Object.keys(itens);
  return ordem.map((k) => itens[k]).filter(Boolean);
}

// insere o nome da área (Banco de questões / Gerador) antes de cada grupo de itens do menu
const AREAS = { banco: 'Banco de questões', gerador: 'Gerador de provas' };
function comAreas(itens) {
  const r = [];
  let ultimo = null;
  for (const i of itens) {
    if ((i.grupo || null) !== ultimo) { r.push({ area: i.grupo ? AREAS[i.grupo] : 'Mais' }); ultimo = i.grupo || null; }
    r.push(i);
  }
  return r[0] && r[0].area === 'Mais' ? r.slice(1) : r;
}

function montarLayout() {
  const eu = estado.eu;
  app.innerHTML = `
  <div class="shell">
    <header class="topo">
      <div class="topo-linha">
        <button class="btn btn-fantasma btn-icone topo-abrir-menu" id="abrir-menu" aria-label="Abrir menu" aria-controls="menu-lateral" aria-expanded="false">${icone('menu', { tamanho: '24' })}</button>
        <a href="#/" class="topo-marca">${LOGO_PEI}<span><strong>Banco de Questões</strong><small>${esc(estado.escola.nome || '')}</small></span></a>
        <div class="topo-direita">
          <button class="btn topo-assist" id="topo-assistente" aria-label="Abrir o assistente">${icone('ajuda')}<span>Assistente</span></button>
          <details class="menu-mais topo-usuario">
            <summary class="btn btn-fantasma" aria-label="Menu da conta"><span class="avatar" aria-hidden="true">${esc(String(eu.nome || '?').trim().charAt(0).toUpperCase())}</span><span class="nome">${esc(String(eu.nome || '').split(' ')[0])}</span></summary>
            <div><a class="btn" href="#/conta">Minha conta</a><button class="btn" id="sair">Sair</button></div>
          </details>
        </div>
      </div>
      <nav class="lateral" id="menu-lateral" aria-label="Menu principal">
        <button class="fechar-menu" id="fechar-menu" aria-label="Fechar menu">${icone('fechar')}</button>
        <button type="button" class="lateral-marca" id="marca-menu" aria-controls="menu-lateral">${LOGO_PEI}<span><strong>Banco de Questões</strong><small>${esc(estado.escola.nome || '')}</small></span></button>
        ${comAreas(itensMenu()).map((i) => i.area ? `<span class="menu-area">${i.area}</span>` : `<a href="${i.href}" ${i.id ? `data-id="${i.id}"` : ''} ${i.soComItens ? 'class="oculto" data-so-com-itens' : ''}>${icone(i.icone)}<span class="rotulo-menu">${i.rotulo}</span><span class="contador oculto"></span></a>`).join('')}
      </nav>
    </header>
    <div class="fundo-menu" id="fundo-menu"></div>
    <main class="principal">
      <div id="conteudo"></div>
    </main>
  </div>`;
  // fecha o menu da conta ao clicar em outro lugar
  document.addEventListener('click', (e) => { const m = $('.topo-usuario'); if (m && m.open && !m.contains(e.target)) m.open = false; });
  $('#sair').onclick = sair;
  // ☰ do topo: só no celular (abre a gaveta)
  $('#abrir-menu').onclick = abrirMenu;
  $('#fechar-menu').onclick = fecharMenu;
  $('#fundo-menu').onclick = fecharMenu;
  $('#topo-assistente').onclick = () => assistente.abrir();
  aplicarMenuRecolhido(lerMenuRecolhido());
  // símbolo da escola no menu lateral: recolhe/expande (computador)
  $('#marca-menu').onclick = alternarMenuRecolhido;
  assistente.montar();
}

function alternarMenuRecolhido() {
  const recolher = !document.body.classList.contains('menu-recolhido');
  aplicarMenuRecolhido(recolher);
  try { localStorage.setItem('menu-recolhido', recolher ? '1' : '0'); } catch { /* sem armazenamento: vale só agora */ }
}

// ---------- recolher / expandir o menu lateral (computador) ----------
function lerMenuRecolhido() {
  try { return localStorage.getItem('menu-recolhido') === '1'; } catch { return false; }
}
function aplicarMenuRecolhido(recolhido) {
  document.body.classList.toggle('menu-recolhido', recolhido);
  const marca = $('#marca-menu');
  if (marca) {
    marca.setAttribute('aria-expanded', String(!recolhido));
    marca.setAttribute('aria-label', recolhido ? 'Expandir o menu' : 'Recolher o menu');
    marca.title = recolhido ? 'Clique para expandir o menu' : 'Clique para recolher o menu';
  }
  // recolhido: o nome de cada tela aparece ao passar o mouse
  document.querySelectorAll('.lateral a:not(.lateral-marca)').forEach((a) => {
    a.title = recolhido ? (a.querySelector('.rotulo-menu')?.textContent || '') : '';
  });
}

// ---------- menu lateral no celular ----------
function abrirMenu() {
  $('.lateral').classList.add('aberta');
  $('#fundo-menu').classList.add('visivel');
  document.body.classList.add('menu-aberto');
  $('#abrir-menu').setAttribute('aria-expanded', 'true');
  setTimeout(() => $('.lateral a.ativo, .lateral a')?.focus(), 50);
}
function fecharMenu() {
  if (!$('.lateral')) return;
  $('.lateral').classList.remove('aberta');
  $('#fundo-menu').classList.remove('visivel');
  document.body.classList.remove('menu-aberto');
  $('#abrir-menu')?.setAttribute('aria-expanded', 'false');
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenu(); });

function marcarMenu(caminho, query) {
  const atual = '#' + caminho + (query.escopo ? '?escopo=' + query.escopo : '');
  document.querySelectorAll('.lateral a[href]:not(.lateral-marca)').forEach((a) => a.classList.toggle('ativo', a.getAttribute('href') === atual));
}

function definirContador(id, n) {
  const el = document.querySelector(`.lateral a[data-id="${id}"] .contador`);
  if (!el) return;
  el.textContent = n;
  el.classList.toggle('oculto', !n);
  // "Prova em montagem" só aparece no menu quando há uma prova sendo montada
  const link = el.closest('a');
  if (link.hasAttribute('data-so-com-itens')) link.classList.toggle('oculto', !n);
}

async function atualizarContadores() {
  if (!$('.shell')) return;
  definirContador('montar', montagem.ler().itens.length);
  try {
    const r = await api.get('/resumo');
    definirContador('revisao', r.questoesEmRevisao + r.provasEmRevisao);
    definirContador('impressao', r.filaImpressao);
    definirContador('minhas', r.minhasDevolvidas);
  } catch { /* contadores são opcionais */ }
}
window.addEventListener('montagem-mudou', () => definirContador('montar', montagem.ler().itens.length));
// depois de uma ação (aprovar, devolver, mandar...) os números do menu se atualizam
let esperaContadores;
window.addEventListener('aviso', (e) => { if (e.detail.tipo === 'ok') { clearTimeout(esperaContadores); esperaContadores = setTimeout(atualizarContadores, 300); } });

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------
function telaLogin() {
  assistente.desmontar();
  // o nome da escola só é conhecido depois de entrar; antes disso, mostra o programa
  const escola = (estado.escola && estado.escola.nome) || 'Programa de Educação Integral';
  app.innerHTML = `
  <div class="login g-login">
    <form id="form-login" class="login-cartao g-login-cartao" novalidate>
      <div class="login-logo">${LOGO_PEI}</div>
      <h1>Banco de Questões</h1>
      <p class="g-login-escola">${esc(escola)}</p>
      <label class="campo"><span>Usuário</span><input type="text" name="login" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus></label>
      <label class="campo"><span>Senha</span><input type="password" name="senha" autocomplete="current-password" required></label>
      <label class="check g-login-ver"><input type="checkbox" id="ver-senha"> Mostrar a senha</label>
      <p class="g-login-erro" id="login-erro" role="alert"></p>
      <button class="btn btn-caneta btn-grande g-login-entrar">Entrar</button>
      <p class="g-login-ajuda">Esqueceu a senha? Peça para a direção da escola.</p>
    </form>
  </div>`;
  const f = $('#form-login');
  const msg = $('#login-erro');
  $('#ver-senha').onchange = (e) => { f.senha.type = e.target.checked ? 'text' : 'password'; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    msg.textContent = '';
    if (!f.login.value.trim() || !f.senha.value) {
      msg.textContent = 'Escreva o seu usuário e a sua senha.';
      (f.login.value.trim() ? f.senha : f.login).focus();
      return;
    }
    const botao = f.querySelector('.g-login-entrar');
    botao.disabled = true;
    botao.textContent = 'Entrando…';
    try {
      await api.post('/login', { login: f.login.value.trim(), senha: f.senha.value });
      await iniciar();
    } catch (er) {
      msg.textContent = er && er.message ? er.message : 'Não foi possível entrar.';
      botao.disabled = false;
      botao.textContent = 'Entrar';
      f.senha.focus();
    }
  };
}

async function sair() {
  await api.post('/logout').catch(() => {});
  estado.eu = null;
  telaLogin();
}

window.addEventListener('sessao-expirada', () => {
  if (!estado.eu) return;
  estado.eu = null;
  toast('Sua sessão expirou. Entre novamente.', 'erro');
  telaLogin();
});

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------
async function telaPainel(el) {
  const [r, ps] = await Promise.all([api.get('/resumo'), api.get('/provas')]);
  const eu = estado.eu;
  const minhasP = ps.filter((p) => p.autorId === eu.id);
  const m = montagem.ler();
  const primeiroNome = String(eu.nome || '').split(' ')[0];
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  // grandes botões "o que você quer fazer?" — cada perfil vê só os seus
  const botao = (href, ic, titulo, texto, numero) => `
    <a class="acao-grande" href="${href}">
      <span class="acao-ico">${icone(ic, { tamanho: 28 })}</span>
      <span class="acao-txt"><strong>${titulo}</strong><span>${texto}</span></span>
      ${numero ? `<span class="acao-num">${numero}</span>` : ''}
    </a>`;
  const acoes = []; // direção: atalhos; demais: área "Banco de questões"
  const gerador = []; // área "Gerador de provas"
  let revisarHtml = '';
  if (eu.perfil === 'direcao') {
    if (pode('relatorios.ver')) acoes.push(botao('#/acompanhamento', 'lista', 'Acompanhamento', 'Avaliações por turma e cumprimento do calendário'));
    if (pode('provas.imprimir')) acoes.push(botao('#/impressao', 'impressora', 'Avaliações prontas', r.filaImpressao ? plural(r.filaImpressao, 'avaliação aprovada', 'avaliações aprovadas') : 'Nenhuma avaliação aprovada', r.filaImpressao));
    if (pode('provas.ver_todas')) acoes.push(botao('#/provas', 'entrada', 'Provas da escola', 'Consultar todas as avaliações'));
    if (pode('usuarios.gerenciar')) acoes.push(botao('#/usuarios', 'usuarios', 'Usuários', 'Professores e senhas'));
    if (pode('config.gerenciar')) acoes.push(botao('#/config', 'escola', 'Configurações', 'Escola, cabeçalho, séries'));
  } else {
    const revisar = r.questoesEmRevisao + r.provasEmRevisao;
    const gestao = [];
    if (pode('questoes.revisar') || pode('provas.revisar')) gestao.push(botao('#/revisao', 'checkCirculo', 'Revisar', revisar ? plural(revisar, 'item esperando', 'itens esperando') : 'Nada esperando revisão', revisar));
    if (pode('relatorios.ver')) gestao.push(botao('#/acompanhamento', 'lista', 'Acompanhamento', 'Entregas por professor e turma, prazos e adaptações'));
    if (gestao.length) revisarHtml = `<div class="acoes-grandes painel-revisar">${gestao.join('')}</div>`;
    if (pode('questoes.criar')) acoes.push(botao('#/banco?escopo=minhas', 'lapis', 'Minhas questões', r.minhasDevolvidas ? plural(r.minhasDevolvidas, 'precisa de ajuste', 'precisam de ajuste') : plural(r.minhasQuestoes, 'questão', 'questões'), r.minhasDevolvidas));
    acoes.push(botao('#/banco', 'camadas', 'Ver o banco de questões', 'As questões aprovadas da escola'));
    if (pode('provas.criar')) gerador.push(m.itens.length
      ? botao('#/provas/montar', 'lista', 'Continuar a prova', plural(m.itens.length, 'questão escolhida', 'questões escolhidas'))
      : botao('#/provas/nova', 'mais', 'Gerar prova', 'O sistema sorteia do banco ou você escolhe'));
    if (r.prontasParaGerar) gerador.push(botao('#/provas', 'impressora', 'Gerar avaliações aprovadas', plural(r.prontasParaGerar, 'pronta para gerar', 'prontas para gerar'), r.prontasParaGerar));
    if (pode('provas.criar') || pode('provas.ver_todas')) gerador.push(botao('#/provas', 'entrada', pode('provas.ver_todas') ? 'Provas da escola' : 'Minhas provas', pode('provas.gerar') ? 'Ver, gerar e acompanhar' : 'Ver e acompanhar'));
  }
  // atalhos para os outros tipos (simulado, reforço…): todos usam o mesmo banco de questões
  const outrosTipos = pode('provas.criar') && !m.itens.length ? TIPOS_PROVA.filter((t) => t !== 'Prova') : [];
  const soltarHtml = pode('questoes.criar') ? `
      <label class="imp-soltar painel-enviar" id="painel-soltar">
        <input type="file" accept=".docx,.txt" multiple hidden>
        ${icone('documento', { tamanho: 32 })}
        <strong>Enviar questões</strong>
        <span>Solte aqui o arquivo do Word com as questões ou clique para escolher.</span>
      </label>` : '';

  const recentes = (eu.perfil === 'professor' ? minhasP : ps).slice().sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm)).slice(0, 3);

  el.innerHTML = `
    <div class="cabecalho-pagina"><div><h1>Olá, ${esc(primeiroNome)}</h1><p class="suave">O que você quer fazer?</p></div></div>
    ${eu.perfil === 'direcao' ? `<div class="acoes-grandes">${acoes.join('')}</div>` : `
      ${revisarHtml}
      <section class="painel-area" aria-labelledby="area-banco">
        <h2 id="area-banco" class="painel-area-titulo">${icone('camadas')} Banco de questões</h2>
        <p class="suave">Aqui ficam guardadas as questões. A coordenação aprova antes de entrarem nas provas.</p>
        ${soltarHtml}
        <div class="acoes-grandes">${acoes.join('')}</div>
      </section>
      ${gerador.length ? `
      <section class="painel-area" aria-labelledby="area-gerador">
        <h2 id="area-gerador" class="painel-area-titulo">${icone('mais')} Gerador de provas</h2>
        <p class="suave">Provas, simulados, reforço e listas montados com as questões aprovadas do banco.</p>
        <div class="acoes-grandes">${gerador.join('')}</div>
        ${outrosTipos.length ? `<div class="painel-tipos"><span class="suave">Gerar também:</span>${outrosTipos.map((t) => `<a class="btn" href="#/provas/nova?tipo=${encodeURIComponent(t)}">${esc(t)}</a>`).join('')}</div>` : ''}
      </section>` : ''}`}
    ${recentes.length ? `
      <div class="card painel-recentes">
        <div class="flex entre"><h3 style="margin:0">${eu.perfil === 'professor' ? 'Suas últimas provas' : 'Últimas provas'}</h3><a href="#/provas" class="suave">Ver todas</a></div>
        <ul class="lista-simples">${recentes.map((p) => `
          <li><a href="#/provas/${p.id}">${esc(p.titulo)}</a><small>${esc(nomeDisciplina(p.disciplinaId))} · ${esc(p.serie)}</small>${badge(p.status)}</li>`).join('')}</ul>
      </div>` : ''}`;
  const soltar = $('#painel-soltar', el);
  if (soltar) {
    const enviar = (files) => { if (files && files.length) { transferencia.arquivos = [...files]; ir('/questoes/importar'); } };
    soltar.querySelector('input').onchange = (e) => enviar(e.target.files);
    soltar.addEventListener('dragover', (e) => { e.preventDefault(); soltar.classList.add('sobre'); });
    soltar.addEventListener('dragleave', () => soltar.classList.remove('sobre'));
    soltar.addEventListener('drop', (e) => { e.preventDefault(); soltar.classList.remove('sobre'); enviar(e.dataTransfer.files); });
  }
}

// ---------------------------------------------------------------------------
// Minha conta
// ---------------------------------------------------------------------------
async function telaConta(el) {
  const eu = estado.eu;
  const perfil = { professor: 'Professor(a)', supervisao: 'Coordenação', direcao: 'Direção' }[eu.perfil] || (estado.perfis || {})[eu.perfil] || '';
  el.innerHTML = `
    <div class="cabecalho-pagina"><div><h1>Minha conta</h1><p>${esc(eu.nome)}${perfil ? ' · ' + esc(perfil) : ''} · usuário <b>${esc(eu.login || '')}</b></p></div></div>
    <div class="g-conta">
      <div class="card" id="cartao-senha">
        <h2>Trocar a senha</h2>
        <form id="f-senha">
          <label class="campo"><span>Senha de agora</span><input type="password" name="atual" required autocomplete="current-password"></label>
          <label class="campo"><span>Nova senha</span><input type="password" name="nova" required minlength="6" autocomplete="new-password">
            <small>Pelo menos 6 letras ou números.</small></label>
          <label class="campo"><span>Repita a nova senha</span><input type="password" name="nova2" required autocomplete="new-password"></label>
          <label class="check g-login-ver"><input type="checkbox" id="ver-senhas"> Mostrar as senhas</label>
          <p class="g-login-erro" id="senha-erro" role="alert"></p>
          <button class="btn btn-caneta btn-grande" id="salvar-senha">Salvar a nova senha</button>
        </form>
      </div>
      <div class="card g-conta-ajuda">
        <h2>Precisa de ajuda?</h2>
        <p>O assistente explica cada tela, mostra onde clicar, lê em voz alta e deixa a letra maior.</p>
        <div class="flex">
          <button type="button" class="btn btn-primario" id="abrir-assistente">${icone('ajuda')} Abrir o assistente</button>
          <a class="btn" href="#/tutorial">Ver a ajuda</a>
        </div>
        <details class="mais-opcoes mt">
          <summary>O que eu posso fazer no sistema</summary>
          <ul class="mt">${eu.permissoes.map((p) => `<li>${esc(estado.catalogoPermissoes[p])}</li>`).join('')}</ul>
        </details>
      </div>
    </div>`;
  $('#abrir-assistente', el).onclick = () => assistente.abrir();
  const f = $('#f-senha', el);
  const msg = $('#senha-erro', el);
  $('#ver-senhas', el).onchange = (e) => ['atual', 'nova', 'nova2'].forEach((n) => (f[n].type = e.target.checked ? 'text' : 'password'));
  f.onsubmit = async (e) => {
    e.preventDefault();
    msg.textContent = '';
    if (f.nova.value !== f.nova2.value) { msg.textContent = 'A nova senha e a repetição não estão iguais.'; f.nova2.focus(); return; }
    try {
      await api.post('/minha-senha', { atual: f.atual.value, nova: f.nova.value });
      $('#cartao-senha', el).innerHTML = `
        <div class="tela-sucesso">
          ${icone('checkCirculo', { tamanho: 56 })}
          <h2>Senha trocada</h2>
          <p>Da próxima vez que entrar, use a nova senha.</p>
          <div class="flex"><a class="btn btn-caneta btn-grande" href="#/">Voltar ao início</a></div>
        </div>`;
    } catch (er) { msg.textContent = er && er.message ? er.message : 'Não foi possível trocar a senha.'; }
  };
}

// ---------------------------------------------------------------------------
async function iniciar() {
  try {
    await Promise.all([carregarBootstrap(), carregarBncc()]);
  } catch (e) {
    if (e.status === 401) return telaLogin();
    app.innerHTML = `<div class="vazio" style="margin:40px"><strong>Servidor indisponível</strong>${esc(e.message)}</div>`;
    return;
  }
  app.innerHTML = '';
  hashAnterior = location.hash;
  rotear();
}

// recarrega dados de configuração (após editar disciplinas, escola etc.) — ver nav.js
window.addEventListener('recarregar-config', async (e) => {
  try {
    await carregarBootstrap();
    app.innerHTML = '';
    await rotear();
  } finally {
    e.detail && e.detail();
  }
});

window.addEventListener('hashchange', rotear);
iniciar();
