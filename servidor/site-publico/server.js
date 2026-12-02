'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { config, verificarAssinatura } = require('../lib/config');
const { db, agora, uid } = require('../lib/db');

// O site público usa a sua própria base de dados (simulada) — apenas conteúdo público
const DATA_DIR = config.siteDir;
fs.mkdirSync(DATA_DIR, { recursive: true });
const SITE_DB_PATH = path.join(DATA_DIR, 'site-publico.sqlite');

const { DatabaseSync } = require('node:sqlite');
const siteDb = new DatabaseSync(SITE_DB_PATH);
siteDb.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS publico_conteudo (
    id TEXT PRIMARY KEY,
    tipo TEXT NOT NULL,
    titulo TEXT NOT NULL,
    dados TEXT NOT NULL,
    revisao INTEGER NOT NULL,
    atualizado_em TEXT NOT NULL,
    recebido_em TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sync_log (
    id TEXT PRIMARY KEY,
    nonce TEXT,
    timestamp_ms TEXT,
    idempotency TEXT,
    recebido_em TEXT NOT NULL,
    itens INTEGER NOT NULL,
    status TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_sync_idempotency ON sync_log(idempotency);
`);

const noncesVistos = new Map(); // replay protection in-memory (janela)

function json(res, status, obj) {
  const corpo = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(corpo) });
  res.end(corpo);
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let t = 0;
    req.on('data', (c) => { t += c.length; if (t > 10 * 1024 * 1024) { reject(new Error('grande')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function mime(f) {
  const ext = path.extname(f).toLowerCase();
  return { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  // Endpoint de ingestão (sincronização do servidor local)
  if (url.pathname === '/api/ingest' && req.method === 'POST') {
    const timestamp = req.headers['x-ieba-timestamp'];
    const nonce = req.headers['x-ieba-nonce'];
    const assinatura = req.headers['x-ieba-signature'];
    const idempotency = req.headers['x-ieba-idempotency'];
    const corpo = await lerCorpo(req);

    // replay protection
    const agoraMs = Date.now();
    const tsNum = Number(timestamp);
    if (!Number.isFinite(tsNum) || Math.abs(agoraMs - tsNum) > config.synkJanelasReplayMs) {
      return json(res, 401, { erro: 'timestamp fora da janela' });
    }
    if (noncesVistos.has(nonce)) {
      return json(res, 409, { erro: 'nonce repetido (replay)' });
    }

    if (!verificarAssinatura(timestamp, nonce, corpo, assinatura)) {
      return json(res, 401, { erro: 'assinatura invalida' });
    }

    // idempotência
    const existente = siteDb.prepare('SELECT id FROM sync_log WHERE idempotency = ?').get(idempotency);
    if (existente) {
      noncesVistos.set(nonce, agoraMs);
      return json(res, 200, { ok: true, duplicado: true });
    }

    let payload;
    try { payload = JSON.parse(corpo); } catch { return json(res, 400, { erro: 'json invalido' }); }
    const itens = Array.isArray(payload.itens) ? payload.itens : [];

    // validar campos permitidos
    const permitidos = new Set(['id', 'tipo', 'titulo', 'texto', 'data', 'hora', 'local', 'resumo', 'imagem', 'ministerio', 'campo', 'revisao', 'operacao']);
    for (const item of itens) {
      for (const k of Object.keys(item)) {
        if (!permitidos.has(k)) return json(res, 400, { erro: `campo nao permitido: ${k}` });
      }
      if (item.id && /oracao|pedido|audit|utilizador|config|senha|password/i.test(item.id + (item.tipo || ''))) {
        return json(res, 400, { erro: 'conteudo nao publicavel' });
      }
    }

    // aplicar (sem transaction — node:sqlite experimental não expõe .transaction)
    for (const item of itens) {
      if (item.operacao === 'delete') {
        siteDb.prepare('DELETE FROM publico_conteudo WHERE id = ?').run(item.id);
        continue;
      }
      const dados = {};
      for (const k of Object.keys(item)) if (k !== 'id' && k !== 'tipo' && k !== 'titulo' && k !== 'revisao' && k !== 'operacao') dados[k] = item[k];
      siteDb.prepare(`INSERT INTO publico_conteudo (id, tipo, titulo, dados, revisao, atualizado_em, recebido_em)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          tipo = excluded.tipo, titulo = excluded.titulo, dados = excluded.dados,
          revisao = excluded.revisao, atualizado_em = excluded.atualizado_em, recebido_em = excluded.recebido_em
        WHERE excluded.revisao >= publico_conteudo.revisao`)
        .run(item.id, item.tipo, item.titulo, JSON.stringify(dados), item.revisao || 1, item.atualizado_em || agora(), agora());
    }
    siteDb.prepare('INSERT INTO sync_log (id, nonce, timestamp_ms, idempotency, recebido_em, itens, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(uid(), nonce, timestamp, idempotency, agora(), itens.length, 'ok');

    noncesVistos.set(nonce, agoraMs);
    // limpar nonces antigos
    for (const [k, v] of noncesVistos) if (agoraMs - v > config.synkJanelasReplayMs) noncesVistos.delete(k);

    return json(res, 200, { ok: true, recebidos: itens.length });
  }

  // Listagem pública (para o site renderizar)
  if (url.pathname === '/api/publico' && req.method === 'GET') {
    const tipo = url.searchParams.get('tipo');
    let sql = 'SELECT * FROM publico_conteudo ORDER BY atualizado_em DESC';
    const params = [];
    if (tipo) { sql = 'SELECT * FROM publico_conteudo WHERE tipo = ? ORDER BY atualizado_em DESC'; params.push(tipo); }
    const linhas = siteDb.prepare(sql).all(...params).map((r) => ({ id: r.id, tipo: r.tipo, titulo: r.titulo, ...JSON.parse(r.dados), revisao: r.revisao }));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ conteudos: linhas }));
    return;
  }

  // Servir site estático
  const PUBLICO = path.join(__dirname, '..', 'public');
  let rel = url.pathname === '/' ? '/index.html' : url.pathname;
  const ficheiro = path.join(PUBLICO, rel);
  if (!ficheiro.startsWith(PUBLICO)) { res.writeHead(403); res.end(); return; }
  try {
    const dados = fs.readFileSync(ficheiro);
    res.writeHead(200, { 'Content-Type': mime(ficheiro), 'Content-Length': dados.length });
    res.end(dados);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
});

server.listen(config.sitePort, config.siteHost, () => {
  console.log(`IEBA site público (simulado) em http://${config.siteHost}:${config.sitePort}/`);
  console.log(`Ingestão: http://${config.siteHost}:${config.sitePort}/api/ingest`);
});
module.exports = server;
