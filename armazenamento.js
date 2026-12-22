// Onde os dados ficam guardados.
//  - Sem Supabase configurado: arquivo data/db.json (como sempre foi).
//  - Com SUPABASE_URL e SUPABASE_SECRET_KEY: tabela própria "bq_dados" no Supabase.
//    Cada usuário, questão e prova é uma linha; config e numeração são linhas à parte.
//    Só o que mudou é enviado. A linha meta/versao muda a cada gravação: assim, vários
//    servidores (ex.: Vercel) percebem quando outro gravou e recarregam só o que mudou.
'use strict';
const fs = require('fs');
const path = require('path');

const TABELA = 'bq_dados';
const LISTAS = { usuarios: 'usuario', questoes: 'questao', provas: 'prova' }; // listas de objetos com id

function criarArmazenamento({ arquivo, supabaseUrl, chaveSecreta }) {
  if (supabaseUrl && chaveSecreta) return supabase(supabaseUrl.replace(/\/+$/, ''), chaveSecreta);
  return local(arquivo);
}

// ---------------------------------------------------------------------------
// Arquivo local
// ---------------------------------------------------------------------------
function local(arquivo) {
  return {
    tipo: 'arquivo',
    descricao: 'arquivo ' + path.relative(process.cwd(), arquivo),
    async carregar() {
      if (!fs.existsSync(arquivo)) return null;
      return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    },
    async salvar(db) {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      // grava em arquivo temporário e renomeia: evita corromper o banco se o PC desligar no meio
      const tmp = arquivo + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db));
      fs.renameSync(tmp, arquivo);
    },
    async sincronizar() { return null; },
    async manterAtivo() { return { ok: true, local: true }; },
    // imagens das questões: um arquivo por imagem em data/imagens/<hash>.<ext>
    async guardarImagens(lista) {
      const pasta = path.join(path.dirname(arquivo), 'imagens');
      fs.mkdirSync(pasta, { recursive: true });
      for (const im of lista) {
        const destino = path.join(pasta, im.nome);
        if (!fs.existsSync(destino)) fs.writeFileSync(destino, Buffer.from(im.b64, 'base64'));
      }
    },
    async lerImagem(nome) {
      const f = path.join(path.dirname(arquivo), 'imagens', nome);
      return fs.existsSync(f) ? fs.readFileSync(f) : null;
    },
    async guardarCopia(db, nome) {
      fs.writeFileSync(path.join(path.dirname(arquivo), nome + '.json'), JSON.stringify(db)); // nome já vem com data
    },
  };
}

// ---------------------------------------------------------------------------
// Supabase (API REST do PostgREST, só com fetch — sem dependências).
// Lê e grava pelas funções bq_* do banco (supabase/banco-questoes.sql):
//  - bq_carregar: tudo de uma vez (sem o limite de 1000 linhas da API);
//  - bq_gravar: tudo ou nada, uma gravação por vez, recusando se outra pessoa alterou a mesma linha;
//  - bq_versao: número que sobe a cada gravação (para saber se outro servidor gravou).
// ---------------------------------------------------------------------------
class ErroConflito extends Error {
  constructor(msg) {
    super(msg);
    this.conflito = true;
  }
}

function supabase(base, chave) {
  const cache = new Map(); // "tipo|id" -> { json, ordem, em }
  let versao = null; // última versão conhecida; null = recarregar tudo no próximo pedido
  let fila = Promise.resolve(); // gravações e sincronizações uma de cada vez (neste servidor)

  async function chamar(caminho, corpo, extras = {}) {
    let res;
    try {
      res = await fetch(`${base}/rest/v1/${caminho}`, {
        method: 'POST',
        headers: { apikey: chave, Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json', ...extras },
        body: JSON.stringify(corpo || {}),
      });
    } catch (e) {
      throw new Error('Supabase fora do ar ou sem internet: ' + e.message);
    }
    const texto = await res.text();
    if (!res.ok) {
      let msg = texto;
      try { msg = JSON.parse(texto).message || texto; } catch { /* texto puro */ }
      if (/bq_conflito/.test(msg)) throw new ErroConflito(msg.replace(/^bq_conflito:\s*/, ''));
      if (res.status === 404 && /bq_|function|table/i.test(msg)) msg = 'Banco desatualizado: rode o arquivo supabase/banco-questoes.sql no SQL Editor do Supabase. (' + msg + ')';
      throw new Error(`Supabase (${res.status}): ${msg}`);
    }
    return texto ? JSON.parse(texto) : null;
  }
  const rpc = (nome, args) => chamar('rpc/' + nome, args);
  const emFila = (fn) => (fila = fila.then(() => fn(), () => fn()));
  const chaveDe = (l) => l.tipo + '|' + l.id;
  const ehDado = (tipo) => tipo === 'chave' || Object.values(LISTAS).includes(tipo);

  // db -> linhas
  function linhasDe(db) {
    const linhas = [];
    for (const [k, v] of Object.entries(db)) {
      if (LISTAS[k] && Array.isArray(v)) v.forEach((item) => linhas.push({ tipo: LISTAS[k], id: String(item.id), valor: item }));
      else linhas.push({ tipo: 'chave', id: k, valor: v });
    }
    return linhas;
  }
  // linhas -> db (listas na ordem em que foram criadas)
  function montar(linhas) {
    const db = { usuarios: [], questoes: [], provas: [] };
    const nomeLista = Object.fromEntries(Object.entries(LISTAS).map(([k, t]) => [t, k]));
    for (const l of [...linhas].sort((a, b) => Number(a.ordem) - Number(b.ordem))) {
      if (nomeLista[l.tipo]) db[nomeLista[l.tipo]].push(l.valor);
      else if (l.tipo === 'chave') db[l.id] = l.valor;
    }
    return db;
  }

  async function lerTudo() {
    const [linhas, v] = await Promise.all([rpc('bq_carregar'), rpc('bq_versao')]);
    cache.clear();
    const dados = linhas.filter((l) => ehDado(l.tipo));
    dados.forEach((l) => cache.set(chaveDe(l), { json: JSON.stringify(l.valor), ordem: Number(l.ordem), em: l.em }));
    // a versão é lida junto; se alguém gravou entre as duas leituras, recarrega de novo no próximo pedido
    const vCarregada = (linhas.find((l) => l.tipo === 'meta' && l.id === 'versao') || { valor: {} }).valor.n;
    versao = Number(vCarregada) === Number(v) ? Number(v) : null;
    return dados.length ? montar(dados) : null;
  }

  async function gravar(db) {
    let proxima = Date.now() * 1000;
    const vistas = new Set();
    const mudadas = [];
    for (const l of linhasDe(db)) {
      const k = chaveDe(l);
      vistas.add(k);
      const json = JSON.stringify(l.valor);
      const antes = cache.get(k);
      if (antes && antes.json === json) continue;
      mudadas.push({ tipo: l.tipo, id: l.id, valor: l.valor, ordem: antes ? antes.ordem : proxima++, em: antes ? antes.em : null, _json: json });
    }
    const removidas = [...cache.entries()].filter(([k]) => !vistas.has(k)).map(([k, c]) => {
      const [tipo, ...id] = k.split('|');
      return { tipo, id: id.join('|'), em: c.em };
    });
    if (!mudadas.length && !removidas.length) return;
    const antes = versao;
    try {
      const r = await rpc('bq_gravar', { mudancas: mudadas.map(({ _json, ...l }) => l), remover: removidas });
      mudadas.forEach((l) => cache.set(chaveDe(l), { json: l._json, ordem: l.ordem, em: r.em }));
      removidas.forEach((l) => cache.delete(chaveDe(l)));
      // versão subiu exatamente 1: ninguém mais gravou desde a nossa última leitura
      versao = antes != null && Number(r.n) === antes + 1 ? Number(r.n) : null;
    } catch (e) {
      versao = null; // no próximo pedido recarrega tudo do Supabase (o que de fato ficou gravado)
      throw e;
    }
  }

  return {
    tipo: 'supabase',
    descricao: 'Supabase (' + base.replace(/^https?:\/\//, '') + ', tabela ' + TABELA + ')',
    carregar: () => emFila(lerTudo),
    salvar: (db) => emFila(() => gravar(db)),
    // devolve um db novo se outro servidor gravou desde a última vez; senão null
    sincronizar: () => emFila(async () => {
      if (versao != null && Number(await rpc('bq_versao')) === versao) return null;
      return lerTudo();
    }),
    manterAtivo: () => rpc('bq_manter_ativo'),
    // imagens das questões: linhas tipo "imagem" (id = <hash>.<ext>), fora da carga normal do sistema
    async guardarImagens(lista) {
      let lote = [];
      let tamanho = 0;
      const enviar = async () => {
        if (!lote.length) return;
        await chamar(`${TABELA}?on_conflict=tipo,id`, lote, { Prefer: 'resolution=ignore-duplicates,return=minimal' });
        lote = [];
        tamanho = 0;
      };
      for (const im of lista) {
        if (tamanho + im.b64.length > 8 * 1024 * 1024) await enviar();
        lote.push({ tipo: 'imagem', id: im.nome, valor: { b64: im.b64 }, ordem: 0, atualizado_em: new Date().toISOString() });
        tamanho += im.b64.length;
      }
      await enviar();
    },
    async lerImagem(nome) {
      const res = await fetch(`${base}/rest/v1/${TABELA}?select=valor&tipo=eq.imagem&id=eq.${encodeURIComponent(nome)}`, { headers: { apikey: chave, Authorization: `Bearer ${chave}` } });
      if (!res.ok) throw new Error(`Supabase (${res.status}) ao ler imagem`);
      const linhas = await res.json();
      return linhas[0] ? Buffer.from(linhas[0].valor.b64, 'base64') : null;
    },
    async guardarCopia(db, nome) {
      await emFila(() => chamar(`${TABELA}?on_conflict=tipo,id`, [{ tipo: 'copia', id: nome.replace(/-\d+$/, ''), valor: db, ordem: 0, atualizado_em: new Date().toISOString() }], { Prefer: 'resolution=merge-duplicates,return=minimal' }));
    },
  };
}

module.exports = { criarArmazenamento, ErroConflito };
