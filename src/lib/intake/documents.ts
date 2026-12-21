import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { XMLParser } from "fast-xml-parser";
import type { ChatImage } from "@/lib/llm/types";
import type { Media } from "@/lib/domain/types";
import { mediaPath } from "@/lib/store/store";

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 64 * 1024 * 1024;
const MAX_TEXT_CHARS = 100_000;
const MAX_PDF_PAGES = 80;
const MAX_VISUAL_PAGES = 6;

export interface DocumentContents {
  text: string;
  pages: { page: number; image: ChatImage }[];
  warning?: string;
}

const utf8 = new TextDecoder("utf-8", { fatal: true });
const entries = (file: Buffer, select: (name: string) => boolean) => {
  let total = 0;
  return unzipSync(file, { filter: ({ name, originalSize }) => {
    total += originalSize;
    if (total > MAX_EXPANDED_BYTES) throw new Error("archivo comprimido demasiado grande");
    return select(name);
  } });
};

function plainText(bytes: Buffer): string {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder("utf-16le", { fatal: true }).decode(bytes);
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder("utf-16be", { fatal: true }).decode(bytes);
  const text = utf8.decode(bytes);
  return /[\x00-\x08\x0e-\x1f]/.test(text) ? "" : text;
}

const orderedXml = new XMLParser({ preserveOrder: true, processEntities: false, trimValues: false, parseTagValue: false });
type XmlNode = Record<string, XmlNode[] | string>;

/** Leave paragraphs, table rows and slides distinct for the intake model. */
function xmlText(xml: string): string {
  const walk = (nodes: XmlNode[]): string => nodes.map((node) => Object.entries(node).map(([name, value]) => {
    if (name === "#text") return typeof value === "string" ? value : "";
    if (!Array.isArray(value) || name === "script") return "";
    const text = walk(value);
    if (/^(Paragraph|a:p|w:p|text:p|text:h|text:line-break|table:table-row|row)$/.test(name)) return text + "\n";
    if (/^(table:table-cell|c|w:tc|a:tc|w:tab|text:tab)$/.test(name)) return text + "\t";
    return text;
  }).join("")).join("");
  return walk(orderedXml.parse(xml) as XmlNode[]);
}

function officeText(bytes: Buffer, ext: string): string {
  const select = ext === ".pptx" ? /^ppt\/slides\/slide\d+\.xml$/ : ext === ".xlsx" ? /^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/ : /^content\.xml$/;
  const parts = entries(bytes, (name) => select.test(name));
  const shared = parts["xl/sharedStrings.xml"];
  const strings = shared ? utf8.decode(shared).match(/<si(?:\s[^>]*)?>[\s\S]*?<\/si>/g)?.map(xmlText) ?? [] : [];
  return Object.keys(parts).filter((name) => name !== "xl/sharedStrings.xml").sort((a, b) => a.localeCompare(b, "en", { numeric: true })).map((name) => {
    const source = utf8.decode(parts[name]);
    if (ext !== ".xlsx") return `${path.basename(name)}\n${xmlText(source)}`;
    const rows = source.match(/<row(?:\s[^>]*)?>[\s\S]*?<\/row>/g) ?? [];
    return `${path.basename(name)}\n${rows.map((row) => (row.match(/<c\b[^>]*>[\s\S]*?<\/c>/g) ?? []).map((cell) => {
      const value = cell.match(/<v>([^<]*)<\/v>/)?.[1];
      return /<c\b[^>]*\bt="s"/.test(cell) ? strings[Number(value)] ?? "" : value ?? xmlText(cell).trim();
    }).join("\t")).join("\n")}`;
  }).join("\n\n");
}

async function pdfContents(bytes: Buffer, visualPageLimit: number): Promise<DocumentContents> {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(bytes), isEvalSupported: false });
  try {
    const { pages, total } = await parser.getText({ first: MAX_PDF_PAGES, parseHyperlinks: false });
    const scanned = pages.filter(({ text }) => text.trim().length < 20);
    const partial = scanned.slice(0, Math.min(MAX_VISUAL_PAGES, visualPageLimit)).map(({ num }) => num);
    const warnings: string[] = [];
    if (total > pages.length) warnings.push(`leídas ${pages.length} de ${total} páginas`);
    if (scanned.length > partial.length) warnings.push(`${scanned.length - partial.length} páginas sin texto quedaron fuera del análisis visual`);
    const screenshots = partial.length ? await parser.getScreenshot({ partial, desiredWidth: 1400, imageBuffer: true, imageDataUrl: false }).catch(() => null) : null;
    if (!screenshots && partial.length) warnings.push("no se pudieron abrir las páginas escaneadas");
    return {
      text: pages.filter((page) => page.text.trim()).map((page) => page.text).join("\n\n"),
      pages: (screenshots?.pages ?? []).map((p) => ({ page: p.pageNumber, image: { mime: "image/png", data: Buffer.from(p.data).toString("base64") } })),
      ...(warnings.length ? { warning: warnings.join(". ") } : {}),
    };
  } finally {
    await parser.destroy();
  }
}

export async function readDocument(media: Media, name = media.originalName ?? media.file, visualPageLimit = MAX_VISUAL_PAGES): Promise<DocumentContents> {
  const file = mediaPath(media);
  const blank = (warning: string): DocumentContents => ({ text: "", pages: [], warning });
  try {
    if ((await fs.stat(file)).size > MAX_BYTES) return blank("Archivo demasiado grande para extraer el contenido");
    const bytes = await fs.readFile(file);
    const ext = path.extname(name).toLowerCase();
    let result: DocumentContents = { text: "", pages: [] };
    if (ext === ".pdf" || bytes.subarray(0, 5).toString() === "%PDF-") result = await pdfContents(bytes, visualPageLimit);
    else if (ext === ".doc" || ext === ".docx" || ext === ".docm") {
      if (ext !== ".doc") entries(bytes, () => false);
      const { default: WordExtractor } = await import("word-extractor");
      const doc = await new WordExtractor().extract(bytes);
      result.text = [doc.getBody(), doc.getTextboxes(), doc.getFootnotes(), doc.getEndnotes()].filter(Boolean).join("\n\n");
    } else if ([".pptx", ".xlsx", ".odt", ".ods", ".odp"].includes(ext)) {
      result.text = officeText(bytes, ext);
    } else {
      const text = plainText(bytes);
      result.text = ext === ".fdx" ? xmlText(text) : ext === ".rtf"
        ? text.replace(/\\par[d]?\b ?/g, "\n").replace(/\\'[\da-f]{2}/gi, (s) => new TextDecoder("windows-1252").decode(Uint8Array.of(Number.parseInt(s.slice(2), 16)))).replace(/\\[a-z]+-?\d* ?|[{}]/g, "")
        : text;
    }
    if (result.text.length > MAX_TEXT_CHARS) {
      result.text = result.text.slice(0, MAX_TEXT_CHARS);
      result.warning = [result.warning, "Solo se extrajo el inicio del texto"].filter(Boolean).join(". ");
    }
    result.text = result.text.trim();
    return result.text || result.pages.length || result.warning ? result : blank("No se encontró texto legible en este formato");
  } catch {
    return blank("No se pudo extraer el contenido. El original sigue disponible");
  }
}
