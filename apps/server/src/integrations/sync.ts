/** A connected account, as handed to a sync function. */
export interface SyncAccount {
  id: string
  workspaceId: string
  /** The account's own address, lower case. */
  email: string
  /** A current access token. Ask before each call; it is cached. */
  accessToken(): Promise<string>
}
