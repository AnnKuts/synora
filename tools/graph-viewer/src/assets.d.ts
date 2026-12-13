declare module '*.svg' {
  const url: string;
  export default url;
}

declare module 'markdown-it-mark' {
  import type MarkdownIt from 'markdown-it';

  const plugin: (md: MarkdownIt) => void;
  export default plugin;
}
