import { SitesController } from './sites.controller';
import { Module } from '@nestjs/common';
import { ClinicsController } from './clinics.controller';
import { MembershipsController } from './memberships.controller';

@Module({ controllers: [SitesController, ClinicsController, MembershipsController] })
export class TenancyModule {}
