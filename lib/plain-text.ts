/** Replaces em dashes and middle dots with plain punctuation. Use on text from AI models and scrapers. */
export function plainText(value:string):string{
  return value
    .replace(/\s*[—―]\s*/g,' - ')
    .replace(/\s*[·・]\s*/g,', ')
    .replace(/[ \t]{2,}/g,' ');
}
