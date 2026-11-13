// What Now Playing reads from the MediaRemote adapter (core/adapter.ts fromRaw), where a track is
// now (nowplaying.ts), and how the window writes times (view/NowPlaying.tsx).
import { describe, expect, it } from "vitest";
import { fromRaw } from "../src/core/adapter.ts";
import { nowPlayingPosition } from "../src/nowplaying.ts";
import { formatTime } from "../src/view/NowPlaying.tsx";

describe("the adapter's payload", () => {
  it("becomes a NowPlaying in seconds and ms, its cover a data: URL", () => {
    const np = fromRaw({ title: "Song", artist: "Band", bundleIdentifier: "com.spotify.client", playing: true, durationMicros: 200e6, elapsedTimeMicros: 10e6, timestampEpochMicros: 5e9, playbackRate: 1, artworkData: "AAA", artworkMimeType: "image/png" });
    expect(np).toEqual({ app: "com.spotify.client", title: "Song", artist: "Band", album: null, playing: true, duration: 200, elapsed: 10, at: 5e6, rate: 1, artwork: "data:image/png;base64,AAA" });
  });

  it("is nothing without a title or an app, and has no length when the app says 0", () => {
    expect(fromRaw({ bundleIdentifier: "x" })).toBeNull();
    expect(fromRaw({ title: "t" })).toBeNull();
    expect(fromRaw({ title: "t", parentApplicationBundleIdentifier: "p", durationMicros: 0 })).toMatchObject({ app: "p", duration: null, rate: 1, artwork: null });
  });
});

describe("the position", () => {
  const np = { elapsed: 10, at: 1000, rate: 1, playing: true, duration: 30 };
  it("moves on while playing, at its rate, up to the length", () => {
    expect(nowPlayingPosition(np, 6000)).toBe(15);
    expect(nowPlayingPosition({ ...np, rate: 2 }, 6000)).toBe(20);
    expect(nowPlayingPosition(np, 100_000)).toBe(30);
    expect(nowPlayingPosition({ ...np, playing: false }, 6000)).toBe(10);
    expect(nowPlayingPosition({ ...np, elapsed: null }, 6000)).toBeNull();
  });

  it("is written as m:ss or h:mm:ss", () => {
    expect([65, 3723, 0, 59.6, -3].map(formatTime)).toEqual(["1:05", "1:02:03", "0:00", "0:59", "0:00"]);
  });
});
