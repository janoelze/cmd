// The window shell (window.tsx): the title bar in each colour a window can be given.
import type { CSSProperties } from "react";
import { allThemes, themeVars, TINTS, type TintName } from "./themes/registry.ts";
import { Window, WindowBar, WindowBarMenu, WindowBody, WindowFrame } from "./window.tsx";

const Tinted = ({ tint, selected }: { tint?: TintName; selected?: boolean }) => (
  <Window selected={selected} style={{ position: "relative", height: 64 }}>
    <WindowBody>
      <WindowBar tint={tint} icon="terminal" name={tint ?? "none"}>
        <span className="ui-window-bar-meta">~/src/cmd</span>
        <WindowBarMenu>All</WindowBarMenu>
      </WindowBar>
      <div style={{ flex: 1, background: "var(--window-bg)" }} />
    </WindowBody>
    <WindowFrame />
  </Window>
);

/** Every tint in the theme in use, unselected and selected. */
export const Tints = () => (
  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-3)", width: 640 }}>
    {[undefined, ...TINTS].flatMap((t) => [<Tinted key={`${t}`} tint={t} />, <Tinted key={`${t}-selected`} tint={t} selected />])}
  </div>
);

/** Every tint in every built-in theme: eight that can be told apart, and belong to the theme. */
export const EveryTheme = () => (
  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "var(--space-2)", width: 820 }}>
    {allThemes().map((t) => (
      <div key={t.id} className="ui-theme" data-appearance={t.appearance} style={{ ...(themeVars(t) as CSSProperties), display: "flex", flexDirection: "column", gap: "var(--space-1)", padding: "var(--space-2)", color: "var(--text)", fontSize: "var(--text-sm)", background: "var(--bg)" }}>
        {t.title}
        {TINTS.map((n) => (
          <WindowBar key={n} tint={n} icon="terminal" name={n}>
            <span className="ui-window-bar-meta">~/src</span>
          </WindowBar>
        ))}
      </div>
    ))}
  </div>
);
