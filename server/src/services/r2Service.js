const { S3Client, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const env = require('../config/env');

// Cloudflare R2 is fully S3-compatible:
// Endpoint: https://<ACCOUNT_ID>.r2.cloudflarestorage.com
// Credentials: R2 Access Key ID & Secret Access Key
const r2Config = {
  accountId: process.env.R2_ACCOUNT_ID,
  accessKeyId: process.env.R2_ACCESS_KEY_ID,
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  bucketName: process.env.R2_BUCKET_NAME,
  publicDomain: process.env.R2_PUBLIC_DOMAIN // e.g. https://pub-xxxx.r2.dev or https://cdn.yourdomain.com
};

const isR2Configured = Boolean(
  r2Config.accountId &&
  r2Config.accessKeyId &&
  r2Config.secretAccessKey &&
  r2Config.bucketName
);

let s3Client = null;

if (isR2Configured) {
  s3Client = new S3Client({
    region: 'auto',
    endpoint: `https://${r2Config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: r2Config.accessKeyId,
      secretAccessKey: r2Config.secretAccessKey
    }
  });
  console.log(`[Storage] Cloudflare R2 client initialized for bucket "${r2Config.bucketName}"`);
} else {
  console.log('[Storage] Cloudflare R2 credentials not configured. Falling back to local disk storage (/uploads).');
}

/**
 * Upload a file buffer or stream directly to Cloudflare R2
 * @param {Buffer} fileBuffer
 * @param {string} fileName - File key, e.g. products/172800-item.jpg
 * @param {string} mimeType - e.g. image/jpeg, image/png
 * @returns {Promise<string>} Public URL of the uploaded asset
 */
function buildPublicUrl(cleanKey) {
  if (r2Config.publicDomain) {
    const domain = r2Config.publicDomain.replace(/\/+$/, '');
    return `${domain}/${cleanKey}`;
  }
  return `https://${r2Config.bucketName}.${r2Config.accountId}.r2.cloudflarestorage.com/${cleanKey}`;
}

async function uploadToR2(fileBuffer, fileName, mimeType) {
  if (!isR2Configured || !s3Client) {
    throw new Error('Cloudflare R2 is not configured in .env');
  }

  const cleanKey = fileName.replace(/^\/+/, '');

  const command = new PutObjectCommand({
    Bucket: r2Config.bucketName,
    Key: cleanKey,
    Body: fileBuffer,
    ContentType: mimeType,
    CacheControl: 'public, max-age=31536000, immutable'
  });

  await s3Client.send(command);

  return buildPublicUrl(cleanKey);
}

/**
 * List uploaded image objects stored in the R2 bucket.
 * @param {object} options
 * @param {string} [options.prefix] Optional key prefix (e.g. 'products/')
 * @param {number} [options.maxKeys=500] Maximum keys to return across pages
 * @returns {Promise<Array<{key:string,url:string,filename:string,folder:string,size:number,lastModified:string|null,source:string}>>}
 */
async function listObjectsInR2({ prefix = '', maxKeys = 500 } = {}) {
  if (!isR2Configured || !s3Client) return [];
  const results = [];
  let continuationToken;
  const imageExtRegex = /\.(jpe?g|png|webp|gif|avif|svg|bmp)$/i;

  do {
    const remaining = Math.max(1, maxKeys - results.length);
    const command = new ListObjectsV2Command({
      Bucket: r2Config.bucketName,
      Prefix: prefix || undefined,
      MaxKeys: Math.min(1000, remaining),
      ContinuationToken: continuationToken
    });
    const response = await s3Client.send(command);
    const contents = Array.isArray(response?.Contents) ? response.Contents : [];

    for (const item of contents) {
      const cleanKey = String(item.Key || '').replace(/^\/+/, '');
      if (!cleanKey || cleanKey.endsWith('/')) continue;
      if (!imageExtRegex.test(cleanKey)) continue;
      const parts = cleanKey.split('/');
      const folder = parts.length > 1 ? parts[0] : 'general';
      const filename = parts[parts.length - 1] || cleanKey;
      results.push({
        key: cleanKey,
        url: buildPublicUrl(cleanKey),
        filename,
        folder,
        size: Number(item.Size) || 0,
        lastModified: item.LastModified ? new Date(item.LastModified).toISOString() : null,
        source: 'r2'
      });
      if (results.length >= maxKeys) break;
    }

    continuationToken = response?.IsTruncated && results.length < maxKeys
      ? response.NextContinuationToken
      : undefined;
  } while (continuationToken);

  return results;
}

function extractR2Key(fileUrlOrKey) {
  if (!fileUrlOrKey || typeof fileUrlOrKey !== 'string') return '';
  let key = fileUrlOrKey.trim();
  if (!key) return '';

  if (key.startsWith('http://') || key.startsWith('https://')) {
    try {
      const url = new URL(key);
      key = url.pathname.replace(/^\/+/, '');
      if (r2Config.bucketName && key.startsWith(`${r2Config.bucketName}/`)) {
        key = key.slice(r2Config.bucketName.length + 1);
      }
    } catch (e) {
      return '';
    }
  } else {
    key = key.replace(/^\/+/, '');
  }

  return key;
}

/**
 * Delete a file from Cloudflare R2 by URL or key
 * @param {string} fileUrlOrKey
 * @returns {Promise<{deleted:boolean,key:string|null,reason?:string}>}
 */
async function deleteFromR2(fileUrlOrKey) {
  if (!isR2Configured || !s3Client || !fileUrlOrKey) {
    return { deleted: false, key: null, reason: !fileUrlOrKey ? 'missing_key' : 'r2_not_configured' };
  }

  try {
    const key = extractR2Key(fileUrlOrKey);
    if (!key) {
      return { deleted: false, key: null, reason: 'invalid_key' };
    }

    const command = new DeleteObjectCommand({
      Bucket: r2Config.bucketName,
      Key: key
    });

    await s3Client.send(command);
    return { deleted: true, key };
  } catch (err) {
    console.error(`[Storage R2] Failed to delete file ${fileUrlOrKey}:`, err.message);
    return { deleted: false, key: extractR2Key(fileUrlOrKey) || null, error: err.message };
  }
}

module.exports = {
  isR2Configured,
  r2Config,
  buildPublicUrl,
  extractR2Key,
  uploadToR2,
  listObjectsInR2,
  deleteFromR2
};

