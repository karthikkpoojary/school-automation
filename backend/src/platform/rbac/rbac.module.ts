import { Global, Module } from '@nestjs/common';
import { AbacPolicyService } from './abac.service';
import { RbacGuard } from './rbac.guard';

@Global()
@Module({
  providers: [AbacPolicyService, RbacGuard],
  exports: [AbacPolicyService, RbacGuard],
})
export class RbacModule {}
