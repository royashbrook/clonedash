import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {build} from "esbuild";
import assert from "node:assert/strict";
const origin="https://game.test";
const out=await build({entryPoints:["backup/worker.mjs"],bundle:true,format:"esm",write:false});
const bindings={PILOT_CLIENT_ID:"sample",PILOT_CLIENT_SECRET:"fixture",PILOT_SESSION_KEY:"12".repeat(32),PILOT_ORIGIN:origin,PILOT_APP_SLUG:"pilot",PILOT_USER_ID:"7"};
let calls=0;
// Keep GitHub offline while workerd checks fetch options and Set-Cookie handling.
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:out.outputFiles[0].text,compatibilityDate:"2026-09-11",bindings,
outboundService:async req=>{
  const u=new URL(req.url);
  const route={
    "github.com/login/oauth/access_token":{access_token:"fixture-access",refresh_token:"fixture-refresh",expires_in:3600},
    "api.github.com/user":{id:7},
    "api.github.com/user/installations":{total_count:1,installations:[{account:{id:7},id:9,permissions:{contents:"write"},repository_selection:"selected"}]},
    "api.github.com/user/installations/9/repositories":{total_count:1,repositories:[{name:"com.royashbrook.dash",id:88,owner:{id:7,type:"User"},private:true,default_branch:"main"}]}
  }[u.host+u.pathname];
  assert.ok(route);calls++;
  return Response.json(route);
}}));
const ask=(p,init)=>mf.dispatchFetch(origin+"/api/backup/"+p,{redirect:"manual",...init});
try {
  const login=await ask("login",{method:"POST",headers:{origin}});
  assert.equal(login.status,303);
  const state=new URL(login.headers.get("location")).searchParams.get("state");
  const callback=await ask("callback?code=fixture&state="+state,{headers:{cookie:login.headers.get("set-cookie").split(";")[0]}});
  assert.equal(callback.status,303);
  const set=callback.headers.getSetCookie();
  assert.equal(set.length,3);
  const headers={cookie:set.map(v=>v.split(";")[0]).join("; ")};
  const status=await ask("status",{headers});
  assert.deepEqual(await status.json(),{enabled:true,connected:true,binding:"7.88"});
  assert.ok(status.headers.get("cache-control").includes("no-store"));
  assert.equal(calls,4);
  console.log("local workerd: real callback, three cookies, encrypted session read, no-store; 4 simulated github calls")
} finally {await mf.dispose()}
