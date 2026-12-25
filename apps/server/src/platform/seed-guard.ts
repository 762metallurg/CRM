const localHosts = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** The server a connection string leads to, as `pg` reads it. */
function databaseHost(url: string, env: NodeJS.ProcessEnv) {
  const parsed = new URL(url)
  return parsed.searchParams.get('host') || parsed.hostname || env.PGHOST || 'localhost'
}

/** Why sample data should not go into this database, or null when it is a local development one. */
export function seedRefusal(config: { production: boolean; databaseUrl: string }, env = process.env) {
  if (config.production) return 'NODE_ENV is production'
  let host: string
  try {
    host = databaseHost(config.databaseUrl, env)
  } catch {
    return 'the host in DATABASE_URL cannot be read'
  }
  // A path is a Unix socket on this machine.
  return localHosts.has(host) || host.startsWith('/') ? null : `the database is on ${host}, not this computer`
}
