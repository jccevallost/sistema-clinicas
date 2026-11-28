import { Body, Controller, Get, Put } from '@nestjs/common';
import { z } from 'zod';
import { ApiZodBody } from '../../common/http/zod';
import { IntegrationRegistry } from '../../common/config/clinic-config';
import { ApiBearerAuth } from '@nestjs/swagger';
import { RequirePermission } from '../identity/decorators';
import { SmileService } from './application/smile-service';
const Changes = z.object({
  version: z.number().int().min(0),
  changes: z.record(z.string(), z.string().max(4096).nullable()),
});
@Controller('integrations')
@ApiBearerAuth()
export class SmileIntegrationsController {
  constructor(
    private readonly smiles: SmileService,
    private registry: IntegrationRegistry,
  ) {}
  @Get() @RequirePermission('config:clinic') list() {
    return this.registry.describe();
  }
  @Put() @RequirePermission('config:clinic') @ApiZodBody(Changes) save(@Body() raw: unknown) {
    const { version, changes } = Changes.parse(raw);
    return this.registry.update(version, changes);
  }
  @Get('smile')
  @RequirePermission('config:clinic')
  usage() {
    return this.smiles.usage();
  }
}
