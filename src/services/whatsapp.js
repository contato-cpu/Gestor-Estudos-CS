const axios = require('axios');

const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const WHATSAPP_PHONE_ID = process.env.WHATSAPP_PHONE_ID;

const API_BASE_URL = `https://graph.facebook.com/v21.0/${WHATSAPP_PHONE_ID}/messages`;

const axiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    Authorization: `Bearer ${WHATSAPP_TOKEN}`,
    'Content-Type': 'application/json',
  },
});

/**
 * Send a plain text message
 * WhatsApp limit: 4096 characters. Messages longer than this limit are split into multiple messages.
 * Supports formatting: *bold*, _italic_, ~strikethrough~, ```monospace```
 *
 * @param {string} to - Recipient phone number (with country code, no spaces/dashes)
 * @param {string} text - Message text
 * @returns {Promise<object>} API response
 */
async function sendText(to, text) {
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
      const response = await axiosInstance.post('', {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: {
          preview_url: false,
          body: message,
        },
      });
      results.push(response.data);
    }

    return results.length === 1 ? results[0] : results;
  } catch (error) {
    console.error('Error sending text message:', error.message);
    throw error;
  }
}

/**
 * Send an interactive button message
 * Max 3 buttons, each with id and title (max 20 chars)
 *
 * @param {string} to - Recipient phone number
 * @param {string} bodyText - Body text of the message
 * @param {Array<{id: string, title: string}>} buttons - Array of buttons (max 3)
 * @returns {Promise<object>} API response
 */
async function sendButtons(to, bodyText, buttons) {
  try {
    if (!bodyText || bodyText.trim().length === 0) {
      throw new Error('Body text cannot be empty');
    }

    if (!Array.isArray(buttons) || buttons.length === 0) {
      throw new Error('Buttons array cannot be empty');
    }

    if (buttons.length > 3) {
      throw new Error('Maximum 3 buttons allowed');
    }

    const formattedButtons = buttons.map((btn) => {
      if (!btn.id || !btn.title) {
        throw new Error('Each button must have id and title');
      }
      if (btn.title.length > 20) {
        throw new Error(`Button title "${btn.title}" exceeds 20 character limit`);
      }
      return {
        type: 'reply',
        reply: {
          id: btn.id,
          title: btn.title,
        },
      };
    });

    const response = await axiosInstance.post('', {
      messaging_product: 'whatsapp',
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: {
          text: bodyText,
        },
        action: {
          buttons: formattedButtons,
        },
      },
    });

    return response.data;
  } catch (error) {
    console.error('Error sending button message:', error.message);
    throw error;
  }
}

/**
 * Send an interactive list message
 * Max 10 items per section
 *
 * @param {string} to - Recipient phone number
 * @param {string} bodyText - Body text of the message
 * @param {string} buttonText - Text displayed on the button (max 20 chars)
 * @param {Array<{title: string, rows: Array<{id: string, title: string, description?: string}>}>} sections - Array of sections
 * @returns {Promise<object>} API response
 */
async function sendList(to, bodyText, buttonText, sections) {
  try {
    if (!bodyText || bodyText.trim().length === 0) {
      throw new Error('Body text cannot be empty');
    }

    if (!buttonText || buttonText.trim().length === 0) {
      throw new Error('Button text cannot be empty');
    }

    if (buttonText.length > 20) {
      throw new Error('Button text exceeds 20 character limit');
    }

    if (!Array.isArray(sections) || sections.length === 0) {
      throw new Error('Sections array cannot be empty');
    }

    const formattedSections = sections.map((section) => {
      if (!section.title || !Array.isArray(section.rows)) {
        throw new Error('Each section must have title and rows array');
      }

      if (section.rows.length > 10) {
        throw new Error(`Section "${section.title}" exceeds 10 items limit`);
      }

      const rows = section.rows.map((row) => {
        if (!row.id || !row.title) {
          throw new Error('Each row must have id and title');
        }
        return {
          id: row.id,
          title: row.title,
          description: row.description || '',
        };
      });

      return {
        title: section.title,
        rows,
      };
    });

    const response = await axiosInstance.post('', {
      messaging_product: 'whatsapp',
      to,
      type: 'interactive',
      interactive: {
        type: 'list',
        body: {
          text: bodyText,
        },
        action: {
          button: buttonText,
          sections: formattedSections,
        },
      },
    });

    return response.data;
  } catch (error) {
    console.error('Error sending list message:', error.message);
    throw error;
  }
}

/**
 * Send a reaction to a message
 *
 * @param {string} to - Recipient phone number
 * @param {string} messageId - ID of the message to react to
 * @param {string} emoji - Emoji to send as reaction
 * @returns {Promise<object>} API response
 */
async function sendReaction(to, messageId, emoji) {
  try {
    if (!messageId || messageId.trim().length === 0) {
      throw new Error('Message ID cannot be empty');
    }

    if (!emoji || emoji.trim().length === 0) {
      throw new Error('Emoji cannot be empty');
    }

    const response = await axiosInstance.post('', {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'reaction',
      reaction: {
        message_id: messageId,
        emoji,
      },
    });

    return response.data;
  } catch (error) {
    console.error('Error sending reaction:', error.message);
    throw error;
  }
}

/**
 * Mark a message as read (blue ticks)
 *
 * @param {string} to - Recipient phone number
 * @param {string} messageId - ID of the message to mark as read
 * @returns {Promise<object>} API response
 */
async function markAsRead(to, messageId) {
  try {
    if (!messageId || messageId.trim().length === 0) {
      throw new Error('Message ID cannot be empty');
    }

    const response = await axiosInstance.post('', {
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: messageId,
    });

    return response.data;
  } catch (error) {
    console.error('Error marking message as read:', error.message);
    throw error;
  }
}

/**
 * Format a diagnostic object into a WhatsApp-friendly text message
 * Uses emojis for performance levels:
 * - 🔴 < 50% (Crítico)
 * - 🟡 50-70% (Atenção)
 * - 🟢 > 70% (Bom)
 *
 * @param {object} results - Diagnostic results object
 * @returns {string} Formatted message for WhatsApp
 */
function formatDiagnostic(results) {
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

  let message = '*Diagnóstico de Performance*\n\n';

  if (results.cpu !== undefined) {
    const emoji = getStatusEmoji(results.cpu);
    const status = getStatusLabel(results.cpu);
    message += `${emoji} *CPU*: ${results.cpu}% (${status})\n`;
  }

  if (results.memory !== undefined) {
    const emoji = getStatusEmoji(results.memory);
    const status = getStatusLabel(results.memory);
    message += `${emoji} *Memória*: ${results.memory}% (${status})\n`;
  }

  if (results.disk !== undefined) {
    const emoji = getStatusEmoji(results.disk);
    const status = getStatusLabel(results.disk);
    message += `${emoji} *Disco*: ${results.disk}% (${status})\n`;
  }

  if (results.network !== undefined) {
    const emoji = getStatusEmoji(results.network);
    const status = getStatusLabel(results.network);
    message += `${emoji} *Rede*: ${results.network}% (${status})\n`;
  }

  if (results.uptime !== undefined) {
    message += `⏱️ *Uptime*: ${results.uptime}\n`;
  }

  if (results.timestamp !== undefined) {
    message += `🕐 *Atualizado em*: ${results.timestamp}\n`;
  }

  return message.trim();
}

module.exports = {
  sendText,
  sendButtons,
  sendList,
  sendReaction,
  markAsRead,
  formatDiagnostic,
};
