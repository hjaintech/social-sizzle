declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  const factory: (options?: { onRuntimeInitialized?: () => void; onAbort?: (why: unknown) => void }) => unknown
  export default factory
}
