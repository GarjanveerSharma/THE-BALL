import { ballStyle } from "@/lib/heat";

/** The name, with the glass ball as the round part of the letter "a". */
export function Logo() {
  return (
    <span aria-hidden className="logo">
      The B
      <span className="logo-a">
        <span className="logo-ball" style={ballStyle(1)} />
        <span className="logo-stem" />
      </span>
      ll
    </span>
  );
}
