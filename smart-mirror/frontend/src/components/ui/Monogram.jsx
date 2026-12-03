/** Brand mark: an arched mirror outline. */
export function Monogram({ className = 'size-9' }) {
  return (
    <svg className={className} viewBox="0 0 36 36" fill="none" aria-hidden>
      <rect x="0.5" y="0.5" width="35" height="35" rx="10" fill="#17171a" stroke="rgba(255,255,255,0.08)" />
      <path d="M11 28V14a7 7 0 0 1 14 0v14" stroke="#c9a66b" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M9 28h18" stroke="#c9a66b" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M15.5 13.5l2.5-2.5" stroke="#f2efe8" strokeOpacity="0.5" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}
