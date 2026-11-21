// Bridge between the app (WebSocket) and a Märklin Central Station 2/3 (CAN over TCP, port 15731).
// A browser cannot open a TCP connection to the station; this script passes the 13-byte
// messages on unchanged, in both directions. NOT tested on real hardware.
//
//   node bridge/cs-bridge.mjs <IP address of the station> [tcp port] [websocket port]
//
// In the app: Drive tab, Digital control, address ws://localhost:8731, Connect.
import net from 'node:net';
import { WebSocketServer } from 'ws';

const [host, tcpPort = '15731', wsPort = '8731'] = process.argv.slice(2);
if (!host) { console.error('Usage: node bridge/cs-bridge.mjs <IP address of the station> [tcp port] [websocket port]'); process.exit(1); }

// only this computer may connect: the bridge sends driving commands to a real layout
const server = new WebSocketServer({ host: '127.0.0.1', port: Number(wsPort) });
console.log(`Bridge listening on ws://localhost:${wsPort}, station at ${host}:${tcpPort}`);

server.on('connection', (ws) => {
  const cs = net.connect(Number(tcpPort), host);
  let rest = Buffer.alloc(0);
  cs.on('connect', () => console.log('Connected to the station'));
  cs.on('data', (chunk) => {
    // TCP splits messages at arbitrary points; only pass on whole 13-byte messages
    rest = Buffer.concat([rest, chunk]);
    const whole = rest.length - (rest.length % 13);
    if (whole && ws.readyState === ws.OPEN) ws.send(rest.subarray(0, whole));
    rest = rest.subarray(whole);
  });
  cs.on('error', (e) => { console.error(`Station: ${e.message}`); ws.close(); });
  cs.on('close', () => ws.close());
  ws.on('message', (data) => { if (data.length % 13 === 0 && !cs.destroyed) cs.write(data); });
  ws.on('close', () => cs.destroy());
});
