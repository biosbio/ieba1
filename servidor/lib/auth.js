'use strict';

const crypto = require('node:crypto');
const { db, agora, uid } = require('./db');

const PERMISSOES = {
  admin: ['conteudos:ler', 'conteudos:escrever', 'conteudos:aprovar', 'conteudos:publicar',
          'oracao:ler', 'oracao:escrever', 'utilizadores:gerir', 'auditoria:ler', 'sincronizacao:gerir'],
  editor: ['conteudos:ler', 'conteudos:escrever'],
  oracao: ['oracao:ler', 'oracao:escrever']
};

function hashPassword(senha) {
  const sal = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(senha), sal, 64).toString('hex');
  return `scrypt$${sal}$${hash}`;
}

function verificarPassword(senha, guardada) {
  try {
    const [algoritmo, sal, hash] = String(guardada).split('$');
    if (algoritmo !== 'scrypt' || !sal || !hash) return false;
    const calculada = crypto.scryptSync(String(senha), sal, 64);
    const esperada = Buffer.from(hash, 'hex');
    return calculada.length === esperada.length && crypto.timingSafeEqual(calculada, esperada);
  } catch {
    return false;
  }
}

function digest(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function cookies(req) {
  const resultado = {};
  const cabecalho = req.headers.cookie || '';
  for (const parte of cabecalho.split(';')) {
    const i = parte.indexOf('=');
    if (i === -1) continue;
    resultado[parte.slice(0, i).trim()] = decodeURIComponent(parte.slice(i + 1).trim());
  }
  return resultado;
}

function sessaoAtual(req) {
  const token = cookies(req).ieba_sess;
  if (!token) return null;
  const linha = db().prepare(`
    SELECT s.token_hash, s.csrf, s.expira_em, u.id, u.nome, u.email, u.role, u.ativo
      FROM sessoes s JOIN utilizadores u ON u.id = s.user_id
     WHERE s.token_hash = ?
  `).get(digest(token));
  if (!linha) return null;
  if (linha.expira_em < Date.now() || !linha.ativo) return null;
  return {
    token,
    csrf: linha.csrf,
    user: { id: linha.id, nome: linha.nome, email: linha.email, role: linha.role }
  };
}

function criarSessao(userId, ip) {
  const token = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(24).toString('hex');
  const agoraMs = Date.now();
  db().prepare(`
    INSERT INTO sessoes (token_hash, user_id, csrf, criado_em, expira_em, ip)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(digest(token), userId, csrf, agoraMs, agoraMs + 12 * 60 * 60 * 1000, ip || null);
  return { token, csrf };
}

function terminarSessao(token) {
  if (token) db().prepare('DELETE FROM sessoes WHERE token_hash = ?').run(digest(token));
}

function limparSessoes() {
  db().prepare('DELETE FROM sessoes WHERE expira_em < ?').run(Date.now());
}

function temPermissao(sessao, permissao) {
  if (!sessao) return false;
  return (PERMISSOES[sessao.user.role] || []).includes(permissao);
}

function autorizar(sessao, permissoes) {
  return permissoes.every((p) => temPermissao(sessao, p));
}

function cookieSessao(token, secure) {
  const partes = [
    `ieba_sess=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${12 * 60 * 60}`
  ];
  if (secure) partes.push('Secure');
  return partes.join('; ');
}

module.exports = {
  PERMISSOES, hashPassword, verificarPassword, sessaoAtual, criarSessao,
  terminarSessao, limparSessoes, temPermissao, autorizar, cookieSessao, cookies, uid, agora
};
