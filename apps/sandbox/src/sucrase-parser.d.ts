// Sucrase publishes its parser declarations separately from the JS subpaths.
declare module 'sucrase/dist/parser/index.js' {
  export const parse: typeof import('sucrase/dist/types/parser/index.js').parse
}
declare module 'sucrase/dist/parser/tokenizer/types.js' {
  export const TokenType: typeof import('sucrase/dist/types/parser/tokenizer/types.js').TokenType
}
