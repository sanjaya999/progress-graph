// Only synthetic sources and local peers. Signaling stays in this process and its child.
const {chromium} = require('playwright')
const {spawn} = require('node:child_process')
const fs = require('node:fs/promises')
const {setTimeout:delay} = require('node:timers/promises')

async function exercise(browser, count, helper=false) {
  const page = await browser.newPage()
  await page.goto('about:blank')
  console.log('Starting browser media sources', count)
  const offers = await page.evaluate(async count => {
    const audio = new AudioContext()
    const tone = audio.createOscillator()
    const output = audio.createMediaStreamDestination()
    tone.connect(output)
    tone.start()
    await audio.resume()
    const canvas = document.createElement('canvas')
    canvas.width=320
    canvas.height=180
    const ctx=canvas.getContext('2d')
    let bright = false
    function paint(){
      bright = !bright
      ctx.fillStyle=bright?'white':'black'
      ctx.fillRect(0,0,320,180)
    }
    paint()
    setInterval(paint,200)
    const media = new MediaStream([...output.stream.getAudioTracks(),...canvas.captureStream(25).getVideoTracks()])
    window.peers = []
    window.measurements=[]
    for(let i=0;i<count;i++){
      const pc=new RTCPeerConnection({iceServers:[]})
      window.peers.push(pc)
      for(const track of media.getTracks())pc.addTrack(track,media)
      const sample={audio:0,min:255,max:0,energy:0,seconds:0,packets:0}
      setInterval(async()=>{
        for(const stat of (await pc.getStats()).values()){
          if(stat.type==='inbound-rtp' && stat.kind==='audio'){
            sample.energy=stat.totalAudioEnergy
            sample.seconds=stat.totalSamplesDuration
            sample.packets=stat.packetsReceived
          }
        }
      },200)
      window.measurements.push(sample)
      pc.ontrack=({track})=>{
        const remote=new MediaStream([track])
        if(track.kind==='audio'){
          const analyser=audio.createAnalyser()
          const source=audio.createMediaStreamSource(remote)
          const sink=audio.createGain()
          sink.gain.value=0
          source.connect(analyser).connect(sink).connect(audio.destination)
          const player=document.createElement('audio')
          player.srcObject=remote
          player.autoplay=true
          document.body.append(player)
          const data=new Float32Array(analyser.fftSize)
          setInterval(()=>{
            analyser.getFloatTimeDomainData(data)
            if(data.some(x=>Math.abs(x)>0.015))sample.audio++
          },25)
        }else{
          const video=document.createElement('video')
          video.srcObject=remote
          video.muted=true
          document.body.append(video)
          video.play()
          const pixel=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
          setInterval(()=>{
            if(video.readyState<2)return
            pixel.drawImage(video,0,0,1,1)
            const y=pixel.getImageData(0,0,1,1).data[0]
            sample.min=Math.min(sample.min,y)
            sample.max=Math.max(sample.max,y)
          },50)
        }
      }
      await pc.setLocalDescription(await pc.createOffer())
      while(pc.iceGatheringState!=='complete')await new Promise(r=>setTimeout(r,20))
    }
    return window.peers.map(pc=>pc.localDescription.sdp)
  },count)
  if(helper)return require("./helper.cjs")(page,offers)
  for(const [i,sdp] of offers.entries())await fs.writeFile('offer'+i,sdp)
  console.log('Offers ready')
  const child=spawn('cargo',['test','--locked','--test','mesh','chromium','--','--ignored','--nocapture'],{
    env:{...process.env,BROWSER_PEERS:String(count)},stdio:'inherit'
  })
  const done=new Promise(resolve=>child.once('exit',resolve))
  try{
    for(let i=0;i<count;i++){
      let answer
      for(let n=0;n<450 && child.exitCode===null;n++){
        try {answer=await fs.readFile('answer'+i,'utf8');break} catch {await delay(100)}
      }
      if(!answer)throw Error('No native answer')
      await page.evaluate(([i,sdp])=>window.peers[i].setRemoteDescription({type:'answer',sdp}),[i,answer])
    }
    console.log('Answers applied')
    await page.waitForFunction(()=>window.measurements.every(m=>m.audio>=10 && m.max-m.min>80),null,{timeout:20000})
    await fs.writeFile('received','ok')
    if(await done!==0)throw Error('Native receiver failed')
  }catch(error){
    console.error(await page.evaluate(()=>window.measurements.map((m,i)=>({
      state:window.peers[i].connectionState,
      audioSamples:m.audio,
      energy:m.energy,
      decodedSeconds:m.seconds,
      packets:m.packets,
      videoRange:m.max-m.min,
    }))))
    throw error
  }finally{
    if(child.exitCode===null)child.kill()
    await page.close()
    for(let i=0;i<count;i++)for(const name of ['offer'+i,'answer'+i,'received'])await fs.rm(name,{force:true})
  }
}

;(async()=>{
  const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required','--disable-features=WebRtcHideLocalIpsWithMdns']})
  try{
    for(const count of [1,2])await exercise(browser,count)
    for(const count of [1,2])await exercise(browser,count,true)
  }finally{await browser.close()}
})().catch(()=>{console.error('Chromium media exchange failed');process.exitCode=1})
