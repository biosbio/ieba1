'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');

const raiz = path.join(__dirname, '..');

function iniciar(nome, script) {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', script], {
    cwd: raiz, stdio: 'inherit', env: process.env
  });
  p.on('exit', (code) => console.log(`[${nome}] terminou (code ${code})`));
  return p;
}

console.log('A iniciar servidor local e site público...');
iniciar('servidor', 'server.js');
iniciar('site', 'site-publico/server.js');
console.log('Servidor: http://127.0.0.1:8787/admin/login.html');
console.log('Site público: http://127.0.0.1:8080/');
console.log('Ctrl+C para parar.');
// manter vivo
process.on('SIGINT', () => process.exit(0));
setInterval(() => {}, 1 << 30);
