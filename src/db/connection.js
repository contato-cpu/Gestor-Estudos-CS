// Conexão com banco de dados SQLite via sql.js
// sql.js é SQLite compilado para WebAssembly — funciona em qualquer ambiente sem build nativo
const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../../data/gestor_estudos.db');

let db = null;
let dbReady = null;

// Inicializa o banco (chamado uma vez)
async function initDb() {
  if (db) return db;
  const SQL = await initSqlJs();
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }
  db.run('PRAGMA foreign_keys = ON');
  return db;
}

// Retorna o db (síncrono após init)
function getDb() {
  if (!db) throw new Error('DB não inicializado. Chame await initDb() primeiro.');
  return db;
}

// Salva o banco no disco
function saveDb() {
  if (!db) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

// Garante que o DB está pronto (para usar em requires)
function getDbReady() {
  if (!dbReady) {
    dbReady = initDb();
  }
  return dbReady;
}

module.exports = { initDb, getDb, saveDb, getDbReady };
