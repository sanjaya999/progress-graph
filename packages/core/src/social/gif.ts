/**
 * GIFs are sent as links, so nothing of them is stored: a message that is only the address of a GIF
 * is drawn as that GIF, loaded by the reader's device from the service itself. Only these services
 * count, all of them open to anyone's uploads and none showing an uploader who loads a file. Any
 * other address could be somebody's own server, noting who opened the chat.
 */
const PATH = String.raw`\/[\w%./=~()+,-]+`;
const QUERY = String.raw`(?:\?[\w%.&=~-]*)?$`;
const at = (rest: string) => new RegExp(`^https:\\/\\/${rest}${QUERY}`);

const ANIMATED = at(String.raw`(?:(?:i|media\d?)\.giphy\.com|(?:c|media\d?)\.tenor\.com|static\d?\.klipy\.com)${PATH}\.(?:gif|webp)`);
/** Hosts of any picture, where only a GIF is known to move. */
const GIF_FILE = at(String.raw`(?:i\.imgur\.com|i\.redd\.it|i\.pinimg\.com|\d{1,3}\.media\.tumblr\.com|upload\.wikimedia\.org)${PATH}\.gif`);
/** The same GIF under the names Imgur gives its players. */
const IMGUR_VIDEO = at(String.raw`i\.imgur\.com\/([A-Za-z0-9]{5,10})\.(?:gifv|mp4)`);
const GIPHY_PAGE = at(String.raw`(?:www\.)?giphy\.com\/(?:gifs|stickers|clips|embed)\/(?:[\w%-]*-)?([A-Za-z0-9]{6,64})\/?`);
const GIPHY_VIDEO = at(String.raw`(?:i|media\d?)\.giphy\.com\/(?:media\/)?(?:v1\.[\w-]+\/)?([A-Za-z0-9]{6,64})(?:\/[\w-]+)?\.mp4`);
/** Tenor names a file by its GIF and then the format, five letters each time. AAAAC is the GIF. */
const TENOR_FILE = at(String.raw`media\d?\.tenor\.com\/(?:m\/)?([\w-]{6,24})AAA\w{2}\/([\w%.~-]+)\.(?:mp4|webm|png)`);
const TENOR_PAGE = at(String.raw`(?:www\.)?tenor\.com\/(?:[A-Za-z]{2}(?:-[A-Za-z]{2,4})?\/)?view\/(?:[^\s?#/]*-)?(\d{4,24})\/?`);
const SHORT = at(String.raw`(?:www\.)?(tenor\.com\/[A-Za-z0-9]{4,20}\.gif|gph\.is\/(?:g\/|st\/|c\/)?[A-Za-z0-9]{4,20})\/?`);
const ANY_FILE = /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}\/[^\s#?]*\.gif(?:\?[^\s#]*)?$/i;
const MAX_LENGTH = 1_000;

const giphy = (id: string) => `https://media.giphy.com/media/${id}/giphy.gif`;
const linkIn = (text: string) => {
  const link = text.trim();
  return link.length > MAX_LENGTH ? '' : link;
};

/** The address to load when `text` is a link to a GIF and nothing else, or null. */
export function gifLink(text: string): string | null {
  const link = linkIn(text);
  if (ANIMATED.test(link) || GIF_FILE.test(link)) return link;
  const id = (GIPHY_PAGE.exec(link) ?? GIPHY_VIDEO.exec(link))?.[1];
  if (id) return giphy(id);
  const imgur = IMGUR_VIDEO.exec(link)?.[1];
  if (imgur) return `https://i.imgur.com/${imgur}.gif`;
  const tenor = TENOR_FILE.exec(link);
  return tenor ? `https://media.tenor.com/${tenor[1]}AAAAC/${tenor[2]}.gif` : null;
}

/** A page or short link of a GIF. It does not name the file, so its service has to be asked. */
export type GifPage = { kind: 'tenor'; id: string } | { kind: 'short'; url: string };

export function gifPage(text: string): GifPage | null {
  const link = linkIn(text);
  const id = TENOR_PAGE.exec(link)?.[1];
  if (id) return { kind: 'tenor', id };
  const short = SHORT.exec(link)?.[1];
  return short ? { kind: 'short', url: `https://${short}` } : null;
}

/** A GIF on any other site. The sender's device fetches it and sends the file, so readers never go there. */
export function gifElsewhere(text: string): string | null {
  const link = linkIn(text);
  return ANY_FILE.test(link) && !gifLink(link) && !gifPage(link) ? link : null;
}
