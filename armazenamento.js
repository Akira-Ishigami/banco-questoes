// Onde os dados ficam guardados.
//  - Sem Supabase configurado: arquivo data/db.json (como sempre foi).
//  - Com SUPABASE_URL e SUPABASE_SECRET_KEY: tabela própria "bq_dados" no Supabase.
//    Cada usuário, questão e prova é uma linha; config e numeração são linhas à parte.
//    Só o que mudou é enviado. A linha meta/versao muda a cada gravação: assim, vários
//    servidores (ex.: Vercel) percebem quando outro gravou e recarregam só o que mudou.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TABELA = 'bq_dados';
const LISTAS = { usuarios: 'usuario', questoes: 'questao', provas: 'prova' }; // listas de objetos com id
const LOTE_MAX = 4 * 1024 * 1024; // ~4 MB por envio (questões podem ter imagens)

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
    async guardarCopia(db, nome) {
      fs.writeFileSync(path.join(path.dirname(arquivo), nome + '.json'), JSON.stringify(db)); // nome já vem com data
    },
  };
}

// ---------------------------------------------------------------------------
// Supabase (API REST do PostgREST, só com fetch — sem dependências)
// ---------------------------------------------------------------------------
function supabase(base, chave) {
  const cache = new Map(); // "tipo|id" -> { json, ordem }
  let versao = null; // última versão conhecida (meta/versao)
  let fila = Promise.resolve(); // gravações e sincronizações uma de cada vez

  async function rest(metodo, consulta, corpo, extras = {}) {
    const res = await fetch(`${base}/rest/v1/${TABELA}${consulta}`, {
      method: metodo,
      headers: { apikey: chave, Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json', ...extras },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const texto = await res.text();
    if (!res.ok) {
      let msg = texto;
      try { msg = JSON.parse(texto).message || texto; } catch { /* texto puro */ }
      if (res.status === 404 && /bq_dados/.test(msg)) msg = 'A tabela bq_dados não existe no Supabase. Rode o arquivo supabase/banco-questoes.sql no SQL Editor.';
      throw new Error(`Supabase (${res.status}): ${msg}`);
    }
    return texto ? JSON.parse(texto) : null;
  }
  const emFila = (fn) => (fila = fila.then(fn, fn));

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
    const ordenadas = [...linhas].sort((a, b) => Number(a.ordem) - Number(b.ordem));
    const nomeLista = Object.fromEntries(Object.entries(LISTAS).map(([k, t]) => [t, k]));
    for (const l of ordenadas) {
      if (l.tipo === 'meta') continue;
      if (nomeLista[l.tipo]) db[nomeLista[l.tipo]].push(l.valor);
      else if (l.tipo === 'chave') db[l.id] = l.valor;
    }
    return db;
  }
  function lembrar(linhas) {
    cache.clear();
    for (const l of linhas) if (l.tipo === 'chave' || Object.values(LISTAS).includes(l.tipo)) cache.set(l.tipo + '|' + l.id, { json: JSON.stringify(l.valor), ordem: Number(l.ordem) });
  }

  async function lerTudo() {
    const linhas = await rest('GET', '?select=tipo,id,valor,ordem&tipo=neq.copia&order=ordem.asc&limit=100000');
    const meta = linhas.find((l) => l.tipo === 'meta' && l.id === 'versao');
    versao = meta ? meta.valor.v : null;
    lembrar(linhas);
    return linhas.filter((l) => l.tipo !== 'meta').length ? montar(linhas) : null;
  }

  async function enviar(linhas) {
    // em lotes, para não passar do limite de tamanho do pedido
    let lote = [];
    let tamanho = 0;
    const despachar = async () => {
      if (!lote.length) return;
      await rest('POST', '?on_conflict=tipo,id', lote, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      lote = [];
      tamanho = 0;
    };
    for (const l of linhas) {
      const t = JSON.stringify(l).length;
      if (tamanho + t > LOTE_MAX) await despachar();
      lote.push(l);
      tamanho += t;
    }
    await despachar();
  }

  async function gravar(db) {
    const agora = new Date().toISOString();
    let proxima = Date.now() * 1000;
    const atuais = linhasDe(db);
    const vistas = new Set();
    const mudadas = [];
    for (const l of atuais) {
      const k = l.tipo + '|' + l.id;
      vistas.add(k);
      const json = JSON.stringify(l.valor);
      const antes = cache.get(k);
      if (antes && antes.json === json) continue;
      const ordem = antes ? antes.ordem : proxima++;
      mudadas.push({ ...l, ordem, atualizado_em: agora, _json: json });
    }
    const removidas = [...cache.keys()].filter((k) => !vistas.has(k));
    if (!mudadas.length && !removidas.length) return;
    try {
      await enviar(mudadas.map(({ _json, ...l }) => l));
      // remove o que saiu (agrupado por tipo)
      const porTipo = {};
      removidas.forEach((k) => { const [t, ...id] = k.split('|'); (porTipo[t] = porTipo[t] || []).push(id.join('|')); });
      for (const [t, ids] of Object.entries(porTipo)) {
        for (let i = 0; i < ids.length; i += 100) {
          const lista = ids.slice(i, i + 100).map((x) => `"${x.replace(/"/g, '')}"`).join(',');
          await rest('DELETE', `?tipo=eq.${encodeURIComponent(t)}&id=in.(${encodeURIComponent(lista)})`, undefined, { Prefer: 'return=minimal' });
        }
      }
      const v = crypto.randomBytes(8).toString('hex');
      await rest('POST', '?on_conflict=tipo,id', [{ tipo: 'meta', id: 'versao', valor: { v }, ordem: 0, atualizado_em: agora }], { Prefer: 'resolution=merge-duplicates,return=minimal' });
      versao = v;
      mudadas.forEach((l) => cache.set(l.tipo + '|' + l.id, { json: l._json, ordem: l.ordem }));
      removidas.forEach((k) => cache.delete(k));
    } catch (e) {
      versao = null; // na próxima requisição recarrega tudo do Supabase (o que ficou de fato gravado)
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
      const meta = await rest('GET', '?select=valor&tipo=eq.meta&id=eq.versao');
      const v = meta[0] ? meta[0].valor.v : null;
      if (versao && v === versao) return null;
      return lerTudo();
    }),
    async guardarCopia(db, nome) {
      await emFila(() => rest('POST', '?on_conflict=tipo,id', [{ tipo: 'copia', id: nome.replace(/-\d+$/, ''), valor: db, ordem: 0, atualizado_em: new Date().toISOString() }], { Prefer: 'resolution=merge-duplicates,return=minimal' }));
    },
  };
}

module.exports = { criarArmazenamento };
