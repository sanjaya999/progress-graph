import {createServer} from 'node:http'
import {WebSocketServer} from 'ws'

let outage = false, connection, generation = 0, away = true, origin
const server = createServer((req,res) => {
  const json = body => res.end(JSON.stringify(body))
  if (req.url === '/down') {
    outage = true
    connection.terminate()
    return json(true)
  }
  if (req.url === '/up') {
    outage = false
    return json(true)
  }
  if (outage && req.url === '/social/live') return res.writeHead(500).end()
  if (req.url === '/social/live') return json({url: origin.replace('http:', 'ws:')+'/connect?ticket=fixture'})
  if (req.url === '/state') return json({generation, away})
  if (req.url !== '/burst' || !connection) return res.writeHead(400).end()
  for (let i=0;i<400;i++) {
    connection.send(JSON.stringify({ t:'message', conversationId:'dm', seq: generation * 400 + i }))
  }
  connection.send('malformed')
  connection.close(4003)
  json({generation})
})
new WebSocketServer({server}).on('connection', (socket,req) => {
  connection = socket
  generation++
  away &&= new URL(req.url,origin).searchParams.get('away')==='1'
  socket.on('message', data => {
    if (data.toString()==='ping') return socket.send('pong')
    if (JSON.parse(data).active) away=false
  })
})
server.listen(0,'127.0.0.1',()=>{
  origin = 'http://127.0.0.1:'+server.address().port
  console.log(server.address().port)
})
