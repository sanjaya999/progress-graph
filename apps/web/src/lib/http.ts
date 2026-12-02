import { NextResponse } from 'next/server';
import { z } from 'zod';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: Array<{ path: string; message: string }>,
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function readInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  throw new HttpError(400, 'Invalid input', result.error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  })));
}

export async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    throw new HttpError(400, 'Expected an application/json request body');
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, 'Malformed JSON');
  }
  return readInput(schema, body);
}

export function readQuery<T>(request: Request, schema: z.ZodType<T>): T {
  return readInput(schema, Object.fromEntries(new URL(request.url).searchParams));
}

export function cookieValue(request: Request, name: string): string | undefined {
  const prefix = `${name}=`;
  for (const value of request.headers.get('cookie')?.split(';') ?? []) {
    const cookie = value.trim();
    if (cookie.startsWith(prefix)) return cookie.slice(prefix.length);
  }
  return undefined;
}

export function configuredOrigin() {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (!url) return undefined;
  const parsed = new URL(url);
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error('NEXT_PUBLIC_APP_URL must be an HTTP(S) app URL');
  }
  return parsed.origin;
}

function permittedOrigin(request: Request, origin: string) {
  return origin === (configuredOrigin() ?? new URL(request.url).origin);
}

function withHeaders(response: Response, origin?: string) {
  response.headers.set('Cache-Control', 'no-store');
  response.headers.append('Vary', 'Origin');
  if (origin) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Credentials', 'true');
    response.headers.set('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    response.headers.set('Access-Control-Max-Age', '600');
  }
  return response;
}

export function api<Args extends unknown[]>(handler: (request: Request, ...args: Args) => Response | Promise<Response>) {
  return async (request: Request, ...args: Args) => {
    let origin: string | undefined;
    try {
      const requestedOrigin = request.headers.get('origin');
      if (requestedOrigin && permittedOrigin(request, requestedOrigin)) origin = requestedOrigin;
      if (requestedOrigin && !origin && !['GET', 'HEAD'].includes(request.method)) {
        throw new HttpError(403, 'Origin is not allowed');
      }
      return withHeaders(await handler(request, ...args), origin);
    } catch (error) {
      if (error instanceof HttpError) {
        return withHeaders(json({ error: error.message, details: error.details }, error.status), origin);
      }

      // Database errors can contain statement parameters. Log only non-sensitive metadata.
      console.error('API request failed', {
        method: request.method,
        path: new URL(request.url).pathname,
        type: error instanceof Error ? error.name : typeof error,
        code: databaseCode(error),
      });
      return withHeaders(json({ error: 'Internal server error' }, 500), origin);
    }
  };
}

export const preflight = api(() => new Response(null, { status: 204 }));

export function databaseCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  if ('code' in error && typeof error.code === 'string') return error.code;
  if ('cause' in error && error.cause !== error) return databaseCode(error.cause);
  return undefined;
}

export type IdContext = { params: Promise<{ id: string }> };
