/** The T is a tally stick split in two: both sides hold one half, and the notch only fits the other one. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 92 76" className={className} aria-hidden="true">
      <path d="M6 0h26l12 18v58H32a6 6 0 0 1-6-6V30H6a6 6 0 0 1-6-6V6a6 6 0 0 1 6-6Z" fill="currentColor" />
      <path
        d="M48 18 60 0h26a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6H66v40a6 6 0 0 1-6 6H48Z"
        className="fill-accent"
      />
    </svg>
  );
}
