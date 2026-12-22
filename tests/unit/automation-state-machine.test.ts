import { describe, expect, it } from "vitest";
import {
  automationTaskOrder,
  canRetryTask,
  canTransitionTask,
  isActiveTaskStatus,
  isRetryableTaskFailure,
  nextTaskDelayMs,
  runIdempotencyKey,
  runStatusFromTasks,
  scheduleLockKey,
  shouldDeadLetter,
  stageIdempotencyKey,
  taskLockKey,
} from "@/lib/automation/state-machine";

describe("automation state machine", () => {
  it("allows only valid task transitions", () => {
    expect(canTransitionTask("queued", "running")).toBe(true);
    expect(canTransitionTask("running", "succeeded")).toBe(true);
    expect(canTransitionTask("running", "dead_letter")).toBe(true);
    expect(canTransitionTask("succeeded", "running")).toBe(false);
    expect(canTransitionTask("dead_letter", "queued")).toBe(false);
  });

  it("identifies active statuses", () => {
    expect(isActiveTaskStatus("queued")).toBe(true);
    expect(isActiveTaskStatus("running")).toBe(true);
    expect(isActiveTaskStatus("succeeded")).toBe(false);
    expect(isActiveTaskStatus("dead_letter")).toBe(false);
  });

  it("classifies retryable failures", () => {
    expect(isRetryableTaskFailure("UPSTREAM_ERROR")).toBe(true);
    expect(isRetryableTaskFailure("VALIDATION_ERROR")).toBe(false);
    expect(isRetryableTaskFailure("NOT_CONFIGURED")).toBe(false);
    expect(isRetryableTaskFailure(null)).toBe(false);
  });

  it("retries transient failures before dead-lettering", () => {
    const retry = {
      status: "failed" as const,
      maxAttempts: 3,
      errorCode: "UPSTREAM_ERROR",
    };
    expect(canRetryTask({ ...retry, attemptCount: 1 })).toBe(true);
    expect(canRetryTask({ ...retry, attemptCount: 3 })).toBe(false);
    expect(shouldDeadLetter({ ...retry, attemptCount: 3 })).toBe(true);
    expect(shouldDeadLetter({ ...retry, attemptCount: 1 })).toBe(false);
    expect(
      shouldDeadLetter({
        status: "failed",
        attemptCount: 1,
        maxAttempts: 3,
        errorCode: "VALIDATION_ERROR",
      }),
    ).toBe(true);
  });

  it("uses bounded exponential backoff", () => {
    expect(nextTaskDelayMs({ attemptNo: 1, baseMs: 1000, maxMs: 5000 })).toBe(1000);
    expect(nextTaskDelayMs({ attemptNo: 2, baseMs: 1000, maxMs: 5000 })).toBe(2000);
    expect(nextTaskDelayMs({ attemptNo: 10, baseMs: 1000, maxMs: 5000 })).toBe(5000);
  });

  it("derives run status from task statuses", () => {
    expect(runStatusFromTasks(["succeeded", "succeeded"])).toBe("succeeded");
    expect(runStatusFromTasks(["succeeded", "failed"])).toBe("partial");
    expect(runStatusFromTasks(["failed", "failed"])).toBe("failed");
    expect(runStatusFromTasks(["succeeded", "dead_letter"])).toBe("dead_letter");
  });

  it("builds stable idempotency and lock keys", () => {
    expect(stageIdempotencyKey("run-1", "matching")).toBe(
      "automation-task:run-1:matching",
    );
    expect(
      runIdempotencyKey({
        userId: "user-1",
        scheduleId: "schedule-1",
        triggerType: "schedule",
        scheduledFor: "2026-12-21T09:00:00.000Z",
      }),
    ).toBe("automation-run:user-1:schedule-1:schedule:2026-12-21T09:00:00.000Z");
    expect(scheduleLockKey("schedule-1")).toBe("automation-schedule:schedule-1");
    expect(taskLockKey("task-1")).toBe("automation-task-lock:task-1");
    expect(automationTaskOrder[0]).toBe("discovery");
    expect(automationTaskOrder.at(-1)).toBe("submission");
  });
});
