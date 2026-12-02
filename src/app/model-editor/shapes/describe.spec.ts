import { shapesInLoops } from './describe';

describe('shapesInLoops', () => {
  it('finds shapes made from themselves through others', () => {
    const shapes = [
      { id: 'a', type: 'copy', copyOfId: 'b' },
      { id: 'b', type: 'copy', copyOfId: 'a' },
      { id: 'c', type: 'copy', copyOfId: 'a' },
      { id: 'd', type: 'rectangle' },
      {
        id: 'e',
        type: 'boolean',
        operands: [{ shapeId: 'd' }, { shapeId: 'e' }],
      },
    ];
    // c only uses the loop: it isn't in it (it comes out empty all the same).
    expect([...shapesInLoops(shapes)].sort()).toEqual(['a', 'b', 'e']);
  });
});
