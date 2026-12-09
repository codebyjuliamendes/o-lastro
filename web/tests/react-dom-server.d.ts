// @types/react-dom não está instalado (sem rede/nova dependência): declaração mínima só do que os testes usam (PEND-V-100).
declare module 'react-dom/server' {
  export function renderToStaticMarkup(node: import('react').ReactNode): string;
}
