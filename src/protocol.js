/** Binary wire format between the Host WebSocket relay and the React panel. */

export const MSG = Object.freeze({
  SESSION: 1,
  PACKET: 2,
  IMAGE: 3,
  STATS: 4,
  ERROR: 5,
});

export const TRANSPORT_CODE = Object.freeze({ scrcpy: 0, screencap: 1 });

export function encodeSession({ transport, width, height, clientResized = false }) {
  const buffer = Buffer.alloc(11);
  buffer.writeUInt8(MSG.SESSION, 0);
  buffer.writeUInt8(TRANSPORT_CODE[transport] ?? 0, 1);
  buffer.writeUInt32BE(Math.max(0, Math.round(width)), 2);
  buffer.writeUInt32BE(Math.max(0, Math.round(height)), 6);
  buffer.writeUInt8(clientResized ? 1 : 0, 10);
  return buffer;
}

/**
 * @param {{ config?: boolean, key?: boolean, pts?: number, hostTs?: number, data: Buffer }} packet
 */
export function encodePacket(packet) {
  // Flags 4/8 mark cached-GOP catch-up frames sent only to a newly attached
  // viewer: decode all of them (they are H.264 references), but only present
  // the last one. Live frames clear both flags.
  const flags = (packet.key ? 1 : 0) | (packet.config ? 2 : 0) | (packet.replay ? 4 : 0) | (packet.replayPresent ? 8 : 0);
  const header = Buffer.alloc(22);
  header.writeUInt8(MSG.PACKET, 0);
  header.writeUInt8(flags, 1);
  header.writeDoubleBE(Number.isFinite(packet.pts) ? packet.pts : 0, 2);
  header.writeDoubleBE(Number.isFinite(packet.hostTs) ? packet.hostTs : Date.now(), 10);
  header.writeUInt32BE(packet.data.length, 18);
  return Buffer.concat([header, packet.data]);
}

export function encodeImage({ width, height, pts = 0, hostTs = Date.now(), data }) {
  const header = Buffer.alloc(29);
  header.writeUInt8(MSG.IMAGE, 0);
  header.writeUInt32BE(Math.max(0, Math.round(width)), 1);
  header.writeUInt32BE(Math.max(0, Math.round(height)), 5);
  header.writeDoubleBE(Number.isFinite(pts) ? pts : 0, 9);
  header.writeDoubleBE(hostTs, 17);
  header.writeUInt32BE(data.length, 25);
  return Buffer.concat([header, data]);
}

export function encodeJsonMessage(type, value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  return Buffer.concat([Buffer.from([type]), body]);
}

export function encodeStats(stats) {
  return encodeJsonMessage(MSG.STATS, stats);
}

export function encodeStreamError(error) {
  return encodeJsonMessage(MSG.ERROR, {
    code: error?.code || 'STREAM_ERROR',
    message: error?.message || String(error),
    ...(error?.hint ? { hint: error.hint } : {}),
  });
}
