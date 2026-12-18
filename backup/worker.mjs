import { vault, BackupError, boundedText } from './github.mjs';
import { MAX_SAVE_TEXT } from '../src/transfer.ts';
import { seal, unseal } from './session.mjs';

const destination = '__Host-cd-destination';
const pinLifetime = 365 * 86400;
const prefix = '/api/backup/', session = '__Host-cd-session', flow = '__Host-cd-login';
const age = 30 * 86400;
const opaque = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
const hash = async value => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest(
  'SHA-256', new TextEncoder().encode(value))))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
const cookie = (name, value, seconds) => name + '=' + value + '; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + seconds;
function getCookie(req, name) {
  return (req.headers.get('cookie') || '').split(/;\s*/).find(v => v.startsWith(name + '='))?.slice(name.length + 1);
}
function reply(data, status = 200) {
  return Response.json(data, {status, headers:{'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer'}});
}
function redirect(url, ...cookies) {
  const headers = new Headers({Location:url, 'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, {status:303, headers});
}
async function exchange(env, fields) {
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method:'POST', redirect:'manual', headers:{Accept:'application/json'},
    body:new URLSearchParams({client_id:env.PILOT_CLIENT_ID, client_secret:env.PILOT_CLIENT_SECRET, ...fields}),
  });
  if (!res.ok) throw new BackupError(502,'GitHub could not complete sign-in.');
  const body = JSON.parse(await boundedText(res, 16384));
  if (!body.access_token || !body.refresh_token || !Number.isSafeInteger(body.expires_in) || body.expires_in<=60)
    throw new BackupError(401, 'Please sign in again.');
  return body;
}
async function account(req, env, changes) {
  const url = new URL(req.url), path = url.pathname.slice(prefix.length);
  const now = Math.floor(Date.now()/1000);
  if (!env.PILOT_CLIENT_ID || !env.PILOT_CLIENT_SECRET || !/^[0-9a-f]{64}$/i.test(env.PILOT_SESSION_KEY ?? '') ||
      !/^[1-9]\d*$/.test(env.PILOT_USER_ID) || !/^[a-z0-9-]+$/.test(env.PILOT_APP_SLUG ?? '') ||
      url.protocol!=='https:' || env.PILOT_ORIGIN !== url.origin)
    return reply({enabled:false}, 503);
  const callback = env.PILOT_ORIGIN + prefix + 'callback';
  const marker = getCookie(req,destination);
  const repo = Number(marker?.split('.')[0]);
  if (req.method !== 'GET' && req.headers.get('origin') !== url.origin) return reply({},403);
  const afterGrant = path === 'installed' && req.method === 'GET';
  if ((path === 'login' && req.method === 'POST') || afterGrant) {
    if (afterGrant && (!url.searchParams.get('state') ||
        getCookie(req,flow) !== 'install.' + url.searchParams.get('state')))
      return reply({error:'Approval expired. Return to Account to sign in again.'},400);
    const state = opaque(), verifier = opaque();
    const auth = new URL('https://github.com/login/oauth/authorize');
    auth.search = new URLSearchParams({client_id:env.PILOT_CLIENT_ID, redirect_uri:callback,
      scope:'offline_access',state, code_challenge_method:'S256', code_challenge:await hash(verifier)}).toString();
    return redirect(auth.href, cookie(flow,state+'.'+verifier+(afterGrant?'.granted':''),600));
  }
  if (path === 'callback' && req.method === 'GET') {
    const [state, verifier, stage] = (getCookie(req,flow)||'').split('.');
    if (!/^[a-f0-9]{64}$/.test(state) || !verifier || state !== url.searchParams.get('state'))
      return reply({error:'Login expired or cancelled. Return to the game and try again.'},400);
    if (url.searchParams.get('error') === 'access_denied')
      return redirect(url.origin+'/#backup-cancelled',cookie(flow,'',0));
    if (!url.searchParams.get('code')) return reply({error:'Missing sign-in approval.'},400);
    const token = await exchange(env,{code:url.searchParams.get('code'),redirect_uri:callback,code_verifier:verifier});
    const who = await fetch('https://api.github.com/user',{redirect:'manual',
      headers:{Authorization:'Bearer '+token.access_token,'User-Agent':'cube-dash-backup'}});
    const user = who.ok && (JSON.parse(await boundedText(who,32768))).id;
    if (user !== Number(env.PILOT_USER_ID))
      throw new BackupError(403,'This account is not in the private pilot.');
    // A remembered ID can only restrict a fresh GitHub grant, never grant access.
    if (marker!==undefined && (!Number.isSafeInteger(repo) || repo<=0))
      throw new BackupError(403,'Invalid backup destination.');
    const dest = await vault({user,repo},token.access_token).provision();
    if (!dest) {
      if (stage === 'granted') throw new BackupError(403,'GitHub has not granted private backup access.');
      const next = opaque();
      return redirect('https://github.com/apps/'+env.PILOT_APP_SLUG+'/installations/new?state='+next,
        cookie(flow,'install.'+next,600));
    }
    const next = dest+'.'+opaque();
    const encrypted = await seal(env,next,token,now,now+age);
    return redirect(url.origin+'/#backup-account',cookie(flow,'',0),
      cookie(destination,next,pinLifetime),cookie(session,encrypted,age));
  }
  if (path === 'logout' && req.method === 'POST') {
    const out = reply({connected:false});
    out.headers.append('Set-Cookie',cookie(session,'',0));
    out.headers.append('Set-Cookie',cookie(flow,'',0));
    if (Number.isSafeInteger(repo) && repo>0)
      out.headers.append('Set-Cookie',cookie(destination,String(repo),pinLifetime));
    return out;
  }
  const row = await unseal(env,marker,getCookie(req,session),now);
  const user = Number(env.PILOT_USER_ID);
  if (path === 'status' && req.method === 'GET') return reply({enabled:true,connected:!!row,
    ...(row ? {binding:user+'.'+repo} : {})});
  if (!row) return reply({error:'Please sign in.'},401);
  if (path !== 'file' || !['GET','PUT'].includes(req.method)) return reply({},404);
  const base = req.headers.get('x-backup-revision');
  if (req.method==='PUT' && !base) return reply({error:'Missing device revision.'},428);
  if (row.renew <= now) {
    const token = await exchange(env,{grant_type:'refresh_token',refresh_token:row.refresh});
    // GitHub consumes the refresh token even if the following write conflicts.
    const encrypted = await seal(env,marker,token,now,row.expires);
    changes.session = cookie(session,encrypted,row.expires-now);
    row.access = token.access_token;
  }
  const store = vault({user,repo},row.access);
  if (req.method === 'GET') return reply({file:await store.read()});
  const code = await boundedText(req, MAX_SAVE_TEXT);
  return reply({sha:await store.write(code,base === 'new' ? null : base)});
}
export default {async fetch(req, env) {
  if (!new URL(req.url).pathname.startsWith(prefix)) return env.ASSETS.fetch(req);
  const changes = {};
  const response = await handle(req,env,changes);
  if (changes.session) response.headers.append('Set-Cookie',changes.session);
  return response;
}};
async function handle(req,env,changes) {
  try { return await account(req,env,changes); }
  catch (error) {
    if (new URL(req.url).pathname === prefix+'callback' && req.headers.get('accept')?.includes('text/html')) {
      const status=error instanceof BackupError ? error.status : 502;
      return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cube Dash backup</title><h1>Backup not connected</h1><p>Your device save has not changed. If you already have a private com.royashbrook.dash repository, select only that repo in the GitHub installation settings.</p><p><a href="/#backup-account">Return to Cube Dash</a> to retry or play without backup.</p>',{
        status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
          'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",'Set-Cookie':cookie(flow,'',0)}});
    }
    return reply({error:error instanceof BackupError ? error.message : 'Backup unavailable. Your device save is unchanged.'},
      error instanceof BackupError ? error.status : 502);
  }
}
