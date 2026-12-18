// Applies the saved theme and density before the app loads, to avoid a flash of the wrong theme.
(function () {
  try {
    var root = document.documentElement;
    var theme = localStorage.getItem("mm.theme");
    if (theme === "light" || theme === "dark")
      root.setAttribute("data-theme", theme);
    var density = localStorage.getItem("mm.density");
    if (density === "compact" || density === "comfortable")
      root.setAttribute("data-density", density);
  } catch (e) {
    /* storage unavailable: fall back to the system theme */
  }
})();
