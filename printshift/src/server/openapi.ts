import { z } from 'zod';
import { ENDPOINTS } from './endpoints.ts';
import * as shape from './schemas.ts';

export function openapi() {
  const paths: Record<string, Record<string, unknown>> = {};
  const error = { description: 'The request failed', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  for (const [method, path, summary, x = {}] of ENDPOINTS) {
    const inPath = [...path.matchAll(/\{(\w+)\}/g)].map(m => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
    const inQuery = Object.entries(x.query ?? {}).map(([name, description]) => ({ name, in: 'query', description, schema: { type: 'string' } }));
    (paths[path] ??= {})[method] = {
      summary, parameters: [...inPath, ...inQuery],
      ...(x.body && { requestBody: { required: true, content: { 'application/json': { schema: z.toJSONSchema(shape[x.body], { io: 'input', target: 'draft-2020-12' }) } } } }),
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
