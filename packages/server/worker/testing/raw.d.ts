// Import « ?raw » de Vite (tests seulement) : le contenu d'un fichier, sous forme de chaîne.
declare module '*?raw' {
  const content: string;
  export default content;
}
