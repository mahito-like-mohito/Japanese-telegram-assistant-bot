
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const LOOKUP = new Uint8Array(256).fill(255);
for (let index = 0; index < ALPHABET.length; index += 1) {
  LOOKUP[ALPHABET.charCodeAt(index)] = index;
}

function byteAt(code) {
  if (!Number.isInteger(code) || code < 0 || code > 255) return 255;
  return LOOKUP[code];
}

export function base64Encode(bytes) {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);
  let output = "";
  for (let index = 0; index < input.length; index += 3) {
    const first = input[index];
    const second = index + 1 < input.length ? input[index + 1] : 0;
    const third = index + 2 < input.length ? input[index + 2] : 0;
    const triple = (first << 16) | (second << 8) | third;
    output += ALPHABET[(triple >> 18) & 63];
    output += ALPHABET[(triple >> 12) & 63];
    output += index + 1 < input.length ? ALPHABET[(triple >> 6) & 63] : "=";
    output += index + 2 < input.length ? ALPHABET[triple & 63] : "=";
  }
  return output;
}

export function base64Decode(text) {
  const clean = String(text ?? "").replace(/[^A-Za-z0-9+/]/g, "");
  const remainder = clean.length % 4;
  const length = Math.floor(clean.length / 4) * 3 + (remainder === 2 ? 1 : remainder === 3 ? 2 : 0);
  const output = new Uint8Array(length);
  let cursor = 0;
  for (let index = 0; index < clean.length; index += 4) {
    const first = byteAt(clean.charCodeAt(index));
    const second = byteAt(clean.charCodeAt(index + 1));
    const third = byteAt(clean.charCodeAt(index + 2));
    const fourth = byteAt(clean.charCodeAt(index + 3));
    const triple =
      (first << 18) |
      ((second === 255 ? 0 : second) << 12) |
      ((third === 255 ? 0 : third) << 6) |
      (fourth === 255 ? 0 : fourth);
    if (cursor < length) output[cursor] = (triple >> 16) & 255;
    cursor += 1;
    if (cursor < length) output[cursor] = (triple >> 8) & 255;
    cursor += 1;
    if (cursor < length) output[cursor] = triple & 255;
    cursor += 1;
  }
  return output;
}
