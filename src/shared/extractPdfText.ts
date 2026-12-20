import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfExtractResult {
  text: string;
  truncated: boolean;
  pageCount: number;
}

export async function extractPdfText(
  file: File,
  maxChars = 12000
): Promise<PdfExtractResult> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const pdf = await loadingTask.promise;

  const pageTexts: string[] = [];
  let totalChars = 0;
  let truncated = false;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const parts: string[] = [];

    for (const item of content.items) {
      if ("str" in item && typeof item.str === "string" && item.str.length > 0) {
        parts.push(item.str);
      }
    }

    const pageStr = parts.join(" ").replace(/\s+/g, " ").trim();
    if (pageStr) {
      pageTexts.push(pageStr);
      totalChars += pageStr.length + 1;
    }

    if (totalChars > maxChars) {
      truncated = true;
      break;
    }
  }

  const joined = pageTexts.join("\n\n").trim();
  if (joined.length > maxChars) {
    return {
      text: joined.slice(0, maxChars),
      truncated: true,
      pageCount: pdf.numPages,
    };
  }

  return {
    text: joined,
    truncated,
    pageCount: pdf.numPages,
  };
}
