import type { ColorValue } from "react-native";
import Svg, { Text as SvgText } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedText = withUniwind(SvgText);

/** Plain-text "Mirt" wordmark. `textLength` keeps the width stable across fonts. */
export function MirtWordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const aspectRatio = 64 / 28;
  return (
    <Svg
      accessibilityLabel="Mirt"
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="0 0 64 28"
    >
      <ThemedText
        x="0"
        y="22"
        fontSize="26"
        fontWeight="700"
        textLength="64"
        lengthAdjust="spacingAndGlyphs"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      >
        Mirt
      </ThemedText>
    </Svg>
  );
}
