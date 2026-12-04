/** Hands a scanned QR code back to the screen that opened the scanner. */
let waiting: ((data: string) => void) | null = null;

export function awaitScan(handler: (data: string) => void) {
  waiting = handler;
}

export function deliverScan(data: string) {
  const handler = waiting;
  waiting = null;
  handler?.(data);
}
