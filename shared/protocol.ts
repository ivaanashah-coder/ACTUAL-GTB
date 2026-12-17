// Multiplayer wire protocol (JSON over WebSocket). Version bumps break compatibility.
import type { Profile } from './catalog.ts';

export const PROTOCOL = 3;
export const TICK_HZ = 20;
/** fastest legal speeds, m/s (server rejects moves faster than this + tolerance) */
export const MAX_SPEED = { foot: 9, car: 75 };

export interface PlayerLook { top?: number; legs?: number; shoes?: number; skin?: number; hat?: string; hatColor?: number; face?: string; neck?: string; back?: string;
  /** body shape: 0 average, 1 feminine, 2 heavy; cut of the top; trousers; hair; beard (shape is set when the avatar is made) */
  body?: number; style?: 'jacket' | 'tee' | 'hoodie' | 'coat'; pants?: 'jeans' | 'shorts' | 'skirt'; hairStyle?: 'short' | 'buzz' | 'curly' | 'long' | 'bun' | 'pony' | 'bald'; beard?: boolean; hairColor?: number; }

/** compact state for one player in a snapshot */
export interface NetPlayer {
  id: string; n: string;              // id, display name
  p: [number, number, number];        // position
  r: number;                          // yaw
  v?: [number, number, number];       // velocity
  m: 0 | 1;                           // 0 on foot, 1 in vehicle
  veh?: string;                       // vehicle id when driving
  hp: number; ar: number;             // health, armor
  w?: string;                         // weapon in hand
  look?: PlayerLook;
  a?: number;                         // animation state bits (1 aim, 2 fire, 4 crouch, 8 swimming)
}

export interface NetVehicle {
  id: string; model: string; paint: number;
  p: [number, number, number]; q: [number, number, number, number];
  v?: [number, number, number];
  d: number;                          // driver player id index or -1 (sent as string id below)
  drv?: string; hp: number; owner?: string;
}

export type C2S =
  | { t: 'hello'; v: number; token?: string; name: string; room?: string; private?: boolean }
  | { t: 'state'; seq: number; p: [number, number, number]; r: number; v: [number, number, number]; m: 0 | 1; veh?: string; vq?: [number, number, number, number]; w?: string; a?: number; vm?: string; vc?: number; hp?: number; ar?: number }
  | { t: 'buy'; item: string; req: number }
  | { t: 'equip'; slot: string; item: string | null }
  | { t: 'shot'; w: string; o: [number, number, number]; d: [number, number, number]; hit?: string; n?: number; hitVeh?: string; at?: [number, number, number] }
  | { t: 'boom'; at: [number, number, number]; w: string }
  | { t: 'demolish'; id: string; d?: [number, number, number] }
  | { t: 'spawnVeh'; model: string }
  | { t: 'enterVeh'; id: string }
  | { t: 'exitVeh' }
  | { t: 'chat'; text: string }
  | { t: 'earn'; reason: 'delivery' | 'stunt' | 'pickup'; amount: number }
  | { t: 'use'; item: string; n: number }
  | { t: 'respawn' }
  | { t: 'ping'; ts: number };

export type S2C =
  | { t: 'welcome'; v: number; you: string; token: string; room: string; private: boolean; profile: Profile; tick: number }
  | { t: 'snap'; tick: number; ts: number; players: NetPlayer[]; vehicles: NetVehicle[] }
  | { t: 'profile'; profile: Profile; req?: number; ok?: boolean; reason?: string }
  | { t: 'correct'; p: [number, number, number]; reason: string }
  | { t: 'hit'; by: string; dmg: number; hp: number; ar: number; w: string }
  | { t: 'died'; who: string; by?: string; w?: string }
  | { t: 'shot'; by: string; w: string; o: [number, number, number]; d: [number, number, number] }
  | { t: 'boom'; by: string; at: [number, number, number]; w: string }
  | { t: 'demolish'; by: string; ids: string[]; d?: [number, number, number] }
  | { t: 'chat'; from: string; text: string }
  | { t: 'event'; text: string }
  | { t: 'error'; text: string }
  | { t: 'pong'; ts: number; now: number };
