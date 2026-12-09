// Arquivos SINTÉTICOS com assinatura real (magic bytes) para os testes de upload. Nunca conteúdo real.
export const fakePdf = (text: string): Buffer => Buffer.from(`%PDF-1.7\n${text}`, 'utf8');
