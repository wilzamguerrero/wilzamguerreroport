interface Env {
  NOTION_CONTACT_KEY?: string;
  NOTION_TOKEN?: string;
  CONTACT_PAGE_ID?: string;
}

interface FileRecord {
  name: string;
  finalName: string;
  size: number;
  uploadId: string;
  extModified?: boolean;
  mimeType: string;
}

const NOTION_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'm4v', 'ogv', 'avi', 'mkv']);

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const cleanId = (raw: string) => raw.replace(/[^0-9a-fA-F]/g, '').slice(-32);
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const rt = (content: string, opts: { bold?: boolean; link?: string } = {}) => ({
  type: 'text',
  text: { content, link: opts.link ? { url: opts.link } : null },
  annotations: opts.bold ? { bold: true } : undefined,
});

function buildFileBlock(f: FileRecord): Record<string, unknown> {
  const ext = f.name.includes('.') ? f.name.split('.').pop()!.toLowerCase() : '';
  const caption = [rt(f.extModified ? `${f.name} (.zip)` : f.name)];
  if (f.mimeType.startsWith('image/')) {
    return { object: 'block', type: 'image', image: { type: 'file_upload', file_upload: { id: f.uploadId }, caption } };
  }
  if (!f.extModified && (f.mimeType.startsWith('video/') || VIDEO_EXTS.has(ext))) {
    return { object: 'block', type: 'video', video: { type: 'file_upload', file_upload: { id: f.uploadId }, caption } };
  }
  return { object: 'block', type: 'file', file: { type: 'file_upload', file_upload: { id: f.uploadId }, caption } };
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const notionSecret = env.NOTION_CONTACT_KEY || env.NOTION_TOKEN;
  if (!notionSecret) return json({ error: 'El servicio de contacto no está configurado.' }, 400);

  const pageId = cleanId(env.CONTACT_PAGE_ID || '');
  if (!pageId) return json({ error: 'CONTACT_PAGE_ID no está configurado.' }, 500);

  let body: { fields?: Record<string, string>; fileRecords?: FileRecord[] };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Cuerpo JSON inválido.' }, 400);
  }

  const fields = body.fields || {};
  const fileRecords = Array.isArray(body.fileRecords) ? body.fileRecords : [];
  const fullName = (fields.fullName || '').trim();
  const email = (fields.email || '').trim();
  const phone = (fields.phone || '').trim();
  const message = (fields.message || '').trim();

  if (!fullName) return json({ error: 'El nombre completo es obligatorio.' }, 400);
  if (!email || !isEmail(email)) return json({ error: 'Correo electrónico inválido.' }, 400);

  const headers = {
    Authorization: `Bearer ${notionSecret}`,
    'Notion-Version': NOTION_VERSION,
    'Content-Type': 'application/json',
  };

  async function appendChildren(parentId: string, blocks: unknown[]): Promise<any[]> {
    const out: any[] = [];
    for (let i = 0; i < blocks.length; i += 100) {
      const res = await fetch(`${NOTION_BASE}/blocks/${parentId}/children`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ children: blocks.slice(i, i + 100) }),
      });
      const data = (await res.json()) as any;
      if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
      if (Array.isArray(data.results)) out.push(...data.results);
    }
    return out;
  }

  try {
    const dateStr = new Date().toLocaleString('es-ES', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    const [toggle] = await appendChildren(pageId, [
      { object: 'block', type: 'toggle', toggle: { rich_text: [rt(`📩 ${fullName} — ${dateStr}`, { bold: true })] } },
    ]);
    if (!toggle?.id) throw new Error('No se pudo registrar el envío en Notion.');

    const children: unknown[] = [
      { object: 'block', type: 'paragraph', paragraph: { rich_text: [rt('Nombre: ', { bold: true }), rt(fullName)] } },
      { object: 'block', type: 'paragraph', paragraph: { rich_text: [rt('Correo: ', { bold: true }), rt(email, { link: `mailto:${email}` })] } },
      { object: 'block', type: 'paragraph', paragraph: { rich_text: [rt('Teléfono: ', { bold: true }), rt(phone || '—')] } },
    ];
    if (message) {
      children.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: [rt('Mensaje:', { bold: true })] } });
      for (let i = 0; i < message.length; i += 1900) {
        children.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: [rt(message.slice(i, i + 1900))] } });
      }
    }
    if (fileRecords.length > 0) {
      children.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: [rt(`Archivos (${fileRecords.length}):`, { bold: true })] } });
      children.push(...fileRecords.map(buildFileBlock));
    }

    await appendChildren(toggle.id, children);
    return json({ success: true, count: fileRecords.length });
  } catch (err: any) {
    return json({ error: `Error al guardar el envío: ${err?.message || 'Error desconocido'}` }, 500);
  }
};
