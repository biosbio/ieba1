# IEBA — Servidor Local e Publicação do Site

Implementação da decisão arquitetural **IEBA — Arquitetura do Servidor Local e Publicação do Site**.

## Modelo (local-first, publicação unidirecional)

- **Servidor local** (computador da igreja): base de dados SQLite local, aplicação administrativa, autenticação com roles, fila de publicação e serviço de sincronização que inicia ligações de saída (HTTPS/TLS em produção; HTTP loopback apenas na simulação).
- **Site público** (alojamento online associado ao domínio): recebe apenas conteúdos públicos aprovados, nunca acede à base de dados local, não tem painel administrativo.
- **Rede privada**: o painel admin só é acessível na rede LAN do servidor (ex. `http://ieba-servidor.local:8787/admin/login.html`). Não há port forwarding nem exposição à internet.

## O que instalar no computador (simulando o servidor da igreja)

Apenas o **Node.js** (v24.5.0 ou superior). Não é necessário `npm install` — o servidor usa apenas módulos built-in do Node.js (`node:sqlite`, `node:crypto`, `node:http`, `node:fs`, `node:path`, `node:url`).

Verificar:
```powershell
node --version   # deve ser >= 24.5.0
```

Opcional para produção no servidor da igreja:
- **Caddy** ou **nginx** (reverse proxy com TLS/HTTPS para o endpoint de sincronização).
- **systemd** (Linux) ou **NSSM** (Windows) para manter o servidor a correr como serviço.
- Certificado TLS (Let's Encrypt) para o endpoint HTTPS do alojamento público.

## Estrutura da simulação

```
servidor/
  server.js              # Servidor HTTP local: API REST + painel admin estático (apenas LAN)
  lib/config.js          # Carrega .env.local, valida sync, assinatura HMAC
  lib/db.js              # Base de dados SQLite local (utilizadores, conteúdos, fila, auditoria, pedidos de oração)
  lib/auth.js            # Hash scrypt, sessões (cookie httpOnly), CSRF, permissões por role
  lib/sincronizacao.js   # Serviço de sync unidirecional (outbound, HMAC, idempotência, backoff)
  public-admin/index.html# Painel administrativo (acessível apenas na rede local)
  site-publico/server.js # Alojamento público SIMULADO: endpoint /api/ingest + site estático
  site-publico/public/index.html  # Site público renderizado a partir dos conteúdos sincronizados
  scripts/init.js        # Cria .env.local, base de dados e utilizador admin inicial
  scripts/dev.js         # Inicia servidor local + site público juntos
  test/aceitacao.js      # Testes de aceitação (end-to-end)
  data/                  # Base de dados SQLite local (não versionar)
  .env.local             # Segredos locais (não versionar)
```

## Como executar a simulação local

1. Inicializar (cria base de dados, segredos e utilizador admin):
   ```powershell
   cd servidor
   npm run init
   ```
   Utilizador admin criado: `admin@ieba.local` / `admin123` (alterar após primeiro acesso).

2. Iniciar servidor local e site público (duas janelas, ou `npm run tudo`):
   ```powershell
   npm run servidor   # http://127.0.0.1:8787  (painel: /admin/login.html)
   npm run site       # http://127.0.0.1:8080  (site público simulado)
   ```

   Ou ambos juntos:
   ```powershell
   npm run tudo
   ```

3. Acessar o painel admin pelo navegador:
   ```
   http://127.0.0.1:8787/admin/login.html
   ```
   Na rede da igreja, substitua `127.0.0.1` pelo IP local do servidor (ex. `http://ieba-servidor.local:8787/admin`).

## Regras de rede e segurança (obrigatórias)

1. Não expor a base de dados local à internet.
2. Não abrir portas do roteador para o servidor administrativo.
3. Não configurar port forwarding para o painel nem para a base de dados.
4. Não publicar o painel administrativo no domínio público.
5. O site público nunca consulta diretamente a base de dados local.
6. O site público nunca envia comandos/alterações ao servidor local.
7. A sincronização é sempre iniciada pelo servidor local (ligação de saída).
8. Na produção, a sincronização deve usar HTTPS/TLS. Na simulação local usa HTTP loopback (`IEBA_ALLOW_INSECURE_SYNC=true`).
9. Credenciais de sincronização guardadas apenas no servidor local (`.env.local`, permissões restritas).
10. O mecanismo de sync aceita apenas conteúdos e operações autorizados (whitelist de campos).
11. Conteúdos validados antes da publicação.
12. Registo de publicação, falhas e tentativas de sincronização (tabela `auditoria` e `sync_log`).
13. Sync seguro contra repetição (nonce + timestamp + idempotency) — não cria publicações duplicadas.
14. Rede administrativa separada da rede de visitantes (configurar no roteador da igreja).
15. Acesso administrativo exige autenticação individual e permissões por função (admin / editor / oração).

## Como publicar para o domínio real (site público)

O domínio contratado aponta para o alojamento público (GitHub Pages, Netlify, Vercel, etc.), **não** para o IP do servidor da igreja.

O servidor local envia conteúdos para o alojamento público através do endpoint de ingestão (`POST /api/ingest`) com autenticação HMAC. O alojamento público renderiza o site estático a partir desses conteúdos. O servidor local **não** é acessível a partir da internet.

## Testes de aceitação

Executar com ambos os servidores em execução:
```powershell
npm run teste
```

O que verifica:
- Login no painel admin (rede local)
- Criação, aprovação e publicação de conteúdo
- Sincronização automática para o site público
- Site público recebe apenas campos públicos (whitelist)
- Pedidos de oração NÃO aparecem no site público (dados privados)
- Idempotência (não cria duplicados)
- Painel admin não acessível no site público
- Funciona sem internet: conteúdos ficam na fila e sincronizam quando a ligação voltar

## Modelo de dados e estados

- Conteúdo: `rascunho` → `pendente` → `aprovado` → `publicado` (ou `erro`)
- Sincronização: `pendente` → `processando` → `sincronizado` / `falhou`
- Apenas conteúdos `aprovado` + `publico=1` entram na fila de publicação.
- Pedidos de oração são privados (Ministério de Oração / admin geral) e nunca são sincronizados.
