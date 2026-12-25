// GS2 "G" mark — the G ring with a flag on the green. Transparent, scalable.
// DESIGN9 — every part follows the appearance tokens (Coastal: navy ring, secondary-blue green, sky flag;
// Apex: white ring, periwinkle green + flag), so the mark is the same identity in both palettes.
export function LogoMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <ellipse className="gs-mark-green" cx="50" cy="63" rx="23" ry="8.5" fill="#3769A0" />
      <path className="gs-mark-ring" d="M81.4 39.8 A33 33 0 1 0 81.4 60.2 L 58 60.2" fill="none" stroke="#142640" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <line className="gs-mark-ring" x1="50" y1="29" x2="50" y2="62" stroke="#142640" strokeWidth="2.6" strokeLinecap="round" />
      <path className="gs-mark-flag" d="M50 30 L 69 33 Q 61 36.5 69 40 L 50 40 Z" fill="#77B6FF" />
      <ellipse className="gs-mark-cup" cx="50" cy="62" rx="3.2" ry="1.4" fill="#0B1830" />
    </svg>
  );
}
// ROUND8 — the legacy FullLogo lockup ("Green Side / Strokes / Live Golf Scorecard") was imported by Home but never
// rendered (PREMIUM_AUDIT #39, §2.10); removed as dead pre-GS2 brand code.
