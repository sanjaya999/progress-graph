// A call between the desktop's helper and the call code of the app and the website, in Chromium.
// Sources are synthetic and signals stay in this process.
const {spawn} = require('node:child_process')
const {createInterface} = require('node:readline')
const {setTimeout:delay} = require('node:timers/promises')
const {buildSync} = require('esbuild')
const {chromium} = require('playwright')

const binary = './target/debug/progress-media'+(process.platform==='win32'?'.exe':'')
const code = buildSync({
  entryPoints:['../../../packages/core/src/social/call-session.ts'],
  bundle:true, format:'iife', globalName:'Calls', write:false,
}).outputFiles[0].text

/** Runs in the page: `me` joins the call with `them`. A second call is the app starting over. */
function join([me,them]) {
  const audio = window.audio ??= new AudioContext()
  const tone = audio.createOscillator()
  const output = audio.createMediaStreamDestination()
  tone.connect(output)
  tone.start()
  window.session?.quit()
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 180
  const ctx = canvas.getContext('2d')
  let bright = false
  setInterval(()=>{
    bright = !bright
    ctx.fillStyle = bright?'white':'black'
    ctx.fillRect(0,0,320,180)
  },200)
  const person = id => ({userId:id,deviceId:id+'-device'})
  const open = []
  let gone = false
  const session = window.Calls.createCallSession({
    ...person(me),
    call:{id:'call',conversationId:'room',startedBy:them,video:false,status:'active',startedAt:new Date().toISOString(),answeredAt:new Date().toISOString(),participants:[person(me),person(them)]},
    iceServers:[], microphone:output.stream.getAudioTracks()[0], camera:null,
    connect:()=>{ const pc = new RTCPeerConnection({iceServers:[]}); open.push(pc); return pc },
    createStream:()=>new MediaStream(),
    openMicrophone:async()=>output.stream.getAudioTracks()[0],
    openCamera:async()=>canvas.captureStream(25).getVideoTracks()[0],
    closeTrack:()=>{},
    schedule:(ms,task)=>{ const t = setTimeout(task,ms); return ()=>clearTimeout(t) },
    now:()=>Date.now(),
    send:async(_,signal)=>{ if(!gone) await window.toDesktop(signal) },
    stillHere:async()=>'here', reread:()=>{}, trust:()=>'known', newest:window.newest ??= new Map(),
    onChange:()=>{}, onEnd:reason=>console.log('ended '+reason),
  })
  // An app that dies says nothing.
  session.open = open
  session.quit = ()=>{ gone = true; open.forEach(pc=>pc.close()) }
  window.session = session
}

/** What the app does not hear or see of the desktop yet, measured in the page. */
async function missing() {
  const [peer] = window.session.view().peers
  if (!peer?.stream || peer.link!=='connected') return ['connection']
  const video = window.video ??= Object.assign(document.createElement('video'),{autoplay:true})
  if (video.srcObject!==peer.stream) { video.srcObject = peer.stream; window.range = [255,0] }
  if (video.readyState>=2) {
    const pixel = document.createElement('canvas').getContext('2d')
    pixel.drawImage(video,0,0,1,1)
    const [y] = pixel.getImageData(0,0,1,1).data
    window.range = [Math.min(window.range[0],y),Math.max(window.range[1],y)]
  }
  return [
    !peer.speaking && 'sound', !peer.video && 'camera shown as on',
    window.range[1]-window.range[0]<=80 && 'moving picture',
  ].filter(Boolean)
}

/** For a failure: what each connection carries. */
async function traffic() {
  const lines = []
  for (const pc of window.session.open) {
    lines.push([pc.connectionState,pc.signalingState,...pc.getTransceivers().map(t=>[t.mid,t.receiver.track.kind,t.direction,t.currentDirection].join(' '))].join(' | '))
    for (const s of (await pc.getStats()).values()) {
      if (s.type==='inbound-rtp') lines.push(`in ${s.mid} ${s.kind} ${s.bytesReceived} energy ${s.totalAudioEnergy} frames ${s.framesDecoded}`)
      if (s.type==='outbound-rtp') lines.push(`out ${s.mid} ${s.kind} ${s.bytesSent}`)
    }
  }
  return lines
}

async function exercise(browser, app, desktop) {
  const page = await browser.newPage()
  await page.goto('about:blank')
  await page.addScriptTag({content:code})
  const polite = desktop>app
  let helper, felt, stamp = 0, deafUntil = 0
  const born = Date.now(), trace = []
  const note = (way,{type,description}) => trace.push(`${((Date.now()-born)/1000).toFixed(2)} ${way} ${type} ${description?.type??''}`)
  const send = msg => {
    if (msg.op!=='add') note('to desktop:',msg.signal ?? {type:msg.op})
    helper.stdin.write(JSON.stringify(msg)+'\n')
  }
  const tell = signal => page.evaluate(([them,signal])=>
    window.session.receive({callId:'call',userId:them,deviceId:them+'-device'},signal),
  [desktop,{...signal,n:stamp=Math.max(stamp+1,Date.now()),toDeviceId:app+'-device'}])
  const start = () => {
    helper?.kill()
    const child = helper = spawn(binary,['--tone'],{stdio:['pipe','pipe','ignore']})
    child.stdin.on('error',()=>{})
    let work = Promise.resolve()
    createInterface({input:child.stdout}).on('line',line=>{
      const msg = JSON.parse(line)
      if (child!==helper) return
      if (msg.error || typeof msg.debug==='string') console.error('helper:',msg.error ?? msg.debug)
      if (msg.signal || msg.state || msg.debug) note('from desktop:',msg.signal ?? {type:msg.state ?? JSON.stringify(msg.debug)})
      if (msg.audible) felt.add('sound')
      if (msg.moving) felt.add('picture')
      if (msg.state==='Connected') work = work.then(()=>tell({type:'media',audio:true,video:true}))
      if (msg.signal && Date.now()>deafUntil) work = work.then(()=>tell(msg.signal))
    })
    send({op:'add',peer:'app',polite})
  }
  await page.exposeFunction('toDesktop',signal=>{
    if (signal.type!=='media') send({op:'receive',peer:'app',signal})
  })
  const until = async (what,test) => {
    const from = Date.now()
    while (!await test()) {
      if (Date.now()-from>45000) {
        console.error('the app misses',await page.evaluate(missing),'the desktop has',[...felt],await page.evaluate(traffic))
        send({op:'debug'})
        await delay(1500)
        console.error(trace.filter(line=>!line.includes('candidate')).join('\n'))
        throw Error(`desktop ${polite?'gives way':'goes first'}: ${what}`)
      }
      await delay(200)
    }
    console.log(`desktop ${polite?'gives way':'goes first'}: ${what} (${((Date.now()-from)/1000).toFixed(1)} s)`)
  }
  const both = what => until(what,async()=>felt.has('sound') && !(await page.evaluate(missing)).length)
  try {
    felt = new Set()
    await page.evaluate(join,[app,desktop])
    deafUntil = Date.now()+4000
    start()
    await both('a call connects although its first signals were lost')
    // Both offer at once here: one gives way, and the call must survive it.
    send({op:'restart'})
    await page.evaluate(()=>window.session.setVideo(true))
    await until('the desktop sees a camera turned on later',()=>felt.has('picture'))
    await until('the desktop is still heard and seen',async()=>!(await page.evaluate(missing)).length)
    await delay(2500)
    felt = new Set()
    await page.evaluate(join,[app,desktop])
    await both('the call goes on after the app started over')
    await delay(2500)
    felt = new Set()
    start()
    await both('the call goes on after the desktop started over')
    // Suspend the native side with its sockets open. Clear the browser's
    // evidence so pre-sleep frames cannot satisfy the resume check.
    const freeze = spawn('python',['-c',[
      'import psutil, sys, time',
      'process = psutil.Process(int(sys.argv[1]))',
      'process.suspend()',
      'try: time.sleep(12)',
      'finally: process.resume()',
    ].join('\n'),String(helper.pid)],{stdio:'inherit'})
    if (await new Promise(resolve=>freeze.once('exit',resolve))!==0) throw Error('Suspend failed')
    await page.evaluate(()=>{window.range=[255,0]})
    send({op:'restart'})
    await until('sound and new video frames arrive after wake',async()=>!(await page.evaluate(missing)).length)
  } finally {
    helper?.kill()
    await page.close()
  }
}

;(async()=>{
  const browser = await chromium.launch({channel:'chrome',args:['--autoplay-policy=no-user-gesture-required','--disable-features=WebRtcHideLocalIpsWithMdns']})
  try {
    const ends = await Promise.allSettled([exercise(browser,'ada','bob'),exercise(browser,'bob','ada')])
    const failed = ends.find(end=>end.status==='rejected')
    if (failed) throw failed.reason
  } finally { await browser.close() }
})().catch(error=>{console.error(error.message);process.exitCode=1})
