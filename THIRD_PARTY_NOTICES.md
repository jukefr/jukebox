# Third-party notices

Last updated 28 November 2026.

## Katebox listening-room source

Jukebox's room service and browser player are adapted from Katebox at commit
`dc12a3f49e8b60dd3498591c419a1e9952a3e152` (`jukefr/katebox`).

The rights holder has confirmed in writing that Katebox is first-party code and that reuse and
adaptation for Jukebox are authorised, including publication on an ad-supported site. The QR Studio
pageview gate recorded in earlier Jukebox plans is waived for this project. Jukebox search demand
remains unverified.

The port covers the listening room only: the room server, queue rules, presence, playback anchors,
Socket.IO events, invite QR codes and the YouTube and SoundCloud browser players. Katebox's arcade,
beatmap analyser, model weights and server-side media downloads are not part of Jukebox.

## Tier B note

Jukebox is Tier B because room state must be shared between clients. The server stores the queue,
presence and playback anchor. Playback itself runs in each browser through the providers' official
players. No media is downloaded, cached or re-streamed by the Jukebox server.

## Vendored libraries

Two browser assets are copied into `public/vendor/`:

- `qrcode.mjs` and `qrcode.LICENSE`: qrcode-generator 2.0.4 by Kazuhiko Arase.
- `sortable.min.js` and `sortablejs.LICENSE`: SortableJS 1.15.7.

Both are MIT licensed. The notices below are retained with the assets.

### qrcode-generator

qrcode-generator 2.0.4
Copyright (c) 2009 Kazuhiko Arase
https://github.com/kazuhikoarase/qrcode-generator

MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

### SortableJS

MIT License

Copyright (c) 2019 All contributors to Sortable

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Providers

YouTube playback uses the YouTube IFrame Player API. SoundCloud playback uses the SoundCloud Widget
API. Titles and artwork come from the providers' public oEmbed endpoints. Jukebox does not claim any
rights in the media played through those players.
