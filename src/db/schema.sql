-- ============================================
-- GESTOR DE ESTUDOS CS - SCHEMA DO BANCO
-- Cadernos Sistematizados - Magistratura
-- ============================================

-- Alunos cadastrados
CREATE TABLE IF NOT EXISTS alunos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id TEXT UNIQUE NOT NULL,        -- ID do chat Telegram
  nome TEXT,
  tribunal_alvo TEXT,                      -- ex: TJSP, TJRJ, TRF3
  horas_estudo_dia REAL DEFAULT 4,         -- horas disponíveis por dia
  fase_atual TEXT DEFAULT 'onboarding',    -- onboarding, ativo, inativo
  data_cadastro TEXT DEFAULT (datetime('now')),
  ultimo_acesso TEXT DEFAULT (datetime('now'))
);

-- Disciplinas do curso
CREATE TABLE IF NOT EXISTS disciplinas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT UNIQUE NOT NULL,             -- ex: PC, CONST, PG
  nome TEXT NOT NULL,                      -- ex: PROCESSO CIVIL
  peso_magistratura REAL DEFAULT 1.0,     -- peso na prova (1.0 = normal, 1.5 = alta incidência)
  ordem_sugerida INTEGER DEFAULT 0
);

-- Blocos de estudo (extraídos dos cadernos)
CREATE TABLE IF NOT EXISTS blocos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_bloco TEXT UNIQUE NOT NULL,           -- ex: PC-001
  disciplina TEXT NOT NULL,
  caderno TEXT NOT NULL,
  tema TEXT NOT NULL,
  subtema TEXT,
  tipo TEXT DEFAULT 'Teoria',              -- Teoria, Jurisprudência, Lei Seca, Questões
  nivel TEXT DEFAULT 'Intermediário',      -- Básico, Intermediário, Avançado
  incidencia TEXT DEFAULT 'Média',         -- Alta, Média, Baixa
  tempo_min INTEGER DEFAULT 30,            -- tempo estimado em minutos
  pagina_est INTEGER,
  resumo TEXT,
  palavras_chave TEXT
);

-- Banco de questões
CREATE TABLE IF NOT EXISTS questoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  disciplina TEXT NOT NULL,
  tema TEXT NOT NULL,
  subtema TEXT,
  enunciado TEXT NOT NULL,
  alt_a TEXT NOT NULL,
  alt_b TEXT NOT NULL,
  alt_c TEXT NOT NULL,
  alt_d TEXT NOT NULL,
  gabarito TEXT NOT NULL,                  -- A, B, C ou D
  explicacao_correta TEXT,
  explicacao_erro TEXT,
  tipo_erro TEXT,                          -- padrão de erro para diagnóstico
  referencia TEXT,                         -- referência ao caderno
  nivel TEXT DEFAULT 'Intermediário',
  ativa INTEGER DEFAULT 1
);

-- Respostas dos alunos nos quizzes
CREATE TABLE IF NOT EXISTS respostas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aluno_id INTEGER NOT NULL,
  questao_id INTEGER NOT NULL,
  sessao_id TEXT NOT NULL,                 -- agrupa respostas de um mesmo quiz
  resposta TEXT NOT NULL,                  -- A, B, C ou D
  correta INTEGER NOT NULL,               -- 1 = acertou, 0 = errou
  tempo_resposta INTEGER,                 -- segundos para responder
  data TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (aluno_id) REFERENCES alunos(id),
  FOREIGN KEY (questao_id) REFERENCES questoes(id)
);

-- Diagnósticos gerados
CREATE TABLE IF NOT EXISTS diagnosticos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aluno_id INTEGER NOT NULL,
  sessao_id TEXT NOT NULL,
  tipo TEXT DEFAULT 'quiz',                -- quiz, pos_bloco, semanal
  total_questoes INTEGER,
  total_acertos INTEGER,
  percentual REAL,
  areas_criticas TEXT,                     -- JSON: disciplinas < 50%
  areas_atencao TEXT,                      -- JSON: disciplinas 50-70%
  areas_fortes TEXT,                       -- JSON: disciplinas > 70%
  padroes_erro TEXT,                       -- JSON: tipos de erro mais frequentes
  data TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (aluno_id) REFERENCES alunos(id)
);

-- Plano de estudo semanal
CREATE TABLE IF NOT EXISTS plano_estudo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aluno_id INTEGER NOT NULL,
  semana TEXT NOT NULL,                    -- ex: 2026-W13
  dia_semana INTEGER,                     -- 1=seg, 7=dom
  bloco_id TEXT,                           -- referência ao bloco
  disciplina TEXT,
  tema TEXT,
  tempo_min INTEGER,
  prioridade INTEGER DEFAULT 0,           -- 0=normal, 1=alta, 2=crítica
  status TEXT DEFAULT 'pendente',          -- pendente, concluido, pulado
  FOREIGN KEY (aluno_id) REFERENCES alunos(id)
);

-- Progresso diário
CREATE TABLE IF NOT EXISTS progresso (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aluno_id INTEGER NOT NULL,
  data TEXT NOT NULL,
  blocos_concluidos INTEGER DEFAULT 0,
  minutos_estudo INTEGER DEFAULT 0,
  questoes_respondidas INTEGER DEFAULT 0,
  questoes_corretas INTEGER DEFAULT 0,
  FOREIGN KEY (aluno_id) REFERENCES alunos(id)
);

-- Índices para performance
CREATE INDEX IF NOT EXISTS idx_alunos_telegram ON alunos(telegram_id);
CREATE INDEX IF NOT EXISTS idx_respostas_aluno ON respostas(aluno_id);
CREATE INDEX IF NOT EXISTS idx_respostas_sessao ON respostas(sessao_id);
CREATE INDEX IF NOT EXISTS idx_blocos_disciplina ON blocos(disciplina);
CREATE INDEX IF NOT EXISTS idx_plano_aluno_semana ON plano_estudo(aluno_id, semana);
CREATE INDEX IF NOT EXISTS idx_progresso_aluno_data ON progresso(aluno_id, data);
