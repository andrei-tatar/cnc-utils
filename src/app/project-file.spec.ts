import { droppedFileKind, isSvg, modelFromNcText } from './project-file';
import { getModelMetadata } from './store';
import { emptyModel } from './model-editor/model';
import { GCodeBuilder } from '../cam/gcode-builder';

describe('dropped files', () => {
  it('tells SVGs and G-code files apart by name', () => {
    expect(droppedFileKind({ name: 'Logo.SVG' })).toBe('svg');
    expect(droppedFileKind({ name: 'logo', type: 'image/svg+xml' })).toBe(
      'svg',
    );
    expect(droppedFileKind({ name: 'knight.STL' })).toBe('model');
    expect(droppedFileKind({ name: 'knight.3mf' })).toBe('model');
    expect(droppedFileKind({ name: 'job.nc' })).toBe('project');
    expect(droppedFileKind({ name: 'job.gcode' })).toBe('project');
    expect(droppedFileKind({ name: 'photo.png' })).toBeNull();
  });

  it('knows an SVG drawing from other text', () => {
    expect(
      isSvg('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>'),
    ).toBe(true);
    expect(isSvg('G0 X0 Y0')).toBe(false);
    expect(isSvg('<html><body/></html>')).toBe(false);
  });

  it('reads the project embedded in G-code', async () => {
    const model = emptyModel();
    const gcode = `G21\n; model=${await getModelMetadata(model)}\nM2\n`;
    expect(await modelFromNcText(gcode)).toEqual(model);
  });

  it('reads the project written over several lines', async () => {
    const model = { ...emptyModel(), shapes: [] };
    (model as any).note = 'x'.repeat(2000);
    const gcode = new GCodeBuilder()
      .addModelMetadata(await getModelMetadata(model))
      .goToSafeHeight()
      .build()
      .replace(/\n/g, '\r\n');
    expect(
      gcode.split('\n').filter((l) => l.startsWith('; model+')).length,
    ).toBeGreaterThan(0);
    expect(await modelFromNcText(gcode)).toEqual(model);
  });

  it('says so when the G-code has no project', async () => {
    await expect(modelFromNcText('G21\nG0 X0\n')).rejects.toThrowError(
      /no project/,
    );
  });

  it('says so when the project is damaged', async () => {
    await expect(
      modelFromNcText('; model=H4sIAAAAnotreallygzip\n'),
    ).rejects.toThrowError(/damaged/);
    await expect(modelFromNcText('; model=!!!\n')).rejects.toThrowError(
      /damaged/,
    );
  });
});
