// ============================================
// MÓDULO ADMIN - API DE GERENCIAMENTO
// Gestor de Estudos CS - Cadernos Sistematizados
// ============================================

const { getDb, saveDb } = require('./db/connection');

// ─── Middleware de Autenticação ──────────────
function authMiddleware(req, res, next) {
  const key = req.headers['x-admin-key'];
  if (key !== process.env.ADMIN_KEY) {
    return res.status(401).json({ error: 'Chave admin inválida' });
  }
  next();
}

// ─── Helpers para Banco de Dados ─────────────
function queryAll(sql, params = []) {
  const db = getDb();
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const results = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

function queryOne(sql, params = []) {
  const db = getDb();
  const stmt = db.prepare(sql);
  stmt.bind(params);
  let result = null;
  if (stmt.step()) {
    result = stmt.getAsObject();
  }
  stmt.free();
  return result;
}

function run(sql, params = []) {
  const db = getDb();
  db.run(sql, params);
  saveDb();
}

// ─── GET /admin/stats ────────────────────────
function getStats() {
  const alunos = queryOne('SELECT COUNT(*) as count FROM alunos');
  const questoes = queryOne('SELECT COUNT(*) as count FROM questoes');
  const questoes_ativas = queryOne('SELECT COUNT(*) as count FROM questoes WHERE ativa = 1');
  const blocos = queryOne('SELECT COUNT(*) as count FROM blocos');
  const disciplinas = queryOne('SELECT COUNT(*) as count FROM disciplinas');
  const respostas_total = queryOne('SELECT COUNT(*) as count FROM respostas');
  const diagnosticos_total = queryOne('SELECT COUNT(*) as count FROM diagnosticos');

  return {
    alunos: alunos?.count || 0,
    questoes: questoes?.count || 0,
    questoes_ativas: questoes_ativas?.count || 0,
    blocos: blocos?.count || 0,
    disciplinas: disciplinas?.count || 0,
    respostas_total: respostas_total?.count || 0,
    diagnosticos_total: diagnosticos_total?.count || 0
  };
}

// ─── GET /admin/questoes ────────────────────
function getAllQuestoes(disciplina = null) {
  let sql = 'SELECT id, disciplina, tema, subtema, enunciado, alt_a, alt_b, alt_c, alt_d, gabarito, explicacao_correta, explicacao_erro, tipo_erro, referencia, nivel, ativa FROM questoes WHERE 1=1';
  const params = [];

  if (disciplina) {
    sql += ' AND disciplina = ?';
    params.push(disciplina);
  }

  sql += ' ORDER BY id DESC';
  return queryAll(sql, params);
}

// ─── POST /admin/questoes ───────────────────
function addQuestao(data) {
  const sql = `
    INSERT INTO questoes (
      disciplina, tema, subtema, enunciado,
      alt_a, alt_b, alt_c, alt_d,
      gabarito, explicacao_correta, explicacao_erro,
      tipo_erro, referencia, nivel, ativa
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `;

  const params = [
    data.disciplina,
    data.tema,
    data.subtema,
    data.enunciado,
    data.alt_a,
    data.alt_b,
    data.alt_c,
    data.alt_d,
    data.gabarito,
    data.explicacao_correta,
    data.explicacao_erro,
    data.tipo_erro,
    data.referencia,
    data.nivel
  ];

  run(sql, params);

  // Retornar o ID inserido
  const lastId = queryOne('SELECT last_insert_rowid() as id');
  return {
    id: lastId?.id,
    message: 'Questão adicionada com sucesso'
  };
}

// ─── DELETE /admin/questoes/:id ─────────────
function deactivateQuestao(id) {
  const sql = 'UPDATE questoes SET ativa = 0 WHERE id = ?';
  run(sql, [id]);
  return { message: 'Questão desativada' };
}

// ─── GET /admin/alunos ──────────────────────
function getAllAlunos(ativo = null) {
  let sql = `
    SELECT
      a.id, a.telegram_id, a.nome, a.tribunal_alvo, a.horas_estudo_dia,
      a.fase_atual, a.data_cadastro, a.ultimo_acesso,
      COUNT(DISTINCT r.questao_id) as questoes_respondidas,
      SUM(CASE WHEN r.correta = 1 THEN 1 ELSE 0 END) as questoes_corretas,
      SUM(p.minutos_estudo) as minutos_estudo_total
    FROM alunos a
    LEFT JOIN respostas r ON a.id = r.aluno_id
    LEFT JOIN progresso p ON a.id = p.aluno_id
    WHERE 1=1
  `;
  const params = [];

  if (ativo !== null) {
    sql += ' AND a.fase_atual != ?';
    params.push(ativo ? 'inativo' : 'ativo');
  }

  sql += ' GROUP BY a.id ORDER BY a.ultimo_acesso DESC';
  return queryAll(sql, params);
}

// ─── GET /admin/alunos/:id/diagnostico ──────
function getStudentLatestDiagnostico(alunoId) {
  const sql = `
    SELECT
      id, aluno_id, sessao_id, tipo, total_questoes, total_acertos,
      percentual, areas_criticas, areas_atencao, areas_fortes,
      padroes_erro, data
    FROM diagnosticos
    WHERE aluno_id = ?
    ORDER BY data DESC
    LIMIT 1
  `;

  const result = queryOne(sql, [alunoId]);

  // Parse JSON fields
  if (result) {
    try {
      result.areas_criticas = result.areas_criticas ? JSON.parse(result.areas_criticas) : [];
      result.areas_atencao = result.areas_atencao ? JSON.parse(result.areas_atencao) : [];
      result.areas_fortes = result.areas_fortes ? JSON.parse(result.areas_fortes) : [];
      result.padroes_erro = result.padroes_erro ? JSON.parse(result.padroes_erro) : [];
    } catch (e) {
      // Se falhar parsing, retornar como string
    }
  }

  return result;
}

// ─── Setup Admin Routes ──────────────────────
function setupAdmin(app) {
  // Aplicar middleware de autenticação em todas as rotas /admin
  app.use('/admin', authMiddleware);

  // GET /admin/stats
  app.get('/admin/stats', (req, res) => {
    try {
      const stats = getStats();
      return res.json(stats);
    } catch (error) {
      console.error('❌ Erro ao obter estatísticas:', error.message);
      return res.status(500).json({ error: 'Erro ao obter estatísticas' });
    }
  });

  // GET /admin/questoes
  app.get('/admin/questoes', (req, res) => {
    try {
      const disciplina = req.query.disciplina || null;
      const questoes = getAllQuestoes(disciplina);
      return res.json(questoes);
    } catch (error) {
      console.error('❌ Erro ao obter questões:', error.message);
      return res.status(500).json({ error: 'Erro ao obter questões' });
    }
  });

  // POST /admin/questoes
  app.post('/admin/questoes', (req, res) => {
    try {
      const {
        disciplina, tema, subtema, enunciado,
        alt_a, alt_b, alt_c, alt_d,
        gabarito, explicacao_correta, explicacao_erro,
        tipo_erro, referencia, nivel
      } = req.body;

      // Validações básicas
      if (!disciplina || !tema || !enunciado || !gabarito) {
        return res.status(400).json({ error: 'Campos obrigatórios faltando' });
      }

      const result = addQuestao({
        disciplina, tema, subtema, enunciado,
        alt_a, alt_b, alt_c, alt_d,
        gabarito, explicacao_correta, explicacao_erro,
        tipo_erro, referencia, nivel
      });

      return res.json(result);
    } catch (error) {
      console.error('❌ Erro ao adicionar questão:', error.message);
      return res.status(500).json({ error: 'Erro ao adicionar questão' });
    }
  });

  // DELETE /admin/questoes/:id
  app.delete('/admin/questoes/:id', (req, res) => {
    try {
      const { id } = req.params;

      // Verificar se questão existe
      const questao = queryOne('SELECT id FROM questoes WHERE id = ?', [id]);
      if (!questao) {
        return res.status(404).json({ error: 'Questão não encontrada' });
      }

      const result = deactivateQuestao(id);
      return res.json(result);
    } catch (error) {
      console.error('❌ Erro ao desativar questão:', error.message);
      return res.status(500).json({ error: 'Erro ao desativar questão' });
    }
  });

  // GET /admin/alunos
  app.get('/admin/alunos', (req, res) => {
    try {
      const ativo = req.query.ativo === 'true' ? true : (req.query.ativo === 'false' ? false : null);
      const alunos = getAllAlunos(ativo);
      return res.json(alunos);
    } catch (error) {
      console.error('❌ Erro ao obter alunos:', error.message);
      return res.status(500).json({ error: 'Erro ao obter alunos' });
    }
  });

  // GET /admin/alunos/:id/diagnostico
  app.get('/admin/alunos/:id/diagnostico', (req, res) => {
    try {
      const { id } = req.params;

      // Verificar se aluno existe
      const aluno = queryOne('SELECT id FROM alunos WHERE id = ?', [id]);
      if (!aluno) {
        return res.status(404).json({ error: 'Aluno não encontrado' });
      }

      const diagnostico = getStudentLatestDiagnostico(id);
      if (!diagnostico) {
        return res.status(404).json({ error: 'Nenhum diagnóstico encontrado' });
      }

      return res.json(diagnostico);
    } catch (error) {
      console.error('❌ Erro ao obter diagnóstico:', error.message);
      return res.status(500).json({ error: 'Erro ao obter diagnóstico' });
    }
  });

  // POST /admin/import (placeholder - arquivo upload necessitaria multer)
  app.post('/admin/import', (req, res) => {
    return res.status(501).json({ error: 'Endpoint de importação requer configuração de upload (multer)' });
  });

  console.log('✅ Rotas admin configuradas');
}

module.exports = { setupAdmin };
