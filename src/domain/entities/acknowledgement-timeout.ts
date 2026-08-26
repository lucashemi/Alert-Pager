// AcknowledgementTimeout represents the expiration of the configured acknowledgement window.

export class AcknowledgementTimeout {
  constructor(
    public readonly incidentId: string,
    public readonly alertId: string,
    public readonly level: number,
    public readonly version: number,
  ) {}
}
