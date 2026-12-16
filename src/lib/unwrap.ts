/** What a Server Action returns when it says no. See src/lib/result.ts. */
export type Failure = { failed: string };

const isFailure = (value: unknown): value is Failure =>
  typeof value === "object" && value !== null && "failed" in value;

/** Turns a returned failure back into an Error the calling component can show. */
export async function unwrap<T>(call: Promise<T | Failure>): Promise<T> {
  const result = await call;
  if (isFailure(result)) throw new Error(result.failed);
  return result as T;
}
