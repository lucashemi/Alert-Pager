// The acknowledgement class is used to define an acknowledgement that is created when an alert is acknowledged.

export class Acknowledgement {
  constructor(
    public readonly alertId: string,
    public readonly targetId: string,
    public readonly acknowledgedAt: Date = new Date(),
  ) {}
}
