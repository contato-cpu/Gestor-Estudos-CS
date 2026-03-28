/**
 * Session Manager
 * In-memory session storage for tracking user conversation state
 * Sessions are reset on bot restart (acceptable behavior - user can restart flows)
 */

const sessions = new Map();

/**
 * Session state enum:
 * 'menu' - main menu
 * 'onboarding_nome' - waiting for user name
 * 'onboarding_tribunal' - waiting for tribunal selection
 * 'onboarding_horas' - waiting for study hours
 * 'quiz_active' - in the middle of a quiz
 * 'quiz_waiting_answer' - waiting for quiz answer
 * 'study_active' - studying a block
 * 'awaiting_text' - waiting for free text input
 */

/**
 * Get or create a session for a WhatsApp user
 * @param {string} whatsapp - User's WhatsApp number (e.g., "5511999999999")
 * @returns {Object} Session data
 */
function getSession(whatsapp) {
  if (!sessions.has(whatsapp)) {
    sessions.set(whatsapp, {
      state: 'menu',
      quizSessaoId: null,
      quizQuestoes: [],
      quizIndex: 0,
      alunoId: null,
      tempData: {}
    });
  }
  return sessions.get(whatsapp);
}

/**
 * Update a user's session
 * @param {string} whatsapp - User's WhatsApp number
 * @param {Object} data - Partial session data to merge
 */
function setSession(whatsapp, data) {
  const current = getSession(whatsapp);
  sessions.set(whatsapp, { ...current, ...data });
}

/**
 * Clear a user's session (e.g., on logout)
 * @param {string} whatsapp - User's WhatsApp number
 */
function clearSession(whatsapp) {
  sessions.delete(whatsapp);
}

module.exports = { getSession, setSession, clearSession };
