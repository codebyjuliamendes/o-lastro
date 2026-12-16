import type { RouteDef } from '../router';
import { DocumentViewer } from './documentos/DocumentViewer';
import { ReviewQueue } from './documentos/ReviewQueue';
import './documentos/documentos.css';

/** Rotas da área "documentos". Cada área é dona do próprio arquivo (sem colisão entre quem trabalha em paralelo). */
export const routes: RouteDef[] = [
  {
    path: '/fila',
    title: 'Fila de conferência',
    roles: ['adv', 'apo', 'adm'],
    nav: { group: 'Trabalho', label: 'Fila de conferência', order: 20 },
    render: () => <ReviewQueue />,
  },
  {
    path: '/casos/:caseId/documentos/:docId',
    title: 'Documento',
    roles: ['adv', 'apo', 'adm'],
    render: (p) => <DocumentViewer caseId={p.caseId ?? ''} docId={p.docId ?? ''} />,
  },
];
