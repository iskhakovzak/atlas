import { requestJson } from '@/lib/market/server';
import { scanLines, totals } from '@/lib/market/scan-draft';
import { z } from 'zod';

const tool = {
  name: 'atlas_draft',
  description:
    'Preview a draft from public product names with unit prices (USD, EUR, GBP) and quantities. Check all lines before use. Never send personal details. No order is created.',
  inputSchema: {
    type: 'object',
    properties: { text: { type: 'string', maxLength: 15000 } },
    required: ['text'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};
const envelope = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string().max(128), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});
const headers = { 'Cache-Control': 'no-store' };
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}
export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== 'https://atlasmarket.uz') return new Response(null, { status: 403 });
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    return new Response(null, { status: 415 });
  const parsed = envelope.safeParse(await requestJson(request, 20000).catch(() => null));
  const id = parsed.success ? parsed.data.id : null;
  const fail = (code: number, message: string) =>
    Response.json(
      { jsonrpc: '2.0', id, error: { code, message } },
      { headers, status: code === -32600 ? 400 : 200 },
    );
  const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id, result }, { headers });
  if (!parsed.success) return fail(-32600, 'Invalid request');
  const { method, params } = parsed.data;
  if (id === undefined) return new Response(null, { status: 202, headers });
  if (method === 'initialize') {
    const version = String(params?.protocolVersion);
    return reply({
      protocolVersion: ['2025-03-26', '2025-06-18', '2025-11-25'].includes(version) ? version : '2025-11-25',
      capabilities: { tools: {} },
      serverInfo: { name: 'atlas-draft', version: '1.0.0' },
    });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: [tool] });
  if (method !== 'tools/call') return fail(-32601, 'Method not found');
  const args = z
    .object({ text: z.string().min(1).max(15000) })
    .strict()
    .safeParse(params?.arguments);
  if (params?.name !== tool.name || !args.success) return fail(-32602, 'Invalid tool or arguments');
  const lines = scanLines(args.data.text);
  return reply({
    content: [
      { type: 'text', text: JSON.stringify({ draft: true, reviewRequired: true, lines, totals: totals(lines) }) },
    ],
    isError: !lines.length,
  });
}
