import { X } from 'lucide-react'

export function SidePanel({ id, title, close, children }) {
  return (
    <aside className="dp-side-panel" id={id} aria-label={title}>
      <header>
        <strong>{title}</strong>
        <button type="button" aria-label={'关闭' + title} title={'关闭' + title} onClick={close}>
          <X aria-hidden="true" />
        </button>
      </header>
      {children}
    </aside>
  )
}
