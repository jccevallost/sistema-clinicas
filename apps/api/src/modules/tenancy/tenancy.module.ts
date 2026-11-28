import { Module } from '@nestjs/common';
import { ClinicsController } from './clinics.controller';
import { MembershipsController } from './memberships.controller';

@Module({ controllers: [ClinicsController, MembershipsController] })
export class TenancyModule {}
