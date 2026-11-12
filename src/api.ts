export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  })
  const data = await response.json()
  if (!response.ok) throw new ApiError(response.status, data.message)
  return data
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : '连接暂时中断，请检查网络后重试。'
}
