import type { DomainSlug } from '@glim/contracts'
import { useId } from 'react'

// Static studies for domain navigation, independent of the protected media catalog.
export function DomainArtwork({ domain }: { domain: DomainSlug }) {
  const id = useId()
  const paint = `url(#${id})`
  const steps = Array.from({ length: 16 }, (_, index) => index)
  function study() {
    switch (domain) {
      case 'camera_movement': return <>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#a6cfff" /><stop offset="1" stopColor="#2a417b" />
        </linearGradient>
        <rect width="320" height="200" fill="#10172e" />
        {steps.map(i => (
          <rect key={i} x="-140" y="-90" width="280" height="180" rx="7"
            transform={`translate(${153 + i * 3} ${109 - i}) rotate(${i * 3 - 12}) scale(${1.5 * .845 ** i})`}
            stroke={paint} strokeWidth="2" fill="#10172e" />
        ))}
      </>
      case 'lighting': return <>
        <radialGradient id={id} cx=".24" cy=".06" r=".86">
          <stop stopColor="#fff6d5" /><stop offset=".27" stopColor="#f4b772" />
          <stop offset=".65" stopColor="#5d2e25" /><stop offset="1" stopColor="#180f19" />
        </radialGradient>
        <rect width="320" height="200" fill="#2c1a1c" />
        <path d="M0 0H198L0 148Z" fill="#f5bea2" opacity=".38" />
        <path d="M0 0H126L0 94Z" fill="#f5bea2" opacity=".45" />
        <path d="M0 142H320V200H0Z" fill="#87523b" />
        <path d="M0 142H320V200H100Z" fill="#d79055" />
        <ellipse cx="245" cy="153" rx="111" ry="11" fill="#442326" />
        <circle cx="155" cy="96" r="62" fill={paint} />
      </>
      case 'composition': return <>
        <linearGradient id={id} x2=".3" y2="1">
          <stop stopColor="#40575d" /><stop offset="1" stopColor="#c0dad0" />
        </linearGradient>
        <rect width="320" height="200" fill={paint} />
        <circle cx="213" cy="67" r="20" fill="#fce3bc" />
        <path d="M0 119L105 72L320 171V200H0Z" fill="#355957" />
        <path d="M0 166L320 88V200H0Z" fill="#1b383b" />
        <path d="M0 148L320 191V200H0Z" fill="#0d232b" />
        <path d="M107 0V200M213 0V200M0 67H320M0 133H320" stroke="white" opacity=".42" />
      </>
      case 'color': return <>
        <linearGradient id={id} x1="0" y1=".9" x2="1" y2=".1">
          <stop stopColor="#15205e" /><stop offset=".26" stopColor="#3473ba" />
          <stop offset=".51" stopColor="#9872d9" /><stop offset=".76" stopColor="#f09293" />
          <stop offset="1" stopColor="#ffe3aa" />
        </linearGradient>
        <rect width="320" height="200" fill={paint} />
        {steps.map(i => <circle key={i} cx={i * 21} cy="102" r="84" fill={paint}
          transform={`rotate(${i * 14} ${i * 21} 102)`} />)}
      </>
      case 'motion': return <>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#ecdeff" /><stop offset="1" stopColor="#8861ed" />
        </linearGradient>
        <rect width="320" height="200" fill="#211840" />
        {steps.map(i => <circle key={i} cx={30 + i * 17} cy={100 + 48 * Math.cos(i * .32)}
          r={9 + i} fill={paint} opacity={.14 + i * .057} />)}
      </>
      case 'editing': return <>
        <linearGradient id={id} x2="1" y2=".7">
          <stop stopColor="#421f39" /><stop offset=".55" stopColor="#e65e61" />
          <stop offset="1" stopColor="#ffc082" />
        </linearGradient>
        <rect width="320" height="200" fill="#211425" />
        <g transform="rotate(-16 160 100)">
          {steps.map(i => <rect key={i} x={i * 40 - 50} y={28 + (i % 3) * 12} width="34"
            height={142 - i * 4} rx="3" fill={paint} />)}
          <path d="M160 -10V210" stroke="white" strokeWidth="2" />
        </g>
      </>
      case 'typography': return <>
        <rect width="320" height="200" fill="#42254e" />
        <path d="M0 44H320M0 155H320M60 0V200M260 0V200" stroke="#bf90cf" opacity=".5" />
        <text x="160" y="155" textAnchor="middle" fontFamily="Georgia, serif" fontSize="164"
          fill="#f0d6f6">Aa</text>
      </>
    }
  }
  return <svg className="domain-art" viewBox="0 0 320 200" aria-hidden="true">{study()}</svg>
}
