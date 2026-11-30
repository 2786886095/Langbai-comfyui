/**
 * Zero-dependency binary PNG tEXt chunk parser for extracting embedded ComfyUI
 * `prompt` (API format) and `workflow` (UI graph format) metadata from any
 * ComfyUI-generated PNG file. Works in both Node.js and Browser (Uint8Array).
 */

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    ((bytes[offset + 1] << 16) >>> 0) +
    ((bytes[offset + 2] << 8) >>> 0) +
    bytes[offset + 3]
  );
}

export function extractComfyMetadataFromPng(bytes: Uint8Array): {
  prompt?: unknown;
  workflow?: unknown;
} {
  if (bytes.length < 8) {
    throw new Error('文件过小，不是有效的 PNG 图像。');
  }
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error('文件头不匹配，不是有效的 PNG 图像。');
    }
  }

  const decoder = new TextDecoder('utf-8');
  const latin1 = new TextDecoder('latin1');
  const result: { prompt?: unknown; workflow?: unknown } = {};

  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    const type = latin1.decode(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;

    if (dataEnd > bytes.length) break;

    if (type === 'tEXt') {
      const chunkData = bytes.subarray(dataStart, dataEnd);
      const nullIdx = chunkData.indexOf(0);
      if (nullIdx > 0) {
        const keyword = latin1.decode(chunkData.subarray(0, nullIdx));
        if (keyword === 'prompt' || keyword === 'workflow') {
          const text = decoder.decode(chunkData.subarray(nullIdx + 1));
          try {
            result[keyword] = JSON.parse(text);
          } catch {
            // ignore malformed JSON chunk
          }
        }
      }
    } else if (type === 'IEND') {
      break;
    }

    // Move past length(4) + type(4) + data(length) + crc(4)
    offset = dataEnd + 4;
  }

  return result;
}
