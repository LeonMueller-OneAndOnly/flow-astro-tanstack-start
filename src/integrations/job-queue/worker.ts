import "./registry";
import { Result } from "../../app/lib/framework/result";
import { createJobQueueWorker } from "./implementation";
import { jobs } from ".";

type JobQueueWorker = ReturnType<typeof createJobQueueWorker>;

const worker = createJobQueueWorker(jobs, {
  concurrency: 1,
});

// In dev, a change in the worker's module graph re-runs instrumentation, which
// evaluates this module again and starts a new worker (see the instrumentation
// integration). The previous instance lives in stale module scope, so it is
// reachable only through globalThis.
const globalWithWorker = globalThis as typeof globalThis & {
  __jobQueueWorker?: JobQueueWorker;
};

export function startJobQueueWorker() {
  const previous = globalWithWorker.__jobQueueWorker;
  globalWithWorker.__jobQueueWorker = worker;

  void Result.fromAsync(async () => {
    // Awaited before starting, so in-flight jobs finish on the old worker and
    // the concurrency limit holds across the handover.
    await previous?.stop();
    await worker.start();
  }).then((result) => {
    if (result.success) {
      console.log(previous ? "[job-queue]: Restarted worker" : "[job-queue]: Started worker");
    } else {
      console.error("[job-queue]: Failed to start worker", result.error);
    }
  });
}

export async function stopJobQueueWorker() {
  await worker.stop();
}
