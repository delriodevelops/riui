export function decodeStation(bytes: Uint8Array): {
  count: number;
  vertices: Uint32Array;
  indices: Uint32Array;
};
