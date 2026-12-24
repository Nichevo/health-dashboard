// The key that the Android app gets into your own database with, for its
// widgets, tiles and reminders (server/phone.ts). You make it in Cloudflare and
// enter it on any device. The server holds on to it until your phone has it:
// the app there gets it from this dashboard, by "Connect Android app".

import { call } from './database';

/** Both halves of a service token of Cloudflare Access. */
export interface PhoneKey { id: string; secret: string }

/** One half as it was copied. Cloudflare puts the name of the header in front of it. */
export const tidyHalf = (text: string) => text.trim().replace(/^CF-Access-Client-(Id|Secret)\s*:\s*/i, '');

/** The key, for as long as your phone hasn't got it. */
export const waitingKey = async (): Promise<PhoneKey | null> => (await call<{ key: PhoneKey | null }>('phone')).key;

export async function keepPhoneKey(key: PhoneKey): Promise<void> {
  const { ofHealthsync } = await call<{ ofHealthsync?: boolean }>('phone', key);
  if (ofHealthsync) throw new Error('This is the key of healthsync. Your phone needs one of its own.');
}
export const forgetPhone = (): Promise<unknown> => call('phone', { off: true });

/** Whether this key opens the door for your phone. Your own login stays out of it, or that would open Cloudflare's part. */
export async function opens({ id, secret }: PhoneKey): Promise<boolean> {
  const res = await fetch('/api/phone/hello', {
    method: 'POST', credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(20_000),
    headers: { 'x-hd': '1', 'content-type': 'application/json', 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret }, body: '{}',
  });
  return res.ok;
}

/** Opens the setup of the Android app with this dashboard's address and sheet, and the key if there's one for it. */
export function connectLink(host: string, sheet: string, key: PhoneKey | null): string {
  const q = new URLSearchParams({ host, sheet, ...key }).toString().replace(/\+/g, '%20');
  return `intent://connect?${q}#Intent;scheme=healthdash;package=app.healthdash;end`;
}
