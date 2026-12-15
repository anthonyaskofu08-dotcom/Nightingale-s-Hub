
import JSZip from 'npm:jszip@3.10.1';
import * as pdfjs from 'npm:pdfjs-dist@4.10.38/legacy/build/pdf.mjs';

export type ExtractionResult = {
  text: string;
  format: 'pdf' | 'docx' | 'pptx' | 'txt';
  sections: number;
  characters: number;
};

const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_EXTRACTED_CHARACTERS = 250_000;

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) =>
      String.fromCodePoint(Number(n))
    )
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCodePoint(parseInt(n, 16))
    );
}

function xmlText(xml: string): string {
  return xml
    .replace(/<w:tab[^>]*\/>/g, '\t')
    .replace(/<a:tab[^>]*\/>/g, '\t')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/a:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((line) => decodeXml(line).trim())
    .filter(Boolean)
    .join('\n');
}

function enforceTextLimit(text: string): string {
  if (text.length > MAX_EXTRACTED_CHARACTERS) {
    throw new Error('extraction_limit_reached');
  }

  return text;
}

async function extractTextFile(
  buffer: ArrayBuffer,
): Promise<ExtractionResult> {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);

  if (!text.trim()) {
    throw new Error('empty_document');
  }

  const output = enforceTextLimit(text);

  return {
    text: output,
    format: 'txt',
    sections: 1,
    characters: output.length,
  };
}

async function extractPdf(
  buffer: ArrayBuffer,
): Promise<ExtractionResult> {
  const document = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  }).promise;

  const sections: string[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();

      const pageText = content.items
        .map((item: any) => 'str' in item ? item.str : '')
        .filter(Boolean)
        .join(' ');

      sections.push(pageText);

      if (sections.join('\n').length > MAX_EXTRACTED_CHARACTERS) {
        throw new Error('extraction_limit_reached');
      }
    }
  } finally {
    await document.destroy();
  }

  const output = enforceTextLimit(sections.join('\n\n'));

  if (!output.trim()) {
    throw new Error('empty_document');
  }

  return {
    text: output,
    format: 'pdf',
    sections: sections.length,
    characters: output.length,
  };
}

async function extractDocx(
  buffer: ArrayBuffer,
): Promise<ExtractionResult> {
  const zip = await JSZip.loadAsync(buffer);
  const document = zip.file('word/document.xml');

  if (!document) {
    throw new Error('invalid_docx');
  }

  const xml = await document.async('string');
  const mainText = xmlText(xml);

  const supplementary: string[] = [];

  for (const [path, entry] of Object.entries(zip.files)) {
    if (
      /^word\/(header|footer)\d+\.xml$/.test(path) &&
      !entry.dir
    ) {
      supplementary.push(xmlText(await entry.async('string')));
    }
  }

  const output = enforceTextLimit(
    [mainText, ...supplementary].filter(Boolean).join('\n\n'),
  );

  if (!output.trim()) {
    throw new Error('empty_document');
  }

  return {
    text: output,
    format: 'docx',
    sections: 1,
    characters: output.length,
  };
}

async function extractPptx(
  buffer: ArrayBuffer,
): Promise<ExtractionResult> {
  const zip = await JSZip.loadAsync(buffer);

  const slidePaths = Object.keys(zip.files)
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
    .sort((a, b) => {
      const first = Number(a.match(/slide(\d+)/)?.[1] ?? 0);
      const second = Number(b.match(/slide(\d+)/)?.[1] ?? 0);
      return first - second;
    });

  if (!slidePaths.length) {
    throw new Error('invalid_pptx');
  }

  const slides: string[] = [];

  for (const path of slidePaths) {
    const file = zip.file(path);
    if (!file) continue;

    const xml = await file.async('string');
    slides.push(xmlText(xml));

    if (slides.join('\n').length > MAX_EXTRACTED_CHARACTERS) {
      throw new Error('extraction_limit_reached');
    }
  }

  const output = enforceTextLimit(
    slides.map((text, index) => `Slide ${index + 1}\n${text}`)
      .join('\n\n'),
  );

  if (!output.trim()) {
    throw new Error('empty_document');
  }

  return {
    text: output,
    format: 'pptx',
    sections: slides.length,
    characters: output.length,
  };
}

export async function extractDocument(
  fileName: string,
  buffer: ArrayBuffer,
): Promise<ExtractionResult> {
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_INPUT_BYTES) {
    throw new Error('file_size_invalid');
  }

  const extension = fileName.split('.').pop()?.toLowerCase();

  switch (extension) {
    case 'txt':
      return extractTextFile(buffer);

    case 'pdf':
      return extractPdf(buffer);

    case 'docx':
      return extractDocx(buffer);

    case 'pptx':
      return extractPptx(buffer);

    case 'doc':
    case 'ppt':
      throw new Error('legacy_office_format_not_supported');

    default:
      throw new Error('unsupported_file');
  }
}
