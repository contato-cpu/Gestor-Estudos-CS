#!/usr/bin/env node

/**
 * ╔═══════════════════════════════════════════════════════════════════╗
 * ║  IMPORTADOR DE QUESTÕES E BLOCOS - GESTOR DE ESTUDOS CS          ║
 * ║  Lê arquivo Excel (Base_Assistente_Estudos_CS.xlsx) e importa    ║
 * ║  dados para banco SQLite (sql.js)                                ║
 * ╚═══════════════════════════════════════════════════════════════════╝
 *
 * Dependência necessária no package.json:
 * - xlsx (SheetJS) para ler arquivos Excel
 *
 * Uso:
 *   node src/db/import.js /caminho/para/arquivo.xlsx
 *   node src/db/import.js  (usa path padrão: ../../Base_Assistente_Estudos_CS.xlsx)
 */

const XLSX = require('xlsx');
const path = require('path');
const fs = require('fs');
const { initDb, getDb, saveDb } = require('./connection');

// ═════════════════════════════════════════════════════════════════════════
// CONFIGURAÇÕES
// ═════════════════════════════════════════════════════════════════════════

// Path padrão do arquivo Excel (relativo ao diretório do script)
const DEFAULT_EXCEL_PATH = path.join(__dirname, '../../Base_Assistente_Estudos_CS.xlsx');

// Nomes das abas do Excel
const TAB_QUESTIONS = 'Banco de Questões';
const TAB_BLOCKS = 'Mapa de Blocos';

// ═════════════════════════════════════════════════════════════════════════
// FUNÇÕES UTILITÁRIAS
// ═════════════════════════════════════════════════════════════════════════

/**
 * Converte valores Sim/Não para 1/0
 */
function convertSimNao(value) {
  if (value === 'Sim' || value === true || value === 1) return 1;
  if (value === 'Não' || value === false || value === 0) return 0;
  return value ? 1 : 0;
}

/**
 * Limpa e normaliza strings
 */
function cleanString(value) {
  if (!value) return null;
  return String(value).trim();
}

/**
 * Valida se campos obrigatórios estão preenchidos
 */
function hasRequiredFields(row, fields) {
  return fields.every(field => {
    const value = row[field];
    return value !== null && value !== undefined && value !== '';
  });
}

// ═════════════════════════════════════════════════════════════════════════
// IMPORTAÇÃO DE QUESTÕES
// ═════════════════════════════════════════════════════════════════════════

function importQuestions(db, data) {
  let imported = 0;
  let skipped = 0;

  // SQL para inserir/atualizar (UPSERT)
  const insertSQL = `
    INSERT OR REPLACE INTO questoes (
      disciplina, tema, subtema, enunciado, alt_a, alt_b, alt_c, alt_d,
      gabarito, explicacao_correta, explicacao_erro, tipo_erro,
      referencia, nivel, ativa
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const stmt = db.prepare(insertSQL);

  for (const row of data) {
    // Valida campos obrigatórios
    if (!hasRequiredFields(row, ['Enunciado'])) {
      skipped++;
      continue;
    }

    try {
      // Extrai e normaliza dados
      const disciplina = cleanString(row['Disciplina']);
      const tema = cleanString(row['Tema']);
      const subtema = cleanString(row['Subtema']);
      const enunciado = cleanString(row['Enunciado']);
      const altA = cleanString(row['Alternativa A']);
      const altB = cleanString(row['Alternativa B']);
      const altC = cleanString(row['Alternativa C']);
      const altD = cleanString(row['Alternativa D']);
      const gabarito = cleanString(row['Gabarito']);
      const explicacaoCorreta = cleanString(row['Explicação Correta']);
      const explicacaoErro = cleanString(row['Explicação do Erro']);
      const tipoErro = cleanString(row['Tipo de Erro']);
      const referencia = cleanString(row['Referência Caderno']);
      const nivel = cleanString(row['Nível']) || 'Intermediário';
      const ativa = convertSimNao(row['Ativa']);

      // Executa statement com parâmetros
      stmt.bind([
        disciplina, tema, subtema, enunciado, altA, altB, altC, altD,
        gabarito, explicacaoCorreta, explicacaoErro, tipoErro,
        referencia, nivel, ativa
      ]);
      stmt.step();
      stmt.reset();

      imported++;
    } catch (err) {
      console.error(`  ⚠️  Erro ao importar questão:`, err.message);
      skipped++;
    }
  }

  stmt.free();
  return { imported, skipped };
}

// ═════════════════════════════════════════════════════════════════════════
// IMPORTAÇÃO DE BLOCOS
// ═════════════════════════════════════════════════════════════════════════

function importBlocks(db, data) {
  let imported = 0;
  let skipped = 0;

  // SQL para inserir/atualizar (UPSERT)
  const insertSQL = `
    INSERT OR REPLACE INTO blocos (
      id_bloco, disciplina, caderno, tema, subtema, tipo, nivel,
      incidencia, tempo_min, pagina_est, resumo, palavras_chave
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const stmt = db.prepare(insertSQL);

  for (const row of data) {
    // Valida campos obrigatórios
    if (!hasRequiredFields(row, ['Tema'])) {
      skipped++;
      continue;
    }

    try {
      // Extrai e normaliza dados
      const idBloco = cleanString(row['ID Bloco']);
      const disciplina = cleanString(row['Disciplina']);
      const caderno = cleanString(row['Caderno']);
      const tema = cleanString(row['Tema']);
      const subtema = cleanString(row['Subtema']);
      const tipo = cleanString(row['Tipo']) || 'Teoria';
      const nivel = cleanString(row['Nível']) || 'Intermediário';
      const incidencia = cleanString(row['Incidência']) || 'Média';
      const tempoMin = parseInt(row['Tempo Est. (min)']) || 30;
      const paginaEst = parseInt(row['Página Est.']) || null;
      const resumo = cleanString(row['Resumo do Conteúdo']);
      const palavrasChave = cleanString(row['Palavras-chave']);

      // Executa statement com parâmetros
      stmt.bind([
        idBloco, disciplina, caderno, tema, subtema, tipo, nivel,
        incidencia, tempoMin, paginaEst, resumo, palavrasChave
      ]);
      stmt.step();
      stmt.reset();

      imported++;
    } catch (err) {
      console.error(`  ⚠️  Erro ao importar bloco:`, err.message);
      skipped++;
    }
  }

  stmt.free();
  return { imported, skipped };
}

// ═════════════════════════════════════════════════════════════════════════
// FUNÇÃO PRINCIPAL
// ═════════════════════════════════════════════════════════════════════════

async function main() {
  try {
    // Determina o path do arquivo Excel
    const excelPath = process.argv[2] || DEFAULT_EXCEL_PATH;

    // Valida se arquivo existe
    if (!fs.existsSync(excelPath)) {
      console.error(`❌ Arquivo não encontrado: ${excelPath}`);
      console.error(`\n💡 Uso:`);
      console.error(`   node src/db/import.js /caminho/arquivo.xlsx`);
      console.error(`   node src/db/import.js  (usa path padrão)`);
      process.exit(1);
    }

    console.log('\n╔════════════════════════════════════════════════════════╗');
    console.log('║  IMPORTADOR DE DADOS - GESTOR DE ESTUDOS CS           ║');
    console.log('╚════════════════════════════════════════════════════════╝\n');

    console.log(`📂 Lendo arquivo: ${excelPath}`);

    // Lê o arquivo Excel
    const workbook = XLSX.readFile(excelPath);

    // Inicializa o banco de dados
    console.log('🔄 Inicializando banco de dados...');
    await initDb();
    const db = getDb();

    // ─────────────────────────────────────────────────────────────────
    // IMPORTA QUESTÕES
    // ─────────────────────────────────────────────────────────────────
    if (workbook.SheetNames.includes(TAB_QUESTIONS)) {
      console.log(`\n📚 Importando questões da aba "${TAB_QUESTIONS}"...`);

      const sheet = workbook.Sheets[TAB_QUESTIONS];
      const questionsData = XLSX.utils.sheet_to_json(sheet);

      console.log(`   Encontradas ${questionsData.length} linhas`);

      const resultsQuestions = importQuestions(db, questionsData);

      console.log(`   ✅ Questões importadas: ${resultsQuestions.imported}`);
      if (resultsQuestions.skipped > 0) {
        console.log(`   ⏭️  Questões puladas: ${resultsQuestions.skipped}`);
      }
    } else {
      console.log(`\n⚠️  Aba "${TAB_QUESTIONS}" não encontrada no arquivo`);
    }

    // ─────────────────────────────────────────────────────────────────
    // IMPORTA BLOCOS
    // ─────────────────────────────────────────────────────────────────
    if (workbook.SheetNames.includes(TAB_BLOCKS)) {
      console.log(`\n📦 Importando blocos da aba "${TAB_BLOCKS}"...`);

      const sheet = workbook.Sheets[TAB_BLOCKS];
      const blocksData = XLSX.utils.sheet_to_json(sheet);

      console.log(`   Encontradas ${blocksData.length} linhas`);

      const resultsBlocks = importBlocks(db, blocksData);

      console.log(`   ✅ Blocos importados: ${resultsBlocks.imported}`);
      if (resultsBlocks.skipped > 0) {
        console.log(`   ⏭️  Blocos pulados: ${resultsBlocks.skipped}`);
      }
    } else {
      console.log(`\n⚠️  Aba "${TAB_BLOCKS}" não encontrada no arquivo`);
    }

    // ─────────────────────────────────────────────────────────────────
    // SALVA O BANCO
    // ─────────────────────────────────────────────────────────────────
    console.log('\n💾 Salvando banco de dados...');
    saveDb();

    console.log('\n✨ Importação concluída com sucesso!\n');

  } catch (error) {
    console.error('\n❌ Erro durante importação:', error.message);
    if (error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  }
}

// Executa se chamado diretamente
if (require.main === module) {
  main();
}

module.exports = { importQuestions, importBlocks, main };
