import type { Bindings } from "./types";

type Job = "business" | "outbox" | "maintenance" | "browser_push";
export type AutomationSource = "scheduled" | "manual";
type JobStatus = "succeeded" | "needs_attention" | "failed" | "disabled";

export async function runAutomationJob(
  env: Bindings,
  source: AutomationSource,
  job: Job,
  run: () => Promise<void | Exclude<JobStatus, "failed">>,
) {
  const startedAt = new Date().toISOString();
  const startedAtMs = Date.now();
  const record = async (status: JobStatus) => {
    const finishedAt = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO automation_job_status(job,source,status,started_at,finished_at,last_succeeded_at)
      VALUES (?,?,?,?,?,?)
      ON CONFLICT(job,source) DO UPDATE SET
        status=CASE WHEN excluded.started_at>=started_at THEN excluded.status ELSE status END,
        finished_at=CASE WHEN excluded.started_at>=started_at THEN excluded.finished_at ELSE finished_at END,
        started_at=MAX(started_at,excluded.started_at),
        last_succeeded_at=NULLIF(MAX(COALESCE(last_succeeded_at,''),COALESCE(excluded.last_succeeded_at,'')),'')
    `).bind(job, source, status, startedAt, finishedAt, status === "succeeded" ? finishedAt : null).run();
  };
  let status;
  try {
    status = (await run()) ?? "succeeded";
  } catch (error) {
    await record("failed");
    console.error({
      event: "automation_job_failed",
      job,
      source,
      errorType: error instanceof Error ? error.name : "UnknownError",
      durationMs: Math.max(0, Date.now() - startedAtMs),
    });
    throw error;
  }
  await record(status);
  console.log({
    event: "automation_job",
    job,
    source,
    status,
    durationMs: Math.max(0, Date.now() - startedAtMs),
  });
}
