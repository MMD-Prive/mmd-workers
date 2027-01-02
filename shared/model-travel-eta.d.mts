export function travelEtaFromEvents(value: unknown, now?: number, binding?: string): Record<string, any>;
export function travelEtaFromSession(fields: Record<string, unknown> | null | undefined, now?: number, binding?: string, reports?: unknown[]): Record<string, any>;
export function travelClock(eta: Record<string, any> | null, state: string, lang?: string, now?: number): string;
