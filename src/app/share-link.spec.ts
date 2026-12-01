import { emptyModel, ModelType } from './model-editor/model';
import { shareLink, sharedProject, sharedProjectData } from './share-link';

describe('share links', () => {
  const model = {
    ...emptyModel(),
    shapes: [{ id: 's', type: 'circle', diameter: 20, transforms: [] }],
    // Enough to need every base64 character, padding included.
    variables: [{ id: 'v', name: 'note', value: 'ÿ?>~ ü' }],
  } as unknown as ModelType;

  it('carry the project in the fragment, and give it back', async () => {
    const link = await shareLink(model, 'https://cnc.example/app/');
    expect(link.startsWith('https://cnc.example/app/#project=')).toBe(true);
    // Safe in a URL as it is.
    expect(link).toMatch(/^[^#]*#project=[A-Za-z0-9_-]+$/);
    const data = sharedProjectData(new URL(link).hash)!;
    expect(await sharedProject(data)).toEqual(model);
  });

  it('find no project in other fragments', () => {
    expect(sharedProjectData('')).toBeNull();
    expect(sharedProjectData('#top')).toBeNull();
    expect(sharedProjectData('#project=')).toBeNull();
  });

  it('tell a link cut short from a project', async () => {
    const link = await shareLink(model, 'https://cnc.example/');
    const data = sharedProjectData(new URL(link).hash)!;
    await expectAsync(sharedProject(data.slice(0, 20))).toBeRejectedWithError(
      /cut short or damaged/,
    );
  });
});

describe('a link that unpacks to too much', () => {
  it('is refused as too big, without unpacking it all', async () => {
    // 80 MB of spaces gzips to under 100 KB.
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    (async () => {
      for (let k = 0; k < 80; k++) await writer.write(chunk);
      await writer.close();
    })().catch(() => {});
    const bytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const data = btoa(binary)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    await expectAsync(sharedProject(data)).toBeRejectedWithError(/too big/);
  });
});
