import { Module } from '@nestjs/common';
import { AccessPolicyService } from './access-policy.service.js';
import { RolesController } from './roles.controller.js';
import { RolesService } from './roles.service.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

/** Users, roles and permissions (ACC-5 to ACC-11). */
@Module({
  controllers: [UsersController, RolesController],
  providers: [UsersService, RolesService, AccessPolicyService],
  exports: [AccessPolicyService],
})
export class AccessModule {}
