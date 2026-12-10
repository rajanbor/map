// Lets the small-screen menu start closed without hiding it when scripts are off.
document.documentElement.classList.add("js");

// Loaded before the page renders, so a saved theme does not flash.
try {
  const theme = localStorage.getItem("theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {
  // Storage can be blocked. The system theme still applies.
}
