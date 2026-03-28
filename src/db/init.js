// Inicializa o banco de dados com o schema
const fs = require('fs');
const path = require('path');
const { initDb, saveDb } = require('./connection');

async function init() {
  const db = await initDb();
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf-8');
  db.run(schema);
  saveDb();
  console.log('✅ Banco de dados inicializado com sucesso!');
}

// Se executado diretamente
if (require.main === module) {
  init().catch(console.error);
}

module.exports = { init };
