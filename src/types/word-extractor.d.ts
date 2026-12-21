declare module "word-extractor" {
  interface WordDocument {
    getBody(): string;
    getTextboxes(): string;
    getFootnotes(): string;
    getEndnotes(): string;
  }
  export default class WordExtractor {
    extract(source: Buffer | string): Promise<WordDocument>;
  }
}
