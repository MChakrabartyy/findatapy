export class ApiError extends Error {
  status: 400 | 401 | 404 | 409 | 413 | 429 | 502 | 503;
  code: string;
  constructor(status: ApiError['status'], code: string, message: string) { super(message); this.status = status; this.code = code; }
}
export const notFound = (what: string) => new ApiError(404, 'not_found', `${what} was not found.`);
