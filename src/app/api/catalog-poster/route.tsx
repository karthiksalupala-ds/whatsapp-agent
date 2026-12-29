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

  const orderScore = (p: Product) => {
    const key = `${p.sku} ${p.name}`.toLowerCase();
    if (key.includes('sona') && key.includes('25')) return 1;
    if (key.includes('sona') && key.includes('50')) return 2;
    if (key.includes('hmt') || key.includes('kolam')) return 3;
    if (key.includes('basmati') || key.includes('bas-')) return 4;
    if (key.includes('boiled') || key.includes('bld-')) return 5;
    if (key.includes('brown') || key.includes('brn-')) return 6;
    return 99;
  };

  const activeProducts = products
    .filter((p) => p.isActive)
    .sort((a, b) => orderScore(a) - orderScore(b))
    .slice(0, 6);
  const rows: Product[][] = [];
  for (let i = 0; i < activeProducts.length; i += 2) {
    rows.push(activeProducts.slice(i, i + 2));
  }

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
          height: '1350px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#F7F9FC',
          padding: '28px 32px',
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
            borderRadius: '24px',
            padding: '22px 32px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', flexDirection: 'row' }}>
              <div
                style={{
                  display: 'flex',
                  backgroundColor: '#0E8A4D',
                  color: '#FFFFFF',
                  padding: '5px 14px',
                  borderRadius: '999px',
                  fontSize: '16px',
                  fontWeight: 700,
                }}
              >
                {`LIVE RATES · ${dateLabel}`}
              </div>
            </div>
            <div style={{ display: 'flex', fontSize: '38px', fontWeight: 700, lineHeight: 1.1 }}>
              {title}
            </div>
            <div style={{ display: 'flex', fontSize: '19px', color: '#CBD5E1' }}>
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
              borderRadius: '18px',
              padding: '14px 24px',
            }}
          >
            <div style={{ display: 'flex', fontSize: '14px', color: '#D9FDD3', fontWeight: 700 }}>
              FREE DELIVERY
            </div>
            <div style={{ display: 'flex', fontSize: '32px', fontWeight: 800, color: '#FFFFFF' }}>
              {`${freeMin}+ Bags`}
            </div>
          </div>
        </div>

        {/* 2x3 Product Grid with Real Unique Studio Photos */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
          }}
        >
          {rows.map((row, rowIdx) => (
            <div
              key={`row-${rowIdx}`}
              style={{
                display: 'flex',
                flexDirection: 'row',
                justifyContent: 'space-between',
                gap: '20px',
              }}
            >
              {row.map((p) => {
                const imgUri = imgCache.get(imageFileForProduct(p)) || '';
                const lowStock = p.stockQty <= (tenant?.lowStockLimit ?? 15);
                return (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      width: '498px',
                      backgroundColor: '#FFFFFF',
                      borderRadius: '22px',
                      border: '2px solid #E5EAF0',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        position: 'relative',
                        width: '498px',
                        height: '196px',
                        backgroundColor: '#EFEAE2',
                      }}
                    >
                      {imgUri ? (
                        <img
                          src={imgUri}
                          alt={p.name}
                          style={{ width: '498px', height: '196px', objectFit: 'cover' }}
                        />
                      ) : null}
                      <div
                        style={{
                          display: 'flex',
                          position: 'absolute',
                          top: '12px',
                          left: '12px',
                          backgroundColor: '#0F172A',
                          color: '#FFFFFF',
                          padding: '5px 13px',
                          borderRadius: '999px',
                          fontSize: '15px',
                          fontWeight: 700,
                        }}
                      >
                        {p.unitLabel}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          position: 'absolute',
                          top: '12px',
                          right: '12px',
                          backgroundColor: lowStock ? '#FEF3C7' : '#E7F8EE',
                          color: lowStock ? '#B45309' : '#0E8A4D',
                          padding: '5px 13px',
                          borderRadius: '999px',
                          fontSize: '14px',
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
                        padding: '14px 20px 16px',
                        gap: '6px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          fontSize: '22px',
                          fontWeight: 700,
                          color: '#0F172A',
                          lineHeight: 1.15,
                        }}
                      >
                        {p.name}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginTop: '2px',
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <div
                            style={{
                              display: 'flex',
                              fontSize: '13px',
                              color: '#64748B',
                              fontWeight: 600,
                            }}
                          >
                            RETAIL RATE
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              fontSize: '28px',
                              fontWeight: 800,
                              color: '#0F172A',
                              lineHeight: 1.15,
                            }}
                          >
                            {`Rs.${p.retailPrice.toLocaleString('en-IN')}`}
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'flex-end',
                            backgroundColor: '#E7F8EE',
                            padding: '6px 13px',
                            borderRadius: '12px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              fontSize: '12px',
                              color: '#0E8A4D',
                              fontWeight: 700,
                            }}
                          >
                            {`WHOLESALE (${p.wholesaleMinQty}+)`}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              fontSize: '24px',
                              fontWeight: 800,
                              color: '#0E8A4D',
                              lineHeight: 1.15,
                            }}
                          >
                            {`Rs.${p.wholesalePrice.toLocaleString('en-IN')}`}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Footer CTA */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: '#FFFFFF',
            borderRadius: '18px',
            border: '2px solid #E5EAF0',
            padding: '15px 24px',
          }}
        >
          <div style={{ display: 'flex', fontSize: '19px', fontWeight: 600, color: '#0F172A' }}>
            Tap Choose Rice below or send a Telugu / English voice note
          </div>
          <div
            style={{
              display: 'flex',
              backgroundColor: '#E7F8EE',
              color: '#0E8A4D',
              padding: '7px 16px',
              borderRadius: '999px',
              fontSize: '16px',
              fontWeight: 700,
            }}
          >
            UPI · COD · GPS Track
          </div>
        </div>
      </div>
    ),
    {
      width: 1080,
      height: 1350,
      headers: {
        'Cache-Control': 'public, max-age=120, s-maxage=300, stale-while-revalidate=600',
      },
    }
  );
}
