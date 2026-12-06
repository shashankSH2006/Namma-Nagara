// Read the GPS IFD from a JPEG. The manually placed map pin is never used as the capture geotag.
export function jpegGPS(bytes) {
  const invalid = () => {
    throw Object.assign(new Error('Retake the photo with GPS enabled.'), {status:400});
  };
  if (bytes[0] !== 255 || bytes[1] !== 216) invalid();
  for (let p = 2; p + 4 <= bytes.length && bytes[p] === 255; ) {
    const marker = bytes[p + 1],
      length = bytes.readUInt16BE(p + 2),
      start = p + 10,
      end = p + 2 + length;
    if (marker === 218 || length < 2 || end > bytes.length) break;
    if (marker === 225 && bytes.toString('latin1', p + 4, start) === 'Exif\0\0') {
      const t = bytes.subarray(start, end),
        le = t.toString('ascii', 0, 2) === 'II';
      if (!le && t.toString('ascii', 0, 2) !== 'MM') invalid();
      function num(at, size) {
        if (at < 0 || at + size > t.length) invalid();
        return le ? t.readUIntLE(at, size) : t.readUIntBE(at, size);
      }
      function directory(at) {
        const count = num(at, 2),
          entries = new Map();
        if (at + 2 + count * 12 + 4 > t.length) invalid();
        for (let i = 0; i < count; i++) {
          const pos = at + 2 + i * 12;
          entries.set(num(pos, 2), pos);
        }
        return entries;
      }
      if (num(2, 2) !== 42) invalid();
      const gps = directory(num(4, 4)).get(0x8825);
      if (gps === undefined) invalid();
      const tags = directory(num(gps + 8, 4));
      function degrees(tag, positive, negative, max) {
        const ref = tags.get(tag),
          val = tags.get(tag + 1);
        if (ref === undefined || val === undefined || num(val + 2, 2) !== 5 || num(val + 4, 4) !== 3) invalid();
        const sign = String.fromCharCode(num(ref + 8, 1)),
          off = num(val + 8, 4);
        const parts = [0, 1, 2].map((i) => num(off + i * 8, 4) / num(off + i * 8 + 4, 4));
        const angle = parts[0] + parts[1] / 60 + parts[2] / 3600;
        if (
          ![positive, negative].includes(sign) ||
          !Number.isFinite(angle) ||
          angle > max ||
          parts[1] >= 60 ||
          parts[2] >= 60
        )
          invalid();
        return sign === negative ? -angle : angle;
      }
      return { lat: degrees(1, 'N', 'S', 90), lng: degrees(3, 'E', 'W', 180) };
    }
    p = end;
  }
  invalid();
}
