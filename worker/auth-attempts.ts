import { sha256 } from "./security";
import type { Bindings } from "./types";

export async function allowAuthAttempt(env: Bindings, scope: string, value: string, limit: number) {
  const bucket = await sha256(`attempt:${scope}:${value}`);
  const entry = await env.DB.prepare(`
    INSERT INTO auth_rate_limit_buckets(bucket_hash,failures,window_started_at)
    VALUES (?,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(bucket_hash) DO UPDATE SET
      failures=CASE WHEN window_started_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes')
        THEN 1 ELSE MIN(failures+1,?) END,
      window_started_at=CASE WHEN window_started_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes')
        THEN excluded.window_started_at ELSE window_started_at END,
      updated_at=excluded.window_started_at
    RETURNING failures
  `).bind(bucket, limit + 1).first<{ failures: number }>();
  return (entry?.failures ?? limit + 1) <= limit;
}
