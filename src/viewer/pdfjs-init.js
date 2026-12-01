import * as pdfjsLib from "../pdfjs/build/pdf.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "../pdfjs/build/pdf.worker.mjs";
globalThis.pdfjsLib = pdfjsLib;

export { pdfjsLib };
