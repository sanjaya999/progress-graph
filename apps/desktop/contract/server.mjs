import { createServer } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'
import * as core from '../../../packages/core/src/social/crypto.ts'
import * as schema from '../../../packages/core/src/social/schemas.ts'
import { strict as assert } from 'node:assert'

const peer = core.createIdentity(randomBytes)
const users = new Map([['core',{id:'core', name:'Core', username:'core', publicKey:peer.publicKey}]])
const rooms = new Map(), files = new Map(), sockets = new Map()
const calls=new Map(), devices=new Map(), links=new Map(), recovery=new Map()
let origin, friendship, blocked=false, expired=false, refused=0
function check(type,body) {
  if(!type.safeParse(body).success) throw Error('contract')
}
function member(room,user) {
  return room.members.some(m=>m.person.id===user)
}
function visible(room) {
  const {keys, messages, ...view}=room
  return {...view,lastMessage:messages.at(-1)??null,lastSeq:messages.length}
}
function add(room,user,body) {
  check(schema.messageInputSchema,body)
  assert(body.epoch===room.epoch)
  const old=room.messages.find(m=>m.id===body.id)
  if(old)return old
  const message={...body,conversationId:room.id,senderId:user,seq:room.messages.length+1,
    rev:++room.rev,createdAt:new Date().toISOString(),editedAt:null,deletedAt:null,system:null,reactions:[]}
  room.messages.push(message)
  for(const {person} of room.members)sockets.get(person.id)?.send(JSON.stringify({t:'message',message,rev:room.rev}))
  return message
}
function coreClient(room,action) {
  const envelope=room.keys.find(k=>k.recipientId==='core'&&k.epoch===room.epoch)
  assert(envelope)
  const key=core.openConversationKey(envelope.sealed,peer.privateKey,envelope)
  const last=room.messages.at(-1)
  if(action==='deleted') {assert(last.deletedAt&&last.ciphertext===null);return}
  const value=core.decryptMessage(key,last.ciphertext,{...last,messageId:last.id})
  check(schema.messageBodySchema,value)
  if(action==='file'){
    const item=value.media[0]
    assert(!value.text && item.kind==='gif' && item.mime==='image/gif')
    const bytes=core.decryptMedia(files.get(item.id),item.key)
    assert(Buffer.from(bytes).equals(sample))
    return
  }
  if(action==='gif'){
    assert(value.text==='https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif')
    assert(!value.media && !last.mediaIds.length)
    return
  }
  if(action==='inspect'){
    assert(value.text==='private-fixture-original')
    const media=value.media[0]
    const photo=core.decryptMedia(files.get(media.id),media.key)
    assert(Buffer.from(photo).toString('ascii',8,12)==='WEBP')
    const r=last.reactions[0]
    assert(core.decryptReaction(key,r.ciphertext,{messageId:last.id,userId:r.userId})==='👍')
    return
  }
  if(action==='edited'){assert(value.text==='private-fixture-edited');return}
  const id=randomUUID(), msg={conversationId:room.id,epoch:room.epoch,senderId:'core',messageId:id}
  if(action==='change'){
    last.ciphertext=core.encryptMessage(key,{...value,text:'private-fixture-changed'}, {...last,messageId:last.id},randomBytes)
    last.rev=++room.rev
    last.editedAt=new Date().toISOString()
    return
  }
  if(action==='remove'){
    last.ciphertext=null
    last.rev=++room.rev
    last.deletedAt=new Date().toISOString()
    return
  }
  const photo=value.media[0]
  const encrypted=core.encryptMedia(core.decryptMedia(files.get(photo.id),photo.key),randomBytes)
  const file=randomUUID()
  files.set(file,encrypted.sealed)
  const media=[{...photo,id:file,key:encrypted.key}]
  const ciphertext=core.encryptMessage(key,{v:1,text:'private-fixture-reply',media},msg,randomBytes)
  const reply=add(room,'core',{id,epoch:room.epoch,ciphertext,mediaIds:[file]})
  const ctx={messageId:id,userId:'core'}
  reply.reactions.push({userId:'core',epoch:room.epoch,id:core.reactionId(key,'👍',ctx),ciphertext:core.encryptReaction(key,'👍',ctx,randomBytes)})
}
function rotate(room,keys,user) {
  assert.deepEqual(keys.envelopes.map(e=>e.userId).sort(),room.members.map(m=>m.person.id).sort())
  for(const e of keys.envelopes)room.keys.push({...e,conversationId:room.id,epoch:keys.epoch,senderId:user,
    senderPublicKey:users.get(user).publicKey,recipientId:e.userId})
  room.epoch=keys.epoch
  room.titleCiphertext=keys.titleCiphertext
  room.titleEpoch=room.epoch
}
const sample=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')
const server=createServer(async(req,res)=>{
  const send=(value={ok:true})=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value))}
  try {
    const chunks=[]
    for await(const part of req)chunks.push(part)
    const bytes=Buffer.concat(chunks)
    const url=new URL(req.url,origin)
    if(url.pathname==='/social/ice'){
      assert(!req.headers.authorization && url.searchParams.get('ticket')==='fixture')
      assert([...calls.values()].some(c=>c.status==='active'))
      return send({iceServers:[]})
    }
    if(url.pathname==='/test.gif'){
      assert(!req.headers.authorization && !req.headers.referer)
      return res.end(sample)
    }
    if(url.pathname.startsWith('/file/')){
      const key=url.pathname.split('/').at(-1)
      if(req.method==='PUT'){files.set(key,bytes);return send()}
      return res.end(files.get(key))
    }
    const body=bytes.length?JSON.parse(bytes):{}
    const user=req.headers.authorization?.slice(7)
    assert(['alpha','beta'].includes(user))
    const [resource,id,sub,other]=url.pathname.slice('/social/'.length).split('/')
    const method=req.method
    const subject=users.get(user)
    switch(resource){
    case 'me':
      if(method==='PUT'){check(schema.profileInputSchema,body);users.set(user,{id:user,name:user,...body,publicKey:null})}
      return send({profile:users.get(user)??null})
    case 'keys':
      if(id==='recovery')return send(recovery.get(user))
      check(schema.identityInputSchema,body)
      recovery.set(user,body);subject.publicKey=body.publicKey;return send()
    case 'links':{
      if(method==='POST'){
        check(schema.linkInputSchema,body)
        const request={id:randomUUID(),publicKey:body.publicKey,user}
        links.set(request.id,request)
        return send(request)
      }
      if(!id)return send({links:[...links.values()].filter(x=>x.user===user&&!x.box)})
      const request=links.get(id)
      assert(request.user===user)
      if(method==='PUT'){check(schema.linkApprovalSchema,body);request.box=body.box;return send()}
      if(request.box||method==='DELETE')links.delete(id)
      return send({box:request.box??null})
    }
    case 'gifs':
      assert(id==='page' && url.searchParams.get('url')==='https://tenor.com/view/2071601017406156725')
      return send({url:'https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif'})
    case 'people':{
      const username=url.searchParams.get('username')
      check(schema.personQuerySchema,{username})
      assert(!blocked && users.has(username))
      return send({person:users.get(username),state:friendship??'none'})
    }
    case 'reports':check(schema.reportInputSchema,body);return send()
    case 'blocks':if(method==='GET')return send({blocked:[]});assert(users.has(id)&&method==='PUT');blocked=true;friendship=undefined;return send()
    case 'friends':{
      const partner=user==='alpha'?'beta':'alpha'
      if(method==='POST'){
        check(schema.friendInputSchema,body)
        assert(!blocked&&body.userId===partner)
        friendship=user
        return send({state:'outgoing'})
      }
      if(method==='PUT'||method==='DELETE'){
        assert(id===partner)
        if(method==='PUT')assert(friendship===partner)
        friendship=method==='PUT'?'friends':undefined
        return send()
      }
      const list={friends:[users.get('core')],incoming:[],outgoing:[]}
      if(friendship)list[friendship==='friends'?'friends':friendship===user?'outgoing':'incoming'].push(users.get(partner))
      return send(list)
    }
    case 'expire':expired=true;sockets.get(user)?.close(4003);return send()
    case 'refused':return send({refused})
    case 'live':
      check(schema.liveInputSchema,body)
      devices.set(user,body.deviceId)
      if(expired){refused++; res.writeHead(401);return res.end()}
      return send({iceUrl:origin+'/social/ice?ticket=fixture',url:origin.replace('http:','ws:')+'/connect?ticket='+user})
    case 'calls':{
      check(id?schema.callDeviceSchema:schema.callInputSchema,body)
      const who={userId:user,deviceId:body.deviceId}
      const call=id?calls.get(id):{...body,startedBy:user,status:'ringing',startedAt:new Date().toISOString(),participants:[who]}
      assert(member(rooms.get(call.conversationId),user))
      if(!id)calls.set(call.id,call)
      if(sub==='join'){call.participants.push(who); call.status='active'}
      if(sub==='here')assert(call.participants.some(p=>p.userId===user&&p.deviceId===body.deviceId))
      if(sub==='leave'||sub==='decline')call.status='ended'
      if(sub!=='here') for(const {person} of rooms.get(call.conversationId).members) sockets.get(person.id)?.send(JSON.stringify({t:'call',call}))
      return send({call})
    }
    case 'activity':return send({away:sockets.get(user).away,active:sockets.get(user).active})
    case 'drop':sockets.get(user)?.terminate();return send()
    case 'media':{
      if(id)return send({url:origin+'/file/'+id})
      check(schema.mediaUploadSchema,body)
      const file=randomUUID()
      return send({id:file,uploadUrl:origin+'/file/'+file})
    }
    case 'receipts':{
      check(schema.receiptsInputSchema,body)
      for(const {conversationId,deliveredSeq,seenSeq} of body.receipts){
        const participant=rooms.get(conversationId).members.find(m=>m.person.id===user)
        participant.deliveredSeq=Math.max(participant.deliveredSeq??0,deliveredSeq??0)
        participant.seenSeq=Math.max(participant.seenSeq??0,seenSeq??0)
      }
      return send()
    }
    case 'conversations':{
      if(!id){
        if(method==='GET')return send({conversations:[...rooms.values()].filter(c=>member(c,user)).map(visible),hasMore:false})
        check(schema.conversationInputSchema,body)
        const room={id:body.id,kind:body.kind,keys:[],messages:[],rev:0,unread:0,muted:false,
          members:[user,...body.memberIds].map(u=>({person:users.get(u),role:u===user?'admin':'member'}))}
        rotate(room,body.keys,user);rooms.set(room.id,room)
        return send({conversation:visible(room)})
      }
      const room=rooms.get(id)
      if(!member(room,user)){res.statusCode=404;return send()}
      if(!sub&&method==='PATCH'){
        check(schema.conversationPatchSchema,body)
        if(body.title){room.titleCiphertext=body.title.ciphertext;room.titleEpoch=body.title.epoch}
        if(body.muted!==undefined)room.muted=body.muted
        return send({conversation:visible(room)})
      }
      if(!sub&&method==='DELETE'){
        room.members=room.members.filter(m=>m.person.id!==user)
        return send()
      }
      if(sub==='keys')return send({keys:room.keys.filter(e=>e.recipientId===user),hasMore:false})
      if(sub==='pass')return send({pass:id})
      if(sub==='members'&&method==='PUT'){
        check(schema.roleInputSchema,body)
        assert(room.members.find(m=>m.person.id===user).role==='admin')
        room.members.find(m=>m.person.id===other).role=body.role
        return send({conversation:visible(room)})
      }
      if(sub==='members'){
        if(method==='POST'){
          check(schema.membersInputSchema,body)
          for(const member of body.userIds)room.members.push({person:users.get(member),role:'member'})
        }else{
          check(schema.memberRemovalSchema,body)
          room.members=room.members.filter(m=>m.person.id!==other)
        }
        rotate(room,body.keys,user);return send({conversation:visible(room)})
      }
      if(sub==='messages'){
        if(method==='GET'){
          const query=Object.fromEntries(url.searchParams)
          check(schema.messagesQuerySchema,query)
          if(query.sinceRev!==undefined){
            const changes=room.messages.filter(m=>m.rev>Number(query.sinceRev)).sort((a,b)=>a.rev-b.rev)
            return send({messages:changes.slice(0,1),hasMore:changes.length>1,rev:room.rev})
          }
          const rows=room.messages.filter(m=>!query.before||m.seq<Number(query.before))
          return send({messages:rows.slice(-2).reverse(),hasMore:rows.length>2,rev:room.rev})
        }
        return send({message:add(room,user,body)})
      }
      if(sub==='core'){coreClient(room,other);return send()}
      break
    }
    case 'messages':{
      const room=[...rooms.values()].find(r=>r.messages.some(m=>m.id===id))
      assert(member(room,user))
      const m=room.messages.find(m=>m.id===id)
      if(sub==='reactions'){check(schema.reactionInputSchema,body);m.reactions.push({...body,userId:user,id:other})}
      else if(method==='PATCH'){check(schema.messageEditSchema,body);Object.assign(m,body,{editedAt:new Date().toISOString()})}
      else if(method==='DELETE'){m.ciphertext=null;m.deletedAt=new Date().toISOString()}
      m.rev=++room.rev
      return send({message:m})
    }
    }
    throw Error('route')
  }catch{res.statusCode=400;send({error:'contract rejected'})}
})
const ws=new WebSocketServer({server})
ws.on('connection',(socket,req)=>{
  const user=new URL(req.url,origin).searchParams.get('ticket')
  socket.away=new URL(req.url,origin).searchParams.get('away')==='1'
  socket.active=!socket.away
  sockets.set(user,socket)
  socket.on('message',data=>{
    if(data.toString()==='ping')return socket.send('pong')
    const frame=JSON.parse(data)
    if(frame.t==='activity'){
      assert(typeof frame.active==='boolean')
      socket.active=frame.active
      return
    }
    check(schema.liveClientEventSchema,frame)
    if(frame.t==='signal'){
      const call=calls.get(frame.callId)
      assert(call.conversationId===frame.pass&&call.status==='active')
      assert(devices.get(frame.toUserId)===frame.toDeviceId)
      sockets.get(frame.toUserId).send(JSON.stringify({t:'signal',fromUserId:user,fromDeviceId:devices.get(user),callId:call.id,conversationId:frame.pass,epoch:frame.epoch,data:frame.data}))
    }
    if(frame.t==='typing'){
      const room=rooms.get(frame.pass)
      assert(member(room,user))
      for(const {person} of room.members)if(person.id!==user){
        sockets.get(person.id)?.send(JSON.stringify({t:'typing',conversationId:room.id,userId:user,on:frame.on}))
      }
    }
    if(frame.t==='watch')for(const pass of frame.passes){
      const room=rooms.get(pass)
      assert(member(room,user))
      for(const {person} of room.members)if(person.id!==user&&sockets.has(person.id)){
        socket.send(JSON.stringify({t:'presence',userId:person.id,online:true}))
      }
    }
  })
})
server.listen(0,'127.0.0.1',()=>{origin='http://127.0.0.1:'+server.address().port;console.log(origin)})
