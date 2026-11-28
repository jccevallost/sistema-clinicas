import { ConfigService } from '@nestjs/config';
import { afterEach, expect, it, vi } from 'vitest';
import { readPlatformCosts } from './ad-platforms';
const day = '2026-11-01';
const c = new ConfigService({
  META_GRAPH_VERSION: 'v27.0',
  META_AD_ACCOUNT_ID: '123',
  META_ADS_READ_TOKEN: 'mock',
  GOOGLE_ADS_VERSION: 'v26',
  GOOGLE_ADS_CUSTOMER_ID: '1234567890',
  GOOGLE_ADS_DEVELOPER_TOKEN: 'mock',
  GOOGLE_ADS_CLIENT_ID: 'mock',
  GOOGLE_ADS_CLIENT_SECRET: 'mock',
  GOOGLE_ADS_REFRESH_TOKEN: 'mock',
  TIKTOK_ADVERTISER_ID: '12',
  TIKTOK_ADS_READ_TOKEN: 'mock',
});
afterEach(() => vi.unstubAllGlobals());
it.each(['Meta', 'Google', 'TikTok'] as const)(
  'normaliza gasto de %s por día y campaña',
  async (platform) => {
    const payloads =
      platform === 'Meta'
        ? [
            {
              data: [
                {
                  campaign_id: '12',
                  campaign_name: 'Implantes',
                  account_currency: 'USD',
                  date_start: day,
                  spend: '200.01',
                },
              ],
            },
          ]
        : platform === 'Google'
          ? [
              { access_token: 'test' },
              [
                {
                  results: [
                    {
                      customer: { currencyCode: 'USD' },
                      campaign: { id: '12', name: 'Implantes' },
                      segments: { date: day },
                      metrics: { costMicros: '200010000' },
                    },
                  ],
                },
              ],
            ]
          : [
              { code: 0, data: { list: [{ advertiser_id: '12', currency: 'USD' }] } },
              {
                code: 0,
                data: {
                  list: [
                    {
                      dimensions: { campaign_id: '12', stat_time_day: day },
                      metrics: { campaign_name: 'Implantes', spend: '200.01' },
                    },
                  ],
                  page_info: { total_page: 1 },
                },
              },
            ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(payloads.shift())),
    );
    expect(await readPlatformCosts(c, platform, day, day)).toEqual([
      { platform, name: 'Implantes', campaignId: '12', day, cents: 20001, currency: 'USD' },
    ]);
  },
);
it('rechaza mezclar otra moneda con USD', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        data: [
          {
            campaign_id: '12',
            campaign_name: 'Implantes',
            account_currency: 'EUR',
            date_start: day,
            spend: '200.01',
          },
        ],
      }),
    ),
  );
  await expect(readPlatformCosts(c, 'Meta', day, day)).rejects.toThrow('USD');
});
