/** Tests use their own databases next to the development one, never the development data. */
export function testDatabaseUrl(name = `nytka_test${process.env.TEST_DB_SUFFIX ?? ''}`) {
  const url = new URL(process.env.DATABASE_URL ?? 'postgres://nytka:nytka_dev@localhost:5432/nytka')
  url.pathname = `/${name}`
  return url.toString()
}
