// Tela de entrada: e-mail, senha, "Manter conectado" e URL do servidor (recolhida).
import { api } from '../api.js';
import { h } from './dom.js';

/**
 * Mostra a tela de entrada e resolve com a resposta de POST /api/login
 * ({ token, email, name, avatar, expiresAt }) depois que a sessão foi gravada.
 */
export function showLogin({ message = '', kind = 'info' } = {}) {
  return new Promise((resolve) => {
    document.querySelector('.login')?.remove();
    const err = h('p.login-msg' + (message ? '.m-' + kind : ''), { id: 'loginMsg', role: 'alert' }, message);
    const email = h('input', { id: 'lEmail', name: 'email', type: 'email', autocomplete: 'username', inputmode: 'email', required: true, autocapitalize: 'off', spellcheck: false });
    const pass = h('input', { id: 'lPass', name: 'password', type: 'password', autocomplete: 'current-password', required: true });
    const remember = h('input', { id: 'lRemember', name: 'remember', type: 'checkbox', checked: api.remembered });
    const base = h('input', { id: 'lBackend', name: 'backend', type: 'url', autocomplete: 'off', placeholder: 'https://predio-ia.SEU-SUBDOMINIO.workers.dev', value: api.base || '' });
    const srv = h('details.srv', { open: !api.base }, h('summary', {}, 'Servidor (URL do Worker)'),
      h('label.sr-only', { for: 'lBackend' }, 'URL do Worker'), base,
      h('p.hint', {}, 'Só é preciso informar uma vez neste navegador.'));
    const btn = h('button.btn.block', { type: 'submit', id: 'lBtn' }, 'Entrar');

    const form = h('form.login-card.card', { id: 'loginForm', method: 'post', action: '#', autocomplete: 'on', novalidate: true },
      h('div.stripe', { 'aria-hidden': 'true' }),
      h('h1', {}, 'Prédio — Logística, Suprimentos & Planejamento Integrado'),
      h('p.sub', {}, 'Acesso restrito à equipe.'),
      h('label', { for: 'lEmail' }, 'E-mail'), email,
      h('label', { for: 'lPass' }, 'Senha'), pass,
      h('label.check', { for: 'lRemember' }, remember, h('span', {}, 'Manter conectado')),
      h('p.hint.indent', {}, 'Não marque em computador compartilhado.'),
      btn, err, srv);

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      err.className = 'login-msg'; err.textContent = '';
      if (base.value.trim()) api.setBase(base.value);
      if (!api.base) { srv.open = true; fail('Informe a URL do servidor (Worker).', base); return; }
      if (!email.value.trim() || !email.validity.valid) { fail('Informe um e-mail válido.', email); return; }
      if (!pass.value) { fail('Informe a senha.', pass); return; }
      btn.disabled = true; btn.textContent = 'Entrando…';
      try {
        const j = await api.json('POST', '/api/login', { email: email.value.trim(), pass: pass.value, remember: remember.checked });
        if (!j.token) throw new Error('Resposta inesperada do servidor.');
        api.setSession({ token: j.token, remember: remember.checked });
        pass.value = '';
        wrap.remove();
        resolve(j);
      } catch (e) {
        fail(e.status === 401 ? (e.message && !/^Erro 401/.test(e.message) ? e.message : 'E-mail ou senha incorretos.') : e.message, e.status === 401 ? pass : null);
      } finally {
        btn.disabled = false; btn.textContent = 'Entrar';
      }
    });

    function fail(msg, field) {
      err.className = 'login-msg m-crit';
      err.textContent = msg;
      if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); field.addEventListener('input', () => field.removeAttribute('aria-invalid'), { once: true }); }
    }

    const wrap = h('div.login', {}, form);
    document.body.append(wrap);
    setTimeout(() => (api.base ? email : base).focus(), 30);
  });
}
