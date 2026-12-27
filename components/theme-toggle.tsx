'use client'

import { Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'

import { buttonStyles } from '@/components/controls'
import { cn } from '@/lib/utils'

type Theme = 'light' | 'dark'

const STORAGE_KEY = 'tp-theme'

function effectiveTheme(): Theme {
  const root = document.documentElement
  if (root.classList.contains('dark')) return 'dark'
  if (root.classList.contains('light')) return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return value === 'dark' || value === 'light' ? value : null
  } catch {
    return null
  }
}

export function ThemeToggle({ className }: { className?: string }) {
  // Null until mounted keeps the server and first client render identical.
  const [theme, setTheme] = useState<Theme | null>(null)

  useEffect(() => {
    const stored = storedTheme()
    if (stored) document.documentElement.classList.add(stored)
    setTheme(effectiveTheme())

    // Follow the system setting live while the visitor has not picked a theme.
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = () => {
      if (!storedTheme()) setTheme(effectiveTheme())
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  function toggle() {
    const next: Theme = effectiveTheme() === 'dark' ? 'light' : 'dark'
    const root = document.documentElement
    root.classList.remove('dark', 'light')
    root.classList.add(next)
    setTheme(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // The choice still applies for this page when storage is unavailable.
    }
  }

  const isDark = theme === 'dark'
  const label = isDark ? 'Switch to light theme' : 'Switch to dark theme'

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={cn(buttonStyles({ variant: 'ghost', size: 'icon' }), className)}
    >
      {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </button>
  )
}
