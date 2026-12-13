# Third-party notices

## commonmark.js

The block parser (`src/markdown/block-parser.ts`, `src/markdown/line-cursor.ts`) adapts the block-parsing
algorithm of commonmark.js 0.31.2. commonmark.js 0.31.2 is also used, unchanged, as the reference parser in
the differential tests.

```text
Copyright (c) 2014, John MacFarlane

All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.

    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials provided
      with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Unicode Character Database

`data/ucd/18.0.0/` holds files of the Unicode Character Database 18.0.0 under the Unicode License v3; the
license text is in `data/ucd/license.txt`.

## markdown-it and markdown-it-mark (desktop viewer only)

The desktop viewer bundles markdown-it and markdown-it-mark to render inline emphasis, strikethrough,
highlight and tables in the note preview. They are not used by the engine or its Markdown parser.
Copyright (c) 2014 Vitaly Puzrin, Alex Kocharin; MIT License,
https://github.com/markdown-it/markdown-it/blob/master/LICENSE.

## Fonts

IBM Plex Sans and IBM Plex Mono are bundled with the desktop viewer under the SIL Open Font License 1.1;
the license texts ship next to the fonts.
