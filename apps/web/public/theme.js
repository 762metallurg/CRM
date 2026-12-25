// Runs before first paint so the dark theme does not flash.
const stored = localStorage.getItem('theme')
const dark = stored ? stored === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
document.documentElement.classList.toggle('dark', dark)
