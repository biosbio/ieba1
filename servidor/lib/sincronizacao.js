'use strict';

const http = require('node:http');
const https = require('node:https');
const { URL } = require('node:url');
const crypto = require('node:crypto');
const { config, assinar, verificarAssinatura } = require('./config');
const { db, agora, uid } = require('./db');

const CAMPOS_PUBLICOS = ['titulo', 'texto', 'data', 'hora', 'local', 'resumo', 'imagem', 'ministerio', 'campo'];

function projetar(conteudo) {
  let dados = {};
  try { dados = JSON.parse(conteudo.dados); } catch {}
  const p = { id: conteudo.id, tipo: conteudo.tipo, titulo: conteudo.titulo, revisao: conteudo.revisao };
  for (const c of CAMPOS_PUBLICOS) if (dados[c] !== undefined) p[c] = dados[c];
  return p;
}

function nonce() { return crypto.randomBytes(16).toString('hex'); }

async function enviarLote(itens) {
  const corpo = JSON.stringify({ itens, enviado_em: agora() });
  const timestamp = String(Date.now());
  const n = nonce();
  const assinatura = assinar(timestamp, n, corpo);
  const url = new URL(config.syncUrl);
  const cliente = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = cliente.request(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(corpo),
        'X-IEBA-Timestamp': timestamp,
        'X-IEBA-Nonce': n,
        'X-IEBA-Signature': assinatura,
        'X-IEBA-Idempotency': crypto.createHash('sha256').update(corpo).digest('hex')
      },
      timeout: config.syncTimeoutMs
    }, (res) => {
      let dados = '';
      res.on('data', (c) => dados += c);
      res.on('end', () => {
        let json = {};
        try { json = JSON.parse(dados); } catch {}
        resolve({ status: res.statusCode, body: json });
      });
    });
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', reject);
    req.write(corpo);
    req.end();
  });
}

async function executarSincronizacao() {
  const agoraMs = Date.now();
  // selecionar itens pendentes prontos
  const pendentes = db().prepare(`
    SELECT * FROM fila_publicacao
    WHERE estado IN ('pendente','falhou') AND proxima_tentativa <= ?
    ORDER BY criado_em ASC LIMIT 50
  `).all(agoraMs);

  if (pendentes.length === 0) {
    return { ok: true, enviados: 0, mensagem: 'nada pendente' };
  }

  // preparar projeções públicas
  const itens = [];
  const mapeamento = new Map();
  for (const p of pendentes) {
    const conteudo = db().prepare('SELECT * FROM conteudos WHERE id = ?').get(p.conteudo_id);
    if (!conteudo) {
      // conteúdo apagado — enviar delete
      itens.push({ id: p.conteudo_id, revisao: p.revisao, operacao: 'delete' });
      mapeamento.set(p.id, p);
      continue;
    }
    if (conteudo.estado !== 'aprovado' && conteudo.estado !== 'publicado') {
      // não publicável — saltar
      continue;
    }
    if (!conteudo.publico) continue;
    const projecao = projetar(conteudo);
    itens.push({ ...projecao, operacao: 'upsert' });
    mapeamento.set(p.id, p);
  }

  if (itens.length === 0) {
    return { ok: true, enviados: 0, mensagem: 'sem itens publicaveis' };
  }

  // marcar processando
  const idsFila = pendentes.map((p) => p.id);
  const placeholders = idsFila.map(() => '?').join(',');
  db().prepare(`UPDATE fila_publicacao SET estado = 'processando', atualizado_em = ? WHERE id IN (${placeholders})`)
    .run(agora(), ...idsFila);

  let resultado;
  try {
    resultado = await enviarLote(itens);
  } catch (e) {
    // falha de rede — reagendar
    const proxima = Date.now() + 30000;
    db().prepare(`UPDATE fila_publicacao SET estado = 'falhou', tentativas = tentativas + 1, proxima_tentativa = ?, ultimo_erro = ?, atualizado_em = ? WHERE id IN (${placeholders})`)
      .run(proxima, e.message, agora(), ...idsFila);
    return { ok: false, enviados: 0, erro: e.message };
  }

  if (resultado.status >= 200 && resultado.status < 300) {
    // sucesso
    db().prepare(`UPDATE fila_publicacao SET estado = 'sincronizado', atualizado_em = ? WHERE id IN (${placeholders})`)
      .run(agora(), ...idsFila);
    // atualizar conteúdos
    for (const item of itens) {
      db().prepare("UPDATE conteudos SET estado = 'publicado', sync_estado = 'sincronizado', publicado_revisao = ? WHERE id = ?")
        .run(item.revisao, item.id);
    }
    db().prepare(`INSERT INTO auditoria (id, ator, acao, alvo, detalhes, ip, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(uid(), 'sistema', 'sincronizacao_sucesso', null, JSON.stringify({ enviados: itens.length }), null, agora());
    return { ok: true, enviados: itens.length, status: resultado.status };
  }

  // erro HTTP — reagendar com backoff
  const proxima = Date.now() + 60000;
  db().prepare(`UPDATE fila_publicacao SET estado = 'falhou', tentativas = tentativas + 1, proxima_tentativa = ?, ultimo_erro = ?, atualizado_em = ? WHERE id IN (${placeholders})`)
    .run(proxima, `HTTP ${resultado.status}`, agora(), ...idsFila);
  db().prepare(`INSERT INTO auditoria (id, ator, acao, alvo, detalhes, ip, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(uid(), 'sistema', 'sincronizacao_falhou', null, JSON.stringify({ status: resultado.status }), null, agora());
  return { ok: false, enviados: 0, status: resultado.status, erro: resultado.body };
}

module.exports = { executarSincronizacao, projetar };
