// Vite `?url` asset imports used by the lazily loaded OCR module (image-ocr.ts).
declare module '*?url' {
    const src: string;
    export default src;
}
