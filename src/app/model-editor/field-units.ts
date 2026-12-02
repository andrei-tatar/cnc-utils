import type { FormlyFieldConfig } from '@ngx-formly/core';

/**
 * The unit each number field is in, by its key, shown after the box
 * (`NumberTypeComponent`) and told to agents (`describe_fields`). '' is a
 * plain number (a count, a factor). A field can say otherwise with
 * `props.unit` (the same key meaning something else elsewhere). Every
 * labelled number field's key must be here (`field-units.spec.ts`).
 */
const UNITS: Record<string, string> = {
  ...unit('mm', [
    'alignXTo',
    'alignYTo',
    'alignZTo',
    'arcTolerance',
    'aroundX',
    'aroundY',
    'aroundZ',
    'bowtieEndWidth',
    'bowtieLength',
    'bowtieWaist',
    'boxFingerWidth',
    'boxHeight',
    'boxPlay',
    'boxTenonMargin',
    'boxTenonWidth',
    'boxThickness',
    'boxWidth',
    'centersRadius',
    'chamferWidth',
    'chuckDiameter',
    'chuckGrip',
    'circleDiameter',
    'clampHeight',
    'cornerRadius',
    'cornerSize',
    'curveTolerance',
    'dadoLength',
    'dadoOverrun',
    'dadoPlay',
    'dadoThickness',
    'darkDepth',
    'depth',
    'depthPerStep',
    'diameter',
    'dogboneClearance',
    'dogboneTool',
    'dovetailHeight',
    'dovetailPlay',
    'dowelDepth',
    'dowelInset',
    'edgeDepth',
    'edgeRadius',
    'extraDepth',
    'fitHeight',
    'fitWidth',
    'fluteLength',
    'gridSpacingX',
    'gridSpacingY',
    'headHeight',
    'height',
    'hingeBoring',
    'hingeCupDiameter',
    'hingeScrewDiameter',
    'hingeScrewOffset',
    'hingeScrewSpacing',
    'holeDiameter',
    'imageOffsetX',
    'imageOffsetY',
    'inlayAbove',
    'inlayGap',
    'inlayMargin',
    'leadIn',
    'leaveStock',
    'letterSpacing',
    'lightDepth',
    'lineSpacing',
    'maxDepth',
    'maxSlotDepth',
    'mirrorValue',
    'mortiseLength',
    'mortiseMargin',
    'mortisePlay',
    'mortiseThickness',
    'mortiseWidth',
    'neckDiameter',
    'nestGap',
    'nestMargin',
    'nestSheetHeight',
    'nestSheetWidth',
    'nutDiameter',
    'offset',
    'onionSkin',
    'peck',
    'pitch',
    'polarX',
    'polarY',
    'radius',
    'reliefDepth',
    'reliefMargin',
    'repeatSpaceX',
    'repeatSpaceY',
    'restOverlap',
    'retractHeight',
    'roundDiameter',
    'roundFrom',
    'roundTo',
    'rx',
    'ry',
    'safetyHeight',
    'sampleStep',
    'simplifyTolerance',
    'size',
    'sizeOverride',
    'slotLength',
    'slotWidth',
    'smoothing',
    'startDepth',
    'stepover',
    'stickout',
    'tabDepth',
    'tabLength',
    'tabOffset',
    'tabWidth',
    'tailstockDiameter',
    'thickness',
    'tipDiameter',
    'tipRadius',
    'traceSmoothing',
    'traceWidth',
    'translateX',
    'translateY',
    'translateZ',
    'upcutLength',
    'width',
    'x',
    'x1',
    'x2',
    'y',
    'y1',
    'y2',
  ]),
  ...unit('°', [
    'angle',
    'boxDovetailAngle',
    'circleStartAngle',
    'cornerMaxAngle',
    'dogboneMaxAngle',
    'dovetailAngle',
    'endAngle',
    'pointAngle',
    'polarAngle',
    'rampAngle',
    'rasterAngle',
    'rotateAngle',
    'rotation',
    'sharpCornerAngle',
    'slotAngle',
    'startAngle',
    'stepAngle',
    'taperAngle',
    'vAngle',
  ]),
  ...unit('mm/min', [
    'carveFeedRate',
    'feedRate',
    'maxFeed',
    'maxPlunge',
    'plungeFeedRate',
    'rapidRate',
  ]),
  ...unit('rpm', ['maxRpm', 'minRpm', 'spindleSpeed']),
  ...unit('s', ['dwell', 'spindleDelay']),
  ...unit('%', ['imageScale']),
  ...unit('mm²', ['traceMinArea']),
  // A share of the bit's diameter.
  ...unit('× ⌀', ['toolEngagement', 'slotDepth']),
  ...unit('', [
    'boxDovetailCount',
    'boxTenonCount',
    'circleCount',
    'count',
    'decimals',
    'flutes',
    'gamma',
    'gridCountX',
    'gridCountY',
    'index',
    'miterLimit',
    'mortiseCount',
    'nestSheet',
    'passes',
    'polarCount',
    'repeatCountX',
    'repeatCountY',
    'scaleX',
    'scaleY',
    'scaleZ',
    'steps',
    'tabCount',
    'traceThreshold',
    'value',
  ]),
};

function unit(name: string, keys: string[]): Record<string, string> {
  return Object.fromEntries(keys.map((key) => [key, name]));
}

/**
 * The unit number field `field` is in, or null: a plain number, or a key
 * not listed. Fields without a label (the columns of a row: a point's x and
 * y, a variable's value) show none, so they keep their room.
 */
export function fieldUnit(field: FormlyFieldConfig): string | null {
  const props = field.props ?? {};
  if (!props.label && typeof props['unit'] !== 'string') {
    return null;
  }
  return unitOf(field);
}

/** The unit of number field `field`, labelled or not (null: none). */
export function unitOf(field: FormlyFieldConfig): string | null {
  const own = field.props?.['unit'];
  if (typeof own === 'string') {
    return own || null;
  }
  return field.key == null ? null : UNITS[String(field.key)] || null;
}

/** Whether `key` is listed (even as a plain number). */
export function hasKnownUnit(key: string): boolean {
  return key in UNITS;
}
