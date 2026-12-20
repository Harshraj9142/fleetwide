import { invoke } from '@forge/bridge';

export async function call<T>(name: string, payload?: unknown): Promise<T> {
  const r = (await invoke(name, payload as any)) as unknown as { ok: boolean; data?: T; error?: string };
  if (!r?.ok) throw new Error(r?.error ?? 'Request failed');
  return r.data as T;
}
