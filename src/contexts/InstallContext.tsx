import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

type InstallContextValue = {
  canInstall: boolean
  installed: boolean
  ios: boolean
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
}

const InstallContext = createContext<InstallContextValue | null>(null)

function isStandaloneMode() {
  if (typeof window === 'undefined') return false
  const media = window.matchMedia('(display-mode: standalone)').matches
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  return media || iosStandalone
}

export function InstallProvider({ children }: { children: ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(isStandaloneMode())
  const ios = useMemo(() => {
    if (typeof navigator === 'undefined') return false
    return /iphone|ipad|ipod/i.test(navigator.userAgent)
  }, [])

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault()
      setDeferredPrompt(event as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setInstalled(true)
      setDeferredPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const value = useMemo<InstallContextValue>(
    () => ({
      canInstall: !!deferredPrompt && !installed,
      installed,
      ios,
      promptInstall: async () => {
        if (!deferredPrompt) return 'unavailable'
        await deferredPrompt.prompt()
        const choice = await deferredPrompt.userChoice
        setDeferredPrompt(null)
        if (choice.outcome === 'accepted') setInstalled(true)
        return choice.outcome
      },
    }),
    [deferredPrompt, installed, ios],
  )

  return <InstallContext.Provider value={value}>{children}</InstallContext.Provider>
}

export function useInstall() {
  const context = useContext(InstallContext)
  if (!context) throw new Error('useInstall must be used inside InstallProvider')
  return context
}
