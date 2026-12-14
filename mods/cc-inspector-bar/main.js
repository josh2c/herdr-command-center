// Command Center Zone C: Right Inspector Header (Cerebro-style)
// Tab switching lives in the unified topbar (`cc-tabs`); this header shows active panel + space context + HIDE.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, spaces, agents, theme, run } from "herdr";

const LABELS = {
  "insp-review": "REVIEW",
  "insp-files": "FILES",
  "insp-browser": "BROWSER",
  "insp-metrics": "METRICS",
  "insp-plans": "PLANS",
};

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export default class InspectorBar extends View {
  render() {
    const t = theme();
    const stack = findNode(layout(), "inspector-stack");
    const activeChild = stack?.active ?? "insp-review";
    const title = LABELS[activeChild] ?? "INSPECTOR";
    const activeSpace = spaces().find((s) => s.active);
    const agentCount = agents().length;

    return h_flex()
      .id("cc-inspector-tabs")
      .size_full()
      .px(8)
      .gap(8)
      .items_center()
      .justify_between()
      .bg(t.surface)
      .border_b(1)
      .border_color(t.border)
      .child(
        h_flex()
          .gap(7)
          .min_w(0)
          .items_center()
          .child(
            h_flex()
              .h(20)
              .px(7)
              .gap(5)
              .flex_none()
              .items_center()
              .rounded(2)
              .bg(t.chrome)
              .border(1)
              .border_color(t.border)
              .text_size(9.5)
              .font_semibold()
              .text_color(t.foreground)
              .child(title)
              .child(div().w(7).h(3).rounded(1).bg(t.accent))
          )
          .when(Boolean(activeSpace), (el) =>
            el.child(
              div()
                .min_w(0)
                .truncate()
                .text_size(9.5)
                .text_color(t.muted)
                .child(
                  `${(activeSpace.name || "SPACE").toUpperCase()}${
                    activeSpace.branch ? ` · ${activeSpace.branch.toUpperCase()}` : ""
                  }`
                )
            )
          )
      )
      .child(
        h_flex()
          .gap(6)
          .flex_none()
          .items_center()
          .child(
            div()
              .text_size(9)
              .text_color(t.dim)
              .child(`AGENTS [${String(agentCount).padStart(2, "0")}]`)
          )
          .child(
            h_flex()
              .id("cc-insp-close")
              .h(20)
              .px(7)
              .flex_none()
              .items_center()
              .justify_center()
              .rounded(2)
              .bg(t.chrome)
              .border(1)
              .border_color(t.border)
              .text_size(9)
              .font_semibold()
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Hide Inspector (Ctrl+Shift+I)")
              .on_click(() => run("layout.hide", { id: "inspector" }))
              .child("HIDE")
          )
      );
  }
}
