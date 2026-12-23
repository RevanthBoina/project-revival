import Svg, { Path } from "react-native-svg";

export function EmptyFaceMark({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 108 108" accessibilityLabel="EmptyFace mark">
      <Path
        d="M54 4C81.614 4 104 26.386 104 54S81.614 104 54 104 4 81.614 4 54 26.386 4 54 4Z"
        fill="#FFC42D"
        stroke="#E89C18"
        strokeWidth={2}
      />
      <Path d="M37 37c5 0 8 5 8 12s-3 12-8 12-8-5-8-12 3-12 8-12Zm34 0c5 0 8 5 8 12s-3 12-8 12-8-5-8-12 3-12 8-12Z" fill="#51320D" />
      <Path d="M35 72h38c3 0 5 2 5 5s-2 5-5 5H35c-3 0-5-2-5-5s2-5 5-5Z" fill="#51320D" />
    </Svg>
  );
}