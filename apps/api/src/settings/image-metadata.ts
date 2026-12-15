/**
 * Removes hidden picture data (camera details, GPS location, comments) from
 * uploaded photos (TSD "Data protection": location data is removed). Works on
 * the file's own structure, so the picture itself is not re-encoded or
 * changed. Only blocks known to carry such data are dropped; everything
 * needed to show the picture is kept, including colour profiles.
 */
export function stripImageMetadata(
  bytes: Buffer,
  type: 'image/jpeg' | 'image/png' | 'image/webp',
): Buffer {
  switch (type) {
    case 'image/jpeg':
      return stripJpeg(bytes);
    case 'image/png':
      return stripPng(bytes);
    case 'image/webp':
      return stripWebp(bytes);
  }
}

/**
 * JPEG: drops APP1 (Exif and XMP, where GPS lives), APP13 (IPTC) and comment
 * segments before the image data starts. Anything unexpected is refused, so a
 * damaged file is never stored half-cleaned.
 */
function stripJpeg(bytes: Buffer): Buffer {
  const DROP = new Set([0xe1, 0xed, 0xfe]);
  const parts: Buffer[] = [bytes.subarray(0, 2)]; // SOI
  let at = 2;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) throw new Error('Damaged JPEG');
    const marker = bytes[at + 1]!;
    if (marker === 0xda) {
      // Start of scan: the rest is image data.
      parts.push(bytes.subarray(at));
      return Buffer.concat(parts);
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(bytes.subarray(at, at + 2));
      at += 2;
      continue;
    }
    const length = bytes.readUInt16BE(at + 2);
    const end = at + 2 + length;
    if (length < 2 || end > bytes.length) throw new Error('Damaged JPEG');
    if (!DROP.has(marker)) parts.push(bytes.subarray(at, end));
    at = end;
  }
  return Buffer.concat(parts);
}

/** PNG: drops eXIf and the text and time chunks. */
function stripPng(bytes: Buffer): Buffer {
  const DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
  const parts: Buffer[] = [bytes.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const kind = bytes.toString('latin1', at + 4, at + 8);
    const end = at + 12 + length; // length, type, data, CRC
    if (end > bytes.length) throw new Error('Damaged PNG');
    if (!DROP.has(kind)) parts.push(bytes.subarray(at, end));
    at = end;
    if (kind === 'IEND') break;
  }
  return Buffer.concat(parts);
}

/** WebP: drops the EXIF and XMP chunks and clears their flags in the VP8X header. */
function stripWebp(bytes: Buffer): Buffer {
  const parts: Buffer[] = [];
  let at = 12;
  while (at + 8 <= bytes.length) {
    const kind = bytes.toString('latin1', at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2); // chunks are padded to an even size
    if (end > bytes.length + 1) throw new Error('Damaged WebP');
    let chunk = bytes.subarray(at, Math.min(end, bytes.length));
    if (kind === 'VP8X') {
      chunk = Buffer.from(chunk);
      chunk[8] = chunk[8]! & ~(0x08 | 0x04); // EXIF and XMP flags
    }
    if (kind !== 'EXIF' && kind !== 'XMP ') parts.push(chunk);
    at = end;
  }
  const body = Buffer.concat(parts);
  const header = Buffer.from(bytes.subarray(0, 12));
  header.writeUInt32LE(body.length + 4, 4); // "WEBP" plus the chunks
  return Buffer.concat([header, body]);
}
