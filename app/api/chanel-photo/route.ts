import { isChanelPhotoPath } from '@/lib/market/chanel-photo';

const maxBytes = 2 * 1024 * 1024;

function imageType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10) return 'image/png';
  if (new TextDecoder().decode(bytes.subarray(0, 4)) === 'RIFF'
    && new TextDecoder().decode(bytes.subarray(8, 12)) === 'WEBP') return 'image/webp';
}

export async function GET(request: Request) {
  const paths = new URL(request.url).searchParams.getAll('path');
  if (paths.length !== 1 || !isChanelPhotoPath(paths[0])) return new Response(null, {status: 400});

  try {
    const response = await fetch('https://www.chanel.com' + paths[0], {
      redirect: 'error',
      headers: {Accept: 'image/png,image/jpeg,image/webp'},
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      return new Response(null, {status: 502});
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        return new Response(null, {status: 502});
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const type = imageType(bytes);
    if (!type) return new Response(null, {status: 502});
    return new Response(bytes, {headers: {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    }});
  } catch {
    return new Response(null, {status: 502});
  }
}
