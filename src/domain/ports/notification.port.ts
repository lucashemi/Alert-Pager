// The notification port is used to send notifications to targets.
// It does not define how the notifications are sent, it just defines the interface for sending notifications.
// For example, it could be implemented using an email service like SendGrid, an SMS service like Twilio, or any other notification service.

import { Target } from '../entities/target';

export interface NotificationPort {
  send(target: Target, message: string): Promise<void>;
}
