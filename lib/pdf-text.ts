import "server-only";
import { createRequire } from "node:module";
import * as canvas from "@napi-rs/canvas";

// Force pdf-parse's Node build. A regular ESM import can be resolved by
// Next/Turbopack to its browser build, which expects browser globals/workers.
const nodeRequire = createRequire(`${process.cwd()}/package.json`);

function installPdfNodeGlobals() {
  const globals = globalThis as typeof globalThis & Record<string, unknown>;
  ["DOMMatrix", "DOMPoint", "DOMRect", "ImageData", "Path2D"].forEach(name => {
    const implementation = (canvas as unknown as Record<string, unknown>)[name];
    if (globals[name] === undefined && implementation !== undefined) globals[name] = implementation;
  });
}

export async function extractPdfText(content: Uint8Array | Buffer) {
  installPdfNodeGlobals();
  const { PDFParse } = nodeRequire("pdf-parse") as {
    PDFParse: new (options: { data: Buffer }) => {
      getText: () => Promise<{ text: string }>;
      destroy: () => Promise<void>;
    };
  };
  const parser = new PDFParse({ data: Buffer.from(content) });
  try {
    return (await parser.getText()).text.trim();
  } finally {
    await parser.destroy();
  }
}
