import { UPEN_ICONS, type UpenIconName } from "./upen-icons";

/** An Upen Icon, Line or Fill, in the current colour. Decorative: the control around it carries the name. */
export function UpenIcon({ name, variant = "line", size = 20 }: { name: UpenIconName; variant?: "line" | "fill"; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {UPEN_ICONS[name][variant].map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
