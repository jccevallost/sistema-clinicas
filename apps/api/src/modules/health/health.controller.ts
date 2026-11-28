import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../common/database/prisma.service';
import { Public } from '../identity/decorators';

@ApiTags('salud')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  @ApiOkResponse({ description: 'La API y la base de datos responden.' })
  async check() {
    try {
      await this.prisma.client.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({
        code: 'DB_UNAVAILABLE',
        message: 'La base de datos no responde.',
      });
    }
    return { status: 'ok', time: new Date().toISOString() };
  }
}
