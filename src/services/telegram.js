/**
 * Telegram Bot API Service
 * Handles all communication with Telegram
 * API Docs: https://core.telegram.org/bots/api
 *
 * 100% GRÁTIS - sem limite de mensagens!
 */

const axios = require('axios');

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const API_BASE = `https://api.telegram.org/bot${BOT_TOKEN}`;

/**
 * Send a plain text message
 * Telegram limit: 4096 characters per message
 * Supports Markdown: *bold*, _italic_, `code`, ```pre```
 *
 * @param {string|number} chatId - Telegram chat ID
 * @param {string} text - Message text (MarkdownV2 or plain)
 * @returns {Promise<object>} API response
 */
async function sendText(chatId, text) {
  try {
    if (!text || text.trim().length === 0) {
      throw new Error('Text message cannot be empty');
    }

    const MAX_CHARS = 4096;
    const messages = [];

    if (text.length > MAX_CHARS) {
      let remaining = text;
      while (remaining.length > 0) {
        messages.push(remaining.substring(0, MAX_CHARS));
        remaining = remaining.substring(MAX_CHARS);
      }
    } else {
      messages.push(text);
    }

    const results = [];
    for (const message of messages) {
      const response = await axios.post(`${API_BASE}/sendMessage`, {
        chat_id: chatId,
        text: message,
        parse_mode: 'Markdown',
      });
      results.push(response.data);
    }

    return results.length === 1 ? results[0] : results;
  } catch (error) {
    // Se falhar com Markdown, tentar sem formatação
    if (error.response && error.response.data && error.response.data.description &&
        error.response.data.description.includes("can't parse")) {
      try {
        const response = await axios.post(`${API_BASE}/sendMessage`, {
          chat_id: chatId,
          text: text,
        });
        return response.data;
      } catch (retryError) {
        console.error('Error sending text message (retry):', retryError.message);
        throw retryError;
      }
    }
    console.error('Error sending text message:', error.message);
    throw error;
  }
}

/**
 * Send a message with inline keyboard buttons
 * Telegram supports up to 8 buttons per row, unlimited rows
 *
 * @param {string|number} chatId - Telegram chat ID
 * @param {string} bodyText - Message text
 * @param {Array<{id: string, title: string}>} buttons - Array of buttons
 * @returns {Promise<object>} API response
 */
async function sendButtons(chatId, bodyText, buttons) {
  try {
    if (!Array.isArray(buttons) || buttons.length === 0) {
      throw new Error('Buttons array cannot be empty');
    }

    // Cada botão em uma linha separada para melhor visualização
    const inlineKeyboard = buttons.map((btn) => {
      if (!btn.id || !btn.title) {
        throw new Error('Each button must have id and title');
      }
      return [{
        text: btn.title,
        callback_data: btn.id,
      }];
    });

    const text = bodyText && bodyText.trim().length > 0
      ? bodyText
      : 'Escolha uma opção:';

    const response = await axios.post(`${API_BASE}/sendMessage`, {
      chat_id: chatId,
      text: text,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: inlineKeyboard,
      },
    });

    return response.data;
  } catch (error) {
    // Se falhar com Markdown, tentar sem
    if (error.response && error.response.data && error.response.data.description &&
        error.response.data.description.includes("can't parse")) {
      try {
        const text = bodyText && bodyText.trim().length > 0 ? bodyText : 'Escolha uma opção:';
        const inlineKeyboard = buttons.map((btn) => [{
          text: btn.title,
          callback_data: btn.id,
        }]);
        const response = await axios.post(`${API_BASE}/sendMessage`, {
          chat_id: chatId,
          text: text,
          reply_markup: { inline_keyboard: inlineKeyboard },
        });
        return response.data;
      } catch (retryError) {
        console.error('Error sending buttons (retry):', retryError.message);
        throw retryError;
      }
    }
    console.error('Error sending button message:', error.message);
    throw error;
  }
}

/**
 * Send a message with a list of options (simulated via inline keyboard)
 * Telegram doesn't have WhatsApp-style lists, so we use multi-row inline keyboard
 *
 * @param {string|number} chatId - Telegram chat ID
 * @param {string} bodyText - Message text
 * @param {Array<{id: string, title: string, description?: string}>} items - List items
 * @returns {Promise<object>} API response
 */
async function sendList(chatId, bodyText, items) {
  try {
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Items array cannot be empty');
    }

    // Cada item em uma linha
    const inlineKeyboard = items.map((item) => {
      if (!item.id || !item.title) {
        throw new Error('Each item must have id and title');
      }
      const label = item.description
        ? `${item.title} — ${item.description}`
        : item.title;
      return [{
        text: label.substring(0, 64), // Telegram limit: 64 chars per button text
        callback_data: item.id,
      }];
    });

    const response = await axios.post(`${API_BASE}/sendMessage`, {
      chat_id: chatId,
      text: bodyText || 'Escolha uma opção:',
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: inlineKeyboard,
      },
    });

    return response.data;
  } catch (error) {
    if (error.response && error.response.data && error.response.data.description &&
        error.response.data.description.includes("can't parse")) {
      try {
        const inlineKeyboard = items.map((item) => [{
          text: (item.description ? `${item.title} — ${item.description}` : item.title).substring(0, 64),
          callback_data: item.id,
        }]);
        const response = await axios.post(`${API_BASE}/sendMessage`, {
          chat_id: chatId,
          text: bodyText || 'Escolha uma opção:',
          reply_markup: { inline_keyboard: inlineKeyboard },
        });
        return response.data;
      } catch (retryError) {
        console.error('Error sending list (retry):', retryError.message);
        throw retryError;
      }
    }
    console.error('Error sending list message:', error.message);
    throw error;
  }
}

/**
 * Answer a callback query (removes "loading" indicator on button)
 *
 * @param {string} callbackQueryId - Callback query ID from Telegram
 * @param {string} [text] - Optional notification text
 * @returns {Promise<object>} API response
 */
async function answerCallback(callbackQueryId, text = '') {
  try {
    const response = await axios.post(`${API_BASE}/answerCallbackQuery`, {
      callback_query_id: callbackQueryId,
      text: text,
    });
    return response.data;
  } catch (error) {
    console.error('Error answering callback:', error.message);
    // Não re-throw — não é crítico
  }
}

/**
 * Set webhook URL for the bot
 *
 * @param {string} url - Webhook URL (must be HTTPS)
 * @returns {Promise<object>} API response
 */
async function setWebhook(url) {
  try {
    const response = await axios.post(`${API_BASE}/setWebhook`, {
      url: url,
      allowed_updates: ['message', 'callback_query'],
    });
    console.log('Webhook set:', response.data);
    return response.data;
  } catch (error) {
    console.error('Error setting webhook:', error.message);
    throw error;
  }
}

/**
 * Get bot info
 * @returns {Promise<object>} Bot user object
 */
async function getMe() {
  try {
    const response = await axios.get(`${API_BASE}/getMe`);
    return response.data;
  } catch (error) {
    console.error('Error getting bot info:', error.message);
    throw error;
  }
}

/**
 * Format a diagnostic result for display
 * Uses emojis for performance levels
 *
 * @param {object} results - Diagnostic results
 * @returns {string} Formatted message
 */
function formatDiagnostic(results) {
  if (!results) return 'Diagnóstico não disponível.';

  const getStatusEmoji = (percentage) => {
    if (percentage < 50) return '🔴';
    if (percentage <= 70) return '🟡';
    return '🟢';
  };

  const getStatusLabel = (percentage) => {
    if (percentage < 50) return 'Crítico';
    if (percentage <= 70) return 'Atenção';
    return 'Bom';
  };

  let message = '*📊 Diagnóstico de Performance*\n\n';

  if (results.percentual !== undefined) {
    const emoji = getStatusEmoji(results.percentual);
    message += `${emoji} *Resultado geral*: ${results.percentual}% (${getStatusLabel(results.percentual)})\n\n`;
  }

  if (results.areas_criticas && results.areas_criticas.length > 0) {
    message += '🔴 *Áreas Críticas:*\n';
    results.areas_criticas.forEach(a => {
      message += `  • ${a.disciplina || a}: ${a.percentual || ''}%\n`;
    });
    message += '\n';
  }

  if (results.areas_atencao && results.areas_atencao.length > 0) {
    message += '🟡 *Áreas de Atenção:*\n';
    results.areas_atencao.forEach(a => {
      message += `  • ${a.disciplina || a}: ${a.percentual || ''}%\n`;
    });
    message += '\n';
  }

  if (results.areas_fortes && results.areas_fortes.length > 0) {
    message += '🟢 *Áreas Fortes:*\n';
    results.areas_fortes.forEach(a => {
      message += `  • ${a.disciplina || a}: ${a.percentual || ''}%\n`;
    });
    message += '\n';
  }

  return message.trim();
}

module.exports = {
  sendText,
  sendButtons,
  sendList,
  answerCallback,
  setWebhook,
  getMe,
  formatDiagnostic,
};
