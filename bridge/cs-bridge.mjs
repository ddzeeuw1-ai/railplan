// Brug tussen de app (WebSocket) en een Märklin Central Station 2/3 (CAN over TCP, poort 15731).
// Een browser kan geen TCP-verbinding met de centrale openen; dit script geeft de 13-byte
// berichten ongewijzigd door, in beide richtingen. NIET op echte apparatuur getest.
//
//   node bridge/cs-bridge.mjs <ip-adres van de centrale> [tcp-poort] [websocket-poort]
//
// In de app: tabblad Digitaal, adres ws://localhost:8731, Verbind.
import net from 'node:net';
import { WebSocketServer } from 'ws';

const [host, tcpPort = '15731', wsPort = '8731'] = process.argv.slice(2);
if (!host) { console.error('Gebruik: node bridge/cs-bridge.mjs <ip-adres van de centrale> [tcp-poort] [websocket-poort]'); process.exit(1); }

// alleen dit apparaat mag verbinden: de brug stuurt rijopdrachten naar een echte baan
const server = new WebSocketServer({ host: '127.0.0.1', port: Number(wsPort) });
console.log(`Brug luistert op ws://localhost:${wsPort}, centrale op ${host}:${tcpPort}`);

server.on('connection', (ws) => {
  const cs = net.connect(Number(tcpPort), host);
  let rest = Buffer.alloc(0);
  cs.on('connect', () => console.log('Verbonden met de centrale'));
  cs.on('data', (chunk) => {
    // TCP knipt berichten op willekeurige plekken; alleen hele berichten van 13 bytes doorgeven
    rest = Buffer.concat([rest, chunk]);
    const whole = rest.length - (rest.length % 13);
    if (whole && ws.readyState === ws.OPEN) ws.send(rest.subarray(0, whole));
    rest = rest.subarray(whole);
  });
  cs.on('error', (e) => { console.error(`Centrale: ${e.message}`); ws.close(); });
  cs.on('close', () => ws.close());
  ws.on('message', (data) => { if (data.length % 13 === 0 && !cs.destroyed) cs.write(data); });
  ws.on('close', () => cs.destroy());
});
