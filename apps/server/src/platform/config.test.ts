import { describe, expect, it } from 'vitest'
import { loadConfig } from './config.ts'

const production = { NODE_ENV: 'production', BETTER_AUTH_SECRET: 'x'.repeat(32) }

describe('public address', () => {
  it('is required in production', () => {
    expect(() => loadConfig(production)).toThrow('APP_URL is required in production')
  })

  it('comes from APP_URL, else from the address Render provides', () => {
    const render = { ...production, RENDER_EXTERNAL_URL: 'https://nytka.onrender.com' }
    expect(loadConfig(render).appUrl).toBe('https://nytka.onrender.com')
    expect(loadConfig({ ...render, APP_URL: 'https://crm.example.com' }).appUrl).toBe('https://crm.example.com')
  })

  it('defaults to the Vite server in development', () => {
    expect(loadConfig({}).appUrl).toBe('http://localhost:5173')
  })
})
