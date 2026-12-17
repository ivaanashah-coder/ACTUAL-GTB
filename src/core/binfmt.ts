// Reader for the GTB3 container written by pipeline/gtb_pipeline/binfmt.py.
export const MAGIC = 0x33425447;
type DT = 'int16' | 'int32' | 'uint32' | 'uint16' | 'float32' | 'uint8';
const CTOR: Record<DT, any> = { int16: Int16Array, int32: Int32Array, uint32: Uint32Array, uint16: Uint16Array, float32: Float32Array, uint8: Uint8Array };
export type Arrays = Record<string, Int16Array | Int32Array | Uint32Array | Uint16Array | Float32Array | Uint8Array>;

export function unpack(buf: ArrayBuffer): { header: any; arrays: Arrays } {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('not a GTB3 file');
  const hl = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl;
  const arrays: Arrays = {};
  for (const [k, [off, n, dt]] of Object.entries(header.arrays as Record<string, [number, number, DT]>)) {
    arrays[k] = new CTOR[dt](buf, base + off, n);
  }
  return { header, arrays };
}
