import { Global, Module } from '@nestjs/common';
import { AuthGuard } from './auth.guard.js';
import { MeController } from './me.controller.js';
import { MeService } from './me.service.js';
import { OidcService } from './oidc.service.js';
import { SignInController } from './sign-in.controller.js';
import { SignInService } from './sign-in.service.js';

@Global()
@Module({
  controllers: [SignInController, MeController],
  providers: [OidcService, SignInService, MeService, AuthGuard],
  exports: [OidcService, AuthGuard],
})
export class AuthModule {}
