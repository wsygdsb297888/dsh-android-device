import { createHash } from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_WS_PAYLOAD = 64 * 1024 * 1024;

export function makeAcceptKey(key) {
  return createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
}

/** Encode only the small RFC 6455 frame header so callers can write payloads without copying them. */
export function encodeWsHeader(opcode, length) {
  let header;
  if (length < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return header;
}

export function encodeWsFrame(opcode, payload = Buffer.alloc(0)) {
  return Buffer.concat([encodeWsHeader(opcode, payload.length), payload]);
}

/** A tiny server-side RFC 6455 peer: binary/text send and receive, close, ping/pong. */
export class WsConnection {
  constructor(socket, { onClose, logger } = {}) {
    this.socket = socket;
    this.closed = false;
    this.onClose = onClose;
    this.logger = logger;
    this.incoming = Buffer.alloc(0);
    this.closeFrameSent = false;
    /** Set by the stream owner to receive complete text/binary messages. */
    this.onMessage = undefined;
    socket.setNoDelay?.(true);
    const finish = () => {
      if (this.closed) return;
      this.closed = true;
      this.onClose?.();
    };
    this.finish = finish;
    socket.on('data', (chunk) => this.#handleIncoming(chunk));
    socket.on('close', finish);
    socket.on('error', finish);
    socket.on('end', finish);
  }

  get bufferedAmount() {
    return this.socket.writableLength ?? 0;
  }

  send(opcode, payload) {
    if (this.closed || this.socket.destroyed || !this.socket.writable) return false;
    try {
      // Video frames are immutable Buffers owned by the stream cache/protocol.
      // Write header + payload with one cork instead of concatenating a full
      // copy of every frame just to hand it to the kernel.
      const header = encodeWsHeader(opcode, payload.length);
      this.socket.cork?.();
      this.socket.write(header);
      this.socket.write(payload);
      this.socket.uncork?.();
      return true;
    } catch (error) {
      this.logger?.warn?.('[dsh-android-device] WS send failed:', error);
      return false;
    }
  }

  sendBinary(payload) {
    return this.send(0x2, payload);
  }

  sendText(text) {
    return this.send(0x1, Buffer.from(text, 'utf8'));
  }

  #handleIncoming(chunk) {
    try {
      this.incoming = this.incoming.length ? Buffer.concat([this.incoming, chunk]) : Buffer.from(chunk);
      while (this.incoming.length >= 2) {
        const first = this.incoming[0];
        const second = this.incoming[1];
        const opcode = first & 0x0f;
        const masked = Boolean(second & 0x80);
        let length = second & 0x7f;
        let offset = 2;
        if (length === 126) {
          if (this.incoming.length < 4) return;
          length = this.incoming.readUInt16BE(2);
          offset = 4;
        } else if (length === 127) {
          if (this.incoming.length < 10) return;
          const big = this.incoming.readBigUInt64BE(2);
          if (big > BigInt(MAX_WS_PAYLOAD)) {
            this.close(1009, 'message too big');
            return;
          }
          length = Number(big);
          offset = 10;
        }
        if (!masked || offset + 4 + length > this.incoming.length) {
          if (!masked) {
            // RFC 6455 requires client frames to be masked.
            this.close(1002, 'protocol error');
          }
          return;
        }
        const mask = this.incoming.subarray(offset, offset + 4);
        const payload = Buffer.from(this.incoming.subarray(offset + 4, offset + 4 + length));
        for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4];
        this.incoming = this.incoming.subarray(offset + 4 + length);
        if (opcode === 0x8) {
          // Echo the close code, then let the TCP FIN complete the handshake.
          const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
          const reason = payload.length > 2 ? payload.subarray(2).toString('utf8') : '';
          if (!this.closed) {
            this.closeFrameSent = true;
            this.send(0x8, encodeWsFrameBody(code, reason));
            try { this.socket.end(); } catch { /* ignore */ }
            this.finish();
          }
          return;
        }
        if (opcode === 0x9) {
          this.send(0xa, payload);
        } else if (opcode === 0x1 || opcode === 0x2) {
          // Client -> Host control messages are small, single-frame JSON
          // payloads (live touch events). Video continues Host -> Client.
          this.onMessage?.(opcode, payload);
        }
      }
    } catch (error) {
      this.logger?.warn?.('[dsh-android-device] WS incoming frame error', error);
      try { this.socket.destroy(); } catch { /* ignore */ }
      this.finish();
    }
  }

  /** Feed bytes already read past the HTTP upgrade headers. */
  feed(chunk) {
    if (chunk && chunk.length) this.#handleIncoming(chunk);
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    try {
      if (!this.socket.destroyed && this.socket.writable) {
        this.socket.write(encodeWsFrame(0x8, encodeWsFrameBody(code, reason)));
      }
    } catch { /* the close event still cleans up */ }
    // Give the close frame a chance to leave before tearing down the socket.
    const timer = setTimeout(() => {
      try { this.socket.destroy(); } catch { /* ignore */ }
    }, 120);
    timer.unref?.();
    this.closed = true;
    this.onClose?.();
  }
}

function encodeWsFrameBody(code, reason) {
  const body = Buffer.alloc(2 + Buffer.byteLength(reason));
  body.writeUInt16BE(code, 0);
  body.write(reason, 2);
  return body;
}

/**
 * Complete a WebSocket upgrade on an already admitted DSH webServer socket.
 * Returns null after writing an HTTP error for malformed requests.
 */
export function acceptWebSocket(req, socket, head, options = {}) {
  const key = req.headers['sec-websocket-key'];
  const upgrade = String(req.headers.upgrade || '').toLowerCase();
  if (!key || upgrade !== 'websocket') {
    try {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
    } catch { /* ignore */ }
    return null;
  }
  socket.write([
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${makeAcceptKey(key)}`,
    '\r\n',
  ].join('\r\n'));
  const connection = new WsConnection(socket, options);
  if (head?.length) connection.feed(head);
  return connection;
}
