import type { ClinicConfig } from '../../common/config/clinic-config';
type ConfigReader = Pick<ClinicConfig, 'get' | 'getOrThrow'>;
import { z } from 'zod';
import { AppError } from '../../common/http/app-error';
import { Spend, type Platform } from './marketing';

type Cost = z.infer<typeof Spend>;
const configKeys: Record<Platform, string[]> = {
  Meta: ['META_AD_ACCOUNT_ID', 'META_ADS_READ_TOKEN'],
  Google: [
    'GOOGLE_ADS_CUSTOMER_ID',
    'GOOGLE_ADS_DEVELOPER_TOKEN',
    'GOOGLE_ADS_REFRESH_TOKEN',
    'GOOGLE_ADS_CLIENT_ID',
    'GOOGLE_ADS_CLIENT_SECRET',
  ],
  TikTok: ['TIKTOK_ADVERTISER_ID', 'TIKTOK_ADS_READ_TOKEN'],
};
export function connectedAds(c: ConfigReader, clinicId: string) {
  return (Object.keys(configKeys) as Platform[]).filter(
    (p) => c.get('CHANNEL_CLINIC_ID') === clinicId && configKeys[p].every((k) => !!c.get(k)),
  );
}
async function request<T>(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('Proveedor no disponible');
  return (await r.json()) as T;
}
function dollarsToCents(v: string) {
  if (!/^\d+(\.\d+)?$/.test(v)) throw new Error('Gasto inválido');
  return Math.round(Number(v) * 100);
}
function currency(value: string) {
  if (value !== 'USD')
    throw new AppError(400, 'ADS_CURRENCY', 'La cuenta publicitaria debe reportar en USD.');
}
export async function readPlatformCosts(
  c: ConfigReader,
  platform: Platform,
  from: string,
  to: string,
): Promise<Cost[]> {
  const get = (k: string) => c.getOrThrow<string>(k),
    rows: Cost[] = [];
  const put = (campaignId: string, name: string, day: string, cents: number) => {
    rows.push(Spend.parse({ platform, campaignId, name, day, cents, currency: 'USD' }));
    if (rows.length > 366)
      throw new AppError(
        400,
        'ADS_RANGE',
        'Reduzca el período a un máximo de 366 totales diarios por campaña en cada sincronización.',
      );
  };
  try {
    if (platform === 'Meta') {
      const after = new Set<string>();
      const params = new URLSearchParams({
        level: 'campaign',
        fields: 'campaign_id,campaign_name,account_currency,date_start,spend',
        time_increment: '1',
        time_range: JSON.stringify({ since: from, until: to }),
        limit: '200',
      });
      const base =
        'https://graph.facebook.com/' +
        get('META_GRAPH_VERSION') +
        '/act_' +
        get('META_AD_ACCOUNT_ID') +
        '/insights?';
      for (;;) {
        const page = await request<{
          data: {
            campaign_id: string;
            campaign_name: string;
            account_currency: string;
            date_start: string;
            spend: string;
          }[];
          paging?: { next?: string; cursors?: { after: string } };
        }>(base + params, { headers: { Authorization: 'Bearer ' + get('META_ADS_READ_TOKEN') } });
        for (const v of page.data) {
          currency(v.account_currency);
          put(v.campaign_id, v.campaign_name, v.date_start, dollarsToCents(v.spend));
        }
        if (!page.paging?.next) break;
        const cursor = page.paging.cursors?.after;
        if (!cursor || after.has(cursor) || after.size > 10)
          throw new Error('Paginación incompleta');
        after.add(cursor);
        params.set('after', cursor);
      }
    } else if (platform === 'Google') {
      const auth = await request<{ access_token: string }>('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
          client_id: get('GOOGLE_ADS_CLIENT_ID'),
          client_secret: get('GOOGLE_ADS_CLIENT_SECRET'),
          refresh_token: get('GOOGLE_ADS_REFRESH_TOKEN'),
          grant_type: 'refresh_token',
        }),
      });
      const query =
        "SELECT customer.currency_code, campaign.id, campaign.name, segments.date, metrics.cost_micros FROM campaign WHERE segments.date BETWEEN '" +
        from +
        "' AND '" +
        to +
        "'";
      const data = await request<
        {
          results?: {
            customer: { currencyCode: string };
            campaign: { id: string; name: string };
            segments: { date: string };
            metrics: { costMicros?: string };
          }[];
        }[]
      >(
        'https://googleads.googleapis.com/' +
          get('GOOGLE_ADS_VERSION') +
          '/customers/' +
          get('GOOGLE_ADS_CUSTOMER_ID') +
          '/googleAds:searchStream',
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + auth.access_token,
            'developer-token': get('GOOGLE_ADS_DEVELOPER_TOKEN'),
            'Content-Type': 'application/json',
            ...(c.get('GOOGLE_ADS_MANAGER_ID')
              ? { 'login-customer-id': get('GOOGLE_ADS_MANAGER_ID') }
              : {}),
          },
          body: JSON.stringify({ query }),
        },
      );
      for (const batch of data)
        for (const v of batch.results ?? []) {
          currency(v.customer.currencyCode);
          put(
            v.campaign.id,
            v.campaign.name,
            v.segments.date,
            Math.round(Number(v.metrics.costMicros ?? 0) / 10000),
          );
        }
    } else {
      const advertiser = get('TIKTOK_ADVERTISER_ID'),
        headers = { 'Access-Token': get('TIKTOK_ADS_READ_TOKEN') };
      const account = await request<{
        code: number;
        data: { list: { advertiser_id: string; currency: string }[] };
      }>(
        'https://business-api.tiktok.com/open_api/v1.3/advertiser/info/?' +
          new URLSearchParams({
            advertiser_ids: JSON.stringify([advertiser]),
            fields: '["advertiser_id","currency"]',
          }),
        { headers },
      );
      if (account.code !== 0) throw new Error('Cuenta no disponible');
      currency(account.data.list.find((a) => a.advertiser_id === advertiser)?.currency ?? '');
      const params = new URLSearchParams({
        advertiser_id: advertiser,
        report_type: 'BASIC',
        data_level: 'AUCTION_CAMPAIGN',
        dimensions: '["campaign_id","stat_time_day"]',
        metrics: '["campaign_name","spend"]',
        start_date: from,
        end_date: to,
        page_size: '200',
      });
      for (let i = 1; ; i++) {
        params.set('page', String(i));
        const result = await request<{
          code: number;
          data: {
            list: {
              dimensions: { campaign_id: string; stat_time_day: string };
              metrics: { spend: string; campaign_name: string };
            }[];
            page_info: { total_page: number };
          };
        }>('https://business-api.tiktok.com/open_api/v1.3/report/integrated/get/?' + params, {
          headers,
        });
        if (result.code !== 0) throw new Error('Informe no disponible');
        for (const v of result.data.list)
          put(
            v.dimensions.campaign_id,
            v.metrics.campaign_name,
            v.dimensions.stat_time_day.slice(0, 10),
            dollarsToCents(v.metrics.spend),
          );
        if (i >= result.data.page_info.total_page) break;
        if (i >= 10) throw new Error('Paginación incompleta');
      }
    }
    return rows;
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(
      502,
      'AD_PROVIDER_UNAVAILABLE',
      'Revise la conexión publicitaria, los permisos de lectura y el período solicitado.',
    );
  }
}
