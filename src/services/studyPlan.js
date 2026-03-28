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
 * Generates a personalized weekly study plan for a student
 * @param {number} alunoId - Student ID
 * @returns {Array} Array of daily plans: [{dia: 1-6, blocos: [{disciplina, tema, tempo_min, prioridade, tipo}]}]
 */
function generateWeeklyPlan(alunoId) {
  const db = getDb();

  // Get student's daily study hours
  const aluno = queryOne('SELECT horas_estudo_dia FROM alunos WHERE id = ?', [alunoId]);
  if (!aluno) {
    throw new Error(`Student ${alunoId} not found`);
  }

  const dailyHours = aluno.horas_estudo_dia || 2;
  const dailyMinutes = dailyHours * 60;

  // Get latest diagnostic
  const latestDiag = queryOne(`
    SELECT percentual, areas_criticas, areas_atencao, areas_fortes
    FROM diagnosticos
    WHERE aluno_id = ?
    ORDER BY data DESC
    LIMIT 1
  `, [alunoId]);

  // Categorize areas by performance
  let critical = [];
  let attention = [];
  let strong = [];

  if (latestDiag) {
    critical = latestDiag.areas_criticas ? JSON.parse(latestDiag.areas_criticas) : [];
    attention = latestDiag.areas_atencao ? JSON.parse(latestDiag.areas_atencao) : [];
    strong = latestDiag.areas_fortes ? JSON.parse(latestDiag.areas_fortes) : [];
  }

  // Get available blocks
  const blocos = queryAll('SELECT id, disciplina, tema, subtema, tipo, tempo_min FROM blocos ORDER BY disciplina, tema');

  if (!blocos || blocos.length === 0) {
    throw new Error('No study blocks available');
  }

  // Build study queue with priority
  const studyQueue = [];

  // Priority 2: Critical areas (< 50%)
  critical.forEach(area => {
    const relevantBlocos = blocos.filter(b => b.disciplina === area);
    relevantBlocos.forEach(bloco => {
      studyQueue.push({
        ...bloco,
        prioridade: 2,
        source: 'critical'
      });
    });
  });

  // Priority 1: Attention areas (50-70%)
  attention.forEach(area => {
    const relevantBlocos = blocos.filter(b => b.disciplina === area);
    relevantBlocos.forEach(bloco => {
      if (!studyQueue.find(sq => sq.id === bloco.id)) {
        studyQueue.push({
          ...bloco,
          prioridade: 1,
          source: 'attention'
        });
      }
    });
  });

  // Fill remaining with unused blocks (high-incidence topics)
  blocos.forEach(bloco => {
    if (!studyQueue.find(sq => sq.id === bloco.id)) {
      studyQueue.push({
        ...bloco,
        prioridade: 0,
        source: 'general'
      });
    }
  });

  // Mix types: ~60% Teoria, 20% Jurisprudência, 10% Lei Seca, 10% Questões
  const typeDistribution = {
    'Teoria': 0.60,
    'Jurisprudência': 0.20,
    'Lei Seca': 0.10,
    'Questões': 0.10
  };

  // Distribute across 6 days (Monday to Saturday)
  const weekPlan = [];
  let queueIndex = 0;
  let totalWeekMinutes = dailyMinutes * 6;

  for (let day = 1; day <= 6; day++) {
    const dayBlocos = [];
    let dayTime = 0;

    while (dayTime < dailyMinutes && queueIndex < studyQueue.length) {
      const bloco = studyQueue[queueIndex];
      const blocoTime = Math.min(bloco.tempo_min, dailyMinutes - dayTime);

      dayBlocos.push({
        blocoId: bloco.id,
        disciplina: bloco.disciplina,
        tema: bloco.tema,
        subtema: bloco.subtema,
        tipo: bloco.tipo,
        tempo_min: blocoTime,
        prioridade: bloco.prioridade
      });

      dayTime += blocoTime;

      // Move to next if current block is exhausted
      if (blocoTime === bloco.tempo_min) {
        queueIndex++;
      } else {
        // Adjust remaining time in queue for next day
        studyQueue[queueIndex].tempo_min -= blocoTime;
      }
    }

    weekPlan.push({
      dia: day,
      blocos: dayBlocos,
      tempoTotal: dayTime
    });
  }

  // Save to database
  const weekNumber = getWeekNumber();
  const now = new Date().toISOString();

  weekPlan.forEach(day => {
    day.blocos.forEach(bloco => {
      run(`
        INSERT OR REPLACE INTO plano_estudo
        (aluno_id, semana, dia_semana, bloco_id, disciplina, tema, tempo_min, prioridade, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendente')
      `, [alunoId, weekNumber, day.dia, bloco.blocoId, bloco.disciplina, bloco.tema, bloco.tempo_min, bloco.prioridade]);
    });
  });

  return weekPlan;
}

/**
 * Gets today's study blocks for a student
 * @param {number} alunoId - Student ID
 * @returns {Object} { blocos: [...], tempoTotal }
 */
function getTodayStudy(alunoId) {
  const db = getDb();

  // Get current day of week (1=Monday, 6=Saturday)
  const dayOfWeek = ((new Date().getDay() - 1) || 6); // Convert Sunday to 6
  const adjustedDay = dayOfWeek === 0 ? 6 : dayOfWeek;

  const weekNumber = getWeekNumber();

  // Look up plano_estudo for today
  let todayPlan = queryAll(`
    SELECT
      pe.bloco_id,
      pe.tempo_min,
      pe.status,
      pe.prioridade,
      pe.disciplina,
      pe.tema,
      b.subtema,
      b.tipo
    FROM plano_estudo pe
    LEFT JOIN blocos b ON pe.bloco_id = b.id
    WHERE pe.aluno_id = ?
    AND pe.semana = ?
    AND pe.dia_semana = ?
    ORDER BY pe.prioridade DESC, pe.bloco_id
  `, [alunoId, weekNumber, adjustedDay]);

  // If no plan exists, generate one
  if (!todayPlan || todayPlan.length === 0) {
    generateWeeklyPlan(alunoId);

    // Fetch again
    todayPlan = queryAll(`
      SELECT
        pe.bloco_id,
        pe.tempo_min,
        pe.status,
        pe.prioridade,
        pe.disciplina,
        pe.tema,
        b.subtema,
        b.tipo
      FROM plano_estudo pe
      LEFT JOIN blocos b ON pe.bloco_id = b.id
      WHERE pe.aluno_id = ?
      AND pe.semana = ?
      AND pe.dia_semana = ?
      ORDER BY pe.prioridade DESC, pe.bloco_id
    `, [alunoId, weekNumber, adjustedDay]);
  }

  const tempoTotal = todayPlan.reduce((sum, b) => sum + b.tempo_min, 0);

  return {
    blocos: todayPlan.map(b => ({
      blocoId: b.bloco_id,
      disciplina: b.disciplina,
      tema: b.tema,
      subtema: b.subtema,
      tipo: b.tipo,
      tempo_min: b.tempo_min,
      prioridade: b.prioridade,
      status: b.status
    })),
    tempoTotal,
    dia: adjustedDay,
    semana: weekNumber
  };
}

/**
 * Marks a study block as completed
 * @param {number} alunoId - Student ID
 * @param {number} blocoId - Block ID
 * @returns {Object} { sucesso: boolean, proximoBloco: Object|null, mensagem: string }
 */
function markBlockComplete(alunoId, blocoId) {
  const db = getDb();

  // Update status to completed
  const weekNumber = getWeekNumber();
  const dayOfWeek = ((new Date().getDay() - 1) || 6);
  const adjustedDay = dayOfWeek === 0 ? 6 : dayOfWeek;

  run(`
    UPDATE plano_estudo
    SET status = 'concluido'
    WHERE aluno_id = ? AND bloco_id = ? AND semana = ? AND dia_semana = ?
  `, [alunoId, blocoId, weekNumber, adjustedDay]);

  // Update daily progress
  const todayProgress = queryOne(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'concluido' THEN 1 ELSE 0 END) as completed
    FROM plano_estudo
    WHERE aluno_id = ? AND semana = ? AND dia_semana = ?
  `, [alunoId, weekNumber, adjustedDay]);

  // Get next pending block
  const proximoBloco = queryOne(`
    SELECT
      pe.bloco_id,
      pe.tempo_min,
      pe.prioridade,
      pe.disciplina,
      pe.tema,
      b.subtema,
      b.tipo
    FROM plano_estudo pe
    LEFT JOIN blocos b ON pe.bloco_id = b.id
    WHERE pe.aluno_id = ?
    AND pe.semana = ?
    AND pe.dia_semana = ?
    AND pe.status = 'pendente'
    ORDER BY pe.prioridade DESC, pe.bloco_id
    LIMIT 1
  `, [alunoId, weekNumber, adjustedDay]);

  const isAllComplete = todayProgress.completed === todayProgress.total;

  return {
    sucesso: true,
    proximoBloco: proximoBloco ? {
      blocoId: proximoBloco.bloco_id,
      disciplina: proximoBloco.disciplina,
      tema: proximoBloco.tema,
      subtema: proximoBloco.subtema,
      tipo: proximoBloco.tipo,
      tempo_min: proximoBloco.tempo_min,
      prioridade: proximoBloco.prioridade
    } : null,
    progresso: {
      completos: todayProgress.completed,
      total: todayProgress.total,
      percentual: Math.round((todayProgress.completed / todayProgress.total) * 100)
    },
    mensagem: isAllComplete
      ? 'Parabéns! Você completou todos os blocos de hoje!'
      : proximoBloco
        ? `Próximo bloco: ${proximoBloco.tema} (${proximoBloco.tempo_min} min)`
        : 'Seu plano de hoje está completo!'
  };
}

/**
 * Gets the current ISO week string (e.g., "2026-W13")
 * @returns {string} ISO week string
 */
function getWeekNumber() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const diff = now - start;
  const oneWeek = 1000 * 60 * 60 * 24 * 7;
  const weekNumber = Math.floor(diff / oneWeek) + 1;
  const week = String(weekNumber).padStart(2, '0');
  return `${now.getFullYear()}-W${week}`;
}

module.exports = {
  generateWeeklyPlan,
  getTodayStudy,
  markBlockComplete,
  getWeekNumber
};
