// Targets are the entities that can be notified. They can be either an email address or a phone number.

export type Target =
  | {
      id: string;
      type: 'EMAIL';
      email: string;
    }
  | {
      id: string;
      type: 'SMS';
      phoneNumber: string;
    };
