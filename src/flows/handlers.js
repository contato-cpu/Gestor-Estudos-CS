/**
 * Message Handlers
 * Main router for incoming Telegram messages
 * Coordinates all conversation flows
 */

const { getDb, saveDb } = require('../db/connection');
const tg = require('../services/telegram');
const quiz = require('../services/quiz');
const diagnostic = require('../services/diagnostic');
const studyPlan = require('../services/studyPlan');
const { getSession, setSession, clearSession } = require('./sessionManager');

/**
 * Helper: Convert sql.js result columns and values to object
 */
function zipRow(columns, values) {
  const obj = {};
  columns.forEach((col, i) => { obj[col] = values[i]; });
  return obj;
}

/**
 * Helper: Execute SELECT query and return first row or null
 */
function queryOne(sql, params = []) {
  const db = getDb();
  const result = db.exec(sql, params);
  if (!result.length || !result[0].values.length) return null;
  return zipRow(result[0].columns, result[0].values[0]);
}

/**
 * Helper: Execute INSERT/UPDATE/DELETE and save database
 */
function run(sql, params = []) {
  const db = getDb();
  db.run(sql, params);
  saveDb();
}

/**
 * Master message handler
 * Routes incoming messages to the appropriate flow based on session state
 * @param {string|number} chatId - Telegram chat ID
 * @param {Object} message - Message object with { type, text, buttonId }
 */
async function handleMessage(chatId, message) {
  try {
    const chatIdStr = String(chatId);

    // Step 1: Look up or create student in alunos table
    let aluno = queryOne('SELECT * FROM alunos WHERE telegram_id = ?', [chatIdStr]);

    if (!aluno) {
      const now = new Date().toISOString();
      aluno = {
        id: null,
        telegram_id: chatIdStr,
        nome: null,
        tribunal_alvo: null,
        horas_estudo_dia: null,
        data_cadastro: now,
        ultimo_acesso: now
      };
      run(`
        INSERT INTO alunos (telegram_id, nome, tribunal_alvo, horas_estudo_dia, data_cadastro, ultimo_acesso)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [chatIdStr, null, null, null, aluno.data_cadastro, aluno.ultimo_acesso]);

      // Fetch the inserted record to get the ID
      aluno = queryOne('SELECT * FROM alunos WHERE telegram_id = ?', [chatIdStr]);
    }

    // Update last activity
    run('UPDATE alunos SET ultimo_acesso = ? WHERE id = ?', [
      new Date().toISOString(),
      aluno.id
    ]);

    // Step 2: Get current session state
    let session = getSession(chatIdStr);
    session.alunoId = aluno.id;
    setSession(chatIdStr, session);

    // Step 3: Check for universal text keywords first
    const text = (message.text || '').toLowerCase().trim();

    // Step 4: If no name yet → start or continue onboarding (takes priority)
    const state = session.state;

    if (!aluno.nome && state !== 'onboarding_nome') {
      setSession(chatIdStr, { state: 'onboarding_nome', alunoId: aluno.id });
      return await tg.sendText(chatId,
        `Bem-vindo ao *Cadernos Sistematizados*! 📚\n\nSou seu assistente de estudos para Magistratura.\n\nPara começar, qual é o seu nome?`
      );
    }

    // Step 5: Check for universal text keywords
    if (['menu', 'voltar', 'início', 'inicio', '/start', '/menu'].includes(text)) {
      if (!aluno.nome) {
        setSession(chatIdStr, { state: 'onboarding_nome', alunoId: aluno.id });
        return await tg.sendText(chatId, 'Primeiro, me diga seu nome para começarmos! 😊');
      }
      return await showMainMenu(chatId, aluno);
    }

    if (text === 'ajuda' || text === '/ajuda' || text === '/help') {
      return await showHelpMessage(chatId);
    }

    if (['oi', 'olá', 'ola', 'bom dia', 'boa tarde', 'boa noite', 'hi', 'hello'].includes(text)) {
      if (!aluno.nome) {
        setSession(chatIdStr, { state: 'onboarding_nome', alunoId: aluno.id });
        return await tg.sendText(chatId,
          `Olá! 👋 Bem-vindo ao *Cadernos Sistematizados*!\n\nPara começar, qual é o seu nome?`
        );
      }
      await tg.sendText(chatId, `Olá ${aluno.nome}! 👋`);
      return await showMainMenu(chatId, aluno);
    }

    if (state === 'menu') {
      return await showMainMenu(chatId, aluno);
    }

    // Onboarding: waiting for name
    if (state === 'onboarding_nome') {
      const nome = message.text.trim();
      run('UPDATE alunos SET nome = ? WHERE id = ?', [nome, aluno.id]);
      setSession(chatIdStr, { state: 'onboarding_tribunal', alunoId: aluno.id });

      return await tg.sendList(chatId,
        `Ótimo, ${nome}! 🎓\n\nQual tribunal você está estudando?`,
        [
          { id: 'tribunal_tjsp', title: 'TJSP', description: 'SP' },
          { id: 'tribunal_tjrj', title: 'TJRJ', description: 'RJ' },
          { id: 'tribunal_tjmg', title: 'TJMG', description: 'MG' },
          { id: 'tribunal_tjrs', title: 'TJRS', description: 'RS' },
          { id: 'tribunal_tjpr', title: 'TJPR', description: 'PR' },
          { id: 'tribunal_trf1', title: 'TRF1' },
          { id: 'tribunal_trf2', title: 'TRF2' },
          { id: 'tribunal_trf3', title: 'TRF3' },
          { id: 'tribunal_trf4', title: 'TRF4' },
          { id: 'tribunal_trf5', title: 'TRF5' },
          { id: 'tribunal_outro', title: 'Outro' }
        ]
      );
    }

    // Onboarding: waiting for tribunal (callback)
    if (state === 'onboarding_tribunal' && message.type === 'callback') {
      const tribunalMap = {
        'tribunal_tjsp': 'TJSP',
        'tribunal_tjrj': 'TJRJ',
        'tribunal_tjmg': 'TJMG',
        'tribunal_tjrs': 'TJRS',
        'tribunal_tjpr': 'TJPR',
        'tribunal_trf1': 'TRF1',
        'tribunal_trf2': 'TRF2',
        'tribunal_trf3': 'TRF3',
        'tribunal_trf4': 'TRF4',
        'tribunal_trf5': 'TRF5',
        'tribunal_outro': 'Outro'
      };
      const tribunal = tribunalMap[message.buttonId] || 'Outro';
      run('UPDATE alunos SET tribunal_alvo = ? WHERE id = ?', [tribunal, aluno.id]);
      setSession(chatIdStr, { state: 'onboarding_horas', alunoId: aluno.id });

      return await tg.sendButtons(chatId,
        `Perfeito! ${tribunal} é uma excelente escolha.\n\nQuantas horas por dia você consegue estudar?`,
        [
          { id: 'horas_1', title: '1 hora' },
          { id: 'horas_2', title: '2 horas' },
          { id: 'horas_3', title: '3+ horas' }
        ]
      );
    }

    // Onboarding: waiting for hours (callback)
    if (state === 'onboarding_horas' && message.type === 'callback') {
      const horasMap = {
        'horas_1': 1,
        'horas_2': 2,
        'horas_3': 3
      };
      const horas = horasMap[message.buttonId] || 1;
      run('UPDATE alunos SET horas_estudo_dia = ? WHERE id = ?', [horas, aluno.id]);

      // Refresh aluno data
      aluno = queryOne('SELECT * FROM alunos WHERE id = ?', [aluno.id]);

      // Onboarding complete
      setSession(chatIdStr, { state: 'menu', alunoId: aluno.id });

      await tg.sendText(chatId,
        `Excelente! 🚀\n\n*${aluno.nome}*, você está configurado para estudar *${horas} hora(s)* diária(s) para o *${aluno.tribunal_alvo}*.\n\nVamos começar com um *quiz diagnóstico* rápido para entender seu nível?`
      );

      // Start 5-question diagnostic quiz
      return await startQuiz(chatId, aluno.id, 'diagnostico', 5);
    }

    // Quiz flow: process callback (quiz answer)
    if (state === 'quiz_waiting_answer' && message.type === 'callback') {
      const answerMap = {
        'quiz_a': 'A',
        'quiz_b': 'B',
        'quiz_c': 'C',
        'quiz_d': 'D'
      };
      const answer = answerMap[message.buttonId];

      if (answer) {
        return await processQuizAnswer(chatId, aluno.id, answer);
      }
    }

    // Study flow: handle study-related commands
    if (state === 'study_active') {
      if (['concluí', 'concluido', 'concluído'].includes(text)) {
        return await completeStudyBlock(chatId, aluno.id);
      }

      if (['pular', 'skip'].includes(text)) {
        return await skipStudyBlock(chatId, aluno.id);
      }
    }

    // Callback routing for main menu actions
    if (message.type === 'callback') {
      if (message.buttonId === 'quiz_rapido') {
        return await startQuiz(chatId, aluno.id, 'diagnostico', 10);
      }

      if (message.buttonId === 'estudo_dia') {
        return await startStudyFlow(chatId, aluno.id);
      }

      if (message.buttonId === 'relatorio') {
        return await showWeeklyReport(chatId, aluno.id);
      }

      if (message.buttonId === 'novo_quiz') {
        return await startQuiz(chatId, aluno.id, 'diagnostico', 10);
      }

      if (message.buttonId === 'plano_estudo') {
        return await startStudyFlow(chatId, aluno.id);
      }

      if (message.buttonId === 'iniciar_bloco') {
        return await tg.sendText(chatId, 'Bons estudos! 📖\n\nQuando terminar, digite *concluí*.\nPara pular, digite *pular*.');
      }

      if (message.buttonId === 'pular') {
        return await skipStudyBlock(chatId, aluno.id);
      }

      if (message.buttonId === 'menu') {
        return await showMainMenu(chatId, aluno);
      }

      if (message.buttonId === 'quiz_bloco') {
        return await startQuiz(chatId, aluno.id, 'pos_bloco', 5);
      }

      if (message.buttonId === 'proximo_bloco') {
        return await startStudyFlow(chatId, aluno.id);
      }
    }

    // If we reach here, show menu
    return await showMainMenu(chatId, aluno);

  } catch (error) {
    console.error('Error in handleMessage:', error);
    await tg.sendText(chatId,
      'Desculpe, houve um erro. Digite /menu para recomeçar.'
    );
  }
}

/**
 * Show the main menu with buttons
 */
async function showMainMenu(chatId, aluno) {
  const chatIdStr = String(chatId);
  setSession(chatIdStr, { state: 'menu', alunoId: aluno.id });

  const greeting = getGreeting();

  return await tg.sendButtons(chatId,
    `${greeting} *${aluno.nome}*! 📚\n\nO que você gostaria de fazer?`,
    [
      { id: 'quiz_rapido', title: '📝 Quiz Diagnóstico' },
      { id: 'estudo_dia', title: '📖 Estudo do Dia' },
      { id: 'relatorio', title: '📊 Relatório Semanal' }
    ]
  );
}

/**
 * Show help message
 */
async function showHelpMessage(chatId) {
  return await tg.sendText(chatId,
    `*AJUDA* 🆘\n\n` +
    `*Quiz Diagnóstico* - Avalie seu conhecimento com questões práticas\n` +
    `*Estudo do Dia* - Receba um plano personalizado de estudo\n` +
    `*Relatório Semanal* - Veja seu progresso semanal\n\n` +
    `*Comandos:*\n` +
    `/menu - Voltar ao menu principal\n` +
    `/ajuda - Mostrar esta mensagem\n\n` +
    `Digite /menu para continuar.`
  );
}

/**
 * Start a quiz
 */
async function startQuiz(chatId, alunoId, tipo, numQuestoes) {
  try {
    const chatIdStr = String(chatId);
    const quizData = await quiz.startQuiz(alunoId, tipo, numQuestoes);

    if (!quizData || !quizData.sessaoId) {
      await tg.sendText(chatId, 'Erro ao iniciar quiz. Tente novamente.');
      return;
    }

    setSession(chatIdStr, {
      state: 'quiz_waiting_answer',
      quizSessaoId: quizData.sessaoId,
      quizQuestoes: quizData.questoes || [],
      quizIndex: 0,
      alunoId: alunoId
    });

    // Send first question
    if (quizData.questoes && quizData.questoes.length > 0) {
      const firstQ = quizData.questoes[0];
      return await sendQuizQuestion(chatId, firstQ, 1, quizData.questoes.length);
    }

  } catch (error) {
    console.error('Error starting quiz:', error);
    await tg.sendText(chatId, 'Desculpe, houve um erro ao iniciar o quiz.');
  }
}

/**
 * Send a quiz question as inline keyboard buttons
 */
async function sendQuizQuestion(chatId, questao, index, total) {
  const headerText = `*Questão ${index}/${total}* 📝\n\n${questao.texto}`;

  // Telegram inline keyboard buttons — 4 options
  return await tg.sendButtons(chatId, headerText, [
    { id: 'quiz_a', title: 'A) ' + (questao.opcaoA || '').substring(0, 58) },
    { id: 'quiz_b', title: 'B) ' + (questao.opcaoB || '').substring(0, 58) },
    { id: 'quiz_c', title: 'C) ' + (questao.opcaoC || '').substring(0, 58) },
    { id: 'quiz_d', title: 'D) ' + (questao.opcaoD || '').substring(0, 58) }
  ]);
}

/**
 * Process quiz answer
 */
async function processQuizAnswer(chatId, alunoId, resposta) {
  try {
    const chatIdStr = String(chatId);
    const session = getSession(chatIdStr);
    const { quizSessaoId, quizQuestoes, quizIndex } = session;

    if (!quizSessaoId || quizIndex >= quizQuestoes.length) {
      await tg.sendText(chatId, 'Erro: quiz inválido.');
      return;
    }

    const questaoAtual = quizQuestoes[quizIndex];
    const acertou = resposta === questaoAtual.resposta_correta;

    // Save answer
    await quiz.answerQuestion(quizSessaoId, questaoAtual.id, resposta, acertou);

    // Send feedback
    const feedback = acertou ? '✅ Correto!' : '❌ Incorreto';
    const explicacao = questaoAtual.explicacao || '';

    await tg.sendText(chatId,
      `${feedback}\n\n${explicacao}`
    );

    // Check if there are more questions
    const proximoIndex = quizIndex + 1;

    if (proximoIndex < quizQuestoes.length) {
      // Send next question
      setSession(chatIdStr, { quizIndex: proximoIndex });
      const proximaQ = quizQuestoes[proximoIndex];
      return await sendQuizQuestion(chatId, proximaQ, proximoIndex + 1, quizQuestoes.length);
    } else {
      // Quiz finished
      const resultado = await quiz.finishQuiz(quizSessaoId);

      setSession(chatIdStr, { state: 'menu', quizSessaoId: null });

      // Get diagnostic report
      const diagnostico = await diagnostic.getReport(quizSessaoId);
      const formattedDiag = tg.formatDiagnostic(diagnostico);

      await tg.sendText(chatId, formattedDiag);

      // Show next options
      return await tg.sendButtons(chatId, 'O que você gostaria de fazer agora?', [
        { id: 'novo_quiz', title: '📝 Novo Quiz' },
        { id: 'plano_estudo', title: '📖 Plano de Estudo' },
        { id: 'menu', title: '🏠 Menu' }
      ]);
    }

  } catch (error) {
    console.error('Error processing quiz answer:', error);
    await tg.sendText(chatId, 'Desculpe, houve um erro. Digite /menu para recomeçar.');
  }
}

/**
 * Start study flow
 */
async function startStudyFlow(chatId, alunoId) {
  try {
    const todayStudy = await studyPlan.getTodayStudy(alunoId);

    if (!todayStudy || todayStudy.blocos.length === 0) {
      await tg.sendText(chatId, 'Nenhum bloco de estudo para hoje. Você já completou seu plano! 🎉');
      return await showMainMenu(chatId, { id: alunoId, nome: 'estudante' });
    }

    const chatIdStr = String(chatId);
    setSession(chatIdStr, { state: 'study_active', alunoId: alunoId });

    // Format study content
    let studyMsg = '*📖 Seu Estudo de Hoje*\n\n';

    todayStudy.blocos.forEach((bloco, i) => {
      studyMsg += `${i + 1}. *${bloco.titulo}* (${bloco.duracao}min)\n`;
      studyMsg += `   ${bloco.descricao}\n\n`;
    });

    studyMsg += '_Diga "concluí" ao terminar um bloco_\n';
    studyMsg += '_Diga "pular" para pular um bloco_';

    await tg.sendText(chatId, studyMsg);

    // Start with first block
    const firstBloco = todayStudy.blocos[0];

    return await tg.sendButtons(chatId,
      `*${firstBloco.titulo}*\n\n${firstBloco.conteudo || firstBloco.descricao || 'Comece seu estudo!'}`,
      [
        { id: 'iniciar_bloco', title: '▶️ Iniciar' },
        { id: 'pular', title: '⏭️ Pular' }
      ]
    );

  } catch (error) {
    console.error('Error in study flow:', error);
    await tg.sendText(chatId, 'Desculpe, houve um erro. Digite /menu para recomeçar.');
  }
}

/**
 * Complete a study block
 */
async function completeStudyBlock(chatId, alunoId) {
  try {
    await studyPlan.markBlockComplete(alunoId);

    await tg.sendText(chatId, '✅ Parabéns! Bloco concluído com sucesso!');

    return await tg.sendButtons(chatId,
      'Gostaria de responder um quiz sobre este bloco?',
      [
        { id: 'quiz_bloco', title: '📝 Quiz' },
        { id: 'proximo_bloco', title: '▶️ Próximo Bloco' },
        { id: 'menu', title: '🏠 Menu' }
      ]
    );

  } catch (error) {
    console.error('Error completing study block:', error);
    await tg.sendText(chatId, 'Desculpe, houve um erro.');
  }
}

/**
 * Skip a study block
 */
async function skipStudyBlock(chatId, alunoId) {
  try {
    const chatIdStr = String(chatId);
    setSession(chatIdStr, { state: 'menu', alunoId: alunoId });
    await tg.sendText(chatId, '⏭️ Bloco pulado.');

    const aluno = queryOne('SELECT * FROM alunos WHERE id = ?', [alunoId]);
    return await showMainMenu(chatId, aluno || { id: alunoId, nome: 'estudante' });
  } catch (error) {
    console.error('Error skipping study block:', error);
    await tg.sendText(chatId, 'Desculpe, houve um erro.');
  }
}

/**
 * Show weekly report
 */
async function showWeeklyReport(chatId, alunoId) {
  try {
    const report = await diagnostic.getWeeklyReport(alunoId);

    let reportMsg = '*📊 Relatório Semanal*\n\n';
    reportMsg += `Questões respondidas: ${report.totalQuestoes}\n`;
    reportMsg += `Taxa de acerto: ${report.percentualAcertos}%\n`;
    reportMsg += `Tópicos principais: ${(report.topicosFortes || []).join(', ') || 'N/A'}\n`;
    reportMsg += `Áreas para melhorar: ${(report.topicosFragos || []).join(', ') || 'N/A'}\n`;

    await tg.sendText(chatId, reportMsg);

    return await tg.sendButtons(chatId, 'O que você gostaria de fazer?', [
      { id: 'novo_quiz', title: '📝 Novo Quiz' },
      { id: 'estudo_dia', title: '📖 Estudo do Dia' },
      { id: 'menu', title: '🏠 Menu' }
    ]);

  } catch (error) {
    console.error('Error in weekly report:', error);
    await tg.sendText(chatId, 'Desculpe, houve um erro ao gerar o relatório.');
  }
}

/**
 * Get greeting based on time of day (BRT = UTC-3)
 */
function getGreeting() {
  const now = new Date();
  const hour = (now.getUTCHours() - 3 + 24) % 24; // BRT

  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

module.exports = { handleMessage };
