const fontFaces = { system: 'system-ui', serif: 'ui-serif, serif', mono: 'ui-monospace, monospace' }
const fontNames = { system: '系统字体', serif: '衬线字体', mono: '等宽字体' }
const colors = { background: '背景', surface: '面板', text: '正文', accent: '强调' }

export function DesignPreview({ v }) {
  const { uiDesign: d } = v
  const regions = v.wireframe?.regions || v.r.slice(0, 3).map((r) => ({ position: r.n, label: r.title }))
  return (
    <>
      <div>
        <small>{v.uiApproved ? '已确认的 UI 设计' : '待确认的 UI 方案'}</small>
        <h2 className="dp-design-title">{d.name}</h2>
        <p>{d.summary}</p>
      </div>
      <section
        className="dp-design-sample"
        aria-label="静态视觉样张"
        style={{
          '--sample-bg': d.palette.background,
          '--sample-surface': d.palette.surface,
          '--sample-text': d.palette.text,
          '--sample-accent': d.palette.accent,
          '--sample-on-accent': d.accentText,
          '--sample-radius': d.radius + 'px',
          fontFamily: fontFaces[d.font],
        }}
      >
        <div className="row wrap">
          <div className="space">
            <span className="dp-design-tag">静态视觉样张</span>
            <h3>{v.wireframe?.title || v.goal}</h3>
          </div>
          <span className="dp-design-cta">主操作示例</span>
        </div>
        <div className="dp-design-regions">
          {regions.map((r) => <span key={r.position}>{r.label}</span>)}
        </div>
      </section>
      <div className="row wrap dp-design-swatches">
        {Object.entries(colors).map(([key, label]) => (
          <span key={key}>
            <i aria-hidden="true" style={{ backgroundColor: d.palette[key] }} />
            {label} · {d.palette[key]}
          </span>
        ))}
        <small>{fontNames[d.font]} · 圆角 {d.radius}px</small>
      </div>
      <div>
        <h3>组件与状态</h3>
        <p>{d.components}</p>
        <h3>美术方向</h3>
        <p>{d.art}</p>
        {d.openQuestions.length > 0 && (
          <>
            <h3>待确认</h3>
            <ul className="dp-design-questions">
              {d.openQuestions.map((q, i) => <li key={i}>{q}</li>)}
            </ul>
          </>
        )}
      </div>
    </>
  )
}
