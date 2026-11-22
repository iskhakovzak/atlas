import {z} from 'zod';
import {normalizeUzPhone} from '../auth/core.ts';

export const launchContactFields = z.object({
  phone: z.string().max(32).transform((phone) => normalizeUzPhone(phone))
    .pipe(z.string().regex(/^\+998\d{9}$/)),
  telegramUsername: z.string().trim().max(33).transform((value) => value.replace(/^@/, ''))
    .pipe(z.string().regex(/^(?:[a-z0-9_]{4,32})?$/i)).optional(),
});

export const launchContactSchema = launchContactFields.extend({savedAt:z.number().int().nonnegative()});

export function needsContactPhone(method: string | undefined, phone?: string) {
  return (method === 'google' || method === 'telegram') && !normalizeUzPhone(phone);
}
