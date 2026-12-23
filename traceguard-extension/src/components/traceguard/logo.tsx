import type { SVGProps } from "react"

/**
 * TraceGuard's shield-eye brand mark. The shield and eye paths match
 * `src/assets/icons/icon-source.svg`; update both when the shape changes.
 *
 * This inline mark uses a stroke-only shield with `currentColor` so it follows
 * the light and dark theme. The toolbar source uses a black shield with a white
 * keyline so the icon stays visible on light and dark browser toolbars. The eye
 * is a filled silhouette with a cutout pupil so it stays readable at 16px.
 */
export function TraceGuardLogo({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path
        d="M12 7.4c2.2 0 4 1.3 5 3.4-1 2.1-2.8 3.4-5 3.4s-4-1.3-5-3.4c1-2.1 2.8-3.4 5-3.4ZM10.6 10.8a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0Z"
        fill="currentColor"
        stroke="none"
        fillRule="evenodd"
        clipRule="evenodd"
      />
    </svg>
  )
}
