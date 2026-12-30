import {
  checkGcode,
  commentLines,
  GCodeBuilder,
  MAX_LINE,
  UnsafeGcodeError,
} from './gcode-builder';

/** The lines of G-code without comments. */
const codeLines = (gcode: string) =>
  gcode
    .split('\n')
    .map((l) => l.split(';')[0].trim())
    .filter(Boolean);

describe('G-code around stops', () => {
  const twoTools = () =>
    new GCodeBuilder()
      .useTool(1, 'Ø6 mm end mill')
      .goToSafeHeight()
      .travelTo(10, 20)
      .plunge(-1)
      .carveTo(30, 20)
      .goToSafeHeight()
      .useTool(2, 'Ø3 mm end mill')
      .goToSafeHeight()
      .travelTo(30, 20)
      .plunge(-1)
      .carveTo(40, 20);

  for (const toolChange of ['pause', 'm6'] as const) {
    it(`goes to safe height, then over the next cut, after a tool change (${toolChange})`, () => {
      const lines = codeLines(
        twoTools().build({ toolChange, safetyHeight: 5, arcs: false }),
      );
      const stop = lines.lastIndexOf(toolChange === 'm6' ? 'T2 M6' : 'M0');
      expect(stop).toBeGreaterThan(0);
      // Z set again first (it may have been zeroed again for the new bit)…
      expect(lines[stop + 1]).toBe('G0 Z5');
      // …and X Y written again before cutting, though the tool is meant to
      // be there already (it may have been jogged).
      const plunge = lines.findIndex((l, k) => k > stop && /^G1 Z-1/.test(l));
      const between = lines.slice(stop + 1, plunge).join(' ');
      expect(between).toContain('X30');
      expect(between).toContain('Y20');
    });
  }

  it('goes to safe height after turning the board over', () => {
    const lines = codeLines(
      new GCodeBuilder()
        .goToSafeHeight()
        .travelTo(10, 10)
        .plunge(-1)
        .carveTo(20, 10)
        .side(true, 'x')
        .goToSafeHeight()
        .travelTo(10, 10)
        .plunge(-1)
        .carveTo(20, 10)
        .build({ safetyHeight: 5, arcs: false }),
    );
    const stop = lines.indexOf('M0');
    expect(lines[stop + 1]).toBe('G0 Z5');
    expect(lines.slice(stop + 1).join(' ')).toContain('X10');
  });

  it('stops the spindle, clear of the work, for a pause', () => {
    const lines = codeLines(
      new GCodeBuilder()
        .goToSafeHeight()
        .travelTo(0, 0)
        .plunge(-1)
        .carveTo(10, 0)
        .pause()
        .travelTo(0, 0)
        .plunge(-2)
        .carveTo(10, 0)
        .build({ safetyHeight: 5, arcs: false }),
    );
    const stop = lines.indexOf('M0');
    expect(lines.slice(stop - 2, stop)).toEqual(['G0 Z5', 'M5']);
    // Started again (with its wait) before cutting.
    const restart = lines.findIndex((l, k) => k > stop && l.startsWith('M3'));
    const plunge = lines.findIndex((l, k) => k > stop && l.startsWith('G1'));
    expect(restart).toBeGreaterThan(stop);
    expect(restart).toBeLessThan(plunge);
  });
});

describe('checkGcode', () => {
  it('refuses a number that could not be worked out', () => {
    expect(() =>
      new GCodeBuilder().goToSafeHeight().travelTo(NaN, 5).plunge(-1).build(),
    ).toThrowErrorOf(UnsafeGcodeError, /line \d+ .*XNaN/);
  });

  it('refuses the spindle started at no speed', () => {
    expect(() =>
      new GCodeBuilder()
        .useTool(1, 'bit')
        .goToSafeHeight()
        .travelTo(0, 0)
        .plunge(-1)
        .build({ spindleSpeed: 0 }),
    ).toThrowErrorOf(UnsafeGcodeError, /spindle/);
  });

  it('lets comments say what they like', () => {
    expect(() => checkGcode(['; NaN M3 S0', 'G0 Z5'])).not.toThrow();
  });

  it('writes feeds to 3 decimals at most', () => {
    const gcode = new GCodeBuilder()
      .carveFeedrate(1000 / 3)
      .goToSafeHeight()
      .travelTo(0, 0)
      .plunge(-1)
      .carveTo(10, 0)
      .build({ arcs: false });
    expect(gcode).toMatch(/F333\.333$/m);
    expect(gcode).not.toMatch(/F\d+\.\d{4,}/);
  });

  it('starts by resetting the modes a job relies on', () => {
    const first = new GCodeBuilder().goToSafeHeight().build().split('\n')[0];
    for (const word of ['G90', 'G21', 'G17', 'G94', 'G40', 'G80']) {
      expect(first.split(';')[0].split(' ')).toContain(word);
    }
  });

  it('keeps the tool length offset a tool changer set (no G49)', () => {
    const gcode = new GCodeBuilder().goToSafeHeight().stopProgram().build();
    expect(gcode).not.toMatch(/G49/);
  });
});

describe('the embedded project', () => {
  it('is written in lines FluidNC takes', () => {
    const model = 'A'.repeat(1050);
    const lines = new GCodeBuilder()
      .addModelMetadata(model)
      .build()
      .split('\n')
      .filter((l) => l.startsWith('; model'));
    expect(lines.length).toBe(Math.ceil(1050 / 112));
    expect(lines[0].startsWith('; model=')).toBe(true);
    expect(lines.slice(1).every((l) => l.startsWith('; model+'))).toBe(true);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(
      MAX_LINE,
    );
    expect(lines.map((l) => l.slice(8)).join('')).toBe(model);
  });
});

describe('comments', () => {
  it('are wrapped between words to lines FluidNC takes', () => {
    const text = Array.from({ length: 60 }, (_, k) => `word${k}`).join(' ');
    const lines = commentLines(text);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line.startsWith('; ')).toBe(true);
      expect(line.length).toBeLessThanOrEqual(MAX_LINE);
    }
    expect(lines.map((l) => l.slice(2)).join(' ')).toBe(text);
  });

  it('break a word too long for a line within it', () => {
    const lines = commentLines('x'.repeat(300));
    expect(lines.every((l) => l.length <= MAX_LINE)).toBe(true);
    expect(lines.map((l) => l.slice(2)).join('')).toBe('x'.repeat(300));
  });

  it('keep a short one on one line', () => {
    expect(commentLines('Pocket\nwith tool 1')).toEqual([
      '; Pocket with tool 1',
    ]);
  });

  it('keep every line of a long operation description short', () => {
    const name = 'A very long operation name '.repeat(8);
    const gcode = new GCodeBuilder()
      .comment(name)
      .useTool(1, name)
      .goToSafeHeight()
      .build();
    expect(
      Math.max(...gcode.split('\n').map((l) => l.length)),
    ).toBeLessThanOrEqual(MAX_LINE);
  });
});
