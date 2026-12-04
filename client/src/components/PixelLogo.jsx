/** Logo en SVG de 12×12 celdas con bordes nítidos (monitor pixel art). */
export default function PixelLogo() {
  return (
    <svg
      className="logo"
      viewBox="0 0 12 12"
      width="30"
      height="30"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="0" y="0" width="12" height="9" fill="#f4f4f4" />
      <rect x="1" y="1" width="10" height="7" fill="#3b5dc9" />
      <rect x="2" y="2" width="3" height="1" fill="#73eff7" />
      <rect x="2" y="4" width="5" height="1" fill="#94b0c2" />
      <rect x="8" y="6" width="1" height="1" fill="#38b764" />
      <rect x="5" y="9" width="2" height="1" fill="#f4f4f4" />
      <rect x="3" y="10" width="6" height="2" fill="#f4f4f4" />
    </svg>
  );
}
