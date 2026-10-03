import React from 'react'
import {
  Button,
  Input,
  Spinner,
  Text,
} from '@fluentui/react-components'
import {
  ArrowLeft20Regular,
  Key20Regular,
  LockClosed20Regular,
  Mail20Regular,
  ShieldCheckmark20Regular,
} from '@fluentui/react-icons'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import AdminApp from './AdminApp'
import { isSupabaseConfigured, supabase } from './supabase'

type GateState =
  | { status: 'loading' }
  | { status: 'signedOut'; message?: string }
  | { status: 'checking'; user: User }
  | { status: 'authorized'; user: User; role: string }
  | { status: 'forbidden'; email?: string }
  | { status: 'configMissing' }

async function checkAdmin(client: SupabaseClient, user: User) {
  const { data, error } = await client
    .from('admin_users')
    .select('role, active')
    .eq('user_id', user.id)
    .eq('active', true)
    .maybeSingle()

  if (error || !data) {
    return { allowed: false as const }
  }

  return {
    allowed: true as const,
    role: String(data.role || 'admin'),
  }
}

export default function AdminGate() {
  const [state, setState] = React.useState<GateState>({ status: 'loading' })
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const authorizeUser = React.useCallback(async (user: User) => {
    const client = supabase

    if (!client) {
      setState({ status: 'configMissing' })
      return
    }

    setState({ status: 'checking', user })

    const result = await checkAdmin(client, user)

    if (!result.allowed) {
      await client.auth.signOut()
      setState({ status: 'forbidden', email: user.email })
      return
    }

    setState({
      status: 'authorized',
      user,
      role: result.role,
    })
  }, [])

  React.useEffect(() => {
    const client = supabase

    if (!isSupabaseConfigured || !client) {
      setState({ status: 'configMissing' })
      return
    }

    let mounted = true

    const initialize = async () => {
      const { data } = await client.auth.getSession()

      if (!mounted) return

      const user = data.session?.user

      if (!user) {
        setState({ status: 'signedOut' })
        return
      }

      await authorizeUser(user)
    }

    void initialize()

    const { data: authListener } = client.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted) return

        if (event === 'SIGNED_OUT' || !session?.user) {
          setState({ status: 'signedOut' })
        }
      },
    )

    return () => {
      mounted = false
      authListener.subscription.unsubscribe()
    }
  }, [authorizeUser])

  const login = async (event: React.FormEvent) => {
    event.preventDefault()

    const client = supabase
    if (!client) {
      setState({ status: 'configMissing' })
      return
    }

    setSubmitting(true)

    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim(),
      password,
    })

    if (error || !data.user) {
      setState({
        status: 'signedOut',
        message: 'Email or password is incorrect.',
      })
      setSubmitting(false)
      return
    }

    await authorizeUser(data.user)
    setSubmitting(false)
  }

  const logout = async () => {
    const client = supabase
    if (client) await client.auth.signOut()
    setState({ status: 'signedOut' })
  }

  if (state.status === 'authorized') {
    return (
      <AdminApp
        adminEmail={state.user.email ?? 'Admin'}
        adminRole={state.role}
        onLogout={logout}
      />
    )
  }

  if (state.status === 'loading' || state.status === 'checking') {
    return (
      <div className="admin-auth-page">
        <div className="admin-auth-card loading-card">
          <div className="admin-auth-logo">Ab</div>
          <Spinner size="medium" />
          <Text weight="semibold">Checking admin access…</Text>
        </div>
      </div>
    )
  }

  if (state.status === 'configMissing') {
    return (
      <div className="admin-auth-page">
        <div className="admin-auth-card">
          <div className="admin-auth-logo">Ab</div>

          <div className="admin-auth-title">
            <ShieldCheckmark20Regular />
            <div>
              <Text size={500} weight="semibold">
                Admin access is locked
              </Text>
              <Text size={200}>
                Supabase authentication has not been configured yet.
              </Text>
            </div>
          </div>

          <div className="admin-auth-info">
            <b>No insecure fallback is enabled.</b>
            <span>
              Add the Supabase URL and publishable/anon key to{' '}
              <code>.env.local</code>, then authorize the owner account in the{' '}
              <code>admin_users</code> table.
            </span>
          </div>

          <a className="admin-back-link" href="/">
            <ArrowLeft20Regular />
            Back to Mil Abbr Tools
          </a>
        </div>
      </div>
    )
  }

  if (state.status === 'forbidden') {
    return (
      <div className="admin-auth-page">
        <div className="admin-auth-card">
          <div className="admin-auth-logo">Ab</div>

          <div className="admin-auth-title">
            <LockClosed20Regular />
            <div>
              <Text size={500} weight="semibold">Access denied</Text>
              <Text size={200}>
                {state.email || 'This account'} is not an authorised Mil Abbr
                admin.
              </Text>
            </div>
          </div>

          <Button
            appearance="primary"
            onClick={() => {
              setEmail('')
              setPassword('')
              setState({ status: 'signedOut' })
            }}
          >
            Return to login
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="admin-auth-page">
      <form className="admin-auth-card" onSubmit={login}>
        <div className="admin-auth-logo">Ab</div>

        <div className="admin-auth-copy">
          <Text size={600} weight="semibold">Mil Abbr Admin</Text>
          <Text size={200}>
            Sign in with an authorised administrator account.
          </Text>
        </div>

        <label className="admin-auth-field">
          <span>Email</span>
          <Input
            value={email}
            onChange={(_, data) => setEmail(data.value)}
            type="email"
            autoComplete="username"
            contentBefore={<Mail20Regular />}
            placeholder="admin@example.com"
            required
          />
        </label>

        <label className="admin-auth-field">
          <span>Password</span>
          <Input
            value={password}
            onChange={(_, data) => setPassword(data.value)}
            type="password"
            autoComplete="current-password"
            contentBefore={<Key20Regular />}
            placeholder="Password"
            required
          />
        </label>

        {state.message && (
          <div className="admin-auth-error">{state.message}</div>
        )}

        <Button
          type="submit"
          appearance="primary"
          size="large"
          disabled={submitting}
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>

        <div className="admin-auth-note">
          <LockClosed20Regular />
          <span>
            Authentication alone is not enough. This portal also checks the
            authorised <code>admin_users</code> allow-list before opening.
          </span>
        </div>
      </form>
    </div>
  )
}
