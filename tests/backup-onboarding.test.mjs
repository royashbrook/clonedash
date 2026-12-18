import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../backup/worker.mjs';
import { encodeBackup } from '../src/backup.ts';
import { readSave } from '../src/library.ts';
import { readSkins } from '../src/skin.ts';
import { LEVELS } from '../src/levels.ts';

// Real callback, encrypted cookies and file handler. Only GitHub is simulated.
function setup(t) {
  const s={grant:false,selection:'selected',repo:null,creates:0,posts:[],file:null,loseReply:false,
    user:7,creation:'write'};
  const origin='https://game.test', env={PILOT_USER_ID:'7',PILOT_ORIGIN:origin,PILOT_APP_SLUG:'test-backup',
    PILOT_CLIENT_ID:'test',PILOT_CLIENT_SECRET:'fixture',PILOT_SESSION_KEY:'12'.repeat(32)};
  let refreshes=0;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const {pathname}=new URL(url);
    assert.equal(options.redirect,'manual');
    if(s.redirect===pathname) return Response.redirect('https://other.test/',307);
    if(pathname==='/login/oauth/access_token') {
      if(options.body.get('grant_type')==='refresh_token'){
        assert.equal(options.body.get('refresh_token'),'fake-refresh'+refreshes);
        refreshes++;
      }
      return Response.json({access_token:'fake-access'+refreshes,refresh_token:'fake-refresh'+refreshes,expires_in:3600});
    }
    if (pathname!=='/user') assert.equal(options.headers.Authorization,'Bearer fake-access'+refreshes);
    if(pathname==='/user') return Response.json({id:s.user});
    if(pathname==='/user/installations') return Response.json({total_count:+s.grant,installations:s.grant?[{
      id:99,account:{id:s.user},repository_selection:s.selection,permissions:{contents:'write',repository_creation:s.creation}}]:[]});
    if(pathname==='/user/installations/99/repositories') return Response.json({
      total_count:+!!s.repo,repositories:s.repo?[s.repo]:[]});
    if(pathname==='/user/repos' && options.method==='POST'){
      const b=JSON.parse(options.body);s.posts.push(b);assert.equal(b.private,true);assert.equal(b.auto_init,true);
      assert.equal(b.name,'com.royashbrook.dash');
      if(s.unselectedCollision) return new Response(null,{status:422});
      assert.equal(s.repo,null,'a second create request must not reach a provisioned vault');
      s.repo={id:101,owner:{id:7,type:'User'},default_branch:'main',full_name:'player/'+b.name,...b};s.creates++;
      if(s.loseReply) throw Error('connection broke after creation');
      return Response.json(s.repo,{status:201});
    }
    if(s.repo && pathname==='/repos/'+s.repo.full_name+'/contents/cube-dash.cdb'){
      if (options.method==='PUT') {
        const b=JSON.parse(options.body);
        s.file={content:b.content,encoding:'base64',size:atob(b.content).length,type:'file',path:'cube-dash.cdb',sha:'a'.repeat(40)};
        return Response.json({content:{sha:s.file.sha}});
      }
      return s.file?Response.json(s.file):new Response(null,{status:404});
    }
    assert.fail('unexpected request: '+pathname);
  });
  const call=(path,init)=>worker.fetch(new Request(origin+'/api/backup/'+path,init),env);
  const start=()=>call('login',{method:'POST',headers:{Origin:origin}});
  const cookie=(res,key)=>res.headers.getSetCookie().find(v=>v.startsWith(key+'=')).split(';')[0];
  const callback=(login,headers={})=>call('callback?code=fake&state='+new URL(login.headers.get('location')).searchParams.get('state'),
    {headers:{...headers,cookie:[cookie(login,'__Host-cd-login'),headers.cookie].filter(Boolean).join('; ')}});
  return {s,call,start,cookie,callback,origin,env};
}
function device(res) {
  return res.headers.getSetCookie().filter(c=>!c.startsWith('__Host-cd-login=')).map(c=>c.split(';')[0]).join('; ');
}
test('empty account → GitHub consent → private repo + file → tablet restores the same file',async t=>{
  const {s,call,start,cookie,callback,origin}=setup(t);
  const grant=await callback(await start());const install=new URL(grant.headers.get('location'));
  assert.equal(install.hostname,'github.com');assert.equal(install.pathname,'/apps/test-backup/installations/new');
  assert.equal(s.creates,0);s.grant=true;
  const consentCookie=cookie(grant,'__Host-cd-login');
  assert.equal((await call('installed?state=bad',{headers:{cookie:consentCookie}})).status,400);
  const resume=await call('installed?state='+install.searchParams.get('state'),{headers:{cookie:consentCookie}});
  const phone=await callback(resume);assert.equal(phone.status,303);const a=device(phone);
  const game=readSave(null,LEVELS.length);game.best={0:77};
  const code=await encodeBackup({game,skins:readSkins(null)},LEVELS.length);
  assert.equal((await call('file',{method:'PUT',headers:{cookie:a,origin,'x-backup-revision':'new'},body:code})).status,200);
  const tablet=await callback(await start());const b=device(tablet);assert.notEqual(a,b);
  assert.equal((await (await call('file',{headers:{cookie:b}})).json()).file.code,code);
  assert.equal(s.posts.length,1);assert.equal(s.creates,1);
});
test('lost create response reuses the private repo, and a substituted id stops the next login',async t=>{
  const {s,start,callback,call}=setup(t);s.grant=true;s.loseReply=true;
  assert.equal((await callback(await start())).status,502);
  const headers={cookie:device(await callback(await start()))};
  s.repo.id++;assert.equal((await call('file',{headers})).status,403);
  assert.equal((await callback(await start(),headers)).status,403);
  s.repo=null;
  assert.equal((await callback(await start(),headers)).status,403);assert.equal(s.creates,1);
});
test('first login adopts a selected existing private Dash repo without replacing its save',async t=>{
  const {s,start,callback,call}=setup(t);s.grant=true;s.creation='read';
  s.repo={id:202,owner:{type:'User',id:7},private:true,name:'com.royashbrook.dash',
    full_name:'player/com.royashbrook.dash',default_branch:'saved',description:'My game'};
  const game=readSave(null,LEVELS.length);game.best={0:84};
  const code=await encodeBackup({game,skins:readSkins(null)},LEVELS.length);
  s.file={path:'cube-dash.cdb',type:'file',size:code.length,sha:'b'.repeat(40),content:btoa(code),encoding:'base64'};
  const login=await callback(await start());assert.equal(login.status,303);
  const read=await call('file',{headers:{cookie:device(login)}});
  assert.deepEqual((await read.json()).file,{code,sha:'b'.repeat(40)});assert.equal(s.posts.length,0);
});
test('a taken but unselected name stops setup without a substitute repo',async t=>{
  const {s,start,callback}=setup(t);s.grant=true;s.unselectedCollision=true;
  assert.equal((await callback(await start())).status,409);assert.equal(s.posts.length,1);
  assert.equal(s.repo,null);assert.equal(s.file,null);
  const page=await callback(await start(),{accept:'text/html'});
  assert.equal(page.status,409);assert.match(await page.text(),/href="\/#backup-account"/);assert.equal(s.file,null);
});
test('declining GitHub consent returns to the game without a session or save',async t=>{
  const {s,start,call,origin,cookie}=setup(t), login=await start();
  const state=new URL(login.headers.get('location')).searchParams.get('state');
  const res=await call('callback?error=access_denied&state='+state,{headers:{cookie:cookie(login,'__Host-cd-login')}});
  assert.equal(res.status,303);assert.equal(res.headers.get('location'),origin+'/#backup-cancelled');
  assert.equal(res.headers.getSetCookie().length,1);assert.match(res.headers.get('set-cookie'),/__Host-cd-login=.*Max-Age=0/);
  assert.equal(s.posts.length,0);assert.equal(s.file,null);
});
test('unexpected owner, blanket permission, missing creation permission and unrelated selection never create',async t=>{
  const {s,start,callback}=setup(t);s.grant=true;s.user=6;
  assert.equal((await callback(await start())).status,403);s.user=7;s.selection='all';
  assert.equal((await callback(await start())).status,403);s.selection='selected';s.creation='read';
  assert.equal((await callback(await start())).status,403);s.creation='write';
  s.repo={id:10,private:true,name:'cube-dash-saves',owner:{type:'User',id:7},default_branch:'main'};
  assert.equal((await callback(await start())).status,409);assert.equal(s.posts.length,0);
});

test('worker stops on a redirect at token exchange, user lookup or repo selection',async t=>{
  const {s,start,callback}=setup(t);
  for(const [path,status] of [['/login/oauth/access_token',502],['/user',403],['/user/installations',502]]){
    s.redirect=path;
    assert.equal((await callback(await start())).status,status);
    assert.equal(s.posts.length,0);
  }
});

test('sealed login is limited to its app, origin, device marker, account and key',async t=>{
  const {s,call,start,callback,cookie,env}=setup(t);s.grant=true;
  const first=await callback(await start()), auth=cookie(first,'__Host-cd-session');
  const dest=cookie(first,'__Host-cd-destination');
  const other=await callback(await start());
  assert.doesNotMatch(device(first),/fake-access|fake-refresh/);
  for(const c of first.headers.getSetCookie()) assert.match(c,/Secure; HttpOnly; SameSite=Lax; Path=\//);
  const read=c=>call('file',{headers:{cookie:c}});
  assert.equal((await read(device(first))).status,200);
  for (const invalid of [auth,dest,auth+'; '+cookie(other,'__Host-cd-destination'),
    auth+'; '+dest.replace('101.','202.'),auth.slice(0,-3)+'!!!; '+dest,
    auth.replace(/\.(.)/,(_,c)=>c==='a'?'.b':'.a')+'; '+dest])
    assert.equal((await read(invalid)).status,401);
  for(const [name,value] of [['PILOT_USER_ID','8'],['PILOT_CLIENT_ID','other'],['PILOT_SESSION_KEY','ab'.repeat(32)]]){
    const before=env[name]; env[name]=value;
    assert.equal((await read(device(first))).status,401); env[name]=before;
  }
  const changed='https://different.test';
  const res=await worker.fetch(new Request(changed+'/api/backup/file',{headers:{cookie:device(first)}}),
    {...env,PILOT_ORIGIN:changed});
  assert.equal(res.status,401);
  env.PILOT_SESSION_KEY='bad';
  assert.equal((await start()).status,503);
});

test('rotation survives a failed read, keeps the original expiry and cannot undo logout',async t=>{
  const {s,call,start,callback,cookie,origin}=setup(t);s.grant=true;
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const first=await callback(await start()), headers={cookie:device(first)};
  const destination=cookie(first,'__Host-cd-destination');
  const file=()=>call('file',{headers});
  now+=3600000;
  s.selection='all';
  const failed=await file();
  assert.equal(failed.status,403);
  const rotated=cookie(failed,'__Host-cd-session');
  assert.notEqual(rotated,cookie(first,'__Host-cd-session'));
  assert.equal(failed.headers.getSetCookie().length,1);
  assert.match(failed.headers.get('set-cookie'),/Max-Age=2588400$/);
  headers.cookie=rotated+'; '+destination;
  s.selection='selected';
  assert.equal((await file()).status,200);
  now+=3600000;
  const delayed=await file();
  assert.equal(delayed.status,200);
  const late=cookie(delayed,'__Host-cd-session');
  const logout=await call('logout',{method:'POST',headers:{...headers,origin}});
  assert.equal(cookie(logout,'__Host-cd-session'),'__Host-cd-session=');
  assert.equal(cookie(logout,'__Host-cd-login'),'__Host-cd-login=');
  headers.cookie=late+'; '+cookie(logout,'__Host-cd-destination');
  assert.equal((await file()).status,401);
  s.repo.id++;
  assert.equal((await callback(await start(),headers)).status,403);
  headers.cookie=late+'; '+destination;
  now+=(30*86400-7200)*1000;
  assert.equal((await file()).status,401);
  assert.equal((await (await call('status',{headers})).json()).connected,false);
});
