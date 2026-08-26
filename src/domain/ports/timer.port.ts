// The timer port is used to schedule timeouts for acknowledgements.
// It does not define how the timeouts are scheduled, it just defines the interface for scheduling timeouts.
// For example, it could be implemented using a setTimeout function, AWS SQS, or any other scheduling mechanism.

import { AcknowledgementTimeout } from '../entities/acknowledgement-timeout';

export interface TimerPort {
  schedule(timeout: AcknowledgementTimeout, delayMs: number): Promise<void>;
}
