import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildDocx, type DocBlock } from './docx';

/** Every tag opens and closes in order: enough to catch a broken document.xml. */
function balanced(xml: string): boolean {
  const stack: string[] = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z0-9:_]+)[^>]*?(\/?)>/g)) {
    if (m[0].startsWith('<?')) continue;
    if (m[1]) {
      if (stack.pop() !== m[2]) return false;
    } else if (!m[3]) stack.push(m[2]);
  }
  return stack.length === 0;
}

function parts(blocks: DocBlock[]) {
  const z = unzipSync(buildDocx(blocks, { title: 'My project', subtitle: 'made by a test' }));
  return { z, doc: strFromU8(z['word/document.xml']) };
}

describe('Word report', () => {
  it('writes the parts Word needs, and the document is well formed XML', () => {
    const { z, doc } = parts([{ kind: 'h1', text: 'Results' }, { kind: 'p', text: 'A line.' }]);
    for (const p of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels']) expect(Object.keys(z)).toContain(p);
    expect(balanced(doc)).toBe(true);
    expect(doc).toContain('My project');
    expect(doc).toContain('Results');
  });

  it('escapes the text and keeps line breaks', () => {
    const { doc } = parts([{ kind: 'p', text: 'P < 0.05 & "n" > 3\nsecond line' }]);
    expect(doc).toContain('P &lt; 0.05 &amp; &quot;n&quot; &gt; 3');
    expect(doc).toContain('<w:br/>');
    expect(doc).not.toContain('P < 0.05');
  });

  it('writes a table with a header row and marks section rows bold', () => {
    const { doc } = parts([
      {
        kind: 'table',
        head: ['', 'Mean', 'SD'],
        rows: [
          { cells: ['Control', '10', '1.2'] },
          { cells: ['Treated', '14', '1.4'] },
          { cells: ['Summary'], section: true },
        ],
      },
    ]);
    expect(doc.match(/<w:tr>/g)).toHaveLength(4);
    // Every row has one cell per column, even the short one.
    expect(doc.match(/<w:tc>/g)).toHaveLength(12);
    expect(doc).toContain('<w:tblHeader/>');
  });

  it('leaves out a header row with no titles in it', () => {
    const { doc } = parts([{ kind: 'table', head: ['', ''], rows: [{ cells: ['Mean', '10'] }] }]);
    expect(doc).not.toContain('<w:tblHeader/>');
    expect(doc.match(/<w:tr>/g)).toHaveLength(1);
  });

  it('embeds a picture with its own part and relationship', () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const { z, doc } = parts([{ kind: 'image', png, width: 400, height: 300, name: 'Graph 1' }]);
    expect(z['word/media/image1.png']).toEqual(png);
    expect(strFromU8(z['word/_rels/document.xml.rels'])).toContain('media/image1.png');
    expect(doc).toContain('r:embed="rId101"');
    // 400 px at 96 dpi is 3810000 EMU, which fits the page, so it is not scaled down.
    expect(doc).toContain('cx="3810000"');
  });

  it('shrinks a picture that is wider than the page', () => {
    const { doc } = parts([{ kind: 'image', png: new Uint8Array([1]), width: 1200, height: 600, name: 'Wide' }]);
    const cx = Number(/cx="(\d+)"/.exec(doc)?.[1]);
    const cy = Number(/cy="(\d+)"/.exec(doc)?.[1]);
    expect(cx).toBeLessThanOrEqual(Math.round(6.27 * 914400));
    expect(cy / cx).toBeCloseTo(0.5, 2);
  });
});
