interface Env {
  NOTION_CONTACT_KEY?: string;
  NOTION_TOKEN?: string;
}

const NOTION_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const MAX_FILE_SIZE = 95 * 1024 * 1024;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const notionSecret = env.NOTION_CONTACT_KEY || env.NOTION_TOKEN;
  if (!notionSecret) {
    return json({ error: 'El servicio de carga no está configurado.' }, 400);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return json({ error: 'No se pudo leer el formulario.' }, 400);
  }

  const file = formData.get('file') as File | null;
  if (!file) return json({ error: 'No se proporcionó ningún archivo.' }, 400);
  if (file.size > MAX_FILE_SIZE) {
    return json({ error: `"${file.name}" excede el límite de 95 MB por petición.` }, 413);
  }

  const contentType = file.type || 'application/octet-stream';
  const uploadName = file.name || 'archivo.bin';

  try {
    const createRes = await fetch(`${NOTION_BASE}/file_uploads`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${notionSecret}`,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ filename: uploadName, content_type: contentType }),
    });
    const upload = (await createRes.json()) as Record<string, any>;
    if (!createRes.ok || !upload.id) {
      throw new Error(upload?.message || 'No se pudo iniciar la subida en Notion.');
    }

    const buf = await file.arrayBuffer();
    const sendForm = new FormData();
    sendForm.append('file', new Blob([buf], { type: contentType }), uploadName);

    const sendUrl = upload.upload_url || `${NOTION_BASE}/file_uploads/${upload.id}/send`;
    const sendRes = await fetch(sendUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${notionSecret}`,
        'Notion-Version': NOTION_VERSION,
      },
      body: sendForm,
    });
    const sent = (await sendRes.json()) as Record<string, any>;
    if (!sendRes.ok || (sent.status !== 'uploaded' && sent.status !== 'complete')) {
      throw new Error(sent?.message || 'Error al transferir el archivo a Notion.');
    }

    return json({ success: true, id: upload.id, finalName: uploadName, extModified: false });
  } catch (err: any) {
    return json({ error: `Error al subir "${file.name}": ${err?.message || 'Error desconocido'}` }, 500);
  }
};
