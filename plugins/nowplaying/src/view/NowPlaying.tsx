// The Now Playing window: the cover, track and position of whatever the Mac is playing (read by
// the core half), with play/pause, skips and a scrubber. The position moves on here from the last
// report, so the bar runs without the core sending every second. Small, it reads left to right;
// with room, it centres like an iPod: the cover at most of the width, the track and controls under
// it; really small, the cover is a thumbnail in front of the title (view.css).

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useRpcEvent, useView, useWindow } from "@cmd/api/react";
import { Icon, IconButton, Inline, Text, TimeBar, View } from "@cmd/api/ui";
import { nowPlayingPosition, type Control, type NowPlaying } from "../nowplaying.ts";

/** "1:05", "1:02:03". */
export function formatTime(s: number): string {
  const t = Math.max(0, Number.isFinite(s) ? s : 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = Math.round(t % 60) === 60 ? 59 : Math.floor(t % 60);
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function NowPlayingView() {
  const cmd = useView();
  const win = useWindow();
  const [np, setNp] = useState<NowPlaying | null | undefined>(undefined);
  useRpcEvent("changed", (n) => setNp(n as NowPlaying | null));
  useEffect(() => {
    let live = true;
    void cmd.rpc.call<NowPlaying | null>("get").then((n) => live && setNp((cur) => (cur === undefined ? n : cur)));
    return () => void (live = false);
  }, [cmd]);
  const label = np ? `${np.title}${np.artist ? ` · ${np.artist}` : ""}` : null;
  useEffect(() => win.setStatus(label ? { label } : null), [win, label]);
  useEffect(() => () => win.setStatus(null), [win]);
  const control = (p: Control) => void cmd.rpc.call("control", { ...p });
  return <NowPlayingCard np={np} onControl={control} />;
}

/** In place of a cover the player didn't send: the cover's box with a note, a large one and the thumbnail's (view.css shows the one that fits). */
function NoCover() {
  return (
    <div className="np-nocover">
      <span className="np-nocover-lg">
        <Icon name="music-note" size={40} weight="light" />
      </span>
      <span className="np-nocover-sm">
        <Icon name="music-note" size={18} />
      </span>
    </div>
  );
}

/** The widget, drawn. */
export function NowPlayingCard({ np, onControl }: { np: NowPlaying | null | undefined; onControl: (p: Control) => void }) {
  // The times tick each second; the bar runs on by itself from where the last report put it.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!np?.playing) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [np?.playing]);
  const reported = useMemo(() => (np ? nowPlayingPosition(np) : null), [np]);

  if (np === undefined) return <View />;
  if (np === null) return <View state={{ kind: "empty", icon: "music-note", title: "Nothing playing", text: "Play something in Music, Spotify or a browser and it shows here." }} />;
  const pos = nowPlayingPosition(np, now);
  return (
    <View>
      <div className="np">
        <div className="np-body">
          <div className="np-head">
            <div className="np-art">{np.artwork ? <img src={np.artwork} alt="" draggable={false} /> : <NoCover />}</div>
            <div className="np-meta">
              {/* Its length sets how large it can be (view.css): a short title grows a little with the window. */}
              <div className="np-title" style={{ "--chars": Math.max(8, np.title.length) } as CSSProperties}>{np.title}</div>
              <Text tone="dim" truncate>{[np.artist, np.album].filter(Boolean).join(" · ") || " "}</Text>
            </div>
          </div>
          {np.duration !== null && pos !== null && (
            <div className="np-progress">
              <TimeBar duration={np.duration} time={reported ?? pos} playing={np.playing} rate={np.rate} onSeek={(t) => onControl({ seek: t })} />
              <Inline justify="between">
                <Text tone="dim" size="sm" mono>{formatTime(pos)}</Text>
                <Text tone="dim" size="sm" mono>−{formatTime(np.duration - pos)}</Text>
              </Inline>
            </div>
          )}
          <div className="np-controls">
            <IconButton icon="skip-back" label="Previous" onClick={() => onControl({ command: "previous" })} />
            <IconButton icon={np.playing ? "pause" : "play"} label={np.playing ? "Pause" : "Play"} onClick={() => onControl({ command: "toggle" })} />
            <IconButton icon="skip-forward" label="Next" onClick={() => onControl({ command: "next" })} />
          </div>
        </div>
      </div>
    </View>
  );
}
