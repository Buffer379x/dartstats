import { createContext, use, useCallback, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './Toast.css'

type ToastTone = 'neutral' | 'primary' | 'danger'

interface ToastItem {
  id: number
  text: string
  tone: ToastTone
}

interface ToastApi {
  show(text: string, tone?: ToastTone): void
}

const Context = createContext<ToastApi | null>(null)
let nextId = 1

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])

  const show = useCallback((text: string, tone: ToastTone = 'neutral') => {
    const id = nextId++
    setItems((prev) => [...prev.slice(-2), { id, text, tone }])
    setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id))
    }, 3200)
  }, [])

  const value = useMemo(() => ({ show }), [show])

  return (
    <Context value={value}>
      {children}
      {items.length > 0
        ? createPortal(
            <div className="toast-stack" role="status" aria-live="polite">
              {items.map((item) => (
                <div key={item.id} className={`toast toast-${item.tone}`}>
                  <span>{item.text}</span>
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}
    </Context>
  )
}

export function useToast(): ToastApi {
  const ctx = use(Context)
  if (!ctx) throw new Error('ToastProvider is missing')
  return ctx
}
