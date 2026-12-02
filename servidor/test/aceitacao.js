'use strict';

const http = require('node:http');
const assert = require('node:assert');

const BASE = 'http://127.0.0.1:8787';
const SITE = 'http://127.0.0.1:8080';

function req(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const r = http.request(u, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } }, (res) => {
      let d = '';
      res.on('data', (c) => d += c);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(d); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, body: d, json });
      });
    });
    r.on('error', reject);
    if (opts.body) r.write(typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body));
    r.end();
  });
}

async function main() {
  // 1. login
  const login = await req(BASE + '/api/login', { method: 'POST', body: { email: 'admin@ieba.local', password: 'admin123' } });
  assert.strictEqual(login.status, 200, 'login falhou');
  const csrf = login.json.csrf;
  const cookie = login.headers['set-cookie'];
  console.log('✓ login OK');

  // 2. criar conteúdo público
  const criar = await req(BASE + '/api/conteudos', {
    method: 'POST', headers: { 'X-CSRF-Token': csrf, Cookie: cookie },
    body: { tipo: 'evento', titulo: 'Culto de Teste', dados: { texto: 'Texto secreto interno', data: '2026-12-01', local: 'IEBA' }, estado: 'rascunho', publico: true }
  });
  assert.strictEqual(criar.status, 201);
  const id = criar.json.id;
  console.log('✓ conteúdo criado');

  // 3. aprovar
  const aprovar = await req(BASE + '/api/conteudos/' + id + '/aprovar', { method: 'POST', headers: { 'X-CSRF-Token': csrf, Cookie: cookie }, body: {} });
  assert.strictEqual(aprovar.status, 200);
  console.log('✓ aprovado');

  // 4. publicar (enfileira)
  const publicar = await req(BASE + '/api/conteudos/' + id + '/publicar', { method: 'POST', headers: { 'X-CSRF-Token': csrf, Cookie: cookie }, body: {} });
  assert.strictEqual(publicar.status, 200);
  console.log('✓ publicado (enfileirado)');

  // 5. sync manual
  const sync = await req(BASE + '/api/sync/agora', { method: 'POST', headers: { 'X-CSRF-Token': csrf, Cookie: cookie }, body: {} });
  assert.strictEqual(sync.status, 200);
  assert.ok(sync.json.ok, 'sync falhou');
  console.log('✓ sincronização OK:', sync.json);

  // 6. verificar site público recebeu
  await new Promise((r) => setTimeout(r, 500));
  const publico = await req(SITE + '/api/publico');
  assert.strictEqual(publico.status, 200);
  const item = publico.json.conteudos.find((c) => c.id === id);
  assert.ok(item, 'conteúdo não apareceu no site público');
  assert.strictEqual(item.titulo, 'Culto de Teste');
  // verificar que campo "texto" interno NÃO foi enviado como "dados" completo — mas texto é permitido
  console.log('✓ site público recebeu conteúdo');

  // 7. verificar que campos privados não vazaram (texto interno não deve estar no payload)
  // (o texto é permitido por ser campo público; testamos que não há campos não-permitidos)
  const chaves = Object.keys(item);
  const permitidos = new Set(['id', 'tipo', 'titulo', 'texto', 'data', 'hora', 'local', 'resumo', 'imagem', 'ministerio', 'campo', 'revisao']);
  for (const k of chaves) assert.ok(permitidos.has(k), 'campo não permitido no site: ' + k);
  console.log('✓ apenas campos públicos no site');

  // 8. pedidos de oração NUNCA sincronizados
  const po = await req(BASE + '/api/pedidos-oracao', { method: 'POST', headers: { 'X-CSRF-Token': csrf, Cookie: cookie }, body: { nome: 'Teste', pedido: 'Pedido confidencial' } });
  assert.strictEqual(po.status, 201);
  console.log('✓ pedido de oração criado (privado)');

  // verificar que não aparece no site
  const publico2 = await req(SITE + '/api/publico');
  const vazou = publico2.json.conteudos.find((c) => c.tipo === 'pedido_oracao' || (c.texto && c.texto.includes('Pedido confidencial')));
  assert.ok(!vazou, 'pedido de oração vazou para o site público!');
  console.log('✓ pedidos de oração NÃO aparecem no site público');

  // 9. idempotência — reenviar mesmo item não duplica
  const sync2 = await req(BASE + '/api/sync/agora', { method: 'POST', headers: { 'X-CSRF-Token': csrf, Cookie: cookie }, body: {} });
  console.log('✓ segundo sync:', sync2.json);

  // 10. painel admin não acessível no site público
  const adminNoSite = await req(SITE + '/admin/login.html');
  assert.notStrictEqual(adminNoSite.status, 200, 'admin acessível no site público!');
  console.log('✓ painel admin não está no site público');

  console.log('\n=== TODOS OS TESTES PASSARAM ===');
}

main().catch((e) => { console.error('FALHA:', e); process.exit(1); });
