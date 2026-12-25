// Runs before first paint so the dark theme does not flash.
const stored = localStorage.getItem('theme')
const dark = stored ? stored === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
document.documentElement.classList.toggle('dark', dark)

// The content security policy forbids eval, and Zod reports a violation just by probing for it while schemas are
// built. So this has to be set before any module loads. e2e/security.spec.ts fails if it stops working.
globalThis.__zod_globalConfig = { jitless: true }
