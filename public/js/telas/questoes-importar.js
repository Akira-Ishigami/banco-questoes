// Enviar questões por arquivo: o professor manda o documento do Word (ou cola o texto),
// o sistema separa questões, alternativas e respostas, e o professor só confere e salva.
// Fluxo em passos: 1. envie o arquivo  2. para quem são  3. confira  -> tela de sucesso.
import { api } from '../api.js';
import { esc, $, $$, toast, erro, confirmar, lerImagem, editorHtml, ativarEditores, valorEditor, textoPuro, sanitizar, LETRAS, dataBR } from '../ui.js';
import { estado, disciplinasAtivas, assuntosDa, nomeDisciplina, DIFICULDADE, ORIGENS } from '../estado.js';
import { icone } from '../icones.js';
import { guarda, transferencia } from '../nav.js';
import { lerDocx, linhasDeTexto, separarQuestoes, pistasDoCabecalho } from '../leitor-questoes.js';

const RE_BNCC = /^(EF\d{2}[A-Z]{2}\d{2}|EI\d{2}[A-Z]{2}\d{2}|EM13[A-Z]{3}\d{3})$/;
const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const lerCodigos = (txt) => String(txt || '').toUpperCase().split(/[\s,;]+/).map((c) => c.replace(/[^A-Z0-9]/g, '')).filter(Boolean);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const APOIO_DIFICULDADE = { 1: 'Questões simples e diretas', 2: 'Pedem um pouco mais de atenção', 3: 'Para desafiar a turma' };

// pendências que impedem salvar a questão (frases curtas, mostradas em amarelo na própria questão)
function pendencias(it) {
  const p = [];
  if (!textoPuro(it.enunciado) && !/<img/i.test(it.enunciado)) p.push('O enunciado está vazio. Clique em Corrigir e escreva a questão.');
  if (it.tipo === 'objetiva') {
    const alts = it.alternativas.filter((a) => a.texto.trim());
    if (alts.length < 2) p.push('Precisa de pelo menos 2 alternativas. Clique em Corrigir.');
    if (alts.length > 6) p.push('Pode ter no máximo 6 alternativas. Clique em Corrigir.');
    if (alts.filter((a) => a.correta).length !== 1) p.push('Falta marcar a resposta certa: clique na letra dela.');
  }
  const ruins = lerCodigos(it.bncc).filter((c) => !RE_BNCC.test(c));
  if (ruins.length) p.push('Código BNCC que não existe: ' + ruins.join(', ') + '. Clique em Corrigir.');
  if (it.valor && !(Number(String(it.valor).replace(',', '.')) >= 0)) p.push('O valor não é um número. Clique em Corrigir.');
  return p;
}

// lê um arquivo e devolve { questoes, cabecalho, textoGabarito }
// .txt: UTF-8; se não for (Bloco de Notas antigo salva em "ANSI"), lê como Windows-1252 para não estragar os acentos
async function textoDoArquivo(f) {
  const bytes = await f.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export async function lerUmArquivo(f) {
  if (f.size > 40 * 1024 * 1024) throw new Error(`${f.name}: arquivo muito grande (mais de 40 MB). Diminua as imagens ou divida em partes.`);
  if (/\.txt$/i.test(f.name)) return separarQuestoes(linhasDeTexto(await textoDoArquivo(f)));
  if (/\.pdf$/i.test(f.name)) throw new Error(`${f.name}: PDF ainda não é lido direto. Abra o PDF, copie o texto e use "Cole o texto".`);
  if (/\.doc$/i.test(f.name)) throw new Error(`${f.name}: arquivo .doc antigo. Abra no Word e use "Salvar como" > Documento do Word (.docx).`);
  if (!/\.docx$/i.test(f.name)) throw new Error(`${f.name}: envie um arquivo do Word (.docx).`);
  const linhas = await lerDocx(await f.arrayBuffer(), {
    imagem: (blob, ext) => lerImagem(new File([blob], 'imagem.' + ext, { type: blob.type })).catch(() => null),
  });
  return separarQuestoes(linhas);
}

export async function telaImportarQuestoes(el) {
  const base = { disciplinaId: '', serie: '', dificuldade: '', assuntoId: '', origem: 'Autoral' };
  let itens = [];
  let arquivos = [];
  let misturados = false; // arquivos de disciplinas/séries diferentes no mesmo envio
  let salvo = false;
  let destino = 'enviar'; // 'enviar' (mandar para a coordenação) | 'rascunho'
  let proximaPend = -1; // para o botão "ir para a próxima que precisa de você"
  guarda.sujo = () => itens.length > 0 && !salvo;

  el.innerHTML = `<div class="cad-tela">
    <div class="cabecalho-pagina"><div><h1>Enviar questões</h1></div></div>
    <ol class="etapas" id="imp-etapas" aria-label="Passos">
      <li data-p="1">Envie o arquivo</li><li data-p="2">Para quem é</li><li data-p="3">Confira e salve</li>
    </ol>
    <section id="passo-1" class="cad-passo">
      <p class="pergunta">Envie o arquivo com as questões</p>
      <p>Pode ser a prova inteira, com as respostas certas. O sistema separa as questões sozinho.</p>
      <label class="imp-soltar grande" id="soltar">
        <input type="file" id="arq" accept=".docx,.txt" multiple hidden>
        ${icone('documento', { tamanho: 44 })}
        <strong>Solte aqui o arquivo do Word</strong>
        <span>ou</span>
        <span class="btn btn-caneta btn-grande">Escolher arquivo</span>
        <small class="cad-lendo" aria-live="polite"></small>
      </label>
      <section class="card imp-drive oculto" id="drive" aria-labelledby="drive-titulo"></section>
      <div class="cad-links">
        <details class="imp-colar"><summary>Não tem o arquivo? Cole o texto</summary>
          <label class="campo mt"><span>Cole aqui o texto das questões</span>
            <textarea id="colado" rows="8" placeholder="1. Enunciado da questão&#10;a) alternativa&#10;b) alternativa&#10;&#10;Gabarito: 1-A"></textarea></label>
          <button type="button" class="btn btn-caneta" id="ler-colado">Separar as questões</button>
        </details>
        <details class="imp-colar"><summary>Dica: escreva a dificuldade no arquivo</summary>
          <p class="mt">O sistema entende sozinho se você escrever a dificuldade de um destes jeitos:</p>
          <ul class="lista-simples">
            <li>Em cada questão: <b>1. (Fácil) Quanto é 2 + 2?</b> — também vale <b>(Média)</b> e <b>(Difícil)</b>.</li>
            <li>Ou um título antes de um grupo de questões: <b>QUESTÕES FÁCEIS</b>, <b>QUESTÕES MÉDIAS</b>, <b>QUESTÕES DIFÍCEIS</b>.</li>
          </ul>
        </details>
        <a href="#/questoes/nova" class="cad-link-discreto">Prefere escrever uma questão na tela?</a>
      </div>
    </section>
    <section id="passo-2" class="cad-passo oculto"></section>
    <section id="conferencia" class="cad-passo oculto"></section></div>`;

  // ---------- passos
  function mostrarPasso(n) {
    ['passo-1', 'passo-2', 'conferencia'].forEach((id, i) => $('#' + id, el).classList.toggle('oculto', i + 1 !== n && !(n === 4 && id === 'conferencia')));
    $('#imp-etapas', el).classList.toggle('oculto', n === 4);
    $$('#imp-etapas li', el).forEach((li) => {
      const p = Number(li.dataset.p);
      li.className = p < n ? 'feita' : p === n ? 'atual' : '';
      if (p === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    window.scrollTo({ top: 0 });
  }

  // ---------- pasta da escola no Google Drive
  // arquivos puxados do Drive nesta leitura: nome do arquivo -> { id, nome, modificado }
  const doDrive = new Map();
  let acessoDrive = null; // { token, expira }
  const TIPO_DRIVE = { docx: 'Word', gdoc: 'Google Docs', txt: 'Texto', pdf: 'PDF', doc: 'Word antigo (.doc)', outro: 'Outro tipo' };

  async function carregarDrive() {
    const box = $('#drive', el);
    if (!box) return;
    let r;
    try {
      r = await api.get('/drive/arquivos');
    } catch (e) {
      box.classList.remove('oculto');
      box.innerHTML = `<h2 id="drive-titulo" class="imp-drive-titulo">${icone('documento')} Pasta da escola no Google Drive</h2>
        <p class="aviso cad-aviso">${icone('aviso')} <span>Não foi possível abrir a pasta: ${esc(e.message)}</span></p>
        <button type="button" class="btn" id="drive-atualizar">Tentar de novo</button>`;
      $('#drive-atualizar', box).onclick = carregarDrive;
      return;
    }
    if (!r.configurado) {
      box.classList.toggle('oculto', !r.problema);
      if (r.problema) box.innerHTML = `<h2 id="drive-titulo" class="imp-drive-titulo">${icone('documento')} Pasta da escola no Google Drive</h2><p class="aviso cad-aviso">${icone('aviso')} <span>Configuração incompleta: ${esc(r.problema)}</span></p>`;
      return;
    }
    const legivel = (a) => !!a.baixar;
    const novos = r.arquivos.filter((a) => a.situacao !== 'puxado');
    const puxados = r.arquivos.filter((a) => a.situacao === 'puxado');
    const prontos = novos.filter(legivel);
    const linha = (a) => `
      <li class="imp-drive-item">
        <span class="imp-drive-nome">${esc(a.nome)}</span>
        <small class="suave">${TIPO_DRIVE[a.tipo] || a.tipo} · alterado em ${esc(dataBR(a.modificado))}</small>
        <span class="imp-drive-situacao">${a.situacao === 'novo' ? '<span class="etiqueta etiqueta-novo">Novo</span>'
    : a.situacao === 'alterado' ? '<span class="etiqueta etiqueta-novo">Alterado depois de puxado</span>'
      : `<small class="suave">Já puxado em ${esc(dataBR(a.puxado.em))} por ${esc(a.puxado.por)} (${a.puxado.questoes} ${a.puxado.questoes === 1 ? 'questão' : 'questões'})</small>`}</span>
        ${legivel(a) ? `<button type="button" class="btn btn-sm" data-puxar="${esc(a.id)}">${a.situacao === 'puxado' ? 'Puxar de novo' : 'Puxar'}</button>`
    : `<small class="suave">${a.tipo === 'pdf' ? 'PDF ainda não é lido: abra, copie o texto e use "Cole o texto".' : a.tipo === 'doc' ? 'Abra no Word e salve como .docx.' : 'Tipo de arquivo não lido.'}</small>`}
      </li>`;
    box.classList.remove('oculto');
    box.innerHTML = `
      <h2 id="drive-titulo" class="imp-drive-titulo">${icone('documento')} Pasta da escola no Google Drive</h2>
      <p class="suave">${prontos.length ? `${prontos.length === 1 ? '1 arquivo novo' : `${prontos.length} arquivos novos`} para puxar.` : 'Nenhum arquivo novo para puxar.'}
        ${novos.length > prontos.length ? `${novos.length - prontos.length === 1 ? '1 arquivo não pode ser lido' : `${novos.length - prontos.length} arquivos não podem ser lidos`} (PDF ou outro tipo).` : ''}
        Coloque na pasta os arquivos com as questões (Word ou Google Docs).</p>
      ${novos.length ? `<ul class="imp-drive-lista">${novos.map(linha).join('')}</ul>` : ''}
      <div class="flex imp-drive-acoes">
        ${prontos.length > 1 ? `<button type="button" class="btn btn-caneta" id="drive-todos">${icone('baixar')} Puxar todos os novos (${prontos.length})</button>` : ''}
        <button type="button" class="btn" id="drive-atualizar">${icone('trocar')} Buscar novas</button>
        <a class="btn btn-fantasma" href="${esc(r.pastaUrl)}" target="_blank" rel="noopener">Abrir a pasta no Drive</a>
      </div>
      ${puxados.length ? `<details class="mais-opcoes mt"><summary>Já puxados <small class="suave">${puxados.length}</small></summary><ul class="imp-drive-lista">${puxados.map(linha).join('')}</ul></details>` : ''}`;
    const porId = new Map(r.arquivos.map((a) => [a.id, a]));
    $$('[data-puxar]', box).forEach((b) => (b.onclick = () => puxarDoDrive([porId.get(b.dataset.puxar)], b)));
    const todos = $('#drive-todos', box);
    if (todos) todos.onclick = () => puxarDoDrive(prontos, todos);
    $('#drive-atualizar', box).onclick = carregarDrive;
  }

  async function puxarDoDrive(lista, botao) {
    const textoAntes = botao.innerHTML;
    botao.disabled = true;
    botao.textContent = 'Puxando…';
    try {
      if (!acessoDrive || acessoDrive.expira - 60e3 < Date.now()) acessoDrive = await api.get('/drive/acesso');
      const files = [];
      doDrive.clear();
      for (const a of lista) {
        let res;
        try {
          res = await fetch(a.baixar, { headers: { Authorization: 'Bearer ' + acessoDrive.token } });
        } catch {
          throw new Error(`${a.nome}: não foi possível baixar do Google Drive (sem internet?).`);
        }
        if (!res.ok) {
          const msg = res.status === 403 ? 'o Google não deixou baixar (arquivo grande demais para converter? Baixe como .docx e envie pelo botão acima).' : `erro ${res.status} do Google Drive.`;
          throw new Error(`${a.nome}: ${msg}`);
        }
        const f = new File([await res.blob()], a.nomeArquivo, { type: res.headers.get('content-type') || '' });
        doDrive.set(f.name, { id: a.id, nome: a.nome, modificado: a.modificado });
        files.push(f);
      }
      await lerArquivos(files, { doDrive: true });
    } catch (e) {
      erro(e);
    } finally {
      botao.disabled = false;
      botao.innerHTML = textoAntes;
    }
  }

  // depois de salvar: marca os arquivos do Drive como puxados (com quantas questões entraram)
  async function marcarPuxados(contagem) {
    const arquivosDrive = [];
    arquivos.forEach((nome, a) => { const d = doDrive.get(nome); if (d) arquivosDrive.push({ ...d, questoes: contagem[a] || 0 }); });
    if (!arquivosDrive.length) return;
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      try { await api.post('/drive/puxados', { arquivos: arquivosDrive }); break; } catch { await new Promise((ok) => setTimeout(ok, 800)); }
    }
    doDrive.clear();
  }

  // ---------- passo 1: leitura
  async function lerArquivos(lista, { doDrive: vemDoDrive = false } = {}) {
    const files = [...(lista || [])];
    if (!files.length) return;
    if (!vemDoDrive) doDrive.clear();
    const zona = $('#soltar', el);
    zona.classList.add('lendo');
    $('.cad-lendo', zona).textContent = 'Lendo o arquivo…';
    const lidos = [];
    for (const f of files) {
      try {
        const r = await lerUmArquivo(f);
        if (!r.questoes.length) toast(`${f.name}: não encontrei questões numeradas (1. 2. 3.).`, 'erro');
        else lidos.push({ nome: f.name, r });
      } catch (e) { erro(e); }
    }
    zona.classList.remove('lendo');
    $('.cad-lendo', zona).textContent = '';
    if (lidos.length) carregar(lidos);
  }

  function carregar(lidos) {
    arquivos = lidos.map((l) => l.nome);
    salvo = false;
    itens = lidos.flatMap((l, a) => l.r.questoes.map((q) => ({
      incluir: true, numero: q.numero, arquivo: a, tipo: q.tipo, enunciado: q.enunciado,
      alternativas: q.alternativas.length ? q.alternativas : [{ texto: '', correta: false }, { texto: '', correta: false }],
      bncc: q.bncc.join(' '), valor: q.valor, linhas: q.linhas, dificuldade: q.dificuldade || '',
      origemResposta: q.origemResposta, avisos: q.avisos, editando: false,
    })));
    // disciplina e série: tenta descobrir pelo cabeçalho, gabarito e nome do arquivo (só preenche o que está vazio)
    const pistaDe = (l) => pistasDoCabecalho([...l.r.cabecalho, l.r.textoGabarito, l.nome.replace(/\.\w+$/, '')]);
    const pistas = lidos.map(pistaDe);
    const diferentes = (k) => new Set(pistas.map((p) => (k === 'disciplina' ? normalizar(p[k]).slice(0, 5) : p[k])).filter(Boolean)).size > 1;
    misturados = lidos.length > 1 && (diferentes('disciplina') || diferentes('ano'));
    const pista = pistas[0];
    if (!base.disciplinaId && pista.disciplina) {
      const alvo = normalizar(pista.disciplina);
      // "Português" = "Língua Portuguesa", "Inglês" = "Língua Inglesa", "Artes" = "Arte", "Ed. Física" = "Educação Física"
      const curto = (s) => s.replace(/^lingua\s+/, '').replace(/^ed(ucacao)?\.?\s+/, 'ed ').slice(0, 5);
      const d = disciplinasAtivas().find((x) => { const n = normalizar(x.nome); return n === alvo || alvo.startsWith(n) || n.startsWith(alvo); })
        || disciplinasAtivas().find((x) => { const n = normalizar(x.nome); return alvo.length >= 4 && curto(n) === curto(alvo); });
      if (d) base.disciplinaId = d.id;
    }
    if (!base.disciplinaId && estado.eu.disciplinas.length === 1) base.disciplinaId = estado.eu.disciplinas[0];
    if (!base.serie && (pista.ano || pista.serieEM)) {
      const re = pista.ano ? new RegExp(`^${pista.ano}\\s*[º°]?\\s*ano`, 'i') : new RegExp(`^${pista.serieEM}\\s*[ªº°]?\\s*s[ée]rie`, 'i');
      base.serie = estado.series.find((x) => re.test(x)) || '';
    }
    desenharPasso2();
    mostrarPasso(2);
  }

  const arq = $('#arq', el);
  arq.onchange = () => { lerArquivos(arq.files); arq.value = ''; };
  const zona = $('#soltar', el);
  zona.addEventListener('dragover', (e) => { e.preventDefault(); zona.classList.add('sobre'); });
  zona.addEventListener('dragleave', () => zona.classList.remove('sobre'));
  zona.addEventListener('drop', (e) => { e.preventDefault(); zona.classList.remove('sobre'); lerArquivos(e.dataTransfer.files); });
  $('#ler-colado', el).onclick = () => {
    const t = $('#colado', el).value;
    if (!t.trim()) return toast('Cole o texto das questões.', 'erro');
    const r = separarQuestoes(linhasDeTexto(t));
    if (!r.questoes.length) return toast('Não encontrei questões numeradas (1. 2. 3.) no texto.', 'erro');
    doDrive.clear();
    carregar([{ nome: 'texto colado', r }]);
  };

  async function voltarAoEnvio(perguntar = true) {
    if (perguntar && itens.length && !salvo
      && !(await confirmar('Enviar outro arquivo?', 'As questões que o sistema separou deste arquivo serão descartadas.', 'Sim, enviar outro', 'btn-caneta'))) return;
    itens = [];
    arquivos = [];
    $('#passo-2', el).innerHTML = '';
    $('#conferencia', el).innerHTML = '';
    mostrarPasso(1);
    carregarDrive();
  }

  // dificuldade: o arquivo pode trazer "(Fácil)", "Nível: médio" ou blocos "QUESTÕES DIFÍCEIS"
  const semNivel = () => itens.filter((it) => !it.dificuldade).length;
  const precisaBase = () => itens.some((it) => it.incluir && !it.dificuldade);
  const contagemNiveis = () => Object.entries(DIFICULDADE)
    .map(([k, v]) => [itens.filter((it) => it.dificuldade === k).length, v])
    .filter(([n]) => n).map(([n, v]) => `<b>${n}</b> ${n > 1 ? { Fácil: 'fáceis', Média: 'médias', Difícil: 'difíceis' }[v] : v.toLowerCase()}`).join(', ');

  // ---------- passo 2: para quem são
  function desenharPasso2() {
    const faltam = semNivel();
    const doArquivo = itens.length - faltam;
    const p2 = $('#passo-2', el);
    const nomeArq = arquivos.length > 1 ? `${arquivos.length} arquivos` : (arquivos[0] === 'texto colado' ? 'no texto colado' : `em <b>${esc(arquivos[0])}</b>`);
    p2.innerHTML = `
      <div class="card">
        <p class="pergunta">Para quem são estas questões?</p>
        <p>Encontrei <b>${plural(itens.length, 'questão', 'questões')}</b> ${arquivos.length > 1 ? 'em ' + nomeArq : nomeArq}. ${faltam ? 'Confira a turma e escolha a dificuldade.' : 'Confira a turma.'}</p>
        ${misturados ? `<div class="aviso cad-aviso">${icone('aviso')} Os arquivos parecem ser de disciplinas ou séries diferentes. O que você escolher aqui vale para todos. Se forem de turmas diferentes, envie um arquivo de cada vez.</div>` : ''}
        <div class="grade">
          <label class="campo"><span>Disciplina</span><select id="b-disciplinaId"><option value="">Escolha a disciplina</option>
            ${disciplinasAtivas().map((d) => `<option value="${d.id}">${esc(d.nome)}</option>`).join('')}</select></label>
          <label class="campo"><span>Série / ano</span><select id="b-serie"><option value="">Escolha a série</option>
            ${estado.series.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
        </div>
        ${doArquivo ? `<div class="aviso cad-aviso">${icone('check')} <span>O arquivo já diz a dificuldade de ${faltam ? plural(doArquivo, 'questão', 'questões') : 'todas'}: ${contagemNiveis()}.</span></div>` : ''}
        ${faltam ? `<fieldset class="cad-grupo" id="b-dificuldade"><legend>${doArquivo ? `Dificuldade das outras ${plural(faltam, 'questão', 'questões')}` : 'Dificuldade'}</legend>
          <div class="escolhas cad-escolhas-3">${Object.entries(DIFICULDADE).map(([k, v]) => `
            <label><input type="radio" name="b-dificuldade" value="${k}" ${String(base.dificuldade) === k ? 'checked' : ''}>
              <span class="escolha"><strong>${v}</strong><small>${APOIO_DIFICULDADE[k]}</small></span></label>`).join('')}
          </div>
          <small class="suave">${doArquivo ? 'Vale para as que vieram sem nível no arquivo.' : 'Vale para todas.'} Dá para mudar uma questão depois, em "Corrigir".</small>
        </fieldset>` : ''}
        <details class="mais-opcoes mt"><summary>Mais opções <small class="suave">assunto e origem</small></summary>
          <div class="grade mt">
            <label class="campo"><span>Assunto</span><select id="b-assuntoId"></select></label>
            <label class="campo"><span>Origem das questões</span><select id="b-origem">${ORIGENS.map((o) => `<option>${esc(o)}</option>`).join('')}</select></label>
          </div>
        </details>
      </div>
      <div class="barra-acao">
        <button type="button" class="btn" id="voltar-1">${icone('voltar')} Voltar</button>
        <div class="acoes"><button type="button" class="btn btn-caneta btn-grande" id="continuar">Continuar ${icone('avancar')}</button></div>
      </div>`;
    $('#b-disciplinaId', p2).value = base.disciplinaId;
    $('#b-serie', p2).value = base.serie;
    $('#b-origem', p2).value = base.origem;
    const preencherAssuntos = () => {
      $('#b-assuntoId', p2).innerHTML = '<option value="">Sem assunto</option>' + assuntosDa(base.disciplinaId).map((a) => `<option value="${a.id}">${esc(a.nome)}</option>`).join('');
      $('#b-assuntoId', p2).value = base.assuntoId;
    };
    preencherAssuntos();
    ['disciplinaId', 'serie', 'assuntoId', 'origem'].forEach((k) => {
      $('#b-' + k, p2).onchange = (e) => {
        base[k] = e.target.value;
        if (k === 'disciplinaId') { base.assuntoId = ''; preencherAssuntos(); }
      };
    });
    $$('input[name="b-dificuldade"]', p2).forEach((r) => (r.onchange = () => { base.dificuldade = r.value; }));
    $('#voltar-1', p2).onclick = () => voltarAoEnvio();
    $('#continuar', p2).onclick = async () => {
      const nomes = { disciplinaId: ['a disciplina', '#b-disciplinaId'], serie: ['a série', '#b-serie'], dificuldade: ['a dificuldade', '#b-dificuldade'] };
      const falta = Object.keys(nomes).find((k) => !base[k] && (k !== 'dificuldade' || precisaBase()));
      if (falta) {
        toast('Escolha ' + nomes[falta][0] + '.', 'erro');
        const alvo = $(nomes[falta][1], p2);
        alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
        (alvo.matches('select') ? alvo : $('input', alvo)).focus({ preventScroll: true });
        return;
      }
      await marcarRepetidas();
      desenharConferencia();
      mostrarPasso(3);
    };
  }

  // Questão que já está no banco (mesma disciplina) ou que aparece duas vezes no arquivo: vem desmarcada,
  // com o aviso de onde está a original. O professor pode marcar "Usar esta questão" se quiser salvar mesmo assim.
  async function marcarRepetidas() {
    let existentes = [];
    try { existentes = await api.get('/questoes'); } catch { /* sem a lista: segue sem o aviso */ }
    const chave = (html) => normalizar(textoPuro(html)).replace(/\s+/g, ' ').slice(0, 400);
    const noBanco = new Map(existentes.filter((q) => q.disciplinaId === base.disciplinaId).map((q) => [chave(q.enunciado), q.codigo]));
    const noArquivo = new Map();
    itens.forEach((it, i) => {
      const k = chave(it.enunciado);
      if (k.length < 15) return; // enunciado curto ou só imagem: não dá para comparar com segurança
      if (it.repetida === undefined) {
        const codigo = noBanco.get(k);
        const primeira = noArquivo.get(k);
        it.repetida = codigo ? `Esta questão já está no banco (${codigo}).`
          : primeira != null ? `Esta questão aparece duas vezes no arquivo (igual à questão ${rotuloQ(itens[primeira])}).` : '';
        if (it.repetida) it.incluir = false;
      }
      if (!noArquivo.has(k)) noArquivo.set(k, i);
    });
  }

  // ---------- passo 3: conferência
  const rotuloQ = (it) => (arquivos.length > 1 ? `${it.arquivo + 1}.${it.numero}` : String(it.numero));
  const difDe = (it) => DIFICULDADE[it.dificuldade || base.dificuldade] || '';

  function vistaQuestao(it, i) {
    const marcada = it.alternativas.findIndex((a) => a.correta);
    const extras = [
      difDe(it) ? `<span class="etiqueta">${esc(difDe(it))}</span>` : '',
      it.valor ? `<span class="etiqueta etiqueta-valor">Vale ${esc(it.valor)}</span>` : '',
      ...lerCodigos(it.bncc).map((c) => `<span class="etiqueta etiqueta-bncc">${esc(c)}</span>`),
    ].filter(Boolean).join(' ');
    const corpo = it.tipo === 'objetiva'
      ? `<div class="cad-alts" role="radiogroup" aria-label="Resposta certa da questão ${esc(rotuloQ(it))}">
          ${it.alternativas.map((a, j) => `
            <label class="cad-alt ${a.correta ? 'certa' : ''}">
              <input type="radio" name="certa-${i}" data-certa="${j}" ${a.correta ? 'checked' : ''}>
              <span class="letra">${LETRAS[j]}</span>
              <span class="cad-alt-txt">${a.texto.trim() ? esc(a.texto) : '<em class="suave">(alternativa vazia)</em>'}</span>
              <span class="sr">${a.correta ? ' — resposta certa' : ''}</span>
            </label>`).join('')}
        </div>
        <p class="cad-dica">${marcada >= 0
    ? `${icone('check')} Resposta certa: <b>${LETRAS[marcada]}</b>${it.origemResposta ? ` <span class="suave">(${esc(it.origemResposta)})</span>` : ''}. Se estiver errada, clique na letra certa.`
    : 'Clique na letra da resposta certa.'}</p>`
      : `${it.alternativas.some((a) => a.texto.trim()) ? `<ol class="cad-itens">${it.alternativas.filter((a) => a.texto.trim()).map((a, j) => `<li><b>${LETRAS[j].toLowerCase()})</b> ${esc(a.texto)}</li>`).join('')}</ol>` : ''}
         <p class="cad-discursiva">${icone('lapis')} Discursiva — ${plural(Number(it.linhas) || 5, 'linha', 'linhas')} para resposta</p>`;
    return `
      <div class="cad-enunciado conteudo-rico">${textoPuro(it.enunciado) || /<img/i.test(it.enunciado) ? sanitizar(it.enunciado) : '<p class="suave"><em>(sem enunciado)</em></p>'}</div>
      ${corpo}
      <div class="cad-q-pe">
        <div class="cad-etiquetas">${extras}</div>
        <button type="button" class="btn" data-c="editar">${icone('lapis')} Corrigir</button>
      </div>`;
  }

  function edicaoQuestao(it, i) {
    const rad = (nome, v, rot, marcado) => `<label><input type="radio" name="${nome}" value="${v}" ${marcado ? 'checked' : ''}><span>${rot}</span></label>`;
    return `
      <div class="cad-edicao">
        <div class="campo"><span>Tipo de questão</span>
          <div class="opcoes-botao" role="radiogroup" aria-label="Tipo de questão" data-grupo="tipo">
            ${rad('tipo-' + i, 'objetiva', 'Múltipla escolha', it.tipo === 'objetiva')}${rad('tipo-' + i, 'discursiva', 'Discursiva', it.tipo === 'discursiva')}
          </div></div>
        <div class="campo"><span>Enunciado</span>${editorHtml('enun-' + i, it.enunciado, { pequeno: true })}</div>
        ${it.tipo === 'objetiva' ? `
          <div class="campo imp-alts" role="radiogroup" aria-label="Alternativas da questão ${esc(rotuloQ(it))}"><span>Alternativas <small class="suave">— clique na letra da resposta certa</small></span>
            ${it.alternativas.map((a, j) => `
              <div class="alt-linha ${a.correta ? 'eh-correta' : ''}">
                <label class="alt-correta" title="Marcar ${LETRAS[j]} como resposta certa"><input type="radio" name="certa-ed-${i}" data-certa="${j}" ${a.correta ? 'checked' : ''} aria-label="Resposta certa: ${LETRAS[j]}"><span class="letra">${LETRAS[j]}</span></label>
                <textarea rows="1" data-alt="${j}" aria-label="Texto da alternativa ${LETRAS[j]}">${esc(a.texto)}</textarea>
                <button type="button" class="btn btn-fantasma btn-icone" data-tirar="${j}" aria-label="Remover alternativa ${LETRAS[j]}" title="Remover alternativa">${icone('fechar')}</button>
              </div>`).join('')}
            ${it.alternativas.length < 6 ? `<div><button type="button" class="btn btn-sm" data-c="mais-alt">${icone('mais')} Adicionar alternativa</button></div>` : ''}
          </div>`
    : `${it.alternativas.some((a) => a.texto.trim()) ? '<p class="aviso cad-aviso">Os itens a), b)… desta questão vão para o fim do enunciado.</p>' : ''}
          <label class="campo imp-linhas"><span>Linhas para resposta</span><input type="number" min="0" max="40" data-c="linhas" value="${esc(it.linhas)}"></label>`}
        <div class="campo"><span>Dificuldade desta questão</span>
          <div class="opcoes-botao" role="radiogroup" aria-label="Dificuldade desta questão">
            ${base.dificuldade ? rad('dif-' + i, '', `A mesma das outras (${esc(DIFICULDADE[base.dificuldade])})`, !it.dificuldade) : ''}
            ${Object.entries(DIFICULDADE).map(([k, v]) => rad('dif-' + i, k, v, it.dificuldade === k)).join('')}
          </div></div>
        <div class="grade">
          <label class="campo"><span>Valor (pontos) <small class="suave">opcional</small></span><input type="text" data-c="valor" value="${esc(it.valor)}" placeholder="Ex.: 1" inputmode="decimal"></label>
          <label class="campo"><span>Habilidade BNCC <small class="suave">opcional</small></span><input type="text" data-c="bncc" value="${esc(it.bncc)}" placeholder="Ex.: EF07MA01" class="cad-maiusc"></label>
        </div>
        <div class="cad-q-pe"><span></span><button type="button" class="btn btn-caneta" data-c="pronto">${icone('check')} Pronto</button></div>
      </div>`;
  }

  const avisosHtml = (it) => {
    const pend = it.incluir ? pendencias(it) : [];
    return (pend.length ? `<div class="cad-pend" role="status">${icone('aviso')}<div>${pend.map((p) => `<p>${esc(it.editando ? p.replace(/ Clique em Corrigir( e escreva a questão)?\.$/, '') : p)}</p>`).join('')}</div></div>` : '')
      + (it.incluir && it.avisos.length ? `<div class="imp-nota">${it.avisos.map(esc).join('<br>')}</div>` : '');
  };

  const cartao = (it, i) => {
    const pend = pendencias(it);
    return `
    <article class="card imp-q ${it.incluir ? '' : 'excluida'} ${pend.length && it.incluir ? 'atencao' : ''} ${it.editando ? 'editando' : ''}" data-i="${i}" id="imp-q-${i}" tabindex="-1" aria-label="Questão ${esc(rotuloQ(it))}">
      <header class="imp-q-cab">
        <div class="cad-num"><span class="cad-num-n">Questão ${esc(rotuloQ(it))}</span>
          ${arquivos.length > 1 ? `<small class="suave">${esc(arquivos[it.arquivo])}</small>` : ''}</div>
        <label class="check cad-usar"><input type="checkbox" data-c="incluir" ${it.incluir ? 'checked' : ''}> Usar esta questão</label>
      </header>
      ${it.incluir ? `<div class="cad-avisos">${avisosHtml(it)}</div>${it.editando ? edicaoQuestao(it, i) : vistaQuestao(it, i)}`
    : `<p class="suave cad-fora">${it.repetida ? `<b>${esc(it.repetida)}</b> ` : ''}Esta questão não vai ser salva. Marque "Usar esta questão" para incluir.</p>`}
    </article>`;
  };

  function desenharConferencia() {
    const c = $('#conferencia', el);
    c.innerHTML = `
      <div class="card imp-topo-conf">
        <p class="pergunta">Confira as questões</p>
        <p class="cad-resumo" id="imp-resumo" aria-live="polite"></p>
        <div class="flex">
          <button type="button" class="btn btn-primario" id="ir-pendencia">${icone('avancar')} Ver a próxima que precisa de você</button>
        </div>
        <p class="cad-para">Para <b>${esc(nomeDisciplina(base.disciplinaId))}</b> · <b>${esc(base.serie)}</b> · ${precisaBase() || !itens.some((it) => it.dificuldade) ? `dificuldade <b>${esc(DIFICULDADE[base.dificuldade] || '')}</b>${itens.some((it) => it.dificuldade) ? ' (as outras como no arquivo)' : ''}` : 'dificuldade <b>como no arquivo</b>'}
          <button type="button" class="btn btn-fantasma btn-sm" id="mudar-base">Mudar</button></p>
      </div>
      <div id="imp-lista">${itens.map(cartao).join('')}</div>
      <details class="mais-opcoes cad-mais-salvar"><summary>Mais opções <small class="suave">guardar como rascunho, enviar outro arquivo</small></summary>
        <fieldset class="cad-grupo mt"><legend>Depois de salvar</legend>
          <div class="escolhas">
            <label><input type="radio" name="destino" value="enviar" ${destino === 'enviar' ? 'checked' : ''}><span class="escolha"><strong>Mandar para a coordenação</strong><small>A coordenação confere e aprova.</small></span></label>
            <label><input type="radio" name="destino" value="rascunho" ${destino === 'rascunho' ? 'checked' : ''}><span class="escolha"><strong>Guardar como rascunho</strong><small>Ficam só com você. Você manda depois.</small></span></label>
          </div>
        </fieldset>
        <button type="button" class="btn" id="trocar">${icone('documento')} Enviar outro arquivo</button>
      </details>
      <div class="barra-acao imp-pe">
        <label class="check cad-conferi"><input type="checkbox" id="conferi"> Conferi as questões e as respostas certas</label>
        <div class="acoes"><button type="button" class="btn btn-caneta btn-grande" id="salvar"></button></div>
      </div>`;
    $('#mudar-base', c).onclick = () => { desenharPasso2(); mostrarPasso(2); };
    $('#trocar', c).onclick = () => voltarAoEnvio();
    $('#ir-pendencia', c).onclick = irParaPendencia;
    $$('input[name="destino"]', c).forEach((r) => (r.onchange = () => { destino = r.value; atualizarResumo(); }));
    $('#conferi', c).onchange = atualizarResumo;
    $('#salvar', c).onclick = salvar;
    ativarEditores(c);
    $$('.imp-alts textarea', c).forEach(autoAltura);
    atualizarResumo();
  }

  function autoAltura(t) {
    t.style.height = 'auto';
    t.style.height = t.scrollHeight + 2 + 'px';
  }

  function redesenharCartao(i, focar) {
    const atual = $(`.imp-q[data-i="${i}"]`, el);
    const novo = document.createElement('div');
    novo.innerHTML = cartao(itens[i], i);
    const cartaoNovo = novo.firstElementChild;
    atual.replaceWith(cartaoNovo);
    ativarEditores(cartaoNovo);
    $$('.imp-alts textarea', cartaoNovo).forEach(autoAltura);
    if (focar) { const alvo = $(focar, cartaoNovo); if (alvo) alvo.focus(); }
    atualizarResumo();
    return cartaoNovo;
  }

  // atualiza só os avisos amarelos (sem redesenhar: não perde o cursor de quem está digitando)
  function atualizarAvisos(i) {
    const it = itens[i];
    const card = $(`.imp-q[data-i="${i}"]`, el);
    card.classList.toggle('atencao', it.incluir && pendencias(it).length > 0);
    const caixa = $('.cad-avisos', card);
    if (caixa) caixa.innerHTML = avisosHtml(it);
    atualizarResumo();
  }

  const indicesPendentes = () => itens.map((it, i) => (it.incluir && pendencias(it).length ? i : -1)).filter((i) => i >= 0);

  function atualizarResumo() {
    const resumo = $('#imp-resumo', el);
    if (!resumo) return;
    const sel = itens.filter((it) => it.incluir);
    const pend = indicesPendentes().length;
    const fora = itens.length - sel.length;
    const prontas = sel.length - pend;
    resumo.innerHTML = `Encontrei <b>${plural(itens.length, 'questão', 'questões')}</b>. `
      + (pend ? `${prontas === 1 ? '1 está pronta' : `${prontas} estão prontas`}. <b class="txt-alerta">${pend === 1 ? '1 precisa de você' : `${pend} precisam de você`}.</b>`
        : sel.length ? (sel.length === 1 ? 'Está pronta.' : 'Todas estão prontas.') : '')
      + (fora ? ` ${fora === 1 ? '1 não vai ser salva' : `${fora} não vão ser salvas`}.` : '');
    $('#ir-pendencia', el).classList.toggle('oculto', !pend);
    const salvarBtn = $('#salvar', el);
    salvarBtn.innerHTML = destino === 'enviar'
      ? `${icone('check')} Salvar ${plural(sel.length, 'questão', 'questões')}`
      : `${icone('check')} Guardar ${plural(sel.length, 'questão', 'questões')} como rascunho`;
    salvarBtn.setAttribute('aria-disabled', String(!sel.length || !$('#conferi', el).checked));
  }

  function irParaPendencia() {
    const lista = indicesPendentes();
    if (!lista.length) return;
    const i = lista.find((x) => x > proximaPend) ?? lista[0];
    proximaPend = i;
    const card = $(`.imp-q[data-i="${i}"]`, el);
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.focus({ preventScroll: true });
  }

  // edição dentro dos cartões (delegação de eventos)
  const conf = $('#conferencia', el);
  const indice = (alvo) => Number(alvo.closest('.imp-q')?.dataset.i);
  conf.addEventListener('input', (e) => {
    const i = indice(e.target);
    if (Number.isNaN(i)) return;
    const it = itens[i];
    if (e.target.classList.contains('editor-area')) it.enunciado = valorEditor(e.target.id, el);
    else if (e.target.dataset.alt) { it.alternativas[Number(e.target.dataset.alt)].texto = e.target.value; autoAltura(e.target); }
    else if (['valor', 'bncc', 'linhas'].includes(e.target.dataset.c)) it[e.target.dataset.c] = e.target.value;
    else return;
    atualizarAvisos(i);
  });
  conf.addEventListener('change', (e) => {
    const i = indice(e.target);
    if (Number.isNaN(i)) return;
    const it = itens[i];
    const nome = e.target.name || '';
    let focar = null;
    if (e.target.dataset.c === 'incluir') { it.incluir = e.target.checked; focar = '[data-c="incluir"]'; }
    else if (nome.startsWith('tipo-')) { it.tipo = e.target.value; focar = `input[name="${nome}"]:checked`; }
    else if (nome.startsWith('dif-')) { it.dificuldade = e.target.value; atualizarAvisos(i); return; }
    else if (e.target.dataset.certa != null) {
      it.alternativas.forEach((a, j) => { a.correta = j === Number(e.target.dataset.certa); });
      it.origemResposta = 'marcada por você';
      focar = `input[name="${nome}"]:checked`;
    } else return;
    redesenharCartao(i, focar);
  });
  conf.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tirar], [data-c="mais-alt"], [data-c="editar"], [data-c="pronto"]');
    if (!b) return;
    const i = indice(b);
    const it = itens[i];
    let focar = null;
    if (b.dataset.tirar != null) it.alternativas.splice(Number(b.dataset.tirar), 1);
    else if (b.dataset.c === 'mais-alt') it.alternativas.push({ texto: '', correta: false });
    else if (b.dataset.c === 'editar') { it.editando = true; focar = '.editor-area'; }
    else if (b.dataset.c === 'pronto') { it.editando = false; focar = '[data-c="editar"]'; }
    const card = redesenharCartao(i, focar);
    if (b.dataset.c === 'mais-alt') $$('.imp-alts textarea', card).pop()?.focus();
    if (b.dataset.c === 'pronto' || b.dataset.c === 'editar') card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  async function salvar() {
    const nomes = { disciplinaId: 'a disciplina', serie: 'a série', dificuldade: 'a dificuldade' };
    const falta = Object.keys(nomes).find((k) => !base[k] && (k !== 'dificuldade' || precisaBase()));
    if (falta) {
      toast('Escolha ' + nomes[falta] + '.', 'erro');
      desenharPasso2();
      mostrarPasso(2);
      return;
    }
    const sel = itens.map((it, i) => ({ it, i })).filter(({ it }) => it.incluir);
    if (!sel.length) return toast('Nenhuma questão marcada para usar.', 'erro');
    const comPend = sel.find(({ it }) => pendencias(it).length);
    if (comPend) {
      toast(`Questão ${rotuloQ(comPend.it)}: ${pendencias(comPend.it)[0]}`, 'erro');
      const card = $(`.imp-q[data-i="${comPend.i}"]`, el);
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.focus({ preventScroll: true });
      return;
    }
    const conferi = $('#conferi', el);
    if (!conferi.checked) {
      toast('Marque "Conferi as questões e as respostas certas" para poder salvar.', 'erro');
      conferi.focus();
      conferi.closest('.check').classList.add('cad-chamar');
      setTimeout(() => conferi.closest('.check')?.classList.remove('cad-chamar'), 2000);
      return;
    }
    const questoes = sel.map(({ it }) => {
      const alts = it.alternativas.filter((a) => a.texto.trim());
      // discursiva que veio com itens a) b): os itens passam para o enunciado
      const extras = it.tipo === 'discursiva' ? alts.map((a, j) => `<p>${LETRAS[j].toLowerCase()}) ${esc(a.texto)}</p>`).join('') : '';
      const arquivo = arquivos[it.arquivo];
      return {
        rotulo: rotuloQ(it), disciplinaId: base.disciplinaId, serie: base.serie, assuntoId: base.assuntoId, origem: base.origem,
        fonte: arquivo === 'texto colado' ? '' : arquivo,
        dificuldade: Number(it.dificuldade || base.dificuldade), tipo: it.tipo, enunciado: it.enunciado + extras,
        alternativas: it.tipo === 'objetiva' ? alts : [], linhas: Number(it.linhas) || 5,
        bncc: lerCodigos(it.bncc), valor: it.valor,
      };
    });
    const enviar = destino === 'enviar';
    // Envia em partes: a Vercel aceita no máximo 4,5 MB por pedido (as imagens vão junto)
    const LIMITE = 3 * 1024 * 1024;
    const tamanhos = questoes.map((q) => JSON.stringify(q).length);
    const grande = tamanhos.findIndex((t) => t > LIMITE);
    if (grande >= 0) {
      toast(`A questão ${questoes[grande].rotulo} tem imagens grandes demais. Clique em Corrigir e tire ou troque as imagens por versões menores.`, 'erro');
      return;
    }
    const partes = [];
    let parte = [];
    let soma = 0;
    questoes.forEach((q, k) => {
      if (parte.length && (soma + tamanhos[k] > LIMITE || parte.length >= 150)) { partes.push(parte); parte = []; soma = 0; }
      parte.push(k);
      soma += tamanhos[k];
    });
    if (parte.length) partes.push(parte);
    const botao = $('#salvar', el);
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    let n = 0;
    try {
      for (let i = 0; i < partes.length; i++) {
        if (partes.length > 1) botao.textContent = `Salvando… parte ${i + 1} de ${partes.length}`;
        const r = await api.post('/questoes/lote', { questoes: partes[i].map((k) => questoes[k]), enviar });
        n += r.criadas;
        partes[i].forEach((k) => { sel[k].it.salva = true; });
      }
      salvo = true;
      const contagem = {};
      sel.forEach(({ it }) => { contagem[it.arquivo] = (contagem[it.arquivo] || 0) + 1; });
      marcarPuxados(contagem);
      itens = [];
      $('#conferencia', el).innerHTML = `
        <div class="card tela-sucesso imp-sucesso" role="status">
          ${icone('checkCirculo', { tamanho: 56 })}
          <h2>${n === 1 ? '1 questão salva' : `${n} questões salvas`}${enviar ? ` e ${n === 1 ? 'enviada' : 'enviadas'} para a coordenação` : ' como rascunho'}</h2>
          <p>${enviar ? 'A coordenação vai conferir. Se precisar mudar algo, a questão volta para você com um recado.'
    : 'Elas ficam em Minhas questões. Quando quiser, mande para a coordenação.'}</p>
          <div class="flex">
            <button type="button" class="btn btn-caneta btn-grande" id="outro">${icone('documento')} Enviar outro arquivo</button>
            <a class="btn btn-grande" href="#/banco?escopo=minhas">Ver minhas questões</a>
          </div>
        </div>`;
      $('#outro', el).onclick = () => voltarAoEnvio(false);
      mostrarPasso(4);
    } catch (e) {
      if (n) {
        // parte já foi salva: tira da lista as que entraram e deixa o resto para tentar de novo
        itens = itens.filter((it) => !it.salva);
        desenharConferencia();
        toast(`${n} ${n === 1 ? 'questão foi salva' : 'questões foram salvas'}. As outras ainda não: ${e.message} Confira e clique em salvar de novo.`, 'erro');
        return;
      }
      erro(e);
      botao.disabled = false;
      atualizarResumo();
    }
  }

  mostrarPasso(1);
  carregarDrive();
  // arquivo solto no Início: já chega lido
  if (transferencia.arquivos) {
    const files = transferencia.arquivos;
    transferencia.arquivos = null;
    lerArquivos(files);
  }
}
