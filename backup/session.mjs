import { BackupError } from './github.mjs';

const utf8 = new TextEncoder();
const base64 = bytes => btoa(String.fromCharCode(...bytes));
const decode = text => Uint8Array.from(atob(text), c=>c.charCodeAt(0));

// Bind the credentials to this deployment and this login. A delayed refresh
// can replace the session cookie but never the separate login marker.
function params(env, marker, iv) {
  const scope = ['cd1',env.PILOT_ORIGIN,env.PILOT_CLIENT_ID,env.PILOT_USER_ID,marker];
  return {name:'AES-GCM',iv,additionalData:utf8.encode(JSON.stringify(scope))};
}
function key(env) {
  const raw = Uint8Array.from(env.PILOT_SESSION_KEY.match(/../g), pair=>parseInt(pair,16));
  return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
}
export async function seal(env, marker, token, now, expires) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = utf8.encode(JSON.stringify({access:token.access_token,refresh:token.refresh_token,
    renew:now+token.expires_in-60,expires}));
  const bytes = await crypto.subtle.encrypt(params(env,marker,iv),await key(env),data);
  const value = base64(iv)+'.'+base64(new Uint8Array(bytes));
  if (value.length>3800) throw new BackupError(502,'Could not fit this session on the device.');
  return value;
}
export async function unseal(env, marker, value, now) {
  if (!marker || !value || value.length>3800) return null;
  const [nonce,body,extra] = value.split('.');
  if (extra!==undefined || nonce.length!==16 || !body) return null;
  const secret = await key(env);
  try {
    const iv=decode(nonce), bytes=decode(body);
    if (iv.length!==12 || nonce!==base64(iv) || body!==base64(bytes)) return null;
    const raw = await crypto.subtle.decrypt(params(env,marker,iv),secret,bytes);
    const data = JSON.parse(new TextDecoder().decode(raw));
    return data.expires>now ? data : null;
  } catch (error) {
    if (error.name==='OperationError' || error.name==='InvalidCharacterError') return null;
    throw error;
  }
}
