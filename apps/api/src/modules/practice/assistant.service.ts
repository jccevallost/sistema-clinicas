import { Inject, Injectable } from '@nestjs/common';
import { ClinicConfig } from '../../common/config/clinic-config';
import { AppError } from '../../common/http/app-error';
export type OperationalSummary = {
  citasHoy: number;
  porConfirmar: number;
  controlesPendientes: number;
  controlesVencidos: number;
};
@Injectable()
export class AssistantService {
  constructor(
    @Inject(ClinicConfig) private readonly config: Pick<ClinicConfig, 'get' | 'getOrThrow'>,
  ) {}
  status() {
    return {
      ready:
        this.config.get('LLM_PROVIDER') === 'anthropic' &&
        !!this.config.get('ANTHROPIC_API_KEY') &&
        !!this.config.get('ANTHROPIC_MODEL'),
      provider: this.config.get('LLM_PROVIDER') ?? 'disabled',
    };
  }
  summarize(summary: OperationalSummary) {
    return this.generate(
      summary,
      'Resume en español los contadores operativos de recepción en menos de 120 palabras. Menciona solo acciones administrativas respaldadas por los indicadores.',
    );
  }
  explainReport(figures: object) {
    return this.generate(
      figures,
      'Explica brevemente las tendencias numéricas en español. Los importes son centavos de USD. Conserva los totales. Si faltan registros, dilo. No inventes causas, personas, cobros ni diagnósticos.',
    );
  }
  private async generate(summary: object, system: string) {
    if (!this.status().ready)
      throw new AppError(
        503,
        'AI_NOT_CONFIGURED',
        'La IA generativa requiere configurar proveedor, modelo y credenciales. Los controles automáticos siguen funcionando.',
      );
    let response: Response;
    try {
      response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.getOrThrow<string>('ANTHROPIC_API_KEY')}`,
          'anthropic-version': '2026-10-21',
        },
        body: JSON.stringify({
          model: this.config.getOrThrow<string>('ANTHROPIC_MODEL'),
          max_tokens: 450,
          system,
          messages: [{ role: 'user', content: JSON.stringify(summary) }],
        }),
      });
    } catch {
      throw new AppError(
        503,
        'AI_UNAVAILABLE',
        'No se pudo contactar al asistente. Los pendientes siguen disponibles.',
      );
    }
    if (!response.ok)
      throw new AppError(
        503,
        'AI_PROVIDER_ERROR',
        'El proveedor no pudo generar el resumen. Revise su configuración.',
      );
    const body = (await response.json()) as {
      content?: { type: string; text?: string }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = body.content
      ?.filter((b) => b.type === 'text')
      .map((b) => b.text ?? '')
      .join('\n')
      .trim()
      .slice(0, 6000);
    if (!text) throw new AppError(503, 'AI_EMPTY', 'El asistente no devolvió un resumen.');
    return {
      text,
      model: this.config.getOrThrow<string>('ANTHROPIC_MODEL'),
      inputTokens: Math.max(0, Math.floor(body.usage?.input_tokens ?? 0)),
      outputTokens: Math.max(0, Math.floor(body.usage?.output_tokens ?? 0)),
    };
  }
}
