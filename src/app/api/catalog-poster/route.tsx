import { ImageResponse } from 'next/og';
import fs from 'node:fs';
import path from 'node:path';
import { repo } from '@/db/repository';
import { RICE_MILL_TENANT_ID } from '@/db/seed-data';
import type { Product } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function loadImageDataUri(filename: string): string {
  try {
    const filePath = path.join(process.cwd(), 'public', 'images', filename);
    const buf = fs.readFileSync(filePath);
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
  } catch {
    return '';
  }
}

function imageFileForProduct(p: Product): string {
  const key = `${p.sku} ${p.name}`.toLowerCase();
  if (key.includes('basmati') || key.includes('bas-')) return 'basmati.jpg';
  if (key.includes('hmt') || key.includes('kolam')) return 'hmt-kolam.jpg';
  if (key.includes('boiled') || key.includes('bld-')) return 'boiled-rice.jpg';
  if (key.includes('brown') || key.includes('brn-')) return 'brown-rice.jpg';
  if (key.includes('50')) return 'welcome-banner.jpg';
  return 'sona-masoori.jpg';
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tenantId = searchParams.get('tenantId') || RICE_MILL_TENANT_ID;

  const [tenant, products] = await Promise.all([
    repo.getTenant(tenantId),
    repo.listProducts(tenantId),
  ]);

  const activeProducts = products.filter((p) => p.isActive).slice(0, 6);
  const imgCache = new Map<string, string>();
  for (const p of activeProducts) {
    const fn = imageFileForProduct(p);
    if (!imgCache.has(fn)) imgCache.set(fn, loadImageDataUri(fn));
  }

  const title = tenant?.name || 'Sri Laxmi Rice Mill';
  const city = tenant?.city || 'Hyderabad';
  const freeMin = tenant?.freeDeliveryMinBags ?? 5;
  const dateLabel = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
    .format(new Date())
    .toUpperCase();

  return new ImageResponse(
    (
      <div
        style={{
          width: '1080px',
          height: '1320px',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#F7F9FC',
          padding: '44px',
          fontFamily: 'sans-serif',
        }}
      >
        {/* Branded Header Banner */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
            borderRadius: '28px',
            padding: '32px 40px',
            marginBottom: '28px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', flexDirection: 'row' }}>
              <div
                style={{
                  display: 'flex',
                  backgroundColor: '#0E8A4D',
                  color: '#FFFFFF',
                  padding: '6px 16px',
                  borderRadius: '999px',
                  fontSize: '18px',
                  fontWeight: 700,
                }}
              >
                {`LIVE RATES · ${dateLabel}`}
              </div>
            </div>
            <div style={{ display: 'flex', fontSize: '42px', fontWeight: 700 }}>{title}</div>
            <div style={{ display: 'flex', fontSize: '21px', color: '#CBD5E1' }}>
              {`Freshly milled in Telangana · ${city} delivery`}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: '#0E8A4D',
              borderRadius: '20px',
              padding: '18px 26px',
            }}
          >
            <div style={{ display: 'flex', fontSize: '16px', color: '#D9FDD3', fontWeight: 700 }}>
              FREE DELIVERY
            </div>
            <div style={{ display: 'flex', fontSize: '34px', fontWeight: 800, color: '#FFFFFF' }}>
              {`${freeMin}+ Bags`}
            </div>
          </div>
        </div>

        {/* 2x3 Product Grid with Real Unique Studio Photos */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: '24px',
            justifyContent: 'space-between',
          }}
        >
          {activeProducts.map((p) => {
            const imgUri = imgCache.get(imageFileForProduct(p)) || '';
            const lowStock = p.stockQty <= (tenant?.lowStockLimit ?? 15);
            return (
              <div
                key={p.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  width: '482px',
                  backgroundColor: '#FFFFFF',
                  borderRadius: '24px',
                  border: '2px solid #E5EAF0',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    position: 'relative',
                    width: '482px',
                    height: '206px',
                    backgroundColor: '#EFEAE2',
                  }}
                >
                  {imgUri ? (
                    <img
                      src={imgUri}
                      alt={p.name}
                      style={{ width: '482px', height: '206px', objectFit: 'cover' }}
                    />
                  ) : null}
                  <div
                    style={{
                      display: 'flex',
                      position: 'absolute',
                      top: '14px',
                      left: '14px',
                      backgroundColor: '#0F172A',
                      color: '#FFFFFF',
                      padding: '6px 14px',
                      borderRadius: '999px',
                      fontSize: '16px',
                      fontWeight: 700,
                    }}
                  >
                    {p.unitLabel}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      position: 'absolute',
                      top: '14px',
                      right: '14px',
                      backgroundColor: lowStock ? '#FEF3C7' : '#E7F8EE',
                      color: lowStock ? '#B45309' : '#0E8A4D',
                      padding: '6px 14px',
                      borderRadius: '999px',
                      fontSize: '15px',
                      fontWeight: 700,
                    }}
                  >
                    {`${p.stockQty} left`}
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '18px 22px 20px',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', fontSize: '23px', fontWeight: 700, color: '#0F172A' }}>
                    {p.name}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginTop: '4px',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <div style={{ display: 'flex', fontSize: '14px', color: '#64748B', fontWeight: 600 }}>
                        RETAIL RATE
                      </div>
                      <div style={{ display: 'flex', fontSize: '29px', fontWeight: 800, color: '#0F172A' }}>
                        {`Rs.${p.retailPrice.toLocaleString('en-IN')}`}
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-end',
                        backgroundColor: '#E7F8EE',
                        padding: '8px 14px',
                        borderRadius: '14px',
                      }}
                    >
                      <div style={{ display: 'flex', fontSize: '13px', color: '#0E8A4D', fontWeight: 700 }}>
                        {`WHOLESALE (${p.wholesaleMinQty}+)`}
                      </div>
                      <div style={{ display: 'flex', fontSize: '26px', fontWeight: 800, color: '#0E8A4D' }}>
                        {`Rs.${p.wholesalePrice.toLocaleString('en-IN')}`}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer CTA */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: '24px',
            backgroundColor: '#FFFFFF',
            borderRadius: '20px',
            border: '2px solid #E5EAF0',
            padding: '20px 30px',
          }}
        >
          <div style={{ display: 'flex', fontSize: '21px', fontWeight: 600, color: '#0F172A' }}>
            Tap Choose Rice below or send a Telugu / English voice note
          </div>
          <div
            style={{
              display: 'flex',
              backgroundColor: '#E7F8EE',
              color: '#0E8A4D',
              padding: '8px 18px',
              borderRadius: '999px',
              fontSize: '18px',
              fontWeight: 700,
            }}
          >
            UPI · COD · GPS Track
          </div>
        </div>
      </div>
    ),
    { width: 1080, height: 1320 }
  );
}
