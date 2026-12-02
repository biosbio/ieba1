'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { config } = require('./config');

let instancia = null;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS utilizadores (
  id            TEXT PRIMARY KEY,
  nome          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','editor','oracao')),
  ativo         INTEGER NOT NULL DEFAULT 1,
  criado_em     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessoes (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES utilizadores(id),
  csrf       TEXT NOT NULL,
  criado_em  INTEGER NOT NULL,
  expira_em  INTEGER NOT NULL,
  ip         TEXT
);

CREATE TABLE IF NOT EXISTS conteudos (
  id               TEXT PRIMARY KEY,
  tipo             TEXT NOT NULL,
  titulo           TEXT NOT NULL,
  dados            TEXT NOT NULL,
  estado           TEXT NOT NULL DEFAULT 'rascunho'
                   CHECK (estado IN ('rascunho','pendente','aprovado','publicado','erro','arquivado')),
  publico          INTEGER NOT NULL DEFAULT 0,
  sync_estado      TEXT NOT NULL DEFAULT 'pendente'
                   CHECK (sync_estado IN ('pendente','processando','sincronizado','falhou','nao_aplicavel')),
  revisao          INTEGER NOT NULL DEFAULT 1,
  publicado_revisao INTEGER,
  ultimo_erro      TEXT,
  criado_por       TEXT,
  criado_em        TEXT NOT NULL,
  atualizado_por   TEXT,
  atualizado_em    TEXT NOT NULL,
  aprovado_por     TEXT,
  aprovado_em      TEXT
);

CREATE TABLE IF NOT EXISTS fila_publicacao (
  id               TEXT PRIMARY KEY,
  conteudo_id      TEXT NOT NULL,
  revisao          INTEGER NOT NULL,
  operacao         TEXT NOT NULL DEFAULT 'upsert' CHECK (operacao IN ('upsert','delete')),
  estado           TEXT NOT NULL DEFAULT 'pendente'
                   CHECK (estado IN ('pendente','processando','sincronizado','falhou')),
  tentativas       INTEGER NOT NULL DEFAULT 0,
  proxima_tentativa INTEGER NOT NULL DEFAULT 0,
  criado_em        TEXT NOT NULL,
  atualizado_em    TEXT NOT NULL,
  ultimo_erro      TEXT,
  UNIQUE (conteudo_id, revisao)
);

CREATE TABLE IF NOT EXISTS pedidos_oracao (
  id           TEXT PRIMARY KEY,
  nome         TEXT NOT NULL,
  pedido       TEXT NOT NULL,
  contacto     TEXT,
  estado       TEXT NOT NULL DEFAULT 'novo',
  criado_em    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auditoria (
  id         TEXT PRIMARY KEY,
  ator       TEXT,
  acao       TEXT NOT NULL,
  alvo       TEXT,
  detalhes   TEXT,
  ip         TEXT,
  criado_em  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS configuracoes (
  chave  TEXT PRIMARY KEY,
  valor  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conteudos_tipo ON conteudos(tipo);
CREATE INDEX IF NOT EXISTS idx_fila_estado ON fila_publicacao(estado, proxima_tentativa);
CREATE INDEX IF NOT EXISTS idx_auditoria_data ON auditoria(criado_em DESC);
`;

function db() {
  if (instancia) return instancia;
  fs.mkdirSync(config.dadosDir, { recursive: true });
  const ficheiro = path.join(config.dadosDir, 'ieba.sqlite');
  const conexao = new DatabaseSync(ficheiro);
  conexao.exec(SCHEMA);
  instancia = conexao;
  return instancia;
}

function agora() {
  return new Date().toISOString();
}

function uid() {
  return require('node:crypto').randomUUID();
}

function configuracao(chave, padrao = null) {
  const linha = db().prepare('SELECT valor FROM configuracoes WHERE chave = ?').get(chave);
  return linha ? linha.valor : padrao;
}

function definirConfiguracao(chave, valor) {
  db().prepare(`
    INSERT INTO configuracoes (chave, valor) VALUES (?, ?)
    ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor
  `).run(chave, String(valor));
}

module.exports = { db, agora, uid, configuracao, definirConfiguracao };
