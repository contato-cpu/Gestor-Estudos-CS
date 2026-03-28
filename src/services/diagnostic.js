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
 * Generates diagnostic analysis from a quiz session
 * @param {string} alunoId - Student ID
 * @param {string} sessaoId - Session ID
 * @returns {object} Diagnostic object with analysis
 */
function generateDiagnostic(alunoId, sessaoId) {
  const db = getDb();

  // Get all responses for this session with question details
  const respostas = queryAll(`
    SELECT r.questao_id, r.resposta, r.correta, q.disciplina, q.tema, q.gabarito
    FROM respostas r
    JOIN questoes q ON r.questao_id = q.id
    WHERE r.sessao_id = ? AND r.aluno_id = ?
  `, [sessaoId, alunoId]);

  if (respostas.length === 0) {
    return {
      total: 0,
      acertos: 0,
      percentual: 0,
      porDisciplina: {},
      criticas: [],
      atencao: [],
      fortes: [],
      padroesErro: [],
      recomendacoes: []
    };
  }

  // Calculate total and correct answers
  const total = respostas.length;
  const acertos = respostas.filter(r => r.correta === 1).length;
  const percentual = Math.round((acertos / total) * 100);

  // Group by discipline
  const porDisciplina = {};
  respostas.forEach(r => {
    if (!porDisciplina[r.disciplina]) {
      porDisciplina[r.disciplina] = {
        total: 0,
        acertos: 0,
        pct: 0,
        erros: []
      };
    }
    porDisciplina[r.disciplina].total++;
    if (r.correta === 1) {
      porDisciplina[r.disciplina].acertos++;
    } else {
      porDisciplina[r.disciplina].erros.push({
        tema: r.tema,
        resposta: r.resposta,
        gabarito: r.gabarito
      });
    }
  });

  // Calculate percentages and classify each discipline
  Object.keys(porDisciplina).forEach(disc => {
    const pct = Math.round((porDisciplina[disc].acertos / porDisciplina[disc].total) * 100);
    porDisciplina[disc].pct = pct;
  });

  // Classify disciplines
  const criticas = [];
  const atencao = [];
  const fortes = [];

  Object.keys(porDisciplina).forEach(disc => {
    const pct = porDisciplina[disc].pct;
    if (pct < 50) {
      criticas.push(disc);
    } else if (pct >= 50 && pct <= 70) {
      atencao.push(disc);
    } else if (pct > 70) {
      fortes.push(disc);
    }
  });

  // Identify error patterns
  const padroesErro = _identifyErrorPatterns(db, respostas);

  // Generate recommendations
  const recomendacoes = _generateRecommendations(porDisciplina, criticas, atencao, padroesErro);

  // Save diagnostic to diagnosticos table
  const areasJson = JSON.stringify({
    porDisciplina: Object.keys(porDisciplina).reduce((acc, disc) => {
      acc[disc] = {
        total: porDisciplina[disc].total,
        acertos: porDisciplina[disc].acertos,
        pct: porDisciplina[disc].pct
      };
      return acc;
    }, {})
  });

  const padroesJson = JSON.stringify(padroesErro);
  const criticasJson = JSON.stringify(criticas);
  const atencaoJson = JSON.stringify(atencao);
  const fortesJson = JSON.stringify(fortes);

  run(`
    INSERT INTO diagnosticos (aluno_id, sessao_id, tipo, total_questoes, total_acertos, percentual, areas_criticas, areas_atencao, areas_fortes, padroes_erro, data)
    VALUES (?, ?, 'quiz', ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `, [alunoId, sessaoId, total, acertos, percentual, criticasJson, atencaoJson, fortesJson, padroesJson]);

  return {
    total,
    acertos,
    percentual,
    porDisciplina: Object.keys(porDisciplina).reduce((acc, disc) => {
      acc[disc] = {
        total: porDisciplina[disc].total,
        acertos: porDisciplina[disc].acertos,
        pct: porDisciplina[disc].pct
      };
      return acc;
    }, {}),
    criticas,
    atencao,
    fortes,
    padroesErro,
    recomendacoes
  };
}

/**
 * Gets all diagnostics for a student
 * @param {string} alunoId - Student ID
 * @returns {array} Array of diagnostic objects
 */
function getStudentHistory(alunoId) {
  const db = getDb();

  const diagnosticos = queryAll(`
    SELECT id, sessao_id, data, total_questoes, total_acertos, percentual, areas_criticas, areas_atencao, areas_fortes, padroes_erro
    FROM diagnosticos
    WHERE aluno_id = ?
    ORDER BY data DESC
  `, [alunoId]);

  return diagnosticos.map(d => ({
    diagId: d.id,
    sessaoId: d.sessao_id,
    dataDiagnostico: d.data,
    totalQuestoes: d.total_questoes,
    acertos: d.total_acertos,
    percentual: d.percentual,
    dados: {
      criticas: d.areas_criticas ? JSON.parse(d.areas_criticas) : [],
      atencao: d.areas_atencao ? JSON.parse(d.areas_atencao) : [],
      fortes: d.areas_fortes ? JSON.parse(d.areas_fortes) : [],
      padroesErro: d.padroes_erro ? JSON.parse(d.padroes_erro) : []
    }
  }));
}

/**
 * Generates weekly analytics report for a student
 * @param {string} alunoId - Student ID
 * @returns {object} Weekly report with analytics
 */
function getWeeklyReport(alunoId) {
  const db = getDb();

  // Get data from this week
  const dataAtual = new Date();
  const dataInicio = new Date(dataAtual);
  dataInicio.setDate(dataInicio.getDate() - 7);

  const semanaAtual = queryOne(`
    SELECT
      SUM(questoes_respondidas) as total_questoes,
      AVG(CAST(questoes_corretas AS REAL) / NULLIF(questoes_respondidas, 0) * 100) as media_acertos,
      COUNT(*) as dias_estudo
    FROM progresso
    WHERE aluno_id = ? AND data >= ?
  `, [alunoId, dataInicio.toISOString().split('T')[0]]);

  // Get data from previous week
  const dataInicioAnterior = new Date(dataInicio);
  dataInicioAnterior.setDate(dataInicioAnterior.getDate() - 7);

  const semanaAnterior = queryOne(`
    SELECT
      SUM(questoes_respondidas) as total_questoes,
      AVG(CAST(questoes_corretas AS REAL) / NULLIF(questoes_respondidas, 0) * 100) as media_acertos,
      COUNT(*) as dias_estudo
    FROM progresso
    WHERE aluno_id = ? AND data >= ? AND data < ?
  `, [alunoId, dataInicioAnterior.toISOString().split('T')[0], dataInicio.toISOString().split('T')[0]]);

  // Get latest diagnostic to identify weak areas
  const ultimoDiag = queryOne(`
    SELECT areas_criticas, areas_atencao FROM diagnosticos
    WHERE aluno_id = ?
    ORDER BY data DESC
    LIMIT 1
  `, [alunoId]);

  let areasFraca = [];
  if (ultimoDiag) {
    const criticas = ultimoDiag.areas_criticas ? JSON.parse(ultimoDiag.areas_criticas) : [];
    const atencao = ultimoDiag.areas_atencao ? JSON.parse(ultimoDiag.areas_atencao) : [];
    areasFraca = criticas.concat(atencao).slice(0, 3);
  }

  // Calculate comparisons
  const totalQuestoes = semanaAtual.total_questoes || 0;
  const totalQuestoesAnterior = semanaAnterior.total_questoes || 0;
  const variacaoQuestoes = totalQuestoesAnterior > 0
    ? Math.round(((totalQuestoes - totalQuestoesAnterior) / totalQuestoesAnterior) * 100)
    : 0;

  const mediaAcertos = semanaAtual.media_acertos || 0;
  const mediaAcertosAnterior = semanaAnterior.media_acertos || 0;
  const variacaoAcertos = Math.round(mediaAcertos - mediaAcertosAnterior);

  return {
    semana: {
      dataInicio: dataInicio.toISOString().split('T')[0],
      dataFim: dataAtual.toISOString().split('T')[0],
      totalQuestoes,
      mediaAcertos: Math.round(mediaAcertos),
      diasEstudo: semanaAtual.dias_estudo || 0
    },
    semanaAnterior: {
      totalQuestoes: totalQuestoesAnterior,
      mediaAcertos: Math.round(mediaAcertosAnterior),
      diasEstudo: semanaAnterior.dias_estudo || 0
    },
    variacao: {
      questoes: {
        valor: totalQuestoes - totalQuestoesAnterior,
        percentual: variacaoQuestoes
      },
      acertos: {
        valor: variacaoAcertos,
        tendencia: variacaoAcertos > 0 ? 'melhorando' : variacaoAcertos < 0 ? 'piorando' : 'estável'
      }
    },
    areasFraca: areasFraca,
    recomendacoes: _generateWeeklyRecommendations(totalQuestoes, variacaoAcertos, areasFraca)
  };
}

// ============ HELPER FUNCTIONS ============

/**
 * Identifies common error patterns from responses
 * @private
 */
function _identifyErrorPatterns(db, respostas) {
  const erroPattern = {};

  respostas.forEach(r => {
    if (r.correta === 0) {
      const padrao = queryOne(`
        SELECT tipo_erro FROM questoes
        WHERE id = ?
        LIMIT 1
      `, [r.questao_id]);

      if (padrao && padrao.tipo_erro) {
        erroPattern[padrao.tipo_erro] = (erroPattern[padrao.tipo_erro] || 0) + 1;
      }
    }
  });

  // Return top patterns
  return Object.keys(erroPattern)
    .sort((a, b) => erroPattern[b] - erroPattern[a])
    .slice(0, 5);
}

/**
 * Generates recommendations based on performance
 * @private
 */
function _generateRecommendations(porDisciplina, criticas, atencao, padroesErro) {
  const recomendacoes = [];

  // Recommendations for critical areas
  criticas.forEach(disc => {
    const tema = _getMainThemeForDiscipline(disc);
    recomendacoes.push(`Revisar ${tema} em ${disc}`);
  });

  // Recommendations for attention areas
  atencao.forEach(disc => {
    const tema = _getMainThemeForDiscipline(disc);
    if (recomendacoes.length < 5) {
      recomendacoes.push(`Consolidar ${tema} em ${disc}`);
    }
  });

  // Recommendations for error patterns
  padroesErro.forEach(padrao => {
    if (recomendacoes.length < 8) {
      recomendacoes.push(`Atenção: ${padrao}`);
    }
  });

  return recomendacoes.slice(0, 5);
}

/**
 * Gets main theme for a discipline (simplified approach)
 * @private
 */
function _getMainThemeForDiscipline(disciplina) {
  const temaMap = {
    'PROCESSO CIVIL': 'Competência',
    'PROCESSO PENAL': 'Procedimento',
    'DIREITO PENAL': 'Elementos do Crime',
    'DIREITO CONSTITUCIONAL': 'Direitos Fundamentais',
    'DIREITO ADMINISTRATIVO': 'Atos Administrativos',
    'DIREITO TRIBUTÁRIO': 'Impostos',
    'DIREITO TRABALHISTA': 'Contrato de Trabalho'
  };

  return temaMap[disciplina] || 'Conceitos Fundamentais';
}

/**
 * Generates weekly recommendations
 * @private
 */
function _generateWeeklyRecommendations(totalQuestoes, variacaoAcertos, areasFraca) {
  const recomendacoes = [];

  if (totalQuestoes < 20) {
    recomendacoes.push('Aumentar volume de estudo: menos de 20 questões respondidas esta semana');
  }

  if (variacaoAcertos < -5) {
    recomendacoes.push('Desempenho em queda: revisar estratégia de estudo');
  }

  if (variacaoAcertos > 5) {
    recomendacoes.push('Excelente melhora! Continue neste ritmo');
  }

  areasFraca.forEach(area => {
    recomendacoes.push(`Priorizar: ${area}`);
  });

  return recomendacoes.slice(0, 4);
}

module.exports = {
  generateDiagnostic,
  getStudentHistory,
  getWeeklyReport
};
