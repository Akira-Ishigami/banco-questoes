// Montagem de prova: "Gerar prova" (passo a passo: para quem é -> como escolher as questões)
// e "Prova em montagem" (conferir as questões, os pontos e salvar/mandar para a coordenação).
import { api } from '../api.js';
import { esc, $, $$, toast, erro, confirmar, pedirTexto, textoPuro } from '../ui.js';
import {
  estado, badge, nomeDisciplina, nomeAssunto, montagem, disciplinasAtivas, assuntosDa, TIPOS_PROVA, DIFICULDADE,
  fmtValor, numValor, somaValores, rotuloPontos, pode, RECURSOS_ADAPTACAO,
} from '../estado.js';
import { ir } from '../nav.js';
import { candidatas, sortearProva, sortearSubstituta } from '../sorteio.js';
import { icone } from '../icones.js';
import { filtrarBancoPara } from './banco.js';
import { descricaoBncc, sugerirBncc, carregarBncc } from '../bncc.js';

// ids das questões já usadas em provas desta disciplina/série, de toda a escola (o servidor só devolve os ids)
async function buscarUsadas(disciplinaId, serie, ignorar = '') {
  const qs = new URLSearchParams({ disciplinaId, serie, ignorar });
  return new Set(await api.get('/questoes-usadas?' + qs));
}
// quantidade de questões: inteiro entre 0 e 100
const qtd = (v) => Math.max(0, Math.min(100, Math.floor(Number(v) || 0)));

const OPCOES_PADRAO = { colunas: 1, fonte: 12, versoes: 1, embaralharAlternativas: false, cartaoResposta: true, mostrarBncc: true };
const AUTO_PADRAO = { objetivas: 10, discursivas: 0, assuntos: [], bncc: [], incluirSemSerie: false, evitarRepetidas: true };

// dificuldade da prova em cartões (mesmos valores aceitos pelo servidor: 1, 2, 3, mista)
const DIFICULDADES = [
  ['1', 'Fácil', 'Para revisar o básico'],
  ['2', 'Média', 'O nível do dia a dia'],
  ['3', 'Difícil', 'Para desafiar a turma'],
  ['mista', 'Misturada', 'Um pouco de cada nível'],
];
const nomeDificuldade = (k) => (DIFICULDADES.find(([v]) => v === String(k)) || [])[1] || '';

// ---------------------------------------------------------------------------
// Utilidades compartilhadas
// ---------------------------------------------------------------------------
const separarTurmas = (s) => String(s || '').split(/\s*,\s*|\s+e\s+/).filter(Boolean);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const juntarE = (lista) => (lista.length < 2 ? lista.join('') : lista.slice(0, -1).join(', ') + ' e ' + lista[lista.length - 1]);
const textoTurmas = (turma) => {
  const t = separarTurmas(turma);
  return t.length ? (t.length === 1 ? 'Turma ' : 'Turmas ') + juntarE(t) : '';
};
// "Matemática · 7º ano EF · Turmas A e B"
const paraQuem = (d) => [d.disciplinaId ? nomeDisciplina(d.disciplinaId) : '', d.serie || '', textoTurmas(d.turma)].filter(Boolean).join(' · ');

function faltando(d) {
  const f = [];
  if (!d.disciplinaId) f.push('disciplina');
  if (!d.serie) f.push('série/ano');
  if (!d.turma) f.push('turma');
  if (!d.dificuldade) f.push('dificuldade');
  return f;
}

const tituloSugerido = (d) =>
  `${d.tipo || 'Prova'}${d.disciplinaId ? ' de ' + nomeDisciplina(d.disciplinaId) : ''}${d.serie ? ' — ' + d.serie : ''}`;

// turmas em pílulas (várias podem ser marcadas)
const htmlTurmas = (d, nome) => {
  const marcadas = new Set(separarTurmas(d.turma));
  return `<div class="opcoes-botao turmas-botao" data-turmas>
    ${estado.turmas.map((t) => `<label><input type="checkbox" name="${nome}" value="${esc(t)}" ${marcadas.has(t) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}
  </div>`;
};
const lerTurmas = (caixa) => $$('input:checked', caixa).map((c) => c.value).join(', ');

// fecha um menu "Mais" ao clicar fora dele ou apertar Esc (o ouvinte se desliga quando a tela muda)
function fecharMenuAoSair(menu) {
  const fora = (e) => {
    if (!document.body.contains(menu)) return desligar();
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  };
  const esc_ = (e) => {
    if (!document.body.contains(menu)) return desligar();
    if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); }
  };
  function desligar() { document.removeEventListener('click', fora); document.removeEventListener('keydown', esc_); }
  document.addEventListener('click', fora);
  document.addEventListener('keydown', esc_);
}

// ---------------------------------------------------------------------------
// Gerar prova: passo 1 (para quem é) e passo 2 (como escolher as questões)
// ---------------------------------------------------------------------------
export async function telaProvaNova(el, { query = {} } = {}) {
  const todas = await api.get('/questoes');
  const atual = montagem.ler();
  const d = { tipo: TIPOS_PROVA.includes(query.tipo) ? query.tipo : 'Prova', titulo: '', disciplinaId: estado.eu.disciplinas[0] || '', serie: '', turma: '', dificuldade: 'mista', modo: 'auto' };
  const auto = { ...AUTO_PADRAO };
  let tituloEditado = false;


  // disciplina: as do professor em pílulas; as demais num seletor "Outra disciplina"
  const ativas = disciplinasAtivas();
  const minhas = ativas.length <= 8 ? ativas : ativas.filter((x) => estado.eu.disciplinas.includes(x.id));
  const outras = ativas.filter((x) => !minhas.includes(x));
  if (d.disciplinaId && !ativas.some((x) => x.id === d.disciplinaId)) d.disciplinaId = '';

  el.innerHTML = `
    <div class="fazer-prova">
    <div class="cabecalho-pagina"><div><h1>Gerar prova ou atividade</h1></div></div>
    ${atual.itens.length || atual.provaId ? `
      <div class="aviso aviso-montando">
        <span>Você já está montando uma prova${atual.dados.titulo ? ` (<b>${esc(atual.dados.titulo)}</b>)` : ''}. Quer continuar essa?</span>
        <a class="btn btn-primario" href="#/provas/montar">Continuar essa prova</a>
      </div>` : ''}
    <ol class="etapas" id="etapas" aria-label="Passos para fazer a prova">
      <li class="atual" aria-current="step">Para quem é</li><li>Questões</li><li>Conferir e salvar</li>
    </ol>

    <section data-passo="1" aria-labelledby="pergunta-1">
      <div class="card">
        <fieldset class="grupo-escolha" id="g-tipo">
          <legend>O que você quer gerar?</legend>
          <div class="opcoes-botao">${TIPOS_PROVA.map((t) => `<label><input type="radio" name="n-tipo-p1" value="${esc(t)}" ${d.tipo === t ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>
          <small class="suave">Tudo é montado com as questões aprovadas do banco de questões.</small>
        </fieldset>

        <p class="pergunta" id="pergunta-1">Para quem é?</p>
        <p>Escolha a disciplina, a série e a turma.</p>

        <fieldset class="grupo-escolha" id="g-disciplina">
          <legend>Disciplina</legend>
          ${minhas.length ? `<div class="opcoes-botao">${minhas.map((x) => `<label><input type="radio" name="n-disc" value="${x.id}" ${d.disciplinaId === x.id ? 'checked' : ''}><span>${esc(x.nome)}</span></label>`).join('')}</div>` : ''}
          ${outras.length ? (minhas.length
    ? `<details class="outra-disc" ${d.disciplinaId && !minhas.some((x) => x.id === d.disciplinaId) ? 'open' : ''}><summary>Outra disciplina</summary>`
    : '') + `<label class="campo campo-outra"><span class="${minhas.length ? 'sr' : ''}">${minhas.length ? 'Outra disciplina' : 'Escolha a disciplina'}</span>
            <select id="n-disc-outra"><option value="">${minhas.length ? 'Nenhuma' : 'Escolha…'}</option>${outras.map((x) => `<option value="${x.id}">${esc(x.nome)}</option>`).join('')}</select></label>`
    + (minhas.length ? '</details>' : '') : ''}
        </fieldset>

        <fieldset class="grupo-escolha" id="g-serie">
          <legend>Série / ano</legend>
          <div class="opcoes-botao">${estado.series.map((s) => `<label><input type="radio" name="n-serie" value="${esc(s)}"><span>${esc(s)}</span></label>`).join('')}</div>
        </fieldset>

        <fieldset class="grupo-escolha" id="g-turma">
          <legend>Turma <small>pode marcar mais de uma</small></legend>
          ${htmlTurmas(d, 'n-turma')}
        </fieldset>

        <details class="mais-opcoes bloco-bncc-prova oculto" id="bloco-bncc">
          <summary><span class="sum-texto">Quer focar em habilidades da BNCC? <small>(opcional)</small> <span class="etiqueta etiqueta-bncc oculto" id="bncc-marcadas"></span></span></summary>
          <p class="suave mt">Marque as habilidades que a prova deve trabalhar. Se não marcar nenhuma, vale qualquer uma. O número mostra quantas questões prontas o banco tem de cada habilidade.</p>
          <div class="flex bncc-ferramentas">
            <input type="search" id="bncc-busca" placeholder="Procurar (ex.: EF07MA02 ou frações)" aria-label="Procurar habilidade BNCC" autocomplete="off">
            <label class="check"><input type="checkbox" id="bncc-todas"> Mostrar também as que ainda não têm questões</label>
          </div>
          <div id="bncc-resumo" class="bncc-resumo"></div>
          <div id="a-bncc" class="lista-bncc-prova"></div>
        </details>
      </div>
      <div class="barra-acao">
        <span class="suave" id="resumo-1"></span>
        <div class="acoes"><button type="button" class="btn btn-caneta btn-grande" id="passo1-continuar">Continuar ${icone('avancar')}</button></div>
      </div>
    </section>

    <section data-passo="2" class="oculto" aria-labelledby="pergunta-2">
      <div class="card">
        <p class="pergunta" id="pergunta-2">Como escolher as questões?</p>
        <p id="p2-para-quem"></p>

        <div class="escolhas escolhas-modo" role="radiogroup" aria-label="Quem escolhe as questões">
          <label><input type="radio" name="modo" value="auto" checked><span class="escolha"><span class="escolha-ico">${icone('dado', { tamanho: '30' })}</span>
            <strong>O sistema escolhe para mim</strong><small>Você diz quantas questões quer e o sistema sorteia do banco. Depois dá para trocar qualquer uma.</small></span></label>
          <label><input type="radio" name="modo" value="manual"><span class="escolha"><span class="escolha-ico">${icone('lista', { tamanho: '30' })}</span>
            <strong>Eu escolho no banco</strong><small>Você procura no banco de questões e escolhe uma por uma.</small></span></label>
        </div>

        <h3 class="sub-pergunta" id="t-dif">Qual a dificuldade?</h3>
        <div class="escolhas escolhas-dif" role="radiogroup" aria-labelledby="t-dif">
          ${DIFICULDADES.map(([v, nome, apoio]) => `<label><input type="radio" name="dif" value="${v}" ${d.dificuldade === v ? 'checked' : ''}><span class="escolha"><strong>${nome}</strong><small>${apoio}</small></span></label>`).join('')}
        </div>

        <div id="painel-auto">
          <h3 class="sub-pergunta">Quantas questões?</h3>
          <div class="contadores">
            <div class="contador-q">
              <label for="a-objetivas">De múltipla escolha</label>
              <div class="passo-num">
                <button type="button" class="btn" data-menos="a-objetivas" aria-label="Uma questão de múltipla escolha a menos">−</button>
                <input type="number" min="0" max="100" inputmode="numeric" id="a-objetivas" value="${auto.objetivas}">
                <button type="button" class="btn" data-mais="a-objetivas" aria-label="Uma questão de múltipla escolha a mais">+</button>
              </div>
            </div>
            <div class="contador-q">
              <label for="a-discursivas">Discursivas <small>o aluno escreve a resposta</small></label>
              <div class="passo-num">
                <button type="button" class="btn" data-menos="a-discursivas" aria-label="Uma questão discursiva a menos">−</button>
                <input type="number" min="0" max="100" inputmode="numeric" id="a-discursivas" value="${auto.discursivas}">
                <button type="button" class="btn" data-mais="a-discursivas" aria-label="Uma questão discursiva a mais">+</button>
              </div>
            </div>
          </div>
          <div id="disponiveis" role="status" aria-live="polite"></div>
        </div>

        <p id="bncc-escolhidas" class="bncc-escolhidas oculto"></p>

        <details class="mais-opcoes" id="mais-opcoes-nova">
          <summary>Mais opções <small id="mais-opcoes-dica">assuntos, questões repetidas, nome</small></summary>
          <div class="so-auto">
            <div class="campo mt"><span>Só destes assuntos <small class="suave">(sem marcar nenhum, vale qualquer assunto)</small></span><div id="a-assuntos" class="opcoes-botao"></div></div>
            <label class="check"><input type="checkbox" id="a-evitar" checked> Evitar questões que já caíram em outras provas desta série</label>
            <label class="check"><input type="checkbox" id="a-semserie"> Usar também questões que não têm série marcada</label>
          </div>
          <div class="grade mt grade-nome">
            <label class="campo"><span>Nome</span><input type="text" id="titulo" placeholder="Preenchido automaticamente"></label>
          </div>
        </details>
      </div>
      <div class="barra-acao">
        <button type="button" class="btn" id="passo2-voltar">${icone('voltar')} Voltar</button>
        <div class="acoes"><button type="button" class="btn btn-caneta btn-grande" id="continuar"></button></div>
      </div>
    </section>
    </div>`;

  const titulo = $('#titulo', el);
  titulo.oninput = () => { tituloEditado = !!titulo.value.trim(); };
  const atualizarTitulo = () => { if (!tituloEditado) titulo.value = tituloSugerido(d); };

  const cfg = () => ({ ...d, ...auto });

  // ---------------- BNCC ----------------
  // Habilidades BNCC da disciplina e série, com quantas questões aprovadas cada uma tem no banco.
  // Padrão: só as que têm questões. "Mostrar também..." lista as da BNCC que ainda não têm questões.
  let bnccTodas = false;
  let bnccBusca = '';
  // Conta exatamente as questões que o sorteio usaria (disciplina, série, dificuldade, assuntos e,
  // no modo automático, só os tipos pedidos) — sem o próprio filtro de BNCC.
  function tiposPedidos() {
    const pedidos = ['objetiva', 'discursiva'].filter((t) => (t === 'objetiva' ? auto.objetivas : auto.discursivas) > 0);
    return d.modo === 'auto' && pedidos.length ? pedidos : ['objetiva', 'discursiva'];
  }
  function contagemBncc() {
    const base = { ...cfg(), bncc: [], dificuldade: d.dificuldade || 'mista' };
    const tipos = tiposPedidos();
    const cont = {};
    tipos.forEach((t) => candidatas(todas, base, t).forEach((q) => (q.bncc || []).forEach((c) => (cont[c] = (cont[c] || 0) + 1))));
    return cont;
  }
  // nenhuma questão aprovada com disciplina/série/dificuldade/assuntos escolhidos (ignorando a BNCC)?
  const semCandidatas = () => {
    const base = { ...cfg(), bncc: [], dificuldade: d.dificuldade || 'mista' };
    return tiposPedidos().every((t) => !candidatas(todas, base, t).length);
  };
  function desenharBncc() {
    $('#bloco-bncc', el).classList.toggle('oculto', !d.disciplinaId || !d.serie);
    const box = $('#a-bncc', el);
    const resumo = $('#bncc-resumo', el);
    const marcadas = $('#bncc-marcadas', el);
    marcadas.textContent = auto.bncc.length ? plural(auto.bncc.length, 'marcada', 'marcadas') : '';
    marcadas.classList.toggle('oculto', !auto.bncc.length);
    desenharBnccEscolhidas();
    if (!d.disciplinaId || !d.serie) {
      auto.bncc = [];
      resumo.innerHTML = '';
      box.innerHTML = '<small class="suave">Escolha disciplina e série.</small>';
      return;
    }
    const cont = contagemBncc();
    let codigos = Object.keys(cont);
    if (bnccTodas) {
      const catalogo = sugerirBncc({ disciplina: nomeDisciplina(d.disciplinaId), serie: d.serie, limite: 1000 }).map((h) => h.c);
      codigos = [...new Set([...codigos, ...catalogo, ...auto.bncc])];
    } else codigos = [...new Set([...codigos, ...auto.bncc])];
    // marcadas primeiro, depois as que têm mais questões, depois pela ordem do código
    codigos.sort((a, b) => (auto.bncc.includes(b) - auto.bncc.includes(a)) || ((cont[b] || 0) - (cont[a] || 0)) || a.localeCompare(b));
    const termo = bnccBusca.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const visiveis = termo
      ? codigos.filter((c) => (c + ' ' + descricaoBncc(c)).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(termo))
      : codigos;

    const comQuestoes = Object.keys(cont).length;
    resumo.innerHTML = `${comQuestoes === 1 ? '1 habilidade tem' : comQuestoes + ' habilidades têm'} questões no banco`
      + (auto.bncc.length ? ` · <b>${plural(auto.bncc.length, 'marcada', 'marcadas')}</b> <button type="button" class="btn btn-sm btn-fantasma" id="bncc-limpar">Desmarcar todas</button>` : '');
    box.innerHTML = visiveis.length
      ? visiveis.map((c) => {
        const n = cont[c] || 0;
        const desc = descricaoBncc(c);
        return `<label class="check check-bncc ${n ? '' : 'sem-questoes'}" title="${esc(desc)}"><input type="checkbox" value="${c}" ${auto.bncc.includes(c) ? 'checked' : ''}>
          <span><b>${c}</b> <small>${n ? `(${plural(n, 'questão', 'questões')})` : '(nenhuma questão no banco)'}</small><br>
          <small class="suave">${esc(desc.slice(0, 130)) || 'Código fora do catálogo do fundamental'}${desc.length > 130 ? '…' : ''}</small></span></label>`;
      }).join('')
      : `<small class="suave">${termo ? 'Nenhuma habilidade encontrada com essa busca.'
        : comQuestoes ? '' : semCandidatas() ? 'Ainda não há questões prontas para esta disciplina e série.' : 'As questões encontradas não têm habilidade BNCC marcada.'}</small>`;
    const limpar = $('#bncc-limpar', el);
    if (limpar) limpar.onclick = () => { auto.bncc = []; desenharBncc(); desenharDisponiveis(); };
  }
  // no passo 2: lembrete das habilidades marcadas, com atalho para mudar
  function desenharBnccEscolhidas() {
    const p = $('#bncc-escolhidas', el);
    p.classList.toggle('oculto', !auto.bncc.length);
    p.innerHTML = auto.bncc.length
      ? `Só questões ${auto.bncc.length === 1 ? 'da habilidade' : 'das habilidades'} BNCC ${auto.bncc.map((c) => `<span class="etiqueta etiqueta-bncc" title="${esc(descricaoBncc(c))}">${c}</span>`).join(' ')}
         <button type="button" class="btn btn-sm btn-fantasma" id="bncc-mudar">Mudar</button>`
      : '';
    const mudar = $('#bncc-mudar', el);
    if (mudar) mudar.onclick = () => { irPasso(1); $('#bloco-bncc', el).open = true; $('#bloco-bncc summary', el).focus(); };
  }

  function desenharAssuntos() {
    const lista = d.disciplinaId ? assuntosDa(d.disciplinaId) : [];
    auto.assuntos = auto.assuntos.filter((id) => lista.some((a) => a.id === id));
    $('#a-assuntos', el).innerHTML = lista.length
      ? lista.map((a) => `<label><input type="checkbox" value="${a.id}" ${auto.assuntos.includes(a.id) ? 'checked' : ''}><span>${esc(a.nome)}</span></label>`).join('')
      : `<small class="suave">${d.disciplinaId ? 'Esta disciplina não tem assuntos cadastrados.' : 'Escolha a disciplina.'}</small>`;
  }

  // o que o professor pode mudar para encontrar mais questões
  const dicas = () => [
    d.dificuldade !== 'mista' && 'escolha a dificuldade “Misturada”',
    auto.bncc.length && 'desmarque habilidades da BNCC',
    auto.assuntos.length && 'desmarque assuntos',
  ].filter(Boolean);
  // quantas questões existem para o que foi pedido, em frase simples
  function desenharDisponiveis() {
    const box = $('#disponiveis', el);
    if (!d.disciplinaId || !d.serie || !d.dificuldade) { box.className = ''; box.innerHTML = ''; return; }
    const nObj = candidatas(todas, cfg(), 'objetiva').length;
    const nDisc = candidatas(todas, cfg(), 'discursiva').length;
    const ok = nObj >= auto.objetivas && nDisc >= auto.discursivas;
    box.className = 'disponiveis ' + (ok ? 'gabarito-box' : 'aviso');
    const tem = `${plural(nObj, 'questão', 'questões')} de múltipla escolha e ${plural(nDisc, 'discursiva', 'discursivas')}`;
    if (!nObj && !nDisc) {
      box.innerHTML = `<b>Ainda não há questões prontas no banco para esta escolha.</b> Para ter mais opções, ${juntarE([...dicas(), 'cadastre novas questões']).replace(/ e ([^,]*)$/, ' ou $1')}.`;
      return;
    }
    if (ok) { box.innerHTML = `${icone('check')} O banco tem <b>${tem}</b> que servem para esta prova.`; return; }
    const faltas = [nObj < auto.objetivas && `${plural(nObj, 'questão', 'questões')} de múltipla escolha (você pediu ${auto.objetivas})`,
      nDisc < auto.discursivas && `${plural(nDisc, 'discursiva', 'discursivas')} (você pediu ${auto.discursivas})`].filter(Boolean);
    box.innerHTML = `<b>Só há ${juntarE(faltas)}.</b> A prova vai sair com menos questões.
      Para ter mais opções, ${juntarE([...dicas(), 'cadastre novas questões']).replace(/ e ([^,]*)$/, ' ou $1')}.`;
  }

  function desenharResumo1() {
    $('#resumo-1', el).textContent = paraQuem(d);
    $('#p2-para-quem', el).textContent = paraQuem(d) ? 'Prova de ' + paraQuem(d) + '.' : '';
  }

  // tudo que muda quando disciplina, série, dificuldade etc. mudam
  function mudou(k) {
    if (['disciplinaId', 'serie', 'tipo'].includes(k)) atualizarTitulo();
    if (k === 'disciplinaId') desenharAssuntos();
    if (k === 'disciplinaId' || k === 'serie') auto.bncc = [];
    if (['disciplinaId', 'serie', 'dificuldade'].includes(k)) desenharBncc();
    desenharDisponiveis();
    desenharResumo1();
  }

  // ---------------- passo 1: disciplina, série, turmas ----------------
  const outra = $('#n-disc-outra', el);
  $$('input[name=n-disc]', el).forEach((r) => (r.onchange = () => { d.disciplinaId = r.value; if (outra) outra.value = ''; mudou('disciplinaId'); }));
  if (outra) {
    if (d.disciplinaId && !minhas.some((x) => x.id === d.disciplinaId)) outra.value = d.disciplinaId;
    outra.onchange = () => {
      d.disciplinaId = outra.value || ($('input[name=n-disc]:checked', el) || {}).value || '';
      if (outra.value) $$('input[name=n-disc]', el).forEach((r) => (r.checked = false));
      mudou('disciplinaId');
    };
  }
  $$('input[name=n-serie]', el).forEach((r) => (r.onchange = () => { d.serie = r.value; mudou('serie'); }));
  $('#g-turma [data-turmas]', el).addEventListener('change', (e) => { d.turma = lerTurmas(e.currentTarget); mudou('turma'); });

  // ---------------- passo 2: modo, dificuldade, quantidades ----------------
  $$('input[name=dif]', el).forEach((r) => (r.onchange = () => { d.dificuldade = r.value; mudou('dificuldade'); }));
  $$('input[name="n-tipo-p1"]', el).forEach((r) => (r.onchange = () => { d.tipo = r.value; mudou('tipo'); }));

  const aoMudarQtd = () => { desenharBncc(); desenharDisponiveis(); };
  $('#a-objetivas', el).oninput = (e) => { auto.objetivas = qtd(e.target.value); aoMudarQtd(); };
  $('#a-discursivas', el).oninput = (e) => { auto.discursivas = qtd(e.target.value); aoMudarQtd(); };
  $('#painel-auto', el).addEventListener('click', (e) => {
    const b = e.target.closest('[data-mais], [data-menos]');
    if (!b) return;
    const campo = $('#' + (b.dataset.mais || b.dataset.menos), el);
    campo.value = qtd(Number(campo.value) + (b.dataset.mais ? 1 : -1));
    campo.dispatchEvent(new Event('input'));
  });
  // marca/desmarca uma habilidade (as que estão escondidas pela busca continuam marcadas)
  $('#a-bncc', el).onchange = (e) => {
    const c = e.target.value;
    if (!c) return;
    auto.bncc = e.target.checked ? [...new Set([...auto.bncc, c])] : auto.bncc.filter((x) => x !== c);
    desenharBncc();
    desenharDisponiveis();
  };
  $('#bncc-busca', el).oninput = (e) => { bnccBusca = e.target.value; desenharBncc(); };
  $('#bncc-todas', el).onchange = (e) => { bnccTodas = e.target.checked; carregarBncc().then(desenharBncc); };
  $('#a-assuntos', el).onchange = () => { auto.assuntos = $$('#a-assuntos input:checked', el).map((c) => c.value); desenharBncc(); desenharDisponiveis(); };
  $('#a-evitar', el).onchange = (e) => { auto.evitarRepetidas = e.target.checked; };
  $('#a-semserie', el).onchange = (e) => { auto.incluirSemSerie = e.target.checked; desenharBncc(); desenharDisponiveis(); };

  function desenharModo() {
    $('#painel-auto', el).classList.toggle('oculto', d.modo !== 'auto');
    $('.so-auto', el).classList.toggle('oculto', d.modo !== 'auto');
    $('#mais-opcoes-dica', el).textContent = d.modo === 'auto' ? 'assuntos, questões repetidas, nome' : 'nome';
    $('#continuar', el).innerHTML = d.modo === 'auto' ? `${icone('dado')} Sortear as questões` : `Abrir o banco de questões ${icone('avancar')}`;
  }
  $$('input[name=modo]', el).forEach((r) => (r.onchange = () => { d.modo = r.value; desenharModo(); desenharBncc(); desenharDisponiveis(); }));

  // ---------------- navegação entre passos ----------------
  function irPasso(n) {

    $$('[data-passo]', el).forEach((s) => s.classList.toggle('oculto', Number(s.dataset.passo) !== n));
    $$('#etapas li', el).forEach((li, i) => {
      li.className = i + 1 < n ? 'feita' : i + 1 === n ? 'atual' : '';
      if (i + 1 === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
    const p = $(`#pergunta-${n}`, el);
    if (p) { p.tabIndex = -1; p.focus({ preventScroll: true }); }
  }
  $('#passo1-continuar', el).onclick = () => {
    const f = faltando(d).filter((x) => x !== 'dificuldade');
    if (f.length) {
      toast('Falta escolher: ' + juntarE(f) + '.', 'erro');
      const alvo = { disciplina: '#g-disciplina', 'série/ano': '#g-serie', turma: '#g-turma' }[f[0]];
      const g = $(alvo, el);
      g.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const primeiro = $('input, select', g);
      if (primeiro) primeiro.focus({ preventScroll: true });
      return;
    }
    irPasso(2);
  };
  $('#passo2-voltar', el).onclick = () => irPasso(1);

  // ---------------- ação final: sortear ou abrir o banco ----------------
  $('#continuar', el).onclick = async () => {
    const f = faltando(d);
    if (f.length) return toast('Falta escolher: ' + juntarE(f) + '.', 'erro');
    if (atual.itens.length && atual.alterada && !(await confirmar('Começar uma prova nova?', `Você já tem uma prova em montagem com ${plural(atual.itens.length, 'questão', 'questões')}. Se continuar, ela será descartada.`, 'Começar nova', 'btn-caneta'))) return;
    const dados = { ...d, titulo: titulo.value.trim() || tituloSugerido(d), opcoes: { ...OPCOES_PADRAO } };

    if (d.modo === 'manual') {
      montagem.salvar({ provaId: null, dados: { ...dados, auto: { ...auto } }, itens: [], alterada: false });
      filtrarBancoPara({ ...dados, bncc: auto.bncc });
      toast('O banco já está filtrado para esta prova. Clique em “Pôr na prova” nas questões que quiser.');
      return ir('/banco');
    }

    if (!auto.objetivas && !auto.discursivas) return toast('Diga quantas questões a prova deve ter.', 'erro');
    const c = cfg();
    const r = sortearProva(todas, c, await buscarUsadas(c.disciplinaId, c.serie));
    if (!r.questoes.length) return toast('Não há questões prontas no banco para essa escolha.', 'erro');
    montagem.salvar({ provaId: null, dados: { ...dados, auto: { ...auto } }, itens: r.questoes.map((q) => ({ questaoId: q.id, valor: fmtValor(q.valor) })), alterada: true });
    const faltas = [r.faltaram.objetiva && `${r.faltaram.objetiva} de múltipla escolha`, r.faltaram.discursiva && plural(r.faltaram.discursiva, 'discursiva', 'discursivas')].filter(Boolean);
    toast(faltas.length ? `Foram sorteadas ${r.questoes.length} questões. Faltaram ${faltas.join(' e ')} no banco.` : `${r.questoes.length} questões sorteadas. Confira e salve.`, faltas.length ? 'erro' : 'ok');
    ir('/provas/montar');
  };

  atualizarTitulo();
  desenharAssuntos();
  desenharModo();
  desenharBncc();
  desenharDisponiveis();
  desenharResumo1();

}

// ---------------------------------------------------------------------------
// Prova em montagem: conferir questões e pontos, salvar ou mandar para a coordenação
// ---------------------------------------------------------------------------
export async function telaProvaEditor(el) {
  const m = montagem.ler();
  if (!m.provaId && !m.itens.length && !m.dados.disciplinaId) return ir('/provas/nova');

  const todas = await api.get('/questoes');
  const porId = Object.fromEntries(todas.map((q) => [q.id, q]));
  const d = m.dados;
  d.opcoes = { ...OPCOES_PADRAO, ...(d.opcoes || {}) };
  if (!d.tipo) d.tipo = 'Prova';
  if (!d.modo) d.modo = 'manual';
  // sugere disciplina/série a partir das questões escolhidas
  if (!d.disciplinaId && m.itens.length) d.disciplinaId = (porId[m.itens[0].questaoId] || {}).disciplinaId || '';
  if (!d.serie && m.itens.length) d.serie = (porId[m.itens[0].questaoId] || {}).serie || '';

  const salvarLocal = () => { m.alterada = true; montagem.salvar(m); };
  const cfgSorteio = () => ({ ...AUTO_PADRAO, ...(d.auto || {}), disciplinaId: d.disciplinaId, serie: d.serie, dificuldade: d.dificuldade || 'mista' });
  let cacheUsadas = { chave: null, ids: new Set() };
  async function usadas() {
    const chave = d.disciplinaId + '|' + d.serie;
    if (cacheUsadas.chave !== chave) cacheUsadas = { chave, ids: await buscarUsadas(d.disciplinaId, d.serie, m.provaId || '') };
    return cacheUsadas.ids;
  }
  // valor total digitado pelo professor x calculado (soma dos valores)
  if (d.valorTotalAuto === undefined) d.valorTotalAuto = !String(d.valorTotal || '').trim();
  // avaliação adaptada (AEE / inclusão)
  d.adaptada = !!d.adaptada;
  const adp = { publico: '', recursos: [], observacoes: '', ...(d.adaptacao || {}) };
  adp.recursos = Array.isArray(adp.recursos) ? adp.recursos.filter((r) => RECURSOS_ADAPTACAO[r]) : [];
  d.adaptacao = d.adaptada ? adp : null;
  // bimestre / etapa: os períodos do calendário da escola (se houver); senão, texto livre
  const periodos = (estado.calendario || []).map((c) => c.nome).filter(Boolean);
  const campoBimestre = periodos.length
    ? `<select data-k="bimestre"><option value="">Escolha…</option>
        ${[...periodos, ...(d.bimestre && !periodos.includes(d.bimestre) ? [d.bimestre] : [])].map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select>`
    : `<input type="text" data-k="bimestre" placeholder="Ex.: 2º bimestre" value="${esc(d.bimestre || '')}">`;

  el.innerHTML = `
    <div class="editor-prova">
    <div class="cabecalho-pagina topo-prova">
      <div class="topo-texto">
        <p class="sobretitulo">${m.provaId ? 'Editando a prova' : 'Prova em montagem'} <span class="etiqueta etiqueta-aee ${d.adaptada ? '' : 'oculto'}" id="ed-aee">Adaptada (AEE)</span></p>
        <h1 id="ed-titulo"></h1>
        <p id="ed-para-quem"></p>
      </div>
      <div class="acoes">
        <details class="menu-mais" id="menu-mais">
          <summary class="btn">Mais ${icone('baixo')}</summary>
          <div>
            <small class="menu-grupo">Questões</small>
            <button type="button" class="btn" id="ressortear">${icone('dado')} Sortear tudo de novo</button>
            <button type="button" class="btn" id="embaralhar">${icone('trocar')} Embaralhar a ordem</button>
            <button type="button" class="btn" id="ordem-dificuldade">${icone('baixo')} Organizar por dificuldade (fácil → difícil)</button>
            <button type="button" class="btn" id="ordem-assunto">${icone('camadas')} Organizar por assunto</button>
            <small class="menu-grupo">Pontos</small>
            <button type="button" class="btn" id="usar-valores">Usar os pontos de cada questão</button>
            <button type="button" class="btn" id="distribuir">Dividir os pontos igualmente</button>
            <small class="menu-grupo">Prova</small>
            <button type="button" class="btn" id="abrir-opcoes">${icone('lapis')} Mudar nome, turma e folha</button>
            <button type="button" class="btn" id="abrir-aee">${icone('usuarios')} Avaliação adaptada (AEE)</button>
            <button type="button" class="btn" id="previa">${icone('impressora')} Salvar e ver como fica no papel</button>
            <button type="button" class="btn btn-perigo" id="descartar">${icone('fechar')} ${m.provaId ? 'Cancelar as mudanças' : 'Descartar esta prova'}</button>
          </div>
        </details>
      </div>
    </div>

    <div class="card card-questoes">
      <div class="titulo-lista">
        <h2>Questões <span class="suave" id="n-itens"></span></h2>
        <p class="suave" id="tipos-itens"></p>
      </div>
      <ol class="itens-prova" id="itens"></ol>
      <div class="rodape-lista">
        <div id="soma-valores" aria-live="polite"></div>
        <button type="button" class="btn" id="ir-banco">${icone('mais')} Adicionar mais questões</button>
      </div>
    </div>

    <div class="card card-opcoes">
      <details class="mais-opcoes" id="mais-opcoes">
        <summary>Mais opções <small>nome, turma, cabeçalho da folha, adaptação e impressão</small></summary>

        <section class="grupo-opcoes" id="grupo-nome">
          <h3>Nome e turma</h3>
          <div class="grade">
            <label class="campo campo-largo"><span>Nome da prova</span><input type="text" data-k="titulo" placeholder="Ex.: Avaliação Bimestral de Matemática" value="${esc(d.titulo || '')}"></label>
            <label class="campo"><span>Tipo</span><select data-k="tipo">${TIPOS_PROVA.map((t) => `<option>${t}</option>`).join('')}</select></label>
            <label class="campo"><span>Disciplina</span><select data-k="disciplinaId"><option value="">Escolha…</option>
              ${disciplinasAtivas().map((x) => `<option value="${x.id}">${esc(x.nome)}</option>`).join('')}</select></label>
            <label class="campo"><span>Série / ano</span><select data-k="serie"><option value="">Escolha…</option>
              ${estado.series.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
            <label class="campo"><span>Dificuldade</span><select data-k="dificuldade"><option value="">Escolha…</option>
              ${DIFICULDADES.map(([v, nome]) => `<option value="${v}">${nome}</option>`).join('')}</select></label>
          </div>
          <fieldset class="grupo-escolha"><legend>Turma <small>pode marcar mais de uma</small></legend>${htmlTurmas(d, 'ed-turma')}</fieldset>
          <p id="aviso-filtros" class="aviso oculto">Você mudou a disciplina, a série ou a dificuldade. As questões que já estão na prova continuam nela.</p>
        </section>

        <section class="grupo-opcoes">
          <h3>Cabeçalho da folha</h3>
          <div class="grade">
            <label class="campo"><span>Bimestre / etapa</span>${campoBimestre}</label>
            <label class="campo"><span>Data da prova</span><input type="date" data-k="data" value="${esc(d.data || '')}"></label>
            <label class="campo"><span>A prova vale (pontos)</span><input type="text" inputmode="decimal" data-k="valorTotal" placeholder="Soma das questões" value="${esc(d.valorTotalAuto ? '' : d.valorTotal || '')}"></label>
          </div>
          <label class="campo"><span>Conteúdo</span><input type="text" data-k="conteudo" placeholder="Se deixar vazio, usa os assuntos das questões" value="${esc(d.conteudo || '')}"></label>
          <label class="campo"><span>Recado para o aluno</span><textarea data-k="instrucoes" rows="2" placeholder="Se deixar vazio: Leia com atenção as questões antes de responder e marque a opção correta em cada questão.">${esc(d.instrucoes || '')}</textarea></label>
        </section>

        <section class="grupo-opcoes grupo-aee" id="grupo-aee">
          <h3>Avaliação adaptada (AEE / inclusão)</h3>
          <label class="check"><input type="checkbox" id="aee-marcar" ${d.adaptada ? 'checked' : ''}> Esta é uma avaliação adaptada</label>
          <div id="aee-campos" class="${d.adaptada ? '' : 'oculto'}">
            <label class="campo"><span>Para quem</span><input type="text" id="aee-publico" maxlength="200" placeholder="Ex.: estudantes com baixa visão" value="${esc(adp.publico)}"></label>
            <fieldset class="grupo-escolha"><legend>Recursos</legend>
              <div class="checks-coluna" id="aee-recursos">
                ${Object.entries(RECURSOS_ADAPTACAO).map(([k, r]) => `<label class="check"><input type="checkbox" value="${k}" ${adp.recursos.includes(k) ? 'checked' : ''}> ${esc(r)}</label>`).join('')}
              </div>
            </fieldset>
            <label class="campo"><span>Observações <small class="suave">(se quiser)</small></span><textarea id="aee-obs" rows="2" maxlength="1000" placeholder="Ex.: ler as questões em voz alta; aplicar em sala separada">${esc(adp.observacoes)}</textarea></label>
          </div>
        </section>

        <section class="grupo-opcoes">
          <h3>Impressão</h3>
          <div class="grade">
            <label class="campo"><span>Quantas cópias</span><input type="number" min="0" inputmode="numeric" data-k="copias" value="${esc(d.copias || '')}" placeholder="Nº de alunos"></label>
            <label class="campo"><span>Versões da prova</span><select data-o="versoes">${[1, 2, 3, 4].map((n) => `<option value="${n}">${n === 1 ? 'Uma só' : n + ' versões (' + 'ABCD'.slice(0, n).split('').join(', ') + ')'}</option>`).join('')}</select></label>
            <label class="campo"><span>Colunas</span><select data-o="colunas"><option value="1">1 coluna</option><option value="2">2 colunas</option></select></label>
            <label class="campo"><span>Tamanho da letra</span><select data-o="fonte">${[11, 12, 13, 14, 16, 18].map((n) => `<option value="${n}">${n}${{ 12: ' (normal)', 16: ' (letra grande)', 18: ' (letra bem grande)' }[n] || ''}</option>`).join('')}</select></label>
          </div>
          <div class="checks-coluna">
            <label class="check"><input type="checkbox" data-o="embaralharAlternativas"> Embaralhar as alternativas em cada versão</label>
            <label class="check"><input type="checkbox" data-o="cartaoResposta"> Incluir cartão-resposta</label>
            <label class="check"><input type="checkbox" data-o="mostrarBncc"> Mostrar a habilidade BNCC em cada questão</label>
          </div>
        </section>
      </details>
    </div>

    <div class="barra-acao">
      <span class="suave" id="resumo-barra"></span>
      <div class="acoes">
        <button type="button" class="btn" id="salvar">${icone('disco')} Salvar rascunho</button>
        <button type="button" class="btn btn-caneta btn-grande" id="salvar-enviar">${icone('entrada')} Salvar e mandar para a coordenação</button>
      </div>
    </div>
    </div>`;

  const menu = $('#menu-mais', el);
  fecharMenuAoSair(menu);
  const opcoes = $('#mais-opcoes', el);

  function desenharTopo() {
    $('#ed-titulo', el).textContent = String(d.titulo || '').trim() || 'Prova sem nome';
    const pq = [paraQuem(d), d.dificuldade ? 'Dificuldade: ' + nomeDificuldade(d.dificuldade) : ''].filter(Boolean).join(' · ');
    $('#ed-para-quem', el).textContent = pq || 'Falta dizer para quem é a prova (abra “Mais opções”).';
  }

  // campos [data-k] -> d
  $$('[data-k]', el).forEach((c) => {
    if (c.tagName === 'SELECT') c.value = d[c.dataset.k] ?? '';
    c.addEventListener(c.tagName === 'SELECT' ? 'change' : 'input', () => { d[c.dataset.k] = c.value; aoMudarCampo(c.dataset.k); });
  });
  $('[data-turmas]', el).addEventListener('change', (e) => { d.turma = lerTurmas(e.currentTarget); aoMudarCampo('turma'); });
  function aoMudarCampo(k) {
    if (['disciplinaId', 'serie', 'dificuldade'].includes(k) && m.itens.length) $('#aviso-filtros', el).classList.remove('oculto');
    // filtros de assunto/BNCC pertencem à disciplina (e a BNCC também à série): mudou, limpa
    if (d.auto && k === 'disciplinaId') d.auto = { ...d.auto, assuntos: [], bncc: [] };
    if (d.auto && k === 'serie') d.auto = { ...d.auto, bncc: [] };
    if (k === 'valorTotal') { d.valorTotalAuto = !String(d.valorTotal || '').trim(); desenharSoma(); }
    desenharTopo();
    salvarLocal();
  }
  // opções de impressão
  $$('[data-o]', el).forEach((c) => {
    const k = c.dataset.o;
    if (c.type === 'checkbox') c.checked = !!d.opcoes[k];
    else c.value = String(d.opcoes[k]);
    c.addEventListener('change', () => { d.opcoes[k] = c.type === 'checkbox' ? c.checked : Number(c.value); salvarLocal(); });
  });

  // ---------------- avaliação adaptada (AEE) ----------------
  const aeeCampos = $('#aee-campos', el);
  $('#aee-marcar', el).onchange = (e) => {
    d.adaptada = e.target.checked;
    d.adaptacao = d.adaptada ? adp : null;
    aeeCampos.classList.toggle('oculto', !d.adaptada);
    $('#ed-aee', el).classList.toggle('oculto', !d.adaptada);
    salvarLocal();
  };
  $('#aee-publico', el).oninput = (e) => { adp.publico = e.target.value; salvarLocal(); };
  $('#aee-obs', el).oninput = (e) => { adp.observacoes = e.target.value; salvarLocal(); };
  $('#aee-recursos', el).onchange = (e) => {
    adp.recursos = $$('#aee-recursos input:checked', el).map((c) => c.value);
    // letra ampliada: sugere 16 pt (se a letra estiver menor)
    if (e.target.value === 'fonte_ampliada' && e.target.checked && d.opcoes.fonte < 16) {
      d.opcoes.fonte = 16;
      $('[data-o="fonte"]', el).value = '16';
      toast('Tamanho da letra mudou para 16 (letra grande).', 'ok');
    }
    salvarLocal();
  };
  function abrirAee() {
    opcoes.open = true;
    $('#grupo-aee', el).scrollIntoView({ block: 'start', behavior: 'smooth' });
    $('#aee-marcar', el).focus({ preventScroll: true });
  }

  // soma dos valores x valor total da prova, em frase simples
  function desenharSoma() {
    const soma = somaValores(m.itens);
    const total = d.valorTotalAuto ? null : numValor(d.valorTotal); // vazio = total acompanha a soma
    const semValor = m.itens.filter((it) => numValor(it.valor) == null).length;
    const box = $('#soma-valores', el);
    $('#resumo-barra', el).textContent = m.itens.length ? `${plural(m.itens.length, 'questão', 'questões')} · ${rotuloPontos(soma) || '0 ponto'}` : '';
    if (!m.itens.length) { box.className = ''; return (box.innerHTML = ''); }
    const bate = total == null || Math.abs(total - soma) < 0.005;
    const avisoSem = semValor ? ` <span class="suave">· ${semValor === 1 ? '1 questão está' : semValor + ' questões estão'} sem pontos</span>` : '';
    if (bate) {
      box.className = 'total-pontos';
      box.innerHTML = `Total: <b>${rotuloPontos(soma) || '0 ponto'}</b>${avisoSem}`;
      return;
    }
    box.className = 'total-pontos aviso';
    box.innerHTML = `As questões somam <b>${rotuloPontos(soma) || '0 ponto'}</b>, mas a prova vale <b>${rotuloPontos(total)}</b>.${avisoSem}
      <button type="button" class="btn btn-sm" data-distribuir>Dividir os ${fmtValor(total)} pontos igualmente</button>`;
  }
  $('#soma-valores', el).addEventListener('click', (e) => { if (e.target.closest('[data-distribuir]')) distribuir(); });

  function desenharItens() {
    desenharSoma();
    desenharTopo();
    const nObj = m.itens.filter((it) => (porId[it.questaoId] || {}).tipo === 'objetiva').length;
    const nDisc = m.itens.filter((it) => (porId[it.questaoId] || {}).tipo === 'discursiva').length;
    $('#n-itens', el).textContent = m.itens.length ? `(${m.itens.length})` : '';
    $('#tipos-itens', el).textContent = m.itens.length
      ? [nObj && `${nObj} de múltipla escolha`, nDisc && plural(nDisc, 'discursiva', 'discursivas')].filter(Boolean).join(' e ')
      : '';
    $('#ir-banco', el).classList.toggle('oculto', !m.itens.length);
    $('#itens', el).innerHTML = m.itens.length ? m.itens.map((it, i) => {
      const q = porId[it.questaoId];
      const n = i + 1;
      const enunciado = q ? textoPuro(q.enunciado) : '';
      const info = q ? [
        q.tipo === 'objetiva' ? 'Múltipla escolha' : 'Discursiva',
        DIFICULDADE[q.dificuldade] || '',
        q.assuntoId ? esc(nomeAssunto(q.assuntoId)) : '',
      ].filter(Boolean).join(' · ') : '';
      return `<li class="item-prova" data-i="${i}">
        <span class="n" aria-hidden="true">${n}</span>
        <div class="item-texto">
          ${q ? `<p class="resumo"><span class="sr">Questão ${n}: </span>${esc(enunciado.slice(0, 240))}${enunciado.length > 240 ? '…' : ''}</p>
            <p class="item-info">${info}
              ${(q.bncc || []).map((c) => `<span class="etiqueta etiqueta-bncc" title="${esc(descricaoBncc(c))}">${c}</span>`).join(' ')}
              ${q.status !== 'aprovada' ? `${badge(q.status)} <span class="suave">${q.status === 'devolvida' ? 'precisa de ajuste: corrija antes de mandar a prova' : q.status === 'rascunho' ? 'ainda não aprovada: vai junto para a coordenação conferir' : 'ainda não aprovada'}</span>` : ''}</p>`
          : `<p class="resumo"><span class="sr">Questão ${n}: </span><em class="suave">Esta questão não está mais disponível. Tire ela da prova.</em></p>`}
        </div>
        <div class="item-lado">
          <label class="item-valor"><span>Pontos</span><input type="text" inputmode="decimal" data-valor value="${esc(it.valor)}" placeholder="—" aria-label="Pontos da questão ${n}"></label>
          <div class="item-acoes">
            <button type="button" class="btn btn-sm" data-trocar ${q ? '' : 'disabled'} aria-label="Trocar a questão ${n} por outra parecida">${icone('trocar')} Trocar</button>
            <button type="button" class="btn btn-sm btn-perigo" data-remover aria-label="Tirar a questão ${n} da prova">${icone('fechar')} Tirar</button>
            <span class="setas">
              <button type="button" class="btn btn-sm btn-fantasma btn-icone" data-mover="-1" ${i === 0 ? 'disabled' : ''} title="Subir" aria-label="Subir a questão ${n}">${icone('cima')}</button>
              <button type="button" class="btn btn-sm btn-fantasma btn-icone" data-mover="1" ${i === m.itens.length - 1 ? 'disabled' : ''} title="Descer" aria-label="Descer a questão ${n}">${icone('baixo')}</button>
            </span>
          </div>
        </div>
      </li>`;
    }).join('') : `<li class="vazio vazio-prova"><strong>A prova ainda não tem questões</strong>
        Escolha as questões no banco ou peça para o sistema sortear.
        <span class="flex mt">
          <button type="button" class="btn btn-caneta" data-vazio="banco">${icone('mais')} Escolher no banco</button>
          <button type="button" class="btn" data-vazio="sortear">${icone('dado')} O sistema escolhe</button>
        </span></li>`;
  }

  $('#itens', el).addEventListener('click', async (e) => {
    const vazio = e.target.closest('[data-vazio]');
    if (vazio) return vazio.dataset.vazio === 'banco' ? $('#ir-banco', el).click() : ressortear();
    const li = e.target.closest('.item-prova');
    if (!li) return;
    const i = Number(li.dataset.i);
    const mover = e.target.closest('[data-mover]');
    let foco = null;
    if (mover) {
      const j = i + Number(mover.dataset.mover);
      [m.itens[i], m.itens[j]] = [m.itens[j], m.itens[i]];
      foco = `.item-prova[data-i="${j}"] [data-mover="${mover.dataset.mover}"]`;
    } else if (e.target.closest('[data-remover]')) {
      m.itens.splice(i, 1);
      toast(`Questão ${i + 1} tirada da prova.`);
    } else if (e.target.closest('[data-trocar]')) {
      if (faltando(d).filter((x) => x !== 'turma').length) { abrirOpcoes(); return toast('Escolha disciplina, série e dificuldade para o sistema trocar a questão.', 'erro'); }
      const nova = sortearSubstituta(todas, cfgSorteio(), porId[m.itens[i].questaoId], new Set(m.itens.map((x) => x.questaoId)), await usadas());
      if (!nova) return toast('Não há outra questão parecida no banco para trocar.', 'erro');
      // mantém o valor que já estava na prova; se estava vazio, usa o valor sugerido da nova questão
      m.itens[i] = { questaoId: nova.id, valor: String(m.itens[i].valor || '').trim() ? m.itens[i].valor : fmtValor(nova.valor) };
      toast(`Questão ${i + 1} trocada por outra parecida.`, 'ok');
      foco = `.item-prova[data-i="${i}"] [data-trocar]`;
    } else return;
    salvarLocal();
    desenharItens();
    const alvo = foco && $(foco, el);
    if (alvo && !alvo.disabled) alvo.focus();
  });
  $('#itens', el).addEventListener('input', (e) => {
    if (!e.target.matches('[data-valor]')) return;
    m.itens[Number(e.target.closest('.item-prova').dataset.i)].valor = e.target.value;
    desenharSoma();
    salvarLocal();
  });

  // ---------------- ações do menu "Mais" ----------------
  const doMenu = (fn) => (ev) => { menu.open = false; return fn(ev); };
  function abrirOpcoes() {
    opcoes.open = true;
    const t = $('[data-k="titulo"]', el);
    t.scrollIntoView({ block: 'center', behavior: 'smooth' });
    t.focus({ preventScroll: true });
  }
  $('#abrir-opcoes', el).onclick = doMenu(abrirOpcoes);
  $('#abrir-aee', el).onclick = doMenu(abrirAee);

  async function ressortear() {
    if (faltando(d).filter((x) => x !== 'turma').length) { abrirOpcoes(); return toast('Escolha disciplina, série e dificuldade para o sistema sortear.', 'erro'); }
    // mantém a mesma quantidade de objetivas/discursivas da prova atual (ou a configuração do sorteio)
    const cont = (t) => m.itens.filter((it) => (porId[it.questaoId] || {}).tipo === t).length;
    const base = d.auto || AUTO_PADRAO;
    const cfg = m.itens.length
      ? { ...cfgSorteio(), objetivas: cont('objetiva'), discursivas: cont('discursiva') }
      : { ...cfgSorteio(), objetivas: qtd(base.objetivas), discursivas: qtd(base.discursivas) };
    if (!cfg.objetivas && !cfg.discursivas) return toast('Não há quantidade de questões definida para sortear.', 'erro');
    if (m.itens.length && !(await confirmar('Sortear tudo de novo', `Trocar as ${m.itens.length} questões por um novo sorteio (${cfg.objetivas} de múltipla escolha e ${plural(cfg.discursivas, 'discursiva', 'discursivas')})?`, 'Sortear de novo', 'btn-caneta'))) return;
    const r = sortearProva(todas, cfg, await usadas());
    if (!r.questoes.length) return toast('Não há questões prontas no banco para essa escolha.', 'erro');
    m.itens = r.questoes.map((q) => ({ questaoId: q.id, valor: fmtValor(q.valor) }));
    d.modo = 'auto';
    d.auto = { ...(d.auto || AUTO_PADRAO), objetivas: cfg.objetivas, discursivas: cfg.discursivas };
    salvarLocal();
    desenharItens();
    const falta = r.faltaram.objetiva + r.faltaram.discursiva;
    toast(falta ? `Foram sorteadas ${r.questoes.length} questões. Faltaram ${falta} no banco.` : 'Novo sorteio feito.', falta ? 'erro' : 'ok');
  }
  $('#ressortear', el).onclick = doMenu(ressortear);

  $('#ir-banco', el).onclick = () => {
    filtrarBancoPara({ ...d, bncc: (d.auto && d.auto.bncc) || [] });
    ir('/banco');
  };

  $('#usar-valores', el).onclick = doMenu(() => {
    let n = 0;
    m.itens.forEach((it) => {
      const q = porId[it.questaoId];
      if (q && numValor(q.valor) != null) { it.valor = fmtValor(q.valor); n++; }
    });
    if (!n) return toast('Nenhuma questão desta prova tem pontos cadastrados.', 'erro');
    salvarLocal();
    desenharItens();
    toast(`Pontos de ${plural(n, 'questão', 'questões')} aplicados.`, 'ok');
  });

  // divide o valor total da prova igualmente entre as questões (pergunta o total, já preenchido)
  async function distribuir() {
    if (!m.itens.length) return toast('Adicione questões antes de dividir os pontos.', 'erro');
    const atualTotal = !d.valorTotalAuto && numValor(d.valorTotal) != null ? fmtValor(d.valorTotal) : fmtValor(somaValores(m.itens)) || '10';
    const resp = await pedirTexto('Dividir os pontos igualmente', 'Quantos pontos vale a prova inteira?', { textoOk: 'Dividir', classe: 'btn-caneta', valor: atualTotal });
    if (resp == null) return;
    const total = parseFloat(String(resp).replace(',', '.'));
    if (!total || total < 0) return toast('Escreva quantos pontos vale a prova (por exemplo: 10).', 'erro');
    d.valorTotal = fmtValor(total);
    d.valorTotalAuto = false;
    $('[data-k="valorTotal"]', el).value = d.valorTotal;
    const cada = Math.floor((total / m.itens.length) * 100) / 100;
    m.itens.forEach((it, i) => {
      const v = i === m.itens.length - 1 ? total - cada * (m.itens.length - 1) : cada;
      it.valor = String(Math.round(v * 100) / 100).replace('.', ',');
    });
    salvarLocal();
    desenharItens();
    toast(`${fmtValor(total)} pontos divididos entre ${plural(m.itens.length, 'questão', 'questões')}.`, 'ok');
  }
  $('#distribuir', el).onclick = doMenu(distribuir);

  $('#embaralhar', el).onclick = doMenu(() => {
    for (let i = m.itens.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [m.itens[i], m.itens[j]] = [m.itens[j], m.itens[i]];
    }
    salvarLocal();
    desenharItens();
    toast('Ordem das questões embaralhada.', 'ok');
  });
  // organizar: reordena; quando empata, mantém a ordem atual (questão indisponível vai para o fim)
  function organizar(chave, msg) {
    if (m.itens.length < 2) return toast('A prova precisa de pelo menos 2 questões para organizar.', 'erro');
    const pos = new Map(m.itens.map((it, i) => [it, i]));
    m.itens.sort((a, b) => {
      const ka = chave(porId[a.questaoId]);
      const kb = chave(porId[b.questaoId]);
      for (let i = 0; i < ka.length; i++) {
        const c = typeof ka[i] === 'string' ? ka[i].localeCompare(kb[i], 'pt-BR') : ka[i] - kb[i];
        if (c) return c;
      }
      return pos.get(a) - pos.get(b);
    });
    salvarLocal();
    desenharItens();
    toast(msg, 'ok');
  }
  const nivel = (q) => (q ? Number(q.dificuldade) || 2 : 9);
  $('#ordem-dificuldade', el).onclick = doMenu(() => organizar((q) => [nivel(q)], 'Questões organizadas da mais fácil para a mais difícil.'));
  // por assunto (ordem alfabética; sem assunto no fim) e, dentro de cada assunto, da mais fácil para a mais difícil
  $('#ordem-assunto', el).onclick = doMenu(() => organizar((q) => {
    const assunto = q && q.assuntoId ? nomeAssunto(q.assuntoId) : '';
    return [q ? (assunto ? 0 : 1) : 2, assunto, nivel(q)];
  }, 'Questões organizadas por assunto.'));

  $('#descartar', el).onclick = doMenu(async () => {
    if (!(await confirmar(m.provaId ? 'Cancelar as mudanças' : 'Descartar esta prova', m.provaId ? 'Desfazer as mudanças que ainda não foram salvas nesta prova?' : 'Jogar fora a prova em montagem e as questões escolhidas?', m.provaId ? 'Cancelar mudanças' : 'Descartar', 'btn-caneta'))) return;
    const voltar = m.provaId;
    montagem.limpar();
    ir(voltar ? '/provas/' + voltar : '/provas/nova');
  });

  // ---------------- salvar ----------------
  async function salvar() {
    const f = faltando(d);
    if (!String(d.titulo || '').trim()) f.unshift('nome da prova');
    if (f.length) {
      abrirOpcoes();
      throw new Error('Falta preencher: ' + juntarE(f) + '.');
    }
    const corpo = { ...d, adaptada: !!d.adaptada, adaptacao: d.adaptada ? { ...adp } : null, origemId: d.origemId || '', itens: m.itens };
    const p = m.provaId ? await api.put('/provas/' + m.provaId, corpo) : await api.post('/provas', corpo);
    if (p.questoesRemovidas) toast(`${p.questoesRemovidas === 1 ? '1 questão saiu' : p.questoesRemovidas + ' questões saíram'} da prova: não está aprovada ou não existe mais.`, 'erro');
    montagem.limpar();
    return p;
  }
  const comBotoes = (fn) => async () => {
    const bs = $$('.barra-acao .btn, #menu-mais .btn', el);
    bs.forEach((b) => (b.disabled = true));
    try { await fn(); } catch (e) { erro(e); } finally { bs.forEach((b) => (b.disabled = false)); }
  };

  // depois de salvar: tela de sucesso com o próximo passo
  function sucesso(p, enviada) {
    const minhasProvas = pode('provas.ver_todas') ? 'Provas da escola' : 'Minhas provas';
    el.innerHTML = `
      <div class="card tela-sucesso" role="status">
        <span class="ico">${icone('checkCirculo', { tamanho: '64' })}</span>
        <h2 tabindex="-1">${enviada ? 'Prova mandada para a coordenação' : 'Prova salva'}</h2>
        <p>${enviada
    ? 'Agora a coordenação vai conferir a prova. Quando ela for aprovada, você gera a avaliação final (prova, cartão-resposta e gabarito). Se precisar de ajuste, ela volta para você em “' + minhasProvas + '”.'
    : 'Ela ficou guardada como rascunho em “' + minhasProvas + '”. Quando terminar, abra a prova e mande para a coordenação.'}</p>
        <p class="nome-salvo"><b>${esc(p.titulo)}</b><br><small>${esc(paraQuem(p))}</small></p>
        <div class="flex">
          ${enviada
    ? `<a class="btn btn-caneta btn-grande" href="#/provas">${esc(minhasProvas)}</a><a class="btn" href="#/provas/${p.id}">Abrir esta prova</a>`
    : `<a class="btn btn-caneta btn-grande" href="#/provas/${p.id}">Abrir a prova</a><a class="btn" href="#/imprimir/${p.id}">Ver como fica no papel</a>`}
          <a class="btn" href="#/provas/nova">${icone('mais')} Fazer outra prova</a>
        </div>
      </div>`;
    window.scrollTo(0, 0);
    $('.tela-sucesso h2', el).focus({ preventScroll: true });
  }

  $('#salvar', el).onclick = comBotoes(async () => {
    const p = await salvar();
    sucesso(p, false);
  });
  $('#salvar-enviar', el).onclick = comBotoes(async () => {
    if (!m.itens.length) return toast('Adicione questões antes de mandar a prova.', 'erro');
    const p = await salvar();
    try {
      await api.post(`/provas/${p.id}/enviar`, {});
    } catch (e) {
      // a prova ficou salva; só não foi enviada
      toast('A prova foi salva, mas não foi mandada: ' + e.message, 'erro');
      return sucesso(p, false);
    }
    sucesso(p, true);
  });
  $('#previa', el).onclick = doMenu(comBotoes(async () => {
    const p = await salvar();
    ir('/imprimir/' + p.id);
  }));

  desenharItens();
}
