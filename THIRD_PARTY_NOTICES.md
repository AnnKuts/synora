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

## CommonMark and GitHub Flavored Markdown specifications

The inline parser (`src/markdown/inline-parser.ts`) implements the link and emphasis algorithm described
in the appendix «An algorithm for parsing nested emphasis and links» of the
[CommonMark Spec 0.31.2](https://spec.commonmark.org/0.31.2/) by John MacFarlane. The tests read the
specification examples from the `commonmark-spec` package and include a few examples of the
[GitHub Flavored Markdown Spec 0.29-gfm](https://github.github.com/gfm/) (tables, strikethrough, task list
items) as test data. Both specifications are licensed under CC BY-SA 4.0; neither is shipped in the
published package or the desktop app.

## Unicode Character Database

`data/ucd/18.0.0/` holds files of the Unicode Character Database 18.0.0 under the Unicode License v3; the
license text is in `data/ucd/license.txt`.

## Fonts

IBM Plex Sans and IBM Plex Mono are bundled with the desktop viewer under the SIL Open Font License 1.1;
the license texts ship next to the fonts.
