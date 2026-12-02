import { emptyModel, ModelType } from '../model-editor/model';
import { jobChecks } from './job-checks';

describe('the job check on canned cycles', () => {
  const withDrill = (controller?: string): ModelType =>
    ({
      ...emptyModel(),
      tools: [{ id: 't', type: 'tool', bitType: 'drill', diameter: 5 }],
      operations: [
        {
          id: 'd',
          type: 'drill',
          toolId: 't',
          shapeId: 's',
          output: 'cycles',
        },
      ],
      gcode: { ...emptyModel().gcode, controller },
    }) as unknown as ModelType;
  const cycles = (model: ModelType) =>
    jobChecks(model, [], []).filter((w) => /canned cycles/.test(w.text));

  it('warns when the controller isn’t said', () => {
    expect(cycles(withDrill()).length).toBe(1);
    expect(cycles(withDrill('generic')).length).toBe(1);
  });

  it('says nothing for a controller it’s written for', () => {
    for (const controller of ['fluidnc', 'grbl', 'linuxcnc']) {
      expect(cycles(withDrill(controller))).toEqual([]);
    }
  });
});
