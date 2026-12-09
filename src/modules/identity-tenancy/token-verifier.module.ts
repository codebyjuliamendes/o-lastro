import { DynamicModule, Global, Module } from '@nestjs/common';
import { TOKEN_VERIFIER, TokenVerifier } from './token-verifier.port';

@Global()
@Module({})
export class TokenVerifierModule {
  static forVerifier(v: TokenVerifier): DynamicModule {
    return { module: TokenVerifierModule, providers: [{ provide: TOKEN_VERIFIER, useValue: v }], exports: [TOKEN_VERIFIER] };
  }
}
