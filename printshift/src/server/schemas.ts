import { z } from 'zod';
import { ApiError } from './errors.ts';
import { LIMITS } from './store.ts';

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
export const date = z.string().refine(isDate, 'must be a date like 2016-05-05');
export const kind = z.enum(['price', 'figure', 'shares']).default('price').describe('"price" for market prices, "figure" for reported figures such as earnings, "shares" for share counts');
export const file = z.object({
  csv: z.string().min(1).max(LIMITS.bytes).describe('The file as text, with a header row'),
  name: z.string().trim().min(1).max(120).optional(),
  date_column: z.string().max(200).optional().describe('Found automatically when left out'),
  value_column: z.string().max(200).optional().describe('Found automatically when left out'),
});
export const comparison = z.object({ before: file, after: file, kind });
export const dataset = z.object({ name: z.string().trim().min(1).max(120), kind });
export const version = file.omit({ name: true }).extend({
  label: z.string().trim().min(1).max(120).optional(),
  received_at: date.optional().describe('The day you received this file. Today when left out'),
});
export const moment = z.union([z.enum(['first', 'latest']), date]);
export const period = z.enum(['year', 'quarter']).default('year');
export const positive = z.coerce.number().int().positive();

export function check<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  throw new ApiError(400, 'invalid_request', `${issue.path.join('.') || 'Request'}: ${issue.message}`);
}
