/** The "Continue with Google" button.
 *
 * The button renders only when the server says Google sign-in is configured,
 * so a deployment without credentials shows no dead control. Google's script
 * is fetched lazily — nothing is loaded for visitors who never see the button.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { apiRequest } from '@/lib/api'
import { useAuth } from '@/lib/auth'

const GSI_SRC = 'https://accounts.google.com/gsi/client'

interface Providers {
  google: boolean
  google_client_id: string | null
}

interface CredentialResponse {
  credential?: string
}

/** Minimal shape of the bits of Google Identity Services we call. */
interface GoogleIdentityServices {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string
        callback: (response: CredentialResponse) => void
        ux_mode?: 'popup' | 'redirect'
        use_fedcm_for_prompt?: boolean
      }) => void
      renderButton: (
        parent: HTMLElement,
        options: {
          type?: 'standard' | 'icon'
          theme?: 'outline' | 'filled_blue' | 'filled_black'
          size?: 'small' | 'medium' | 'large'
          text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin'
          shape?: 'rectangular' | 'pill' | 'circle' | 'square'
          logo_alignment?: 'left' | 'center'
          width?: number
        },
      ) => void
    }
  }
}

declare global {
  interface Window {
    google?: GoogleIdentityServices
  }
}

/** Load Google's script once, reusing the same promise for later callers. */
let scriptPromise: Promise<void> | null = null

function loadGoogleScript(): Promise<void> {
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SRC}"]`)
    if (existing) {
      resolve()
      return
    }
    const script = document.createElement('script')
    script.src = GSI_SRC
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => {
      scriptPromise = null // let a later attempt retry
      reject(new Error('Google sign-in could not be loaded.'))
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

export function GoogleSignIn({ disabled }: { disabled?: boolean }) {
  const { loginWithGoogle } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const holder = useRef<HTMLDivElement | null>(null)

  const { data } = useQuery({
    queryKey: ['auth-providers'],
    queryFn: () => apiRequest<Providers>('/auth/providers'),
    staleTime: Infinity,
    retry: false,
  })

  const clientId = data?.google ? data.google_client_id : null

  const handleCredential = useCallback(
    (response: CredentialResponse) => {
      if (!response.credential) {
        setError('Google did not return a sign-in token.')
        return
      }
      void loginWithGoogle(response.credential).catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : 'Google sign-in failed.')
      })
    },
    [loginWithGoogle],
  )

  useEffect(() => {
    if (!clientId) return
    let cancelled = false

    void loadGoogleScript()
      .then(() => {
        if (cancelled) return
        const gsi = window.google
        const parent = holder.current
        if (!gsi || !parent) throw new Error('Google sign-in is unavailable right now.')

        gsi.accounts.id.initialize({
          client_id: clientId,
          callback: handleCredential,
          // A plain popup. One Tap goes through Chrome's FedCM layer, which
          // aborts the request outright when the browser blocks third-party
          // sign-in, and reports only "AbortError: signal is aborted without
          // reason" -- nothing a user or a developer can act on.
          ux_mode: 'popup',
          use_fedcm_for_prompt: false,
        })

        // Google insists on drawing this button itself: its own markup is the
        // only way to open the popup. Shaped to match our other buttons.
        parent.replaceChildren()
        gsi.accounts.id.renderButton(parent, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          logo_alignment: 'left',
          width: Math.round(Math.min(parent.clientWidth || 320, 400)),
        })
        setReady(true)
      })
      .catch((caught: unknown) => {
        if (cancelled) return
        setError(caught instanceof Error ? caught.message : 'Google sign-in failed to load.')
      })

    return () => {
      cancelled = true
    }
  }, [clientId, handleCredential])

  if (!clientId) return null

  return (
    <div className="flex flex-col gap-2">
      {/* Google renders its button in here. */}
      <div
        ref={holder}
        className={`flex min-h-touch w-full justify-center ${
          disabled ? 'pointer-events-none opacity-50' : ''
        }`}
      />
      {!ready && !error && (
        <p className="text-center text-xs text-ink-muted">Loading Google sign-in…</p>
      )}
      {error && (
        <p role="alert" className="text-center text-xs text-overdue-fg">
          {error}
        </p>
      )}
    </div>
  )
}
