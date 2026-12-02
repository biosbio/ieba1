'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const RAIZ = path.join(__dirname, '..');

function carregarEnv() {
  const ficheiro = path.join(RAIZ, '.env.local');
  const resultado = {};
  if (!fs.existsSync(ficheiro)) return resultado;
  for (const linha of fs.readFileSync(ficheiro, 'utf8').split(/\r?\n/)) {
    const linhaLimpa = linha.trim();
    if (!linhaLimpa || linhaLimpa.startsWith('#')) continue;
    const indice = linhaLimpa.indexOf('=');
    if (indice === -1) continue;
    const chave = linhaLimpa.slice(0, indice).trim();
    let valor = linhaLimpa.slice(indice + 1).trim();
    if ((valor.startsWith('"') && valor.endsWith('"')) ||
        (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1);
    }
    resultado[chave] = valor;
  }
  return resultado;
}

const env = carregarEnv();

function inteiro(chave, padrao) {
  const valor = env[chave] ?? padrao;
  const numero = Number(valor);
  return Number.isInteger(numero) && numero > 0 ? numero : padrao;
}

function eLoopback(url) {
  try {
    const u = new URL(url);
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

const syncUrl = env.IEBA_SYNC_URL || 'http://127.0.0.1:8080/api/ingest';
const allowInsecure = env.IEBA_ALLOW_INSECURE_SYNC === 'true';

const config = {
  raiz: RAIZ,
  dadosDir: env.IEBA_DATA_DIR ? path.resolve(env.IEBA_DATA_DIR) : path.join(RAIZ, 'data'),
  siteDir: env.IEBA_SITE_DATA_DIR ? path.resolve(env.IEBA_SITE_DATA_DIR) : path.join(RAIZ, 'site-publico', 'data'),
  adminHost: env.IEBA_ADMIN_HOST || '0.0.0.0',
  adminPort: inteiro('IEBA_ADMIN_PORT', 8787),
  siteHost: env.IEBA_SITE_HOST || '127.0.0.1',
  sitePort: inteiro('IEBA_SITE_PORT', 8080),
  syncUrl,
  syncSecret: env.IEBA_SYNC_SECRET || '',
  sessionSecret: env.IEBA_SESSION_SECRET || '',
  syncIntervaloMs: inteiro('IEBA_SYNC_INTERVAL_MS', 10000),
  syncTimeoutMs: inteiro('IEBA_SYNC_TIMEOUT_MS', 5000),
  synkJanelasReplayMs: inteiro('IEBA_SYNC_JANELA_REPLAY_MS', 300000),
  allowInsecure,
  ambiente: env.IEBA_AMBIENTE || 'simulacao'
};

function validarConfigSync() {
  const erros = [];
  if (!config.syncSecret) erros.push('IEBA_SYNC_SECRET em falta (execute npm run init)');
  if (!config.sessionSecret) erros.push('IEBA_SESSION_SECRET em falta (execute npm run init)');
  const url = new URL(config.syncUrl);
  if (url.protocol !== 'https:') {
    if (!config.allowInsecure) {
      erros.push('A sincronização exige HTTPS. Para simulação local, defina IEBA_ALLOW_INSECURE_SYNC=true com um URL loopback.');
    }
    if (!eLoopback(config.syncUrl)) {
      erros.push('Sincronização HTTP só é permitida em loopback (simulação).');
    }
  }
  return erros;
}

function assinar(timestamp, nonce, corpo) {
  return crypto.createHmac('sha256', config.syncSecret)
    .update(`${timestamp}.${nonce}.${corpo}`)
    .digest('hex');
}

function verificarAssinatura(timestamp, nonce, corpo, assinatura) {
  const esperada = assinar(timestamp, nonce, corpo);
  const a = Buffer.from(esperada);
  const b = Buffer.from(String(assinatura || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { config, validarConfigSync, assinar, verificarAssinatura, RAIZ };
