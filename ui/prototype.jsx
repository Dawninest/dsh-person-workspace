import { Activity } from './activity.jsx'
import { SidePanel } from './side-panel.jsx'

const legacyPolicy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';img-src data:;form-action \'none\';base-uri \'none\'">'

export function PrototypePreview({ p, close, id }) {
  const { v } = p
  return (
    <SidePanel id={id} title="原型预览" close={close}>
      {v.stage === 'prototyping' && <Activity p={p} />}
      <iframe
        title={v.wireframe ? '静态界面草图' : '旧版原型预览'}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={v.wireframe ? v.html : legacyPolicy + v.html}
      />
    </SidePanel>
  )
}
