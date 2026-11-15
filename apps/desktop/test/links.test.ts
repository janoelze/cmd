// cmd:// links (shared/links.ts): the website's cmd://plugin/<id> and cmd://theme/<id> ask for a
// Settings page (Plugins, Appearance) and the entry on it, and nothing else from the URL is used;
// anything that isn't exactly one of them is refused. Opening Settings on it (main/links.ts,
// settings/useFocusEntry.ts) never installs.
import { describe, expect, it } from "vitest";
import { linkInArgs, parseCmdLink } from "../src/shared/links.ts";

describe("parseCmdLink", () => {
  it("asks for the Settings page and entry of a plugin's and a theme's link", () => {
    expect(parseCmdLink("cmd://plugin/jan.pomodoro")).toEqual({ page: "plugins", focus: "jan.pomodoro" });
    expect(parseCmdLink("cmd://theme/jan.sunrise")).toEqual({ page: "appearance", focus: "jan.sunrise" });
    expect(parseCmdLink("cmd://theme/sunrise")).toEqual({ page: "appearance", focus: "sunrise" });
    expect(parseCmdLink("cmd://plugin/jan.pomodoro/")).toEqual({ page: "plugins", focus: "jan.pomodoro" });
    expect(parseCmdLink("CMD://PLUGIN/jan.pomodoro")).toEqual({ page: "plugins", focus: "jan.pomodoro" });
  });

  it("uses only the kind and the id: a query or fragment changes nothing", () => {
    expect(parseCmdLink("cmd://plugin/jan.pomodoro?install=1&asset=https://evil.example/x.tgz#now")).toEqual({ page: "plugins", focus: "jan.pomodoro" });
    expect(parseCmdLink("cmd://theme/jan.sunrise?sha256=00")).toEqual({ page: "appearance", focus: "jan.sunrise" });
  });

  it("refuses anything else", () => {
    for (const bad of [
      "cmd://plugin/",
      "cmd://plugin",
      "cmd://plugin/Jan.Pomodoro",
      "cmd://plugin/pomodoro", // a plugin id has a publisher
      "cmd://plugin/jan.pomodoro/extra",
      "cmd://plugin/..%2F..%2Fetc",
      "cmd://plugin/jan.pomodoro%2Fx",
      "cmd://plugin//jan.pomodoro",
      "cmd://theme/a.b.c",
      "cmd://widget/jan.x",
      "cmd://user@plugin/jan.pomodoro",
      "cmd://plugin:80/jan.pomodoro",
      "https://plugin/jan.pomodoro",
      "cmd-plugin://jan.pomodoro/x",
      "cmd:plugin/jan.pomodoro",
      `cmd://plugin/${"a".repeat(400)}.b`,
      "cmd://plugin/%E0%A4%A",
      "",
      42,
      null,
    ])
      expect(parseCmdLink(bad), String(bad)).toBeNull();
  });
});

describe("linkInArgs", () => {
  it("finds a link among a process's arguments (Windows and Linux hand it over so)", () => {
    expect(linkInArgs(["/Applications/cmd.app/Contents/MacOS/cmd", "--flag", "cmd://theme/jan.sunrise"])).toEqual({ page: "appearance", focus: "jan.sunrise" });
    expect(linkInArgs(["cmd", "cmd://plugin/../x"])).toBeNull();
    expect(linkInArgs(["cmd"])).toBeNull();
  });
});
