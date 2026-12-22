// Banco de Questões — servidor em Node.js puro (sem dependências).
// Uso: node server.js   (porta padrão 3000; mude com PORT=8080 node server.js)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

// configurações locais em .env (porta, Supabase); na Vercel elas vêm do painel do projeto
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* sem .env: usa o arquivo data/db.json */ }
const { criarArmazenamento } = require('./armazenamento.js');
const { criarDrive } = require('./drive.js');
const drive = criarDrive({
  credenciais: process.env.GOOGLE_CREDENCIAIS,
  pasta: process.env.GOOGLE_DRIVE_PASTA,
  base: process.env.GOOGLE_API_BASE || undefined, // só para testes
  tokenUrl: process.env.GOOGLE_TOKEN_URL || undefined, // só para testes
});
let ultimaAtividade = Date.now(); // último contato com o banco (para o "manter ativo" do servidor local)

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 25 * 1024 * 1024; // questões podem ter imagens em base64
const SESSION_HOURS = 12;
const armazem = criarArmazenamento({
  arquivo: path.join(__dirname, 'data', 'db.json'),
  supabaseUrl: process.env.SUPABASE_URL,
  chaveSecreta: process.env.SUPABASE_SECRET_KEY,
});

// ---------------------------------------------------------------------------
// Permissões e perfis
// ---------------------------------------------------------------------------
const PERMISSOES = {
  'questoes.criar': 'Cadastrar questões com gabarito',
  'questoes.editar_todas': 'Editar questões de outros usuários',
  'questoes.revisar': 'Aprovar ou devolver questões',
  'questoes.excluir_todas': 'Excluir questões de outros usuários',
  'provas.criar': 'Montar provas e listas',
  'provas.ver_todas': 'Ver provas de todos os professores',
  'provas.revisar': 'Aprovar ou devolver provas',
  'provas.imprimir': 'Ver e baixar qualquer avaliação aprovada (pronta para aplicação)',
  'provas.gerar': 'Gerar a versão final das próprias avaliações aprovadas (impressão/PDF, folha de respostas e gabarito)',
  'relatorios.ver': 'Ver acompanhamento de entregas e relatórios da escola',
  'config.ver': 'Consultar configurações, calendário e prazos',
  'usuarios.gerenciar': 'Cadastrar e editar usuários',
  'config.gerenciar': 'Configurar escola, disciplinas, séries e permissões',
  'dados.backup': 'Exportar/restaurar backup e importar questões',
};

const PERFIS = {
  professor: 'Professor(a)',
  supervisao: 'Supervisão / Coordenação',
  direcao: 'Direção',
};

// Matriz da escola: Professor inclui, organiza e gera; Coordenação revisa, aprova, acompanha e cuida do banco;
// Direção configura (cabeçalho, prazos, acessos) e consulta.
const PERMISSOES_PADRAO = {
  professor: ['questoes.criar', 'provas.criar', 'provas.gerar'],
  supervisao: ['questoes.editar_todas', 'questoes.excluir_todas', 'questoes.revisar', 'provas.ver_todas', 'provas.revisar', 'provas.imprimir', 'relatorios.ver', 'config.ver'],
  direcao: ['provas.ver_todas', 'relatorios.ver', 'config.ver', 'usuarios.gerenciar', 'config.gerenciar', 'dados.backup'],
};
const VERSAO_PERMISSOES = 2; // sobe quando os padrões mudam: bancos antigos recebem os padrões novos uma vez

// Fontes disponíveis para a prova impressa (Arial é o padrão das provas da escola)
const FONTES_PROVA = ['arial', 'times', 'verdana', 'publicsans'];
// cabeçalho institucional das provas (modelo da escola: logo do governo | linhas | logo da escola)
const CABECALHO_PADRAO = {
  cabecalho: [
    'GOVERNO DO ESTADO DE RONDÔNIA',
    'SECRETARIA DE ESTADO DA EDUCAÇÃO',
    'ESCOLA ESTADUAL DE ENSINO FUNDAMENTAL E MÉDIO',
    'DEPUTADO GENIVAL NUNES DA COSTA',
  ].join('\n'),
  programa: 'PROGRAMA DE EDUCAÇÃO INTEGRAL DO ESTADO DE RONDÔNIA - PEI',
  logoEsquerda: '/img/cabecalho-governo-ro.png',
  logo: '/img/cabecalho-escola.jpg',
};
// logo: imagem enviada (data URL) ou uma das imagens que acompanham o sistema
const lerLogo = (v) => { const s = String(v || ''); return s.startsWith('data:image/') || /^\/img\/[\w.-]+\.(png|jpe?g)$/.test(s) ? s : ''; };

// A direção nunca perde estas permissões (evita trancar o sistema).
const PERMISSOES_FIXAS_DIRECAO = ['usuarios.gerenciar', 'config.gerenciar'];

// ---------------------------------------------------------------------------
// Banco de dados em arquivo JSON
// ---------------------------------------------------------------------------
let db;

function uid(prefix) {
  return prefix + '_' + crypto.randomBytes(6).toString('hex');
}
function agora() {
  return new Date().toISOString();
}
function hashSenha(senha, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(senha), salt, 32).toString('hex');
  return { salt, hash };
}
function confereSenha(senha, user) {
  if (!user.salt || !user.hash) return false;
  const { hash } = hashSenha(senha, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex'));
}

async function carregarDb() {
  let dados = await armazem.carregar();
  // primeira vez no Supabase: leva junto o que já existe em data/db.json neste computador
  if (!dados && armazem.tipo === 'supabase' && fs.existsSync(DB_FILE)) {
    dados = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    console.log('  Primeira vez no Supabase: enviando os dados de data/db.json…');
  }
  if (dados) {
    db = dados;
    migrar();
  } else {
    db = require('./seed.js')({ uid, agora, hashSenha, PERMISSOES_PADRAO, CABECALHO_PADRAO });
    migrar(); // completa o banco novo (calendário, versão das permissões...)
    console.log('  Banco novo criado.');
  }
  // questões antigas com imagem embutida: a imagem vai para o armazenamento à parte
  imagensPendentes.clear();
  for (const q of db.questoes) {
    if (/src\s*=\s*["']data:image\//i.test(q.enunciado || '')) q.enunciado = extrairImagens(q.enunciado);
    if (/src\s*=\s*["']data:image\//i.test(q.respostaEsperada || '')) q.respostaEsperada = extrairImagens(q.respostaEsperada);
  }
  if (imagensPendentes.size) {
    console.log(`  Separando ${imagensPendentes.size} imagem(ns) das questões…`);
    await armazem.guardarImagens([...imagensPendentes.values()]);
    imagensPendentes.clear();
  }
  await armazem.salvar(db); // só envia o que mudou (nada, se já estava tudo igual)
}

function migrar() {
  db.config = db.config || {};
  db.config.permissoes = db.config.permissoes || JSON.parse(JSON.stringify(PERMISSOES_PADRAO));
  if ((db.config.permissoesVersao || 1) < VERSAO_PERMISSOES) {
    db.config.permissoes = JSON.parse(JSON.stringify(PERMISSOES_PADRAO));
    db.config.permissoesVersao = VERSAO_PERMISSOES;
  }
  if (!Array.isArray(db.config.calendario)) {
    db.config.calendario = ['1º bimestre', '2º bimestre', '3º bimestre', '4º bimestre'].map((nome) => ({ nome, inicio: '', fim: '', prazo: '' }));
  }
  db.seq = db.seq || { questao: db.questoes.length, prova: db.provas.length };
  db.config.turmas = db.config.turmas || ['A', 'B', 'C', 'D', 'E', 'Única'];
  if (db.config.escola && db.config.escola.mostrarLogoPei === undefined) db.config.escola.mostrarLogoPei = true;
  if (db.config.escola && !FONTES_PROVA.includes(db.config.escola.fonteProva)) db.config.escola.fonteProva = 'arial';
  // bancos anteriores ao cabeçalho no modelo da escola
  if (db.config.escola && db.config.escola.cabecalho === undefined) {
    const e = db.config.escola;
    if (e.nome === 'Escola Municipal Exemplo') Object.assign(e, { nome: 'EEEFM Deputado Genival Nunes da Costa', endereco: '', cidade: 'Rondônia' });
    Object.assign(e, CABECALHO_PADRAO, e.logo ? { logo: e.logo } : {});
  }
  db.provas.forEach((p) => {
    if (!p.dificuldade) p.dificuldade = 'mista';
    if (!p.modo) p.modo = 'manual';
    // versões antigas guardavam o valor do item como texto ("2", "1,5")
    p.itens.forEach((it) => {
      if (typeof it.valor === 'string') {
        const n = Number(it.valor.replace(',', '.'));
        it.valor = it.valor.trim() && Number.isFinite(n) ? n : null;
      }
    });
  });
}

// as rotas só marcam que algo mudou; a gravação acontece antes de responder (ver tratarApi)
let alterado = false;
function salvarDb() {
  alterado = true;
}

function permissoesDo(user) {
  const lista = new Set((Object.prototype.hasOwnProperty.call(db.config.permissoes, user.perfil) ? db.config.permissoes[user.perfil] : []).filter((p) => Object.prototype.hasOwnProperty.call(PERMISSOES, p)));
  if (user.perfil === 'direcao') PERMISSOES_FIXAS_DIRECAO.forEach((p) => lista.add(p));
  return [...lista];
}
function pode(user, perm) {
  return permissoesDo(user).includes(perm);
}
function usuarioPublico(u) {
  return { id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, disciplinas: u.disciplinas || [], series: u.series || [], ativo: u.ativo !== false, assistente: !!u.assistente };
}

// ---------------------------------------------------------------------------
// Sessões (em memória — reiniciar o servidor desloga todos)
// ---------------------------------------------------------------------------

function lerCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((par) => {
    const i = par.indexOf('=');
    if (i > 0) out[par.slice(0, i).trim()] = decodificar(par.slice(i + 1).trim()) ?? "";
  });
  return out;
}
// Sessão = cookie assinado com { usuário, validade, marca da senha }. Trocar a senha invalida as sessões antigas.
const SEGREDO_SESSAO = process.env.SESSION_SECRET
  || (process.env.SUPABASE_SECRET_KEY && crypto.createHash('sha256').update('bq-sessao:' + process.env.SUPABASE_SECRET_KEY).digest('hex'))
  || crypto.randomBytes(32).toString('hex');
const marcaSenha = (u) => crypto.createHash('sha256').update(String(u.salt || '') + String(u.hash || '')).digest('base64url').slice(0, 16);
const assinar = (dados) => crypto.createHmac('sha256', SEGREDO_SESSAO).update(dados).digest('base64url');
function cookieSessao(req, u) {
  const dados = Buffer.from(JSON.stringify({ u: u.id, e: Date.now() + SESSION_HOURS * 3600e3, s: marcaSenha(u) })).toString('base64url');
  const seguro = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `sid=${dados}.${assinar(dados)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}${seguro}`;
}
function usuarioDaRequisicao(req) {
  const token = lerCookies(req).sid || '';
  const [dados, assinatura] = token.split('.');
  if (!dados || !assinatura) return null;
  const esperada = assinar(dados);
  if (assinatura.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(assinatura), Buffer.from(esperada))) return null;
  let s;
  try { s = JSON.parse(Buffer.from(dados, 'base64url').toString('utf8')); } catch { return null; }
  if (!s || !(s.e > Date.now())) return null;
  const u = db.usuarios.find((x) => x.id === s.u);
  if (!u || u.ativo === false || s.s !== marcaSenha(u)) return null;
  return u;
}

// ---------------------------------------------------------------------------
// Utilidades de validação
// ---------------------------------------------------------------------------
class HttpError extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}
const falha = (status, msg) => {
  throw new HttpError(status, msg);
};
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
// Valor/peso de questão: aceita "0,5", "0.5", "1"; vazio = sem valor. Guarda como número (até 2 casas).
function lerValor(v, rotulo = 'Valor') {
  const t = String(v == null ? '' : v).trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) falha(400, rotulo + ' inválido: use um número como 0,5 ou 2.');
  if (n > 100) falha(400, rotulo + ' muito alto (máximo 100).');
  return Math.round(n * 100) / 100;
}
// Habilidades da BNCC: EF69AR04 (fundamental), EI03EO01 (infantil), EM13LGG101 (médio)
const RE_BNCC = /^(EF\d{2}[A-Z]{2}\d{2}|EI\d{2}[A-Z]{2}\d{2}|EM13[A-Z]{3}\d{3})$/;
function lerBncc(v, { importando = false } = {}) {
  const lista = (Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/))
    .map((c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .filter(Boolean);
  const validos = [];
  for (const c of lista) {
    if (!RE_BNCC.test(c)) {
      if (importando) continue;
      falha(400, 'Código BNCC inválido: ' + c + ' (exemplo de código: EF69AR04).');
    }
    if (!validos.includes(c)) validos.push(c);
  }
  if (validos.length > 6) falha(400, 'No máximo 6 habilidades BNCC por questão.');
  return validos;
}
const formatarValor = (n) => (n == null || n === '' ? '' : String(n).replace('.', ','));
const semTags = (html) => String(html || '').replace(/<img[^>]*>/gi, '[img]').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').trim();

function registrar(obj, user, acao, comentario) {
  obj.historico = obj.historico || [];
  obj.historico.push({ data: agora(), usuarioId: user.id, usuarioNome: user.nome, acao, comentario: comentario ? txt(comentario, 2000) : '' });
}

// ---------------------------------------------------------------------------
// Questões
// ---------------------------------------------------------------------------
// importando = true relaxa série/dificuldade (material externo nem sempre traz essa informação)
// Imagens embutidas nas questões (data:image/...;base64) vão para o armazenamento à parte;
// a questão guarda só o endereço /api/imagens/<hash>.<ext>. Mantém leve a lista de questões
// (a Vercel limita respostas a 4,5 MB) e guarda cada imagem uma vez só.
const EXT_IMAGEM = { png: 'png', jpeg: 'jpg', jpg: 'jpg', gif: 'gif', webp: 'webp', bmp: 'bmp' };
const MIME_IMAGEM = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
const RE_ARQ_IMAGEM = /^[a-f0-9]{32}\.(png|jpg|gif|webp|bmp)$/;
const imagensPendentes = new Map(); // nome -> { nome, b64 } (gravadas antes das questões, no fim do pedido)
function extrairImagens(html) {
  return String(html || '').replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])data:image\/(png|jpe?g|gif|webp|bmp);base64,([A-Za-z0-9+/=\s]+)\2/gi, (tudo, ini, aspas, tipo, b64) => {
    const limpo = b64.replace(/\s+/g, '');
    if (!limpo) return tudo;
    const nome = crypto.createHash('sha256').update(limpo).digest('hex').slice(0, 32) + '.' + EXT_IMAGEM[tipo.toLowerCase()];
    if (!imagensPendentes.has(nome)) imagensPendentes.set(nome, { nome, b64: limpo });
    return `${ini}${aspas}/api/imagens/${nome}${aspas}`;
  });
}

function normalizarQuestao(b, { importando = false } = {}) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) falha(400, 'Questão inválida.');
  const tipo = b.tipo === 'discursiva' ? 'discursiva' : 'objetiva';
  const difOk = [1, 2, 3].includes(Number(b.dificuldade));
  if (!difOk && !importando) falha(400, 'Escolha a dificuldade da questão.');
  const q = {
    disciplinaId: txt(b.disciplinaId, 60),
    assuntoId: txt(b.assuntoId, 60),
    serie: txt(b.serie, 60),
    tipo,
    dificuldade: difOk ? Number(b.dificuldade) : 2,
    origem: txt(b.origem, 60) || 'Autoral',
    fonte: txt(b.fonte, 200),
    enunciado: extrairImagens(b.enunciado),
    alternativas: [],
    // alternativas desenhadas no próprio enunciado (ex.: imagem escaneada): guarda só letras + gabarito
    alternativasNoEnunciado: tipo === 'objetiva' && !!b.alternativasNoEnunciado,
    respostaEsperada: extrairImagens(b.respostaEsperada),
    resolucao: String(b.resolucao || ''),
    linhas: Math.max(0, Math.min(40, Number(b.linhas) || 0)),
    valor: lerValor(b.valor, 'Valor da questão'),
    bncc: lerBncc(b.bncc, { importando }),
  };
  if (!db.config.disciplinas.some((d) => d.id === q.disciplinaId)) falha(400, 'Escolha a disciplina.');
  if (!q.serie && !importando) falha(400, 'Escolha a série / ano da questão.');
  if (q.assuntoId && !db.config.assuntos.some((a) => a.id === q.assuntoId)) q.assuntoId = '';
  if (!semTags(q.enunciado)) falha(400, 'O enunciado é obrigatório.');
  if (q.alternativasNoEnunciado) {
    const lista = Array.isArray(b.alternativas) ? b.alternativas : [];
    const n = Math.max(2, Math.min(6, lista.length || 5));
    const certa = lista.findIndex((a) => a && a.correta);
    if (certa < 0 || certa >= n) falha(400, 'Marque a letra correta (gabarito).');
    q.alternativas = Array.from({ length: n }, (_, i) => ({ texto: 'ABCDEF'[i], correta: i === certa }));
  } else if (tipo === 'objetiva') {
    q.alternativas = (Array.isArray(b.alternativas) ? b.alternativas : [])
      .map((a) => ({ texto: String((a && a.texto) || '').trim().slice(0, 5000), correta: !!(a && a.correta) }))
      .filter((a) => a.texto);
    if (q.alternativas.length < 2) falha(400, 'Uma questão objetiva precisa de pelo menos 2 alternativas.');
    if (q.alternativas.length > 6) falha(400, 'Máximo de 6 alternativas.');
    if (q.alternativas.filter((a) => a.correta).length !== 1) falha(400, 'Marque exatamente uma alternativa correta (gabarito).');
  } else {
    // discursiva não precisa de gabarito: a resposta esperada é opcional (orientação para quem corrige)
    if (!semTags(q.respostaEsperada)) q.respostaEsperada = '';
    if (!q.linhas) q.linhas = 5;
  }
  return q;
}

function podeVerQuestao(user, q) {
  return q.autorId === user.id || q.status === 'aprovada' || pode(user, 'questoes.revisar') || pode(user, 'questoes.editar_todas');
}
function podeEditarQuestao(user, q) {
  if (pode(user, 'questoes.editar_todas')) return true;
  return q.autorId === user.id && q.status !== 'em_revisao';
}
function acharQuestao(id) {
  return db.questoes.find((q) => q.id === id) || falha(404, 'Questão não encontrada.');
}

// ---------------------------------------------------------------------------
// Provas
// ---------------------------------------------------------------------------
// Questão que este usuário pode colocar numa prova: aprovada (visível a todos) ou de sua autoria.
// Impede incluir questões que ele não pode ver (em revisão ou rascunho de outra pessoa).
const podeUsarNaProva = (user, q) => q.status === 'aprovada' || q.autorId === user.id;

// recursos de adaptação (AEE/inclusão) que a prova pode marcar
const RECURSOS_ADAPTACAO = ['fonte_ampliada', 'espacamento', 'menos_alternativas', 'enunciado_simplificado', 'imagens_descritas', 'ledor', 'tempo_estendido'];

// Retorna { p, removidas }: removidas = questões descartadas por não poderem estar na prova
function normalizarProva(b, user) {
  const p = {
    titulo: txt(b.titulo, 200),
    tipo: txt(b.tipo, 40) || 'Prova',
    disciplinaId: txt(b.disciplinaId, 60),
    serie: txt(b.serie, 60),
    turma: txt(b.turma, 60),
    dificuldade: ['1', '2', '3', 'mista'].includes(String(b.dificuldade)) ? String(b.dificuldade) : '',
    modo: b.modo === 'auto' ? 'auto' : 'manual',
    // filtros escolhidos na criação (assuntos, BNCC...) e quantidades do sorteio — valem nos dois modos
    auto: b.auto && typeof b.auto === 'object' ? {
      objetivas: Math.max(0, Math.min(100, Math.floor(Number(b.auto.objetivas) || 0))),
      discursivas: Math.max(0, Math.min(100, Math.floor(Number(b.auto.discursivas) || 0))),
      assuntos: (Array.isArray(b.auto.assuntos) ? b.auto.assuntos : []).map((x) => txt(x, 60)).slice(0, 200),
      bncc: lerBncc(b.auto.bncc, { importando: true }),
      incluirSemSerie: !!b.auto.incluirSemSerie,
      evitarRepetidas: b.auto.evitarRepetidas !== false,
    } : null,
    bimestre: txt(b.bimestre, 40),
    // avaliação adaptada (AEE / inclusão)
    adaptada: !!b.adaptada,
    adaptacao: b.adaptada ? {
      publico: txt(b.adaptacao && b.adaptacao.publico, 200),
      recursos: (Array.isArray(b.adaptacao && b.adaptacao.recursos) ? b.adaptacao.recursos : []).filter((r) => RECURSOS_ADAPTACAO.includes(r)),
      observacoes: txt(b.adaptacao && b.adaptacao.observacoes, 1000),
    } : null,
    origemId: txt(b.origemId, 60),
    data: txt(b.data, 20),
    valorTotal: txt(b.valorTotal, 10),
    conteudo: txt(b.conteudo, 500),
    instrucoes: txt(b.instrucoes, 3000),
    copias: Math.max(0, Math.min(5000, Number(b.copias) || 0)),
    itens: [],
    opcoes: {
      colunas: Number(b.opcoes && b.opcoes.colunas) === 2 ? 2 : 1,
      fonte: [11, 12, 13, 14, 16, 18].includes(Number(b.opcoes && b.opcoes.fonte)) ? Number(b.opcoes.fonte) : 12,
      versoes: Math.max(1, Math.min(4, Number(b.opcoes && b.opcoes.versoes) || 1)),
      embaralharAlternativas: !!(b.opcoes && b.opcoes.embaralharAlternativas),
      cartaoResposta: !(b.opcoes && b.opcoes.cartaoResposta === false),
      mostrarBncc: !(b.opcoes && b.opcoes.mostrarBncc === false),
    },
  };
  if (!p.titulo) falha(400, 'Dê um título para a prova.');
  if (!db.config.disciplinas.some((d) => d.id === p.disciplinaId)) falha(400, 'Escolha a disciplina da prova.');
  if (!p.serie) falha(400, 'Escolha a série / ano da prova.');
  if (!p.turma) falha(400, 'Escolha a(s) turma(s) da prova.');
  if (!p.dificuldade) falha(400, 'Escolha a dificuldade da prova.');
  const vistos = new Set();
  let removidas = 0;
  for (const it of Array.isArray(b.itens) ? b.itens : []) {
    const id = txt(it.questaoId, 60);
    if (!id || vistos.has(id)) continue;
    const q = db.questoes.find((x) => x.id === id);
    if (!q || !podeUsarNaProva(user, q)) {
      removidas++;
      continue;
    }
    vistos.add(id);
    p.itens.push({ questaoId: id, valor: lerValor(it.valor, 'Valor da questão ' + (p.itens.length + 1)) });
  }
  // valor total: enquanto não for digitado pelo professor, acompanha a soma dos valores das questões
  const soma = Math.round(p.itens.reduce((t, it) => t + (it.valor || 0), 0) * 100) / 100;
  p.valorTotalAuto = b.valorTotalAuto === true || !p.valorTotal;
  if (p.valorTotalAuto) p.valorTotal = soma > 0 ? formatarValor(soma) : '';
  return { p, removidas };
}

// ids de questões já usadas em provas de uma disciplina/série (de todos os professores) — só os ids
function questoesUsadasEm(disciplinaId, serie, ignorarProvaId) {
  const ids = new Set();
  db.provas
    .filter((p) => p.id !== ignorarProvaId && p.disciplinaId === disciplinaId && p.serie === serie)
    .forEach((p) => p.itens.forEach((it) => ids.add(it.questaoId)));
  return [...ids];
}

function podeVerProva(user, p) {
  if (p.autorId === user.id) return true;
  if (p.status === 'rascunho') return false;
  return pode(user, 'provas.ver_todas') || pode(user, 'provas.revisar') || pode(user, 'provas.imprimir');
}
function acharProva(id) {
  return db.provas.find((p) => p.id === id) || falha(404, 'Prova não encontrada.');
}
function provaCompleta(p, user = null) {
  // após aprovada, a prova usa a cópia congelada das questões (snapshot)
  if (p.snapshot) return { ...p, questoes: p.snapshot };
  const questoes = p.itens.map((it) => db.questoes.find((q) => q.id === it.questaoId)).filter(Boolean)
    // questão que voltou a ser rascunho de outra pessoa: não mostra o texto novo nem o gabarito
    .map((q) => (!user || podeVerQuestao(user, q) ? q : {
      id: q.id, codigo: q.codigo, autorId: q.autorId, status: q.status, disciplinaId: q.disciplinaId, serie: q.serie,
      dificuldade: q.dificuldade, tipo: q.tipo, alternativas: [], bncc: [], historico: [],
      enunciado: '<p><em>Esta questão está sendo alterada pelo autor e ainda não foi aprovada de novo.</em></p>',
    }));
  return { ...p, questoes };
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------
const rotas = [];
function rota(metodo, padrao, acesso, fn, opcoes = {}) {
  const chaves = [];
  const re = new RegExp('^' + padrao.replace(/:(\w+)/g, (_, k) => (chaves.push(k), '([^/]+)')) + '$');
  rotas.push({ metodo, re, chaves, acesso, fn, ...opcoes });
}

// --- autenticação
// Proteção contra tentativas repetidas de senha: após 8 erros seguidos, o computador espera 15 minutos
const TENTATIVAS_MAX = 8;
const BLOQUEIO_MS = 15 * 60e3;
const tentativas = new Map(); // ip -> { erros, ate }

rota('POST', '/api/login', 'publico', (ctx) => {
  const ip = ctx.req.socket.remoteAddress || '?';
  const t = tentativas.get(ip) || { erros: 0, ate: 0 };
  if (t.ate > Date.now()) {
    const min = Math.ceil((t.ate - Date.now()) / 60e3);
    falha(429, `Muitas tentativas de entrada. Aguarde ${min} minuto(s) e tente de novo.`);
  }
  const login = txt(ctx.body.login, 80).toLowerCase();
  const u = db.usuarios.find((x) => x.login.toLowerCase() === login);
  if (!u || u.ativo === false || !confereSenha(ctx.body.senha || '', u)) {
    t.erros += 1;
    if (t.erros >= TENTATIVAS_MAX) {
      t.erros = 0;
      t.ate = Date.now() + BLOQUEIO_MS;
      console.warn(`  [segurança] ${TENTATIVAS_MAX} senhas erradas seguidas vindas de ${ip}: bloqueado por 15 minutos.`);
    }
    tentativas.set(ip, t);
    falha(401, 'Usuário ou senha incorretos.');
  }
  tentativas.delete(ip);
  ctx.setCookie(cookieSessao(ctx.req, u));
  return { ok: true };
});
// Mantém o banco do Supabase ativo (o plano grátis pausa projetos parados).
// Na Vercel, um agendamento (vercel.json → crons) chama esta rota 1x por dia.
let ultimoPing = 0;
rota('GET', '/api/manter-ativo', 'publico', async (ctx) => {
  const segredo = process.env.CRON_SECRET;
  if (segredo) {
    const recebido = String(ctx.req.headers.authorization || '');
    const esperado = 'Bearer ' + segredo;
    if (recebido.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(recebido), Buffer.from(esperado))) falha(401, 'Não autorizado.');
  } else if (Date.now() - ultimoPing < 60e3) {
    return { ok: true, repetido: true }; // sem segredo configurado: no máximo 1 ping por minuto
  }
  ultimoPing = Date.now();
  const r = await armazem.manterAtivo();
  ultimaAtividade = Date.now();
  return { ok: true, armazenamento: armazem.tipo, em: (r && r.em) || new Date().toISOString() };
});

rota('POST', '/api/logout', 'publico', (ctx) => {
  ctx.setCookie('sid=; HttpOnly; Path=/; Max-Age=0');
  return { ok: true };
});
// preferências do próprio usuário
rota('PUT', '/api/minhas-preferencias', 'logado', (ctx) => {
  if ('assistente' in ctx.body) ctx.user.assistente = !!ctx.body.assistente;
  salvarDb();
  return usuarioPublico(ctx.user);
});

rota('POST', '/api/minha-senha', 'logado', (ctx) => {
  const u = ctx.user;
  if (!confereSenha(ctx.body.atual || '', u)) falha(400, 'Senha atual incorreta.');
  if (String(ctx.body.nova || '').length < 6) falha(400, 'A nova senha precisa ter pelo menos 6 caracteres.');
  Object.assign(u, hashSenha(ctx.body.nova));
  ctx.setCookie(cookieSessao(ctx.req, u));
  salvarDb();
  return { ok: true };
});

// --- dados iniciais do app
rota('GET', '/api/bootstrap', 'logado', (ctx) => ({
  eu: { ...usuarioPublico(ctx.user), permissoes: permissoesDo(ctx.user) },
  escola: db.config.escola,
  series: db.config.series,
  turmas: db.config.turmas,
  disciplinas: db.config.disciplinas,
  assuntos: db.config.assuntos,
  calendario: db.config.calendario || [],
  usuarios: db.usuarios.map((u) => ({ id: u.id, nome: u.nome, perfil: u.perfil })),
  perfis: PERFIS,
  catalogoPermissoes: PERMISSOES,
  permissoesPorPerfil: db.config.permissoes,
  permissoesFixas: { direcao: PERMISSOES_FIXAS_DIRECAO },
}));

// --- resumo leve para painel e contadores do menu (evita baixar o banco inteiro com imagens)
rota('GET', '/api/resumo', 'logado', (ctx) => {
  const u = ctx.user;
  const qs = db.questoes.filter((q) => podeVerQuestao(u, q));
  const ps = db.provas.filter((p) => podeVerProva(u, p));
  const porDisciplina = {};
  qs.filter((q) => q.status === 'aprovada').forEach((q) => (porDisciplina[q.disciplinaId] = (porDisciplina[q.disciplinaId] || 0) + 1));
  return {
    questoesAprovadas: qs.filter((q) => q.status === 'aprovada').length,
    minhasQuestoes: qs.filter((q) => q.autorId === u.id).length,
    minhasDevolvidas: qs.filter((q) => q.autorId === u.id && q.status === 'devolvida').length,
    questoesEmRevisao: pode(u, 'questoes.revisar') ? qs.filter((q) => q.status === 'em_revisao').length : 0,
    provasEmRevisao: pode(u, 'provas.revisar') ? ps.filter((p) => p.status === 'em_revisao').length : 0,
    filaImpressao: pode(u, 'provas.imprimir') ? ps.filter((p) => p.status === 'aprovada').length : 0,
    // avaliações do professor aprovadas e ainda não geradas
    prontasParaGerar: pode(u, 'provas.gerar') ? ps.filter((p) => p.autorId === u.id && p.status === 'aprovada').length : 0,
    porDisciplina,
  };
});

// --- questões
rota('GET', '/api/questoes', 'logado', (ctx) => db.questoes.filter((q) => podeVerQuestao(ctx.user, q)));

rota('GET', '/api/questoes/:id', 'logado', (ctx) => {
  const q = acharQuestao(ctx.params.id);
  if (!podeVerQuestao(ctx.user, q)) falha(403, 'Sem acesso a esta questão.');
  return q;
});

rota('POST', '/api/questoes', 'questoes.criar', (ctx) => {
  const dados = normalizarQuestao(ctx.body);
  db.seq.questao += 1;
  const q = {
    id: uid('q'),
    codigo: 'Q' + String(db.seq.questao).padStart(4, '0'),
    ...dados,
    autorId: ctx.user.id,
    status: 'rascunho',
    criadoEm: agora(),
    atualizadoEm: agora(),
    historico: [],
  };
  registrar(q, ctx.user, 'criou');
  if (ctx.body.enviar) {
    q.status = 'em_revisao';
    registrar(q, ctx.user, 'enviou para revisão');
  }
  db.questoes.push(q);
  salvarDb();
  return q;
});

// Várias questões de uma vez (importação de arquivo conferida pelo professor). Tudo ou nada:
// se uma questão tiver problema, nenhuma é gravada e a mensagem diz qual corrigir.
rota('POST', '/api/questoes/lote', 'questoes.criar', (ctx) => {
  const lista = Array.isArray(ctx.body.questoes) ? ctx.body.questoes : [];
  if (!lista.length) falha(400, 'Nenhuma questão para salvar.');
  if (lista.length > 300) falha(400, 'Envie no máximo 300 questões por vez.');
  const dados = lista.map((b, i) => {
    try {
      return normalizarQuestao(b);
    } catch (e) {
      if (e instanceof HttpError) falha(e.status, `Questão ${txt(b && b.rotulo, 20) || i + 1}: ${e.message}`);
      throw e;
    }
  });
  const enviar = !!ctx.body.enviar;
  const ids = dados.map((d) => {
    db.seq.questao += 1;
    const q = {
      id: uid('q'), codigo: 'Q' + String(db.seq.questao).padStart(4, '0'), ...d,
      autorId: ctx.user.id, status: 'rascunho', criadoEm: agora(), atualizadoEm: agora(), historico: [],
    };
    registrar(q, ctx.user, 'importou de arquivo');
    if (enviar) {
      q.status = 'em_revisao';
      registrar(q, ctx.user, 'enviou para revisão');
    }
    db.questoes.push(q);
    return q.id;
  });
  salvarDb();
  return { criadas: ids.length, ids };
});

rota('PUT', '/api/questoes/:id', 'logado', (ctx) => {
  const q = acharQuestao(ctx.params.id);
  if (!podeEditarQuestao(ctx.user, q)) falha(403, 'Você não pode editar esta questão agora.');
  Object.assign(q, normalizarQuestao(ctx.body), { atualizadoEm: agora() });
  const ehRevisor = pode(ctx.user, 'questoes.editar_todas');
  if (!ehRevisor && q.status === 'aprovada') {
    q.status = 'rascunho'; // autor alterou questão aprovada: precisa de nova revisão
    registrar(q, ctx.user, 'editou (voltou para rascunho)');
  } else registrar(q, ctx.user, 'editou');
  if (ctx.body.enviar && q.status !== 'aprovada') {
    q.status = 'em_revisao';
    registrar(q, ctx.user, 'enviou para revisão');
  }
  salvarDb();
  return q;
});

rota('POST', '/api/questoes/:id/enviar', 'logado', (ctx) => {
  const q = acharQuestao(ctx.params.id);
  if (q.autorId !== ctx.user.id && !pode(ctx.user, 'questoes.editar_todas')) falha(403, 'Sem permissão.');
  if (!['rascunho', 'devolvida'].includes(q.status)) falha(400, 'A questão não está em rascunho.');
  q.status = 'em_revisao';
  registrar(q, ctx.user, 'enviou para revisão');
  salvarDb();
  return q;
});

rota('POST', '/api/questoes/:id/revisar', 'questoes.revisar', (ctx) => {
  const q = acharQuestao(ctx.params.id);
  if (q.status !== 'em_revisao') falha(400, 'Esta questão não está aguardando revisão (pode já ter sido revisada por outra pessoa).');
  const aprovar = ctx.body.decisao === 'aprovar';
  if (!aprovar && !txt(ctx.body.comentario)) falha(400, 'Explique ao autor o que precisa ser ajustado.');
  q.status = aprovar ? 'aprovada' : 'devolvida';
  registrar(q, ctx.user, aprovar ? 'aprovou' : 'devolveu para ajustes', ctx.body.comentario);
  salvarDb();
  return q;
});

rota('DELETE', '/api/questoes/:id', 'logado', (ctx) => {
  const q = acharQuestao(ctx.params.id);
  const dono = q.autorId === ctx.user.id && q.status !== 'aprovada';
  if (!dono && !pode(ctx.user, 'questoes.excluir_todas')) falha(403, 'Sem permissão para excluir esta questão.');
  const emUso = db.provas.filter((p) => p.itens.some((i) => i.questaoId === q.id));
  if (emUso.length) falha(400, `A questão está em ${emUso.length} prova(s): ${emUso.map((p) => p.titulo).join(', ')}. Retire-a dessas provas antes de excluir.`);
  db.questoes = db.questoes.filter((x) => x !== q);
  salvarDb();
  return { ok: true };
});

rota('POST', '/api/questoes/importar', 'dados.backup', (ctx) => {
  const lista = Array.isArray(ctx.body.questoes) ? ctx.body.questoes : falha(400, 'Arquivo sem lista "questoes".');
  const cfg = db.config;
  let criadas = 0;
  const erros = [];
  lista.forEach((item, i) => {
    try {
      const nomeDisc = txt(item.disciplina, 120);
      let disc = cfg.disciplinas.find((d) => d.nome.toLowerCase() === nomeDisc.toLowerCase());
      const discNova = !disc && nomeDisc ? { id: uid('d'), nome: nomeDisc, ativo: true } : null;
      if (discNova) { disc = discNova; cfg.disciplinas.push(disc); }
      const nomeAss = txt(item.assunto, 120);
      let ass = disc && nomeAss && cfg.assuntos.find((a) => a.disciplinaId === disc.id && a.nome.toLowerCase() === nomeAss.toLowerCase());
      const assNovo = !ass && disc && nomeAss ? { id: uid('a'), disciplinaId: disc.id, nome: nomeAss } : null;
      if (assNovo) { ass = assNovo; cfg.assuntos.push(ass); }
      let dados;
      try {
        dados = normalizarQuestao({ ...item, disciplinaId: disc && disc.id, assuntoId: ass && ass.id }, { importando: true });
      } catch (e) {
        // questão inválida: desfaz a disciplina/assunto criados só para ela
        if (assNovo) cfg.assuntos = cfg.assuntos.filter((a) => a !== assNovo);
        if (discNova) cfg.disciplinas = cfg.disciplinas.filter((d) => d !== discNova);
        throw e;
      }
      db.seq.questao += 1;
      const q = { id: uid('q'), codigo: 'Q' + String(db.seq.questao).padStart(4, '0'), ...dados, autorId: ctx.user.id, status: 'aprovada', criadoEm: agora(), atualizadoEm: agora(), historico: [] };
      registrar(q, ctx.user, 'importou', item.referencia ? 'Ref. original: ' + item.referencia : '');
      db.questoes.push(q);
      criadas++;
    } catch (e) {
      if (erros.length < 20) erros.push(`Item ${i + 1}: ${e.message}`);
    }
  });
  salvarDb();
  return { criadas, ignoradas: lista.length - criadas, erros };
});

// --- imagens das questões
rota('GET', '/api/imagens/:arquivo', 'logado', async (ctx) => {
  const nome = ctx.params.arquivo;
  if (!RE_ARQ_IMAGEM.test(nome)) falha(404, 'Imagem não encontrada.');
  const dados = await armazem.lerImagem(nome);
  if (!dados) falha(404, 'Imagem não encontrada.');
  return { binario: dados, tipo: MIME_IMAGEM[nome.split('.').pop()] };
}, { livre: true });

// --- pasta da escola no Google Drive
// lista os arquivos da pasta, com a situação de cada um (novo / já puxado / alterado depois de puxado)
rota('GET', '/api/drive/arquivos', 'questoes.criar', async (ctx) => {
  if (!drive.configurado) {
    return { configurado: false, problema: pode(ctx.user, 'config.gerenciar') ? drive.problema || '' : '' };
  }
  const registro = (db.drive && db.drive.arquivos) || {};
  let doDrive;
  try { doDrive = await drive.listar(); } catch (e) { falha(502, e.message); }
  const arquivos = doDrive.map((a) => {
    const r = registro[a.id];
    const situacao = !r ? 'novo' : r.modificado !== a.modificado ? 'alterado' : 'puxado';
    return { ...a, situacao, puxado: r ? { em: r.em, por: r.por, questoes: r.questoes } : null };
  });
  return { configurado: true, pastaUrl: 'https://drive.google.com/drive/folders/' + encodeURIComponent(drive.pasta), email: drive.email, arquivos };
}, { livre: true });

// chave de acesso de curta duração (1 hora, só leitura da pasta) para o navegador baixar os arquivos
rota('GET', '/api/drive/acesso', 'questoes.criar', async () => {
  if (!drive.configurado) falha(400, 'A pasta do Google Drive não está configurada.');
  let t;
  try { t = await drive.token(); } catch (e) { falha(502, e.message); }
  return { token: t.token, expira: t.expira };
}, { livre: true });

// marca os arquivos como puxados (para aparecerem como "já puxado" e não como novos)
rota('POST', '/api/drive/puxados', 'questoes.criar', (ctx) => {
  const lista = Array.isArray(ctx.body.arquivos) ? ctx.body.arquivos.slice(0, 200) : [];
  db.drive = db.drive || { arquivos: {} };
  db.drive.arquivos = db.drive.arquivos || {};
  for (const a of lista) {
    const id = txt(a && a.id, 200);
    if (!id) continue;
    db.drive.arquivos[id] = {
      nome: txt(a.nome, 300), modificado: txt(a.modificado, 40), em: agora(), por: ctx.user.nome, porId: ctx.user.id,
      questoes: Math.max(0, Math.floor(Number(a.questoes) || 0)),
    };
  }
  salvarDb();
  return { ok: true };
});

// --- assuntos (professores podem criar ao cadastrar questão)
rota('POST', '/api/assuntos', 'questoes.criar', (ctx) => {
  const nome = txt(ctx.body.nome, 120);
  const disciplinaId = txt(ctx.body.disciplinaId, 60);
  if (!nome || !db.config.disciplinas.some((d) => d.id === disciplinaId)) falha(400, 'Informe disciplina e nome do assunto.');
  const existente = db.config.assuntos.find((a) => a.disciplinaId === disciplinaId && a.nome.toLowerCase() === nome.toLowerCase());
  if (existente) return existente;
  const a = { id: uid('a'), disciplinaId, nome };
  db.config.assuntos.push(a);
  salvarDb();
  return a;
});

// --- provas
rota('GET', '/api/provas', 'logado', (ctx) =>
  db.provas.filter((p) => podeVerProva(ctx.user, p)).map(({ snapshot, ...p }) => p)
);

rota('GET', '/api/provas/:id', 'logado', (ctx) => {
  const p = acharProva(ctx.params.id);
  if (!podeVerProva(ctx.user, p)) falha(403, 'Sem acesso a esta prova.');
  return provaCompleta(p, ctx.user);
});

rota('POST', '/api/provas', 'provas.criar', (ctx) => {
  const { p: dados, removidas } = normalizarProva(ctx.body, ctx.user);
  db.seq.prova += 1;
  const p = { id: uid('p'), numero: db.seq.prova, ...dados, autorId: ctx.user.id, status: 'rascunho', criadoEm: agora(), atualizadoEm: agora(), historico: [] };
  registrar(p, ctx.user, 'criou');
  db.provas.push(p);
  salvarDb();
  return { ...p, questoesRemovidas: removidas };
});

// ids das questões já usadas em provas da disciplina/série (de toda a escola), para o sorteio evitar repetir
rota('GET', '/api/questoes-usadas', 'provas.criar', (ctx) =>
  questoesUsadasEm(txt(ctx.query.disciplinaId, 60), txt(ctx.query.serie, 60), txt(ctx.query.ignorar, 60))
);

rota('PUT', '/api/provas/:id', 'logado', (ctx) => {
  const p = acharProva(ctx.params.id);
  if (p.autorId !== ctx.user.id) falha(403, 'Só o autor pode editar a prova.');
  if (!['rascunho', 'devolvida'].includes(p.status)) falha(400, 'A prova já foi enviada. Peça para a supervisão devolvê-la se precisar alterar.');
  const { p: dados, removidas } = normalizarProva(ctx.body, ctx.user);
  Object.assign(p, dados, { atualizadoEm: agora() });
  registrar(p, ctx.user, 'editou');
  salvarDb();
  return { ...p, questoesRemovidas: removidas };
});

rota('POST', '/api/provas/:id/enviar', 'logado', (ctx) => {
  const p = acharProva(ctx.params.id);
  if (p.autorId !== ctx.user.id) falha(403, 'Só o autor pode enviar a prova.');
  if (!['rascunho', 'devolvida'].includes(p.status)) falha(400, 'A prova já foi enviada.');
  p.itens = p.itens.filter((it) => db.questoes.some((q) => q.id === it.questaoId));
  if (!p.itens.length) falha(400, 'Adicione questões antes de enviar.');
  // toda questão da prova precisa poder ser aprovada pela coordenação
  const questoes = p.itens.map((it) => db.questoes.find((q) => q.id === it.questaoId));
  const devolvida = questoes.find((q) => q.status === 'devolvida' && q.autorId === ctx.user.id);
  if (devolvida) falha(400, `A questão ${devolvida.codigo} voltou da coordenação para ajuste. Corrija a questão (em "Minhas questões") ou tire-a da prova antes de enviar.`);
  const deOutro = questoes.find((q) => q.autorId !== ctx.user.id && !['aprovada', 'em_revisao'].includes(q.status));
  if (deOutro) falha(400, `A questão ${deOutro.codigo} está sendo alterada pelo autor e não está aprovada. Troque-a por outra antes de enviar.`);
  // rascunhos do próprio professor vão juntos para a coordenação conferir
  questoes.filter((q) => q.status === 'rascunho' && q.autorId === ctx.user.id).forEach((q) => {
    q.status = 'em_revisao';
    registrar(q, ctx.user, 'enviou para revisão', 'junto com a prova ' + p.titulo);
  });
  p.status = 'em_revisao';
  if (ctx.body.copias != null) p.copias = Math.max(0, Math.min(5000, Number(ctx.body.copias) || 0));
  registrar(p, ctx.user, 'enviou para revisão', ctx.body.comentario);
  salvarDb();
  return p;
});

rota('POST', '/api/provas/:id/revisar', 'provas.revisar', (ctx) => {
  const p = acharProva(ctx.params.id);
  if (p.status !== 'em_revisao') falha(400, 'A prova não está aguardando revisão.');
  const aprovar = ctx.body.decisao === 'aprovar';
  if (!aprovar && !txt(ctx.body.comentario)) falha(400, 'Explique ao professor o que precisa ser ajustado.');
  if (aprovar) {
    const questoes = provaCompleta(p).questoes;
    if (questoes.length !== p.itens.length) falha(400, 'A prova tem questões que não existem mais. Devolva ao professor para ajustar.');
    const pendentes = questoes.filter((q) => q.status !== 'aprovada');
    if (pendentes.length) {
      falha(400, `Antes de aprovar a prova, revise as questões que ainda não foram aprovadas: ${pendentes.map((q) => q.codigo).join(', ')}.`);
    }
    p.status = 'aprovada';
    p.snapshot = JSON.parse(JSON.stringify(questoes));
  } else {
    p.status = 'devolvida';
    delete p.snapshot;
  }
  registrar(p, ctx.user, aprovar ? 'aprovou' : 'devolveu para ajustes', ctx.body.comentario);
  salvarDb();
  return p;
});

function podeGerarProva(user, p) {
  return pode(user, 'provas.imprimir') || (p.autorId === user.id && pode(user, 'provas.gerar'));
}
rota('POST', '/api/provas/:id/imprimir', 'logado', (ctx) => {
  const p = acharProva(ctx.params.id);
  if (!podeGerarProva(ctx.user, p)) falha(403, 'Seu perfil não pode gerar esta avaliação.');
  if (!['aprovada', 'impressa'].includes(p.status)) falha(400, 'Só avaliações aprovadas pela coordenação podem ser geradas.');
  p.status = 'impressa';
  p.impressaEm = agora();
  registrar(p, ctx.user, 'gerou a avaliação final', ctx.body.copias ? `${Number(ctx.body.copias)} cópias` : '');
  salvarDb();
  return p;
});

rota('POST', '/api/provas/:id/reabrir', 'logado', (ctx) => {
  // devolve a prova para rascunho (autor antes da revisão, ou revisor a qualquer momento)
  const p = acharProva(ctx.params.id);
  const autorPode = p.autorId === ctx.user.id && p.status === 'em_revisao';
  const revisorPode = pode(ctx.user, 'provas.revisar') && ['aprovada', 'impressa'].includes(p.status);
  if (!autorPode && !revisorPode) falha(400, 'Esta prova não pode ser reaberta na situação atual.');
  p.status = autorPode ? 'rascunho' : 'devolvida';
  delete p.snapshot;
  delete p.impressaEm;
  registrar(p, ctx.user, autorPode ? 'retirou da revisão' : 'reabriu a prova', ctx.body.comentario);
  salvarDb();
  return p;
});

rota('POST', '/api/provas/:id/duplicar', 'provas.criar', (ctx) => {
  const orig = acharProva(ctx.params.id);
  if (!podeVerProva(ctx.user, orig)) falha(403, 'Sem acesso.');
  db.seq.prova += 1;
  const adaptar = !!ctx.body.adaptada; // "Criar versão adaptada (AEE)"
  const p = {
    ...JSON.parse(JSON.stringify(orig)),
    id: uid('p'), numero: db.seq.prova, titulo: orig.titulo.replace(/ — adaptada \(AEE\)$/, '') + (adaptar ? ' — adaptada (AEE)' : ' (cópia)'), autorId: ctx.user.id,
    status: 'rascunho', criadoEm: agora(), atualizadoEm: agora(), historico: [],
  };
  delete p.snapshot;
  delete p.impressaEm;
  if (adaptar) {
    p.adaptada = true;
    p.adaptacao = { publico: '', recursos: ['fonte_ampliada', 'espacamento'], observacoes: '' };
    p.origemId = orig.id;
    p.opcoes = { ...(p.opcoes || {}), fonte: 16, colunas: 1 };
  }
  p.itens = p.itens.filter((it) => {
    const q = db.questoes.find((x) => x.id === it.questaoId);
    return q && podeUsarNaProva(ctx.user, q);
  });
  registrar(p, ctx.user, adaptar ? 'criou versão adaptada (AEE)' : 'duplicou', 'a partir de ' + orig.titulo);
  db.provas.push(p);
  salvarDb();
  return p;
});

rota('DELETE', '/api/provas/:id', 'logado', (ctx) => {
  const p = acharProva(ctx.params.id);
  const dono = p.autorId === ctx.user.id && ['rascunho', 'devolvida'].includes(p.status);
  if (!dono && !pode(ctx.user, 'config.gerenciar')) falha(403, 'Sem permissão para excluir esta prova.');
  db.provas = db.provas.filter((x) => x !== p);
  salvarDb();
  return { ok: true };
});

// --- usuários
rota('GET', '/api/usuarios', 'usuarios.gerenciar', () => db.usuarios.map(usuarioPublico));

function dadosUsuario(b, existente) {
  const u = {
    nome: txt(b.nome, 120),
    login: txt(b.login, 60).toLowerCase(),
    perfil: Object.prototype.hasOwnProperty.call(PERFIS, b.perfil) ? b.perfil : 'professor',
    disciplinas: (Array.isArray(b.disciplinas) ? b.disciplinas : []).filter((id) => db.config.disciplinas.some((d) => d.id === id)),
    // séries/turmas em que dá aula (ex.: "7º ano EF")
    series: [...new Set((Array.isArray(b.series) ? b.series : []).filter((x) => db.config.series.includes(x)))],
    ativo: b.ativo !== false,
    // assistente aberto em todas as telas (para quem precisa de mais apoio)
    assistente: !!b.assistente,
  };
  if (!u.nome || !u.login) falha(400, 'Nome e login são obrigatórios.');
  // login pode ser um nome (ex.: maria.souza) ou um e-mail (ex.: maria@escola.com)
  if (!/^[a-z0-9._-]+$/.test(u.login) && !/^[a-z0-9._+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(u.login)) falha(400, 'Login: use um nome (letras minúsculas, números, ponto, hífen ou _) ou um e-mail.');
  if (db.usuarios.some((x) => x.login === u.login && x !== existente)) falha(400, 'Este login já está em uso.');
  if (b.senha && String(b.senha).length < 6) falha(400, 'A senha precisa ter pelo menos 6 caracteres.');
  return u;
}

rota('POST', '/api/usuarios', 'usuarios.gerenciar', (ctx) => {
  const dados = dadosUsuario(ctx.body);
  if (!ctx.body.senha) falha(400, 'Defina uma senha inicial.');
  const u = { id: uid('u'), ...dados, ...hashSenha(ctx.body.senha), criadoEm: agora() };
  db.usuarios.push(u);
  salvarDb();
  return usuarioPublico(u);
});

rota('PUT', '/api/usuarios/:id', 'usuarios.gerenciar', (ctx) => {
  const u = db.usuarios.find((x) => x.id === ctx.params.id) || falha(404, 'Usuário não encontrado.');
  const dados = dadosUsuario(ctx.body, u);
  if (u.id === ctx.user.id && (dados.perfil !== u.perfil || !dados.ativo)) falha(400, 'Você não pode mudar o próprio perfil nem se desativar.');
  Object.assign(u, dados);
  if (ctx.body.senha) Object.assign(u, hashSenha(ctx.body.senha));
  // senha nova: as sessões abertas dele caem (quem mudou a própria senha recebe sessão nova)
  if (ctx.body.senha && u.id === ctx.user.id) ctx.setCookie(cookieSessao(ctx.req, u));
  salvarDb();
  return usuarioPublico(u);
});

// --- configurações
rota('PUT', '/api/config/escola', 'config.gerenciar', (ctx) => {
  const b = ctx.body;
  db.config.escola = {
    nome: txt(b.nome, 200),
    cabecalho: String(b.cabecalho || '').split(/\r?\n/).map((l) => txt(l, 120)).filter(Boolean).slice(0, 6).join('\n'),
    programa: txt(b.programa, 200),
    logoEsquerda: lerLogo(b.logoEsquerda),
    endereco: txt(b.endereco, 300),
    cidade: txt(b.cidade, 120),
    telefone: txt(b.telefone, 60),
    rodape: txt(b.rodape, 300),
    logo: lerLogo(b.logo),
    mostrarLogoPei: b.mostrarLogoPei !== false,
    fonteProva: FONTES_PROVA.includes(b.fonteProva) ? b.fonteProva : 'arial',
  };
  salvarDb();
  return db.config.escola;
});

rota('PUT', '/api/config/series', 'config.gerenciar', (ctx) => {
  const series = (Array.isArray(ctx.body.series) ? ctx.body.series : []).map((s) => txt(s, 60)).filter(Boolean);
  if (!series.length) falha(400, 'Informe pelo menos uma série.');
  db.config.series = [...new Set(series)];
  salvarDb();
  return db.config.series;
});

rota('PUT', '/api/config/turmas', 'config.gerenciar', (ctx) => {
  const turmas = (Array.isArray(ctx.body.turmas) ? ctx.body.turmas : []).map((s) => txt(s, 30)).filter(Boolean);
  if (!turmas.length) falha(400, 'Informe pelo menos uma turma.');
  db.config.turmas = [...new Set(turmas)];
  salvarDb();
  return db.config.turmas;
});

rota('POST', '/api/config/disciplinas', 'config.gerenciar', (ctx) => {
  const nome = txt(ctx.body.nome, 120);
  if (!nome) falha(400, 'Informe o nome.');
  if (db.config.disciplinas.some((d) => d.nome.toLowerCase() === nome.toLowerCase())) falha(400, 'Disciplina já existe.');
  const d = { id: uid('d'), nome, ativo: true };
  db.config.disciplinas.push(d);
  salvarDb();
  return d;
});
rota('PUT', '/api/config/disciplinas/:id', 'config.gerenciar', (ctx) => {
  const d = db.config.disciplinas.find((x) => x.id === ctx.params.id) || falha(404, 'Disciplina não encontrada.');
  if (ctx.body.nome != null) d.nome = txt(ctx.body.nome, 120) || d.nome;
  if (ctx.body.ativo != null) d.ativo = !!ctx.body.ativo;
  salvarDb();
  return d;
});
rota('PUT', '/api/config/assuntos/:id', 'config.gerenciar', (ctx) => {
  const a = db.config.assuntos.find((x) => x.id === ctx.params.id) || falha(404, 'Assunto não encontrado.');
  a.nome = txt(ctx.body.nome, 120) || a.nome;
  salvarDb();
  return a;
});
rota('DELETE', '/api/config/assuntos/:id', 'config.gerenciar', (ctx) => {
  const usado = db.questoes.filter((q) => q.assuntoId === ctx.params.id).length;
  if (usado) falha(400, `Assunto usado em ${usado} questão(ões). Renomeie em vez de excluir.`);
  db.config.assuntos = db.config.assuntos.filter((a) => a.id !== ctx.params.id);
  salvarDb();
  return { ok: true };
});

// calendário de avaliações: períodos (bimestres/trimestres) com prazo de entrega das avaliações
rota('PUT', '/api/config/calendario', 'config.gerenciar', (ctx) => {
  const data = (v, nome) => {
    const t = txt(v, 10);
    if (t && !/^\d{4}-\d{2}-\d{2}$/.test(t)) falha(400, `${nome}: data inválida.`);
    return t;
  };
  const lista = (Array.isArray(ctx.body.periodos) ? ctx.body.periodos : []).slice(0, 8).map((x, i) => {
    const nome = txt(x && x.nome, 40) || falha(400, `Período ${i + 1}: dê um nome (ex.: 1º bimestre).`);
    const p = { nome, inicio: data(x.inicio, nome + ' (início)'), fim: data(x.fim, nome + ' (fim)'), prazo: data(x.prazo, nome + ' (prazo)') };
    if (p.inicio && p.fim && p.fim < p.inicio) falha(400, `${nome}: o fim vem antes do início.`);
    return p;
  });
  if (new Set(lista.map((p) => p.nome.toLowerCase())).size !== lista.length) falha(400, 'Há dois períodos com o mesmo nome.');
  db.config.calendario = lista;
  salvarDb();
  return lista;
});

// Acompanhamento de entregas por período: por professor e por turma/componente (inclui rascunhos, só contagens)
rota('GET', '/api/relatorios', 'relatorios.ver', (ctx) => {
  const periodo = txt(ctx.query.periodo, 40);
  const cal = (db.config.calendario || []).find((x) => x.nome === periodo) || null;
  const hoje = agora().slice(0, 10);
  const aprovadaEm = (p) => ((p.historico || []).filter((h) => h.acao === 'aprovou').pop() || {}).data || '';
  const doPeriodo = db.provas.filter((p) => !periodo || p.bimestre === periodo);
  const situacao = (p) => {
    const entregue = ['aprovada', 'impressa'].includes(p.status);
    const atrasada = cal && cal.prazo && (entregue ? aprovadaEm(p).slice(0, 10) > cal.prazo : hoje > cal.prazo);
    return { entregue, atrasada: !!atrasada };
  };
  const vazio = () => ({ total: 0, rascunho: 0, em_revisao: 0, devolvida: 0, aprovada: 0, impressa: 0, adaptadas: 0, atrasadas: 0, noPrazo: 0 });
  const somar = (alvo, p) => {
    const s = situacao(p);
    alvo.total++;
    alvo[p.status] = (alvo[p.status] || 0) + 1;
    if (p.adaptada) alvo.adaptadas++;
    if (s.atrasada) alvo.atrasadas++;
    else if (s.entregue) alvo.noPrazo++;
  };
  const totais = vazio();
  const porProfessor = {};
  const porTurma = {};
  for (const p of doPeriodo) {
    somar(totais, p);
    const autor = db.usuarios.find((u) => u.id === p.autorId);
    const kp = p.autorId;
    porProfessor[kp] = porProfessor[kp] || { id: kp, nome: autor ? autor.nome : '—', ...vazio() };
    somar(porProfessor[kp], p);
    const kt = [p.disciplinaId, p.serie, p.turma].join('|');
    porTurma[kt] = porTurma[kt] || { disciplinaId: p.disciplinaId, serie: p.serie, turma: p.turma, ...vazio() };
    somar(porTurma[kt], p);
  }
  // professores que ainda não criaram nenhuma avaliação no período
  const semAvaliacao = db.usuarios.filter((u) => u.ativo !== false && u.perfil === 'professor' && !porProfessor[u.id]).map((u) => ({ id: u.id, nome: u.nome }));
  const adaptadas = doPeriodo.filter((p) => p.adaptada && podeVerProva(ctx.user, p)).map((p) => ({
    id: p.id, titulo: p.titulo, status: p.status, serie: p.serie, turma: p.turma, disciplinaId: p.disciplinaId,
    autor: (db.usuarios.find((u) => u.id === p.autorId) || {}).nome || '—', publico: (p.adaptacao && p.adaptacao.publico) || '', recursos: (p.adaptacao && p.adaptacao.recursos) || [],
  }));
  return {
    periodo, calendario: db.config.calendario || [], prazo: cal ? cal.prazo : '', hoje, totais,
    porProfessor: Object.values(porProfessor).sort((a, b) => a.nome.localeCompare(b.nome)),
    porTurma: Object.values(porTurma).sort((a, b) => (a.serie + a.turma).localeCompare(b.serie + b.turma)),
    semAvaliacao, adaptadas,
    questoes: { aprovadas: db.questoes.filter((q) => q.status === 'aprovada').length, emRevisao: db.questoes.filter((q) => q.status === 'em_revisao').length },
  };
});

rota('PUT', '/api/config/permissoes', 'config.gerenciar', (ctx) => {
  const novo = {};
  for (const perfil of Object.keys(PERFIS)) {
    const lista = Array.isArray(ctx.body[perfil]) ? ctx.body[perfil] : [];
    novo[perfil] = [...new Set(lista.filter((p) => typeof p === 'string' && Object.prototype.hasOwnProperty.call(PERMISSOES, p)))];
  }
  PERMISSOES_FIXAS_DIRECAO.forEach((p) => novo.direcao.includes(p) || novo.direcao.push(p));
  db.config.permissoes = novo;
  salvarDb();
  return novo;
});

// --- backup
rota('GET', '/api/backup', 'dados.backup', async (ctx) => {
  ctx.setHeader('Content-Disposition', `attachment; filename="banco-questoes-backup-${agora().slice(0, 10)}.json"`);
  const nomes = new Set((JSON.stringify(db).match(/\/api\/imagens\/[a-f0-9]{32}\.(?:png|jpg|gif|webp|bmp)/g) || []).map((x) => x.split('/').pop()));
  const imagens = {};
  for (const nome of nomes) {
    const dados = await armazem.lerImagem(nome).catch(() => null);
    if (dados) imagens[nome] = dados.toString('base64');
  }
  return { ...db, imagens };
});
function validarBackup(b) {
  const ruim = (msg) => falha(400, 'Arquivo de backup inválido: ' + msg);
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  if (!obj(b.config)) ruim('faltam as configurações.');
  if (!Array.isArray(b.config.disciplinas) || !Array.isArray(b.config.series)) ruim('faltam disciplinas ou séries.');
  if (b.config.assuntos != null && !Array.isArray(b.config.assuntos)) ruim('assuntos inválidos.');
  b.usuarios.forEach((u, i) => {
    if (!obj(u) || !u.id || typeof u.login !== 'string' || !u.login || !u.salt || !u.hash || !Object.prototype.hasOwnProperty.call(PERFIS, u.perfil)) ruim(`usuário ${i + 1} incompleto.`);
  });
  b.questoes.forEach((q, i) => {
    if (!obj(q) || !q.id || !Array.isArray(q.alternativas)) ruim(`questão ${i + 1} incompleta.`);
  });
  b.provas.forEach((p, i) => {
    if (!obj(p) || !p.id || !Array.isArray(p.itens)) ruim(`prova ${i + 1} incompleta.`);
  });
}

rota('POST', '/api/restaurar', 'dados.backup', async (ctx) => {
  const b = ctx.body;
  if (!b || !Array.isArray(b.usuarios) || !Array.isArray(b.questoes) || !Array.isArray(b.provas) || !b.config) falha(400, 'Arquivo de backup inválido.');
  validarBackup(b);
  const imagensDoBackup = b.imagens && typeof b.imagens === 'object' ? b.imagens : {};
  delete b.imagens;
  for (const [nome, b64] of Object.entries(imagensDoBackup)) {
    if (RE_ARQ_IMAGEM.test(nome) && typeof b64 === 'string' && /^[A-Za-z0-9+/=]+$/.test(b64)) imagensPendentes.set(nome, { nome, b64 });
  }
  if (!b.usuarios.some((u) => u.perfil === 'direcao' && u.ativo !== false)) falha(400, 'O backup não tem nenhum usuário da direção ativo.');
  // migra numa cópia: se algo falhar, o banco atual continua intacto
  const anterior = db;
  try {
    db = JSON.parse(JSON.stringify(b));
    migrar();
    // a numeração nunca pode ficar atrás dos códigos que já existem
    const maior = (lista, campo) => lista.reduce((m, x) => Math.max(m, Number(x[campo]) || 0), 0);
    db.seq.questao = Math.max(Number(db.seq.questao) || 0, db.questoes.length, ...db.questoes.map((q) => Number(String(q.codigo || '').replace(/\D/g, '')) || 0));
    db.seq.prova = Math.max(Number(db.seq.prova) || 0, maior(db.provas, 'numero'));
  } catch (e) {
    db = anterior;
    if (e instanceof HttpError) throw e;
    falha(400, 'Arquivo de backup inválido: ' + e.message);
  }
  await armazem.guardarCopia(anterior, `db-antes-restauracao-${Date.now()}`);
  salvarDb();
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Servidor HTTP
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let tamanho = 0;
    const partes = [];
    req.on('data', (c) => {
      tamanho += c.length;
      if (tamanho > MAX_BODY) {
        reject(new HttpError(413, 'Conteúdo muito grande (limite 25 MB). Reduza as imagens.'));
        req.destroy();
      } else partes.push(c);
    });
    req.on('end', () => {
      if (!partes.length) return resolve({});
      try {
        const dados = JSON.parse(Buffer.concat(partes).toString('utf8'));
        if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return reject(new HttpError(400, 'Dados inválidos.'));
        resolve(dados);
      } catch {
        reject(new HttpError(400, 'JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

// Cabeçalhos de segurança enviados em todas as respostas
const SEGURANCA = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  // tudo vem do próprio servidor; imagens podem ser base64 (data:) ou links https nas questões
  'Content-Security-Policy': `default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self' https://www.googleapis.com${process.env.GOOGLE_API_BASE ? ' ' + new URL(process.env.GOOGLE_API_BASE).origin : ''}; frame-ancestors 'self'; base-uri 'self'; form-action 'self'`,
};

function enviarJson(res, status, dados, headers = {}) {
  res.writeHead(status, { ...SEGURANCA, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(dados));
}

// decodeURIComponent dispara erro com endereços malformados (ex.: "%E0%A4%A"); aqui vira null
function decodificar(texto) {
  try {
    return decodeURIComponent(texto);
  } catch {
    return null;
  }
}

// fila de atendimento: cada pedido espera o anterior terminar de ler/alterar/gravar os dados
let trava = Promise.resolve();
function umDeCadaVez(fn) {
  const vez = trava.then(fn, fn);
  trava = vez.then(() => {}, () => {});
  return vez;
}

async function tratarApi(req, res, url) {
  const r = rotas.find((x) => x.metodo === req.method && x.re.test(url.pathname));
  if (!r) return enviarJson(res, 404, { erro: 'Rota não encontrada.' });
  const headers = {};
  const ctx = {
    req,
    params: {},
    query: Object.fromEntries(url.searchParams),
    setCookie: (c) => (headers['Set-Cookie'] = c),
    setHeader: (k, v) => (headers[k] = v),
  };
  const m = url.pathname.match(r.re);
  try {
    r.chaves.forEach((k, i) => {
      ctx.params[k] = decodificar(m[i + 1]);
      if (ctx.params[k] == null) falha(400, 'Endereço inválido.');
    });
    if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
      // pedidos vindos de outra página/site não passam (proteção contra CSRF)
      const origem = req.headers.origin;
      if (origem && origem !== 'null') {
        let host = '';
        try { host = new URL(origem).host; } catch { /* origem inválida */ }
        // atrás da Vercel/proxy o domínio público vem em x-forwarded-host
        if (host !== req.headers.host && host !== String(req.headers['x-forwarded-host'] || '').split(',')[0].trim()) falha(403, 'Pedido de outra origem recusado.');
      } else if (origem === 'null') falha(403, 'Pedido de outra origem recusado.');
      if (req.method !== 'DELETE' && !/^application\/json\b/i.test(req.headers['content-type'] || '')) falha(415, 'Envie os dados em JSON.');
    }
    // só recebe arquivos/dados de quem está logado
    if (r.acesso !== 'publico' && !usuarioDaRequisicao(req)) falha(401, 'Sessão expirada. Entre novamente.');
    if (r.livre) {
      ctx.user = usuarioDaRequisicao(req);
      if (r.acesso !== 'publico' && r.acesso !== 'logado' && !pode(ctx.user, r.acesso)) falha(403, 'Seu perfil não tem permissão para esta ação.');
      const saida = await r.fn(ctx);
      if (saida && saida.binario) {
        res.writeHead(200, { ...SEGURANCA, 'Content-Type': saida.tipo, 'Cache-Control': 'private, max-age=31536000, immutable' });
        return res.end(saida.binario);
      }
      return enviarJson(res, 200, saida, headers);
    }
    ctx.body = ['POST', 'PUT'].includes(req.method) ? await lerCorpo(req) : {};
    // ler o banco → executar → gravar acontece um pedido de cada vez neste servidor;
    // entre servidores diferentes (Vercel), a função bq_gravar do banco recusa gravações cruzadas
    const resultado = await umDeCadaVez(async () => {
      imagensPendentes.clear();
      const novo = await armazem.sincronizar();
      ultimaAtividade = Date.now();
      if (novo) {
        db = novo;
        migrar();
      }
      if (r.acesso !== 'publico') {
        ctx.user = usuarioDaRequisicao(req);
        if (!ctx.user) falha(401, 'Sessão expirada. Entre novamente.');
        if (r.acesso !== 'logado' && !pode(ctx.user, r.acesso)) falha(403, 'Seu perfil não tem permissão para esta ação.');
      }
      const saida = await r.fn(ctx);
      if (alterado) {
        alterado = false;
        try {
          // imagens primeiro: a questão nunca aponta para uma imagem que não foi guardada
          if (imagensPendentes.size) {
            await armazem.guardarImagens([...imagensPendentes.values()]);
            imagensPendentes.clear();
          }
          await armazem.salvar(db);
        } catch (e) {
          if (e.conflito) falha(409, 'Outra pessoa salvou uma alteração nisso ao mesmo tempo. Nada foi perdido: recarregue a página (F5) e faça de novo.');
          console.error('  Erro ao gravar:', e.message);
          falha(503, 'Não foi possível salvar agora (falha no banco de dados). Tente de novo em instantes.');
        }
      }
      return saida;
    });
    enviarJson(res, 200, resultado, headers);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    enviarJson(res, e.status || 500, { erro: e instanceof HttpError ? e.message : 'Erro interno no servidor.' }, headers);
  }
}

function servirArquivo(req, res, url) {
  let rel = decodificar(url.pathname);
  if (rel == null || rel.includes('\0')) {
    res.writeHead(400, { ...SEGURANCA, 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Endereço inválido');
  }
  if (rel === '/') rel = '/index.html';
  const arquivo = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!arquivo.startsWith(PUBLIC_DIR + path.sep) && arquivo !== PUBLIC_DIR) {
    res.writeHead(403, SEGURANCA);
    return res.end();
  }
  fs.readFile(arquivo, (err, conteudo) => {
    if (err) {
      res.writeHead(404, { ...SEGURANCA, 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Não encontrado');
    }
    const ext = path.extname(arquivo).toLowerCase();
    // fontes e imagens mudam raramente: cache de 7 dias; o resto revalida sempre
    const cache = ['.woff2', '.png', '.jpg', '.jpeg', '.ico'].includes(ext) ? 'public, max-age=604800' : 'no-cache';
    res.writeHead(200, { ...SEGURANCA, 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(conteudo);
  });
}

const pronto = carregarDb();
pronto.catch((e) => {
  console.error('\n  Não foi possível carregar os dados: ' + e.message + '\n');
  if (require.main === module) process.exitCode = 1; // sem servidor no ar, o programa termina sozinho
});

async function atender(req, res) {
  try {
    await pronto;
  } catch {
    res.writeHead(503, { ...SEGURANCA, 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('O sistema não conseguiu abrir o banco de dados.');
  }
  {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      res.writeHead(400, { ...SEGURANCA, 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Endereço inválido');
    }
    // Vercel: /api/<rota> chega como /api/index?__rota=<rota> (ver vercel.json); remonta o caminho original
    const rotaVercel = url.searchParams.get('__rota');
    if (rotaVercel != null && url.pathname.startsWith('/api')) {
      url.searchParams.delete('__rota');
      url.pathname = '/api/' + rotaVercel.replace(/^\/+/, '');
    }
    if (url.pathname.startsWith('/api/')) return tratarApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }
    servirArquivo(req, res, url);
  }
}
module.exports = atender; // usado pela Vercel (api/index.js)

if (require.main === module) pronto.then(() => {
  if (armazem.tipo === 'supabase') {
    setInterval(() => {
      if (Date.now() - ultimaAtividade < 24 * 3600e3) return;
      armazem.manterAtivo()
        .then(() => { ultimaAtividade = Date.now(); console.log('  [manter ativo] 24h sem uso: ping enviado ao Supabase.'); })
        .catch((e) => console.error('  [manter ativo] falhou:', e.message));
    }, 3600e3).unref();
  }
}).then(() => http.createServer(atender).listen(PORT, () => {
    const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
    console.log('\n  Banco de Questões rodando! Dados em: ' + armazem.descricao);
    console.log(`  Neste computador:   http://localhost:${PORT}`);
    ips.forEach((ip) => console.log(`  Na rede da escola:  http://${ip}:${PORT}`));
    console.log('\n  Para parar: Ctrl+C\n');
  }), () => { /* o erro já foi mostrado acima */ });
