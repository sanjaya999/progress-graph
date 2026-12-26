import {randomBytes} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {encryptMessage, decryptMessage, encryptCallSignal, decryptCallSignal} from '../../../packages/core/src/social/crypto.ts'
const message={conversationId:'room',epoch:3,senderId:'a',messageId:'msg'}
const call={conversationId:'room',epoch:3,callId:'ring',fromUserId:'a',fromDeviceId:'one',toUserId:'b'}
if(process.argv[2]==='generate'){
 const key=randomBytes(32)
 const values=[{type:'text',text:'Morning · नमस्ते'}, {type:'media',audio:true,video:false,n:1,toDeviceId:'two'}]
 const packets=[encryptMessage(key,values[0],message,randomBytes),encryptCallSignal(key,values[1],call,randomBytes)]
 writeFileSync('input.json',JSON.stringify({key:key.toString('base64url'),values,packets}),{mode:0o600})
}else{
 const input=JSON.parse(readFileSync('input.json'))
 const key=Buffer.from(input.key,'base64url')
 const [text,signal]=JSON.parse(readFileSync('output.json'))
 if(!isDeepStrictEqual(input.values,[decryptMessage(key,text,message),decryptCallSignal(key,signal,call)]))throw Error('Cross-client mismatch')
}
