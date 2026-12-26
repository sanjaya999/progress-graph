/**
 * GIFs are sent as links, so nothing of them is stored: a message that is only the address of a GIF
 * is drawn as that GIF, loaded by the reader's device from the service itself. Only these services
 * count. Any other address could be somebody's own server, noting who opened the chat.
 */
const FILE = /^https:\/\/(?:(?:i|media\d?)\.giphy\.com|(?:c|media\d?)\.tenor\.com|static\d?\.klipy\.com)\/[\w%./=~-]+\.(?:gif|webp)(?:\?[\w%.&=~-]*)?$/;
const GIPHY_PAGE = /^https:\/\/(?:www\.)?giphy\.com\/(?:gifs|stickers)\/(?:[\w%-]*-)?([A-Za-z0-9]{6,64})\/?(?:\?[\w%.&=~-]*)?$/;
const MAX_LENGTH = 1_000;

/** The address to load when `text` is a link to a GIF and nothing else, or null. */
export function gifLink(text: string): string | null {
  const link = text.trim();
  if (link.length > MAX_LENGTH) return null;
  if (FILE.test(link)) return link;
  const id = GIPHY_PAGE.exec(link)?.[1];
  return id ? `https://media.giphy.com/media/${id}/giphy.gif` : null;
}
