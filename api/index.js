// Entrada para a Vercel: o mesmo servidor do server.js atende páginas e API.
// Na Vercel os dados precisam estar no Supabase (variáveis SUPABASE_URL e SUPABASE_SECRET_KEY).
module.exports = require('../server.js');
