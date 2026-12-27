import {createServer} from 'node:https';
import {randomBytes,generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import qr from 'qrcode';
import * as phone from './phone.mjs';
const {APP,shot,find,tap,shell,sleep,has,openLink,adb} = phone;
const user={id:'river',name:'River',email:'river@example.invalid',createdAt:new Date().toISOString()};
const token=randomBytes(32).toString('hex');
const publicKey=generateKeyPairSync('x25519').publicKey.export({format:'jwk'}).x;
const id=randomBytes(24).toString('base64url');
const code='progressgraph:signin?v=1&i='+id+'&k='+publicKey;
const field=index=>phone.focus(async()=> (await phone.nodes()).filter(n=>n.type.endsWith("EditText"))[index]);
const go=path=>openLink('progressgraph-staging:///'+path);
let profile=null, links=[], logins=0, answers=0;
function request(name, lifetime=600000) {
  return {
    id:randomBytes(16).toString('hex'), publicKey, name,
    createdAt:new Date().toISOString(), expiresAt:new Date(Date.now()+lifetime).toISOString(),
  };
}
async function resume() {
  await shell('input keyevent KEYCODE_HOME');
  await sleep(1500);
  await phone.launch();
}
const server=createServer({key:readFileSync('local.key'),cert:readFileSync('local.crt')},async(req,res)=>{
  const path=req.url.split('?')[0].slice(4);
  const chunks=[];
  for await(const b of req) chunks.push(b);
  const input=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{};
  function reply(data,status=200){res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data))}
  if(path==='/auth/login'){logins++;return reply({token,user})}
  if(path==='/auth/me')return reply({user});
  if(path==='/auth/providers')return reply({googleEnabled:false});
  if(path==='/auth/device/'+id)return reply({publicKey,name:'Linux desktop',expiresAt:new Date(Date.now()+120000).toISOString()});
  if(path==='/social/me'){
    if(req.method==='PUT')profile={...input,id:user.id,bio:null,avatarUrl:null,publicKey:null,keyVersion:0};
    return reply({profile,suggested:{username:'river',name:'River'},hasRecovery:!!profile?.publicKey});
  }
  if(path==='/social/keys'){profile.publicKey=input.publicKey;profile.keyVersion=1;return reply({version:1,publicKey:input.publicKey})}
  if(path==='/social/links')return reply({links});
  if(path.startsWith('/social/links/')){
    answers++;
    links=links.filter(link=>path!=='/social/links/'+link.id);
    return reply({ok:true});
  }
  if(path==='/social/friends')return reply({friends:[],incoming:[],outgoing:[]});
  if(path==='/social/conversations')return reply({conversations:[],hasMore:false});
  return reply({error:'Unavailable'},404);
});
server.listen(9443,'127.0.0.1');
try {
  await shell('wm size 720x1600; wm density 280; settings put secure autofill_service null; cmd uimode night no');
  await phone.startDriver();
  phone.installApp(process.env.APK);
  await shell('pm grant '+APP+' android.permission.POST_NOTIFICATIONS');
  await phone.launch();
  await find('Continue offline',{timeout:60000});
  await field(0);
  await phone.type(user.email);
  await field(1);
  const password=randomBytes(12).toString("hex");
  await phone.type(password).catch(()=>{throw Error("Could not fill password")});
  await phone.key('KEYCODE_ENTER');
  for(let attempt=0; !logins && attempt<30; attempt++) await sleep(500);
  await sleep(2000);
  if(!logins)throw Error('Login did not reach local fixture');
  await go('profile');
  await find('Sign in on a computer');
  await shot('profile');
  await shell('pm set-permission-flags '+APP+' android.permission.CAMERA user-set user-fixed');
  await tap('Sign in on a computer');
  await find('Open settings');
  await shot('denied');
  await tap('Open settings');
  await sleep(1000);
  await shell('pm clear-permission-flags '+APP+' android.permission.CAMERA user-set user-fixed');
  await shell('pm grant '+APP+' android.permission.CAMERA');
  await phone.back();
  await find('Scan the code on your computer.');
  await shot('scanner',2000);
  await qr.toFile(process.cwd()+'/picture.png',code,{width:1024,margin:6});
  const poster=process.cwd()+'/picture.png';
  const answer=await adb('emu','virtualscene-image','wall',poster).catch(()=>'KO');
  if (answer.includes('KO')) await adb('emu','virtualscene-image','set','wall',poster).catch(()=>{});
  await adb('emu','virtualscene-image','scale','wall','1').catch(()=>{});
  if(await has(/Only scan a code/,8000)){await shot('confirmation');await tap('Cancel')}
  else {console.log('Camera did not decode the virtual poster');await shot('poster');await phone.back()}
  await sleep(800);
  await go('social-setup');
  await find('Continue');
  if(!await has('Available',2500)){
    await field(1);
    await shell('input keycombination 113 29');
    await phone.type('river',{over:true});
    await phone.back();
  }
  await sleep(1200);
  await tap('Continue');
  await find('I saved it',{timeout:45000});
  await tap('I saved it');
  await phone.gone('I saved it');
  await sleep(2500);
  links=[request('Linux desktop'),request('Web browser')];
  await resume();
  await find('Is this you?');
  await shot('prompt-light');
  await shell('cmd uimode night yes');
  await sleep(2500);
  await find('Is this you?');
  await shot('prompt-dark');
  await shell('settings put system font_scale 1.45');
  await sleep(2500);
  await find('Is this you?');
  await shot('prompt-large');
  await phone.back();
  await find(/Web browser/);
  if(answers!==0)throw Error('Dismissal sent a decision');
  await tap('No, refuse');
  await phone.gone('Is this you?');
  if(answers!==1 || links.length!==1)throw Error('Refusal did not remove just one request');
  await phone.kill();
  await phone.launch();
  await sleep(5000);
  if(await has('Is this you?'))throw Error('Dismissed request came back');
  links=[request('Mac desktop')];
  await resume();
  await find(/Mac desktop/);
  links=[];
  await phone.gone('Is this you?');
  links=[request('Windows desktop',12000)];
  await resume();
  await find(/Windows desktop/);
  await phone.gone('Is this you?');
  if(answers!==1)throw Error('A stale prompt sent a decision');
} finally {server.close()}
