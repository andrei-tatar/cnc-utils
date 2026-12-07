/**
 * Inkscape layers in an SVG drawing: groups marked
 * `inkscape:groupmode="layer"`, named by their `inkscape:label` (their id
 * without one). A layer inside another is named with the one round it,
 * "Outer / Inner". A layer hidden in Inkscape (`display:none`, on it or on
 * a layer round it) is hidden here too: its paths are left out unless it's
 * picked.
 */

/** A layer as the shape's pickers list it. */
export type SvgLayer = { name: string; hidden: boolean };

/** What's read of a DOM node here (the browser's DOM or xmldom's). */
type DomNode = {
  nodeType: number;
  nodeName: string;
  localName?: string | null;
  parentNode: DomNode | null;
  getAttribute?(name: string): string | null;
  childNodes?: ArrayLike<DomNode>;
};

/** Between a layer's name and the name of a layer inside it. */
export const LAYER_SEPARATOR = ' / ';

/** The layer `node` is drawn in (the innermost round it), if any. */
export function layerOf(node: DomNode | null | undefined): SvgLayer | null {
  const names: string[] = [];
  let hidden = false;
  for (let at = node; at; at = at.parentNode) {
    if (isLayer(at)) {
      names.unshift(layerLabel(at));
      hidden ||= isHidden(at);
    }
  }
  return names.length ? { name: names.join(LAYER_SEPARATOR), hidden } : null;
}

/**
 * Whether a path in `layer` is imported: with layers picked, those only;
 * otherwise every path but those in hidden layers.
 */
export function inPickedLayers(
  layer: SvgLayer | null,
  picked: readonly string[] | null | undefined,
): boolean {
  if (picked?.length) {
    return !!layer && picked.includes(layer.name);
  }
  return !layer?.hidden;
}

/** `shape`'s layer, to spread into a shape made from it. */
export function sameLayer(shape: { layer?: string }): { layer?: string } {
  return shape.layer === undefined ? {} : { layer: shape.layer };
}

const cache = new Map<string, SvgLayer[]>();

/**
 * The layers of an SVG drawing, in document order, each once (layers of
 * the same name are one). Kept for the last few drawings: the editor asks
 * on every change.
 */
export function svgLayers(svg: string | null | undefined): SvgLayer[] {
  if (!svg || !svg.includes('groupmode')) return [];
  let layers = cache.get(svg);
  if (!layers) {
    layers = readLayers(svg);
    cache.set(svg, layers);
    if (cache.size > 4) {
      cache.delete(cache.keys().next().value!);
    }
  }
  return layers;
}

function readLayers(svg: string): SvgLayer[] {
  let doc: { documentElement: DomNode | null };
  try {
    doc = new DOMParser().parseFromString(svg, 'image/svg+xml') as never;
  } catch {
    return [];
  }
  const found = new Map<string, SvgLayer>();
  const walk = (node: DomNode) => {
    for (const child of Array.from(node.childNodes ?? [])) {
      if (child.nodeType !== 1) continue;
      if (isLayer(child)) {
        const layer = layerOf(child)!;
        const known = found.get(layer.name);
        // Layers of the same name are one: hidden only if all of them are.
        found.set(layer.name, {
          name: layer.name,
          hidden: layer.hidden && (known?.hidden ?? true),
        });
      }
      walk(child);
    }
  };
  if (doc.documentElement) walk(doc.documentElement);
  return [...found.values()];
}

function isLayer(node: DomNode): boolean {
  return (
    node.nodeType === 1 &&
    (node.localName ?? node.nodeName.replace(/^.*:/, '')) === 'g' &&
    node.getAttribute?.('inkscape:groupmode') === 'layer'
  );
}

function layerLabel(node: DomNode): string {
  return (
    node.getAttribute?.('inkscape:label')?.trim() ||
    node.getAttribute?.('id')?.trim() ||
    'layer'
  );
}

function isHidden(node: DomNode): boolean {
  if (node.getAttribute?.('display')?.trim() === 'none') return true;
  const style = node.getAttribute?.('style') ?? '';
  return /(^|;)\s*display\s*:\s*none\s*(;|$)/i.test(style);
}
