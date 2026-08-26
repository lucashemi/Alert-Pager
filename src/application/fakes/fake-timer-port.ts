import { AcknowledgementTimeout } from '../../domain/entities/acknowledgement-timeout';
import { TimerPort } from '../../domain/ports/timer.port';

export interface ScheduledTimer {
  timeout: AcknowledgementTimeout;
  delayMs: number;
}

export class FakeTimerPort implements TimerPort {
  public readonly timers: ScheduledTimer[] = [];

  schedule(timeout: AcknowledgementTimeout, delayMs: number): Promise<void> {
    this.timers.push({
      timeout,
      delayMs,
    });

    return Promise.resolve();
  }
}
