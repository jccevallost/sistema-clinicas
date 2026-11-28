import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { RequirePermission } from '../identity/decorators';
import { SmileService } from './application/smile-service';
@Controller('integrations')
@ApiBearerAuth()
export class SmileIntegrationsController {
  constructor(private readonly smiles: SmileService) {}
  @Get('smile')
  @RequirePermission('config:clinic')
  usage() {
    return this.smiles.usage();
  }
}
