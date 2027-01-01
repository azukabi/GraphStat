// A Word (.docx) report. The file is written here, with no library: a .docx is a zip of XML
// parts, so the whole report is built as blocks and turned into one word/document.xml.
import { strToU8, zipSync } from 'fflate';
import { escapeXml } from './xml';

export type DocBlock =
  | { kind: 'h1' | 'h2' | 'h3' | 'p' | 'quiet' | 'bullet'; text: string }
  | { kind: 'table'; head: string[]; rows: { cells: string[]; section?: boolean }[]; note?: string }
  | { kind: 'image'; png: Uint8Array; width: number; height: number; name: string }
  | { kind: 'pageBreak' };

const EMU = 9525; // English metric units in one pixel at 96 dpi
/** Text width of the page, in EMU: A4 with 1 inch margins. */
const PAGE_W = 6.27 * 914400;

function run(text: string, o: { bold?: boolean; italic?: boolean; size?: number; color?: string } = {}): string {
  const props = [o.bold ? '<w:b/>' : '', o.italic ? '<w:i/>' : '', o.color ? `<w:color w:val="${o.color}"/>` : '', o.size ? `<w:sz w:val="${o.size * 2}"/>` : ''].join('');
  // Several lines inside one cell or paragraph keep their breaks.
  const parts = String(text).split('\n');
  const body = parts.map((t, i) => `${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${escapeXml(t)}</w:t>`).join('');
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${body}</w:r>`;
}

function para(content: string, o: { style?: string; align?: 'left' | 'right' | 'center'; space?: number; keep?: boolean } = {}): string {
  const props = [
    o.style ? `<w:pStyle w:val="${o.style}"/>` : '',
    o.keep ? '<w:keepNext/>' : '',
    o.space !== undefined ? `<w:spacing w:before="${o.space}" w:after="60"/>` : '',
    o.align && o.align !== 'left' ? `<w:jc w:val="${o.align}"/>` : '',
  ].join('');
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${content}</w:p>`;
}

function cell(text: string, o: { bold?: boolean; align?: 'left' | 'right'; shade?: string; width?: number } = {}): string {
  const props = [o.width ? `<w:tcW w:w="${o.width}" w:type="dxa"/>` : '', o.shade ? `<w:shd w:val="clear" w:fill="${o.shade}"/>` : '', '<w:vAlign w:val="center"/>'].join('');
  return `<w:tc><w:tcPr>${props}</w:tcPr>${para(run(text, { bold: o.bold, size: 9 }), { align: o.align, space: 0 })}</w:tc>`;
}

function tableXml(b: Extract<DocBlock, { kind: 'table' }>): string {
  const cols = Math.max(b.head.length, ...b.rows.map((r) => r.cells.length), 1);
  const width = Math.floor(9360 / cols);
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:color="BFBFBF"/>`).join('');
  const head = b.head.some((h) => h.trim()) ? `<w:tr><w:trPr><w:tblHeader/></w:trPr>${b.head.map((h, i) => cell(h, { bold: true, shade: 'F2F2F2', align: i ? 'right' : 'left', width })).join('')}</w:tr>` : '';
  const rows = b.rows
    .map((r) => {
      const cells = Array.from({ length: cols }, (_, i) => r.cells[i] ?? '');
      return `<w:tr>${cells.map((c, i) => cell(c, { bold: r.section, shade: r.section ? 'FAFAFA' : undefined, align: i ? 'right' : 'left', width })).join('')}</w:tr>`;
    })
    .join('');
  const tbl = `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${borders}</w:tblBorders><w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${Array.from({ length: cols }, () => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${head}${rows}</w:tbl>`;
  // Word runs two tables together unless an empty paragraph separates them.
  return tbl + (b.note ? para(run(b.note, { size: 8, color: '666666' })) : para(''));
}

function imageXml(b: Extract<DocBlock, { kind: 'image' }>, id: number): string {
  const scale = Math.min(1, PAGE_W / (b.width * EMU));
  const cx = Math.round(b.width * EMU * scale);
  const cy = Math.round(b.height * EMU * scale);
  const g = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${escapeXml(b.name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId${100 + id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
  const drawing = `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${escapeXml(b.name)}"/>${g}</wp:inline></w:drawing>`;
  return para(`<w:r>${drawing}</w:r>`, { align: 'center' });
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="80"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/><w:color w:val="1F3864"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="2E5496"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:pPr><w:ind w:left="400"/><w:spacing w:after="40"/></w:pPr></w:style>
</w:styles>`;

/** The blocks as a Word file. Images are embedded as PNG. */
export function buildDocx(blocks: DocBlock[], meta: { title: string; subtitle?: string }): Uint8Array {
  const media: { path: string; bytes: Uint8Array; id: number }[] = [];
  const body: string[] = [];
  body.push(para(run(meta.title), { style: 'Title' }));
  if (meta.subtitle) body.push(para(run(meta.subtitle, { size: 9, color: '666666' })));
  for (const b of blocks) {
    switch (b.kind) {
      case 'h1':
        body.push(para(run(b.text), { style: 'Heading1' }));
        break;
      case 'h2':
      case 'h3':
        body.push(para(run(b.text), { style: 'Heading2' }));
        break;
      case 'p':
        body.push(para(run(b.text)));
        break;
      case 'quiet':
        body.push(para(run(b.text, { size: 9, color: '666666' })));
        break;
      case 'bullet':
        body.push(para(run(`• ${b.text}`), { style: 'ListParagraph' }));
        break;
      case 'table':
        body.push(tableXml(b));
        break;
      case 'pageBreak':
        body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
        break;
      case 'image': {
        const id = media.length + 1;
        media.push({ path: `media/image${id}.png`, bytes: b.png, id });
        body.push(imageXml(b, id));
        break;
      }
    }
  }
  const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709"/></w:sectPr>';
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join('')}${sect}</w:body></w:document>`;
  const rels = media.map((m) => `<Relationship Id="rId${100 + m.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.path}"/>`).join('');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(STYLES),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels}</Relationships>`),
  };
  for (const m of media) files[`word/${m.path}`] = m.bytes;
  return zipSync(files, { level: 6 });
}
