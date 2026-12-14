// Terminal Ctrl-click link handler for localhost URLs -> opens Command Center Browser Preview tab.

import { run, setShared } from "herdr";

export function handleLink(click) {
  if (click?.link?.kind !== "url" || !click.link.url) return "pass";
  setShared("cc.preview.url", click.link.url);
  setShared("cc.preview.trigger", Date.now());
  run("layout.select", { stack: "inspector-stack", child: "insp-browser" });
  run("layout.show", { id: "inspector" });
  return "handled";
}
