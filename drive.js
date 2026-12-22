// Pasta da escola no Google Drive (somente leitura), com uma "conta de serviço" do Google.
// Configuração (.env / Vercel):
//   GOOGLE_CREDENCIAIS = conteúdo do arquivo JSON da conta de serviço (numa linha) ou o mesmo em base64
//   GOOGLE_DRIVE_PASTA = ID da pasta (o final do endereço drive.google.com/drive/folders/<ID>)
// A pasta precisa estar compartilhada com o e-mail da conta de serviço (como Leitor).
// O sistema só lista e baixa os arquivos; quem separa as questões é o navegador (mesmo leitor do envio de arquivo).
'use strict';
const crypto = require('crypto');

const MIME = {
  'application/vnd.google-apps.document': 'gdoc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
};
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function lerCredenciais(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  const json = t.startsWith('{') ? t : Buffer.from(t, 'base64').toString('utf8');
  const c = JSON.parse(json);
  if (!c.client_email || !c.private_key) throw new Error('o JSON não tem client_email/private_key');
  c.private_key = String(c.private_key).replace(/\\n/g, '\n');
  return c;
}

function criarDrive({ credenciais, pasta, base = 'https://www.googleapis.com', tokenUrl = 'https://oauth2.googleapis.com/token' }) {
  let cred = null;
  let problema = '';
  try { cred = lerCredenciais(credenciais); } catch (e) { problema = 'GOOGLE_CREDENCIAIS inválido: ' + e.message; }
  pasta = String(pasta || '').trim().replace(/^.*\/folders\//, '').replace(/[?#].*$/, '');
  if (!cred || !pasta) return { configurado: false, problema: problema || (cred ? 'falta GOOGLE_DRIVE_PASTA' : '') };

  let cache = null;
  async function token() {
    if (cache && cache.expira - 120e3 > Date.now()) return cache;
    const agora = Math.floor(Date.now() / 1000);
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const cab = b64({ alg: 'RS256', typ: 'JWT' });
    const corpo = b64({ iss: cred.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly', aud: tokenUrl, iat: agora, exp: agora + 3600 });
    const assinatura = crypto.createSign('RSA-SHA256').update(cab + '.' + corpo).sign(cred.private_key).toString('base64url');
    let res;
    try {
      res = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${cab}.${corpo}.${assinatura}` }),
      });
    } catch (e) {
      throw new Error('Não foi possível falar com o Google: ' + e.message);
    }
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.access_token) throw new Error('O Google recusou o acesso da conta do sistema: ' + (d.error_description || d.error || res.status));
    cache = { token: d.access_token, expira: Date.now() + (Number(d.expires_in) || 3600) * 1000 };
    return cache;
  }

  async function listar() {
    const { token: t } = await token();
    const q = `'${pasta.replace(/['\\]/g, '')}' in parents and trashed = false`;
    const arquivos = [];
    let pagina = '';
    do {
      const url = `${base}/drive/v3/files?` + new URLSearchParams({
        q, fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,size)', pageSize: '200', orderBy: 'modifiedTime desc',
        supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', ...(pagina ? { pageToken: pagina } : {}),
      });
      const res = await fetch(url, { headers: { Authorization: 'Bearer ' + t } });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(res.status === 404 ? 'Pasta do Drive não encontrada. Confira o ID da pasta e se ela está compartilhada com a conta do sistema.'
          : 'Erro do Google Drive: ' + ((d.error && d.error.message) || res.status));
      }
      arquivos.push(...(d.files || []));
      pagina = d.nextPageToken || '';
    } while (pagina && arquivos.length < 1000);
    return arquivos.filter((a) => a.mimeType !== 'application/vnd.google-apps.folder').map((a) => {
      const tipo = MIME[a.mimeType] || (/\.docx$/i.test(a.name) ? 'docx' : /\.txt$/i.test(a.name) ? 'txt' : 'outro');
      const id = encodeURIComponent(a.id);
      return {
        id: a.id,
        nome: a.name,
        tipo,
        modificado: a.modifiedTime,
        tamanho: Number(a.size) || null,
        // endereço de onde o navegador baixa o arquivo (Google Docs é convertido para .docx)
        baixar: tipo === 'gdoc' ? `${base}/drive/v3/files/${id}/export?mimeType=${encodeURIComponent(DOCX)}`
          : ['docx', 'txt'].includes(tipo) ? `${base}/drive/v3/files/${id}?alt=media&supportsAllDrives=true` : null,
        nomeArquivo: tipo === 'gdoc' ? a.name.replace(/\.docx$/i, '') + '.docx' : a.name,
      };
    });
  }

  return { configurado: true, email: cred.client_email, pasta, base, token, listar };
}

module.exports = { criarDrive };
