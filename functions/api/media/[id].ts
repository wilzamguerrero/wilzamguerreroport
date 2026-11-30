interface Env {
  NOTION_PORTFOLIO_KEY?: string;
  NOTION_TOKEN?: string;
}

const NOTION_VERSION = '2022-06-28';

export const onRequestGet: PagesFunction<Env> = async ({ params, request, env }) => {
  const blockId = typeof params.id === 'string' ? params.id.trim() : '';
  if (!blockId) return new Response('Missing block id', { status: 400 });

  const token = env.NOTION_PORTFOLIO_KEY || env.NOTION_TOKEN;
  if (!token) {
    return new Response('NOTION_TOKEN is not configured in Cloudflare Pages', { status: 503 });
  }

  const blockRes = await fetch(`https://api.notion.com/v1/blocks/${encodeURIComponent(blockId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
    },
  });
  if (!blockRes.ok) {
    return new Response('Unable to resolve Notion media block', { status: blockRes.status });
  }

  const block = (await blockRes.json()) as Record<string, any>;
  const media = block?.[block.type];
  const signedUrl: string | undefined = media?.file?.url || media?.external?.url;
  if (!signedUrl) return new Response('No media URL on block', { status: 404 });

  const upstreamHeaders = new Headers();
  const range = request.headers.get('Range');
  if (range) upstreamHeaders.set('Range', range);

  const mediaRes = await fetch(signedUrl, { headers: upstreamHeaders });
  const headers = new Headers(mediaRes.headers);
  headers.set('Cache-Control', 'public, max-age=1800');
  headers.set('Access-Control-Allow-Origin', '*');

  return new Response(mediaRes.body, { status: mediaRes.status, headers });
};
