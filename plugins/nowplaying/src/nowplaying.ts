// What is playing, as both halves see it: the core half reads it (core/adapter.ts) and sends it
// to the view half (rpc "get", event "changed"), which draws it (view/NowPlaying.tsx).

/** What is playing; times in seconds, `at` in ms since the epoch. */
export interface NowPlaying {
  [key: string]: string | number | boolean | null;
  /** The app's bundle id: "com.spotify.client". */
  app: string;
  title: string;
  artist: string | null;
  album: string | null;
  playing: boolean;
  /** Length of the track, when the app says. */
  duration: number | null;
  /** Position at `at`; it moves on at `rate` while playing. */
  elapsed: number | null;
  at: number | null;
  rate: number;
  /** The cover as a data: URL. */
  artwork: string | null;
}

export const NOW_PLAYING_COMMANDS = ["toggle", "next", "previous", "back15", "forward15"] as const;
export type NowPlayingCommand = (typeof NOW_PLAYING_COMMANDS)[number];

/** What the view half asks the core half to do: a command, or a seek to a position in seconds. */
export interface Control {
  command?: NowPlayingCommand;
  seek?: number;
}

/** Where a track is now: its position moved on from `at` while it plays. */
export function nowPlayingPosition(n: Pick<NowPlaying, "elapsed" | "at" | "rate" | "playing" | "duration">, now = Date.now()): number | null {
  if (n.elapsed === null) return null;
  const p = n.playing && n.at !== null ? n.elapsed + ((now - n.at) / 1000) * (n.rate || 1) : n.elapsed;
  return Math.max(0, n.duration === null ? p : Math.min(n.duration, p));
}
