import { Button, EmptyState, Notice } from '../../../components';

/** Tela enquanto o estado é lido do backend (modo `VITE_DATA_SOURCE=api`). Visual do kit existente. */
export function Carregando() {
  return (
    <main className="app-conexao" aria-busy="true">
      <EmptyState title="Carregando dados do escritório…" hint="Lendo casos, documentos, fatos, minutas e prazos do servidor." />
    </main>
  );
}

/** Backend fora ou recusou a leitura: diz o que houve e oferece tentar de novo. Nada de dado inventado no lugar. */
export function FalhaConexao({ motivo, onRetry }: { motivo: string; onRetry: () => void }) {
  return (
    <main className="app-conexao">
      <Notice tone="danger" live>
        Não foi possível carregar os dados do servidor: {motivo}.
      </Notice>
      <EmptyState
        title="Servidor indisponível"
        hint="Confira se a API está no ar (localhost:3000) e se o proxy do Vite tem um token válido. Para usar a demonstração local, rode sem VITE_DATA_SOURCE=api."
        action={
          <Button variant="primary" onClick={onRetry}>
            Tentar de novo
          </Button>
        }
      />
    </main>
  );
}
