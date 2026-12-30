const SECURITY_TXT = [
  'Contact: mailto:support@vivreplay.com',
  'Expires: 2027-12-31T23:59:59.000Z',
  'Preferred-Languages: en, id',
  'Canonical: https://vivreplay.com/.well-known/security.txt',
  '',
].join('\n');

export async function GET() {
  return new Response(SECURITY_TXT, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
