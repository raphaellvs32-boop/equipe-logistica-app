// Transforma a senha em sal + hash NO NAVEGADOR (PBKDF2), igual a tools/gerar-usuario.html.
// A senha em texto puro nunca é enviada ao servidor; o Worker recebe só { s, i, h }.
const ITER = 10000;
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));

export async function hashPassword(pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256);
  return { s: b64(salt), i: ITER, h: b64(new Uint8Array(bits)) };
}
