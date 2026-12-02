'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { config, validarConfigSync } = require('./lib/config');
const { db, agora, uid } = require('./lib/db');
const auth = require('./lib/auth');

const RAIZ = config.raiz;
const ADMIN_DIR = path.join(RAIZ, 'admin');
const PUBLIC_DIR = path.join(RAIZ);

const TIPOS_PERMITIDOS = new Set(['evento', 'comunicado', 'noticia', 'notificacao', 'ministerio', 'campo', 'atividade', 'projeto']);
const CAMPOS_PUBLICOS = ['titulo', 'texto', 'data', 'hora', 'local', 'resumo', 'imagem', 'ministerio', 'campo'];

function json(res, status, obj) {
  const corpo = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(corpo),
    'Cache-Control': 'no-store'
  });
  res.end(corpo);
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let tamanho = 0;
    req.on('data', (c) => { tamanho += c.length; if (tamanho > 5 * 1024 * 1024) { reject(new Error('corpo demasiado grande')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseFormOuJson(texto, ct) {
  if (!texto) return {};
  if (ct && ct.includes('application/json')) {
    try { return JSON.parse(texto); } catch { return {}; }
  }
  const params = new URLSearchParams(texto);
  const obj = {};
  for (const [k, v] of params) obj[k] = v;
  return obj;
}

function servirFicheiro(res, ficheiro, ct) {
  try {
    const dados = fs.readFileSync(ficheiro);
    res.writeHead(200, { 'Content-Type': ct, 'Content-Length': dados.length });
    res.end(dados);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
}

function mime(ficheiro) {
  const ext = path.extname(ficheiro).toLowerCase();
  return {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.png': 'image/png', '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon', '.pdf': 'application/pdf'
  }[ext] || 'application/octet-stream';
}

function ipDe(req) {
  return req.socket.remoteAddress || null;
}

function exigirSessao(req, res) {
  const sessao = auth.sessaoAtual(req);
  if (!sessao) { json(res, 401, { erro: 'nao autenticado' }); return null; }
  return sessao;
}

function exigirPermissao(req, res, permissoes) {
  const sessao = exigirSessao(req, res);
  if (!sessao) return null;
  if (!auth.autorizar(sessao, permissoes)) { json(res, 403, { erro: 'sem permissao' }); return null; }
  return sessao;
}

function verificarCsrf(req, sessao, corpo) {
  const token = corpo?._csrf || req.headers['x-csrf-token'];
  return token && token === sessao.csrf;
}

function registrarAuditoria(ator, acao, alvo, detalhes, ip) {
  db().prepare(`INSERT INTO auditoria (id, ator, acao, alvo, detalhes, ip, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(uid(), ator || null, acao, alvo || null, detalhes ? JSON.stringify(detalhes) : null, ip || null, agora());
}

function projetarConteudo(conteudo) {
  let dados = {};
  try { dados = JSON.parse(conteudo.dados); } catch {}
  const projecao = { id: conteudo.id, tipo: conteudo.tipo, estado: conteudo.estado };
  for (const campo of CAMPOS_PUBLICOS) {
    if (dados[campo] !== undefined) projecao[campo] = dados[campo];
  }
  return projecao;
}

function enfileirarPublicacao(conteudoId, revisao) {
  const agoraIso = agora();
  try {
    db().prepare(`INSERT INTO fila_publicacao (id, conteudo_id, revisao, operacao, estado, tentativas, proxima_tentativa, criado_em, atualizado_em)
      VALUES (?, ?, ?, 'upsert', 'pendente', 0, 0, ?, ?)`)
      .run(uid(), conteudoId, revisao, agoraIso, agoraIso);
  } catch (e) {
    // UNIQUE (conteudo_id, revisao) — já enfileirado
  }
}

async function rotaApi(req, res, url) {
  const pathname = url.pathname;
  const metodo = req.method;

  // --- Autenticação ---
  if (pathname === '/api/login' && metodo === 'POST') {
    const texto = await lerCorpo(req);
    const corpo = parseFormOuJson(texto, req.headers['content-type']);
    const email = String(corpo.email || '').trim();
    const senha = String(corpo.password || '');
    const linha = db().prepare('SELECT id, nome, email, password_hash, role, ativo FROM utilizadores WHERE email = ?').get(email);
    if (!linha || !linha.ativo || !auth.verificarPassword(senha, linha.password_hash)) {
      registrarAuditoria(null, 'login_falhou', email, { motivo: 'credenciais_invalidas' }, ipDe(req));
      return json(res, 401, { erro: 'credenciais invalidas' });
    }
    const { token, csrf } = auth.criarSessao(linha.id, ipDe(req));
    registrarAuditoria(linha.id, 'login', linha.id, null, ipDe(req));
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': auth.cookieSessao(token, false)
    });
    res.end(JSON.stringify({ ok: true, user: { id: linha.id, nome: linha.nome, email: linha.email, role: linha.role }, csrf }));
    return;
  }

  if (pathname === '/api/logout' && metodo === 'POST') {
    const sessao = auth.sessaoAtual(req);
    const token = auth.cookies(req).ieba_sess;
    auth.terminarSessao(token);
    if (sessao) registrarAuditoria(sessao.user.id, 'logout', sessao.user.id, null, ipDe(req));
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': 'ieba_sess=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'
    });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (pathname === '/api/sessao' && metodo === 'GET') {
    const sessao = auth.sessaoAtual(req);
    if (!sessao) return json(res, 401, { erro: 'nao autenticado' });
    return json(res, 200, { user: sessao.user, csrf: sessao.csrf });
  }

  // --- Conteúdos ---
  if (pathname === '/api/conteudos' && metodo === 'GET') {
    const sessao = exigirPermissao(req, res, ['conteudos:ler']);
    if (!sessao) return;
    const tipo = url.searchParams.get('tipo');
    let sql = 'SELECT * FROM conteudos';
    const params = [];
    if (tipo) { sql += ' WHERE tipo = ?'; params.push(tipo); }
    sql += ' ORDER BY atualizado_em DESC';
    const linhas = db().prepare(sql).all(...params);
    return json(res, 200, { conteudos: linhas });
  }

  if (pathname === '/api/conteudos' && metodo === 'POST') {
    const sessao = exigirPermissao(req, res, ['conteudos:escrever']);
    if (!sessao) return;
    const texto = await lerCorpo(req);
    const corpo = parseFormOuJson(texto, req.headers['content-type']);
    if (!verificarCsrf(req, sessao, corpo)) return json(res, 403, { erro: 'csrf invalido' });
    const tipo = String(corpo.tipo || '').trim();
    const titulo = String(corpo.titulo || '').trim();
    if (!TIPOS_PERMITIDOS.has(tipo) || !titulo) return json(res, 400, { erro: 'tipo ou titulo invalido' });
    const dados = corpo.dados && typeof corpo.dados === 'object' ? corpo.dados : {};
    const estado = ['rascunho', 'pendente'].includes(corpo.estado) ? corpo.estado : 'rascunho';
    const publico = corpo.publico === true || corpo.publico === 'true' || corpo.publico === '1' ? 1 : 0;
    const id = uid();
    db().prepare(`INSERT INTO conteudos (id, tipo, titulo, dados, estado, publico, criado_por, criado_em, atualizado_por, atualizado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, tipo, titulo, JSON.stringify(dados), estado, publico, sessao.user.id, agora(), sessao.user.id, agora());
    registrarAuditoria(sessao.user.id, 'conteudo_criado', id, { tipo, titulo, estado, publico }, ipDe(req));
    return json(res, 201, { id });
  }

  const matchConteudo = pathname.match(/^\/api\/conteudos\/([^/]+)$/);
  if (matchConteudo) {
    const id = matchConteudo[1];
    if (metodo === 'GET') {
      const sessao = exigirPermissao(req, res, ['conteudos:ler']);
      if (!sessao) return;
      const linha = db().prepare('SELECT * FROM conteudos WHERE id = ?').get(id);
      if (!linha) return json(res, 404, { erro: 'nao encontrado' });
      return json(res, 200, { conteudo: linha });
    }
    if (metodo === 'PUT') {
      const sessao = exigirPermissao(req, res, ['conteudos:escrever']);
      if (!sessao) return;
      const texto = await lerCorpo(req);
      const corpo = parseFormOuJson(texto, req.headers['content-type']);
      if (!verificarCsrf(req, sessao, corpo)) return json(res, 403, { erro: 'csrf invalido' });
      const linha = db().prepare('SELECT * FROM conteudos WHERE id = ?').get(id);
      if (!linha) return json(res, 404, { erro: 'nao encontrado' });
      const titulo = corpo.titulo ? String(corpo.titulo).trim() : linha.titulo;
      const dados = corpo.dados && typeof corpo.dados === 'object' ? corpo.dados : JSON.parse(linha.dados);
      let estado = linha.estado;
      if (corpo.estado && ['rascunho', 'pendente'].includes(corpo.estado)) estado = corpo.estado;
      const publico = corpo.publico !== undefined
        ? (corpo.publico === true || corpo.publico === 'true' || corpo.publico === '1' ? 1 : 0)
        : linha.publico;
      const revisao = linha.revisao + 1;
      db().prepare(`UPDATE conteudos SET titulo = ?, dados = ?, estado = ?, publico = ?, revisao = ?, atualizado_por = ?, atualizado_em = ? WHERE id = ?`)
        .run(titulo, JSON.stringify(dados), estado, publico, revisao, sessao.user.id, agora(), id);
      registrarAuditoria(sessao.user.id, 'conteudo_atualizado', id, { titulo, estado, publico, revisao }, ipDe(req));
      return json(res, 200, { ok: true, revisao });
    }
    if (metodo === 'DELETE') {
      const sessao = exigirPermissao(req, res, ['conteudos:escrever']);
      if (!sessao) return;
      const texto = await lerCorpo(req);
      const corpo = parseFormOuJson(texto, req.headers['content-type']);
      if (!verificarCsrf(req, sessao, corpo)) return json(res, 403, { erro: 'csrf invalido' });
      db().prepare("UPDATE conteudos SET estado = 'arquivado', atualizado_por = ?, atualizado_em = ? WHERE id = ?")
        .run(sessao.user.id, agora(), id);
      registrarAuditoria(sessao.user.id, 'conteudo_arquivado', id, null, ipDe(req));
      return json(res, 200, { ok: true });
    }
  }

  // --- Aprovação / publicação ---
  if (pathname.match(/^\/api\/conteudos\/[^/]+\/aprovar$/) && metodo === 'POST') {
    const sessao = exigirPermissao(req, res, ['conteudos:aprovar']);
    if (!sessao) return;
    const id = pathname.split('/')[3];
    const texto = await lerCorpo(req);
    const corpo = parseFormOuJson(texto, req.headers['content-type']);
    if (!verificarCsrf(req, sessao, corpo)) return json(res, 403, { erro: 'csrf invalido' });
    const linha = db().prepare('SELECT * FROM conteudos WHERE id = ?').get(id);
    if (!linha) return json(res, 404, { erro: 'nao encontrado' });
    db().prepare(`UPDATE conteudos SET estado = 'aprovado', aprovado_por = ?, aprovado_em = ? WHERE id = ?`)
      .run(sessao.user.id, agora(), id);
    registrarAuditoria(sessao.user.id, 'conteudo_aprovado', id, null, ipDe(req));
    // se público, enfileira
    if (linha.publico) {
      const atualizado = db().prepare('SELECT revisao FROM conteudos WHERE id = ?').get(id);
      enfileirarPublicacao(id, atualizado.revisao);
    }
    return json(res, 200, { ok: true });
  }

  if (pathname.match(/^\/api\/conteudos\/[^/]+\/publicar$/) && metodo === 'POST') {
    const sessao = exigirPermissao(req, res, ['conteudos:publicar']);
    if (!sessao) return;
    const id = pathname.split('/')[3];
    const texto = await lerCorpo(req);
    const corpo = parseFormOuJson(texto, req.headers['content-type']);
    if (!verificarCsrf(req, sessao, corpo)) return json(res, 403, { erro: 'csrf invalido' });
    const linha = db().prepare('SELECT * FROM conteudos WHERE id = ?').get(id);
    if (!linha) return json(res, 404, { erro: 'nao encontrado' });
    if (linha.estado !== 'aprovado') return json(res, 400, { erro: 'conteudo nao aprovado' });
    // marcar como publico se não for
    db().prepare('UPDATE conteudos SET publico = 1 WHERE id = ?').run(id);
    const atualizado = db().prepare('SELECT revisao FROM conteudos WHERE id = ?').get(id);
    enfileirarPublicacao(id, atualizado.revisao);
    registrarAuditoria(sessao.user.id, 'conteudo_publicado', id, null, ipDe(req));
    return json(res, 200, { ok: true });
  }

  // --- Fila de publicação / status ---
  if (pathname === '/api/fila' && metodo === 'GET') {
    const sessao = exigirPermissao(req, res, ['sincronizacao:gerir']);
    if (!sessao) return;
    const linhas = db().prepare('SELECT * FROM fila_publicacao ORDER BY criado_em DESC').all();
    return json(res, 200, { fila: linhas });
  }

  if (pathname === '/api/status' && metodo === 'GET') {
    const sessao = exigirSessao(req, res);
    if (!sessao) return;
    const pendentes = db().prepare("SELECT COUNT(*) AS n FROM fila_publicacao WHERE estado IN ('pendente','processando','falhou')").get().n;
    const sincronizados = db().prepare("SELECT COUNT(*) AS n FROM fila_publicacao WHERE estado = 'sincronizado'").get().n;
    const conteudos = db().prepare('SELECT COUNT(*) AS n FROM conteudos WHERE estado != \'arquivado\'').get().n;
    return json(res, 200, { pendentes, sincronizados, conteudos, online: true });
  }

  // --- Pedidos de oração (privados) ---
  if (pathname === '/api/pedidos-oracao' && metodo === 'GET') {
    const sessao = exigirPermissao(req, res, ['oracao:ler']);
    if (!sessao) return;
    const linhas = db().prepare('SELECT * FROM pedidos_oracao ORDER BY criado_em DESC').all();
    return json(res, 200, { pedidos: linhas });
  }

  if (pathname === '/api/pedidos-oracao' && metodo === 'POST') {
    const sessao = exigirPermissao(req, res, ['oracao:escrever']);
    if (!sessao) return;
    const texto = await lerCorpo(req);
    const corpo = parseFormOuJson(texto, req.headers['content-type']);
    if (!verificarCsrf(req, sessao, corpo)) return json(res, 403, { erro: 'csrf invalido' });
    const nome = String(corpo.nome || '').trim();
    const pedido = String(corpo.pedido || '').trim();
    if (!nome || !pedido) return json(res, 400, { erro: 'dados invalidos' });
    const id = uid();
    db().prepare('INSERT INTO pedidos_oracao (id, nome, pedido, contacto, criado_em) VALUES (?, ?, ?, ?, ?)')
      .run(id, nome, pedido, corpo.contacto || null, agora());
    registrarAuditoria(sessao.user.id, 'pedido_oracao_criado', id, null, ipDe(req));
    // NUNCA enfileirar — pedidos de oração são privados
    return json(res, 201, { id });
  }

  // --- Utilizadores ---
  if (pathname === '/api/utilizadores' && metodo === 'GET') {
    const sessao = exigirPermissao(req, res, ['utilizadores:gerir']);
    if (!sessao) return;
    const linhas = db().prepare('SELECT id, nome, email, role, ativo, criado_em FROM utilizadores ORDER BY criado_em').all();
    return json(res, 200, { utilizadores: linhas });
  }

  if (pathname === '/api/utilizadores' && metodo === 'POST') {
    const sessao = exigirPermissao(req, res, ['utilizadores:gerir']);
    if (!sessao) return;
    const texto = await lerCorpo(req);
    const corpo = parseFormOuJson(texto, req.headers['content-type']);
    if (!verificarCsrf(req, sessao, corpo)) return json(res, 403, { erro: 'csrf invalido' });
    const nome = String(corpo.nome || '').trim();
    const email = String(corpo.email || '').trim();
    const senha = String(corpo.password || '');
    const role = ['admin', 'editor', 'oracao'].includes(corpo.role) ? corpo.role : 'editor';
    if (!nome || !email || senha.length < 6) return json(res, 400, { erro: 'dados invalidos' });
    const id = uid();
    db().prepare('INSERT INTO utilizadores (id, nome, email, password_hash, role, criado_em) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, nome, email, auth.hashPassword(senha), role, agora());
    registrarAuditoria(sessao.user.id, 'utilizador_criado', id, { nome, email, role }, ipDe(req));
    return json(res, 201, { id });
  }

  // --- Auditoria ---
  if (pathname === '/api/auditoria' && metodo === 'GET') {
    const sessao = exigirPermissao(req, res, ['auditoria:ler']);
    if (!sessao) return;
    const linhas = db().prepare('SELECT * FROM auditoria ORDER BY criado_em DESC LIMIT 200').all();
    return json(res, 200, { auditoria: linhas });
  }

  // --- Sincronização manual ---
  if (pathname === '/api/sync/agora' && metodo === 'POST') {
    const sessao = exigirPermissao(req, res, ['sincronizacao:gerir']);
    if (!sessao) return;
    const texto = await lerCorpo(req);
    const corpo = parseFormOuJson(texto, req.headers['content-type']);
    if (!verificarCsrf(req, sessao, corpo)) return json(res, 403, { erro: 'csrf invalido' });
    const resultado = await executarSincronizacao();
    return json(res, 200, resultado);
  }

  return json(res, 404, { erro: 'rota nao encontrada' });
}

// --- Sincronização ---
const { executarSincronizacao } = require('./lib/sincronizacao');

function iniciarServidor() {
  auth.limparSessoes();
  const erros = validarConfigSync();
  if (erros.length) {
    console.warn('AVISO config sync:', erros.join(' | '));
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    // API
    if (url.pathname.startsWith('/api/')) {
      try { await rotaApi(req, res, url); }
      catch (e) { console.error(e); json(res, 500, { erro: 'erro interno' }); }
      return;
    }

    // Painel admin estático (apenas local) — servido de public-admin/
    if (url.pathname.startsWith('/admin')) {
      const ADMIN_ROOT = path.join(RAIZ, 'public-admin');
      let rel = url.pathname === '/admin' || url.pathname === '/admin/' ? '/index.html' : url.pathname.replace(/^\/admin/, '');
      const ficheiro = path.join(ADMIN_ROOT, rel);
      if (!ficheiro.startsWith(ADMIN_ROOT)) { res.writeHead(403); res.end(); return; }
      servirFicheiro(res, ficheiro, mime(ficheiro));
      return;
    }

    // Site público estático (raiz)
    let rel = url.pathname === '/' ? '/index.html' : url.pathname;
    const ficheiro = path.join(PUBLIC_DIR, rel);
    if (!ficheiro.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
    servirFicheiro(res, ficheiro, mime(ficheiro));
  });

  server.listen(config.adminPort, config.adminHost, () => {
    console.log(`IEBA servidor local em http://${config.adminHost}:${config.adminPort}/`);
    console.log(`Painel admin: http://${config.adminHost}:${config.adminPort}/admin/login.html`);
  });

  // sincronização periódica
  setInterval(async () => {
    try { await executarSincronizacao(); } catch (e) { console.error('sync erro:', e.message); }
  }, config.syncIntervaloMs);

  return server;
}

if (require.main === module) iniciarServidor();
module.exports = { iniciarServidor };
