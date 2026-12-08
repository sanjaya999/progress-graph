/**
 * What the server's `lib/http.ts` does at its boundary: parse input with a zod
 * schema, and fail with the status and message `api.ts` would have shown.
 */
import type { z } from 'zod';

import { ApiError } from '../api';
import type { Db } from './db';

export interface Context {
  db: Db;
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
}

export type Handler = (context: Context) => Promise<unknown>;

interface Detail {
  path: string;
  message: string;
}

/** Throws the error `api.ts` raises for a server reply of `{ error, details }`. */
export function fail(status: number, error: string, details?: readonly Detail[]): never {
  const detail = details?.[0];
  throw new ApiError(status, detail ? `${detail.path ? `${detail.path}: ` : ''}${detail.message}` : error);
}

export function readInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  return fail(400, 'Invalid input', result.error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  })));
}

export function readBody<S extends z.ZodType>(schema: S, { body }: Context): z.output<S> {
  if (body === undefined) fail(400, 'Expected an application/json request body');
  return readInput(schema, body);
}

export function readQuery<S extends z.ZodType>(schema: S, { query }: Context): z.output<S> {
  return readInput(schema, query);
}

/** The server's default "today" when a request has no dateKey: its UTC date. */
export function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function now(): string {
  return new Date().toISOString();
}

/** A client-sent timestamp, stored the way the server's timestamptz column returns it. */
export function timestamp<V extends string | null | undefined>(value: V): V {
  return (typeof value === 'string' ? new Date(value).toISOString() : value) as V;
}
