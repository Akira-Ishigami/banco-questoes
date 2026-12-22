// Administração: usuários (lista de pessoas em cartões) e configurações em abas simples
// (escola e cabeçalho, disciplinas e assuntos, séries e turmas, permissões, cópia de segurança).
import { api } from '../api.js';
import { esc, $, $$, toast, erro, modal, confirmar, pedirTexto, lerImagem } from '../ui.js';
import { estado, pode, nomeDisciplina, FONTES_PROVA } from '../estado.js';
import { recarregarConfig } from '../nav.js';
import { icone } from '../icones.js';

// perfil em palavras curtas
const PERFIL_CURTO = { professor: 'Professor(a)', supervisao: 'Coordenação', direcao: 'Direção' };
const nomePerfil = (p) => PERFIL_CURTO[p] || (estado.perfis && estado.perfis[p]) || p;
const PERFIL_APOIO = {
  professor: 'Envia questões e faz provas.',
  supervisao: 'Revisa questões e provas.',
  direcao: 'Imprime provas e cuida do sistema.',
};

// fecha os menus "Mais" abertos ao clicar fora deles
let menusLigados = false;
function ligarFecharMenus() {
  if (menusLigados) return;
  menusLigados = true;
  document.addEventListener('click', (e) => document.querySelectorAll('#conteudo details.menu-mais[open]').forEach((d) => {
    if (!d.contains(e.target)) d.open = false;
  }));
}

const iniciais = (nome) => String(nome || '?').trim().split(/\s+/).filter((p) => /^\p{L}/u.test(p)).map((p) => p[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('').toUpperCase();
// sugestão de usuário a partir do nome: "Maria da Silva" -> "maria.silva"
const sugerirLogin = (nome) => {
  const partes = String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  return partes.length === 1 ? partes[0] : partes[0] + '.' + partes[partes.length - 1];
};

// ---------------------------------------------------------------------------
// Usuários
// ---------------------------------------------------------------------------
let filtroPerfil = '';

export async function telaUsuarios(el) {
  const usuarios = (await api.get('/usuarios')).sort((a, b) => a.nome.localeCompare(b.nome));
  const ativos = usuarios.filter((u) => u.ativo);
  const inativos = usuarios.filter((u) => !u.ativo);
  const perfis = Object.keys(estado.perfis);
  if (filtroPerfil && !perfis.includes(filtroPerfil)) filtroPerfil = '';

  const cartaoPessoa = (u) => `
    <li class="g-pessoa ${u.ativo ? '' : 'g-inativa'}">
      <span class="g-avatar" aria-hidden="true">${esc(iniciais(u.nome))}</span>
      <div class="g-pessoa-txt">
        <strong>${esc(u.nome)}${u.id === estado.eu.id ? ' <small>(você)</small>' : ''}</strong>
        <span>${esc(nomePerfil(u.perfil))}${u.disciplinas.length ? ' · ' + u.disciplinas.map((d) => esc(nomeDisciplina(d))).join(', ') : ''}</span>
        ${(u.series || []).length ? `<span class="g-pessoa-series">Séries: ${u.series.map(esc).join(', ')}</span>` : ''}
        <small>Entra com o usuário <b>${esc(u.login)}</b>${u.assistente ? ' · assistente sempre aberto' : ''}</small>
      </div>
      <span class="status ${u.ativo ? 'st-aprovada' : 'st-rascunho'}">${u.ativo ? 'Ativo' : 'Inativo'}</span>
      <button type="button" class="btn" data-id="${u.id}" aria-label="Editar ${esc(u.nome)}">${icone('lapis')} Editar</button>
    </li>`;

  el.innerHTML = `
    <div class="cabecalho-pagina">
      <div><h1>Usuários</h1><p>Quem usa o sistema na escola. Para trocar a senha de alguém, clique em "Editar".</p></div>
      <div class="acoes"><button type="button" class="btn btn-caneta btn-grande" id="novo-usuario">${icone('mais')} Cadastrar professor(a)</button></div>
    </div>
    <div class="g-pilulas" id="filtro-perfil" role="group" aria-label="Mostrar">
      <button type="button" data-perfil="" aria-pressed="${!filtroPerfil}">Todos <span class="g-num">${ativos.length}</span></button>
      ${perfis.map((p) => `<button type="button" data-perfil="${p}" aria-pressed="${filtroPerfil === p}">${p === 'professor' ? 'Professores' : esc(nomePerfil(p))} <span class="g-num">${ativos.filter((u) => u.perfil === p).length}</span></button>`).join('')}
    </div>
    ${ativos.length > 8 ? '<label class="campo g-busca-pessoa"><span class="sr">Procurar pelo nome</span><input type="search" id="busca-pessoa" placeholder="Procurar pelo nome"></label>' : ''}
    <ul class="g-pessoas" id="lista-pessoas">${ativos.map(cartaoPessoa).join('')}</ul>
    <p class="vazio oculto" id="sem-pessoas"><strong>Ninguém encontrado</strong>Tente outro nome ou escolha "Todos".</p>
    ${inativos.length ? `
      <details class="mais-opcoes mt">
        <summary>Pessoas desativadas (${inativos.length}) <small>não conseguem entrar no sistema</small></summary>
        <ul class="g-pessoas mt">${inativos.map(cartaoPessoa).join('')}</ul>
      </details>` : ''}`;

  const filtrar = () => {
    const termo = ($('#busca-pessoa', el)?.value || '').trim().toLowerCase();
    let n = 0;
    $$('#lista-pessoas .g-pessoa', el).forEach((li) => {
      const u = usuarios.find((x) => x.id === li.querySelector('[data-id]').dataset.id);
      const ok = (!filtroPerfil || u.perfil === filtroPerfil) && (!termo || u.nome.toLowerCase().includes(termo) || u.login.includes(termo));
      li.classList.toggle('oculto', !ok);
      if (ok) n++;
    });
    $('#sem-pessoas', el).classList.toggle('oculto', n > 0);
  };
  $('#filtro-perfil', el).onclick = (e) => {
    const b = e.target.closest('[data-perfil]');
    if (!b) return;
    filtroPerfil = b.dataset.perfil;
    $$('[data-perfil]', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    filtrar();
  };
  const busca = $('#busca-pessoa', el);
  if (busca) busca.oninput = filtrar;
  filtrar();

  $('#novo-usuario', el).onclick = () => formUsuario(null);
  $$('[data-id]', el).forEach((b) => (b.onclick = () => formUsuario(usuarios.find((u) => u.id === b.dataset.id))));

  function formUsuario(u) {
    const novo = !u;
    u = u || { nome: '', login: '', perfil: 'professor', disciplinas: [], series: [], ativo: true };
    const seriesDele = u.series || [];
    const discs = estado.disciplinas.filter((d) => d.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome));
    const m = modal({
      titulo: novo ? 'Cadastrar pessoa' : 'Editar ' + u.nome,
      corpo: `
        <form id="fu" autocomplete="off" class="g-form-pessoa">
          <label class="campo"><span>Nome completo</span><input type="text" name="nome" value="${esc(u.nome)}" required></label>
          <label class="campo"><span>Usuário para entrar no sistema</span><input type="text" name="login" value="${esc(u.login)}" placeholder="ex.: maria.silva" required autocapitalize="none" spellcheck="false">
            <small>Só letras minúsculas, números e ponto. Sem espaço.</small></label>
          <label class="campo"><span>${novo ? 'Senha para o primeiro acesso' : 'Nova senha'}</span><input type="password" name="senha" autocomplete="new-password" ${novo ? 'required minlength="6"' : ''}>
            <small>${novo ? 'Pelo menos 6 letras ou números. A pessoa pode trocar depois em "Minha conta".' : 'Deixe em branco para manter a senha de agora.'}</small></label>
          <label class="check g-mostrar-senha"><input type="checkbox" data-ver-senha> Mostrar a senha</label>
          <fieldset class="g-fieldset"><legend>Essa pessoa é</legend>
            <div class="escolhas">${Object.keys(estado.perfis).map((k) => `
              <label><input type="radio" name="perfil" value="${k}" ${u.perfil === k ? 'checked' : ''}>
                <span class="escolha"><strong>${esc(nomePerfil(k))}</strong><small>${PERFIL_APOIO[k] || ''}</small></span></label>`).join('')}
            </div>
          </fieldset>
          <fieldset class="g-fieldset"><legend>Disciplinas que dá aula</legend>
            <div class="g-checks">
              ${discs.map((d) => `<label class="check"><input type="checkbox" name="disc" value="${d.id}" ${u.disciplinas.includes(d.id) ? 'checked' : ''}> ${esc(d.nome)}</label>`).join('')}
            </div>
          </fieldset>
          <fieldset class="g-fieldset"><legend>Séries em que dá aula</legend>
            <div class="g-checks g-checks-series">
              ${estado.series.map((x) => `<label class="check"><input type="checkbox" name="serie" value="${esc(x)}" ${seriesDele.includes(x) ? 'checked' : ''}> ${esc(x)}</label>`).join('') || '<span class="suave">Nenhuma série cadastrada ainda (Configurações › Séries e turmas).</span>'}
            </div>
          </fieldset>
          <div class="g-checks-col">
            <label class="check"><input type="checkbox" name="ativo" ${u.ativo ? 'checked' : ''}> Pode entrar no sistema (ativo)</label>
            <label class="check"><input type="checkbox" name="assistente" ${u.assistente ? 'checked' : ''}> Mostrar o assistente em todas as telas (explica o que fazer e lê em voz alta)</label>
          </div>
        </form>`,
      botoes: [
        { texto: 'Cancelar' },
        {
          texto: novo ? 'Cadastrar' : 'Salvar', classe: 'btn-caneta',
          acao: async (d) => {
            const f = $('#fu', d);
            if (!f.reportValidity()) return false;
            const dados = {
              nome: f.nome.value, login: f.login.value.trim(), perfil: f.perfil.value, senha: f.senha.value, ativo: f.ativo.checked, assistente: f.assistente.checked,
              disciplinas: $$('input[name=disc]:checked', f).map((c) => c.value),
              series: $$('input[name=serie]:checked', f).map((c) => c.value),
            };
            if (novo) await api.post('/usuarios', dados);
            else await api.put('/usuarios/' + u.id, dados);
            await recarregarConfig();
            if (novo) sucessoCadastro(dados);
            else toast('Alterações salvas.', 'ok');
          },
        },
      ],
    });
    const f = $('#fu', m.el);
    // sugere o usuário a partir do nome (só no cadastro novo e enquanto não foi mexido)
    let loginMexido = !novo;
    f.login.addEventListener('input', () => { loginMexido = true; });
    f.nome.addEventListener('input', () => { if (!loginMexido) f.login.value = sugerirLogin(f.nome.value); });
    $('[data-ver-senha]', f).onchange = (e) => { f.senha.type = e.target.checked ? 'text' : 'password'; };
    setTimeout(() => f.nome.focus(), 50);
  }

  function sucessoCadastro(dados) {
    const m = modal({
      titulo: 'Cadastro feito',
      corpo: `
        <div class="tela-sucesso">
          ${icone('checkCirculo', { tamanho: 56 })}
          <h2>${esc(dados.nome)} já pode entrar</h2>
          <p>Entregue para a pessoa o usuário <b>${esc(dados.login)}</b> e a senha que você escolheu.</p>
        </div>`,
      botoes: [
        { texto: 'Fechar' },
        { html: `${icone('mais')} Cadastrar outra pessoa`, classe: 'btn-caneta', acao: () => { setTimeout(() => formUsuario(null), 0); } },
      ],
    });
    return m;
  }
}

// ---------------------------------------------------------------------------
// Configurações
// ---------------------------------------------------------------------------
let abaConfig = null;

export async function telaConfig(el) {
  ligarFecharMenus();
  // quem tem só 'config.ver' (coordenação) abre tudo em modo consulta
  const edita = pode('config.gerenciar');
  const ve = edita || pode('config.ver');
  const abas = [
    ve && ['escola', 'Escola e cabeçalho da prova', 'Estes dados aparecem no topo de todas as provas impressas.'],
    ve && ['disciplinas', 'Disciplinas e assuntos', edita ? 'Aparecem quando o professor cadastra uma questão. Aqui as mudanças são salvas na hora.' : 'Aparecem quando o professor cadastra uma questão.'],
    ve && ['series', 'Séries e turmas', edita ? 'Aparecem ao cadastrar questões e ao fazer provas. Escreva uma por linha.' : 'Aparecem ao cadastrar questões e ao fazer provas.'],
    ve && ['calendario', 'Calendário e prazos', 'Os períodos do ano letivo (bimestres ou trimestres) e até quando as avaliações de cada um devem estar aprovadas.'],
    ve && ['permissoes', 'Quem pode fazer o quê', edita ? 'Marque o que cada grupo de pessoas pode fazer no sistema.' : 'O que cada grupo de pessoas pode fazer no sistema.'],
    pode('dados.backup') && ['dados', 'Cópia de segurança', 'Guarde uma cópia de tudo fora deste computador. Faça isso toda semana.'],
  ].filter(Boolean);
  if (!abas.length) {
    el.innerHTML = '<div class="vazio"><strong>Sem acesso</strong>Seu perfil não pode ver as configurações.</div>';
    return;
  }
  if (!abas.some(([k]) => k === abaConfig)) abaConfig = abas[0][0];
  const atual = abas.find(([k]) => k === abaConfig);
  const consulta = !edita && abaConfig !== 'dados';

  el.innerHTML = `
    <div class="cabecalho-pagina"><div><h1>Configurações</h1><p>${edita ? 'Escolha o que você quer mudar.' : 'Veja como o sistema está configurado.'}</p></div></div>
    <div class="abas g-abas" role="tablist">${abas.map(([k, v]) => `<button type="button" role="tab" data-aba="${k}" aria-selected="${k === abaConfig}" class="${k === abaConfig ? 'ativa' : ''}">${v}</button>`).join('')}</div>
    <p class="g-explica">${atual[2]}</p>
    ${consulta ? `<p class="aviso g-consulta">${icone('cadeado')} Somente consulta: quem altera é a direção.</p>` : ''}
    <div id="aba" role="tabpanel" aria-label="${esc(atual[1])}" class="${consulta ? 'g-so-consulta' : ''}"></div>`;
  $$('[data-aba]', el).forEach((b) => (b.onclick = () => { abaConfig = b.dataset.aba; telaConfig(el); }));
  const alvo = $('#aba', el);
  ({ escola: abaEscola, disciplinas: abaDisciplinas, series: abaSeries, calendario: abaCalendario, permissoes: abaPermissoes, dados: abaDados })[abaConfig](alvo, edita);
}

function abaEscola(el, edita) {
  const e = { ...estado.escola };
  const logoBloco = (k, rotulo) => `
    <div class="g-logo">
      <span class="rotulo">${rotulo}</span>
      <div class="g-logo-caixa"><img id="prev-${k}" src="${esc(e[k] || '')}" alt="" ${e[k] ? '' : 'hidden'}><span id="sem-${k}" class="suave" ${e[k] ? 'hidden' : ''}>Sem imagem</span></div>
      ${edita ? `<div class="flex">
        <label class="btn btn-sm g-arquivo">${icone('imagem')} Trocar imagem<input type="file" accept="image/*" data-logo="${k}" class="sr"></label>
        <button type="button" class="btn btn-sm btn-fantasma" data-tirar="${k}">Tirar imagem</button>
      </div>` : ''}
    </div>`;
  el.innerHTML = `
    <form id="fe"><fieldset class="g-fieldset-limpo" ${edita ? '' : 'disabled'}>
      <div class="card">
        <h2>Cabeçalho da prova</h2>
        <p class="suave">É assim que o topo da prova vai sair no papel:</p>
        <div class="g-cab-previa" id="previa" aria-hidden="true"></div>
        <label class="campo"><span>Linhas do topo da prova (uma por linha)</span><textarea name="cabecalho" rows="4">${esc(e.cabecalho || '')}</textarea></label>
        <label class="campo"><span>Linha do programa (embaixo do cabeçalho)</span><input type="text" name="programa" value="${esc(e.programa || '')}"></label>
        <div class="g-logos">
          ${logoBloco('logoEsquerda', 'Imagem da esquerda')}
          ${logoBloco('logo', 'Imagem da direita')}
        </div>
        <label class="check"><input type="checkbox" name="mostrarLogoPei" ${e.mostrarLogoPei !== false ? 'checked' : ''}>
          Sem imagem na direita, usar a logo do PEI <img src="/img/logo-pei.png" alt="" style="height:26px;vertical-align:middle"></label>
      </div>
      <div class="card">
        <h2>Dados da escola</h2>
        <div class="grade">
          <label class="campo" style="grid-column:1/-1"><span>Nome da escola</span><input type="text" name="nome" value="${esc(e.nome)}"></label>
          <label class="campo"><span>Endereço</span><input type="text" name="endereco" value="${esc(e.endereco)}"></label>
          <label class="campo"><span>Cidade / UF</span><input type="text" name="cidade" value="${esc(e.cidade)}"></label>
          <label class="campo"><span>Telefone</span><input type="text" name="telefone" value="${esc(e.telefone)}"></label>
        </div>
      </div>
      <div class="card">
        <h2>Letra da prova</h2>
        <p class="suave">Escolha a letra das provas impressas. Veja o exemplo de cada uma.</p>
        <div class="fontes-prova">
          ${Object.entries(FONTES_PROVA).map(([k, v]) => `
            <label class="fonte-opcao"><input type="radio" name="fonteProva" value="${k}" ${(e.fonteProva || 'arial') === k ? 'checked' : ''}>
              <span><small>${esc(v.nome)}</small><span class="fonte-amostra" style="font-family:${v.css}">1. Assinale a alternativa correta: a) 3/8 · b) 5/8</span></span></label>`).join('')}
        </div>
      </div>
      <div class="card">
        <h2>Frase no fim da prova</h2>
        <label class="campo"><span class="sr">Frase no fim da prova</span><input type="text" name="rodape" value="${esc(e.rodape)}" placeholder="Ex.: Boa prova!"></label>
      </div>
      ${edita ? `<div class="barra-acao"><span class="suave">Mudou alguma coisa? Clique em Salvar.</span>
        <div class="acoes"><button class="btn btn-caneta btn-grande" id="salvar-escola">${icone('disco')} Salvar</button></div></div>` : ''}
    </fieldset></form>`;
  const f = $('#fe', el);

  const previa = () => {
    const linhas = String(f.cabecalho.value || f.nome.value || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const dir = e.logo || (f.mostrarLogoPei.checked ? '/img/logo-pei.png' : '');
    $('#previa', el).innerHTML = `
      <div class="g-cab-linha">
        <div class="g-cab-logo">${e.logoEsquerda ? `<img src="${esc(e.logoEsquerda)}" alt="">` : ''}</div>
        <div class="g-cab-centro">${linhas.map((l) => `<div>${esc(l)}</div>`).join('') || '<div class="suave">(sem linhas)</div>'}</div>
        <div class="g-cab-logo">${dir ? `<img src="${esc(dir)}" alt="">` : ''}</div>
      </div>
      ${f.programa.value.trim() ? `<div class="g-cab-programa">${esc(f.programa.value)}</div>` : ''}`;
    const fonte = FONTES_PROVA[f.fonteProva.value] || FONTES_PROVA.arial;
    $('#previa', el).style.fontFamily = fonte.css;
  };
  const mostrarLogo = (k) => {
    $('#prev-' + k, el).src = e[k] || '';
    $('#prev-' + k, el).hidden = !e[k];
    $('#sem-' + k, el).hidden = !!e[k];
    previa();
  };
  f.addEventListener('input', previa);
  f.addEventListener('change', previa);
  el.querySelectorAll('[data-logo]').forEach((inp) => {
    const k = inp.dataset.logo;
    inp.onchange = async (ev) => {
      if (!ev.target.files[0]) return;
      try {
        e[k] = await lerImagem(ev.target.files[0], 400);
        mostrarLogo(k);
      } catch (er) { erro(er); } finally { ev.target.value = ''; }
    };
  });
  el.querySelectorAll('[data-tirar]').forEach((b) => {
    b.onclick = () => { e[b.dataset.tirar] = ''; mostrarLogo(b.dataset.tirar); };
  });
  previa();
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!edita) return;
    try {
      await api.put('/config/escola', { nome: f.nome.value, endereco: f.endereco.value, cidade: f.cidade.value, telefone: f.telefone.value, rodape: f.rodape.value, cabecalho: f.cabecalho.value, programa: f.programa.value, logoEsquerda: e.logoEsquerda, logo: e.logo, mostrarLogoPei: f.mostrarLogoPei.checked, fonteProva: f.fonteProva.value });
      await recarregarConfig();
      toast('Pronto! Os dados da escola foram salvos. As próximas provas já saem assim.', 'ok');
    } catch (er) { erro(er); }
  };
}

function abaDisciplinas(el, edita) {
  const discs = [...estado.disciplinas].sort((a, b) => a.nome.localeCompare(b.nome));
  el.innerHTML = `
    ${edita ? `<div class="flex entre g-topo-aba">
      <span class="suave">Clique no nome de um assunto para mudar o nome ou apagar.</span>
      <button type="button" class="btn btn-caneta btn-grande" id="nova-disc">${icone('mais')} Nova disciplina</button>
    </div>` : ''}
    <ul class="g-disciplinas">${discs.map((d) => {
      const ass = estado.assuntos.filter((a) => a.disciplinaId === d.id).sort((a, b) => a.nome.localeCompare(b.nome));
      return `
      <li class="card g-disciplina ${d.ativo === false ? 'g-inativa' : ''}" data-d="${d.id}">
        <div class="flex entre">
          <h3>${esc(d.nome)} ${d.ativo === false ? '<span class="status st-rascunho">Desativada</span>' : ''}</h3>
          ${edita ? `<details class="menu-mais"><summary class="btn btn-sm">Mais</summary><div>
            <button type="button" class="btn" data-acao="renomear">Mudar o nome</button>
            <button type="button" class="btn" data-acao="ativo">${d.ativo === false ? 'Ativar de novo' : 'Desativar'}</button>
          </div></details>` : ''}
        </div>
        <div class="g-assuntos">
          ${ass.map((a) => (edita
            ? `<button type="button" class="g-assunto" data-a="${a.id}" title="Mudar o nome ou apagar">${esc(a.nome)}</button>`
            : `<span class="g-assunto g-assunto-ver">${esc(a.nome)}</span>`)).join('') || '<span class="suave">Nenhum assunto ainda.</span>'}
          ${edita ? `<button type="button" class="btn btn-sm" data-acao="novo-assunto">${icone('mais')} Novo assunto</button>` : ''}
        </div>
      </li>`;
    }).join('') || '<li class="vazio"><strong>Nenhuma disciplina cadastrada.</strong></li>'}</ul>`;
  if (!edita) return;

  $('#nova-disc', el).onclick = async () => {
    const nome = await pedirTexto('Nova disciplina', 'Nome da disciplina', { obrigatorio: true, textoOk: 'Criar' });
    if (!nome) return;
    try { await api.post('/config/disciplinas', { nome }); await recarregarConfig(); toast('Disciplina criada.', 'ok'); } catch (e) { erro(e); }
  };
  el.querySelector('.g-disciplinas').addEventListener('click', async (ev) => {
    const linha = ev.target.closest('[data-d]');
    if (!linha) return;
    const d = estado.disciplinas.find((x) => x.id === linha.dataset.d);
    const etiqueta = ev.target.closest('[data-a]');
    const acao = ev.target.closest('[data-acao]')?.dataset.acao;
    const menu = ev.target.closest('details.menu-mais');
    if (menu && acao) menu.open = false;
    try {
      if (etiqueta) {
        const a = estado.assuntos.find((x) => x.id === etiqueta.dataset.a);
        const nome = await pedirTexto('Assunto', 'Novo nome (para APAGAR o assunto, deixe vazio e confirme)', { valor: a.nome, textoOk: 'Salvar' });
        if (nome === null) return;
        if (nome) await api.put('/config/assuntos/' + a.id, { nome });
        else if (await confirmar('Apagar assunto', `Apagar o assunto <b>${esc(a.nome)}</b>?`, 'Apagar', 'btn-caneta')) await api.del('/config/assuntos/' + a.id);
        else return;
      } else if (acao === 'novo-assunto') {
        const nome = await pedirTexto('Novo assunto de ' + d.nome, 'Nome do assunto', { obrigatorio: true, textoOk: 'Criar' });
        if (!nome) return;
        await api.post('/assuntos', { disciplinaId: d.id, nome });
      } else if (acao === 'renomear') {
        const nome = await pedirTexto('Mudar o nome da disciplina', 'Nome', { valor: d.nome, obrigatorio: true, textoOk: 'Salvar' });
        if (!nome) return;
        await api.put('/config/disciplinas/' + d.id, { nome });
      } else if (acao === 'ativo') {
        await api.put('/config/disciplinas/' + d.id, { ativo: d.ativo === false });
      } else return;
      await recarregarConfig();
      toast('Salvo.', 'ok');
    } catch (e) { erro(e); }
  });
}

function abaSeries(el, edita) {
  if (!edita) {
    const lista = (xs) => (xs.length ? `<ul class="g-lista-ver">${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="suave">Nenhuma cadastrada.</p>');
    el.innerHTML = `
      <div class="g-duas">
        <div class="card"><h3>Séries / anos</h3>${lista(estado.series)}</div>
        <div class="card"><h3>Turmas</h3>${lista(estado.turmas)}</div>
      </div>`;
    return;
  }
  el.innerHTML = `
    <div class="g-duas">
      <div class="card">
        <label class="campo"><span>Séries / anos (uma por linha)</span><textarea id="series" rows="12">${esc(estado.series.join('\n'))}</textarea></label>
      </div>
      <div class="card">
        <label class="campo"><span>Turmas (uma por linha)</span><textarea id="turmas" rows="8">${esc(estado.turmas.join('\n'))}</textarea>
          <small>Exemplo: A, B, C — uma em cada linha.</small></label>
      </div>
    </div>
    <div class="barra-acao"><span class="suave">Mudou alguma coisa? Clique em Salvar.</span>
      <div class="acoes"><button type="button" class="btn btn-caneta btn-grande" id="salvar">${icone('disco')} Salvar</button></div></div>`;
  $('#salvar', el).onclick = async () => {
    try {
      await api.put('/config/series', { series: $('#series', el).value.split('\n') });
      await api.put('/config/turmas', { turmas: $('#turmas', el).value.split('\n') });
      await recarregarConfig();
      toast('Séries e turmas salvas.', 'ok');
    } catch (e) { erro(e); }
  };
}

function abaPermissoes(el, edita) {
  const perfis = Object.keys(estado.perfis);
  const fixas = (estado.permissoesFixas && estado.permissoesFixas.direcao) || [];
  el.innerHTML = `
    <div class="g-perfis">${perfis.map((p) => `
      <fieldset class="card g-perfil-perm">
        <legend><strong>${esc(nomePerfil(p))}</strong></legend>
        <p class="suave">${PERFIL_APOIO[p] || ''}</p>
        <div class="g-checks-col">${Object.entries(estado.catalogoPermissoes).map(([perm, desc]) => {
          const travada = p === 'direcao' && fixas.includes(perm);
          return `<label class="check ${travada ? 'g-travada' : ''}"><input type="checkbox" data-p="${p}" data-perm="${esc(perm)}" ${((estado.permissoesPorPerfil || {})[p] || []).includes(perm) || travada ? 'checked' : ''} ${travada || !edita ? 'disabled' : ''}> ${esc(desc)}${travada ? ' <small>(sempre)</small>' : ''}</label>`;
        }).join('')}</div>
      </fieldset>`).join('')}
    </div>
    ${edita ? `<details class="mais-opcoes mt">
      <summary>Exemplo pronto</summary>
      <p class="mt">Deixar o professor imprimir as próprias provas aprovadas:</p>
      <button type="button" class="btn btn-sm" id="padrao">Marcar "imprimir" para Professor(a)</button>
    </details>
    <div class="barra-acao"><span class="suave">Mudou alguma coisa? Clique em Salvar.</span>
      <div class="acoes"><button type="button" class="btn btn-caneta btn-grande" id="salvar">${icone('disco')} Salvar</button></div></div>` : ''}`;
  if (!edita) return;
  $('#padrao', el).onclick = () => {
    const c = $('input[data-p="professor"][data-perm="provas.imprimir"]', el);
    if (c) c.checked = true;
    toast('Marcado. Agora clique em "Salvar".');
  };
  $('#salvar', el).onclick = async () => {
    const corpo = Object.fromEntries(perfis.map((p) => [p, $$(`input[data-p="${p}"]:checked`, el).map((c) => c.dataset.perm)]));
    try {
      await api.put('/config/permissoes', corpo);
      await recarregarConfig();
      toast('Permissões salvas.', 'ok');
    } catch (e) { erro(e); }
  };
}

// Calendário: períodos do ano letivo com início, fim e prazo de entrega das avaliações
const MAX_PERIODOS = 8;
function abaCalendario(el, edita) {
  const periodos = (estado.calendario || []).map((p) => ({ nome: p.nome || '', inicio: p.inicio || '', fim: p.fim || '', prazo: p.prazo || '' }));
  const dataBr = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');

  if (!edita) {
    el.innerHTML = periodos.length ? `
      <ul class="g-periodos">${periodos.map((p) => `
        <li class="card g-periodo">
          <h3>${esc(p.nome)}</h3>
          <dl class="g-periodo-datas">
            <div><dt>Começa em</dt><dd>${dataBr(p.inicio)}</dd></div>
            <div><dt>Termina em</dt><dd>${dataBr(p.fim)}</dd></div>
            <div class="g-prazo"><dt>Prazo de entrega</dt><dd>${dataBr(p.prazo)}</dd></div>
          </dl>
        </li>`).join('')}</ul>`
      : '<div class="vazio"><strong>Nenhum período cadastrado</strong>A direção ainda não montou o calendário.</div>';
    return;
  }

  const desenhar = () => {
    el.innerHTML = `
      <p class="suave g-topo-aba">O <b>prazo de entrega</b> é a data em que as avaliações do período já devem estar aprovadas pela coordenação. Ele aparece no Acompanhamento.</p>
      <ul class="g-periodos" id="lista-periodos">${periodos.map((p, i) => `
        <li class="card g-periodo" data-i="${i}">
          <div class="g-periodo-topo">
            <label class="campo g-periodo-nome"><span>Nome do período</span><input type="text" data-k="nome" value="${esc(p.nome)}" maxlength="40" placeholder="Ex.: 1º bimestre" required></label>
            <button type="button" class="btn btn-fantasma" data-tirar="${i}" aria-label="Tirar o ${esc(p.nome || 'período ' + (i + 1))}">${icone('fechar')} Tirar</button>
          </div>
          <div class="g-periodo-campos">
            <label class="campo"><span>Começa em</span><input type="date" data-k="inicio" value="${esc(p.inicio)}"></label>
            <label class="campo"><span>Termina em</span><input type="date" data-k="fim" value="${esc(p.fim)}"></label>
            <label class="campo g-prazo"><span>Prazo de entrega</span><input type="date" data-k="prazo" value="${esc(p.prazo)}"></label>
          </div>
        </li>`).join('')}</ul>
      ${periodos.length ? '' : '<div class="vazio"><strong>Nenhum período ainda</strong>Clique em "Adicionar período" para começar.</div>'}
      ${periodos.length < MAX_PERIODOS ? `<button type="button" class="btn btn-grande mt" id="add-periodo">${icone('mais')} Adicionar período</button>` : ''}
      <div class="barra-acao"><span class="suave">Mudou alguma coisa? Clique em Salvar.</span>
        <div class="acoes"><button type="button" class="btn btn-caneta btn-grande" id="salvar-cal">${icone('disco')} Salvar</button></div></div>`;

    $('#lista-periodos', el).addEventListener('input', (e) => {
      const inp = e.target.closest('[data-k]');
      if (!inp) return;
      periodos[Number(inp.closest('[data-i]').dataset.i)][inp.dataset.k] = inp.value;
    });
    $$('[data-tirar]', el).forEach((b) => (b.onclick = () => { periodos.splice(Number(b.dataset.tirar), 1); desenhar(); }));
    const add = $('#add-periodo', el);
    if (add) {
      add.onclick = () => {
        const n = periodos.length + 1;
        const ultimo = periodos[periodos.length - 1];
        const tipo = ultimo && /trimestre/i.test(ultimo.nome) ? 'trimestre' : 'bimestre';
        periodos.push({ nome: `${n}º ${tipo}`, inicio: '', fim: '', prazo: '' });
        desenhar();
        const novo = $(`[data-i="${periodos.length - 1}"] [data-k="inicio"]`, el);
        if (novo) novo.focus();
      };
    }
    $('#salvar-cal', el).onclick = async (ev) => {
      const b = ev.currentTarget;
      for (const [i, p] of periodos.entries()) {
        p.nome = p.nome.trim();
        if (!p.nome) { toast(`Dê um nome ao período ${i + 1}.`, 'erro'); $(`[data-i="${i}"] [data-k="nome"]`, el).focus(); return; }
        if (p.inicio && p.fim && p.fim < p.inicio) { toast(`${p.nome}: a data de fim vem antes do início.`, 'erro'); $(`[data-i="${i}"] [data-k="fim"]`, el).focus(); return; }
      }
      b.disabled = true;
      try {
        estado.calendario = await api.put('/config/calendario', { periodos });
        periodos.splice(0, periodos.length, ...estado.calendario.map((p) => ({ ...p })));
        desenhar();
        toast('Calendário salvo.', 'ok');
      } catch (e) {
        erro(e);
        b.disabled = false;
      }
    };
  };
  desenhar();
}

function abaDados(el) {
  el.innerHTML = `
    <div class="card g-backup">
      <h2>Baixar uma cópia de tudo</h2>
      <p>Usuários, questões, provas e configurações em um arquivo só. Guarde num pendrive ou na nuvem.</p>
      <a class="btn btn-caneta btn-grande" id="baixar-backup" href="/api/backup" download>${icone('baixar')} Baixar a cópia de segurança</a>
    </div>
    <details class="mais-opcoes card mt">
      <summary>Mais opções <small>restaurar uma cópia, importar questões</small></summary>
      <div class="mt">
        <h3>Restaurar uma cópia</h3>
        <p class="suave"><b>Cuidado:</b> troca TODOS os dados de agora pelos da cópia. Todos precisarão entrar de novo.</p>
        <label class="btn g-arquivo">${icone('entrada')} Escolher a cópia (.json)<input type="file" accept=".json,application/json" id="arq-restaurar" class="sr"></label>
        <hr>
        <h3>Importar questões de um arquivo</h3>
        <p class="suave">Arquivo <code>.json</code> no formato <code>{"questoes": [...]}</code> — por exemplo o gerado pelo script <code>tools/importar_smartprof.py</code> a partir do pendrive SmartProfessor. Disciplinas e assuntos que não existirem são criados; as questões entram como <b>aprovadas</b>.</p>
        <label class="btn g-arquivo">${icone('documento')} Escolher o arquivo de questões<input type="file" accept=".json,application/json" id="arq-importar" class="sr"></label>
        <div id="resultado-import" class="mt"></div>
      </div>
    </details>`;

  const lerJson = (arquivo) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { try { resolve(JSON.parse(r.result)); } catch { reject(new Error('O arquivo não é um JSON válido.')); } };
    r.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    r.readAsText(arquivo, 'utf-8');
  });

  $('#arq-restaurar', el).onchange = async (ev) => {
    const arq = ev.target.files[0];
    if (!arq) return;
    try {
      const dados = await lerJson(arq);
      if (!(await confirmar('Restaurar cópia', `Trocar TODOS os dados de agora pela cópia <b>${esc(arq.name)}</b>? Todos serão desconectados.`, 'Restaurar', 'btn-caneta'))) return;
      await api.post('/restaurar', dados);
      toast('Cópia restaurada. Entre novamente.', 'ok');
      setTimeout(() => location.reload(), 1200);
    } catch (e) { erro(e); } finally { ev.target.value = ''; }
  };

  $('#arq-importar', el).onchange = async (ev) => {
    const arq = ev.target.files[0];
    if (!arq) return;
    const out = $('#resultado-import', el);
    try {
      const dados = await lerJson(arq);
      const n = Array.isArray(dados.questoes) ? dados.questoes.length : 0;
      if (!n) throw new Error('Nenhuma questão encontrada no arquivo (esperado {"questoes": [...]}).');
      if (!(await confirmar('Importar questões', `Importar <b>${n}</b> questões de <b>${esc(arq.name)}</b>?`, 'Importar'))) return;
      out.innerHTML = '<p class="suave">Importando…</p>';
      const r = await api.post('/questoes/importar', dados);
      await recarregarConfig(); // redesenha a tela (novas disciplinas/assuntos)
      modal({
        titulo: 'Importação concluída',
        corpo: `<div class="tela-sucesso">${icone('checkCirculo', { tamanho: 56 })}
          <h2>${r.criadas} ${r.criadas === 1 ? 'questão importada' : 'questões importadas'}</h2>
          <p>${r.ignoradas ? `${r.ignoradas} ficaram de fora.` : 'Elas já estão no banco de questões.'}</p></div>
          ${r.erros.length ? `<p class="suave">Primeiros problemas encontrados:</p><ul>${r.erros.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`,
        botoes: [{ texto: 'Fechar' }, { texto: 'Ver no banco', classe: 'btn-caneta', acao: () => { location.hash = '/banco'; } }],
      });
    } catch (e) { out.innerHTML = ''; erro(e); } finally { ev.target.value = ''; }
  };
}
