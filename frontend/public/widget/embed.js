(function () {
  if (window.__AI_SALES_WIDGET_LOADED__) {
    return;
  }
  window.__AI_SALES_WIDGET_LOADED__ = true;

  var script = document.currentScript;
  var scriptSrc = script && script.src ? script.src : "";
  var scriptOrigin = scriptSrc ? new URL(scriptSrc, window.location.href).origin : window.location.origin;

  var apiBase = (script && script.dataset && script.dataset.apiBase) || "http://localhost:8000";
  var widgetSrc = (script && script.dataset && script.dataset.widgetSrc) || scriptOrigin + "/widget";
  var position = (script && script.dataset && script.dataset.position) || "right";

  var width = (script && script.dataset && script.dataset.width) || "360";
  var height = (script && script.dataset && script.dataset.height) || "560";
  var bubbleLabel = (script && script.dataset && script.dataset.bubbleLabel) || "Chat";
  var themeColor = (script && script.dataset && script.dataset.themeColor) || "#2563eb";
  var zIndex = (script && script.dataset && script.dataset.zIndex) || "999999";

  var root = document.createElement("div");
  root.id = "ai-sales-widget-root";
  root.style.position = "fixed";
  root.style.bottom = "16px";
  root.style.zIndex = zIndex;
  root.style[position === "left" ? "left" : "right"] = "16px";

  var button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", "Open AI Sales Widget");
  button.textContent = bubbleLabel;
  button.style.minWidth = "56px";
  button.style.height = "56px";
  button.style.padding = "0 18px";
  button.style.borderRadius = "9999px";
  button.style.border = "0";
  button.style.background = themeColor;
  button.style.color = "#ffffff";
  button.style.fontFamily = "system-ui, sans-serif";
  button.style.fontWeight = "600";
  button.style.cursor = "pointer";
  button.style.boxShadow = "0 10px 24px rgba(0,0,0,0.2)";

  var frameWrap = document.createElement("div");
  frameWrap.style.display = "none";
  frameWrap.style.width = width + "px";
  frameWrap.style.height = height + "px";
  frameWrap.style.marginBottom = "10px";
  frameWrap.style.borderRadius = "14px";
  frameWrap.style.overflow = "hidden";
  frameWrap.style.boxShadow = "0 14px 40px rgba(0,0,0,0.24)";
  frameWrap.style.background = "#ffffff";

  var iframe = document.createElement("iframe");
  iframe.src =
    widgetSrc +
    "?apiBase=" +
    encodeURIComponent(apiBase) +
    "&themeColor=" +
    encodeURIComponent(themeColor);
  iframe.title = "AI Sales Widget";
  iframe.style.width = "100%";
  iframe.style.height = "100%";
  iframe.style.border = "0";
  iframe.allow = "clipboard-write";

  frameWrap.appendChild(iframe);

  button.addEventListener("click", function () {
    var open = frameWrap.style.display === "block";
    frameWrap.style.display = open ? "none" : "block";
  });

  root.appendChild(frameWrap);
  root.appendChild(button);
  document.body.appendChild(root);
})();
