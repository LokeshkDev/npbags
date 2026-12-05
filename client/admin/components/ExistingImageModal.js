'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icons';
import { getAdminMediaLibrary, deleteAdminMedia, resolveAdminImageUrl } from '../lib/api';

function formatFileSize(bytes) {
  const num = Number(bytes) || 0;
  if (!num) return '';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Reusable modal listing all previously uploaded images across R2, local uploads, and DB records.
 * Clicking an image immediately calls onSelect(url) and closes the modal.
 */
export function ExistingImageModal({
  isOpen,
  onClose,
  onSelect,
  selectedUrl = '',
  title = 'Select Existing Image'
}) {
  const [items, setItems] = useState([]);
  const [folders, setFolders] = useState([]);
  const [activeFolder, setActiveFolder] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [deletingUrl, setDeletingUrl] = useState('');
  const [previewItem, setPreviewItem] = useState(null);
  const [error, setError] = useState('');

  const loadImages = async (forceRefresh = false) => {
    setLoading(true);
    setError('');
    try {
      const data = await getAdminMediaLibrary({}, { bypassCache: forceRefresh });
      const list = Array.isArray(data?.items) ? data.items : [];
      const folderList = Array.isArray(data?.folders) ? data.folders : [];
      setItems(list);
      setFolders(folderList);
    } catch (err) {
      setError(err?.message || 'Failed to load uploaded images');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    loadImages(false);
  }, [isOpen]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (activeFolder !== 'all' && String(item.folder || '').toLowerCase() !== activeFolder.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        String(item.filename || '').toLowerCase().includes(q) ||
        String(item.folder || '').toLowerCase().includes(q) ||
        String(item.url || '').toLowerCase().includes(q)
      );
    });
  }, [items, activeFolder, search]);

  const handlePick = (url) => {
    if (!url) return;
    onSelect?.(url);
    onClose?.();
  };

  const handleDeleteImage = async (e, item) => {
    e.stopPropagation();
    if (!item || deletingUrl) return;
    const confirmed = confirm(
      `Delete "${item.filename}" permanently?\nThis will remove it from Cloudflare R2 and stored references.`
    );
    if (!confirmed) return;

    setDeletingUrl(item.url);
    setError('');
    try {
      await deleteAdminMedia({ url: item.url, key: item.key || '' });
      setItems((prev) => prev.filter((x) => x.url !== item.url));
    } catch (err) {
      setError(err?.message || 'Failed to delete image');
    } finally {
      setDeletingUrl('');
    }
  };

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={() => {
        setPreviewItem(null);
        onClose?.();
      }}
      title={title}
      fullScreen={false}
      maxWidth="80vw"
      maxHeight="80vh"
      height="80vh"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', height: '100%', minHeight: 0 }}>
        {/* Search + Refresh Bar */}
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="text"
            className="form-control"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search uploaded images by filename or folder..."
            style={{ flex: 1, minWidth: '220px', fontSize: '13px', padding: '8px 12px' }}
          />
          <button
            type="button"
            className="admin-btn admin-btn-outline"
            onClick={() => loadImages(true)}
            disabled={loading}
            style={{ fontSize: '12.5px', padding: '8px 14px', whiteSpace: 'nowrap' }}
          >
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>

        {/* Folder Filter Pills */}
        {folders.length > 0 && (
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setActiveFolder('all')}
              style={{
                padding: '5px 12px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                border: activeFolder === 'all' ? '1.5px solid #065935' : '1px solid #cbd5e1',
                background: activeFolder === 'all' ? '#065935' : '#ffffff',
                color: activeFolder === 'all' ? '#ffffff' : '#334155'
              }}
            >
              All ({items.length})
            </button>
            {folders.map((folder) => {
              const isSelected = activeFolder === folder;
              return (
                <button
                  key={folder}
                  type="button"
                  onClick={() => setActiveFolder(folder)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '999px',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textTransform: 'capitalize',
                    border: isSelected ? '1.5px solid #065935' : '1px solid #cbd5e1',
                    background: isSelected ? '#065935' : '#ffffff',
                    color: isSelected ? '#ffffff' : '#475569'
                  }}
                >
                  {folder}
                </button>
              );
            })}
          </div>
        )}

        {/* Content State */}
        {error && (
          <div style={{ padding: '12px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', color: '#b91c1c', fontSize: '13px', fontWeight: 600 }}>
            {error}
          </div>
        )}

        {loading && items.length === 0 ? (
          <div style={{ padding: '48px 16px', textAlign: 'center', color: '#64748b', fontSize: '13.5px' }}>
            Loading uploaded images...
          </div>
        ) : filteredItems.length === 0 ? (
          <div style={{ padding: '48px 16px', textAlign: 'center', color: '#64748b', fontSize: '13.5px', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
            No uploaded images found matching your filter.
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(144px, 1fr))',
              gap: '10px',
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              paddingRight: '4px',
              alignContent: 'start'
            }}
          >
            {filteredItems.map((item) => {
              const isCurrent = Boolean(selectedUrl && selectedUrl === item.url);
              const isDeleting = deletingUrl === item.url;
              const displaySrc = resolveAdminImageUrl(item.url);
              return (
                <div
                  key={item.url}
                  role="button"
                  tabIndex={0}
                  onClick={() => !isDeleting && handlePick(item.url)}
                  onKeyDown={(e) => {
                    if (!isDeleting && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      handlePick(item.url);
                    }
                  }}
                  title={`${item.filename} (${item.folder})`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '6px',
                    borderRadius: '10px',
                    background: isCurrent ? '#ecfdf5' : '#ffffff',
                    border: isCurrent ? '2px solid #059669' : '1px solid #e2e8f0',
                    cursor: isDeleting ? 'wait' : 'pointer',
                    textAlign: 'left',
                    opacity: isDeleting ? 0.6 : 1,
                    transition: 'border-color 0.15s ease, transform 0.12s ease'
                  }}
                >
                  <div
                    style={{
                      position: 'relative',
                      width: '100%',
                      aspectRatio: '1 / 1',
                      borderRadius: '6px',
                      overflow: 'hidden',
                      background: '#f1f5f9',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '6px'
                    }}
                  >
                    <img
                      src={displaySrc}
                      alt={item.filename}
                      loading="lazy"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      onError={(e) => {
                        e.currentTarget.style.opacity = '0.25';
                      }}
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewItem(item);
                      }}
                      title="Preview image"
                      aria-label={`Preview ${item.filename}`}
                      style={{
                        position: 'absolute',
                        top: '6px',
                        right: '6px',
                        width: '28px',
                        height: '28px',
                        borderRadius: '999px',
                        border: '1px solid rgba(255,255,255,0.45)',
                        background: 'rgba(15, 23, 42, 0.72)',
                        color: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      <Icon name="eye" size={14} />
                    </button>
                  </div>
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#1e293b',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      width: '100%'
                    }}
                  >
                    {item.filename}
                  </div>
                  <div
                    style={{
                      fontSize: '10px',
                      color: '#64748b',
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: '4px',
                      marginTop: '2px',
                      width: '100%'
                    }}
                  >
                    <span>{item.folder}</span>
                    {item.size ? <span>{formatFileSize(item.size)}</span> : null}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteImage(e, item)}
                    disabled={Boolean(deletingUrl)}
                    style={{
                      marginTop: '6px',
                      width: '100%',
                      padding: '4px 6px',
                      borderRadius: '6px',
                      border: '1px solid #fecaca',
                      background: '#fef2f2',
                      color: '#dc2626',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: deletingUrl ? 'not-allowed' : 'pointer'
                    }}
                  >
                    {isDeleting ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>

    {/* Nested Eye-Icon Image Preview Popup */}
    <Modal
      isOpen={Boolean(previewItem)}
      onClose={() => setPreviewItem(null)}
      title={previewItem?.filename || 'Image Preview'}
      fullScreen={false}
      maxWidth="580px"
    >
      {previewItem && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div
            style={{
              width: '100%',
              maxHeight: '64vh',
              borderRadius: '10px',
              overflow: 'hidden',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <img
              src={resolveAdminImageUrl(previewItem.url)}
              alt={previewItem.filename}
              style={{ width: '100%', maxHeight: '64vh', objectFit: 'contain', display: 'block' }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
              Folder: <span style={{ textTransform: 'capitalize', color: '#1e293b' }}>{previewItem.folder}</span>
              {previewItem.size ? ` · ${formatFileSize(previewItem.size)}` : ''}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setPreviewItem(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={() => {
                  const chosen = previewItem.url;
                  setPreviewItem(null);
                  handlePick(chosen);
                }}
              >
                Select This Image
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
    </>
  );
}

export default ExistingImageModal;
