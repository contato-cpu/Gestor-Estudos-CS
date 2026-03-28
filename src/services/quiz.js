const { getDb, saveDb } = require('../db/connection');

// Helper: converts sql.js result row to object
function zipRow(columns, values) {
  const obj = {};
  columns.forEach((col, i) => { obj[col] = values[i]; });
  return obj;
}

// Helper: get all rows as objects
function queryAll(sql, params = []) {
  const db = getDb();
  const result = db.exec(sql, params);
  if (!result.length) return [];
  return result[0].values.map(v => zipRow(result[0].columns, v));
}

// Helper: get one row as object
function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

// Helper: run INSERT/UPDATE/DELETE
function run(sql, params = []) {
  const db = getDb();
  db.run(sql, params);
  saveDb();
}

/**
 * Starts a new quiz session
 * @param {string} alunoId - Student ID
 * @param {string} tipo - Quiz type: 'diagnostico', 'pos_bloco', or 'rapido'
 * @param {number} numQuestoes - Number of questions (can be overridden by tipo)
 * @returns {object} {sessaoId, questoes}
 */
function startQuiz(alunoId, tipo, numQuestoes) {
  const db = getDb();

  // Determine number of questions based on tipo
  let num = numQuestoes;
  if (tipo === 'diagnostico') {
    num = 10;
  } else if (tipo === 'pos_bloco') {
    num = 3;
  } else if (tipo === 'rapido') {
    num = 5;
  }

  // Generate unique session ID
  const sessaoId = `quiz_${alunoId}_${Date.now()}`;

  let questoes = [];

  if (tipo === 'diagnostico') {
    // Select questions from different disciplines, prioritizing high-weight ones
    questoes = _selectDiagnosticoQuestions(db, num);
  } else if (tipo === 'pos_bloco') {
    // Select questions from a specific discipline
    // This requires disciplina parameter - for now, select from most relevant
    questoes = _selectPosBlocoQuestions(db, num);
  } else if (tipo === 'rapido') {
    // Select 5 random questions
    questoes = _selectRandomQuestions(db, num);
  } else {
    // Default: random selection
    questoes = _selectRandomQuestions(db, num);
  }

  // Session tracking handled in memory by sessionManager
  // (sessoes_quiz table does not exist in schema)

  // Remove gabarito from returned questions
  const questoesFormatted = questoes.map(q => ({
    id: q.id,
    enunciado: q.enunciado,
    alt_a: q.alt_a,
    alt_b: q.alt_b,
    alt_c: q.alt_c,
    alt_d: q.alt_d,
    disciplina: q.disciplina,
    tema: q.tema
  }));

  return {
    sessaoId,
    questoes: questoesFormatted
  };
}

/**
 * Records an answer to a question
 * @param {string} alunoId - Student ID
 * @param {string} sessaoId - Session ID
 * @param {number} questaoId - Question ID
 * @param {string} resposta - Answer (A, B, C, or D)
 * @returns {object} {correta, explicacao, explicacaoErro, gabarito}
 */
function answerQuestion(alunoId, sessaoId, questaoId, resposta) {
  const db = getDb();

  // Get the correct answer from questoes table
  const questao = queryOne('SELECT gabarito, explicacao_correta FROM questoes WHERE id = ?', [questaoId]);

  if (!questao) {
    throw new Error(`Question ${questaoId} not found`);
  }

  const correta = questao.gabarito === resposta;

  // Get error explanation if answer is wrong
  let explicacaoErro = '';
  if (!correta) {
    // Get error pattern from questoes table
    const erroPattern = queryOne(`
      SELECT tipo_erro FROM questoes
      WHERE id = ?
      LIMIT 1
    `, [questaoId]);

    if (erroPattern && erroPattern.tipo_erro) {
      explicacaoErro = erroPattern.tipo_erro;
    }
  }

  // Insert response into respostas table
  run(`
    INSERT INTO respostas (aluno_id, questao_id, sessao_id, resposta, correta, tempo_resposta, data)
    VALUES (?, ?, ?, ?, ?, NULL, datetime('now'))
  `, [alunoId, questaoId, sessaoId, resposta, correta ? 1 : 0]);

  return {
    correta,
    explicacao: questao.explicacao_correta || '',
    explicacaoErro,
    gabarito: questao.gabarito
  };
}

/**
 * Gets the current progress of a quiz session
 * @param {string} sessaoId - Session ID
 * @returns {object} {respondidas, total, acertos, percentual}
 */
function getQuizProgress(sessaoId) {
  const db = getDb();

  // Get total questions in session
  const sessao = queryOne(`
    SELECT COUNT(*) as total FROM respostas WHERE sessao_id = ?
  `, [sessaoId]);

  // Get number of correct answers
  const acertos = queryOne(`
    SELECT COUNT(*) as acertos FROM respostas WHERE sessao_id = ? AND correta = 1
  `, [sessaoId]);

  const total = sessao.total;
  const respondidas = total;
  const percentual = total > 0 ? Math.round((acertos.acertos / total) * 100) : 0;

  return {
    respondidas,
    total,
    acertos: acertos.acertos,
    percentual
  };
}

/**
 * Finishes a quiz session and generates diagnostic
 * @param {string} alunoId - Student ID
 * @param {string} sessaoId - Session ID
 * @returns {object} Diagnostic object
 */
function finishQuiz(alunoId, sessaoId) {
  const db = getDb();

  // Import diagnostic generator
  const { generateDiagnostic } = require('./diagnostic');

  // Session state is managed in memory by sessionManager

  // Generate diagnostic
  const diagnostic = generateDiagnostic(alunoId, sessaoId);

  // Update progresso table for today
  const dataHoje = new Date().toISOString().split('T')[0];
  const progresso = queryOne(`
    SELECT id FROM progresso WHERE aluno_id = ? AND data = ?
  `, [alunoId, dataHoje]);

  if (progresso) {
    run(`
      UPDATE progresso
      SET questoes_respondidas = questoes_respondidas + ?,
          questoes_corretas = questoes_corretas + ?
      WHERE id = ?
    `, [diagnostic.total, diagnostic.acertos, progresso.id]);
  } else {
    run(`
      INSERT INTO progresso (aluno_id, data, questoes_respondidas, questoes_corretas)
      VALUES (?, ?, ?, ?)
    `, [alunoId, dataHoje, diagnostic.total, diagnostic.acertos]);
  }

  return diagnostic;
}

// ============ HELPER FUNCTIONS ============

/**
 * Selects questions for diagnostic quiz from different disciplines
 * @private
 */
function _selectDiagnosticoQuestions(db, num) {
  // Get disciplines ordered by weight (priority)
  const disciplinas = queryAll(`
    SELECT DISTINCT q.disciplina, COALESCE(d.peso_magistratura, 1.0) as peso
    FROM questoes q
    LEFT JOIN disciplinas d ON d.nome = q.disciplina
    WHERE q.ativa = 1
    ORDER BY peso DESC
  `);

  const questoes = [];
  const questoesIds = new Set();

  // Distribute questions across disciplines
  const questoesPorDisciplina = Math.ceil(num / disciplinas.length);

  for (const disc of disciplinas) {
    if (questoes.length >= num) break;

    const remaining = num - questoes.length;
    const toSelect = Math.min(questoesPorDisciplina, remaining);

    const selected = queryAll(`
      SELECT * FROM questoes
      WHERE disciplina = ?
      ORDER BY RANDOM()
      LIMIT ?
    `, [disc.disciplina, toSelect]);

    for (const q of selected) {
      if (questoes.length < num && !questoesIds.has(q.id)) {
        questoes.push(q);
        questoesIds.add(q.id);
      }
    }
  }

  return questoes;
}

/**
 * Selects questions for post-block quiz from a specific discipline
 * @private
 */
function _selectPosBlocoQuestions(db, num) {
  // This would typically receive a disciplina parameter
  // For now, select from the most common discipline
  const disciplina = queryOne(`
    SELECT disciplina FROM questoes
    GROUP BY disciplina
    ORDER BY COUNT(*) DESC
    LIMIT 1
  `);

  if (!disciplina) {
    return _selectRandomQuestions(db, num);
  }

  const questoes = queryAll(`
    SELECT * FROM questoes
    WHERE disciplina = ?
    ORDER BY RANDOM()
    LIMIT ?
  `, [disciplina.disciplina, num]);

  return questoes;
}

/**
 * Selects random questions
 * @private
 */
function _selectRandomQuestions(db, num) {
  const questoes = queryAll(`
    SELECT * FROM questoes
    ORDER BY RANDOM()
    LIMIT ?
  `, [num]);

  return questoes;
}

module.exports = {
  startQuiz,
  answerQuestion,
  getQuizProgress,
  finishQuiz
};
