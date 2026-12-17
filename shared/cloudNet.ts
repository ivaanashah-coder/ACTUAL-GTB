// Pure rules for the casual Cloud multiplayer transport.
export const PUBLIC_ROOM = 'PUBLIC-1';
export const MAX_ROOM_PLAYERS = 8;

export function cleanPlayerName(value: unknown): string {
  return String(value ?? '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 16) || 'Player';
}

export function cleanChatText(value: unknown): string {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160);
}

export function normalizeRoom(room?: string, priv = false): { code: string; priv: boolean } {
  const code = priv ? String(room ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : '';
  return code.length >= 3 ? { code, priv: true } : { code: PUBLIC_ROOM, priv: false };
}

export function roomTopic(code: string, priv: boolean): string {
  return `gtb:${priv ? 'private' : 'public'}:${code}`;
}

/** Keep N² × updates comfortably below the Realtime project message budget. */
export function netTickSeconds(players: number): number {
  return players <= 5 ? 1 / 8 : players === 6 ? 1 / 6 : 1 / 4;
}

export function finiteVec(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1_000_000);
}

export function spawnOffset(id: string): { x: number; z: number } {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  const slot = hash % MAX_ROOM_PLAYERS;
  return { x: (slot % 4 - 1.5) * 2.4, z: (Math.floor(slot / 4) - 0.5) * 2.4 };
}
