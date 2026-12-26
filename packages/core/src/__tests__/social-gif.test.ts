import { describe, expect, it } from 'vitest';
import { gifLink } from '../social';

describe('a link to a GIF', () => {
  it('is drawn when it is the whole message', () => {
    for (const link of [
      'https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif',
      'https://i.giphy.com/JIX9t2j0ZTN9S.webp',
      'https://media4.giphy.com/media/v1.Y2lkPTc5MGI3/JIX9t2j0ZTN9S/200w.gif?cid=79&ep=v1_gifs_search&rid=200w.gif&ct=g',
      'https://media.tenor.com/VV3AonXYy7wAAAAC/hello-wave.gif',
      'https://media1.tenor.com/m/VV3AonXYy7wAAAAC/hello%20wave.gif',
      'https://c.tenor.com/VV3AonXYy7wAAAAC/tenor.gif',
      'https://static.klipy.com/ii/4493325008d34b7bf8cd6813cd5c1619/c4/95/8nqWzVvAM6d0SzIlv.gif',
      'https://static2.klipy.com/ii/4493325008d34b7bf8cd6813cd5c1619/c4/95/91EVwuvo86RQ.webp',
    ]) expect(gifLink(` ${link}\n`)).toBe(link);
  });

  it('is found from its GIPHY page', () => {
    const file = 'https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif';
    expect(gifLink('https://giphy.com/gifs/cat-typing-JIX9t2j0ZTN9S')).toBe(file);
    expect(gifLink('https://www.giphy.com/gifs/JIX9t2j0ZTN9S?utm_source=copy')).toBe(file);
  });

  it('never makes a device call anyone else', () => {
    for (const text of [
      '', 'hello', 'look https://i.giphy.com/JIX9t2j0ZTN9S.gif', 'https://i.giphy.com/JIX9t2j0ZTN9S.gif haha',
      'http://i.giphy.com/JIX9t2j0ZTN9S.gif', 'https://example.com/a.gif', 'https://giphy.com.example.com/media/a.gif',
      'https://i.giphy.com@example.com/a.gif', 'https://example.com/?https://i.giphy.com/a.gif', 'https://i.giphy.com:8443/a.gif',
      'https://xgiphy.com/a.gif', 'https://media.giphy.com\\@example.com/a.gif', 'https://media.giphy.com/media/a/giphy.mp4',
      'https://tenor.com/view/hello-gif-123', 'https://klipy.com/gifs/hello-1', 'https://static.klipy.com.example.com/a.gif',
      'https://static2.klipy.com/ii/a/b/c.mp4', 'https://xstatic.klipy.com/a.gif', `https://i.giphy.com/${'a'.repeat(1_000)}.gif`,
    ]) expect(gifLink(text), text).toBeNull();
  });

  it('is quick on hostile text', () => {
    const start = performance.now();
    for (const text of [`https://giphy.com/gifs/${'a-'.repeat(480)}!`, `https://i.giphy.com/${'.gif'.repeat(240)}!`]) gifLink(text);
    expect(performance.now() - start).toBeLessThan(50);
  });
});
