export function CourtDrawing({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 360 132" fill="none" aria-hidden="true">
      <path d="M16 111c53 2 214 3 330-1M35 115l290 2M56 100V58l32-15 32 15v43m120-1V58l32-15 32 15v43" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M111 101V53l68-35 70 35v48M126 48l53-27 55 27M145 101V71c0-19 15-32 34-32s35 13 35 32v30" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M58 71l16-12m-16 22 25-19m-25 29 34-26m-31 34 40-30m177-9 20 15m-25-8 25 20m-29-13 29 22" stroke="currentColor" strokeWidth="1.2" opacity=".44" />
      <path d="M27 100l304 1 3 10H24l3-11Z" fill="#e7decd" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M40 105h105m68 0h107M178 8l-5-5m11 5 5-5M114 23l-8-4m139 4 8-4" stroke="currentColor" strokeLinecap="round" />
    </svg>
  )
}

export function GavelDrawing({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 200 138" fill="none" aria-hidden="true">
      <g className="court-gavel-hammer" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" strokeLinecap="round">
        <path d="m89 68 11-11 67 65c5 6-3 14-9 10L89 68Z" fill="#cfaa81" />
        <path d="m61 28 19-19 47 47-18 20L61 28Z" fill="#a06148" />
        <path d="m49 30 13-13 55 55-13 14L49 30Zm26-26 7-3 53 51-7 10L75 4Z" fill="#ead0ac" />
        <path d="m67 30 32 32m-18-48 35 35m-7 27 45 42" />
      </g>
      <path d="M19 119c6-10 22-15 44-15 20 0 38 3 44 14l2 10H18l1-9Z" fill="#ead0ac" stroke="currentColor" strokeWidth="2" />
      <path d="M27 118c17-6 53-7 73 0M33 131l61-1M29 86l12 8m-4-20 9 15m11-19-1 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
