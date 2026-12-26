import { describe, expect, it } from 'vitest';
import { gifElsewhere, gifLink, gifPage } from '../social';

const GIPHY = 'https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif';
const TENOR = 'https://media.tenor.com/HL_OJkbU77UAAAAC/hello-you-there.gif';

describe('a link to a GIF', () => {
  it('is drawn when it is the whole message', () => {
    for (const link of [
      GIPHY,
      'https://i.giphy.com/JIX9t2j0ZTN9S.webp',
      'https://media4.giphy.com/media/v1.Y2lkPTc5MGI3/JIX9t2j0ZTN9S/200w.gif?cid=79&ep=v1_gifs_search&rid=200w.gif&ct=g',
      'https://media.tenor.com/VV3AonXYy7wAAAAC/hello-wave.gif',
      'https://media1.tenor.com/m/VV3AonXYy7wAAAAC/hello%20wave.gif',
      'https://c.tenor.com/VV3AonXYy7wAAAAC/tenor.gif',
      'https://static.klipy.com/ii/4493325008d34b7bf8cd6813cd5c1619/c4/95/8nqWzVvAM6d0SzIlv.gif',
      'https://static2.klipy.com/ii/4493325008d34b7bf8cd6813cd5c1619/c4/95/91EVwuvo86RQ.webp',
      'https://i.imgur.com/5gc7E.gif',
      'https://i.redd.it/abc123def456.gif',
      'https://i.pinimg.com/originals/0f/6c/3b/0f6c3b0b1d5f8a4a3b9f9e0f3d0f5b8f.gif',
      'https://64.media.tumblr.com/002c3aa60d62/739c20f70fa5e454-15/s540x810/8c1fdeae6e8d.gif',
      'https://upload.wikimedia.org/wikipedia/commons/2/2c/Rotating_earth_(large).gif',
    ]) expect(gifLink(` ${link}\n`)).toBe(link);
  });

  it('is found from its page, its player or its video', () => {
    for (const link of [
      'https://giphy.com/gifs/cat-typing-JIX9t2j0ZTN9S', 'https://www.giphy.com/gifs/JIX9t2j0ZTN9S?utm_source=copy',
      'https://giphy.com/embed/JIX9t2j0ZTN9S', 'https://giphy.com/clips/cat-JIX9t2j0ZTN9S',
      'https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.mp4', 'https://i.giphy.com/JIX9t2j0ZTN9S.mp4',
      'https://media2.giphy.com/media/v1.Y2lkPTc5MGI3/JIX9t2j0ZTN9S/giphy-loop.mp4?cid=79',
    ]) expect(gifLink(link), link).toBe(GIPHY);
    expect(gifLink('https://media.tenor.com/HL_OJkbU77UAAAPo/hello-you-there.mp4')).toBe(TENOR);
    expect(gifLink('https://i.imgur.com/5gc7E.gifv')).toBe('https://i.imgur.com/5gc7E.gif');
  });

  it('never makes a reader call anyone else', () => {
    for (const text of [
      '', 'hello', 'look https://i.giphy.com/JIX9t2j0ZTN9S.gif', 'https://i.giphy.com/JIX9t2j0ZTN9S.gif haha',
      'http://i.giphy.com/JIX9t2j0ZTN9S.gif', 'https://example.com/a.gif', 'https://giphy.com.example.com/media/a.gif',
      'https://i.giphy.com@example.com/a.gif', 'https://example.com/?https://i.giphy.com/a.gif', 'https://i.giphy.com:8443/a.gif',
      'https://xgiphy.com/a.gif', 'https://media.giphy.com\\@example.com/a.gif', 'https://klipy.com/gifs/hello-1',
      'https://static.klipy.com.example.com/a.gif', 'https://static2.klipy.com/ii/a/b/c.mp4', 'https://xstatic.klipy.com/a.gif',
      'https://i.imgur.com/5gc7E.png', 'https://imgur.com/5gc7E', 'https://a.media.tumblr.com/a.gif', 'https://i.redd.it.example.com/a.gif',
      `https://i.giphy.com/${'a'.repeat(1_000)}.gif`,
    ]) expect(gifLink(text), text).toBeNull();
  });

  it('is quick on hostile text', () => {
    const start = performance.now();
    for (const text of [
      `https://giphy.com/gifs/${'a-'.repeat(480)}!`, `https://i.giphy.com/${'.gif'.repeat(240)}!`, `https://tenor.com/view/${'1-'.repeat(480)}!`,
      `https://media.tenor.com/${'AAAAA'.repeat(190)}!`, `https://${'a.'.repeat(480)}!`, `https://a.com/${'.gif?'.repeat(190)} !`,
    ]) {
      gifLink(text);
      gifPage(text);
      gifElsewhere(text);
    }
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe('a link that does not name the file', () => {
  it('is a page to ask its service about', () => {
    for (const link of [
      'https://tenor.com/view/hello-you-there-gif-2071601017406156725', 'https://tenor.com/en-GB/view/hello-gif-2071601017406156725?utm_source=x',
      'https://www.tenor.com/view/2071601017406156725',
    ]) expect(gifPage(link), link).toEqual({ kind: 'tenor', id: '2071601017406156725' });
    expect(gifPage('https://tenor.com/cDb7lM5k2q9.gif')).toEqual({ kind: 'short', url: 'https://tenor.com/cDb7lM5k2q9.gif' });
    expect(gifPage('https://gph.is/1LjlEFE')).toEqual({ kind: 'short', url: 'https://gph.is/1LjlEFE' });
  });

  it('is nothing else', () => {
    for (const text of [
      'hello', GIPHY, 'https://tenor.com/', 'https://tenor.com/search/hi-gifs', 'https://tenor.com.example.com/view/a-1234', 'https://tenor.com@example.com/abcd.gif',
      'https://gph.is/../a', 'http://gph.is/1LjlEFE', 'see https://gph.is/1LjlEFE',
    ]) expect(gifPage(text), text).toBeNull();
  });
});

describe('a GIF on another site', () => {
  it('is one the sender has to fetch', () => {
    for (const link of ['https://example.com/a/b.gif', 'https://cdn.discordapp.com/attachments/1/2/cat.gif?ex=1&hm=2']) expect(gifElsewhere(link)).toBe(link);
    for (const text of ['hi', GIPHY, 'https://tenor.com/cDb7lM5k2q9.gif', 'https://example.com/a.png', 'http://example.com/a.gif', 'https://localhost/a.gif', 'https://u:p@example.com/a.gif', 'https://example.com/a.gif ok']) {
      expect(gifElsewhere(text), text).toBeNull();
    }
  });
});
