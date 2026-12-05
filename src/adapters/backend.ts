/** HTTP transport. Algorithms execute in Python. */
export async function backendRequest<T>(body: object, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try { response = await fetch('/python-api/app', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: signal ?? AbortSignal.timeout(60_000) }); }
  catch (error) { if (signal?.aborted) throw error; throw new Error('Python backend unavailable. Start the application with npm run dev.', { cause: error }); }
  let value: T & { error?: { message?: string } };
  try { value = await response.json() as typeof value; }
  catch (error) { throw new Error(`Python backend returned an invalid response (HTTP ${response.status}). Restart npm run dev.`, { cause: error }); }
  if (!response.ok) throw new Error(value?.error?.message ?? `Python request failed (HTTP ${response.status}).`);
  return value;
}
