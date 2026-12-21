// Leitura de questões a partir de arquivos: Word (.docx) ou texto colado.
// Tudo roda no navegador, sem bibliotecas: o .docx é um ZIP com XML dentro.
//
// Reconhece:
//   - questões numeradas: "1.", "1)", "01 -", "Questão 1" (também numeração automática do Word)
//   - alternativas: "a)", "(a)", "A -", "a." ou caixinhas "( )" / "(X)", inclusive várias na mesma linha
//   - resposta certa: seção "Gabarito" no fim (1-A, 2_B, 3) C...), linha "Resposta: B" na questão,
//     marcação "(X)" / "*" na alternativa ou alternativa destacada (negrito, grifo, cor, sublinhado)
//   - códigos BNCC no enunciado, valor "(2,0 pontos)" e linhas de resposta "_____" das discursivas

const OBJ = '￼'; // marca a posição de uma imagem no texto da linha
const BNCC = 'EF\\d{2}[A-Z]{2}\\d{2}|EI\\d{2}[A-Z]{2}\\d{2}|EM13[A-Z]{3}\\d{3}';
const RE_BNCC_TODOS = new RegExp(`\\b(?:${BNCC})\\b`, 'gi');
const RE_BNCC_INICIO = new RegExp(`^\\s*\\(?\\s*((?:${BNCC})(?:\\s*[,;/e]\\s*(?:${BNCC}))*)\\s*\\)?\\s*[-–:.]?\\s*`, 'i');

const RE_QUESTAO_PALAVRA = /^\s*quest[ãa]o\s*(?:n[º°o.]?\s*)?0*(\d{1,3})\s*[º°]?\s*[-–—.:)]?\s*/i;
const RE_QUESTAO_NUM = /^\s*0*(\d{1,3})\s*(?:[º°]\s*)?[.)\-–—:]\s*(?!\d)/;
const RE_ALT_CAIXA = /^\s*[[(]\s*([xX✓✔]?)\s*[\])]\s*/;
const RE_ALT = /^\s*(?:\(\s*([a-f])\s*\)|([a-f])\s*\)|([a-f])\s*[.\-–—]\s)\s*/i;
const RE_ALT_EM_LINHA = /(^|\s)(?:\(\s*([a-f])\s*\)|([a-f])\))\s+/gi;
const RE_RESPOSTA = /^\s*(?:resposta(?:\s+correta)?|gabarito|alternativa\s+correta)\s*[:\-–]?\s*(?:letra\s*)?\(?([a-f])\)?\s*\.?\s*$/i;
const RE_SECAO_GABARITO = /^\s*(gabarito|respostas|folha de respostas|chave de respostas)\b/i;
const RE_LINHA_GABARITO = /^\s*(?:\d{1,3}\s*[-_.):=–—]?\s*\(?[a-f]\)?(?![a-zà-úç])[\s,;|]*)+$/i;
const RE_PAR_GABARITO = /(\d{1,3})\s*[-_.):=–—]?\s*\(?([a-f])\)?(?![a-zà-úç])/gi;
const RE_LINHAS_RESPOSTA = /^[\s_.…\-–]{3,}$/;
const RE_VALOR = /\(\s*(?:valor\s*:?\s*)?(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:pontos?|pts?\.?)\s*\)|\bvalor\s*:\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:pontos?|pts?\.?)?/i;
// dificuldade escrita no arquivo: "(Fácil)", "[Média]", "Nível: difícil", "Dificuldade: médio",
// ou um título de bloco "QUESTÕES FÁCEIS" / "Nível médio" que vale para as questões seguintes
const NIVEL = 'f[áa]ce?is|f[áa]cil|m[ée]di[oa]s?|dif[íi]ce?is|dif[íi]cil';
const NIVEL_MARCADO = `[([]\\s*(?:(?:n[íi]vel|dificuldade)\\s*:?\\s*)?(${NIVEL})\\s*[)\\]]|(?:n[íi]vel|dificuldade)\\s*:?\\s*(${NIVEL})(?![a-zà-úç])`;
const RE_NIVEL = new RegExp(NIVEL_MARCADO, 'i');
const RE_NIVEL_INICIO = new RegExp(`^\\s*[-–—:]?\\s*(?:${NIVEL_MARCADO}|(${NIVEL})\\s*[-–—:](?=\\s))\\s*[-–—:.]?\\s*`, 'i');
const RE_SECAO_NIVEL = new RegExp(`^\\s*(?:(?:parte|bloco|se[çc][ãa]o|grupo)\\s*(?:\\d+|[ivx]+)?\\s*[-–—:.]?\\s*)?(?:quest[õo]es\\s*(?:de\\s*)?(?:n[íi]vel\\s*)?|n[íi]vel\\s*:?\\s*|dificuldade\\s*:?\\s*)?[([]?\\s*(${NIVEL})\\s*[)\\]]?\\s*[:.]?\\s*$`, 'i');
const nivelDe = (palavra) => ({ f: '1', m: '2', d: '3' })[String(palavra || '').trim().charAt(0).toLowerCase()] || '';
const RE_MARCA_INICIO =/^\s*(?:\(\s*[xX✓✔]\s*\)|[*✓✔])\s*/;
const RE_MARCA_FIM = /\s*(?:\(\s*(?:correta|certa|x|✓|✔)\s*\)|[*✓✔])\s*$/i;

const LETRAS = 'abcdef';
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------------------
// Linhas: lista de trechos { t, m: marcas de destaque, f: formatação } ou { img: dataURL|null }
// ---------------------------------------------------------------------------
const textoDe = (segs) => segs.map((s) => ('img' in s ? OBJ : s.t)).join('');

// recorta os trechos entre as posições ini e fim do texto da linha
function fatiar(segs, ini, fim = Infinity) {
  const out = [];
  let pos = 0;
  for (const s of segs) {
    const tam = 'img' in s ? 1 : s.t.length;
    const a = Math.max(ini, pos), b = Math.min(fim, pos + tam);
    if (b > a) out.push('img' in s ? s : { ...s, t: s.t.slice(a - pos, b - pos) });
    pos += tam;
  }
  return out;
}
const aparar = (segs) => {
  const t = textoDe(segs);
  const ini = t.length - t.trimStart().length;
  return fatiar(segs, ini, t.trimEnd().length);
};

function htmlDe(segs) {
  return segs.map((s) => {
    if ('img' in s) return s.img ? `<img src="${s.img}">` : '';
    let h = escHtml(s.t);
    if (s.f.sup) h = `<sup>${h}</sup>`;
    if (s.f.sub) h = `<sub>${h}</sub>`;
    if (s.f.i) h = `<i>${h}</i>`;
    if (s.f.b) h = `<b>${h}</b>`;
    return h;
  }).join('');
}

// destaques presentes em todo o texto da linha (para achar a alternativa "marcada")
function marcasComuns(segs) {
  const comTexto = segs.filter((s) => !('img' in s) && s.t.trim());
  if (!comTexto.length) return [];
  return comTexto[0].m.filter((m) => comTexto.every((s) => s.m.includes(m)));
}

// texto colado ou .txt
export function linhasDeTexto(texto) {
  return String(texto || '').replace(/\r/g, '').split('\n').map((t) => [{ t: t.replace(/\t/g, ' '), m: [], f: {} }]);
}

// ---------------------------------------------------------------------------
// .docx
// ---------------------------------------------------------------------------
async function abrirZip(buffer) {
  const dv = new DataView(buffer);
  const u8 = new Uint8Array(buffer);
  let fimDir = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { fimDir = i; break; }
  }
  if (fimDir < 0) throw new Error('Este arquivo não é um documento do Word (.docx).');
  const total = dv.getUint16(fimDir + 10, true);
  let p = dv.getUint32(fimDir + 16, true);
  const arquivos = new Map();
  const dec = new TextDecoder();
  for (let k = 0; k < total && dv.getUint32(p, true) === 0x02014b50; k++) {
    const nLen = dv.getUint16(p + 28, true);
    arquivos.set(dec.decode(u8.subarray(p + 46, p + 46 + nLen)), {
      metodo: dv.getUint16(p + 10, true), tamanho: dv.getUint32(p + 20, true), local: dv.getUint32(p + 42, true),
    });
    p += 46 + nLen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return async (nome) => {
    const a = arquivos.get(nome);
    if (!a) return null;
    const ini = a.local + 30 + dv.getUint16(a.local + 26, true) + dv.getUint16(a.local + 28, true);
    const dados = u8.slice(ini, ini + a.tamanho);
    if (a.metodo === 0) return dados;
    if (a.metodo !== 8) throw new Error('Formato de compressão não suportado no arquivo.');
    const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(fluxo).arrayBuffer());
  };
}

const filhos = (el, nome) => [...el.children].filter((c) => c.localName === nome);
const filho = (el, nome) => (el ? [...el.children].find((c) => c.localName === nome) : null);
const atr = (el, nome) => (el ? el.getAttribute('w:' + nome) ?? el.getAttribute(nome) : null);
const desligado = (el) => ['0', 'false', 'none'].includes(String(atr(el, 'val')));

function numeroFormatado(n, fmt) {
  if (/letter/i.test(fmt)) { const l = String.fromCharCode(96 + ((n - 1) % 26) + 1); return /upper/i.test(fmt) ? l.toUpperCase() : l; }
  if (/roman/i.test(fmt)) {
    const r = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [v, c]) => { while (n >= v) { s += c; n -= v; } return s; }, '');
    return /upper/i.test(fmt) ? r.toUpperCase() : r;
  }
  return String(n);
}

// Símbolos inseridos pelo menu "Símbolo" do Word (<w:sym w:font="Symbol" w:char="F070"/>)
const SIMBOLO = {
  a: 'α', b: 'β', g: 'γ', d: 'δ', e: 'ε', q: 'θ', l: 'λ', m: 'μ', p: 'π', r: 'ρ', s: 'σ', t: 'τ', f: 'φ', w: 'ω',
  D: 'Δ', G: 'Γ', L: 'Λ', P: 'Π', S: 'Σ', W: 'Ω', F: 'Φ',
  '\xb1': '±', '\xb4': '×', '\xb8': '÷', '\xb3': '≥', '\xa3': '≤', '\xb9': '≠', '\xbb': '≈', '\xd6': '√', '\xa5': '∞', '\xb0': '°', '\xae': '→', '\xde': '⇒',
};
function simbolo(el) {
  const fonte = String(atr(el, 'font') || '').toLowerCase();
  const cod = parseInt(atr(el, 'char') || '', 16);
  if (!Number.isFinite(cod)) return '';
  const c = cod & 0xff; // F0xx -> xx
  if (/wingdings/.test(fonte)) return { 0xfc: '✓', 0xfe: '✓', 0xfb: '✗', 0xfd: '✗', 0xa8: '☐', 0x6f: '☐', 0x78: '☒' }[c] || '';
  if (/symbol/.test(fonte)) return SIMBOLO[String.fromCharCode(c)] || '';
  return cod >= 0xf000 ? '' : String.fromCharCode(cod);
}

// Fórmulas do editor de equações (OMML) -> texto com expoente/índice: x², H₂O, (a+b)/2, √(x)
function matematica(el, f = {}) {
  const out = [];
  const txt = (t, fmt = f) => t && out.push({ t, m: [], f: { ...fmt } });
  const parte = (nome, fmt = f) => { const e = filho(el, nome); return e ? matematica(e, fmt) : []; };
  const texto = (segs) => segs.map((s) => s.t).join('');
  const agrupar = (segs) => (/^[\w.,]+$/.test(texto(segs).trim()) || !texto(segs).trim() ? segs : [{ t: '(', m: [], f: { ...f } }, ...segs, { t: ')', m: [], f: { ...f } }]);
  const n = el.localName;
  if (n === 'r') { [...el.children].filter((c) => c.localName === 't').forEach((t) => txt(t.textContent)); return out; }
  if (n === 'f') return [...agrupar(parte('num')), { t: '/', m: [], f: { ...f } }, ...agrupar(parte('den'))];
  if (n === 'sSup') return [...parte('e'), ...parte('sup', { ...f, sup: true })];
  if (n === 'sSub') return [...parte('e'), ...parte('sub', { ...f, sub: true })];
  if (n === 'sSubSup') return [...parte('e'), ...parte('sub', { ...f, sub: true }), ...parte('sup', { ...f, sup: true })];
  if (n === 'sPre') return [...parte('sub', { ...f, sub: true }), ...parte('sup', { ...f, sup: true }), ...parte('e')];
  if (n === 'rad') {
    const grau = texto(parte('deg')).trim();
    return [{ t: (grau === '3' ? '∛' : grau === '4' ? '∜' : (grau ? grau : '') + '√'), m: [], f: { ...f } }, ...agrupar(parte('e'))];
  }
  if (n === 'd') {
    const pr = filho(el, 'dPr');
    const ini = filho(pr, 'begChr') ? atr(filho(pr, 'begChr'), 'val') ?? '' : '(';
    const fim = filho(pr, 'endChr') ? atr(filho(pr, 'endChr'), 'val') ?? '' : ')';
    const sep = filho(pr, 'sepChr') ? atr(filho(pr, 'sepChr'), 'val') ?? '' : ';';
    const itens = filhos(el, 'e').map((e) => matematica(e, f));
    txt(ini);
    itens.forEach((s, k) => { if (k) txt(sep + ' '); out.push(...s); });
    txt(fim);
    return out;
  }
  if (n === 'nary') {
    const pr = filho(el, 'naryPr');
    txt(filho(pr, 'chr') ? atr(filho(pr, 'chr'), 'val') : '∫');
    return [...out, ...parte('sub', { ...f, sub: true }), ...parte('sup', { ...f, sup: true }), { t: ' ', m: [], f: { ...f } }, ...parte('e')];
  }
  if (n === 'func') return [...parte('fName'), { t: ' ', m: [], f: { ...f } }, ...parte('e')];
  if (n === 'm') { // matriz: linhas separadas por "; "
    filhos(el, 'mr').forEach((mr, k) => { if (k) txt('; '); filhos(mr, 'e').forEach((e, j) => { if (j) txt(' '); out.push(...matematica(e, f)); }); });
    return out;
  }
  for (const c of el.children) if (!/Pr$/.test(c.localName)) out.push(...matematica(c, f));
  return out;
}

// imagem(blob, extensao) => Promise<dataURL|null>
export async function lerDocx(buffer, { imagem = async () => null } = {}) {
  if (new Uint8Array(buffer.slice(0, 4)).join() === '208,207,17,224') {
    throw new Error('Arquivo .doc antigo: abra no Word e use "Salvar como" > Documento do Word (.docx).');
  }
  const ler = await abrirZip(buffer);
  const xml = async (nome) => {
    const d = await ler(nome);
    return d ? new DOMParser().parseFromString(new TextDecoder().decode(d), 'application/xml') : null;
  };
  const doc = await xml('word/document.xml');
  if (!doc) throw new Error('Não encontrei o texto do documento. O arquivo é mesmo um .docx?');
  const rels = await xml('word/_rels/document.xml.rels');
  const alvos = {};
  if (rels) [...rels.getElementsByTagName('Relationship')].forEach((r) => { alvos[r.getAttribute('Id')] = r.getAttribute('Target'); });

  // numeração automática (listas do Word): numId -> níveis { fmt, texto }
  const numeracao = {};
  const numXml = await xml('word/numbering.xml');
  if (numXml) {
    const abstratos = {};
    [...numXml.documentElement.children].filter((e) => e.localName === 'abstractNum').forEach((a) => {
      abstratos[atr(a, 'abstractNumId')] = filhos(a, 'lvl').map((l) => ({
        fmt: atr(filho(l, 'numFmt'), 'val') || 'decimal', texto: atr(filho(l, 'lvlText'), 'val') || '', inicio: Number(atr(filho(l, 'start'), 'val') || 1),
      }));
    });
    [...numXml.documentElement.children].filter((e) => e.localName === 'num').forEach((n) => {
      const abs = atr(filho(n, 'abstractNumId'), 'val');
      // "recomeçar a numeração" do Word: <w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/>
      const recomeca = {};
      filhos(n, 'lvlOverride').forEach((o) => {
        const ini = filho(o, 'startOverride');
        if (ini) recomeca[Number(atr(o, 'ilvl') || 0)] = Number(atr(ini, 'val') || 1);
      });
      numeracao[atr(n, 'numId')] = { abs, niveis: abstratos[abs] || [], recomeca };
    });
  }
  // como no Word: listas com o mesmo modelo continuam a contagem, a não ser que mandem recomeçar
  const contadores = {};
  const usados = new Set();
  const rotuloLista = (pPr) => {
    const numPr = filho(pPr, 'numPr');
    if (!numPr) return '';
    const id = atr(filho(numPr, 'numId'), 'val');
    const nivel = Number(atr(filho(numPr, 'ilvl'), 'val') || 0);
    const lista = numeracao[id];
    const niveis = lista && lista.niveis;
    if (!id || id === '0' || !niveis || !niveis[nivel]) return '';
    const c = (contadores[lista.abs] = contadores[lista.abs] || []);
    if (!usados.has(id)) {
      usados.add(id);
      for (const [nv, ini] of Object.entries(lista.recomeca)) { c[nv] = ini - 1; c.length = Number(nv) + 1; }
    }
    c[nivel] = (c[nivel] ?? niveis[nivel].inicio - 1) + 1;
    c.length = nivel + 1;
    if (niveis[nivel].fmt === 'bullet' || niveis[nivel].fmt === 'none') return '';
    return niveis[nivel].texto.replace(/%(\d)/g, (_, k) => numeroFormatado(c[k - 1] || niveis[k - 1]?.inicio || 1, niveis[k - 1]?.fmt || 'decimal')) + ' ';
  };

  const cacheImg = {};
  const lerImagemRel = async (id) => {
    const alvo = alvos[id];
    if (!alvo) return null;
    if (!(alvo in cacheImg)) {
      const caminho = 'word/' + alvo.replace(/^\/?word\//, '').replace(/^\.\//, '');
      const ext = (alvo.split('.').pop() || '').toLowerCase();
      const dados = await ler(caminho);
      const tipos = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' };
      cacheImg[alvo] = dados && tipos[ext] ? await imagem(new Blob([dados], { type: tipos[ext] }), ext) : null;
    }
    return cacheImg[alvo];
  };

  const linhas = [];
  async function paragrafo(p) {
    const pPr = filho(p, 'pPr');
    const segs = [];
    const caixas = []; // caixas de texto encontradas neste parágrafo
    const rotulo = rotuloLista(pPr);
    if (rotulo) segs.push({ t: rotulo, m: [], f: {} });
    async function percorrer(el) {
      for (const c of el.children) {
        const n = c.localName;
        if (n === 'pPr' || n === 'rPr' || n === 'del' || n === 'moveFrom') continue;
        if (n === 'oMath' || n === 'oMathPara') { segs.push(...matematica(c)); continue; }
        if (n === 'AlternateContent') { const ch = filho(c, 'Choice') || filho(c, 'Fallback'); if (ch) await percorrer(ch); continue; }
        if (n === 'r') await trecho(c);
        else await percorrer(c);
      }
    }
    async function trecho(r) {
      const rPr = filho(r, 'rPr');
      const m = [];
      const f = {};
      if (rPr) {
        const b = filho(rPr, 'b'), i = filho(rPr, 'i'), u = filho(rPr, 'u'), hl = filho(rPr, 'highlight'), cor = filho(rPr, 'color'), shd = filho(rPr, 'shd'), va = filho(rPr, 'vertAlign');
        if (b && !desligado(b)) { f.b = true; m.push('b'); }
        if (i && !desligado(i)) f.i = true;
        if (u && !desligado(u)) m.push('u');
        if (hl && !desligado(hl)) m.push('grifo:' + atr(hl, 'val'));
        const vCor = String(atr(cor, 'val') || '').toLowerCase();
        if (vCor && !['auto', '000000'].includes(vCor)) m.push('cor:' + vCor);
        const fundo = String(atr(shd, 'fill') || '').toLowerCase();
        if (fundo && !['auto', 'ffffff'].includes(fundo)) m.push('fundo:' + fundo);
        const v = atr(va, 'val');
        if (v === 'superscript') f.sup = true;
        if (v === 'subscript') f.sub = true;
      }
      for (const c of r.children) {
        const n = c.localName;
        if (n === 't') segs.push({ t: c.textContent, m, f });
        else if (n === 'sym') segs.push({ t: simbolo(c), m, f });
        else if (n === 'tab') segs.push({ t: ' ', m, f });
        else if (n === 'br' || n === 'cr') segs.push({ t: '\n', m: [], f: {} });
        else if (n === 'drawing' || n === 'pict' || n === 'object' || n === 'AlternateContent') {
          const alvo = n === 'AlternateContent' ? (filho(c, 'Choice') || filho(c, 'Fallback')) : c;
          // caixa de texto: o texto dela entra logo depois deste parágrafo (só da versão principal, sem duplicar)
          if (alvo) caixas.push(...[...alvo.getElementsByTagName('*')].filter((e) => e.localName === 'txbxContent'));
          const blip = alvo && [...alvo.getElementsByTagName('*')].find((e) => e.localName === 'blip' || e.localName === 'imagedata');
          const id = blip && (blip.getAttribute('r:embed') || blip.getAttribute('r:id'));
          if (id) segs.push({ img: await lerImagemRel(id) });
        }
      }
    }
    await percorrer(p);
    // quebras de linha dentro do parágrafo viram linhas separadas
    let atual = [];
    for (const s of segs) {
      if (!('img' in s) && s.t.includes('\n')) {
        const partes = s.t.split('\n');
        partes.forEach((pt, k) => {
          if (pt) atual.push({ ...s, t: pt });
          if (k < partes.length - 1) { linhas.push(atual); atual = []; }
        });
      } else atual.push(s);
    }
    linhas.push(atual);
    for (const cx of caixas) await bloco(cx);
  }
  // Linha de tabela com uma linha de texto por célula vira uma linha só ("1. | Quanto é…", "a) 2 | b) 4", "1 | B").
  // Se alguma célula tiver vários parágrafos (questão inteira numa célula), lê célula por célula.
  async function linhaDeTabela(tr) {
    const celulas = filhos(tr, 'tc');
    const ini = linhas.length;
    const porCelula = [];
    for (const tc of celulas) {
      const antes = linhas.length;
      await bloco(tc);
      porCelula.push(linhas.length - antes);
    }
    const produzidas = linhas.slice(ini);
    const textos = produzidas.map((l) => textoDe(l).trim());
    const varias = porCelula.some((n) => n > 1) || textos.filter((t) => RE_QUESTAO_NUM.test(t) || RE_QUESTAO_PALAVRA.test(t)).length > 1;
    if (varias || produzidas.length < 2) return;
    linhas.length = ini;
    const juntas = [];
    produzidas.forEach((l, k) => { if (k && textos[k]) juntas.push({ t: '   ', m: [], f: {} }); juntas.push(...l); });
    linhas.push(juntas);
  }
  async function bloco(el) {
    for (const c of el.children) {
      if (c.localName === 'p') await paragrafo(c);
      else if (c.localName === 'tr') await linhaDeTabela(c);
      else if (['tbl', 'tc', 'sdt', 'sdtContent', 'customXml', 'txbxContent'].includes(c.localName)) await bloco(c);
    }
  }
  const corpo = [...doc.documentElement.children].find((e) => e.localName === 'body');
  await bloco(corpo);
  return linhas;
}

// ---------------------------------------------------------------------------
// Separação em questões
// ---------------------------------------------------------------------------
// tenta ler a linha como uma ou mais alternativas: [{ letra: 0..5 | null, marcada, segs }]
const RE_MARCA_ANTES_DA_LETRA = /^\s*(?:[✓✔*➔→►]|\(\s*[xX✓✔]\s*\))\s*(?=\(?\s*[a-f]\s*[).\-–—])/i;
function alternativasDaLinha(segs, esperada) {
  const t = textoDe(segs);
  // "✓ b) 3,14" ou "(X) b) 3,14": a marca vem antes da letra
  const antes = t.match(RE_MARCA_ANTES_DA_LETRA);
  if (antes) {
    const r = alternativasDaLinha(fatiar(segs, antes[0].length), esperada);
    if (r && r.length === 1) r[0].marcada = true;
    return r;
  }
  const caixa = t.match(RE_ALT_CAIXA);
  if (caixa) return [{ letra: null, marcada: !!caixa[1], segs: fatiar(segs, caixa[0].length) }];
  const m = t.match(RE_ALT);
  if (!m) return null;
  // várias alternativas na mesma linha: "a) 2   b) 4   c) 6"
  const posicoes = [];
  for (const x of t.matchAll(RE_ALT_EM_LINHA)) posicoes.push({ ini: x.index + x[1].length, fim: x.index + x[0].length, letra: LETRAS.indexOf((x[2] || x[3]).toLowerCase()) });
  const seq = posicoes.length > 1 && posicoes[0].ini === t.length - t.trimStart().length && posicoes.every((p, k) => p.letra === posicoes[0].letra + k);
  if (seq) return posicoes.map((p, k) => ({ letra: p.letra, marcada: false, segs: fatiar(segs, p.fim, k + 1 < posicoes.length ? posicoes[k + 1].ini : Infinity) }));
  const letra = LETRAS.indexOf((m[1] || m[2] || m[3]).toLowerCase());
  if (letra !== esperada) return null; // fora de sequência: é texto, não alternativa
  return [{ letra, marcada: false, segs: fatiar(segs, m[0].length) }];
}

function novaQuestao(numero, segs, nivelSecao = '') {
  return { numero, enunciado: [segs], alts: [], linhasResposta: 0, respostaLetra: null, nivel: '', nivelSecao };
}

function fecharQuestao(q) {
  const avisos = [];
  // enunciado: tira código BNCC e valor do começo/fim, junta parágrafos
  let linhas = q.enunciado.map(aparar).filter((s) => s.length);
  const bncc = [];
  const guardarBncc = (texto) => (texto.match(RE_BNCC_TODOS) || []).forEach((c) => { c = c.toUpperCase(); if (!bncc.includes(c)) bncc.push(c); });
  let nivel = q.nivel;
  // nível no começo: "(Fácil) EF07MA01 Quanto…" ou "EF07MA01 (Fácil) Quanto…" ou "Fácil – Quanto…"
  const nivelNoInicio = () => {
    const m = linhas.length && textoDe(linhas[0]).match(RE_NIVEL_INICIO);
    if (!m) return;
    nivel = nivel || nivelDe(m[1] || m[2] || m[3]);
    linhas[0] = aparar(fatiar(linhas[0], m[0].length));
  };
  nivelNoInicio();
  if (linhas.length) {
    const m = textoDe(linhas[0]).match(RE_BNCC_INICIO);
    if (m) { guardarBncc(m[1]); linhas[0] = aparar(fatiar(linhas[0], m[0].length)); }
  }
  nivelNoInicio();
  // nível no fim da 1ª ou da última linha ("… (Difícil)"), ou numa linha sozinha
  linhas = linhas.map((s, k) => {
    const t = textoDe(s);
    const m = t.match(RE_NIVEL);
    if (!m) return s;
    const sozinha = !t.replace(m[0], '').replace(/[\s\-–—:.]/g, '');
    if (!sozinha && k !== 0 && k !== linhas.length - 1) return s;
    nivel = nivel || nivelDe(m[1] || m[2]);
    return aparar([...fatiar(s, 0, m.index), ...fatiar(s, m.index + m[0].length)]);
  }).filter((s) => s.length);
  linhas.forEach((s) => guardarBncc(textoDe(s)));
  let valor = '';
  for (const k of [0, linhas.length - 1]) {
    if (!linhas[k] || valor) continue;
    const m = textoDe(linhas[k]).match(RE_VALOR);
    if (m) {
      valor = (m[1] || m[2]).replace('.', ',');
      linhas[k] = aparar([...fatiar(linhas[k], 0, m.index), ...fatiar(linhas[k], m.index + m[0].length)]);
    }
  }
  linhas = linhas.filter((s) => s.length);
  if (q.enunciado.some((s) => s.some((x) => 'img' in x && !x.img))) avisos.push('Há uma imagem em formato antigo do Word que não pôde ser lida: insira-a de novo no enunciado.');

  // alternativas
  const alts = q.alts.map((a) => {
    let segs = aparar(a.segs);
    let marcada = a.marcada;
    let t = textoDe(segs);
    const ini = t.match(RE_MARCA_INICIO);
    if (ini) { marcada = true; segs = aparar(fatiar(segs, ini[0].length)); t = textoDe(segs); }
    const fim = t.match(RE_MARCA_FIM);
    if (fim && fim[0].trim()) { marcada = true; segs = aparar(fatiar(segs, 0, fim.index)); }
    const imgs = segs.filter((s) => 'img' in s && s.img);
    return { texto: textoDe(segs).replace(new RegExp(OBJ, 'g'), '').replace(/\s+/g, ' ').trim(), marcada, marcas: marcasComuns(segs), imgs };
  });
  alts.forEach((a, j) => {
    if (a.imgs.length) {
      linhas.push(...a.imgs.map((im) => [im]));
      avisos.push(`A alternativa ${LETRAS[j].toUpperCase()} tinha imagem; ela foi colocada no enunciado.`);
    }
  });
  const enunciado = linhas.map((s) => `<p>${htmlDe(s)}</p>`).join('');

  let correta = -1;
  let origem = '';
  const marcadas = alts.map((a, j) => (a.marcada ? j : -1)).filter((j) => j >= 0);
  if (marcadas.length === 1) { correta = marcadas[0]; origem = 'marcada com (X) no arquivo'; }
  if (correta < 0 && alts.length >= 2) {
    // destaque que só uma alternativa tem (negrito, grifo, cor...)
    const unicas = alts.map((a, j) => (a.marcas.some((m) => alts.every((b, k) => k === j || !b.marcas.includes(m))) ? j : -1)).filter((j) => j >= 0);
    if (unicas.length === 1) { correta = unicas[0]; origem = 'destacada no arquivo'; }
  }
  if (q.respostaLetra != null && q.respostaLetra < alts.length) { correta = q.respostaLetra; origem = 'indicada na questão'; }

  return {
    numero: q.numero,
    tipo: alts.length >= 2 ? 'objetiva' : 'discursiva',
    enunciado: alts.length === 1 ? enunciado + `<p>${escHtml(alts[0].texto)}</p>` : enunciado,
    alternativas: alts.length >= 2 ? alts.map((a, j) => ({ texto: a.texto, correta: j === correta })) : [],
    origemResposta: correta >= 0 ? origem : '',
    bncc: bncc.slice(0, 6),
    valor,
    dificuldade: nivel || q.nivelSecao || '', // '1' fácil, '2' média, '3' difícil, '' = o arquivo não disse
    nivelOrigem: nivel ? 'questao' : q.nivelSecao ? 'bloco' : '',
    linhas: q.linhasResposta || 5,
    avisos,
  };
}

// linhas -> { questoes, cabecalho: textos antes da 1ª questão, gabarito: {numero: letra} }
export function separarQuestoes(linhas) {
  const brutas = [];
  const cabecalho = [];
  let atual = null;
  let modoGabarito = false;
  let textoGabarito = '';
  let nivelSecao = '';
  for (const segs of linhas) {
    const t = textoDe(segs);
    if (!t.trim()) continue;
    if (modoGabarito) { textoGabarito += ' ' + t; continue; }
    const sec = t.match(RE_SECAO_NIVEL);
    if (sec) {
      const n = nivelDe(sec[1]);
      // logo depois do número (antes das alternativas) e no singular: vale só para esta questão
      const daQuestao = atual && !atual.alts.length && !atual.linhasResposta && !/s$/i.test(sec[1]) && !/^\s*(?:quest|parte|bloco|se[çc]|grupo)/i.test(t);
      if (daQuestao) atual.nivel = n;
      else nivelSecao = n;
      continue;
    }
    if (atual && RE_RESPOSTA.test(t)) { atual.respostaLetra = LETRAS.indexOf(t.match(RE_RESPOSTA)[1].toLowerCase()); continue; }
    if (brutas.length && RE_SECAO_GABARITO.test(t)) { modoGabarito = true; textoGabarito += ' ' + t.replace(RE_SECAO_GABARITO, ''); continue; }
    if (brutas.length && RE_LINHA_GABARITO.test(t)) { textoGabarito += ' ' + t; continue; }

    const palavra = t.match(RE_QUESTAO_PALAVRA);
    const num = palavra || t.match(RE_QUESTAO_NUM);
    if (num) {
      const n = Number(num[1]);
      if (!atual || palavra || n === atual.numero + 1) {
        atual = novaQuestao(n, fatiar(segs, num[0].length), nivelSecao);
        brutas.push(atual);
        continue;
      }
    }
    if (!atual) { cabecalho.push(t.replace(new RegExp(OBJ, 'g'), '').trim()); continue; }
    const alts = alternativasDaLinha(segs, atual.alts.length);
    if (alts) {
      alts.forEach((a) => atual.alts.push(a));
      continue;
    }
    if (RE_LINHAS_RESPOSTA.test(t)) { atual.linhasResposta += 1; continue; }
    if (atual.alts.length) atual.alts[atual.alts.length - 1].segs.push({ t: ' ', m: [], f: {} }, ...segs); // continuação da alternativa
    else atual.enunciado.push(segs);
  }

  const gabarito = {};
  for (const m of textoGabarito.matchAll(RE_PAR_GABARITO)) gabarito[Number(m[1])] = m[2].toUpperCase();
  // gabarito só com letras, na ordem das questões objetivas: "GABARITO: A C B D"
  if (!Object.keys(gabarito).length && textoGabarito.trim()) {
    const letras = [...textoGabarito.matchAll(/(?:^|[\s,;|/–-])([a-f])(?=$|[\s,;|/.–-])/gi)].map((m) => m[1].toUpperCase());
    const objetivas = brutas.filter((b) => b.alts.length >= 2);
    if (letras.length && letras.length === objetivas.length) objetivas.forEach((b, k) => { gabarito[b.numero] = letras[k]; });
  }

  const questoes = brutas.map((b) => {
    const q = fecharQuestao(b);
    const letra = gabarito[q.numero];
    if (letra && q.tipo === 'objetiva') {
      const idx = LETRAS.indexOf(letra.toLowerCase());
      const antes = q.alternativas.findIndex((a) => a.correta);
      if (idx >= q.alternativas.length) q.avisos.push(`O gabarito indica a letra ${letra}, mas a questão tem só ${q.alternativas.length} alternativas.`);
      else {
        if (antes >= 0 && antes !== idx) q.avisos.push(`O gabarito indica ${letra}, mas a alternativa ${LETRAS[antes].toUpperCase()} estava destacada. Confira.`);
        q.alternativas.forEach((a, j) => { a.correta = j === idx; });
        q.origemResposta = 'gabarito do arquivo';
      }
    }
    return q;
  });
  return { questoes, cabecalho, gabarito, textoGabarito: textoGabarito.trim() };
}

// Uma questão colada ou digitada no formulário (com ou sem número no começo).
// Retorna null se não houver pelo menos 2 alternativas para separar; { varias: n } se o texto tiver várias questões.
export function separarUmaQuestao(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  const linhas = linhasDeTexto(t);
  const comNumero = RE_QUESTAO_NUM.test(t) || RE_QUESTAO_PALAVRA.test(t);
  const r = separarQuestoes(comNumero ? linhas : linhasDeTexto('1. ' + t));
  if (r.questoes.length > 1) return { varias: r.questoes.length };
  const q = r.questoes[0];
  return q && q.alternativas.length >= 2 ? q : null;
}

// pistas do cabeçalho do arquivo: "Disciplina: ARTES", "6º ano", "1ª série"
export function pistasDoCabecalho(textos) {
  const tudo = textos.join('\n');
  // em cabeçalho de tabela vem "Disciplina: Matemática   Professor: …": para no espaço largo ou na barra
  const disc = tudo.match(/disciplina\s*:\s*([^\n|]+?)(?:\s{2,}|\s*\||\n|$)/i);
  const ano = tudo.match(/(\d{1,2})\s*[º°ªo]?\s*ano\b/i);
  const serieEM = tudo.match(/(\d)\s*[ªº°a]?\s*s[ée]rie\b/i);
  return {
    disciplina: disc ? disc[1].trim() : '',
    ano: ano ? Number(ano[1]) : null,
    serieEM: serieEM ? Number(serieEM[1]) : null,
  };
}
