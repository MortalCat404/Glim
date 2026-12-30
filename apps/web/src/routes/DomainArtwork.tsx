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
      case 'ui_component': return <>
        <linearGradient id={id} x2="1" y2="1">
          <stop stopColor="#1e2b54" /><stop offset="1" stopColor="#121830" />
        </linearGradient>
        <rect width="320" height="200" fill={paint} />
        <rect x="28" y="24" width="264" height="152" rx="14" fill="#1b2546" stroke="#4f67b0" strokeWidth="1.5" />
        <rect x="44" y="42" width="110" height="16" rx="8" fill="#8983ff" />
        <rect x="166" y="42" width="60" height="16" rx="8" fill="#2d3b6b" />
        <rect x="236" y="42" width="40" height="16" rx="8" fill="#69efd0" />
        <rect x="44" y="74" width="104" height="82" rx="10" fill="#24315c" stroke="#3c4f8c" />
        <rect x="56" y="88" width="56" height="8" rx="4" fill="#b7c2ef" />
        <rect x="56" y="104" width="76" height="6" rx="3" fill="#5b6ea8" />
        <rect x="56" y="128" width="48" height="16" rx="8" fill="#69efd0" />
        <circle cx="94" cy="136" r="5.5" fill="#121830" />
        <rect x="162" y="74" width="114" height="36" rx="10" fill="#2b396b" />
        <circle cx="182" cy="92" r="8" fill="#ff816c" />
        <rect x="198" y="88" width="62" height="8" rx="4" fill="#f5f4ff" />
        <rect x="162" y="120" width="114" height="36" rx="10" fill="#24315c" />
        <rect x="176" y="134" width="84" height="8" rx="4" fill="#ffc769" />
      </>
      case 'art_style': return <>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#35204c" /><stop offset=".5" stopColor="#7a3e6b" /><stop offset="1" stopColor="#eb8d65" />
        </linearGradient>
        <rect width="320" height="200" fill={paint} />
        <path d="M0 132 Q80 96 160 128 T320 116 V200 H0 Z" fill="#24173c" opacity=".82" />
        <circle cx="222" cy="64" r="34" fill="#ffe0a3" />
        <path d="M168 0 L122 200" stroke="#ffffff" strokeWidth="2.5" opacity=".85" />
        <path d="M0 0 H168 L122 200 H0 Z" fill="#161428" opacity=".48" />
        <g stroke="#e6ddf8" strokeWidth="1.5" fill="none" opacity=".7">
          <path d="M24 148 Q74 114 132 132" />
          <path d="M36 164 Q82 134 126 146" />
          <circle cx="72" cy="70" r="22" strokeDasharray="5 4" />
        </g>
      </>
      case 'diagram': return <>
        <linearGradient id={id} x2="1" y2="1">
          <stop stopColor="#122737" /><stop offset="1" stopColor="#1b3a4b" />
        </linearGradient>
        <rect width="320" height="200" fill={paint} />
        <path d="M36 44H284M36 86H284M36 128H284M36 170H284" stroke="#5aa9bf" opacity=".2" />
        <rect x="50" y="114" width="28" height="56" rx="5" fill="#69efd0" opacity=".85" />
        <rect x="94" y="88" width="28" height="82" rx="5" fill="#8983ff" opacity=".9" />
        <rect x="138" y="64" width="28" height="106" rx="5" fill="#ffc769" opacity=".92" />
        <path d="M64 102 L108 74 L152 52 L212 80 L264 46" fill="none" stroke="#ff816c" strokeWidth="3" strokeLinecap="round" />
        <circle cx="212" cy="80" r="5" fill="#ff816c" />
        <circle cx="264" cy="46" r="5" fill="#ff816c" />
        <circle cx="232" cy="134" r="24" fill="#69efd0" opacity=".32" stroke="#69efd0" strokeWidth="1.5" />
        <circle cx="256" cy="134" r="24" fill="#8983ff" opacity=".35" stroke="#8983ff" strokeWidth="1.5" />
      </>
      case 'web_interaction': return <>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#0f2536" /><stop offset=".55" stopColor="#173852" /><stop offset="1" stopColor="#204b5e" />
        </linearGradient>
        <rect width="320" height="200" fill={paint} />
        <rect x="26" y="22" width="268" height="156" rx="14" fill="#101f30" stroke="#4598b5" strokeWidth="1.4" opacity=".9" />
        <circle cx="44" cy="37" r="4" fill="#ff816c" />
        <circle cx="57" cy="37" r="4" fill="#ffc769" />
        <circle cx="70" cy="37" r="4" fill="#69efd0" />
        <rect x="44" y="54" width="142" height="44" rx="10" fill="#1c3550" stroke="#53c7d8" strokeWidth="1.2" />
        <rect x="56" y="66" width="84" height="8" rx="4" fill="#d9f7ff" />
        <rect x="56" y="80" width="108" height="6" rx="3" fill="#689bb6" />
        <rect x="74" y="108" width="150" height="48" rx="11" fill="#234463" stroke="#69efd0" strokeWidth="1.4" />
        <circle cx="196" cy="132" r="24" fill="#69efd0" opacity=".2" />
        <circle cx="196" cy="132" r="11" fill="#69efd0" opacity=".45" />
        <path d="M196 132 L212 162 L201 160 L195 170 Z" fill="#f2fbff" stroke="#101f30" strokeWidth="1.2" />
        <rect x="256" y="54" width="18" height="102" rx="9" fill="#182e45" />
        <rect x="259" y="64" width="12" height="38" rx="6" fill="#69efd0" opacity=".88" />
      </>
    }
  }
  return <svg className="domain-art" viewBox="0 0 320 200" aria-hidden="true">{study()}</svg>
}
