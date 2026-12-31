import { NextResponse } from 'next/server';
import { OperationError } from '@/core/operations';

export async function apiResult(operation: () => Promise<unknown>) {
  try {
    return NextResponse.json(await operation(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Operation failed',
        code: error instanceof OperationError ? error.code : 'invalid_request',
      },
      { status: error instanceof OperationError ? error.status : 400 },
    );
  }
}
export async function readJson(request: Request): Promise<unknown> {
  const origin = request.headers.get('origin');
  // Next may reconstruct request.url with its internal listen hostname. Host reflects
  // the address the browser actually requested (e.g. 127.0.0.1 versus localhost).
  if (origin && new URL(origin).host !== (request.headers.get('host') ?? new URL(request.url).host))
    throw new OperationError('Request origin does not match this app', 403);
  if (!request.headers.get('content-type')?.includes('application/json'))
    throw new OperationError('Expected JSON');
  const text = await request.text();
  if (text.length > 2_000_000) throw new OperationError('Request is too large', 413);
  return JSON.parse(text);
}
