export function telegramConfigured() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

export async function sendTelegramAlert(message) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return false;

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: message }),
      signal: AbortSignal.timeout(5_000)
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok) {
      console.error('[telegram] send failed with status', response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error('[telegram] send failed', error?.name || 'request error');
    return false;
  }
}