import { DynamicModule, Global, Module } from '@nestjs/common';
import { DOCUMENT_VAULT, DocumentVault } from './document-vault.port';

@Global()
@Module({})
export class DocumentVaultModule {
  static forVault(v: DocumentVault): DynamicModule {
    return { module: DocumentVaultModule, providers: [{ provide: DOCUMENT_VAULT, useValue: v }], exports: [DOCUMENT_VAULT] };
  }
}
