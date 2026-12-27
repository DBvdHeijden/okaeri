const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: dark)");
const KEY = "okaeri.theme";

// Until you pick a theme, the page follows the system's.
system.addEventListener("change", () => {
  if (!localStorage.getItem(KEY)) root.dataset.theme = system.matches ? "dark" : "light";
});

export function toggleTheme() {
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  const apply = () => {
    root.dataset.theme = next;
    localStorage.setItem(KEY, next);
  };
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
  root.dataset.themeTransition = next === "dark" ? "down" : "up";
  document.startViewTransition(apply).finished.finally(() => delete root.dataset.themeTransition);
}
