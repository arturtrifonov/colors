// The owner's session on the server, shared by the project list and the
// Stylos workspace. Without a server — a static host, the dev server — the
// session request fails and everything server-side stays hidden.
export type Session = { user: { name: string } | null; csrf: string }

export class Server {
  /** Whether a Colors server answered at all. */
  available = $state(false)
  /** The signed-in owner, or null. */
  session = $state.raw<Session | null>(null)

  constructor() { void this.load() }

  load = async () => {
    try {
      const response = await fetch('./api/session', { cache: 'no-store' })
      if (!response.ok) return
      const data = await response.json() as Session
      this.available = true
      this.session = data.user ? data : null
    } catch { /* no server here */ }
  }
  /** The server said the session ended. */
  signedOut = () => { this.session = null }
  /** End the owner's session on the server. */
  signOut = async () => {
    const session = this.session
    if (!session) return
    const response = await fetch('./auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf } })
    if (!response.ok && response.status !== 401) {
      const data = await response.json().catch(() => ({})) as { message?: string }
      throw new Error(data.message ?? 'The server could not sign you out.')
    }
    this.session = null
  }
}
