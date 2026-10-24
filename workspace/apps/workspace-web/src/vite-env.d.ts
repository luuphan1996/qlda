/// <reference types="vite/client" />

// Bản build trình duyệt của mammoth không kèm type; chỉ dùng convertToHtml.
declare module "mammoth/mammoth.browser.js" {
  const mammoth: {
    convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<{ value: string; messages: unknown[] }>;
  };
  export default mammoth;
}
