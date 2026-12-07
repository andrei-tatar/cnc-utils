/** An Inkscape drawing with layers, for the specs. */
export const LAYERED_SVG = `<svg xmlns="http://www.w3.org/2000/svg"
  xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
  width="100" height="100" viewBox="0 0 100 100">
  <rect id="loose" x="90" y="90" width="5" height="5"/>
  <g inkscape:groupmode="layer" id="layer1" inkscape:label="Cut">
    <rect x="0" y="0" width="10" height="10"/>
    <g inkscape:groupmode="layer" id="layer3" inkscape:label="Holes">
      <circle cx="5" cy="5" r="2"/>
    </g>
  </g>
  <g inkscape:groupmode="layer" id="layer2" inkscape:label="Engrave">
    <path d="M 20 20 L 30 30"/>
  </g>
  <g inkscape:groupmode="layer" id="guides" style="display:none">
    <path d="M 0 50 L 100 50"/>
  </g>
</svg>`;
