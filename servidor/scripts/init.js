'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { config } = require('../lib/config');
const { db, agora, uid } = require('../lib/db');
const auth = require('../lib/auth');

const RAIZ = config.raiz;

// gerar segredos se não existirem
const envPath = path.join(RAIZ, '.env.local');
if (!fs.existsSync(envPath)) {
  const syncSecret = crypto.randomBytes(32).toString('hex');
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  const conteudo = [
    '# IEBA — configuração local do servidor (NÃO versionar)',
    `IEBA_SYNC_SECRET=${syncSecret}`,
    `IEBA_SESSION_SECRET=${sessionSecret}`,
    `IEBA_ADMIN_PORT=8787`,
    `IEBA_SITE_PORT=8080`,
    `IEBA_SYNC_URL=http://127.0.0.1:8080/api/ingest`,
    `IEBA_ALLOW_INSECURE_SYNC=true`,
    `IEBA_SYNC_INTERVAL_MS=10000`,
    `IEBA_AMBIENTE=simulacao`,
    ''
  ].join('\n');
  fs.writeFileSync(envPath, conteudo, 'utf8');
  console.log('Criado .env.local com segredos gerados.');
}

// criar admin inicial se não existir
const adminExistente = db().prepare("SELECT id FROM utilizadores WHERE role = 'admin'").get();
if (!adminExistente) {
  const email = process.env.IEBA_ADMIN_EMAIL || 'admin@ieba.local';
  const senha = process.env.IEBA_ADMIN_PASSWORD || 'admin123';
  const id = uid();
  db().prepare('INSERT INTO utilizadores (id, nome, email, password_hash, role, criado_em) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, 'Administrador IEBA', email, auth.hashPassword(senha), 'admin', agora());
  console.log(`Admin criado: ${email} / ${senha}`);
  console.log('ALTERE A PALAVRA-PASSE APÓS O PRIMEIRO ACESSO.');
} else {
  console.log('Admin já existe, nada a criar.');
}

// criar utilizador de oração de exemplo
const oracaoExistente = db().prepare("SELECT id FROM utilizadores WHERE role = 'oracao'").get();
if (!oracaoExistente) {
  const id = uid();
  db().prepare('INSERT INTO utilizadores (id, nome, email, password_hash, role, criado_em) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, 'Ministério de Oração', 'oracao@ieba.local', auth.hashPassword('oracao123'), 'oracao', agora());
  console.log('Utilizador oração criado: oracao@ieba.local / oracao123');
}

console.log('Inicialização concluída.');
console.log('Execute: npm run servidor  (e noutra janela: npm run site)');
