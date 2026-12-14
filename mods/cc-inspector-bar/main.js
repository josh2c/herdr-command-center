// Command Center Zone C: Right Inspector Stack Header
// Controls `inspector-stack` (Review | Files | Browser | Metrics | Plans)

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, theme, run } from "herdr";

const TABS = [
  { id: "review", child: "insp-review", label: "Review" },
  { id: "files", child: "insp-files", label: "Files" },
  { id: "browser", child: "insp-browser", label: "Browser" },
  { id: "metrics", child: "insp-metrics", label: "Metrics" },
  { id: "plans", child: "insp-plans", label: "Plans" },
];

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

    return h_flex()
      .id("cc-inspector-tabs")
      .size_full()
      .px(6)
      .gap(2)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .children(
        TABS.map((tab) => {
          const on = tab.child === activeChild;
          return h_flex()
            .id(`cc-insp-tab-${tab.id}`)
            .h(24)
            .px(7)
            .flex_none()
            .items_center()
            .rounded(5)
            .text_size(11)
            .when(on, (el) =>
              el.bg(t.selected).text_color(t.foreground).font_medium()
            )
            .when(!on, (el) =>
              el
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
            )
            .cursor_pointer()
            .on_click(() =>
              run("layout.select", {
                stack: "inspector-stack",
                child: tab.child,
              })
            )
            .child(tab.label);
        })
      )
      .child(div().flex_1())
      .child(
        h_flex()
          .id("cc-insp-close")
          .size(22)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(4)
          .text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .cursor_pointer()
          .tooltip("Collapse Inspector (Ctrl+Shift+I)")
          .on_click(() => run("layout.hide", { id: "inspector" }))
          .child(svg("mods/workspace-chrome/x.svg").size(12))
      );
  }
}
