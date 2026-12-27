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
let profile=null, pending=false, logins=0;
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
  if(path==='/social/links')return reply({links:pending?[{id,publicKey,name:'Linux desktop',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()}]:[]});
  if(path==='/social/friends')return reply({friends:[],incoming:[],outgoing:[]});
  if(path==='/social/conversations')return reply({conversations:[],hasMore:false});
  return reply({error:'Unavailable'},404);
});
server.listen(9443,'127.0.0.1');
try {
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
  await sleep(3500);
  if(!logins)throw Error('Login did not reach local fixture');
  await go('profile');
  await find('Sign in on a computer');
  await shot('profile');
  await shell('pm revoke '+APP+' android.permission.CAMERA');
  await shell('pm set-permission-flags '+APP+' android.permission.CAMERA user-set user-fixed');
  await go('signin');
  await find('Open settings');
  await shot('denied');
  await phone.back();
  await shell('pm clear-permission-flags '+APP+' android.permission.CAMERA user-set user-fixed');
  await shell('pm grant '+APP+' android.permission.CAMERA');
  await go('signin');
  await find('Scan the code on your computer.');
  await shot('scanner',2000);
  await qr.toFile(process.cwd()+'/picture.png',code,{width:1024,margin:6});
  await adb('emu','virtualscene-image','set','wall',process.cwd()+'/picture.png').catch(()=>{});
  if(await has(/Only scan a code/,8000)){await shot('confirmation');await tap('Cancel')}
  else {console.log('Camera did not decode the virtual poster');await phone.back()}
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
  await find('I saved it');
  await tap('I saved it');
  await sleep(2500);
  pending=true;
  await shell('input keyevent KEYCODE_HOME');
  await sleep(1500);
  await phone.launch();
  await find('Is this you?');
  await shot('prompt-light');
  await shell('cmd uimode night yes');
  await shot('prompt-dark',2500);
  await shell('settings put system font_scale 1.45');
  await shot('prompt-large',2500);
} finally {server.close()}
