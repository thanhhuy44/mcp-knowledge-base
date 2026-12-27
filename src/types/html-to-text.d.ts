declare module "html-to-text" {
  export interface HtmlToTextSelector {
    selector: string;
    format?: string;
    options?: Record<string, unknown>;
  }

  export interface HtmlToTextOptions {
    wordwrap?: number | false | null;
    preserveNewlines?: boolean;
    selectors?: HtmlToTextSelector[];
    [key: string]: unknown;
  }

  export const convert: (html: string, options?: HtmlToTextOptions) => string;
  export const compile: (
    options?: HtmlToTextOptions,
  ) => (html: string) => string;
  export const htmlToText: typeof convert;
}
