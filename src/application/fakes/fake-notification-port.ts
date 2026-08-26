import { Target } from '../../domain/entities/target';
import { NotificationPort } from '../../domain/ports/notification.port';

export interface SentNotification {
  target: Target;
  message: string;
}

export class FakeNotificationPort implements NotificationPort {
  public readonly notifications: SentNotification[] = [];

  send(target: Target, message: string): Promise<void> {
    this.notifications.push({
      target,
      message,
    });

    return Promise.resolve();
  }
}
