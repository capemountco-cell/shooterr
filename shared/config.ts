// Public, client-safe configuration for the hosted game.
//
// Phones and the TV exchange messages through Supabase Realtime "broadcast" on the
// project below. Broadcast doesn't touch the database (no tables, no migrations).
// The publishable key is designed to ship in client apps; it grants nothing
// beyond what the project's public Realtime settings allow.
export const SUPABASE_URL = "https://qxicmbqqyedtggaowvrr.supabase.co";
export const SUPABASE_KEY = "sb_publishable_2DraoIRP7pOVEWa6syJeFQ_iA6qyw5M";

/** Channel topic for a room code. Keep in sync with ios/…/Realtime.swift. */
export const roomTopic = (code: string) => `hh-room-${code.toUpperCase()}`;
