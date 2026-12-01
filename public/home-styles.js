const stylesheet = document.querySelector("link[data-home-styles]");

function enableHomeStyles() {
  stylesheet.media = "all";
  document.querySelector("style[data-home-critical-css]")?.remove();
}

if (stylesheet) {
  if (stylesheet.sheet) {
    enableHomeStyles();
  } else {
    stylesheet.addEventListener("load", enableHomeStyles, { once: true });
  }
}
