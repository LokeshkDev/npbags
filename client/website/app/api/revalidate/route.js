import { revalidatePath, revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';

const DEFAULT_TAGS = ['cms', 'categories', 'banners', 'products', 'settings'];
const STOREFRONT_PATHS = ['/', '/shop', '/categories', '/mens', '/womens', '/boys', '/girls', '/kids'];

export async function POST(request) {
  const configuredSecret = process.env.REVALIDATE_SECRET;
  if (configuredSecret) {
    const incomingSecret = request.headers.get('x-revalidate-secret') || '';
    if (incomingSecret !== configuredSecret) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }
  }

  let body = {};
  try {
    body = await request.json();
  } catch (_) {}

  const tags = Array.isArray(body?.tags) && body.tags.length > 0 ? body.tags : DEFAULT_TAGS;
  tags.forEach((tag) => {
    if (typeof tag === 'string' && tag.trim()) {
      revalidateTag(tag.trim());
    }
  });

  revalidatePath('/', 'layout');
  STOREFRONT_PATHS.forEach((p) => revalidatePath(p));

  return NextResponse.json({ success: true, revalidated: tags });
}
