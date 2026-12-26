// Chromium is one member. The remaining one or two members run the shipped
// peer loop with synthetic sources. Measure all directed edges of the mesh.
const {spawn} = require('node:child_process')
const {createInterface} = require('node:readline')
const {setTimeout:delay} = require('node:timers/promises')

module.exports = async function exchange(page, offers) {
  const children = []
  const received = new Set()
  const send = (i, msg) => children[i].stdin.write(JSON.stringify(msg)+'\n')
  let failed = false
  try {
    for (let i=0; i<offers.length; ++i) {
      const binary = './target/debug/progress-media'+(process.platform==='win32'?'.exe':'')
      const child = spawn(binary, ['--tone'], {stdio:['pipe','pipe','ignore']})
      children.push(child)
      child.on('error',()=>{failed=true})
      child.stdin.on('error',()=>{failed=true})
      const lines = createInterface({input:child.stdout})
      let work = Promise.resolve()
      lines.on('line', line => {
        work = work.then(async()=>{
          const msg = JSON.parse(line)
          if (msg.error) failed=true
          for(const k of ['audible','moving']) {
            if (msg[k]!==undefined) received.add([i,msg[k],k].join('/'))
          }
          if (!msg.signal) return
          if (msg.peer!=='browser') {
            send(Number(msg.peer),{op:'receive',peer:String(i),signal:msg.signal})
            return
          }
          await page.evaluate(async ([index,signal])=>{
            const pc = window.peers[index]
            if (signal.description) {
              await pc.setRemoteDescription(signal.description)
              for(const c of pc.early || []) await pc.addIceCandidate(c)
              pc.early=[]
            } else if (signal.candidate) {
              if (pc.remoteDescription) await pc.addIceCandidate(signal.candidate)
              else (pc.early ??= []).push(signal.candidate)
            }
          },[i,msg.signal])
        }).catch(()=>{failed=true})
      })
    }
    for(const [i,sdp] of offers.entries()) {
      send(i,{op:'add',peer:'browser',polite:true})
      send(i,{op:'receive',peer:'browser',signal:{type:'description',description:{type:'offer',sdp}}})
      for(const j of offers.keys()) {
        if (i!==j) send(i,{op:'add',peer:String(j),polite:i>j})
      }
    }
    const deadline = Date.now()+30000
    while(Date.now()<deadline && !failed && children.every(c=>c.exitCode===null)) {
      if (received.size===2*offers.length**2 &&
          await page.evaluate(()=>window.measurements.every(m=>m.audio>=10 && m.max-m.min>80))) {
        console.log(offers.length+1,'members including Chromium decoded sound and motion on all links')
        return
      }
      await delay(100)
    }
    throw Error('Missing audio or video in Chromium mesh')
  } finally {
    for(const child of children) child.kill()
    await page.close()
  }
}
