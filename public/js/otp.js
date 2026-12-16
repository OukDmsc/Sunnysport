import { h, api, toast } from './core.js';
import { t } from './i18n.js';

export function otpWidget({ purpose = 'login', verifyPhone = false, withPassword = false, onVerified, title, initialPhone = '', initialNotice = '', initialDevCode = '' }) {
  const requestPath = verifyPhone ? '/api/auth/phone/request' : '/api/auth/otp/request';
  const verifyPath = verifyPhone ? '/api/auth/phone/verify' : '/api/auth/otp/verify';

  const phoneInput = h('input', {
    name: 'phone', type: 'tel', required: true, placeholder: '+856 20 1234 5678',
    autocomplete: 'tel', 'aria-label': t('Phone number')
  });
  const codeInput = h('input', {
    name: 'code', inputmode: 'numeric', pattern: '[0-9]{6}', maxlength: 6, required: true,
    placeholder: '123456', autocomplete: 'one-time-code', 'aria-label': t('6-digit code')
  });
  const newPassword = withPassword
    ? h('input', { name: 'newPassword', type: 'password', minlength: 8, required: true, placeholder: t('New password'), autocomplete: 'new-password' })
    : null;
  const notice = h('div', { class: 'notice', hidden: !initialNotice });
  if (initialNotice) {
    notice.replaceChildren(
      h('p', {}, initialNotice),
      initialDevCode ? h('p', {}, `${t('Test code')}: `, h('strong', {}, initialDevCode)) : null
    );
  }
  const error = h('p', { class: 'form-error', role: 'alert' });
  const send = h('button', { class: 'btn btn-ghost', type: 'button' }, t('Send code'));
  const verifyRow = h('div', { class: 'otp-verify', hidden: !initialPhone },
    codeInput,
    newPassword,
    h('button', { class: 'btn btn-primary', type: 'submit' }, t('Verify code'))
  );

  if (initialPhone) {
    phoneInput.value = initialPhone;
  }
  const form = h('form', { class: 'form otp-widget' },
    title ? h('h3', {}, title) : null,
    initialPhone ? h('p', { class: 'muted small' }, `Recovery phone: ${initialPhone}`) : h('div', { class: 'otp-phone-row' }, phoneInput, send),
    verifyRow,
    notice,
    error
  );

  send.addEventListener('click', async () => {
    error.textContent = '';
    if (!phoneInput.reportValidity()) return;
    send.disabled = true;
    try {
      const body = verifyPhone ? { phone: phoneInput.value } : { phone: phoneInput.value, purpose };
      const data = await api(requestPath, { method: 'POST', body });
      verifyRow.hidden = false;
      notice.hidden = false;
      notice.replaceChildren(
        h('p', {}, data.message),
        data.devCode ? h('p', {}, `${t('Test code')}: `, h('strong', {}, data.devCode)) : null,
        !data.devCode ? h('p', { class: 'muted small' }, t('If you do not receive the SMS, contact the club to configure Infobip.')) : null
      );
      toast(data.devCode ? t('SMS not configured - use the test code shown.') : t('Code sent.'),
        data.devCode ? 'info' : 'success');
    } catch (err) {
      error.textContent = err.message;
    }
    send.disabled = false;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    const submit = form.querySelector('button[type=submit]');
    submit.disabled = true;
    try {
      const body = verifyPhone
        ? { phone: phoneInput.value, code: codeInput.value }
        : {
            phone: phoneInput.value,
            code: codeInput.value,
            purpose,
            ...(withPassword ? { newPassword: newPassword.value } : {})
          };
      const data = await api(verifyPath, { method: 'POST', body });
      await onVerified?.(data);
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
    }
  });

  return form;
}
