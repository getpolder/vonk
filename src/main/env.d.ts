declare module '*?raw' {
  const content: string
  export default content
}

/** electron-vite: geeft het pad naar het bestand op schijf (ook in de verpakte app). */
declare module '*?asset' {
  const path: string
  export default path
}
