// src/view.tsx
import { defineView } from "@cmd/api/view";
import { reactView } from "@cmd/api/react";

// src/view/NowPlaying.tsx
import { useEffect, useMemo, useState } from "react";
import { useRpcEvent, useView, useWindow } from "@cmd/api/react";
import { Icon, IconButton, Inline, Text, TimeBar, View } from "@cmd/api/ui";

// src/nowplaying.ts
function nowPlayingPosition(n, now = Date.now()) {
  if (n.elapsed === null) return null;
  const p = n.playing && n.at !== null ? n.elapsed + (now - n.at) / 1e3 * (n.rate || 1) : n.elapsed;
  return Math.max(0, n.duration === null ? p : Math.min(n.duration, p));
}

// src/view/NowPlaying.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function formatTime(s) {
  const t = Math.max(0, Number.isFinite(s) ? s : 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor(t % 3600 / 60);
  const sec = Math.round(t % 60) === 60 ? 59 : Math.floor(t % 60);
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
function NowPlayingView() {
  const cmd = useView();
  const win = useWindow();
  const [np, setNp] = useState(void 0);
  useRpcEvent("changed", (n) => setNp(n));
  useEffect(() => {
    let live = true;
    void cmd.rpc.call("get").then((n) => live && setNp((cur) => cur === void 0 ? n : cur));
    return () => void (live = false);
  }, [cmd]);
  const label = np ? `${np.title}${np.artist ? ` \xB7 ${np.artist}` : ""}` : null;
  useEffect(() => win.setStatus(label ? { label } : null), [win, label]);
  useEffect(() => () => win.setStatus(null), [win]);
  const control = (p) => void cmd.rpc.call("control", { ...p });
  return /* @__PURE__ */ jsx(NowPlayingCard, { np, onControl: control });
}
function NoCover() {
  return /* @__PURE__ */ jsxs("div", { className: "np-nocover", children: [
    /* @__PURE__ */ jsx("span", { className: "np-nocover-lg", children: /* @__PURE__ */ jsx(Icon, { name: "music-note", size: 40, weight: "light" }) }),
    /* @__PURE__ */ jsx("span", { className: "np-nocover-sm", children: /* @__PURE__ */ jsx(Icon, { name: "music-note", size: 18 }) })
  ] });
}
function NowPlayingCard({ np, onControl }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!np?.playing) return;
    const t = setInterval(() => setNow(Date.now()), 1e3);
    return () => clearInterval(t);
  }, [np?.playing]);
  const reported = useMemo(() => np ? nowPlayingPosition(np) : null, [np]);
  if (np === void 0) return /* @__PURE__ */ jsx(View, {});
  if (np === null) return /* @__PURE__ */ jsx(View, { state: { kind: "empty", icon: "music-note", title: "Nothing playing", text: "Play something in Music, Spotify or a browser and it shows here." } });
  const pos = nowPlayingPosition(np, now);
  return /* @__PURE__ */ jsx(View, { children: /* @__PURE__ */ jsx("div", { className: "np", children: /* @__PURE__ */ jsxs("div", { className: "np-body", children: [
    /* @__PURE__ */ jsxs("div", { className: "np-head", children: [
      /* @__PURE__ */ jsx("div", { className: "np-art", children: np.artwork ? /* @__PURE__ */ jsx("img", { src: np.artwork, alt: "", draggable: false }) : /* @__PURE__ */ jsx(NoCover, {}) }),
      /* @__PURE__ */ jsxs("div", { className: "np-meta", children: [
        /* @__PURE__ */ jsx("div", { className: "np-title", style: { "--chars": Math.max(8, np.title.length) }, children: np.title }),
        /* @__PURE__ */ jsx(Text, { tone: "dim", truncate: true, children: [np.artist, np.album].filter(Boolean).join(" \xB7 ") || " " })
      ] })
    ] }),
    np.duration !== null && pos !== null && /* @__PURE__ */ jsxs("div", { className: "np-progress", children: [
      /* @__PURE__ */ jsx(TimeBar, { duration: np.duration, time: reported ?? pos, playing: np.playing, rate: np.rate, onSeek: (t) => onControl({ seek: t }) }),
      /* @__PURE__ */ jsxs(Inline, { justify: "between", children: [
        /* @__PURE__ */ jsx(Text, { tone: "dim", size: "sm", mono: true, children: formatTime(pos) }),
        /* @__PURE__ */ jsxs(Text, { tone: "dim", size: "sm", mono: true, children: [
          "\u2212",
          formatTime(np.duration - pos)
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "np-controls", children: [
      /* @__PURE__ */ jsx(IconButton, { icon: "skip-back", label: "Previous", onClick: () => onControl({ command: "previous" }) }),
      /* @__PURE__ */ jsx(IconButton, { icon: np.playing ? "pause" : "play", label: np.playing ? "Pause" : "Play", onClick: () => onControl({ command: "toggle" }) }),
      /* @__PURE__ */ jsx(IconButton, { icon: "skip-forward", label: "Next", onClick: () => onControl({ command: "next" }) })
    ] })
  ] }) }) });
}

// src/view.tsx
var view_default = defineView({
  activate(cmd) {
    cmd.subscriptions.push(cmd.windows.registerView("nowplaying", { mount: reactView(NowPlayingView), describe: () => ({ kind: null }) }));
  }
});
export {
  view_default as default
};
