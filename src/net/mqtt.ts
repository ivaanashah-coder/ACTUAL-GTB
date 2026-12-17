// A tiny MQTT 3.1.1 client over WebSocket: connect, subscribe to one topic, publish at QoS 0, keep alive.
// It lets the game meet other players through free public MQTT brokers when the Lovable Cloud settings are
// missing from a build, so online play needs no account, key or setup. Everything sent is public, so only
// game state (positions, names, chat) goes through it, and everything received is checked like any packet.

const enc = new TextEncoder();
const dec = new TextDecoder();

function str(s: string): number[] {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
}
function remaining(n: number): number[] {
  const out: number[] = [];
  do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; out.push(d); } while (n > 0);
  return out;
}
function packet(type: number, body: number[] | Uint8Array): Uint8Array {
  const head = [type, ...remaining(body.length)];
  const out = new Uint8Array(head.length + body.length);
  out.set(head, 0); out.set(body, head.length);
  return out;
}

export interface MqttLink {
  url: string;
  publish(text: string): void;
  close(): void;
  readonly open: boolean;
}

export function mqttLink(url: string, topic: string, clientId: string, handlers: {
  onOpen: () => void; onMessage: (text: string) => void; onClose: () => void;
}): MqttLink {
  let ws: WebSocket | null = null;
  let ready = false;
  let closed = false;
  let buf = new Uint8Array(0);
  let ping: ReturnType<typeof setInterval> | null = null;
  const finish = () => {
    if (ping) clearInterval(ping);
    ping = null;
    const was = !closed;
    closed = true; ready = false;
    try { ws?.close(); } catch { /* already closed */ }
    ws = null;
    if (was) handlers.onClose();
  };
  try {
    ws = new WebSocket(url, ['mqtt']);
  } catch {
    queueMicrotask(finish);
    return { url, publish() {}, close: finish, get open() { return false; } };
  }
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => {
    // CONNECT: protocol "MQTT" level 4, clean session, 30 s keepalive.
    ws!.send(packet(0x10, [...str('MQTT'), 4, 0x02, 0, 30, ...str(clientId)]));
  };
  ws.onmessage = (ev) => {
    const add = new Uint8Array(ev.data as ArrayBuffer);
    const joined = new Uint8Array(buf.length + add.length);
    joined.set(buf, 0); joined.set(add, buf.length);
    buf = joined;
    for (;;) {
      if (buf.length < 2) return;
      let len = 0, mul = 1, i = 1, byte = 0;
      do {
        if (i >= buf.length) return;
        byte = buf[i++]; len += (byte & 127) * mul; mul *= 128;
        if (mul > 128 ** 4) { finish(); return; }
      } while (byte & 128);
      if (buf.length < i + len) return;
      const first = buf[0];
      const type = first >> 4;
      const body = buf.slice(i, i + len);
      buf = buf.slice(i + len);
      if (type === 2) { // CONNACK
        if (body[1] !== 0) { finish(); return; }
        ws!.send(packet(0x82, [0, 1, ...str(topic), 0])); // SUBSCRIBE, QoS 0
      } else if (type === 9) { // SUBACK
        if (body[2] === 0x80) { finish(); return; }
        ready = true;
        ping = setInterval(() => { try { ws?.send(packet(0xc0, [])); } catch { finish(); } }, 20000);
        handlers.onOpen();
      } else if (type === 3) { // PUBLISH (QoS 0 only, as subscribed)
        const tlen = (body[0] << 8) | body[1];
        const qos = (first >> 1) & 3;
        const start = 2 + tlen + (qos > 0 ? 2 : 0);
        try { handlers.onMessage(dec.decode(body.subarray(start))); } catch (e) { console.warn('[net] bad relay message', e); }
      }
    }
  };
  ws.onerror = () => finish();
  ws.onclose = () => finish();
  return {
    url,
    publish(text: string) {
      if (!ready || !ws || ws.readyState !== 1) return;
      ws.send(packet(0x30, [...str(topic), ...enc.encode(text)]));
    },
    close() { if (!closed) { try { ws?.send(packet(0xe0, [])); } catch { /* ignore */ } } finish(); },
    get open() { return ready; },
  };
}
