export function Mark() {
  return (
    <svg width="110" height="110" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="dp-f" x1="0" y1="0" x2=".36" y2="1">
          <stop stopColor="#7bdaff" />
          <stop offset="1" stopColor="#126cf1" />
        </linearGradient>
        <linearGradient id="dp-c" x1="0" y1="0" x2=".1" y2="1">
          <stop stopColor="#fafdff" />
          <stop offset="1" stopColor="#badffa" />
        </linearGradient>
        <linearGradient id="dp-s" x2=".75" y2="1">
          <stop stopColor="#fdfefe" />
          <stop offset="1" stopColor="#e7ebf4" />
        </linearGradient>
        <filter id="dp-drop" x="-30%" width="160%" y="-30%" height="180%">
          <feDropShadow dx="0" dy="4.5" stdDeviation="4.5" floodColor="#143c69" floodOpacity=".18" />
        </filter>
      </defs>
      <g filter="url(#dp-drop)">
        <rect
          x="10"
          y="8"
          width="100"
          height="99"
          rx="24"
          fill="url(#dp-s)"
          stroke="#fff"
          strokeWidth="1.4"
        />
        <path
          d="M22 40Q22 32 31 32H48C54 32 54 39 61 39H89Q98 39 98 47V80Q98 88 89 88H31Q22 88 22 80Z"
          fill="#2485e9"
        />
        <rect
          x="30"
          y="34"
          width="58"
          height="38"
          rx="5"
          fill="url(#dp-c)"
          transform="rotate(-7 59 53)"
          stroke="#fff"
        />
        <rect
          x="29"
          y="39"
          width="62"
          height="40"
          rx="6"
          fill="url(#dp-c)"
          transform="rotate(4 60 59)"
          stroke="#fff"
        />
        <path
          d="M21 54Q21 47 29 47H91Q99 47 99 54L97 82Q96 91 87 91H33Q24 91 23 82Z"
          fill="url(#dp-f)"
          stroke="#fff"
          strokeOpacity=".65"
        />
        <g fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round">
          <path d="M52 62V77M52 73C52 67 68 72 68 61" />
          <circle cx="52" cy="59" r="3.5" />
          <circle cx="68" cy="58" r="3.5" />
          <circle cx="52" cy="80" r="3.5" />
        </g>
      </g>
    </svg>
  )
}
