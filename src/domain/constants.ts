// Domain-wide constants.

// A target must acknowledge an alert within 15 minutes before the incident
// escalates to the next policy level (BR-04).
export const ACKNOWLEDGEMENT_TIMEOUT_MS = 15 * 60 * 1000;
