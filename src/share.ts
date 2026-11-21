// Share a layout by link. The design is written as JSON, trimmed (rounded numbers, no personal
// stock or bridge address), compressed with deflate and put in the URL after `#layout=` as
// base64url. Nothing leaves the browser: the whole layout travels inside the link itself.
// Works the same in Node (for tests) and in the browser (CompressionStream).

export const SHARE_PREFIX = 'layout=';
/** Above this many characters some chat and mail apps cut a link short. */
export const LONG_LINK = 8000;

/** Leaves out what is personal or local, and rounds coordinates to 0.01 mm. */
export function trimForShare(design: Record<string, unknown>): Record<string, unknown> {
  const { inventory: _i, gear: _g, ...rest } = design;
  const out = JSON.parse(JSON.stringify(rest, (_k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v)));
  if (out.digital && typeof out.digital === 'object') delete out.digital.url;
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
const toBase64url = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64url = (t: string) => {
  const s = atob(t.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

/** The code that goes after `#layout=`. */
export async function encodeLayout(design: Record<string, unknown>): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(trimForShare(design)));
  return toBase64url(await pipe(json, new CompressionStream('deflate-raw')));
}

/** Reads a code, a `#layout=…` hash or a whole link. Throws if it is not a shared layout. */
export async function decodeLayout(input: string): Promise<Record<string, unknown>> {
  const at = input.indexOf(SHARE_PREFIX);
  const code = (at >= 0 ? input.slice(at + SHARE_PREFIX.length) : input).trim().split(/[&\s]/)[0];
  if (!/^[A-Za-z0-9_-]+$/.test(code)) throw new Error('not a layout link');
  const json = new TextDecoder().decode(await pipe(fromBase64url(code), new DecompressionStream('deflate-raw')));
  const d = JSON.parse(json);
  if (d?.app !== 'modelspoor') throw new Error('not a layout link');
  return d;
}

/** The link for a code: the page's own address with the layout in the hash. */
export const shareUrl = (pageHref: string, code: string) => `${pageHref.split('#')[0]}#${SHARE_PREFIX}${code}`;
