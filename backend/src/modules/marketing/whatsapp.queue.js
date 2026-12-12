import mongoose from 'mongoose';

const whatsAppOutboxJobSchema = new mongoose.Schema(
  {
    idempotencyKey: { type: String, required: true, unique: true, index: true },
    jobType: {
      type: String,
      enum: ['op_registration_payment', 'op_payment_success', 'op_receipt_pdf', 'lab_report_pdf'],
      required: true,
    },
    module: { type: String, default: 'op-records' },
    recordId: { type: String, required: true },
    branch: { type: String, default: '' },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed', 'dead_letter'],
      default: 'pending',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    nextAttemptAt: { type: Date, default: Date.now, index: true },
    lockedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
    lastErrorCode: { type: String, default: '' },
    triggeredBy: { type: String, default: 'System' },
  },
  { timestamps: true }
);

export const WhatsAppOutboxJob =
  mongoose.models.WhatsAppOutboxJob || mongoose.model('WhatsAppOutboxJob', whatsAppOutboxJobSchema);

const PERMANENT_ERROR_CODES = new Set([
  '10', '100', '190', '131009', '131026', '131053', '131058',
  '132000', '132001', '132005', '132007', '132012', '132015', '132016',
]);

export const computeBackoffMs = (attemptNumber) => {
  // Exponential backoff: 30s, 2m, 10m
  const schedule = [30 * 1000, 2 * 60 * 1000, 10 * 60 * 1000];
  return schedule[Math.min(Math.max(attemptNumber - 1, 0), schedule.length - 1)];
};

/**
 * Atomically enqueues a transactional WhatsApp job with database-backed idempotency.
 */
export const enqueueWhatsAppJob = async ({
  idempotencyKey,
  jobType,
  module = 'op-records',
  recordId,
  branch = '',
  payload = {},
  triggeredBy = 'System',
  maxAttempts = 3,
}) => {
  if (!idempotencyKey || !jobType || !recordId) {
    return { enqueued: false, reason: 'Missing required job parameters' };
  }
  try {
    const job = await WhatsAppOutboxJob.create({
      idempotencyKey,
      jobType,
      module,
      recordId: String(recordId),
      branch,
      payload,
      triggeredBy,
      maxAttempts,
      status: 'pending',
      nextAttemptAt: new Date(),
    });
    return { enqueued: true, job };
  } catch (err) {
    if (err.code === 11000) {
      return { enqueued: false, duplicate: true, reason: 'Duplicate idempotencyKey ignored' };
    }
    console.warn('[WhatsAppQueue] Enqueue warning:', err.message);
    return { enqueued: false, error: err.message };
  }
};

let isWorkerTickRunning = false;
let workerTimer = null;

/**
 * Recovers jobs stuck in 'processing' (e.g. after backend restart) and processes pending jobs.
 */
export const processOutboxBatch = async (executorFn, batchSize = 5) => {
  if (isWorkerTickRunning || typeof executorFn !== 'function') return { processed: 0 };
  isWorkerTickRunning = true;
  let processed = 0;

  try {
    // Recover stale locks older than 5 minutes (restart resilience)
    const staleCutoff = new Date(Date.now() - 5 * 60 * 1000);
    await WhatsAppOutboxJob.updateMany(
      { status: 'processing', lockedAt: { $lt: staleCutoff } },
      { $set: { status: 'pending', lockedAt: null } }
    );

    for (let i = 0; i < batchSize; i++) {
      const now = new Date();
      const job = await WhatsAppOutboxJob.findOneAndUpdate(
        { status: 'pending', nextAttemptAt: { $lte: now } },
        { $set: { status: 'processing', lockedAt: now }, $inc: { attempts: 1 } },
        { sort: { nextAttemptAt: 1 }, new: true }
      );
      if (!job) break;

      processed += 1;
      try {
        const result = await executorFn(job);
        if (result?.skipped || result?.success) {
          job.status = 'completed';
          job.completedAt = new Date();
          job.lockedAt = null;
          job.lastError = '';
          await job.save();
        } else {
          const errCode = String(result?.errorCode || '');
          const isPermanent = PERMANENT_ERROR_CODES.has(errCode) || result?.retryable === false;
          job.lastError = result?.error || 'Dispatch failed';
          job.lastErrorCode = errCode;
          job.lockedAt = null;

          if (isPermanent || job.attempts >= job.maxAttempts) {
            job.status = 'dead_letter';
          } else {
            job.status = 'pending';
            job.nextAttemptAt = new Date(Date.now() + computeBackoffMs(job.attempts));
          }
          await job.save();
        }
      } catch (err) {
        job.lastError = err.message || 'Unexpected worker exception';
        job.lockedAt = null;
        if (job.attempts >= job.maxAttempts) {
          job.status = 'dead_letter';
        } else {
          job.status = 'pending';
          job.nextAttemptAt = new Date(Date.now() + computeBackoffMs(job.attempts));
        }
        await job.save();
      }
    }
  } catch (err) {
    console.warn('[WhatsAppQueue] Worker tick error:', err.message);
  } finally {
    isWorkerTickRunning = false;
  }

  return { processed };
};

export const startWhatsAppQueueWorker = (executorFn, intervalMs = 15000) => {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(() => {
    if (mongoose.connection.readyState === 1) {
      processOutboxBatch(executorFn, 5).catch(() => {});
    }
  }, intervalMs);
  if (typeof workerTimer.unref === 'function') workerTimer.unref();
  return workerTimer;
};
