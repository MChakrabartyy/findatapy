import { z } from 'zod';
import * as shape from './schemas.ts';

type Entry = [method: 'get' | 'post' | 'delete', path: string, summary: string, extra?: { body?: z.ZodType; query?: Record<string, string>; key?: 'workspace' | 'delete token'; status?: number }];

const span = { period: 'year (default) or quarter' };
export const ENDPOINTS: Entry[] = [
  ['post', '/v1/comparisons', 'Compare two files and save a shareable report', { body: shape.comparison, query: { save: 'false to answer without keeping anything' }, status: 201 }],
  ['get', '/v1/comparisons/{id}', 'Read a saved report'],
  ['get', '/v1/comparisons/{id}/changes', 'List the changed rows of a report', { query: { cause: 'Only rows with this cause id', date: 'Only this date', limit: 'Up to 1000, 200 by default', offset: 'Rows to skip' } }],
  ['get', '/v1/comparisons/{id}/series', 'Read both versions behind a report'],
  ['delete', '/v1/comparisons/{id}', 'Delete a report', { key: 'delete token', status: 204 }],
  ['get', '/v1/companies', 'List companies and measures'],
  ['get', '/v1/companies/{ticker}/{measure}', "A company's figures as its filings stood on a date", { query: { as_of: 'first, latest (default) or a date', ...span } }],
  ['get', '/v1/companies/{ticker}/{measure}/compare', "What changed in a company's reported history", { query: { from: 'first (default), latest or a date', to: 'first, latest (default) or a date', ...span } }],
  ['get', '/v1/companies/{ticker}/{measure}/history/{date}', 'Every value reported for one period', { query: span }],
  ['post', '/v1/workspaces', 'Create a workspace and get its key', { status: 201 }],
  ['delete', '/v1/workspace', 'Delete a workspace and everything in it', { key: 'workspace', status: 204 }],
  ['get', '/v1/datasets', 'List your datasets', { key: 'workspace' }],
  ['post', '/v1/datasets', 'Create a dataset', { body: shape.dataset, key: 'workspace', status: 201 }],
  ['get', '/v1/datasets/{id}', 'Read a dataset and its versions', { key: 'workspace' }],
  ['delete', '/v1/datasets/{id}', 'Delete a dataset', { key: 'workspace', status: 204 }],
  ['post', '/v1/datasets/{id}/versions', 'Save a new version', { body: shape.version, key: 'workspace', status: 201 }],
  ['get', '/v1/datasets/{id}/versions/{number}', 'Read one version', { key: 'workspace' }],
  ['get', '/v1/datasets/{id}/as-of/{date}', 'The version you held on a date', { key: 'workspace' }],
  ['get', '/v1/datasets/{id}/history/{date}', 'Every value your versions gave for one date', { key: 'workspace' }],
  ['get', '/v1/datasets/{id}/compare', 'Compare two versions, the newest two by default', { key: 'workspace', query: { from: 'Version number', to: 'Version number' } }],
  ['get', '/v1/health', 'Check that the service is up'],
  ['get', '/v1/openapi.json', 'This description'],
];

export function openapi() {
  const paths: Record<string, Record<string, unknown>> = {};
  const error = { description: 'The request failed', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  for (const [method, path, summary, x = {}] of ENDPOINTS) {
    const inPath = [...path.matchAll(/\{(\w+)\}/g)].map(m => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
    const inQuery = Object.entries(x.query ?? {}).map(([name, description]) => ({ name, in: 'query', description, schema: { type: 'string' } }));
    (paths[path] ??= {})[method] = {
      summary, parameters: [...inPath, ...inQuery],
      ...(x.body && { requestBody: { required: true, content: { 'application/json': { schema: z.toJSONSchema(x.body, { io: 'input', target: 'draft-2020-12' }) } } } }),
      ...(x.key && { security: [{ [x.key === 'workspace' ? 'workspaceKey' : 'deleteToken']: [] }] }),
      responses: { [x.status ?? 200]: { description: 'Done' }, default: error },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Printshift API', version: '1.0.0', description: 'Compare two versions of the same data and see what changed, why, and whether it matters.' },
    paths,
    components: {
      schemas: { Error: { type: 'object', required: ['error'], properties: { error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' } } } } } },
      securitySchemes: { workspaceKey: { type: 'http', scheme: 'bearer', description: 'Your workspace key, which starts with ps_' }, deleteToken: { type: 'http', scheme: 'bearer', description: 'The delete_token returned when the report was saved' } },
    },
  };
}
