import { Fixture, project } from './fixture';
import {
  circle,
  DISC_WITH_HOLES,
  dovetail,
  edgeProfile,
  pathData,
  polyline,
  rect,
  relief,
  star,
  tool,
  vCarve,
} from './operations-parts';
import { RING_PNG } from './shapes-imported';

// The bits that cut a shape: roundover and cove edges, dovetail grooves and
// keys, and a tapered end mill where a V-bit or ball nose goes.

const roundover = tool('t-round', 1, 'roundover', 12.7, { edgeRadius: 4 });
const cove = tool('t-cove', 2, 'cove', 12, { edgeRadius: 3 });
const dovetailBit = tool('t-dove', 3, 'dovetail', 12.7, {
  dovetailAngle: 14,
  dovetailHeight: 12,
});
const tapered = tool('t-taper', 4, 'tapered-end-mill', 6, {
  tipDiameter: 0.5,
  taperAngle: 10,
});

export default [
  {
    name: 'edge-roundover-part',
    covers:
      'edge profile, roundover R4 on a part (outline and holes), the full quarter circle, disc with holes',
    model: project({
      shapes: [pathData('s-disc', DISC_WITH_HOLES)],
      tools: [roundover],
      operations: [edgeProfile('o-edge', 't-round', 's-disc')],
    }),
  },
  {
    name: 'edge-cove-hole-passes',
    covers:
      'edge profile, cove R3 round a hole’s rim, 2 mm deep in 2 passes, conventional',
    model: project({
      shapes: [rect('s-rect', 40, 30, 4)],
      tools: [cove],
      operations: [
        edgeProfile('o-edge', 't-cove', 's-rect', {
          profileEdges: 'hole',
          edgeDepth: 2,
          passes: 2,
          direction: 'conventional',
        }),
      ],
    }),
  },
  {
    name: 'edge-roundover-star',
    covers: 'edge profile, roundover on a star (sharp inside corners)',
    model: project({
      shapes: [polyline('s-star', star(30, 30, 28, 12), true)],
      tools: [roundover],
      operations: [edgeProfile('o-edge', 't-round', 's-star')],
    }),
  },
  {
    name: 'dovetail-groove',
    covers:
      'dovetail groove along an open line and round a circle, 8 mm deep in 2 passes',
    model: project({
      shapes: [
        polyline(
          's-line',
          [
            [0, 10],
            [80, 10],
          ],
          false,
        ),
        circle('s-circle', 30),
      ],
      tools: [dovetailBit],
      operations: [
        dovetail('o-groove', 't-dove', 's-line', { depth: 8, passes: 2 }),
        dovetail('o-ring', 't-dove', 's-circle', { depth: 8, passes: 2 }),
      ],
    }),
  },
  {
    name: 'dovetail-key',
    covers:
      'dovetail key along an open line (fits the groove of the same bit and depth), play 0.2',
    model: project({
      shapes: [
        polyline(
          's-line',
          [
            [0, 10],
            [80, 10],
          ],
          false,
        ),
      ],
      tools: [dovetailBit],
      operations: [
        dovetail('o-key', 't-dove', 's-line', {
          dovetailMode: 'key',
          depth: 8,
        }),
      ],
    }),
  },
  {
    name: 'tapered-end-mill-vcarve',
    covers: 'v-carve with a tapered end mill (a 20° V with a 0.5 mm flat tip)',
    model: project({
      shapes: [polyline('s-star', star(30, 30, 28, 12), true)],
      tools: [tapered],
      operations: [vCarve('o-vcarve', 't-taper', 's-star', { maxDepth: 2 })],
    }),
  },
  {
    name: 'tapered-end-mill-relief',
    covers:
      'relief carved with a tapered end mill (stepover a share of its tip)',
    model: project({
      shapes: [circle('s-disc', 40)],
      tools: [tapered],
      operations: [
        relief('o-relief', 't-taper', 's-disc', RING_PNG, {
          reliefDepth: 2,
          toolEngagement: 2,
        }),
      ],
    }),
  },
] satisfies Fixture[];
