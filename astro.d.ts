declare module '*.pdf?pages' {
  const pages: import('astro').ImageMetadata[];
  export default pages;
}
