import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { extractText as extractPdfText } from 'unpdf';

export interface ExtractionResult {
  text: string;
  pageCount: number;
  format: 'pdf' | 'docx' | 'xlsx' | 'text';
}

/**
 * Mengekstrak teks asli dari file PDF, DOCX, XLSX/XLS/CSV, atau TXT/MD
 * dengan menyertakan penanda halaman/sheet agar sitasi nomor halaman akurat.
 */
export async function extractTextFromBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<ExtractionResult> {
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    const uint8 = new Uint8Array(buffer);
    const result = await extractPdfText(uint8, { mergePages: false });
    const pages = Array.isArray(result.text) ? result.text : [String(result.text ?? '')];
    const formatted = pages
      .map((pageText, idx) => `=== Halaman ${idx + 1} ===\n${pageText.trim()}`)
      .join('\n\n');
    return {
      text: formatted.trim(),
      pageCount: pages.length || 1,
      format: 'pdf',
    };
  }

  if (
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const res = await mammoth.extractRawText({ buffer });
    const raw = (res.value ?? '').trim();
    return {
      text: raw,
      pageCount: Math.max(1, Math.ceil(raw.length / 2400)),
      format: 'docx',
    };
  }

  if (
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls') ||
    lower.endsWith('.csv') ||
    mimeType.includes('spreadsheetml') ||
    mimeType === 'application/vnd.ms-excel' ||
    mimeType === 'text/csv'
  ) {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheetTexts: string[] = [];
    workbook.SheetNames.forEach((sheetName, idx) => {
      const sheet = workbook.Sheets[sheetName];
      const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
      if (csv.trim()) {
        sheetTexts.push(`=== Halaman ${idx + 1} ===\nBAGIAN ${sheetName}\n${csv.trim()}`);
      }
    });
    const combined = sheetTexts.join('\n\n');
    return {
      text: combined,
      pageCount: workbook.SheetNames.length || 1,
      format: 'xlsx',
    };
  }

  const text = buffer.toString('utf8').trim();
  return {
    text,
    pageCount: Math.max(1, Math.ceil(text.length / 2400)),
    format: 'text',
  };
}
