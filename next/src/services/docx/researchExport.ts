import { strToU8, zipSync } from 'fflate';
import type { ResearchReference } from '../supabase/studentResearch';

function xml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

function run(text: string, bold: boolean, italic: boolean, underline: boolean): string {
  if (!text) return '';
  const properties = `${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}${underline ? '<w:u w:val="single"/>' : ''}`;
  return `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;
}

function inline(node: Node, format = { bold: false, italic: false, underline: false }): string {
  if (node.nodeType === Node.TEXT_NODE) return run(node.textContent ?? '', format.bold, format.italic, format.underline);
  if (!(node instanceof Element)) return '';
  const tag = node.tagName.toLowerCase();
  if (tag === 'br') return '<w:r><w:br/></w:r>';
  const next = { bold: format.bold || tag === 'b' || tag === 'strong', italic: format.italic || tag === 'i' || tag === 'em', underline: format.underline || tag === 'u' };
  return [...node.childNodes].map((child) => inline(child, next)).join('');
}

function paragraph(runs: string, heading = false): string {
  const props = heading ? '<w:pPr><w:spacing w:before="160" w:after="100"/><w:rPr><w:b/></w:rPr></w:pPr>' : '<w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr>';
  return `<w:p>${props}${runs || '<w:r><w:t></w:t></w:r>'}</w:p>`;
}

function blocks(html: string): string {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  return [...body.childNodes].flatMap((node) => {
    if (!(node instanceof Element)) return node.textContent?.trim() ? [paragraph(inline(node))] : [];
    const tag = node.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') {
      return [...node.querySelectorAll(':scope > li')].map((item, index) => paragraph(run(`${tag === 'ul' ? '•' : `${index + 1}.`} `, false, false, false) + [...item.childNodes].map((child) => inline(child)).join('')));
    }
    const heading = /^h[1-3]$/.test(tag);
    if (['p', 'h1', 'h2', 'h3', 'blockquote', 'li'].includes(tag)) {
      const prefix = tag === 'li' ? run('• ', false, false, false) : '';
      return [paragraph(prefix + [...node.childNodes].map((child) => inline(child)).join(''), heading)];
    }
    return [...node.childNodes].flatMap((child) => child instanceof Element ? [paragraph(inline(child))] : child.textContent?.trim() ? [paragraph(inline(child))] : []);
  }).join('');
}

function referenceText(reference: ResearchReference): string {
  return `${reference.author} (${reference.year || 'n.d.'}). ${reference.title}.${reference.source ? ` ${reference.source}.` : ''}${reference.doiOrUrl ? ` ${reference.doiOrUrl}` : ''}`;
}

export function buildResearchDocx(input: { title: string; prompt: string; contentHtml: string; references: ResearchReference[] }): Uint8Array {
  const title = paragraph(run(input.title, true, false, false), true);
  const question = paragraph(run('Assignment question', true, false, false), true);
  const prompt = input.prompt.split(/\r?\n/).map((line) => paragraph(run(line, false, false, false))).join('');
  const content = blocks(input.contentHtml);
  const refs = input.references.length
    ? paragraph(run('References', true, false, false), true) + input.references.map((item) => paragraph(run(referenceText(item), false, false, false))).join('')
    : '';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${title}${question}${prompt}${content}${refs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8(documentXml),
  };
  return zipSync(files, { level: 6 });
}
