import { createRoot } from "react-dom/client";
import Panel from "~/components/Panel";
import css from "~/components/ui.css?inline";
import { Controller } from "./controller";
if (!document.getElementById("sightlines-extension")) {
  const host = document.createElement("div");
  host.id = "sightlines-extension";
  host.style.cssText =
    "all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none;";
  const shadow = host.attachShadow({ mode: "open" }),
    style = document.createElement("style"),
    canvas = document.createElement("canvas"),
    ui = document.createElement("div");
  style.textContent = css;
  shadow.append(style, canvas, ui);
  document.documentElement.append(host);
  for (const type of ["click", "pointerdown", "pointerup"])
    shadow.addEventListener(type, (event) => event.stopPropagation());
  const root = createRoot(ui);
  const controller = new Controller(host, canvas, (state, anchor) =>
    root.render(
      <Panel state={state} anchor={anchor} actions={controller.actions} />,
    ),
  );
  void controller.start().catch((error) => {
    console.error("[SPOTER-AI] Extension startup failed", error);
    root.render(
      <div className="sl-panel">
        გაფართოება ვერ ჩაიტვირთა. განაახლეთ გვერდი.
      </div>,
    );
  });
  window.addEventListener(
    "pagehide",
    (event) => {
      if (!event.persisted) {
        controller.dispose();
        root.unmount();
        host.remove();
      }
    },
    { once: true },
  );
}
