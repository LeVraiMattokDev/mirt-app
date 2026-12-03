import type { SVGProps } from "react";

/** Plain-text "Mirt" wordmark. `textLength` keeps the width stable across fonts. */
export function MirtWordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 64 28" xmlns="http://www.w3.org/2000/svg">
      <text
        x="0"
        y="22"
        fontSize="26"
        fontWeight="700"
        fontFamily="inherit"
        textLength="64"
        lengthAdjust="spacingAndGlyphs"
        fill="currentColor"
      >
        Mirt
      </text>
    </svg>
  );
}

/** The Mirt mark (an M with a square) as a single-color icon. */
export function MirtMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="205 255 614 513" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M205 255H341L512 426L683 255H819V768H699V410L597 512V597H427V512L325 410V768H205Z"
        fill="currentColor"
      />
    </svg>
  );
}
