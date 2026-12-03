'use client';

import { useMemo, useState } from 'react';
import {
  BankIcon as Bank,
  CaretDownIcon as CaretDown,
  CheckIcon as Check,
  MagnifyingGlassIcon as MagnifyingGlass,
  WalletIcon as Wallet,
} from '@phosphor-icons/react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export type PayoutChannelOption = {
  method: 'BANK_TRANSFER' | 'EWALLET';
  channel: string;
  name: string;
};

type BrandStyle = {
  abbr: string;
  bg: string;
  fg: string;
};

const BRAND_STYLES: Record<string, BrandStyle> = {
  CENAIDJA: { abbr: 'BCA', bg: '#00529C', fg: '#FFFFFF' },
  BBLUIDJA: { abbr: 'BLU', bg: '#00AEEF', fg: '#FFFFFF' },
  SYCAIDJ1: { abbr: 'BCAS', bg: '#0066B3', fg: '#FFFFFF' },
  BMRIIDJA: { abbr: 'MDR', bg: '#003D79', fg: '#FFB81C' },
  BRINIDJA: { abbr: 'BRI', bg: '#00529C', fg: '#FFFFFF' },
  BNINIDJA: { abbr: 'BNI', bg: '#F15A22', fg: '#FFFFFF' },
  BSMDIDJA: { abbr: 'BSI', bg: '#00A39D', fg: '#FFFFFF' },
  BNIAIDJA: { abbr: 'CIMB', bg: '#790008', fg: '#FFFFFF' },
  BBBAIDJA: { abbr: 'PMT', bg: '#009944', fg: '#FFFFFF' },
  BDINIDJA: { abbr: 'DNM', bg: '#003399', fg: '#F7941D' },
  SSPIIDJA: { abbr: 'SEA', bg: '#FF5B00', fg: '#FFFFFF' },
  ATOSIDJ1: { abbr: 'JAGO', bg: '#FFB800', fg: '#17191E' },
  SUNIIDJA: { abbr: 'BTPN', bg: '#00A4E4', fg: '#FFFFFF' },
  FAMAIDJ1: { abbr: 'SB', bg: '#FFD600', fg: '#17191E' },
  HRDAIDJ1: { abbr: 'ALLO', bg: '#E63946', fg: '#FFFFFF' },
  MEGAIDJA: { abbr: 'MEGA', bg: '#003366', fg: '#FDB913' },
  BTANIDJA: { abbr: 'BTN', bg: '#005596', fg: '#F7941D' },
  DBSBIDJA: { abbr: 'DBS', bg: '#E31837', fg: '#FFFFFF' },
  HSBCIDJA: { abbr: 'HSBC', bg: '#DB0011', fg: '#FFFFFF' },
  OCBCIDJA: { abbr: 'OCBC', bg: '#E30613', fg: '#FFFFFF' },
  NISP: { abbr: 'OCBC', bg: '#E30613', fg: '#FFFFFF' },
  IBBKIDJA: { abbr: 'MYB', bg: '#FFC800', fg: '#17191E' },
  BDKIIDJA: { abbr: 'DKI', bg: '#D71920', fg: '#FFFFFF' },
  BBUKIDJA: { abbr: 'KBB', bg: '#FFBC00', fg: '#17191E' },
  HNBNIDJA: { abbr: 'HANA', bg: '#008485', fg: '#FFFFFF' },
  OVO: { abbr: 'OVO', bg: '#4C3494', fg: '#FFFFFF' },
  DANA: { abbr: 'DANA', bg: '#118EEA', fg: '#FFFFFF' },
  GOPAY: { abbr: 'GPY', bg: '#00AED6', fg: '#FFFFFF' },
  SHOPEEPAY: { abbr: 'SPY', bg: '#EE4D2D', fg: '#FFFFFF' },
  LINKAJA: { abbr: 'LNK', bg: '#E82529', fg: '#FFFFFF' },
};

const FALLBACK_COLORS = [
  { bg: '#2B4C7E', fg: '#FFFFFF' },
  { bg: '#3B6E52', fg: '#FFFFFF' },
  { bg: '#6B4C35', fg: '#FFFFFF' },
  { bg: '#5B4B8A', fg: '#FFFFFF' },
  { bg: '#8C3B32', fg: '#FFFFFF' },
];

function channelBrandStyle(channel: string, name: string, method: 'BANK_TRANSFER' | 'EWALLET'): BrandStyle {
  const code = channel.trim().toUpperCase();
  if (BRAND_STYLES[code]) return BRAND_STYLES[code];
  const cleanWords = name
    .replace(/\b(PT|BANK|INDONESIA|TBK|UUS|SYARIAH|E-WALLET|EWALLET)\b/gi, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const abbr =
    cleanWords.length >= 2
      ? `${cleanWords[0][0] ?? ''}${cleanWords[1][0] ?? ''}`.toUpperCase()
      : (cleanWords[0] ?? code).slice(0, 3).toUpperCase();
  const hash = [...code].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const palette = method === 'EWALLET' ? { bg: '#4C3494', fg: '#FFFFFF' } : FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
  return { abbr: abbr || 'BK', ...palette };
}

const CHANNEL_LOGO_FILES: Record<string, string> = {
  CENAIDJA: '/brand/payments/bca.svg',
  BBLUIDJA: '/brand/payments/blu.svg',
  SYCAIDJ1: '/brand/payments/bca-syariah.svg',
  BMRIIDJA: '/brand/payments/mandiri.svg',
  BRINIDJA: '/brand/payments/bri.svg',
  BNINIDJA: '/brand/payments/bni.svg',
  BSMDIDJA: '/brand/payments/bsi.svg',
  BNIAIDJA: '/brand/payments/cimb.svg',
  BBBAIDJA: '/brand/payments/permata.svg',
  BDINIDJA: '/brand/payments/danamon.svg',
  SSPIIDJA: '/brand/payments/seabank.svg',
  ATOSIDJ1: '/brand/payments/jago.svg',
  SUNIIDJA: '/brand/payments/jenius.svg',
  FAMAIDJ1: '/brand/payments/superbank.svg',
  HRDAIDJ1: '/brand/payments/allo.svg',
  MEGAIDJA: '/brand/payments/mega.svg',
  BTANIDJA: '/brand/payments/btn.svg',
  DBSBIDJA: '/brand/payments/dbs.svg',
  HSBCIDJA: '/brand/payments/hsbc.svg',
  OCBCIDJA: '/brand/payments/ocbc.svg',
  NISPIDJA: '/brand/payments/ocbc.svg',
  NISP: '/brand/payments/ocbc.svg',
  IBBKIDJA: '/brand/payments/maybank.svg',
  BDKIIDJA: '/brand/payments/dki.svg',
  BBUKIDJA: '/brand/payments/kb.svg',
  HNBNIDJA: '/brand/payments/hana.svg',
  MUABIDJA: '/brand/payments/muamalat.svg',
  PDJBIDJA: '/brand/payments/bjb.svg',
  SYBDIDJ1: '/brand/payments/bjb.svg',
  BBIJIDJA: '/brand/payments/uob.svg',
  SCBLIDJX: '/brand/payments/scb.svg',
  PINBIDJA: '/brand/payments/panin.svg',
  SBJKIDJA: '/brand/payments/sinarmas.svg',
  ALOBIDJA: '/brand/payments/allo.svg',
  OVO: '/brand/payments/ovo.svg',
  DANA: '/brand/payments/dana.svg',
  GOPAY: '/brand/payments/gopay.svg',
  SHOPEEPAY: '/brand/payments/shopeepay.svg',
  LINKAJA: '/brand/payments/linkaja.svg',
  ASTRAPAY: '/brand/payments/astrapay.svg',
  QRIS: '/brand/payments/qris.svg',
};

const NAME_LOGO_RULES: Array<[RegExp, string]> = [
  [/\bbca\s*syariah\b/i, '/brand/payments/bca-syariah.svg'],
  [/\b(blu|bank\s*digital\s*bca)\b/i, '/brand/payments/blu.svg'],
  [/\bbca\b|\bcentral\s*asia\b/i, '/brand/payments/bca.svg'],
  [/\bmandiri\b/i, '/brand/payments/mandiri.svg'],
  [/\bbri\b|\brakyat\s*indonesia\b/i, '/brand/payments/bri.svg'],
  [/\bbni\b|\bnegara\s*indonesia\b/i, '/brand/payments/bni.svg'],
  [/\bbsi\b|\bsyariah\s*indonesia\b/i, '/brand/payments/bsi.svg'],
  [/\bcimb\b/i, '/brand/payments/cimb.svg'],
  [/\bpermata\b/i, '/brand/payments/permata.svg'],
  [/\bdanamon\b/i, '/brand/payments/danamon.svg'],
  [/\bseabank\b/i, '/brand/payments/seabank.svg'],
  [/\bjago\b/i, '/brand/payments/jago.svg'],
  [/\b(jenius|btpn|smbc)\b/i, '/brand/payments/jenius.svg'],
  [/\bsuperbank\b/i, '/brand/payments/superbank.svg'],
  [/\ballo\b/i, '/brand/payments/allo.svg'],
  [/\bmega\b/i, '/brand/payments/mega.svg'],
  [/\bbtn\b|\btabungan\s*negara\b/i, '/brand/payments/btn.svg'],
  [/\bdbs\b/i, '/brand/payments/dbs.svg'],
  [/\bhsbc\b/i, '/brand/payments/hsbc.svg'],
  [/\bocbc\b/i, '/brand/payments/ocbc.svg'],
  [/\bmaybank\b/i, '/brand/payments/maybank.svg'],
  [/\bdki\b/i, '/brand/payments/dki.svg'],
  [/\b(kb\s*bukopin|kb\s*bank|bukopin)\b/i, '/brand/payments/kb.svg'],
  [/\bhana\b/i, '/brand/payments/hana.svg'],
  [/\bmuamalat\b/i, '/brand/payments/muamalat.svg'],
  [/\bbjb\b|\bjabar\b/i, '/brand/payments/bjb.svg'],
  [/\buob\b/i, '/brand/payments/uob.svg'],
  [/\bstandard\s*chartered\b/i, '/brand/payments/scb.svg'],
  [/\bpanin\b/i, '/brand/payments/panin.svg'],
  [/\bsinarmas\b/i, '/brand/payments/sinarmas.svg'],
  [/\b(neo|neobank|yudha\s*bhakti)\b/i, '/brand/payments/neobank.svg'],
  [/\baladin\b/i, '/brand/payments/aladin.svg'],
  [/\bovo\b/i, '/brand/payments/ovo.svg'],
  [/\bdana\b/i, '/brand/payments/dana.svg'],
  [/\bgopay\b/i, '/brand/payments/gopay.svg'],
  [/\bshopeepay\b/i, '/brand/payments/shopeepay.svg'],
  [/\blinkaja\b/i, '/brand/payments/linkaja.svg'],
  [/\bastrapay\b/i, '/brand/payments/astrapay.svg'],
];

export function resolveChannelLogoPath(channel?: string | null, name?: string | null): string | null {
  const code = String(channel ?? '').trim().toUpperCase();
  if (code && CHANNEL_LOGO_FILES[code]) return CHANNEL_LOGO_FILES[code];
  const label = String(name ?? '').trim();
  if (label) {
    for (const [pattern, path] of NAME_LOGO_RULES) {
      if (pattern.test(label)) return path;
    }
  }
  return null;
}

export function PayoutChannelLogo({
  channel,
  name,
  method = 'BANK_TRANSFER',
  size = 24,
}: {
  channel?: string | null;
  name: string;
  method?: 'BANK_TRANSFER' | 'EWALLET';
  size?: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  if (!channel || channel === 'OTHER') {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: 6,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--surface-raised)',
          border: '1px solid var(--line)',
          color: 'var(--muted)',
          flexShrink: 0,
        }}
      >
        {method === 'EWALLET' ? <Wallet size={13} /> : <Bank size={13} />}
      </span>
    );
  }
  const logoPath = !imgFailed ? resolveChannelLogoPath(channel, name) : null;
  if (logoPath) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: 6,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#ffffff',
          border: '1px solid var(--line)',
          padding: Math.max(2, Math.round(size * 0.12)),
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <img
          src={logoPath}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          onError={() => setImgFailed(true)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
          }}
        />
      </span>
    );
  }
  const style = channelBrandStyle(channel, name, method);
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: 6,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: style.bg,
        color: style.fg,
        fontSize: style.abbr.length >= 4 ? '8px' : '9px',
        fontWeight: 800,
        letterSpacing: '-0.02em',
        lineHeight: 1,
        flexShrink: 0,
      }}
    >
      {style.abbr}
    </span>
  );
}

export function PayoutChannelPicker({
  channels,
  value,
  locale,
  onSelect,
}: {
  channels: PayoutChannelOption[];
  value: string;
  locale: 'EN' | 'ID';
  onSelect: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const id = locale === 'ID';
  const t = (en: string, idText: string) => (id ? idText : en);

  const selected = useMemo(
    () => channels.find((c) => c.channel === value),
    [channels, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.channel.toLowerCase().includes(q) ||
        (c.method === 'EWALLET' && ('ewallet'.includes(q) || 'e-wallet'.includes(q))),
    );
  }, [channels, query]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          style={{
            width: '100%',
            minHeight: '42px',
            padding: '8px 12px',
            border: '1px solid var(--line)',
            borderRadius: '8px',
            background: 'var(--surface-raised)',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '13px',
            textAlign: 'left',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
            {selected ? (
              <>
                <PayoutChannelLogo channel={selected.channel} name={selected.name} method={selected.method} size={22} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {selected.name}
                  {selected.method === 'EWALLET' ? ' (E-Wallet)' : ''}
                </span>
              </>
            ) : value === 'OTHER' ? (
              <>
                <PayoutChannelLogo channel="OTHER" name="Other" size={22} />
                <span>{t('Other', 'Lainnya')}</span>
              </>
            ) : (
              <span style={{ color: 'var(--muted)' }}>
                {t('Select bank or e-wallet', 'Pilih bank atau e-wallet')}
              </span>
            )}
          </span>
          <CaretDown size={15} style={{ opacity: 0.65, flexShrink: 0 }} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        portal={false}
        align="start"
        style={{
          width: 'var(--radix-popover-trigger-width)',
          minWidth: '280px',
          padding: '8px',
          background: 'var(--surface)',
          border: '1px solid var(--line)',
          borderRadius: '10px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '6px 10px',
            border: '1px solid var(--line)',
            borderRadius: '8px',
            background: 'var(--surface-raised)',
            marginBottom: '6px',
          }}
        >
          <MagnifyingGlass size={14} style={{ color: 'var(--muted)', flexShrink: 0 }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search bank or e-wallet…', 'Cari bank atau e-wallet…')}
            style={{
              flex: 1,
              border: 0,
              outline: 0,
              background: 'transparent',
              color: 'var(--ink)',
              fontSize: '13px',
              padding: 0,
            }}
          />
        </div>
        <div
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          style={{
            maxHeight: '240px',
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
            display: 'grid',
            gap: '2px',
          }}
        >
          {filtered.map((ch) => {
            const isSelected = value === ch.channel;
            return (
              <button
                key={ch.channel}
                type="button"
                onClick={() => {
                  onSelect(ch.channel);
                  setOpen(false);
                  setQuery('');
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  width: '100%',
                  padding: '7px 8px',
                  borderRadius: '7px',
                  border: 0,
                  background: isSelected ? 'var(--surface-raised)' : 'transparent',
                  color: 'var(--ink)',
                  fontSize: '13px',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                  <PayoutChannelLogo channel={ch.channel} name={ch.name} method={ch.method} size={22} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {ch.name}
                    {ch.method === 'EWALLET' ? ' (E-Wallet)' : ''}
                  </span>
                </span>
                {isSelected && <Check size={14} style={{ flexShrink: 0 }} />}
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div style={{ padding: '10px', fontSize: '12px', color: 'var(--muted)', textAlign: 'center' }}>
              {t('No matching bank or e-wallet.', 'Bank atau e-wallet tidak ditemukan.')}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              onSelect('OTHER');
              setOpen(false);
              setQuery('');
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              width: '100%',
              padding: '7px 8px',
              borderRadius: '7px',
              border: 0,
              borderTop: '1px solid var(--line)',
              marginTop: '4px',
              paddingTop: '9px',
              background: value === 'OTHER' ? 'var(--surface-raised)' : 'transparent',
              color: 'var(--ink)',
              fontSize: '13px',
              textAlign: 'left',
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
              <PayoutChannelLogo channel="OTHER" name="Other" size={22} />
              <span>{t('Other', 'Lainnya')}</span>
            </span>
            {value === 'OTHER' && <Check size={14} />}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
