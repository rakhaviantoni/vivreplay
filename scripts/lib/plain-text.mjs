// Keep in sync with lib/plain-text.ts. Scrapers run under plain node and cannot import the TypeScript file.
export function plainText(value) {
  return String(value)
    .replace(/\s*[—―]\s*/g, ' - ')
    .replace(/\s*[·・]\s*/g, ', ')
    .replace(/[ \t]{2,}/g, ' ');
}
