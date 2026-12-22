// Reconstruct unsigned words modulo 2^32, including the original float bit patterns.
function restore(bytes, offset, count, stride) {
  const values = new Uint32Array(count * stride);
  for (let lane = 0; lane < stride; lane++) {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const j = offset + i;
      value =
        (value +
          (bytes[j] |
            (bytes[j + count] << 8) |
            (bytes[j + 2 * count] << 16) |
            (bytes[j + 3 * count] << 24))) >>>
        0;
      values[i * stride + lane] = value;
    }
    offset += count * 4;
  }
  return values;
}

export function decodeStation(bytes) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = header.getUint32(4, true);
  const start = 8 + count * 16;
  if (
    header.getUint32(0, true) !== 0x32414841 ||
    count === 0 ||
    start >= bytes.length ||
    (bytes.length - start) % 12 !== 0
  )
    throw Error("Invalid station mesh");
  const vertices = restore(bytes, 8, count, 4);
  const indices = restore(bytes, start, (bytes.length - start) / 4, 1);
  return { count, vertices, indices };
}
