import { describe, expect, test } from 'bun:test';

import {
  classifyAddInput,
  cleanPastedText,
  extractCandidateUrls,
  extractMediaUrl,
  extractMediaUrlFromClipboard,
  extractRoomCode,
  extractRoomCodeFromClipboard,
  extractUrlsFromHtml,
  parseMediaFromText,
  trimUrlPunctuation,
  unwrapRedirectUrl,
} from '../public/js/link-parser.js';
import { parseMediaUrl } from '../server/media.js';
import { parsePlaylistUrl, parseVideoUrl } from '../server/youtube.js';
import { parseSoundCloudCandidate, resolveSoundCloudPage } from '../server/soundcloud.js';

describe('smart pasted media link parsing', () => {
  test('extracts YouTube links from mobile and chat share messages', () => {
    const cases: Array<[string, string]> = [
      [
        'Alice invited you to listen to Never Gonna Give You Up https://youtu.be/dQw4w9WgXcQ?si=abc123',
        'dQw4w9WgXcQ',
      ],
      [
        'Check out this video on YouTube!\nhttps://www.youtube.com/watch?v=aqz-KE-bpKQ&feature=shared',
        'aqz-KE-bpKQ',
      ],
      [
        'Listen to this song on YouTube Music\nhttps://music.youtube.com/watch?v=M7lc1UVf-VE&si=xyz',
        'M7lc1UVf-VE',
      ],
      [
        'Watch this short: https://youtube.com/shorts/dQw4w9WgXcQ?feature=share!',
        'dQw4w9WgXcQ',
      ],
      [
        'Live stream right now (https://m.youtube.com/live/aqz-KE-bpKQ).',
        'aqz-KE-bpKQ',
      ],
      [
        '[Big Buck Bunny](https://www.youtube.com/watch?v=aqz-KE-bpKQ)',
        'aqz-KE-bpKQ',
      ],
      [
        'Check out <https://youtu.be/dQw4w9WgXcQ> right now',
        'dQw4w9WgXcQ',
      ],
      [
        'Quoted link \u201chttps://youtu.be/aqz-KE-bpKQ\u201d from phone',
        'aqz-KE-bpKQ',
      ],
      [
        // Single-line <input> paste strips newlines without adding whitespace.
        'Alice invited you to listen to Big Buck Bunnyhttps://youtu.be/aqz-KE-bpKQ?si=999',
        'aqz-KE-bpKQ',
      ],
      [
        // CJK text glued directly before and after the URL with no spaces.
        '小明邀请你一起听《歌名》https://youtu.be/dQw4w9WgXcQ快来看看！',
        'dQw4w9WgXcQ',
      ],
      [
        // Emoji glued directly to URL.
        'Banger track 🔥https://youtu.be/aqz-KE-bpKQ🎵🔥',
        'aqz-KE-bpKQ',
      ],
      [
        // Arabic RTL text with invisible bidi marks & zero-width spaces around the link.
        'استمع إلى هذا المقطع \u200f\u200bhttps://youtu.be/dQw4w9WgXcQ\u200e\ufeff',
        'dQw4w9WgXcQ',
      ],
      [
        // Bare domain without scheme inside prose.
        'hey queue youtu.be/aqz-KE-bpKQ next please!',
        'aqz-KE-bpKQ',
      ],
      [
        'try music.youtube.com/watch?v=dQw4w9WgXcQ.',
        'dQw4w9WgXcQ',
      ],
      [
        // Uppercase scheme & host must preserve video ID case.
        'WATCH THIS HTTPS://YOUTU.BE/dQw4w9WgXcQ',
        'dQw4w9WgXcQ',
      ],
    ];

    for (const [input, expectedId] of cases) {
      const parsed = parseMediaUrl(input);
      expect(parsed).toMatchObject({
        provider: 'youtube',
        playlist: false,
        sourceId: expectedId,
      });
    }
  });

  test('extracts SoundCloud tracks, sets, and short links from phone share text', () => {
    const scShort = parseMediaUrl(
      'Listen to Flickermood by Forss on #SoundCloud\nhttps://on.soundcloud.com/AbCdEf1234',
    );
    expect(scShort).toMatchObject({
      provider: 'soundcloud',
      short: true,
      pageUrl: 'https://on.soundcloud.com/AbCdEf1234',
    });

    // HTML <input> newline stripping glues #SoundCloud directly onto https://.
    const gluedShort = parseMediaUrl(
      'Listen to Flickermood by Forss on #SoundCloudhttps://on.soundcloud.com/AbCdEf1234',
    );
    expect(gluedShort).toMatchObject({
      provider: 'soundcloud',
      short: true,
      pageUrl: 'https://on.soundcloud.com/AbCdEf1234',
    });

    const frShare = parseMediaUrl(
      'Écouter Flickermood par Forss sur #SoundCloud\nhttps://soundcloud.com/forss/flickermood?si=abc&utm_source=clipboard',
    );
    expect(frShare).toMatchObject({
      provider: 'soundcloud',
      short: false,
      playlist: false,
      pageUrl: 'https://soundcloud.com/forss/flickermood',
    });

    const setShare = parseMediaUrl(
      'Bob invited you to listen to Soulhack Sessions on #SoundCloud (https://m.soundcloud.com/forss/sets/soulhack)!',
    );
    expect(setShare).toMatchObject({
      provider: 'soundcloud',
      short: false,
      playlist: true,
      pageUrl: 'https://soundcloud.com/forss/sets/soulhack',
    });

    const bareSc = parseMediaUrl('check out soundcloud.com/forss/flickermood.');
    expect(bareSc).toMatchObject({
      provider: 'soundcloud',
      pageUrl: 'https://soundcloud.com/forss/flickermood',
    });

    // Direct URL with stray trailing punctuation still cleans cleanly.
    const trailingDot = parseMediaUrl('https://soundcloud.com/forss/flickermood.');
    expect(trailingDot).toMatchObject({
      provider: 'soundcloud',
      pageUrl: 'https://soundcloud.com/forss/flickermood',
    });

    const shortWithHash = parseMediaUrl('https://on.soundcloud.com/AbCdEf1234#SoundCloud');
    expect(shortWithHash).toMatchObject({
      provider: 'soundcloud',
      short: true,
      pageUrl: 'https://on.soundcloud.com/AbCdEf1234',
    });
  });

  test('extracts YouTube playlists from noisy share messages', () => {
    const parsed = parseMediaUrl(
      'Alice invited you to listen to Synthwave Night Drive https://www.youtube.com/playlist?list=PLjukeboxtest01&si=abc!',
    );
    expect(parsed).toMatchObject({
      provider: 'youtube',
      playlist: true,
      playlistId: 'PLjukeboxtest01',
    });

    const watchStaticPl = parseMediaUrl(
      'Here is the album: https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=OLAK5uy_abcdefghijkl)',
    );
    expect(watchStaticPl).toMatchObject({
      provider: 'youtube',
      playlist: true,
      playlistId: 'OLAK5uy_abcdefghijkl',
    });
  });

  test('unwraps Messenger, Instagram, Google, and YouTube attribution redirector URLs', () => {
    const messenger = parseMediaUrl(
      'Look https://l.messenger.com/l.php?u=https%3A%2F%2Fyoutu.be%2Faqz-KE-bpKQ%3Fsi%3D123&h=AT0xyz',
    );
    expect(messenger).toMatchObject({
      provider: 'youtube',
      sourceId: 'aqz-KE-bpKQ',
    });
    expect(
      extractMediaUrl(
        'Look https://l.messenger.com/l.php?u=https%3A%2F%2Fyoutu.be%2Faqz-KE-bpKQ&h=AT0xyz',
      ),
    ).toBe('https://youtu.be/aqz-KE-bpKQ');

    const instagram = parseMediaUrl(
      'https://l.instagram.com/?u=https%3A%2F%2Fsoundcloud.com%2Fforss%2Fflickermood&e=AT1',
    );
    expect(instagram).toMatchObject({
      provider: 'soundcloud',
      pageUrl: 'https://soundcloud.com/forss/flickermood',
    });

    const google = parseMediaUrl(
      'https://www.google.com/url?q=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ&sa=U',
    );
    expect(google).toMatchObject({
      provider: 'youtube',
      sourceId: 'dQw4w9WgXcQ',
    });

    const ytAttr = parseMediaUrl(
      'Shared video https://www.youtube.com/attribution_link?a=abc&u=%2Fwatch%3Fv%3DdQw4w9WgXcQ%26feature%3Dshare',
    );
    expect(ytAttr).toMatchObject({
      provider: 'youtube',
      sourceId: 'dQw4w9WgXcQ',
    });
    expect(parseVideoUrl('https://www.youtube.com/attribution_link?u=%2Fwatch%3Fv%3DdQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(
      parsePlaylistUrl('https://www.youtube.com/attribution_link?u=%2Fplaylist%3Flist%3DPL1234567890abcdef'),
    ).toBe('PL1234567890abcdef');

    // Non-allowlisted hosts are not unwrapped.
    expect(unwrapRedirectUrl('https://evil.example/redirect?u=https%3A%2F%2Fyoutu.be%2FdQw4w9WgXcQ')).toBeNull();
  });

  test('skips unrelated or unsupported URLs to find the first valid media link', () => {
    const withWrapperUrl = parseMediaUrl(
      'Sent via https://example.com/app and artist profile https://soundcloud.com/forss/likes \u2014 listen to https://soundcloud.com/forss/flickermood',
    );
    expect(withWrapperUrl).toMatchObject({
      provider: 'soundcloud',
      pageUrl: 'https://soundcloud.com/forss/flickermood',
    });

    // Glued two-line URL paste in a single-line <input>.
    const gluedTwoUrls = parseMediaUrl(
      'https://example.com/invitehttps://youtu.be/aqz-KE-bpKQ',
    );
    expect(gluedTwoUrls).toMatchObject({
      provider: 'youtube',
      sourceId: 'aqz-KE-bpKQ',
    });
  });

  test('accepts bare 11-char YouTube IDs only as direct input, never inside prose', () => {
    expect(parseMediaUrl('aqz-KE-bpKQ')).toMatchObject({
      provider: 'youtube',
      sourceId: 'aqz-KE-bpKQ',
    });
    expect(parseMediaUrl('  \u200bdQw4w9WgXcQ\u200e  ')).toMatchObject({
      provider: 'youtube',
      sourceId: 'dQw4w9WgXcQ',
    });
    // "information" is 11 ASCII letters, must NOT be mistaken for a video ID in prose.
    expect(parseMediaUrl('Check out information today')).toBeNull();
    expect(parseMediaUrl('Alice invited you to listen to cool songs')).toBeNull();
  });

  test('rejects spoofed hosts, empty short links, SoundCloud profile tabs, and invalid URLs', () => {
    expect(parseMediaUrl('https://notyoutube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseMediaUrl('https://evil.example/youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseMediaUrl('ftp://youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseMediaUrl('email me at user@youtu.be/dQw4w9WgXcQ')).toBeNull();
    expect(parseMediaUrl('https://on.soundcloud.com/')).toBeNull();
    expect(parseMediaUrl('https://snd.sc/')).toBeNull();
    expect(parseSoundCloudCandidate('https://on.soundcloud.com')).toBeNull();
    expect(parseMediaUrl('https://soundcloud.com/forss/tracks')).toBeNull();
    expect(parseMediaUrl('https://soundcloud.com/forss/likes')).toBeNull();
    expect(parseMediaUrl('https://soundcloud.com/forss/reposts')).toBeNull();
    expect(parseMediaUrl('https://soundcloud.com/forss/followers')).toBeNull();
    expect(parseMediaUrl('https://www.youtube.com/playlist?list=bad!id')).toBeNull();
    expect(parseMediaUrl('')).toBeNull();
    expect(parseMediaUrl(null as unknown as string)).toBeNull();
  });

  test('cleanPastedText, trimUrlPunctuation, and extractCandidateUrls handle edge inputs', () => {
    expect(cleanPastedText('\ufeff\u200ehello\u00a0world\u200b')).toBe('hello world');
    expect(trimUrlPunctuation('https://youtu.be/aqz-KE-bpKQ).!')).toBe('https://youtu.be/aqz-KE-bpKQ');
    expect(extractCandidateUrls('   ')).toEqual([]);
    expect(parseMediaFromText('   ')).toBeNull();
  });
});

describe('SoundCloud short link fast canonical resolution', () => {
  test('returns canonical page immediately on 302 without fetching the full HTML page', async () => {
    const requested: string[] = [];
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url === 'https://on.soundcloud.com/fast302') {
        return new Response('', {
          status: 302,
          headers: { location: 'https://soundcloud.com/forss/flickermood?si=abc' },
        });
      }
      // Simulate datacenter WAF blocking full HTML page requests.
      return new Response('Forbidden', { status: 403 });
    }) as typeof fetch;

    const candidate = parseSoundCloudCandidate('https://on.soundcloud.com/fast302');
    const resolved = await resolveSoundCloudPage(candidate, { fetchImpl });
    expect(resolved).toEqual({
      provider: 'soundcloud',
      pageUrl: 'https://soundcloud.com/forss/flickermood',
      playlist: false,
      short: false,
    });
    expect(requested).toEqual(['https://on.soundcloud.com/fast302']);
  });
});

describe('smart room code extraction for landing page invites', () => {
  test('extracts room codes from invite URLs and phone share messages', () => {
    expect(extractRoomCode('https://box.juke.fr/r/ABC234')).toBe('ABC234');
    expect(extractRoomCode('https://box.juke.fr/fr/r/abc234/?ref=share')).toBe('ABC234');
    expect(
      extractRoomCode(
        'Alice invited you to listen together on Jukebox!\nhttps://box.juke.fr/r/Q7M9KP',
      ),
    ).toBe('Q7M9KP');
    expect(
      extractRoomCode(
        'Alice invited you to join her roomhttps://box.juke.fr/ar/r/HK23MN! 🎵',
      ),
    ).toBe('HK23MN');
    expect(extractRoomCode('Come join (box.juke.fr/r/W8X4YZ).')).toBe('W8X4YZ');
    expect(extractRoomCode('https://box.juke.fr/?code=ABC234')).toBe('ABC234');
    expect(extractRoomCode('Join my room! Code: ABC234')).toBe('ABC234');
    expect(extractRoomCode('Room code: HK-23MN')).toBe('HK23MN');
    expect(extractRoomCode('Hey join room Q7M9KP right now')).toBe('Q7M9KP');
    expect(extractRoomCode('Come listen with me! Use Q7M9KP')).toBe('Q7M9KP');
  });

  test('supports direct typing while rejecting unrelated prose and ALL-CAPS words', () => {
    expect(extractRoomCode('abc', { allowPartial: true })).toBe('ABC');
    expect(extractRoomCode('abc-234', { allowPartial: true })).toBe('ABC234');
    expect(extractRoomCode('abc 234', { allowPartial: false })).toBe('ABC234');
    expect(extractRoomCode('abc', { allowPartial: false })).toBe('');
    expect(extractRoomCode('Alice invited you to listen to cool songs')).toBe('');
    expect(extractRoomCode('LISTEN PLEASE')).toBe('');
    expect(extractRoomCode('Hey join room listen')).toBe('');
  });

  test('handles WhatsApp/Discord/Telegram markdown wrappers, HTML &amp;, and expanded redirectors', () => {
    // Bold, italic, strikethrough wrappers around YouTube and SoundCloud links.
    expect(extractMediaUrl('Alice invited you to listen *https://youtu.be/dQw4w9WgXcQ*')).toBe(
      'https://youtu.be/dQw4w9WgXcQ',
    );
    expect(extractMediaUrl('Check this out _https://youtu.be/dQw4w9WgXcQ_')).toBe(
      'https://youtu.be/dQw4w9WgXcQ',
    );
    expect(extractMediaUrl('Old link ~https://youtu.be/dQw4w9WgXcQ~')).toBe(
      'https://youtu.be/dQw4w9WgXcQ',
    );
    expect(extractMediaUrl('Listen *https://on.soundcloud.com/AbCdEf1234*')).toBe(
      'https://on.soundcloud.com/AbCdEf1234',
    );
    // Legitimate 11-char YouTube ID ending with underscore must NOT be damaged.
    expect(parseMediaUrl('Check https://youtu.be/1234567890_ now')).toMatchObject({
      provider: 'youtube',
      sourceId: '1234567890_',
    });
    expect(parseMediaUrl('Check _https://youtu.be/1234567890__ now')).toMatchObject({
      provider: 'youtube',
      sourceId: '1234567890_',
    });

    // HTML-entity encoded ampersands in watch and playlist links.
    expect(parseMediaUrl('https://www.youtube.com/watch?si=abc&amp;v=dQw4w9WgXcQ')).toMatchObject({
      provider: 'youtube',
      playlist: false,
      sourceId: 'dQw4w9WgXcQ',
    });
    expect(
      parseMediaUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&amp;list=PLjukeboxtest01'),
    ).toMatchObject({
      provider: 'youtube',
      playlist: true,
      playlistId: 'PLjukeboxtest01',
    });

    // attribution_link extracts the clean unwrapped target URL instead of the redirector blob.
    expect(
      extractMediaUrl(
        'Shared video https://www.youtube.com/attribution_link?a=abc&u=%2Fwatch%3Fv%3DdQw4w9WgXcQ',
      ),
    ).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    // Regional Google, YouTube Music attribution, Outlook SafeLinks, Reddit outbound, bare www.youtu.be.
    expect(
      parseMediaUrl('https://www.google.fr/url?q=https%3A%2F%2Fyoutu.be%2FdQw4w9WgXcQ'),
    ).toMatchObject({ provider: 'youtube', sourceId: 'dQw4w9WgXcQ' });
    expect(
      parseMediaUrl('https://music.youtube.com/attribution_link?u=%2Fwatch%3Fv%3DdQw4w9WgXcQ'),
    ).toMatchObject({ provider: 'youtube', sourceId: 'dQw4w9WgXcQ' });
    expect(
      parseMediaUrl(
        'https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fyoutu.be%2FdQw4w9WgXcQ&data=05',
      ),
    ).toMatchObject({ provider: 'youtube', sourceId: 'dQw4w9WgXcQ' });
    expect(
      parseMediaUrl('https://out.reddit.com/?url=https%3A%2F%2Fsoundcloud.com%2Fforss%2Fflickermood'),
    ).toMatchObject({ provider: 'soundcloud', pageUrl: 'https://soundcloud.com/forss/flickermood' });
    expect(parseMediaUrl('listen to www.youtu.be/dQw4w9WgXcQ')).toMatchObject({
      provider: 'youtube',
      sourceId: 'dQw4w9WgXcQ',
    });

    // Reject SoundCloud set garbage subpaths and /playlists profile tab, allow /sets/<slug>/s-TOKEN.
    expect(parseMediaUrl('https://soundcloud.com/forss/sets/soulhack/likes/garbage')).toBeNull();
    expect(parseMediaUrl('https://soundcloud.com/forss/playlists')).toBeNull();
    expect(parseMediaUrl('https://soundcloud.com/forss/sets/soulhack/s-AbC123')).toMatchObject({
      provider: 'soundcloud',
      playlist: true,
      pageUrl: 'https://soundcloud.com/forss/sets/soulhack/s-AbC123',
    });
  });

  test('extracts rich clipboard HTML/uri-list links and rejects Reddit / false-boundary room codes', () => {
    const fakeClipboard = (map: Record<string, string>) => ({
      getData: (type: string) => map[type] ?? '',
    });

    expect(extractUrlsFromHtml('<a href="https://youtu.be/aqz-KE-bpKQ?si=1&amp;t=5">Watch</a>')).toEqual([
      'https://youtu.be/aqz-KE-bpKQ?si=1&t=5',
    ]);
    expect(
      extractMediaUrlFromClipboard(
        fakeClipboard({
          'text/plain': 'Big Buck Bunny',
          'text/html': '<a href="https://youtu.be/aqz-KE-bpKQ">Big Buck Bunny</a>',
        }),
      ),
    ).toBe('https://youtu.be/aqz-KE-bpKQ');
    expect(
      extractMediaUrlFromClipboard(
        fakeClipboard({
          'text/plain': '',
          'text/uri-list': '# comment\nhttps://soundcloud.com/forss/flickermood',
        }),
      ),
    ).toBe('https://soundcloud.com/forss/flickermood');
    expect(
      extractRoomCodeFromClipboard(
        fakeClipboard({
          'text/plain': 'Join my room',
          'text/html': '<a href="https://box.juke.fr/fr/r/HK23MN">Join</a>',
        }),
      ),
    ).toBe('HK23MN');

    // Reddit /r/ URLs never false-match and never shadow a real invite URL in the same message.
    expect(extractRoomCode('https://www.reddit.com/r/python')).toBe('');
    expect(extractRoomCode('See https://reddit.com/r/jazz then join https://box.juke.fr/r/ABC234')).toBe('ABC234');

    // Messenger-wrapped room invite URLs unwrap cleanly.
    expect(
      extractRoomCode(
        'Alice invited you: https://l.messenger.com/l.php?u=https%3A%2F%2Fbox.juke.fr%2Fr%2FABC234&h=AT0',
      ),
    ).toBe('ABC234');

    // Multilingual labels, fullwidth colons, and quoted/punctuated all-letter room codes.
    expect(extractRoomCode('¡Únete! Código: HKMNPR')).toBe('HKMNPR');
    expect(extractRoomCode('Komm rein! Raum: HKMNPR')).toBe('HKMNPR');
    expect(extractRoomCode('Заходи! Код: HKMNPR')).toBe('HKMNPR');
    expect(extractRoomCode('快用房间码：HKMNPR')).toBe('HKMNPR');
    expect(extractRoomCode('انضم إلى الغرفة! الرمز: HKMNPR')).toBe('HKMNPR');
    expect(extractRoomCode('"HKMNPR"')).toBe('HKMNPR');
    expect(extractRoomCode('HKMNPR.')).toBe('HKMNPR');

    // Word boundary prevents false matches on substrings like "bedroom:" or "barcode:".
    expect(extractRoomCode('Meet me in the bedroom: HKMNPR')).toBe('');
    expect(extractRoomCode('Scan barcode: 123456')).toBe('');
  });
});

describe('room add/search input classification', () => {
  test('classifies empty input, supported media links, bare IDs, unsupported URLs, and search queries', () => {
    expect(classifyAddInput('')).toEqual({ kind: 'empty' });
    expect(classifyAddInput('   \u200b  ')).toEqual({ kind: 'empty' });
    expect(classifyAddInput(null as unknown as string)).toEqual({ kind: 'empty' });

    // Supported YouTube/SoundCloud URLs and playlists.
    expect(classifyAddInput('https://www.youtube.com/watch?v=aqz-KE-bpKQ')).toMatchObject({
      kind: 'url',
      url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      candidate: { provider: 'youtube', sourceId: 'aqz-KE-bpKQ', playlist: false },
    });
    expect(classifyAddInput('https://www.youtube.com/playlist?list=PLjukeboxtest01')).toMatchObject({
      kind: 'url',
      candidate: { provider: 'youtube', playlistId: 'PLjukeboxtest01', playlist: true },
    });
    expect(classifyAddInput('https://soundcloud.com/forss/flickermood')).toMatchObject({
      kind: 'url',
      candidate: { provider: 'soundcloud', playlist: false },
    });
    expect(
      classifyAddInput('Alice invited you to listen https://youtu.be/dQw4w9WgXcQ?si=abc'),
    ).toMatchObject({
      kind: 'url',
      url: 'https://youtu.be/dQw4w9WgXcQ?si=abc',
      candidate: { provider: 'youtube', sourceId: 'dQw4w9WgXcQ' },
    });

    // Real bare 11-char YouTube IDs stay URLs, while plain 11-letter words become search queries.
    expect(classifyAddInput('aqz-KE-bpKQ')).toMatchObject({
      kind: 'url',
      url: 'aqz-KE-bpKQ',
      candidate: { provider: 'youtube', sourceId: 'aqz-KE-bpKQ' },
    });
    expect(classifyAddInput('dQw4w9WgXcQ')).toMatchObject({
      kind: 'url',
      url: 'dQw4w9WgXcQ',
      candidate: { provider: 'youtube', sourceId: 'dQw4w9WgXcQ' },
    });
    expect(classifyAddInput('soundgarden')).toEqual({ kind: 'search', query: 'soundgarden' });
    expect(classifyAddInput('Soundgarden')).toEqual({ kind: 'search', query: 'Soundgarden' });
    expect(classifyAddInput('INTERSTELLA')).toEqual({ kind: 'search', query: 'INTERSTELLA' });
    expect(classifyAddInput('tame-impala')).toEqual({ kind: 'search', query: 'tame-impala' });
    expect(classifyAddInput('Linkin-Park')).toEqual({ kind: 'search', query: 'Linkin-Park' });
    expect(classifyAddInput('lo-fi-beats')).toEqual({ kind: 'search', query: 'lo-fi-beats' });
    expect(classifyAddInput('12345678901')).toEqual({ kind: 'search', query: '12345678901' });

    // Unsupported URLs (direct or embedded in share text) are rejected rather than searched literally.
    expect(classifyAddInput('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT')).toMatchObject({
      kind: 'unsupported-url',
    });
    expect(classifyAddInput('Listen on Spotify https://open.spotify.com/track/12345')).toMatchObject({
      kind: 'unsupported-url',
    });
    expect(classifyAddInput('https://soundcloud.com/forss/likes')).toMatchObject({
      kind: 'unsupported-url',
    });
    expect(classifyAddInput('youtube.com/@daftpunk')).toMatchObject({
      kind: 'unsupported-url',
    });
    expect(classifyAddInput('www.vimeo.com/123456')).toMatchObject({
      kind: 'unsupported-url',
    });
    expect(classifyAddInput('spotify.com/track/abc')).toMatchObject({
      kind: 'unsupported-url',
    });
    expect(classifyAddInput('ftp://youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({
      kind: 'unsupported-url',
    });

    // Normal, punctuation-bearing, and multilingual song/artist queries classify as YouTube searches.
    expect(classifyAddInput('  daft punk   around the world ')).toEqual({
      kind: 'search',
      query: 'daft punk around the world',
    });
    expect(classifyAddInput('Mr. Brightside')).toEqual({ kind: 'search', query: 'Mr. Brightside' });
    expect(classifyAddInput('AC/DC')).toEqual({ kind: 'search', query: 'AC/DC' });
    expect(classifyAddInput('lofi 24/7')).toEqual({ kind: 'search', query: 'lofi 24/7' });
    expect(classifyAddInput('周杰伦 晴天')).toEqual({ kind: 'search', query: '周杰伦 晴天' });
    expect(classifyAddInput('a'.repeat(200))).toEqual({
      kind: 'search',
      query: 'a'.repeat(120),
    });
  });
});
