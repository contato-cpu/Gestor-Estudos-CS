/**
 * Scheduler
 * Handles all scheduled tasks using node-cron
 * Daily reminders, weekly reports, and inactivity checks
 */

const cron = require('node-cron');
const { getDb } = require('../db/connection');
const tg = require('../services/telegram');
const studyPlan = require('../services/studyPlan');
const diagnostic = require('../services/diagnostic');

/**
 * Helper: query all rows using sql.js
 */
function queryAll(sql, params = []) {
  const db = getDb();
  const result = db.exec(sql, params);
  if (!result.length) return [];
  const { columns, values } = result[0];
  return values.map(row => {
    const obj = {};
    columns.forEach((col, i) => { obj[col] = row[i]; });
    return obj;
  });
}

/**
 * Start all scheduled tasks
 * Cron times are in UTC; BRT is UTC-3
 */
function startScheduler() {
  console.log('Starting scheduler...');

  // Task 1: Daily study reminder at 8:00 AM BRT (11:00 UTC)
  scheduleDailyReminder();

  // Task 2: Weekly report on Sunday at 20:00 BRT (23:00 UTC)
  scheduleWeeklyReport();

  // Task 3: Inactivity check daily at 18:00 BRT (21:00 UTC)
  scheduleInactivityCheck();

  console.log('Scheduler started successfully');
}

/**
 * Daily study reminder at 8:00 AM BRT (11:00 UTC)
 */
function scheduleDailyReminder() {
  cron.schedule('0 11 * * *', async () => {
    console.log('[Scheduler] Running daily study reminder...');

    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

      const alunos = queryAll(`
        SELECT id, telegram_id, nome, horas_estudo_dia
        FROM alunos
        WHERE ultimo_acesso > ?
        AND telegram_id IS NOT NULL
        AND nome IS NOT NULL
      `, [thirtyDaysAgo]);

      for (const aluno of alunos) {
        try {
          const todayStudy = await studyPlan.getTodayStudy(aluno.id);

          if (todayStudy && todayStudy.blocos && todayStudy.blocos.length > 0) {
            const firstBloco = todayStudy.blocos[0];

            const message =
              `Bom dia, *${aluno.nome}*! ☀️\n\n` +
              `Seu estudo de hoje está pronto:\n\n` +
              `📖 *${firstBloco.titulo}*\n` +
              `⏱️ ${firstBloco.duracao} minutos\n\n` +
              `Vamos começar? 💪`;

            await tg.sendText(aluno.telegram_id, message);
          }
        } catch (error) {
          console.error(`Error sending reminder to ${aluno.telegram_id}:`, error.message);
        }
      }

      console.log('[Scheduler] Daily reminder completed');
    } catch (error) {
      console.error('[Scheduler] Error in daily reminder task:', error);
    }
  });

  console.log('Daily reminder scheduled for 08:00 BRT');
}

/**
 * Weekly report on Sunday at 20:00 BRT (23:00 UTC)
 */
function scheduleWeeklyReport() {
  cron.schedule('0 23 * * 0', async () => {
    console.log('[Scheduler] Running weekly report task...');

    try {
      const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      const alunos = queryAll(`
        SELECT id, telegram_id, nome
        FROM alunos
        WHERE ultimo_acesso > ?
        AND telegram_id IS NOT NULL
        AND nome IS NOT NULL
      `, [oneWeekAgo]);

      for (const aluno of alunos) {
        try {
          const report = await diagnostic.getWeeklyReport(aluno.id);

          if (report) {
            let reportMsg =
              `*📊 Seu Relatório Semanal* 📊\n\n` +
              `Olá *${aluno.nome}*!\n\n` +
              `*Estatísticas da Semana:*\n` +
              `• Questões respondidas: ${report.totalQuestoes}\n` +
              `• Taxa de acerto: ${report.percentualAcertos}%\n` +
              `• Tempo estudado: ${report.tempoEstudado || 'N/A'}\n\n`;

            if (report.topicosFortes && report.topicosFortes.length > 0) {
              reportMsg += `*✅ Tópicos em destaque:*\n`;
              report.topicosFortes.forEach(t => {
                reportMsg += `  • ${t}\n`;
              });
              reportMsg += '\n';
            }

            if (report.topicosFragos && report.topicosFragos.length > 0) {
              reportMsg += `*📌 Áreas para melhorar:*\n`;
              report.topicosFragos.forEach(t => {
                reportMsg += `  • ${t}\n`;
              });
              reportMsg += '\n';
            }

            reportMsg += `Volte em breve para continuar evoluindo! 🚀`;

            await tg.sendText(aluno.telegram_id, reportMsg);
          }
        } catch (error) {
          console.error(`Error sending weekly report to ${aluno.telegram_id}:`, error.message);
        }
      }

      console.log('[Scheduler] Weekly report completed');
    } catch (error) {
      console.error('[Scheduler] Error in weekly report task:', error);
    }
  });

  console.log('Weekly report scheduled for Sunday 20:00 BRT');
}

/**
 * Inactivity check daily at 18:00 BRT (21:00 UTC)
 */
function scheduleInactivityCheck() {
  cron.schedule('0 21 * * *', async () => {
    console.log('[Scheduler] Running inactivity check...');

    try {
      const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();

      const inativos = queryAll(`
        SELECT id, telegram_id, nome, ultimo_acesso
        FROM alunos
        WHERE ultimo_acesso < ?
        AND telegram_id IS NOT NULL
        AND nome IS NOT NULL
      `, [threeDaysAgo]);

      for (const aluno of inativos) {
        try {
          const message =
            `Oi *${aluno.nome}*! 👋\n\n` +
            `Estamos sentindo sua falta por aqui! 😢\n\n` +
            `Já fazem alguns dias que você não estuda. Que tal voltar e continuar seu progresso?\n\n` +
            `Digite /menu para recomeçar. Vamos lá! 💪`;

          await tg.sendText(aluno.telegram_id, message);
        } catch (error) {
          console.error(`Error sending inactivity reminder to ${aluno.telegram_id}:`, error.message);
        }
      }

      console.log('[Scheduler] Inactivity check completed');
    } catch (error) {
      console.error('[Scheduler] Error in inactivity check task:', error);
    }
  });

  console.log('Inactivity check scheduled for 18:00 BRT');
}

module.exports = { startScheduler };
