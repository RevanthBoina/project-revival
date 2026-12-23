export class ChatConnectionError extends Error {}

export function normalizeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ChatConnectionError("Enter a valid HTTPS address, such as https://service.example/v1.");
  }
  if (url.protocol !== "https:" || !url.hostname) {
    throw new ChatConnectionError("Use HTTPS to protect your key and prompts while they travel.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ChatConnectionError("Remove any sign-in details, query, or fragment from the address.");
  }
  return url.toString().replace(/\/$/, "");
}

export function friendlyStatus(status: number): string {
  if (status === 401) return "The API key was rejected. Check it with your provider.";
  if (status === 403) return "This key cannot use the selected model.";
  if (status === 408 || status === 504) return "The provider took too long to respond. Try again.";
  if (status === 413 || status === 422) return "The provider could not accept this request.";
  if (status === 429) return "The provider is busy. Try again shortly.";
  if (status === 402) return "The provider account has no available quota.";
  if (status >= 500) return "The provider is temporarily unavailable. Try again shortly.";
  return "The provider did not accept the request. Check the URL and model ID.";
}

export function decodeUtf8Chunk(input: Uint8Array, unfinished: number[], final: boolean): { text: string; unfinished: number[] } {
  const bytes = [...unfinished, ...input];
  const output: string[] = [];
  let index = 0;
  while (index < bytes.length) {
    const first = bytes[index];
    if (first === undefined) break;
    if (first < 0x80) {
      output.push(String.fromCharCode(first));
      index += 1;
      continue;
    }
    const length = first >= 0xc2 && first <= 0xdf ? 2 : first >= 0xe0 && first <= 0xef ? 3 : first >= 0xf0 && first <= 0xf4 ? 4 : 0;
    if (!length) {
      output.push("\uFFFD");
      index += 1;
      continue;
    }
    if (index + length > bytes.length) {
      if (!final) break;
      output.push("\uFFFD");
      index += 1;
      continue;
    }
    let point = first & (length === 2 ? 0x1f : length === 3 ? 0x0f : 0x07);
    let valid = true;
    for (let offset = 1; offset < length; offset += 1) {
      const next = bytes[index + offset];
      if (next === undefined || next < 0x80 || next > 0xbf) {
        valid = false;
        break;
      }
      point = (point << 6) | (next & 0x3f);
    }
    const minimum = length === 2 ? 0x80 : length === 3 ? 0x800 : 0x10000;
    if (!valid || point < minimum || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) {
      output.push("\uFFFD");
      index += 1;
      continue;
    }
    output.push(String.fromCodePoint(point));
    index += length;
  }
  return { text: output.join(""), unfinished: bytes.slice(index) };
}