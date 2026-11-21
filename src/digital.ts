// Digitale besturing: één set opdrachten voor rijden, wissels en seinen, los van wie ze uitvoert.
// De app simuleert zelf; dezelfde opdrachten kunnen ook als CAN-berichten naar een Märklin
// Central Station (CS2/CS3) via een brug. De codering volgt Märklins gepubliceerde
// "CS2 CAN-protocol"; zij is NIET op echte apparatuur getest.

export type Protocol = 'mm2' | 'dcc' | 'mfx';
export interface LocoAddr { protocol: Protocol; address: number }

export type Command =
  | { kind: 'power'; on: boolean }
  | { kind: 'speed'; loco: LocoAddr; speed: number } // 0..1000
  | { kind: 'direction'; loco: LocoAddr; forward: boolean }
  | { kind: 'function'; loco: LocoAddr; fn: number; on: boolean }
  /** Wissel of sein. position 1 = recht / groen, 0 = afbuigend / rood. */
  | { kind: 'accessory'; protocol: 'mm2' | 'dcc'; address: number; position: 0 | 1 };

export type Event =
  | { kind: 'power'; on: boolean }
  /** Terugmelder (S88-contact): een trein rijdt een contact op of af. */
  | { kind: 'feedback'; device: number; contact: number; occupied: boolean };

/** Snelheid in de app (mm/s) omgerekend naar de schaal 0..1000 van de Central Station. */
export const toCsSpeed = (mmPerSecond: number, top = 600) => Math.max(0, Math.min(1000, Math.round((mmPerSecond / top) * 1000)));

const LOCO_BASE: Record<Protocol, number> = { mm2: 0x0000, mfx: 0x4000, dcc: 0xc000 };
const ACC_BASE = { mm2: 0x3000, dcc: 0x3800 };
/** Het adres zoals het op de bus gaat ("Loc-ID"). */
export const locoId = (l: LocoAddr) => LOCO_BASE[l.protocol] + l.address;
export const accessoryId = (protocol: 'mm2' | 'dcc', address: number) => ACC_BASE[protocol] + address - 1;

const CMD = { system: 0x00, speed: 0x04, direction: 0x05, function: 0x06, accessory: 0x0b, s88: 0x11 };
/** De hash die een deelnemer herkenbaar maakt; bits 7..9 hebben een vast patroon. */
export const makeHash = (uid: number) => ((((uid >>> 16) ^ uid) & 0xff7f) | 0x0300) & 0xffff;

/** Eén CAN-bericht in het netwerkformaat van de Central Station: altijd 13 bytes. */
export function frame(command: number, hash: number, data: number[], response = false): Uint8Array {
  const out = new Uint8Array(13);
  out[0] = (command >> 7) & 0x01;
  out[1] = ((command << 1) & 0xfe) | (response ? 1 : 0);
  out[2] = (hash >> 8) & 0xff; out[3] = hash & 0xff;
  out[4] = data.length;
  out.set(data.slice(0, 8), 5);
  return out;
}
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];

export function encode(cmd: Command, hash = makeHash(0x4d53504f)): Uint8Array {
  switch (cmd.kind) {
    case 'power': return frame(CMD.system, hash, [...u32(0), cmd.on ? 0x01 : 0x00]);
    case 'speed': return frame(CMD.speed, hash, [...u32(locoId(cmd.loco)), ...u16(Math.max(0, Math.min(1000, Math.round(cmd.speed))))]);
    case 'direction': return frame(CMD.direction, hash, [...u32(locoId(cmd.loco)), cmd.forward ? 1 : 2]);
    case 'function': return frame(CMD.function, hash, [...u32(locoId(cmd.loco)), cmd.fn, cmd.on ? 1 : 0]);
    case 'accessory': return frame(CMD.accessory, hash, [...u32(accessoryId(cmd.protocol, cmd.address)), cmd.position, 1]);
  }
}

/** Leest een binnenkomend bericht; null voor alles wat de app (nog) niet gebruikt. */
export function decode(f: Uint8Array): Event | null {
  if (f.length < 13) return null;
  const command = ((f[0] & 0x01) << 7) | (f[1] >> 1), d = f.subarray(5, 5 + f[4]);
  if (command === CMD.system && d.length >= 5 && (d[4] === 0x00 || d[4] === 0x01)) return { kind: 'power', on: d[4] === 0x01 };
  if (command === CMD.s88 && d.length >= 6) return { kind: 'feedback', device: (d[0] << 8) | d[1], contact: (d[2] << 8) | d[3], occupied: d[5] === 1 };
  return null;
}

export const hex = (f: Uint8Array) => [...f].map((b) => b.toString(16).padStart(2, '0')).join(' ');

export function describe(cmd: Command): string {
  switch (cmd.kind) {
    case 'power': return cmd.on ? 'Track power on' : 'Emergency stop';
    case 'speed': return `Loc ${cmd.loco.protocol.toUpperCase()} ${cmd.loco.address}: speed ${Math.round(cmd.speed / 10)}%`;
    case 'direction': return `Loc ${cmd.loco.protocol.toUpperCase()} ${cmd.loco.address}: ${cmd.forward ? 'forward' : 'reverse'}`;
    case 'function': return `Loc ${cmd.loco.protocol.toUpperCase()} ${cmd.loco.address}: function ${cmd.fn} ${cmd.on ? 'on' : 'off'}`;
    case 'accessory': return `Accessory ${cmd.address}: ${cmd.position ? 'straight / green' : 'diverging / red'}`;
  }
}

export type LinkState = 'simulatie' | 'verbinden' | 'verbonden' | 'fout';
export interface LogLine { time: number; text: string; hex: string; sent: boolean }

/**
 * Het ene punt waar alle opdrachten langs gaan. Zonder verbinding worden ze alleen gelogd
 * (de app simuleert zelf); met een brug gaan ze ook als CAN-berichten de deur uit.
 */
export class Station {
  state: LinkState = 'simulatie';
  log: LogLine[] = [];
  private ws: WebSocket | null = null;
  private listeners: ((e: Event) => void)[] = [];
  onChange: () => void = () => {};

  send(cmd: Command): void {
    const f = encode(cmd), live = this.state === 'verbonden' && !!this.ws;
    if (live) this.ws!.send(f.slice().buffer);
    this.note(describe(cmd), hex(f), live);
  }
  onEvent(cb: (e: Event) => void) { this.listeners.push(cb); }
  /** Verwerkt een binnengekomen bericht (ook bruikbaar om terugmelders na te bootsen). */
  receive(f: Uint8Array): void {
    const e = decode(f);
    if (!e) return;
    this.note(e.kind === 'power' ? (e.on ? 'Station: track power on' : 'Station: stop') : `Feedback contact ${e.contact}: ${e.occupied ? 'occupied' : 'free'}`, hex(f), false);
    for (const cb of this.listeners) cb(e);
  }
  connect(url: string): void {
    this.disconnect();
    this.state = 'verbinden'; this.onChange();
    try {
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { this.state = 'verbonden'; this.onChange(); };
      ws.onerror = () => { this.state = 'fout'; this.onChange(); };
      ws.onclose = () => { if (this.ws === ws) { this.ws = null; if (this.state !== 'fout') this.state = 'simulatie'; this.onChange(); } };
      ws.onmessage = (m) => { const b = new Uint8Array(m.data as ArrayBuffer); for (let i = 0; i + 13 <= b.length; i += 13) this.receive(b.subarray(i, i + 13)); };
      this.ws = ws;
    } catch { this.state = 'fout'; this.onChange(); }
  }
  disconnect(): void {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.state = 'simulatie'; this.onChange();
  }
  private note(text: string, bytes: string, sent: boolean) {
    this.log.unshift({ time: Date.now(), text, hex: bytes, sent });
    if (this.log.length > 60) this.log.length = 60;
    this.onChange();
  }
}
