// ============================================
// GESTOR DE ESTUDOS CS - SERVIDOR PRINCIPAL
// Bot Telegram - Cadernos Sistematizados
// ============================================

require('dotenv').config();
const express = require('express');
const { handleMessage } = require('./flows/handlers');
const { startScheduler } = require('./flows/scheduler');
const { getDb, initDb } = require('./db/connection');
const { init: initSchema } = require('./db/init');
const { seed } = require('./db/seed');
const { setupAdmin } = require('./admin');
const tg = require('./services/telegram');

const app = express();
app.use(express.json());

// Configurar rotas admin
setupAdmin(app);

const PORT = process.env.PORT || 3000;

// ─── Health check ────────────────────────────
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    bot: 'Gestor de Estudos CS (Telegram)',
    version: '2.0.0',
    timestamp: new Date().toISOString()
  });
});

// ─── Telegram Webhook (POST) ─────────────────
// Telegram envia POST com cada mensagem/callback
app.post('/webhook', async (req, res) => {
  // Responde 200 imediatamente (Telegram exige resposta rápida)
  res.sendStatus(200);

  try {
    const update = req.body;

    // Caso 1: Mensagem de texto
    if (update.message) {
      const msg = update.message;
      const chatId = msg.chat.id;
      const text = (msg.text || '').trim();

      if (text) {
        console.log(`📩 ${chatId}: [text] ${text}`);
        await handleMessage(chatId, { type: 'text', text: text });
      }
    }

    // Caso 2: Callback de botão inline
    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = cb.message.chat.id;
      const data = cb.data;

      console.log(`📩 ${chatId}: [callback] ${data}`);

      // Responder o callback (remove "carregando..." do botão)
      await tg.answerCallback(cb.id);

      await handleMessage(chatId, {
        type: 'callback',
        buttonId: data,
        text: data
      });
    }

  } catch (err) {
    console.error('❌ Erro no webhook:', err.message);
  }
});

// ─── Rota para configurar webhook automaticamente ────
app.get('/setup-webhook', async (req, res) => {
  try {
    const baseUrl = req.query.url || `https://${req.hostname}`;
    const webhookUrl = `${baseUrl}/webhook`;

    const result = await tg.setWebhook(webhookUrl);

    res.json({
      success: true,
      webhook_url: webhookUrl,
      telegram_response: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ─── Iniciar servidor ────────────────────────
app.listen(PORT, async () => {
  // Inicializar banco de dados assincronamente
  try {
    await initSchema();

    // Verificar se banco precisa ser populado (sem disciplinas = vazio)
    const db = getDb();
    const result = db.exec("SELECT COUNT(*) FROM disciplinas");
    const count = result.length ? result[0].values[0][0] : 0;

    if (count === 0) {
      await seed();
    }

    console.log('📦 Banco de dados OK');
  } catch (e) {
    console.error('❌ Erro ao iniciar banco:', e.message);
  }

  // Iniciar tarefas agendadas
  startScheduler();

  // Configurar webhook automaticamente se tiver RAILWAY_PUBLIC_DOMAIN ou RENDER_EXTERNAL_URL
  const publicDomain = process.env.RAILWAY_PUBLIC_DOMAIN || process.env.RENDER_EXTERNAL_URL;
  if (publicDomain && process.env.TELEGRAM_BOT_TOKEN) {
    try {
      const baseUrl = publicDomain.startsWith('http') ? publicDomain : `https://${publicDomain}`;
      await tg.setWebhook(`${baseUrl}/webhook`);
      console.log(`🔗 Webhook configurado: ${baseUrl}/webhook`);
    } catch (e) {
      console.error('⚠️ Webhook não configurado automaticamente:', e.message);
    }
  }

  // Verificar se o bot está acessível
  if (process.env.TELEGRAM_BOT_TOKEN) {
    try {
      const me = await tg.getMe();
      console.log(`🤖 Bot: @${me.result.username}`);
    } catch (e) {
      console.error('⚠️ Não foi possível verificar o bot:', e.message);
    }
  }

  console.log(`
╔══════════════════════════════════════════╗
║  🎓 GESTOR DE ESTUDOS CS                ║
║  Bot Telegram - Cadernos Sistematizados  ║
║  Servidor rodando na porta ${PORT}          ║
╚══════════════════════════════════════════╝
  `);
});
