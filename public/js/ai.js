import { h, api, state } from './core.js';
import { getLang, t } from './i18n.js';

let panel = null;
let log = null;
let input = null;
let suggestions = null;
let launcher = null;
const messages = [];

const WELCOME = "Hi! I'm Sunny AI ☀ I can help with pitch booking, the shop, teams, players, accounts and social links. What do you need?";
const DEFAULT_SUGGESTIONS = ['How do I book a pitch?', 'What is in the shop?', 'How do teams work?', 'I forgot my password'];

function addMessage(role, text) {
  messages.push({ role, text });
  const bubble = h('div', { class: `ai-msg ${role}` }, h('div', { class: 'ai-bubble' }, text));
  log.append(bubble);
  log.scrollTop = log.scrollHeight;
  return bubble;
}

function renderSuggestions(list) {
  suggestions.replaceChildren(...list.slice(0, 4).map((text) => h('button', {
    class: 'ai-chip', type: 'button', onclick: () => { input.value = text; send(); }
  }, text)));
}

async function send(event) {
  event?.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  addMessage('user', text);
  const typing = h('div', { class: 'ai-msg bot' }, h('div', { class: 'ai-bubble typing' }, h('span', {}, '·'), h('span', {}, '·'), h('span', {}, '·')));
  log.append(typing);
  log.scrollTop = log.scrollHeight;
  try {
    const data = await api('/api/ai/chat', { method: 'POST', body: { message: text, lang: getLang() } });
    typing.remove();
    addMessage('bot', data.reply);
    renderSuggestions(data.suggestions || DEFAULT_SUGGESTIONS);
  } catch (err) {
    typing.remove();
    addMessage('bot', t('Sorry, I could not answer that: {error}', { error: err.message }));
  }
}

export function openAI() {
  if (!panel) return;
  panel.hidden = false;
  launcher?.setAttribute('aria-expanded', 'true');
  document.body.classList.add('ai-open');
  if (!messages.length) {
    addMessage('bot', WELCOME);
    renderSuggestions(DEFAULT_SUGGESTIONS);
  }
  setTimeout(() => input?.focus(), 50);
}

export function closeAI() {
  if (!panel) return;
  panel.hidden = true;
  launcher?.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('ai-open');
}

const toggleAI = () => (panel?.hidden ? openAI() : closeAI());

export function mountAI() {
  const root = document.getElementById('ai-root');
  log = h('div', { class: 'ai-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' });
  input = h('input', { class: 'ai-input', placeholder: 'Ask about pitches, shop, teams…', 'aria-label': 'Message Sunny AI', autocomplete: 'off' });
  suggestions = h('div', { class: 'ai-suggestions' });
  const form = h('form', { class: 'ai-form', onsubmit: send },
    input,
    h('button', { class: 'btn btn-primary', type: 'submit', 'aria-label': 'Send message' }, '➤')
  );
  panel = h('section', { class: 'ai-panel', hidden: true, 'aria-label': 'Sunny AI assistant' },
    h('header', { class: 'ai-head' },
      h('div', { class: 'ai-brand' },
        h('span', { class: 'ai-orb', 'aria-hidden': 'true' }, '☀'),
        h('div', {},
          h('strong', {}, 'Sunny AI'),
          h('span', { class: 'muted small block' }, state.config.aiMode === 'llm' ? 'Powered by club AI' : 'Club helper · instant answers')
        )
      ),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close assistant', onclick: closeAI }, '✕')
    ),
    log,
    suggestions,
    form
  );
  launcher = h('button', {
    class: 'ai-launcher', type: 'button', 'aria-label': 'Open Sunny AI', 'aria-expanded': 'false', onclick: toggleAI
  }, h('span', { class: 'ai-launcher-icon', 'aria-hidden': 'true' }, '🤖'), h('span', { class: 'ai-launcher-label' }, 'Ask Sunny'));
  root.replaceChildren(launcher, panel);
}
