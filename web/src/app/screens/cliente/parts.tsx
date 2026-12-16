import { StatusBadge } from '../../../components';
import { DEMO_LABEL, PACKAGE_LABEL, PACKAGE_TONE, SIGNER_LABEL, SIGNER_TONE, type PackageState, type SignerState } from './logic';

export function DemoBanner() {
  return (
    <p className="cl-demo app-sub">
      <strong>{DEMO_LABEL}.</strong> Nada é enviado e nenhuma assinatura é real. Só uma pessoa registra cada passo; a IA nunca assina nem envia.
    </p>
  );
}

export const PackageBadge = ({ state }: { state: PackageState }) => <StatusBadge tone={PACKAGE_TONE[state]}>{PACKAGE_LABEL[state]}</StatusBadge>;
export const SignerBadge = ({ state }: { state: SignerState }) => <StatusBadge tone={SIGNER_TONE[state]}>{SIGNER_LABEL[state]}</StatusBadge>;
