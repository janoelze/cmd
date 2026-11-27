// Alerts in cmd's look, one per kind the app asks today (each was a native macOS alert):
// a confirm before something that can't be undone, a choice of ways on, a warning with
// the text it's about, a failure with only OK, news with Later. All start open.
import { useState } from "react";
import { Button } from "./button.tsx";
import { AlertDialog, Alerts, ask, type AlertOptions } from "./alert.tsx";

/** One alert, open, answering closes it (a button reopens it). */
function Shown(props: AlertOptions) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Show</Button>
      <AlertDialog open={open} {...props} onAnswer={() => setOpen(false)} />
    </>
  );
}

/** Closing a workspace with things running in it: the danger button is the answer it asks about. */
export const CloseWorkspace = () => (
  <Shown
    tone="danger"
    title="Close the workspace “cmd”?"
    detail="Its 4 terminals and 2 windows will be closed. 1 agent will end; Claude and Codex sessions can be resumed. It stays under Recent, to open again later."
    buttons={[
      { value: "cancel", label: "Cancel" },
      { value: "close", label: "Close Workspace", primary: true },
    ]}
  />
);

/** Moving to the Trash: recoverable, so a warning, not a danger. */
export const Trash = () => (
  <Shown
    title="Move “build” to the Trash?"
    detail="The folder and everything in it go to the Trash. You can put them back from there."
    buttons={[
      { value: "cancel", label: "Cancel" },
      { value: "trash", label: "Move to Trash", primary: true },
    ]}
  />
);

/** Unsaved text: three ways on, the one that loses work in red but not the default. */
export const Unsaved = () => (
  <Shown
    title="Save changes to “notes.md”?"
    detail="Your changes will be lost if you don't save them."
    buttons={[
      { value: "discard", label: "Don't Save", destructive: true },
      { value: "cancel", label: "Cancel" },
      { value: "save", label: "Save", primary: true },
    ]}
  />
);

/** A paste that looks risky: the text it's about, as it is. */
export const Paste = () => (
  <Shown
    title="Paste this text?"
    detail="It has 3 lines, so each runs as you paste it."
    preview={"cd ~/src/cmd\ngit reset --hard origin/master\npnpm install"}
    buttons={[
      { value: "cancel", label: "Cancel" },
      { value: "paste", label: "Paste", primary: true },
    ]}
  />
);

/** Something failed: only OK, Escape takes it too. */
export const Failed = () => (
  <Shown tone="danger" title="Couldn't move “build”" detail="You don't have permission to write to “/usr/local”." buttons={[{ value: "cancel", label: "OK", primary: true }]} />
);

/** News, with a way to put it off. */
export const UpdateReady = () => (
  <Shown
    tone="info"
    title="cmd 0.42.0 is ready"
    detail="Restart cmd to finish updating, or it installs the next time you quit. Terminals keep running."
    buttons={[
      { value: "cancel", label: "Later" },
      { value: "restart", label: "Restart Now", primary: true },
    ]}
  />
);

/** Several ways on, and a checkbox across from them. */
export const OpenLink = () => (
  <Shown
    title="Open this link in Safari?"
    detail="It came from a terminal's output."
    preview="https://example.com/download/setup.pkg"
    check={{ label: "Don't ask for example.com" }}
    buttons={[
      { value: "cancel", label: "Cancel" },
      { value: "copy", label: "Copy Link" },
      { value: "open", label: "Open", primary: true },
    ]}
  />
);

/** ask() from anywhere: resolves with the button pressed; two asked at once show one after the other (the page's first <Alerts/> shows them: here the UI Workbench's, as the app's pages mount one; this second one stays empty). */
export const Asking = () => {
  const [said, setSaid] = useState("");
  const go = async () => {
    const a = ask({ title: "First question?", buttons: [{ value: "cancel", label: "Cancel" }, { value: "yes", label: "Yes", primary: true }] });
    const b = ask({ tone: "info", title: "Second, after the first", buttons: [{ value: "ok", label: "OK", primary: true }] });
    setSaid(`${(await a).value}, ${(await b).value}`);
  };
  return (
    <>
      <Button onClick={() => void go()}>Ask twice</Button> {said}
      <Alerts />
    </>
  );
};
