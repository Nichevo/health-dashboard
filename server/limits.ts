// How much of Cloudflare's free plan the dashboard's own database may use.
// Shared by the server functions and the app.
//
// The daily limits count every database on the account together. Copies and
// checks stop well short of them, which leaves room for everyday entries and
// for other apps, and keeps a mistake here from using up the whole day.

export interface Usage { read: number; written: number }

/** The free plan: rows read and written a day (starting at midnight UTC), and the size of one database. */
export const FREE: Usage & { bytes: number } = { read: 5_000_000, written: 100_000, bytes: 500_000_000 };

/** Copies and checks stop for the day once the database has used this much. */
export const BULK: Usage = { read: 2_500_000, written: 80_000 };
