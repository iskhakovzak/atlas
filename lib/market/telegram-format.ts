export const escapeTelegramHtml=(value:string) =>
  value.replace(/[\uE000\uE001]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

/** The heading is separated from the body. All input, including operator replies, is plain text. */
export function telegramCard(heading:string,...sections:string[]) {
  return {
    text:['<b>'+escapeTelegramHtml(heading)+'</b>',...sections.filter(Boolean).map(escapeTelegramHtml)].join('\n\n'),
    parse_mode:'HTML' as const,
    link_preview_options:{is_disabled:true as const},
  };
}
