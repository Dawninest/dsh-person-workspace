import { PanelsTopLeft } from 'lucide-react'
import { App } from './app.jsx'
import { displayName, pluginId } from '../core/identity.js'
import css from './surface.css'

export const inject = ['slots', 'locale']
export function apply(ctx) {
  const locale = 'dshPersonWorkspace'
  ctx.effect(
    () => ctx.locale.register(locale, { zh: { label: displayName }, en: { label: 'Personal Workspace' } }),
    `${pluginId}: translations`,
  )
  const t = ctx.locale.bind(locale)
  ctx.slots.inject('main', () =>
    ctx.slots.register({ name: 'main', key: pluginId, locale, inject: () => ({}) }, () => (
      <>
        <style>{css}</style>
        <App />
      </>
    )),
  )
  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      { name: 'sidebar.panellist', id: pluginId, order: 3, label: () => t('label'), locale },
      ({ size }) => <PanelsTopLeft size={size || 18} strokeWidth={1.7} />,
    ),
  )
}
