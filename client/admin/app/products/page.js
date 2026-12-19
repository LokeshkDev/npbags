'use client';

import React, { useState, useEffect, useRef, useMemo, useDeferredValue } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Sidebar } from '../../components/Sidebar';
import { Topbar } from '../../components/Topbar';
import { PaginationBar, usePagination } from '../../components/PaginationBar';
import { Icon } from '../../components/Icons';

const Modal = dynamic(() => import('../../components/Modal').then((m) => m.Modal), { ssr: false });
const ImageUploader = dynamic(() => import('../../components/ImageUploader').then((m) => m.ImageUploader), { ssr: false });
const CameraButton = dynamic(() => import('../../components/CameraButton').then((m) => m.CameraButton), { ssr: false });
const ExistingImageButton = dynamic(() => import('../../components/ExistingImageButton').then((m) => m.ExistingImageButton), { ssr: false });
import {
  getAdminProducts,
  getAdminProductById,
  createAdminProduct,
  updateAdminProduct,
  deleteAdminProduct,
  duplicateAdminProduct,
  deleteProductImage,
  replaceProductImage,
  setPrimaryProductImage,
  uploadProductGalleryImage,
  uploadCMSMedia,
  getAdminCategories,
  getProductBarcodes,
  generateProductBarcodes,
  deleteBarcode,
  scanPurchaseBarcode,
  getAdminProductPurchaseRateHistory,
  getAdminBranches,
  getAdminBranchStocks,
  updateAdminBranchProductStock,
  getAdminBrands,
  createAdminBrand,
  updateAdminBrand,
  deleteAdminBrand
} from '../../lib/api';
import { useAdminAuth } from '../../lib/auth';
import useScannerInput from '../../hooks/useScannerInput';
import { getCleanBarcodeSVG } from '../../lib/labelDisplay';
import { lazyPrintBarcodeLabels } from '../../lib/lazyPrint';
import { extractScanCode } from '../../lib/scanCodeUtils';

const VariantImageColorPickerModal = dynamic(
  () => import('../../components/VariantImageColorPickerModal').then((m) => m.VariantImageColorPickerModal),
  { ssr: false }
);
const JewelleryLabelControls = dynamic(
  () => import('../../components/JewelleryLabelControls').then((m) => m.JewelleryLabelControls),
  { ssr: false }
);
const JewelleryStickerPreview = dynamic(
  () => import('../../components/JewelleryStickerPreview').then((m) => m.JewelleryStickerPreview),
  { ssr: false }
);
const NormalLabelControls = dynamic(
  () => import('../../components/NormalLabelControls').then((m) => m.NormalLabelControls),
  { ssr: false }
);

const toDateInput = (value) => {
  if (!value) return '';
  const formatLocal = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };
  if (value instanceof Date) return formatLocal(value);
  const str = String(value);
  if (str.includes('T')) {
    const date = new Date(str);
    if (!Number.isNaN(date.getTime())) return formatLocal(date);
  }
  return str.slice(0, 10);
};

export default function AdminProductsPage() {
  const { adminUser } = useAdminAuth();
  const isSuperAdmin = Boolean(adminUser && adminUser.role === 'admin' && (!adminUser.branch_id || Number(adminUser.branch_id) <= 1));
  const userBranchId = adminUser?.branch_id ? String(adminUser.branch_id) : '';

  const [branches, setBranches] = useState([]);
  const [activeCatalogBranchId, setActiveCatalogBranchId] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [branchStockQty, setBranchStockQty] = useState('0');
  const [isBranchActive, setIsBranchActive] = useState(false);
  const [isUpdatingBranchStock, setIsUpdatingBranchStock] = useState(false);

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedExistingCoverUrl, setSelectedExistingCoverUrl] = useState('');
  const [selectedFilePreviewUrl, setSelectedFilePreviewUrl] = useState('');
  const [colorPickerVariantIdx, setColorPickerVariantIdx] = useState(null);
  const [previewImageModal, setPreviewImageModal] = useState(null);
  const [productImages, setProductImages] = useState([]);

  useEffect(() => {
    if (!selectedFile || typeof selectedFile === 'string') {
      setSelectedFilePreviewUrl('');
      return undefined;
    }
    const objUrl = URL.createObjectURL(selectedFile);
    setSelectedFilePreviewUrl(objUrl);
    return () => {
      try {
        URL.revokeObjectURL(objUrl);
      } catch {}
    };
  }, [selectedFile]);
  const [variants, setVariants] = useState([]);
  const [isUploadingVariantIndex, setIsUploadingVariantIndex] = useState(null);
  const [detectingVariantIdx, setDetectingVariantIdx] = useState(null);
  const [isUploadingGallery, setIsUploadingGallery] = useState(false);
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [pendingAddCategory, setPendingAddCategory] = useState(null);
  const [vendorBillContext, setVendorBillContext] = useState(null);

  // Barcode scan capture in Add Product modal
  const [scanCode, setScanCode] = useState('');
  const [scanLoading, setScanLoading] = useState(false);
  const [scanStatus, setScanStatus] = useState(null);
  const [detectedProduct, setDetectedProduct] = useState(null);

  // Filter & sorting states
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [brandFilter, setBrandFilter] = useState('all');
  const [genderFilter, setGenderFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState('all');
  const [badgeFilter, setBadgeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');

  // Barcode management in edit modal
  const [editingProductBarcodes, setEditingProductBarcodes] = useState([]);
  const [loadingProductBarcodes, setLoadingProductBarcodes] = useState(false);
  const [generatingProductBarcodes, setGeneratingProductBarcodes] = useState(false);
  const [purchaseRateHistory, setPurchaseRateHistory] = useState([]);
  const [loadingPurchaseRateHistory, setLoadingPurchaseRateHistory] = useState(false);

  // Barcode quick view details popup
  const [barcodePopupProduct, setBarcodePopupProduct] = useState(null);
  const [popupBarcodes, setPopupBarcodes] = useState([]);
  const [loadingPopupBarcodes, setLoadingPopupBarcodes] = useState(false);
  const [barcodeStickerFormat, setBarcodeStickerFormat] = useState('normal_35x25');

  const galleryFileInputRef = useRef(null);
  const replaceFileInputRef = useRef(null);
  const [replacingImageId, setReplacingImageId] = useState(null);

  // Brands management state
  const [brandsList, setBrandsList] = useState([]);
  const [loadingBrands, setLoadingBrands] = useState(false);
  const [isBrandModalOpen, setIsBrandModalOpen] = useState(false);
  const [brandInputName, setBrandInputName] = useState('');
  const [editingBrandId, setEditingBrandId] = useState(null);
  const [savingBrand, setSavingBrand] = useState(false);
  const [brandSearchQuery, setBrandSearchQuery] = useState('');
  const brandInputRef = useRef(null);

  const [formData, setFormData] = useState({
    name: '',
    slug: '',
    barcode: '',
    brand: '',
    category_id: '',
    gender: 'none',
    price: '',
    sale_price: '',
    badge: '',
    tagline: '',
    description: '',
    materials: '',
    care_instructions: '',
    dimension_w: '',
    dimension_h: '',
    dimension_l: '',
    dimensions: '',
    shipping_info: '',
    seo_title: '',
    seo_description: '',
    seo_keywords: '',
    is_featured: true,
    is_new_arrival: false,
    is_best_selling: false,
    is_active: true,
    is_online: true,
    vendor_id: '',
    purchase_price: '',
    purchased_rate: '',
    mrp: '',
    gst_type: 'exclusive',
    gst_rate: '18',
    landing_cost: '',
    purchase_margin: '',
    landing_margin: ''
  });

  const generateSlug = (val) => {
    return (val || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
  };

  const autoGenerateSeo = (currentForm = formData) => {
    const name = (currentForm.name || '').trim();
    const desc = (currentForm.description || currentForm.tagline || '').trim();
    const cat = categories.find(c => String(c.id) === String(currentForm.category_id));
    const catName = cat ? cat.name : '';

    const seoTitle = name ? `${name} | NP Grand Shopping` : '';

    let seoDesc = '';
    if (desc) {
      const plain = desc.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
      seoDesc = plain.length > 155 ? `${plain.substring(0, 152)}...` : plain;
    } else if (name) {
      seoDesc = `Buy ${name} online at NP Grand Shopping. Premium quality with fast delivery across India.`;
    }

    const kw = new Set();
    if (name) {
      name.toLowerCase().split(/\s+/).forEach(w => {
        const clean = w.replace(/[^a-z0-9]/g, '');
        if (clean.length > 2 && !['the', 'and', 'for', 'with', 'all'].includes(clean)) kw.add(clean);
      });
    }
    if (catName) kw.add(catName.toLowerCase());
    if (currentForm.badge) kw.add(currentForm.badge.toLowerCase());
    if (currentForm.materials) {
      currentForm.materials.toLowerCase().split(/[,&]/).forEach(m => {
        const clean = m.trim().replace(/[^a-z0-9 ]/g, '');
        if (clean.length > 2) kw.add(clean);
      });
    }
    kw.add('np grand');
    kw.add('online shopping');

    return {
      seo_title: seoTitle,
      seo_description: seoDesc,
      seo_keywords: Array.from(kw).slice(0, 12).join(', ')
    };
  };

  // Helper to dynamically calculate costing, margins, and landing costs (Purchase Margin includes GST %)
  const computeProductCosting = ({ purchase_price, mrp, price, sale_price, gst_type, gst_rate }) => {
    const pPrice = parseFloat(purchase_price) || 0;
    const mrpVal = parseFloat(mrp) || 0;
    const sellPrice = parseFloat(sale_price || price) || 0;
    const rate = parseFloat(gst_rate) || 0;

    // Landing Cost: If exclusive, landing cost = purchase price * (1 + rate / 100); if inclusive, landing cost = purchase price
    let landing = pPrice;
    if (gst_type === 'exclusive' && rate > 0 && pPrice > 0) {
      landing = Math.round(pPrice * (1 + rate / 100) * 100) / 100;
    }

    // Purchase Margin % INCLUDING GST %:
    // When buying, the actual purchase cost paid to vendor includes the GST % (landing cost).
    // Purchase Margin % = ((MRP - Purchase Cost with GST) / MRP) * 100
    const purchaseCostWithGst = landing;
    const targetMrp = mrpVal > 0 ? mrpVal : sellPrice;
    let pMargin = 0;
    if (targetMrp > 0 && purchaseCostWithGst > 0) {
      pMargin = Math.round(((targetMrp - purchaseCostWithGst) / targetMrp) * 100 * 10) / 10;
    }

    // Landing Margin % (Net Profit %) = ((Selling Price - Landing Cost) / Selling Price) * 100
    let lMargin = 0;
    if (sellPrice > 0 && landing > 0) {
      lMargin = Math.round(((sellPrice - landing) / sellPrice) * 100 * 10) / 10;
    }

    return {
      landing_cost: landing > 0 ? String(landing) : '',
      purchase_margin: pMargin !== 0 ? String(pMargin) : '',
      landing_margin: lMargin !== 0 ? String(lMargin) : ''
    };
  };

  const updateCostingFields = (changedFields) => {
    setFormData(prev => {
      const next = { ...prev, ...changedFields };
      const costing = computeProductCosting(next);
      next.landing_cost = costing.landing_cost;
      next.purchase_margin = costing.purchase_margin;
      next.landing_margin = costing.landing_margin;
      return next;
    });
  };

  const loadBrands = async () => {
    setLoadingBrands(true);
    try {
      const res = await getAdminBrands();
      let list = [];
      if (Array.isArray(res)) {
        list = res;
      } else if (res && Array.isArray(res.data)) {
        list = res.data;
      } else if (res && Array.isArray(res.brands)) {
        list = res.brands;
      }
      if (Array.isArray(list)) {
        setBrandsList(list);
      }
    } catch (err) {
      console.warn('Failed to load brands:', err);
    } finally {
      setLoadingBrands(false);
    }
  };

  const openBrandModal = (brandToEdit = null) => {
    if (brandToEdit && typeof brandToEdit === 'object') {
      setEditingBrandId(brandToEdit.id);
      setBrandInputName(brandToEdit.name || '');
    } else if (typeof brandToEdit === 'string' && brandToEdit.trim()) {
      setEditingBrandId(null);
      setBrandInputName(brandToEdit.trim());
    } else {
      setEditingBrandId(null);
      setBrandInputName('');
    }
    setBrandSearchQuery('');
    setIsBrandModalOpen(true);
    loadBrands();
  };

  useEffect(() => {
    if (isBrandModalOpen) {
      loadBrands();
    }
  }, [isBrandModalOpen]);

  const handleSaveBrand = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const clean = String(brandInputName || '').trim();
    if (!clean) {
      alert('Please enter a brand name.');
      return;
    }
    setSavingBrand(true);
    try {
      if (editingBrandId) {
        await updateAdminBrand(editingBrandId, { name: clean });
        const oldBrand = brandsList.find(b => String(b.id) === String(editingBrandId));
        const oldName = oldBrand ? oldBrand.name : '';
        if (formData.brand && oldName && formData.brand.toLowerCase() === oldName.toLowerCase()) {
          setFormData(prev => ({ ...prev, brand: clean }));
        }
        if (brandFilter && oldName && brandFilter.toLowerCase() === oldName.toLowerCase()) {
          setBrandFilter(clean);
        }
        setBrandsList(prev => prev.map(b => String(b.id) === String(editingBrandId) ? { ...b, name: clean } : b));
        if (oldName) {
          setProducts(prev => prev.map(p => String(p.brand || '').toLowerCase() === oldName.toLowerCase() ? { ...p, brand: clean } : p));
        }
      } else {
        const created = await createAdminBrand({ name: clean });
        // Auto-select the newly added brand in the form
        setFormData(prev => ({ ...prev, brand: clean }));
        const newObj = (created && created.id)
          ? created
          : { id: Date.now(), name: clean, is_active: 1, product_count: 0 };
        setBrandsList(prev => {
          const filtered = prev.filter(b => String(b.name).toLowerCase() !== clean.toLowerCase());
          return [...filtered, newObj].sort((a, b) => a.name.localeCompare(b.name));
        });
      }
      setBrandInputName('');
      setEditingBrandId(null);
      await loadBrands();
    } catch (err) {
      alert(err.message || 'Failed to save brand');
    } finally {
      setSavingBrand(false);
    }
  };

  const handleDeleteBrand = async (brandItem) => {
    if (!brandItem || !brandItem.id) return;
    const brandName = String(brandItem.name || '').trim();
    if (!window.confirm(`Delete brand "${brandName}"?`)) return;
    try {
      await deleteAdminBrand(brandItem.id);
      if (formData.brand && formData.brand.toLowerCase() === brandName.toLowerCase()) {
        setFormData(prev => ({ ...prev, brand: '' }));
      }
      if (brandFilter && brandFilter.toLowerCase() === brandName.toLowerCase()) {
        setBrandFilter('all');
      }
      if (editingBrandId === brandItem.id) {
        setEditingBrandId(null);
        setBrandInputName('');
      }
      setBrandsList(prev => prev.filter(b => String(b.id) !== String(brandItem.id) && String(b.name).toLowerCase() !== brandName.toLowerCase()));
      setProducts(prev => prev.map(p => String(p.brand || '').toLowerCase() === brandName.toLowerCase() ? { ...p, brand: '' } : p));
      await loadBrands();
    } catch (err) {
      alert(err.message || 'Failed to delete brand');
    }
  };

  const mainBranchObj = useMemo(() => {
    return branches.find(b => String(b.code || '').toUpperCase() === 'MAIN' || Number(b.id) === 1) || branches[0] || { id: 1, name: 'Main Store', code: 'MAIN' };
  }, [branches]);

  const effectiveCatalogBranchId = !isSuperAdmin && userBranchId
    ? userBranchId
    : (activeCatalogBranchId || String(mainBranchObj?.id || 1));

  const isViewingRegionalTab = Boolean(
    effectiveCatalogBranchId &&
    mainBranchObj?.id &&
    String(effectiveCatalogBranchId) !== String(mainBranchObj.id)
  );

  const loadData = (branchOverride = null) => {
    const targetBranch = branchOverride || effectiveCatalogBranchId;
    const params = { limit: 1000, status: 'all' };
    if (targetBranch && targetBranch !== 'all') {
      params.branch_id = targetBranch;
    }
    getAdminProducts(params)
      .then(data => {
        const list = data?.products || (Array.isArray(data) ? data : []);
        setProducts(Array.isArray(list) ? list : []);
      })
      .catch(() => {});

    getAdminCategories()
      .then(data => {
        if (Array.isArray(data)) setCategories(data);
      })
      .catch(() => {});

    loadBrands();
  };

  const handleToggleProductStatus = async (p, field) => {
    const isActField = field === 'is_active';
    const currentVal = isActField
      ? (Number(p.is_active) === 1 || p.is_active === true)
      : (Number(p.is_online) === 1 || p.is_online === true || p.is_online === null || p.is_online === undefined);
    const nextVal = !currentVal;

    // Optimistically update local state
    setProducts(prev => prev.map(item => item.id === p.id ? { ...item, [field]: nextVal ? 1 : 0 } : item));

    try {
      const data = new FormData();
      data.set(field, nextVal ? '1' : '0');
      await updateAdminProduct(p.id, data);
    } catch (err) {
      alert(`Failed to update ${field === 'is_active' ? 'Active' : 'Online'} status: ${err.message || 'Server error'}`);
      loadData();
    }
  };

  // Load branches dynamically and default Super Admin tab to Main Store (code = MAIN)
  useEffect(() => {
    getAdminBranches()
      .then(res => {
        if (res && Array.isArray(res.branches)) {
          setBranches(res.branches);
          const mainBr = res.branches.find(b => String(b.code || '').toUpperCase() === 'MAIN') || res.branches[0];
          const regional = res.branches.find(b => String(b.code || '').toUpperCase() !== 'MAIN') || mainBr;
          setActiveCatalogBranchId(prev => prev || (!isSuperAdmin && userBranchId ? userBranchId : String(mainBr?.id || 1)));
          if (regional) {
            setSelectedBranchId(prev => prev || String(regional.id));
          }
        }
      })
      .catch(err => console.warn('Failed to load branches:', err));
  }, [isSuperAdmin, userBranchId]);

  const selectedBranchObj = useMemo(() => {
    return branches.find(b => String(b.id) === String(selectedBranchId)) || branches.find(b => String(b.code || '').toUpperCase() !== 'MAIN') || { id: Number(selectedBranchId) || 0, name: 'Regional Branch', code: '' };
  }, [branches, selectedBranchId]);

  const handleBranchSelectChange = (branchId) => {
    setSelectedBranchId(branchId);
    if (editingProduct) {
      const activeBranchStocks = Array.isArray(editingProduct.branch_stocks) ? editingProduct.branch_stocks : [];
      const currentBranchStock = activeBranchStocks.find(bs => String(bs.branch_id) === String(branchId));
      if (currentBranchStock) {
        setBranchStockQty(String(currentBranchStock.stock ?? 0));
        setIsBranchActive(Number(currentBranchStock.is_active) === 1);
      } else {
        getAdminBranchStocks(branchId)
          .then(res => {
            const list = res?.stocks || (Array.isArray(res) ? res : []);
            const match = list.find(s => String(s.product_id) === String(editingProduct.id));
            if (match) {
              setBranchStockQty(String(match.stock ?? 0));
              setIsBranchActive(Number(match.is_active) === 1);
            } else {
              setBranchStockQty('0');
              setIsBranchActive(false);
            }
          })
          .catch(() => {
            setBranchStockQty('0');
            setIsBranchActive(false);
          });
      }

      // Update variant branch stocks for newly selected branch
      setVariants(prev => prev.map(v => {
        const bStockObj = Array.isArray(v.branch_stocks) ? v.branch_stocks.find(bs => String(bs.branch_id) === String(branchId)) : null;
        return {
          ...v,
          branch_stock: bStockObj ? bStockObj.stock : 0
        };
      }));
    }
  };

  const handleQuickUpdateBranchStock = async () => {
    if (!editingProduct?.id || !selectedBranchId) return;
    setIsUpdatingBranchStock(true);
    try {
      await updateAdminBranchProductStock(selectedBranchId, editingProduct.id, {
        stock: parseInt(branchStockQty, 10) || 0,
        is_active: isBranchActive ? 1 : 0,
        variants: variants.map(v => ({ id: v.id, branch_stock: parseInt(v.branch_stock, 10) || 0 }))
      });
      setEditingProduct(prev => {
        if (!prev) return null;
        const oldList = Array.isArray(prev.branch_stocks) ? prev.branch_stocks : [];
        const updated = oldList.filter(bs => String(bs.branch_id) !== String(selectedBranchId));
        const branchObj = branches.find(b => String(b.id) === String(selectedBranchId));
        updated.push({
          branch_id: Number(selectedBranchId),
          branch_name: branchObj?.name || 'Regional Branch',
          branch_code: branchObj?.code || '',
          product_id: prev.id,
          stock: parseInt(branchStockQty, 10) || 0,
          is_active: isBranchActive ? 1 : 0
        });
        return { ...prev, branch_stocks: updated };
      });
      setVariants(prev => prev.map(v => {
        const existingStocks = Array.isArray(v.branch_stocks) ? v.branch_stocks : [];
        const filtered = existingStocks.filter(bs => String(bs.branch_id) !== String(selectedBranchId));
        filtered.push({ branch_id: Number(selectedBranchId), stock: parseInt(v.branch_stock, 10) || 0 });
        return { ...v, branch_stocks: filtered };
      }));
      alert(`✅ Branch stock & visibility updated for ${branches.find(b => String(b.id) === String(selectedBranchId))?.name || 'branch'}! (Active in branch: ${isBranchActive ? 'Yes' : 'No'})`);
      loadData();
    } catch (err) {
      alert(`Failed to update branch stock: ${err.message || 'Server error'}`);
    } finally {
      setIsUpdatingBranchStock(false);
    }
  };

  useEffect(() => {
    if (!adminUser) return;
    loadData(effectiveCatalogBranchId);
    const handleRefresh = () => {
      loadData(effectiveCatalogBranchId);
    };
    window.addEventListener('np_inventory_updated', handleRefresh);
    window.addEventListener('np_product_updated', handleRefresh);
    return () => {
      window.removeEventListener('np_inventory_updated', handleRefresh);
      window.removeEventListener('np_product_updated', handleRefresh);
    };
  }, [effectiveCatalogBranchId, Boolean(adminUser)]);

  // Read "Add Product" intent coming from Categories page or Vendor Purchase Bill
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('add') === '1') {
      setPendingAddCategory(params.get('category_id') || '');
    } else if (params.get('from') === 'vendor_bill') {
      const vId = params.get('vendor_id') || '';
      const pName = params.get('product_name') || '';
      const bCode = params.get('barcode') || '';
      const urlBranchId = params.get('branch_id') || '';
      if (urlBranchId) {
        setActiveCatalogBranchId(urlBranchId);
        setSelectedBranchId(urlBranchId);
      }
      setVendorBillContext({ vendor_id: vId, product_name: pName, barcode: bCode, branch_id: urlBranchId });
      openAddModal(null, { vendor_id: vId, name: pName, barcode: bCode, branch_id: urlBranchId });
      if (bCode) {
        setTimeout(() => {
          handleBarcodeScanned(bCode);
        }, 200);
      }
    }
  }, []);

  // Open the Add Product modal once categories are ready, then clean the URL
  useEffect(() => {
    if (pendingAddCategory === null) return;
    if (pendingAddCategory && categories.length === 0) return;
    openAddModal(pendingAddCategory || null);
    setPendingAddCategory(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/products');
    }
  }, [pendingAddCategory, categories]);


  const openAddModal = (presetCategoryId = null, extraDefaults = {}) => {
    setEditingProduct(null);
    setProductImages([]);
    setScanCode(extraDefaults.barcode || '');
    setScanStatus(null);
    setDetectedProduct(null);
    setScanLoading(false);
    setVariants([
      {
        color_name: 'Standard',
        color_hex: '#111827',
        model_name: '',
        size_name: '',
        stock_quantity: 0,
        branch_stock: 0,
        image_url: '',
        sku: '',
        barcode: extraDefaults.barcode || '',
        mrp: '',
        price: '',
        sale_price: ''
      }
    ]);
    const presetCat = presetCategoryId
      ? categories.find(c => String(c.id) === String(presetCategoryId))
      : null;
    const firstCat = presetCat || categories[0];
    const createBranchId = extraDefaults.branch_id || effectiveCatalogBranchId;
    const isRegionalCreate = Boolean(
      createBranchId && mainBranchObj?.id && String(createBranchId) !== String(mainBranchObj.id)
    );
    setFormData({
      name: extraDefaults.name || '',
      slug: extraDefaults.name ? extraDefaults.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') : '',
      barcode: extraDefaults.barcode || '',
      brand: extraDefaults.brand || '',
      category_id: firstCat?.id || '',
      gender: firstCat?.gender || 'none',
      price: '',
      sale_price: '',
      badge: '',
      tagline: '',
      description: '',
      materials: '',
      care_instructions: '',
      dimension_w: '',
      dimension_h: '',
      dimension_l: '',
      dimensions: '',
      shipping_info: '',
      manufacturing_date: '',
      expiry_date: '',
      seo_title: '',
      seo_description: '',
      seo_keywords: '',
      is_featured: !isRegionalCreate,
      is_new_arrival: false,
      is_best_selling: false,
      is_active: true,
      is_online: !isRegionalCreate,
      vendor_id: extraDefaults.vendor_id || '',
      purchase_price: '',
      purchased_rate: '',
      mrp: '',
      gst_type: 'exclusive',
      gst_rate: '18',
      landing_cost: '',
      purchase_margin: '',
      landing_margin: ''
    });
    setBranchStockQty('0');
    setIsBranchActive(isRegionalCreate);
    setSelectedFile(null);
    setSelectedExistingCoverUrl('');
    setModalOpen(true);
  };

  const handleDimensionChange = (field, val) => {
    const nextFormData = { ...formData, [field]: val };
    const w = parseFloat(field === 'dimension_w' ? val : formData.dimension_w);
    const h = parseFloat(field === 'dimension_h' ? val : formData.dimension_h);
    const l = parseFloat(field === 'dimension_l' ? val : formData.dimension_l);

    if (!isNaN(w) && !isNaN(h) && !isNaN(l) && w > 0 && h > 0 && l > 0) {
      const wInch = (w / 2.54).toFixed(1);
      const hInch = (h / 2.54).toFixed(1);
      const lInch = (l / 2.54).toFixed(1);
      nextFormData.dimensions = `${hInch}" H x ${wInch}" W x ${lInch}" D`;
    } else {
      const parts = [];
      if (!isNaN(h) && h > 0) parts.push(`${(h / 2.54).toFixed(1)}" H`);
      if (!isNaN(w) && w > 0) parts.push(`${(w / 2.54).toFixed(1)}" W`);
      if (!isNaN(l) && l > 0) parts.push(`${(l / 2.54).toFixed(1)}" D`);
      if (parts.length > 0) {
        nextFormData.dimensions = parts.join(' x ');
      }
    }
    setFormData(nextFormData);
  };

  const openEditModal = async (p) => {
    setEditingProduct(p);
    setScanCode('');
    setScanStatus(null);
    setDetectedProduct(null);
    setScanLoading(false);
    const targetBranchId = !isSuperAdmin && userBranchId
      ? userBranchId
      : (isViewingRegionalTab ? effectiveCatalogBranchId : (selectedBranchId || effectiveCatalogBranchId));
    if (isSuperAdmin && isViewingRegionalTab) {
      setSelectedBranchId(effectiveCatalogBranchId);
    }
    const activeBranchStocks = Array.isArray(p.branch_stocks) ? p.branch_stocks : [];
    const currentBranchStock = activeBranchStocks.find(bs => String(bs.branch_id) === String(targetBranchId));
    if (currentBranchStock) {
      setBranchStockQty(String(currentBranchStock.stock ?? 0));
      setIsBranchActive(Number(currentBranchStock.is_active) === 1);
    } else {
      setBranchStockQty('0');
      setIsBranchActive(false);
    }

    const defaultSeoTitle = p.seo_title || (p.name ? `${p.name} | NP Grand Shopping` : '');
    const defaultSeoDesc = p.seo_description || (p.description ? p.description.slice(0, 155) : (p.name ? `Buy ${p.name} online at NP Grand Shopping.` : ''));
    const defaultSeoKw = p.seo_keywords || (p.name ? p.name.toLowerCase().split(/\s+/).filter(w => w.length > 2).join(', ') : '');

    const initialCosting = computeProductCosting({
      purchase_price: p.purchase_price,
      mrp: p.mrp || p.price,
      price: p.price,
      sale_price: p.sale_price,
      gst_type: p.gst_type || 'exclusive',
      gst_rate: p.gst_rate !== null && p.gst_rate !== undefined ? p.gst_rate : '18'
    });

    setFormData({
      name: p.name || '',
      slug: p.slug || p.id || '',
      barcode: '',
      brand: p.brand || '',
      category_id: p.category_id || '',
      gender: p.gender || 'none',
      price: p.price || '',
      sale_price: p.sale_price || '',
      badge: p.badge || '',
      tagline: p.tagline || '',
      description: p.description || '',
      materials: p.materials || '',
      care_instructions: p.care_instructions || '',
      dimension_w: p.dimension_w !== null && p.dimension_w !== undefined ? p.dimension_w : '',
      dimension_h: p.dimension_h !== null && p.dimension_h !== undefined ? p.dimension_h : '',
      dimension_l: p.dimension_l !== null && p.dimension_l !== undefined ? p.dimension_l : '',
      dimensions: p.dimensions || '',
      shipping_info: p.shipping_info || '',
      manufacturing_date: toDateInput(p.manufacturing_date),
      expiry_date: toDateInput(p.expiry_date),
      seo_title: defaultSeoTitle,
      seo_description: defaultSeoDesc,
      seo_keywords: defaultSeoKw,
      is_featured: Boolean(p.is_featured),
      is_new_arrival: Boolean(p.is_new_arrival),
      is_best_selling: Boolean(p.is_best_selling),
      is_active: p.is_active !== undefined && p.is_active !== null ? Boolean(Number(p.is_active)) : true,
      is_online: p.is_online !== undefined && p.is_online !== null ? Boolean(Number(p.is_online)) : true,
      vendor_id: p.vendor_id ? String(p.vendor_id) : '',
      purchase_price: p.purchase_price !== null && p.purchase_price !== undefined ? String(p.purchase_price) : '',
      purchased_rate: p.purchased_rate !== null && p.purchased_rate !== undefined ? String(p.purchased_rate) : '',
      mrp: p.mrp !== null && p.mrp !== undefined ? String(p.mrp) : (p.price ? String(p.price) : ''),
      gst_type: p.gst_type || 'exclusive',
      gst_rate: p.gst_rate !== null && p.gst_rate !== undefined ? String(p.gst_rate) : '18',
      landing_cost: initialCosting.landing_cost || (p.landing_cost !== null && p.landing_cost !== undefined ? String(p.landing_cost) : ''),
      purchase_margin: initialCosting.purchase_margin || (p.purchase_margin !== null && p.purchase_margin !== undefined ? String(p.purchase_margin) : ''),
      landing_margin: initialCosting.landing_margin || (p.landing_margin !== null && p.landing_margin !== undefined ? String(p.landing_margin) : '')
    });

    // Populate variants
    if (Array.isArray(p.variants) && p.variants.length > 0) {
      setVariants(p.variants.map(v => {
        const bStockObj = Array.isArray(v.branch_stocks) ? v.branch_stocks.find(bs => String(bs.branch_id) === String(targetBranchId)) : null;
        return {
          id: v.id,
          color_name: v.color_name || 'Standard',
          color_hex: v.color_hex || '#111827',
          model_name: v.model_name || '',
          size_name: (v.size_name && v.size_name.toLowerCase() !== 'standard' && v.size_name.toLowerCase() !== 'one size') ? v.size_name : '',
          stock_quantity: v.stock_quantity !== undefined ? v.stock_quantity : 0,
          branch_stock: bStockObj ? (bStockObj.stock ?? 0) : (v.branch_stock !== undefined ? v.branch_stock : 0),
          branch_stocks: v.branch_stocks || [],
          sku: v.sku || '',
          image_url: v.image_url || '',
          barcode: v.barcode || '',
          purchase_price: v.purchase_price !== null && v.purchase_price !== undefined ? String(v.purchase_price) : (p.purchased_rate || p.purchase_price ? String(p.purchased_rate || p.purchase_price) : ''),
          mrp: v.mrp !== null && v.mrp !== undefined ? String(v.mrp) : (p.mrp ? String(p.mrp) : ''),
          price: v.price !== null && v.price !== undefined ? String(v.price) : (p.price ? String(p.price) : ''),
          sale_price: v.sale_price !== null && v.sale_price !== undefined ? String(v.sale_price) : (p.sale_price ? String(p.sale_price) : '')
        };
      }));
    } else if (Array.isArray(p.colors) && p.colors.length > 0) {
      setVariants(p.colors.map(c => ({
        color_name: c.name || 'Standard',
        color_hex: c.hex || '#111827',
        model_name: c.model_name || '',
        size_name: '',
        stock_quantity: c.stock_quantity !== undefined ? c.stock_quantity : 0,
        branch_stock: 0,
        branch_stocks: [],
        sku: '',
        image_url: c.img || '',
        barcode: '',
        purchase_price: p.purchased_rate || p.purchase_price ? String(p.purchased_rate || p.purchase_price) : '',
        mrp: p.mrp ? String(p.mrp) : '',
        price: p.price ? String(p.price) : '',
        sale_price: p.sale_price ? String(p.sale_price) : ''
      })));
    } else {
      setVariants([
        {
          color_name: 'Standard',
          color_hex: '#111827',
          model_name: '',
          size_name: '',
          stock_quantity: 0,
          branch_stock: 0,
          branch_stocks: [],
          image_url: '',
          sku: '',
          barcode: '',
          purchase_price: p.purchased_rate || p.purchase_price ? String(p.purchased_rate || p.purchase_price) : '',
          mrp: p.mrp ? String(p.mrp) : '',
          price: p.price ? String(p.price) : '',
          sale_price: p.sale_price ? String(p.sale_price) : ''
        }
      ]);
    }

    // Populate images
    if (Array.isArray(p.images_detailed) && p.images_detailed.length > 0) {
      setProductImages(p.images_detailed);
    } else if (Array.isArray(p.gallery) && p.gallery.length > 0) {
      setProductImages(p.gallery.map((url, idx) => ({
        id: idx + 1,
        image_url: url,
        is_primary: idx === 0 ? 1 : 0
      })));
    } else if (Array.isArray(p.images) && p.images.length > 0) {
      setProductImages(p.images.map((url, idx) => ({
        id: idx + 1,
        image_url: url,
        is_primary: idx === 0 ? 1 : 0
      })));
    } else {
      setProductImages([]);
    }

    setSelectedFile(null);
    setSelectedExistingCoverUrl('');
    setModalOpen(true);

    // Parallelize fresh product details, barcodes, and purchase rate history together
    setEditingProductBarcodes([]);
    setLoadingProductBarcodes(true);
    setPurchaseRateHistory([]);
    setLoadingPurchaseRateHistory(true);

    const [detailRes, barcodeRes, historyRes] = await Promise.allSettled([
      getAdminProductById(p.id),
      getProductBarcodes(p.id),
      getAdminProductPurchaseRateHistory(p.id)
    ]);

    if (detailRes.status === 'fulfilled' && detailRes.value) {
      const detailed = detailRes.value;
      if (Array.isArray(detailed.images_detailed) && detailed.images_detailed.length > 0) {
        setProductImages(detailed.images_detailed);
      }
      if (Array.isArray(detailed.variants) && detailed.variants.length > 0) {
        setVariants(detailed.variants.map(v => {
          const bStockObj = Array.isArray(v.branch_stocks) ? v.branch_stocks.find(bs => String(bs.branch_id) === String(targetBranchId)) : null;
          return {
            id: v.id,
            color_name: v.color_name || 'Standard',
            color_hex: v.color_hex || '#111827',
            model_name: v.model_name || '',
            size_name: (v.size_name && v.size_name.toLowerCase() !== 'standard' && v.size_name.toLowerCase() !== 'one size') ? v.size_name : '',
            stock_quantity: v.stock_quantity !== undefined ? v.stock_quantity : 0,
            branch_stock: bStockObj ? (bStockObj.stock ?? 0) : 0,
            branch_stocks: v.branch_stocks || [],
            sku: v.sku || '',
            image_url: v.image_url || '',
            barcode: v.barcode || '',
            purchase_price: v.purchase_price !== null && v.purchase_price !== undefined ? String(v.purchase_price) : (detailed.purchased_rate || detailed.purchase_price ? String(detailed.purchased_rate || detailed.purchase_price) : ''),
            mrp: v.mrp !== null && v.mrp !== undefined ? String(v.mrp) : (detailed.mrp ? String(detailed.mrp) : ''),
            price: v.price !== null && v.price !== undefined ? String(v.price) : (detailed.price ? String(detailed.price) : ''),
            sale_price: v.sale_price !== null && v.sale_price !== undefined ? String(v.sale_price) : (detailed.sale_price ? String(detailed.sale_price) : '')
          };
        }));
      }
      if (Array.isArray(detailed.branch_stocks)) {
        const bStock = detailed.branch_stocks.find(bs => String(bs.branch_id) === String(targetBranchId));
        if (bStock) {
          setBranchStockQty(String(bStock.stock ?? 0));
          setIsBranchActive(Number(bStock.is_active) === 1);
        } else {
          const vSum = Array.isArray(detailed.variants) ? detailed.variants.reduce((acc, cur) => {
            const bs = Array.isArray(cur.branch_stocks) ? cur.branch_stocks.find(b => String(b.branch_id) === String(targetBranchId)) : null;
            return acc + (bs ? (bs.stock || 0) : 0);
          }, 0) : 0;
          setBranchStockQty(String(vSum));
          setIsBranchActive(vSum > 0);
        }
      }
      setFormData(prev => {
        const updated = {
          ...prev,
          materials: detailed.materials !== undefined ? (detailed.materials || '') : prev.materials,
          care_instructions: detailed.care_instructions !== undefined ? (detailed.care_instructions || '') : prev.care_instructions,
          shipping_info: detailed.shipping_info !== undefined ? (detailed.shipping_info || '') : prev.shipping_info,
          manufacturing_date: detailed.manufacturing_date ? toDateInput(detailed.manufacturing_date) : prev.manufacturing_date,
          expiry_date: detailed.expiry_date ? toDateInput(detailed.expiry_date) : prev.expiry_date,
          seo_title: detailed.seo_title || prev.seo_title,
          seo_description: detailed.seo_description || prev.seo_description,
          seo_keywords: detailed.seo_keywords || prev.seo_keywords,
          vendor_id: detailed.vendor_id ? String(detailed.vendor_id) : prev.vendor_id,
          purchase_price: detailed.purchase_price !== null && detailed.purchase_price !== undefined ? String(detailed.purchase_price) : prev.purchase_price,
          purchased_rate: detailed.purchased_rate !== null && detailed.purchased_rate !== undefined ? String(detailed.purchased_rate) : prev.purchased_rate,
          mrp: detailed.mrp !== null && detailed.mrp !== undefined ? String(detailed.mrp) : prev.mrp,
          gst_type: detailed.gst_type || prev.gst_type,
          gst_rate: detailed.gst_rate !== null && detailed.gst_rate !== undefined ? String(detailed.gst_rate) : prev.gst_rate
        };
        const costing = computeProductCosting(updated);
        updated.landing_cost = costing.landing_cost || (detailed.landing_cost !== null && detailed.landing_cost !== undefined ? String(detailed.landing_cost) : prev.landing_cost);
        updated.purchase_margin = costing.purchase_margin || (detailed.purchase_margin !== null && detailed.purchase_margin !== undefined ? String(detailed.purchase_margin) : prev.purchase_margin);
        updated.landing_margin = costing.landing_margin || (detailed.landing_margin !== null && detailed.landing_margin !== undefined ? String(detailed.landing_margin) : prev.landing_margin);
        return updated;
      });
    } else if (detailRes.status === 'rejected') {
      console.warn('Could not refresh product details:', detailRes.reason);
    }

    if (barcodeRes.status === 'fulfilled' && Array.isArray(barcodeRes.value)) {
      const res = barcodeRes.value;
      setEditingProductBarcodes(res);
      setVariants(prev => prev.map(v => {
        if (!v.id) return v;
        const match = res.find(b => b.variant_id && String(b.variant_id) === String(v.id) && !Number(b.is_primary));
        return match ? { ...v, barcode: match.barcode || v.barcode || '' } : v;
      }));
    } else {
      setEditingProductBarcodes([]);
    }
    setLoadingProductBarcodes(false);

    if (historyRes.status === 'fulfilled' && Array.isArray(historyRes.value)) {
      setPurchaseRateHistory(historyRes.value);
    } else {
      setPurchaseRateHistory([]);
    }
    setLoadingPurchaseRateHistory(false);
  };

  const handleDeleteProductBarcode = async (barcodeItem) => {
    if (!barcodeItem?.id) return;
    if (!window.confirm(`Delete barcode ${barcodeItem.barcode}? This cannot be undone.`)) return;
    try {
      await deleteBarcode(barcodeItem.id);
      setEditingProductBarcodes(prev => prev.filter(b => b.id !== barcodeItem.id));
      if (barcodePopupProduct && barcodePopupProduct.id === editingProduct?.id) {
        setPopupBarcodes(prev => prev.filter(b => b.id !== barcodeItem.id));
      }
    } catch (err) {
      alert(err.message || 'Error deleting barcode');
    }
  };

  // Generate barcodes for product being edited
  const handleGenerateCurrentProductBarcodes = async (productId) => {
    const id = productId || editingProduct?.id;
    if (!id) return;
    setGeneratingProductBarcodes(true);
    try {
      const res = await generateProductBarcodes(id);
      if (res && res.barcodes) {
        setEditingProductBarcodes(res.barcodes);
        if (barcodePopupProduct && barcodePopupProduct.id === id) {
          setPopupBarcodes(res.barcodes);
        }
      }
      alert('✓ Code 128 barcodes generated and synchronized successfully!');
    } catch (err) {
      alert(err.message || 'Error generating barcodes');
    } finally {
      setGeneratingProductBarcodes(false);
    }
  };

  // Open Product Barcode & Details Quick View Popup
  const handleOpenBarcodePopup = (prod) => {
    setBarcodePopupProduct(prod);
    setPopupBarcodes([]);
    setLoadingPopupBarcodes(true);

    getProductBarcodes(prod.id)
      .then(res => {
        const list = Array.isArray(res) ? res : (res?.data || []);
        setPopupBarcodes(list);
      })
      .catch(() => setPopupBarcodes([]))
      .finally(() => setLoadingPopupBarcodes(false));
  };

  // Normalize a product barcode item for thermal printing (Normal 35x25mm or TE244 Jewellery 80x12mm)
  const buildProductThermalItem = (barcodeItem) => {
    const parentProd = barcodePopupProduct || editingProduct || {};
    const priceVal = barcodeItem.mrp || barcodeItem.price || barcodeItem.sale_price || parentProd.mrp || parentProd.price || parentProd.sale_price || 999;
    const prodName = barcodeItem.product_name || parentProd.name || barcodeItem.name || '';
    const rateVal = barcodeItem.purchased_rate || barcodeItem.purchase_price || parentProd.purchased_rate || parentProd.purchase_price || '';
    const aliasVal = barcodeItem.purchase_rate_alias || barcodeItem.rate_alias || parentProd.purchase_rate_alias || parentProd.rate_alias || '';
    const catName = categories.find(c => String(c.id) === String(parentProd.category_id))?.name || parentProd.category_name || '';

    return {
      ...barcodeItem,
      barcode: barcodeItem.barcode || barcodeItem.code,
      product_name: prodName,
      category_name: barcodeItem.category_name || catName,
      size_name: barcodeItem.size_name || barcodeItem.size || '',
      mrp: priceVal,
      purchased_rate: rateVal,
      purchase_rate_alias: aliasVal
    };
  };

  // Print thermal barcode sticker using standardized 35x25mm (or 80x12mm jewellery) engine
  const printProductThermalSticker = (barcodeItem, copies = 3, format = barcodeStickerFormat) => {
    const itemToPrint = buildProductThermalItem(barcodeItem);
    lazyPrintBarcodeLabels(itemToPrint, copies, {
      stickerType: format,
      topLogoOffsetMm: 4.8
    });
  };

  const printAllProductThermalStickers = (barcodeList, copiesPerItem = 3, format = barcodeStickerFormat) => {
    const prepared = (barcodeList || []).map(buildProductThermalItem).filter(i => i.barcode);
    if (prepared.length === 0) return;
    lazyPrintBarcodeLabels(prepared, copiesPerItem, {
      stickerType: format,
      topLogoOffsetMm: 4.8
    });
  };

  // Variant helpers
  const handleAddVariant = () => {
    setVariants([
      ...variants,
      {
        color_name: '',
        color_hex: '#1e293b',
        model_name: '',
        size_name: '',
        stock_quantity: 0,
        branch_stock: 0,
        branch_stocks: [],
        image_url: '',
        sku: '',
        barcode: '',
        purchase_price: formData.purchased_rate || formData.purchase_price || '',
        mrp: formData.mrp || '',
        price: formData.price || '',
        sale_price: formData.sale_price || ''
      }
    ]);
  };

  const handleRemoveVariant = (index) => {
    if (variants.length <= 1) {
      alert('A product must have at least one color/stock variant.');
      return;
    }
    const updated = variants.filter((_, i) => i !== index);
    setVariants(updated);
    const totalBranch = updated.reduce((sum, v) => sum + (parseInt(v.branch_stock, 10) || 0), 0);
    setBranchStockQty(String(totalBranch));
  };

  const handleVariantChange = (index, field, value) => {
    const updated = [...variants];
    updated[index][field] = value;
    setVariants(updated);
    if (field === 'branch_stock') {
      const totalBranch = updated.reduce((sum, v) => sum + (parseInt(v.branch_stock, 10) || 0), 0);
      setBranchStockQty(String(totalBranch));
    }
  };

  const handleDetectVariantBarcode = async (index, codeToDetect) => {
    const target = variants[index];
    const code = String(codeToDetect !== undefined ? codeToDetect : target?.barcode || '').trim();
    if (!code) {
      alert('Please enter or scan a barcode in this variant first.');
      return;
    }
    setDetectingVariantIdx(index);
    try {
      const res = await scanPurchaseBarcode(code);
      if (res && res.found) {
        setVariants(prev => {
          const updated = [...prev];
          const v = { ...updated[index] };
          v.barcode = code;
          if (res.color_name && (!v.color_name || v.color_name === 'Standard' || v.color_name === 'Default')) {
            v.color_name = res.color_name;
          }
          if (res.color_hex && (!v.color_hex || v.color_hex === '#111827' || v.color_hex === '#000000')) {
            v.color_hex = res.color_hex;
          }
          if (res.size_name && !v.size_name) {
            v.size_name = res.size_name;
          }
          if (res.price !== undefined && res.price !== null && (v.price === '' || v.price === null || v.price === undefined)) {
            v.price = res.price;
          }
          if (res.sale_price !== undefined && res.sale_price !== null && (v.sale_price === '' || v.sale_price === null || v.sale_price === undefined)) {
            v.sale_price = res.sale_price;
          }
          if (res.mrp !== undefined && res.mrp !== null && (v.mrp === '' || v.mrp === null || v.mrp === undefined)) {
            v.mrp = res.mrp;
          }
          if (res.stock_quantity !== undefined && res.stock_quantity !== null && (v.stock_quantity === 0 || !v.stock_quantity)) {
            v.stock_quantity = res.stock_quantity;
          }
          if (res.image && !v.image_url) {
            v.image_url = res.image;
          }
          v._detectionMsg = `✓ Found: ${res.product_name || 'Product'}${res.color_name ? ` (${res.color_name})` : ''}${res.mrp ? ` • MRP ₹${res.mrp}` : ''}`;
          v._detectionType = 'success';
          updated[index] = v;
          return updated;
        });
      } else {
        setVariants(prev => {
          const updated = [...prev];
          const v = { ...updated[index] };
          v.barcode = code;
          v._detectionMsg = `ℹ Barcode "${code}" is new / unregistered.`;
          v._detectionType = 'info';
          updated[index] = v;
          return updated;
        });
      }
    } catch (err) {
      setVariants(prev => {
        const updated = [...prev];
        const v = { ...updated[index] };
        v.barcode = code;
        if (/not found|No item|No matching/i.test(err.message || '')) {
          v._detectionMsg = `ℹ Barcode "${code}" is new / unregistered.`;
          v._detectionType = 'info';
        } else {
          v._detectionMsg = `⚠ ${err.message || 'Could not verify barcode.'}`;
          v._detectionType = 'error';
        }
        updated[index] = v;
        return updated;
      });
    } finally {
      setDetectingVariantIdx(null);
    }
  };

  const handleUploadVariantImage = async (index, file) => {
    if (!file) return;
    setIsUploadingVariantIndex(index);
    try {
      const data = new FormData();
      data.append('image', file);
      const res = await uploadCMSMedia(data);
      if (res && res.url) {
        handleVariantChange(index, 'image_url', res.url);
      }
    } catch (err) {
      alert(err.message || 'Error uploading variant image');
    } finally {
      setIsUploadingVariantIndex(null);
    }
  };

  // Gallery image actions
  const handleDeleteImage = async (imageId) => {
    const targetImg = productImages.find(img => img.id === imageId);
    const targetUrl = targetImg?.image_url;

    if (!editingProduct) {
      setProductImages(productImages.filter(img => img.id !== imageId));
      if (targetUrl) {
        setVariants(prev => prev.map(v => v.image_url === targetUrl ? { ...v, image_url: '' } : v));
      }
      return;
    }

    if (confirm('Remove this image from this product?')) {
      try {
        await deleteProductImage(editingProduct.id, imageId);
        const remainingImgs = productImages.filter(img => img.id !== imageId);
        setProductImages(remainingImgs);

        // Also clear this URL from any variants so saving won't re-upload or re-link it
        if (targetUrl) {
          setVariants(prev => prev.map(v => v.image_url === targetUrl ? { ...v, image_url: '' } : v));
        }

        // Update editingProduct in local state
        setEditingProduct(prev => {
          if (!prev) return null;
          const newGallery = (prev.gallery || []).filter(u => u !== targetUrl);
          const newImages = (prev.images || []).filter(u => u !== targetUrl);
          const newPrimary = prev.primary_image === targetUrl ? (remainingImgs[0]?.image_url || newGallery[0] || null) : prev.primary_image;
          return {
            ...prev,
            gallery: newGallery,
            images: newImages,
            primary_image: newPrimary
          };
        });

        loadData();
      } catch (err) {
        alert(err.message || 'Error removing image from product');
      }
    }
  };

  const handleTriggerReplaceImage = (imageId) => {
    setReplacingImageId(imageId);
    if (replaceFileInputRef.current) {
      replaceFileInputRef.current.value = '';
      replaceFileInputRef.current.click();
    }
  };

  const replaceImageFile = async (file, imageId = replacingImageId) => {
    if (!file || !imageId || !editingProduct) return;
    try {
      const data = new FormData();
      data.append('image', file);
      const res = await replaceProductImage(editingProduct.id, imageId, data);
      if (res && res.image_url) {
        setProductImages(productImages.map(img =>
          img.id === imageId ? { ...img, image_url: res.image_url } : img
        ));
        loadData();
      }
    } catch (err) {
      alert(err.message || 'Error replacing image');
    } finally {
      setReplacingImageId(null);
    }
  };

  const handleReplaceImageFileChange = (e) => {
    const file = e.target.files[0];
    const imageId = replacingImageId;
    e.target.value = '';
    replaceImageFile(file, imageId);
  };

  const replaceImageWithUrl = async (url, imageId) => {
    if (!url || !imageId || !editingProduct) return;
    try {
      const data = new FormData();
      data.append('image_url', url);
      const res = await replaceProductImage(editingProduct.id, imageId, data);
      const finalUrl = res?.image_url || url;
      setProductImages(productImages.map(img =>
        img.id === imageId ? { ...img, image_url: finalUrl } : img
      ));
      loadData();
    } catch (err) {
      alert(err.message || 'Error replacing image');
    }
  };

  const handleSetPrimaryImage = async (imageId) => {
    if (!editingProduct) {
      setProductImages(productImages.map(img => ({
        ...img,
        is_primary: img.id === imageId ? 1 : 0
      })).sort((a, b) => (b.id === imageId ? 1 : 0) - (a.id === imageId ? 1 : 0)));
      return;
    }
    try {
      await setPrimaryProductImage(editingProduct.id, imageId);
      const updatedImages = productImages.map(img => ({
        ...img,
        is_primary: img.id === imageId ? 1 : 0
      })).sort((a, b) => (b.id === imageId ? 1 : 0) - (a.id === imageId ? 1 : 0));

      setProductImages(updatedImages);

      const primaryImgObj = updatedImages.find(img => img.id === imageId);
      const primaryUrl = primaryImgObj ? primaryImgObj.image_url : null;

      if (primaryUrl) {
        setEditingProduct(prev => prev ? { ...prev, primary_image: primaryUrl, images_detailed: updatedImages } : prev);
        setProducts(prevProducts => prevProducts.map(item => {
          if (item.id === editingProduct.id) {
            return {
              ...item,
              primary_image: primaryUrl,
              images_detailed: updatedImages,
              images: updatedImages.map(i => i.image_url)
            };
          }
          return item;
        }));
      }

      loadData();
    } catch (err) {
      alert(err.message || 'Error setting primary image');
    }
  };

  const uploadGalleryFile = async (file) => {
    if (!file || !editingProduct) return;
    setIsUploadingGallery(true);
    try {
      const data = new FormData();
      data.append('image', file);
      const res = await uploadProductGalleryImage(editingProduct.id, data);
      if (res) {
        setProductImages([...productImages, { id: res.id, image_url: res.image_url, is_primary: productImages.length === 0 ? 1 : 0 }]);
        loadData();
      }
    } catch (err) {
      alert(err.message || 'Error uploading gallery image');
    } finally {
      setIsUploadingGallery(false);
      if (galleryFileInputRef.current) galleryFileInputRef.current.value = '';
    }
  };

  const handleUploadGalleryImage = (e) => {
    const file = e.target.files[0];
    uploadGalleryFile(file);
    e.target.value = '';
  };

  const addExistingGalleryUrl = async (url) => {
    if (!url || !editingProduct) return;
    setIsUploadingGallery(true);
    try {
      const data = new FormData();
      data.append('image_url', url);
      const res = await uploadProductGalleryImage(editingProduct.id, data);
      if (res) {
        setProductImages([...productImages, { id: res.id, image_url: res.image_url, is_primary: productImages.length === 0 ? 1 : 0 }]);
        loadData();
      }
    } catch (err) {
      alert(err.message || 'Error adding gallery image');
    } finally {
      setIsUploadingGallery(false);
    }
  };

  // Product Duplication
  const handleDuplicate = async (id, name) => {
    if (confirm(`Duplicate product "${name}"? A cloned copy with images and variants will be created.`)) {
      try {
        await duplicateAdminProduct(id);
        loadData();
      } catch (err) {
        alert(err.message || 'Error duplicating product');
      }
    }
  };

  // Auto-fill the Add Product form from a scanned barcode
  const applyScannedProductDetails = (details, code) => {
    const p = details || {};
    const next = {
      name: p.name || '',
      slug: p.slug || generateSlug(p.name || ''),
      barcode: code,
      brand: p.brand || '',
      category_id: p.category_id ? String(p.category_id) : '',
      gender: p.gender || 'none',
      price: p.price !== null && p.price !== undefined ? String(p.price) : '',
      sale_price: p.sale_price !== null && p.sale_price !== undefined ? String(p.sale_price) : '',
      badge: p.badge || '',
      tagline: p.tagline || '',
      description: p.description || '',
      materials: p.materials || '',
      care_instructions: p.care_instructions || '',
      dimension_w: p.dimension_w !== null && p.dimension_w !== undefined ? p.dimension_w : '',
      dimension_h: p.dimension_h !== null && p.dimension_h !== undefined ? p.dimension_h : '',
      dimension_l: p.dimension_l !== null && p.dimension_l !== undefined ? p.dimension_l : '',
      dimensions: p.dimensions || '',
      shipping_info: p.shipping_info || '',
      manufacturing_date: toDateInput(p.manufacturing_date),
      expiry_date: toDateInput(p.expiry_date),
      seo_title: p.seo_title || (p.name ? `${p.name} | NP Grand Shopping` : ''),
      seo_description: p.seo_description || '',
      seo_keywords: p.seo_keywords || '',
      is_featured: true,
      is_new_arrival: false,
      is_best_selling: false,
      is_active: true,
      is_online: true,
      vendor_id: p.vendor_id ? String(p.vendor_id) : '',
      purchase_price: p.purchase_price !== null && p.purchase_price !== undefined ? String(p.purchase_price) : '',
      purchased_rate: p.purchased_rate !== null && p.purchased_rate !== undefined ? String(p.purchased_rate) : '',
      mrp: p.mrp !== null && p.mrp !== undefined ? String(p.mrp) : (p.price !== null && p.price !== undefined ? String(p.price) : ''),
      gst_type: p.gst_type || 'exclusive',
      gst_rate: p.gst_rate !== null && p.gst_rate !== undefined ? String(p.gst_rate) : '18',
      landing_cost: '',
      purchase_margin: '',
      landing_margin: ''
    };

    const costing = computeProductCosting(next);
    next.landing_cost = costing.landing_cost;
    next.purchase_margin = costing.purchase_margin;
    next.landing_margin = costing.landing_margin;
    setFormData(next);

    const sourceVariants = Array.isArray(p.variants) && p.variants.length > 0
      ? p.variants
      : (Array.isArray(p.colors) ? p.colors.map(c => ({
        color_name: c.name,
        color_hex: c.hex,
        size_name: '',
        sku: '',
        image_url: c.img || c.image_url || '',
        barcode: ''
      })) : []);

    if (sourceVariants.length > 0) {
      setVariants(sourceVariants.map(v => ({
        color_name: v.color_name || 'Standard',
        color_hex: v.color_hex || '#111827',
        model_name: v.model_name || '',
        size_name: (v.size_name && v.size_name.toLowerCase() !== 'standard' && v.size_name.toLowerCase() !== 'one size') ? v.size_name : '',
        stock_quantity: 0,
        sku: v.sku || '',
        image_url: v.image_url || '',
        barcode: v.barcode || ''
      })));
    } else {
      setVariants([
        { color_name: 'Standard', color_hex: '#111827', model_name: '', size_name: '', stock_quantity: 0, image_url: '', sku: '', barcode: '' }
      ]);
    }

  };

  const applyDetectedField = (field, value) => {
    if (value === undefined || value === null) return;
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const applyAllDetectedFields = (item) => {
    if (!item) return;
    applyScannedProductDetails(item, item.scanned_barcode || scanCode);
  };

  const handleBarcodeScanned = async (rawCode) => {
    const code = extractScanCode(rawCode);
    if (!code) return;
    setScanCode(code);
    setScanLoading(true);
    setScanStatus(null);
    setDetectedProduct(null);
    try {
      const res = await scanPurchaseBarcode(code);
      if (res && res.found && res.product_id) {
        let details = res;
        try {
          const full = await getAdminProductById(res.product_id);
          if (full && full.id) details = full;
        } catch (_) {
          // Fall back to the scan response fields
        }
        setDetectedProduct({ ...details, scanned_barcode: code });
        setFormData(prev => ({ ...prev, barcode: code }));
        setScanStatus({
          type: 'success',
          message: `Detected "${res.product_name || details.name}". Review the detected details below and click "Pick" to apply specific fields or "Apply All".`
        });
      } else {
        setFormData(prev => ({ ...prev, barcode: code }));
        setScanStatus({
          type: 'info',
          message: `Barcode / QR Code "${code}" captured and linked to this product.`
        });
      }
    } catch (err) {
      if (/not found|No item|No matching/i.test(err.message || '')) {
        setFormData(prev => ({ ...prev, barcode: code }));
        setScanStatus({ type: 'info', message: `Barcode / QR Code "${code}" captured and linked to this product.` });
      } else {
        setScanStatus({ type: 'error', message: err.message || 'Could not detect the barcode / QR code.' });
      }
    } finally {
      setScanLoading(false);
    }
  };

  useScannerInput((scannedCode) => {
    const code = extractScanCode(scannedCode).trim();
    if (!code) return;
    if (modalOpen) {
      handleBarcodeScanned(code);
    } else {
      setSearchQuery(code);
    }
  }, {
    enabled: !saving,
    maxLength: 1024
  });

  // Form Submit
  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    const data = new FormData();
    Object.keys(formData).forEach(key => {
      if (formData[key] !== null && formData[key] !== undefined) {
        data.append(key, formData[key]);
      }
    });

    data.set('is_new_arrival', formData.is_new_arrival ? '1' : '0');
    data.set('is_best_selling', formData.is_best_selling ? '1' : '0');
    data.set('is_featured', formData.is_featured ? '1' : '0');
    data.set('is_active', formData.is_active ? '1' : '0');
    data.set('is_online', formData.is_online ? '1' : '0');

    if (!editingProduct) {
      const targetCreateBranch = String(
        vendorBillContext?.branch_id || (!isSuperAdmin && userBranchId ? userBranchId : effectiveCatalogBranchId) || mainBranchObj?.id || 1
      );
      const isRegionalTarget = Boolean(mainBranchObj?.id && targetCreateBranch !== String(mainBranchObj.id));
      data.set('branch_id', targetCreateBranch);
      data.set('branch_stock', isRegionalTarget ? String(branchStockQty || '0') : '0');
      data.set('is_branch_active', isRegionalTarget ? (isBranchActive ? '1' : '0') : '1');
    } else if (isSuperAdmin && isViewingRegionalTab && selectedBranchId) {
      data.set('branch_id', String(selectedBranchId));
      data.set('branch_stock', String(branchStockQty || '0'));
      data.set('is_branch_active', isBranchActive ? '1' : '0');
    } else if (!isSuperAdmin && userBranchId) {
      data.set('branch_id', String(userBranchId));
    }

    data.append('variants', JSON.stringify(variants));

    if (selectedFile) {
      data.append('images', selectedFile);
    } else if (selectedExistingCoverUrl) {
      data.append('existing_image_url', selectedExistingCoverUrl);
    }

    // Fast optimistic UI update when editing an existing product without uploading a new image file
    if (editingProduct && !selectedFile) {
      const snapshot = products;
      const targetId = editingProduct.id;
      const nextStock = Array.isArray(variants) && variants.length > 0
        ? variants.reduce((sum, v) => sum + (parseInt(v.stock_quantity, 10) || 0), 0)
        : (parseInt(formData.stock, 10) || 0);
      const optimisticPatch = {
        name: formData.name,
        slug: formData.slug || editingProduct.slug,
        brand: formData.brand || '',
        category_id: formData.category_id ? Number(formData.category_id) : editingProduct.category_id,
        price: parseFloat(formData.price) || editingProduct.price,
        sale_price: formData.sale_price !== '' && formData.sale_price !== null ? parseFloat(formData.sale_price) : null,
        mrp: formData.mrp !== '' && formData.mrp !== null ? parseFloat(formData.mrp) : editingProduct.mrp,
        stock: nextStock,
        is_active: formData.is_active ? 1 : 0,
        is_online: formData.is_online ? 1 : 0,
        is_featured: formData.is_featured ? 1 : 0,
        is_new_arrival: formData.is_new_arrival ? 1 : 0,
        is_best_selling: formData.is_best_selling ? 1 : 0,
        variants
      };
      setProducts(prev => prev.map(p => p.id === targetId ? { ...p, ...optimisticPatch } : p));
      setModalOpen(false);
      setScanCode('');
      setScanStatus(null);
      updateAdminProduct(targetId, data)
        .then(() => loadData())
        .catch(err => {
          setProducts(snapshot);
          alert(err.message || 'Error saving product');
        });
      return;
    }

    setSaving(true);
    try {
      let createdRes = null;
      if (editingProduct) {
        await updateAdminProduct(editingProduct.id, data);
      } else {
        createdRes = await createAdminProduct(data);
      }
      setModalOpen(false);
      setScanCode('');
      setScanStatus(null);
      loadData();

      // If product creation was triggered from Vendor Management Purchase Bill, automatically insert into bill!
      if (!editingProduct && vendorBillContext) {
        const prodId = createdRes?.id || createdRes?.product?.id || `prod_${Date.now()}`;
        const newProductForBill = {
          id: prodId,
          name: formData.name,
          purchase_price: formData.purchase_price,
          purchased_rate: formData.purchased_rate,
          mrp: formData.mrp || formData.price,
          price: formData.price,
          sale_price: formData.sale_price,
          gst_type: formData.gst_type,
          gst_rate: formData.gst_rate,
          manufacturing_date: formData.manufacturing_date,
          expiry_date: formData.expiry_date
        };
        try {
          window.sessionStorage.setItem('vendor_bill_new_product', JSON.stringify(newProductForBill));
        } catch (_) {}
        router.push('/vendors?from_product_create=1');
        return;
      }
    } catch (err) {
      alert(err.message || 'Error saving product');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id, name) => {
    if (confirm(`Are you sure you want to delete "${name}"?`)) {
      const snapshot = products;
      setProducts(prev => prev.filter(p => p.id !== id));
      try {
        await deleteAdminProduct(id);
      } catch (err) {
        setProducts(snapshot);
        alert(err.message || 'Error deleting product');
      }
    }
  };

  const getProductStock = (p) => {
    if (Array.isArray(p.variants) && p.variants.length > 0) {
      return p.variants.reduce((sum, v) => sum + (parseInt(v.stock_quantity, 10) || 0), 0);
    }
    if (p.stock !== undefined && p.stock !== null && !isNaN(parseInt(p.stock, 10))) {
      return parseInt(p.stock, 10);
    }
    if (Array.isArray(p.colors) && p.colors.length > 0) {
      return p.colors.reduce((sum, c) => sum + (parseInt(c.stock_quantity, 10) || 0), 0);
    }
    return parseInt(p.stock_quantity, 10) || 0;
  };

  // Recursively collect all descendant category ids (supports unlimited nesting)
  const getDescendantIds = (parentId) => {
    const ids = [];
    const walk = (pid) => {
      categories
        .filter(c => String(c.parent_id) === String(pid))
        .forEach(child => {
          ids.push(String(child.id));
          walk(child.id);
        });
    };
    walk(parentId);
    return ids;
  };

  // Flat list of every category (any depth) with its indent level, for dropdowns
  const categoryOptions = useMemo(() => {
    const options = [];
    const visited = new Set();
    const walk = (parentId, depth) => {
      categories
        .filter(c => (parentId === null ? !c.parent_id : String(c.parent_id) === String(parentId)))
        .forEach(cat => {
          if (visited.has(String(cat.id))) return;
          visited.add(String(cat.id));
          options.push({ cat, depth });
          walk(cat.id, depth + 1);
        });
    };
    walk(null, 0);
    // Include any orphaned categories that were not reachable from a root
    categories.forEach(cat => {
      if (!visited.has(String(cat.id))) options.push({ cat, depth: 0 });
    });
    return options;
  }, [categories]);

  const categoryProductCounts = useMemo(() => {
    const counts = new Map();
    const list = Array.isArray(products) ? products : [];
    for (const cat of categories) {
      const cidStr = String(cat.id);
      const allIds = new Set([cidStr, ...getDescendantIds(cat.id)]);
      let cnt = 0;
      for (const p of list) {
        if (allIds.has(String(p.category_id || '')) || (p.parent_id && allIds.has(String(p.parent_id)))) {
          cnt++;
        }
      }
      counts.set(cidStr, cnt);
    }
    return counts;
  }, [products, categories]);

  const getCategoryProductCount = (catId) => categoryProductCounts.get(String(catId)) || 0;

  const {
    countWomen,
    countMen,
    countKids,
    countBoys,
    countGirls,
    countUnisex,
    countNoDept,
    countInStock,
    countLowStock,
    countOutOfStock,
    countActive,
    countInactive,
    countOnline,
    countInStoreOnly
  } = useMemo(() => {
    const counts = {
      countWomen: 0, countMen: 0, countKids: 0, countBoys: 0, countGirls: 0,
      countUnisex: 0, countNoDept: 0, countInStock: 0, countLowStock: 0, countOutOfStock: 0,
      countActive: 0, countInactive: 0, countOnline: 0, countInStoreOnly: 0
    };
    for (const p of (Array.isArray(products) ? products : [])) {
      const g = (p.gender || '').toLowerCase();
      if (g === 'women') counts.countWomen++;
      else if (g === 'men') counts.countMen++;
      else if (g === 'kids') counts.countKids++;
      else if (g === 'boys') counts.countBoys++;
      else if (g === 'girls') counts.countGirls++;
      else if (g === 'all' || g === 'unisex') counts.countUnisex++;
      else if (g === '' || g === 'none') counts.countNoDept++;

      const s = getProductStock(p);
      if (s > 10) counts.countInStock++;
      else if (s > 0) counts.countLowStock++;
      else counts.countOutOfStock++;

      if (Number(p.is_active) === 1 || p.is_active === true) counts.countActive++;
      else if (Number(p.is_active) === 0 || p.is_active === false) counts.countInactive++;

      if (Number(p.is_online) === 0 || p.is_online === false) counts.countInStoreOnly++;
      else counts.countOnline++;
    }
    return counts;
  }, [products]);

  const brandOptions = useMemo(
    () => [...new Set(brandsList.map(b => String(b.name || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [brandsList]
  );

  const hasActiveFilters = Boolean(
    search.trim() ||
    categoryFilter !== 'all' ||
    brandFilter !== 'all' ||
    genderFilter !== 'all' ||
    stockFilter !== 'all' ||
    badgeFilter !== 'all' ||
    statusFilter !== 'all' ||
    channelFilter !== 'all' ||
    sortBy !== 'newest'
  );

  const handleClearAllFilters = () => {
    setSearch('');
    setCategoryFilter('all');
    setBrandFilter('all');
    setGenderFilter('all');
    setStockFilter('all');
    setBadgeFilter('all');
    setStatusFilter('all');
    setChannelFilter('all');
    setSortBy('newest');
  };

  const deferredSearch = useDeferredValue(search);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const allowedCatIds = categoryFilter !== 'all'
      ? new Set([String(categoryFilter), ...getDescendantIds(categoryFilter)])
      : null;

    return (Array.isArray(products) ? products : []).filter(p => {
      // 1. Search text
      if (q) {
        const matchesName = p.name && p.name.toLowerCase().includes(q);
        const matchesSlug = p.slug && p.slug.toLowerCase().includes(q);
        const matchesCat = (p.category_name && p.category_name.toLowerCase().includes(q)) || (p.cat && p.cat.toLowerCase().includes(q));
        const matchesBrand = p.brand && String(p.brand).toLowerCase().includes(q);
        const matchesBadge = p.badge && p.badge.toLowerCase().includes(q);
        if (!matchesName && !matchesSlug && !matchesCat && !matchesBrand && !matchesBadge) return false;
      }

      // 2. Category Filter (Main category includes its subcategories, or specific subcategory)
      if (allowedCatIds) {
        const pCatId = String(p.category_id || '');
        const pParentId = String(p.parent_id || '');
        if (!allowedCatIds.has(pCatId) && !(pParentId && allowedCatIds.has(pParentId))) return false;
      }

      // 3. Brand Filter
      if (brandFilter !== 'all') {
        const brandValue = String(p.brand || '').trim();
        if (brandFilter === '__none__') {
          if (brandValue) return false;
        } else if (brandValue.toLowerCase() !== brandFilter.toLowerCase()) {
          return false;
        }
      }

      // 4. Gender / Department Filter
      if (genderFilter !== 'all') {
        const pGender = (p.gender || 'none').toLowerCase();
        if (genderFilter === 'unisex') {
          if (pGender !== 'all' && pGender !== 'unisex') return false;
        } else if (genderFilter === 'none') {
          if (pGender !== 'none' && pGender !== '') return false;
        } else {
          if (pGender !== genderFilter && pGender !== 'all') return false;
        }
      }

      // 5. Stock Level Filter
      const totalStock = getProductStock(p);
      if (stockFilter === 'in_stock' && totalStock <= 10) return false;
      if (stockFilter === 'low_stock' && (totalStock <= 0 || totalStock > 10)) return false;
      if (stockFilter === 'out_of_stock' && totalStock > 0) return false;

      // 6. Badge / Highlight Filter
      if (badgeFilter === 'featured' && !p.is_featured) return false;
      if (badgeFilter === 'new_arrival' && !p.is_new_arrival) return false;
      if (badgeFilter === 'best_selling' && !p.is_best_selling) return false;
      if (badgeFilter === 'sale' && !(p.sale_price > 0 && p.sale_price < p.price)) return false;

      // 7. Active / Inactive Status Filter
      const isActive = Number(p.is_active) === 1 || p.is_active === true;
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;

      // 8. Channel / Visibility Filter
      const isOnline = Number(p.is_online) === 1 || p.is_online === true || p.is_online === null || p.is_online === undefined;
      if (channelFilter === 'online' && !isOnline) return false;
      if (channelFilter === 'offline' && isOnline) return false;

      return true;
    }).sort((a, b) => {
      if (sortBy === 'price_asc') return (parseFloat(a.price) || 0) - (parseFloat(b.price) || 0);
      if (sortBy === 'price_desc') return (parseFloat(b.price) || 0) - (parseFloat(a.price) || 0);
      if (sortBy === 'name_asc') return (a.name || '').localeCompare(b.name || '');
      if (sortBy === 'stock_asc') return getProductStock(a) - getProductStock(b);
      if (sortBy === 'stock_desc') return getProductStock(b) - getProductStock(a);
      return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });
  }, [products, categories, deferredSearch, categoryFilter, brandFilter, genderFilter, stockFilter, badgeFilter, statusFilter, channelFilter, sortBy]);

  const productsPagination = usePagination(filtered, 20);
  const paginatedProducts = productsPagination.paginatedItems;

  return (
    <div className="admin-layout">
      <Sidebar />
      <div className="admin-main">
        <Topbar title="Product Catalog Management" />

        <div className="admin-content">
          {/* Main Top Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '14px' }}>
            <div>
              <h1 style={{ fontSize: '24px', fontWeight: 700, color: 'var(--ink)' }}>Product Catalog &amp; Inventory</h1>
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <Link
                href="/categories"
                className="admin-btn admin-btn-outline"
                style={{ fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <span>📁 Manage Categories</span>
              </Link>
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={() => openAddModal()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
              >
                <Icon name="plus" size={16} />
                <span>Add New Product</span>
              </button>
            </div>
          </div>

          {/* Branch-Wise Catalog Tabs (Main Branch Super Admin switches branch views; branch accounts see their branch badge) */}
          {branches.length > 0 && (
            <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', flexWrap: 'wrap', alignItems: 'center', padding: '10px 14px', background: '#ffffff', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginRight: '4px' }}>
                🏢 Branch View:
              </span>
              {isSuperAdmin ? (
                branches.map(b => {
                  const isActiveTab = String(effectiveCatalogBranchId) === String(b.id);
                  const isMain = String(b.code || '').toUpperCase() === 'MAIN' || String(b.id) === String(mainBranchObj?.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setActiveCatalogBranchId(String(b.id));
                        if (!isMain) setSelectedBranchId(String(b.id));
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '7px 14px',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                        fontWeight: isActiveTab ? 800 : 600,
                        border: isActiveTab ? '1.5px solid #0284c7' : '1px solid #cbd5e1',
                        background: isActiveTab ? (isMain ? '#0f172a' : '#0284c7') : '#f8fafc',
                        color: isActiveTab ? '#ffffff' : '#334155',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <span>{b.name}</span>
                      <span style={{
                        fontSize: '10px',
                        fontWeight: 800,
                        padding: '1px 6px',
                        borderRadius: '6px',
                        background: isActiveTab ? 'rgba(255,255,255,0.2)' : '#e2e8f0',
                        color: isActiveTab ? '#ffffff' : '#475569'
                      }}>
                        {b.code}
                      </span>
                    </button>
                  );
                })
              ) : (
                <span style={{ padding: '5px 12px', borderRadius: '8px', background: '#e0f2fe', color: '#0369a1', fontSize: '12.5px', fontWeight: 800 }}>
                  {branches.find(b => String(b.id) === String(effectiveCatalogBranchId))?.name || 'Your Branch'}
                </span>
              )}
            </div>
          )}

          {/* Department Quick Filter Tabs */}
          <div className="mobile-scroll-tabs" style={{ gap: '8px', marginBottom: '12px', alignItems: 'center' }}>
            {[
              { id: 'all', label: 'All Products', count: products.length },
              { id: 'women', label: '👩 Women', count: countWomen },
              { id: 'men', label: '👤 Men', count: countMen },
              { id: 'boys', label: '👦 Boys', count: countBoys },
              { id: 'girls', label: '👧 Girls', count: countGirls },
              { id: 'kids', label: '🧒 Kids', count: countKids },
              { id: 'unisex', label: '🌐 Unisex', count: countUnisex },
              { id: 'none', label: '🚫 No Department', count: countNoDept }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setGenderFilter(tab.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  padding: '7px 14px',
                  borderRadius: '20px',
                  fontSize: '12.5px',
                  fontWeight: genderFilter === tab.id ? 700 : 500,
                  border: genderFilter === tab.id ? '1.5px solid var(--ink, #111)' : '1px solid #e2e8f0',
                  background: genderFilter === tab.id ? 'var(--ink, #111)' : '#ffffff',
                  color: genderFilter === tab.id ? '#ffffff' : '#4b5563',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <span>{tab.label}</span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: '10px',
                    background: genderFilter === tab.id ? 'rgba(255,255,255,0.25)' : '#f1f5f9',
                    color: genderFilter === tab.id ? '#ffffff' : '#64748b'
                  }}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* Mobile Search Pill + Filter Toggle Row (matches reference screenshot) */}
          <div className="mobile-only-cards" style={{ marginBottom: '12px' }}>
            <div className="mobile-search-bar">
              <div className="mobile-search-pill">
                <span className="mobile-search-pill__icon"><Icon name="search" size={16} /></span>
                <input
                  type="search"
                  placeholder="Search product, SKU, category..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <button
                type="button"
                className={`mobile-icon-btn ${mobileFiltersOpen || hasActiveFilters ? 'mobile-icon-btn--accent' : ''}`}
                onClick={() => setMobileFiltersOpen(prev => !prev)}
                title="Toggle filters"
                aria-label="Toggle filters"
              >
                <Icon name="filter" size={18} />
              </button>
            </div>
          </div>

          {/* Comprehensive Multi-Filter Bar (Category, Stock, Badges, Search, Sorting) */}
          <div className="admin-card" style={{ padding: '16px 18px', marginBottom: '20px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div className={`products-filter-grid-mobile ${!mobileFiltersOpen ? 'is-collapsed-mobile' : ''}`} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', alignItems: 'center' }}>
              {/* Search text box */}
              <div className="admin-desktop-only" style={{ position: 'relative' }}>
                <input
                  type="text"
                  placeholder="Search title, slug, SKU, category..."
                  className="form-control"
                  style={{ paddingLeft: '34px', fontSize: '13px', height: '38px', background: '#ffffff' }}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <span style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}>
                  <Icon name="search" size={15} />
                </span>
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: '13px' }}
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Category-wise Filter Dropdown */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '13px', height: '38px', background: '#ffffff', cursor: 'pointer' }}
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="all">📁 Filter by Category: All ({products.length})</option>
                  {categoryOptions.map(({ cat, depth }) => (
                    <option
                      key={cat.id}
                      value={cat.id}
                      style={
                        depth === 0
                          ? { fontWeight: 700, background: '#f1f5f9' }
                          : depth === 1
                          ? { fontWeight: 400, background: '#e0f2fe' }
                          : { fontWeight: 400, fontStyle: 'italic', background: '#f3e8ff' }
                      }
                    >
                      {depth === 0 ? '📂 ' : `${'\u00A0\u00A0'.repeat(depth)}↳ `}{cat.name} ({getCategoryProductCount(cat.id)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Brand Filter Dropdown */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '13px', height: '38px', background: '#ffffff', cursor: 'pointer' }}
                  value={brandFilter}
                  onChange={(e) => setBrandFilter(e.target.value)}
                >
                  <option value="all">🏷️ Filter by Brand: All ({brandOptions.length})</option>
                  <option value="__none__">No Brand</option>
                  {brandOptions.map(brand => (
                    <option key={brand} value={brand}>{brand}</option>
                  ))}
                </select>
              </div>

              {/* Stock Level Filter */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '13px', height: '38px', background: '#ffffff', cursor: 'pointer' }}
                  value={stockFilter}
                  onChange={(e) => setStockFilter(e.target.value)}
                >
                  <option value="all">📦 Stock: All Statuses</option>
                  <option value="in_stock">✅ In Stock &gt; 10 ({countInStock})</option>
                  <option value="low_stock">⚠️ Low Stock 1-10 ({countLowStock})</option>
                  <option value="out_of_stock">❌ Out of Stock ({countOutOfStock})</option>
                </select>
              </div>

              {/* Badges / Promotion Filter */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '13px', height: '38px', background: '#ffffff', cursor: 'pointer' }}
                  value={badgeFilter}
                  onChange={(e) => setBadgeFilter(e.target.value)}
                >
                  <option value="all">🏷️ Badge: All Items</option>
                  <option value="featured">🌟 Featured Only</option>
                  <option value="new_arrival">✨ New Arrivals</option>
                  <option value="best_selling">🔥 Best Sellers</option>
                  <option value="sale">🏷️ On Sale (Discounted)</option>
                </select>
              </div>

              {/* Status Filter (Active / Inactive) */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '13px', height: '38px', background: '#ffffff', cursor: 'pointer' }}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="all">Status: All ({products.length})</option>
                  <option value="active">● Active ({countActive})</option>
                  <option value="inactive">○ Inactive ({countInactive})</option>
                </select>
              </div>

              {/* Sales Channel Filter */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '13px', height: '38px', background: '#ffffff', cursor: 'pointer' }}
                  value={channelFilter}
                  onChange={(e) => setChannelFilter(e.target.value)}
                >
                  <option value="all">Channel: All Channels</option>
                  <option value="online">🌐 Online Store ({countOnline})</option>
                  <option value="offline">🔒 In-Store Only ({countInStoreOnly})</option>
                </select>
              </div>

              {/* Sort By */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '13px', height: '38px', background: '#ffffff', cursor: 'pointer' }}
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                >
                  <option value="newest">↕️ Sort: Newest Added</option>
                  <option value="price_asc">Price: Low → High</option>
                  <option value="price_desc">Price: High → Low</option>
                  <option value="name_asc">Product Name: A → Z</option>
                  <option value="stock_asc">Stock: Low → High</option>
                  <option value="stock_desc">Stock: High → Low</option>
                </select>
              </div>
            </div>

            {/* Active Filter Indicators & Reset Row */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #e2e8f0', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ fontSize: '12.5px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span>Showing <strong>{filtered.length}</strong> of {products.length} products</span>
                {categoryFilter !== 'all' && (
                  <span style={{ background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    Category: {categories.find(c => String(c.id) === String(categoryFilter))?.name || categoryFilter}
                    <button type="button" onClick={() => setCategoryFilter('all')} style={{ border: 'none', background: 'none', color: '#1e40af', cursor: 'pointer', padding: 0 }}>✕</button>
                  </span>
                )}
                {brandFilter !== 'all' && (
                  <span style={{ background: '#ede9fe', color: '#5b21b6', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    Brand: {brandFilter === '__none__' ? 'No Brand' : brandFilter}
                    <button type="button" onClick={() => setBrandFilter('all')} style={{ border: 'none', background: 'none', color: '#5b21b6', cursor: 'pointer', padding: 0 }}>✕</button>
                  </span>
                )}
                {genderFilter !== 'all' && (
                  <span style={{ background: '#fce7f3', color: '#9d174d', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    Dept: {genderFilter === 'none' ? 'No Department' : genderFilter}
                    <button type="button" onClick={() => setGenderFilter('all')} style={{ border: 'none', background: 'none', color: '#9d174d', cursor: 'pointer', padding: 0 }}>✕</button>
                  </span>
                )}
                {stockFilter !== 'all' && (
                  <span style={{ background: '#fef3c7', color: '#92400e', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    Stock: {stockFilter.replace('_', ' ')}
                    <button type="button" onClick={() => setStockFilter('all')} style={{ border: 'none', background: 'none', color: '#92400e', cursor: 'pointer', padding: 0 }}>✕</button>
                  </span>
                )}
                {badgeFilter !== 'all' && (
                  <span style={{ background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    Badge: {badgeFilter.replace('_', ' ')}
                    <button type="button" onClick={() => setBadgeFilter('all')} style={{ border: 'none', background: 'none', color: '#166534', cursor: 'pointer', padding: 0 }}>✕</button>
                  </span>
                )}
                {statusFilter !== 'all' && (
                  <span style={{ background: statusFilter === 'active' ? '#dcfce7' : '#fee2e2', color: statusFilter === 'active' ? '#15803d' : '#b91c1c', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    Status: {statusFilter === 'active' ? '● Active' : '○ Inactive'}
                    <button type="button" onClick={() => setStatusFilter('all')} style={{ border: 'none', background: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}>✕</button>
                  </span>
                )}
                {channelFilter !== 'all' && (
                  <span style={{ background: '#eff6ff', color: '#1d4ed8', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    Channel: {channelFilter === 'online' ? '🌐 Online' : '🔒 In-Store'}
                    <button type="button" onClick={() => setChannelFilter('all')} style={{ border: 'none', background: 'none', color: '#1d4ed8', cursor: 'pointer', padding: 0 }}>✕</button>
                  </span>
                )}
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  style={{
                    fontSize: '12px',
                    color: '#ef4444',
                    background: '#fee2e2',
                    border: '1px solid #fecaca',
                    padding: '3px 10px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  ✕ Reset All Filters
                </button>
              )}
            </div>
          </div>

          <div className="admin-card">
            <div className="desktop-only-table" style={{ overflowX: 'auto' }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Price</th>
                    <th>Sale</th>
                    <th>Stock</th>
                    <th>Variants</th>
                    <th>Badge</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', padding: '36px', color: 'var(--muted)' }}>
                        No products found matching your current filter criteria.
                      </td>
                    </tr>
                  ) : (
                    paginatedProducts.map(p => {
                      const img = p.primary_image || (p.gallery && p.gallery[0]) || (p.images && p.images[0]) || '/assets/brand-logo.png';
                      const totalStock = getProductStock(p);
                      return (
                        <tr key={p.id}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                              <img
                                src={img}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                onClick={() => setPreviewImageModal({
                                  url: img,
                                  title: p.name || 'Product Image',
                                  subtitle: p.category_name || p.cat || ''
                                })}
                                title="Click to view enlarged image"
                                style={{ width: '48px', height: '48px', borderRadius: '8px', objectFit: 'cover', background: '#f3f4f6', cursor: 'zoom-in', border: '1px solid #e2e8f0' }}
                                onError={(e) => {
                                  e.currentTarget.onerror = null;
                                  e.currentTarget.src = '/assets/brand-logo.png';
                                }}
                              />
                              <div>
                                <strong>{p.name}</strong>
                                <div style={{ fontSize: '12px', color: 'var(--muted)', display: 'flex', gap: '8px', alignItems: 'center' }}>
                                  <span>slug: <code>{p.slug || p.id}</code></span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>{p.category_name || p.cat || '—'}</td>
                          <td><strong>₹{p.price}</strong></td>
                          <td>{p.sale_price > 0 ? `₹${p.sale_price}` : '—'}</td>
                          <td>
                            <span
                              className="badge"
                              style={{
                                background: totalStock === 0 ? '#fee2e2' : totalStock <= 10 ? '#fef3c7' : '#dcfce7',
                                color: totalStock === 0 ? '#b91c1c' : totalStock <= 10 ? '#b45309' : '#15803d',
                                fontSize: '11px',
                                fontWeight: 700,
                                padding: '3px 8px',
                                borderRadius: '6px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                            >
                              {totalStock === 0 ? '❌ 0 in stock' : totalStock <= 10 ? `⚠️ ${totalStock} left` : `✅ ${totalStock} units`}
                            </span>
                          </td>
                          <td>
                            {p.colors && p.colors.length > 0 ? (
                              <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                {p.colors.slice(0, 4).map((c, idx) => (
                                  <span
                                    key={idx}
                                    title={`${c.name} (${c.stock_quantity || 0} in stock)`}
                                    style={{
                                      width: '14px',
                                      height: '14px',
                                      borderRadius: '50%',
                                      backgroundColor: c.hex,
                                      border: '1px solid #ccc',
                                      display: 'inline-block'
                                    }}
                                  />
                                ))}
                                {p.colors.length > 4 && <span style={{ fontSize: '11px', color: 'var(--muted)' }}>+{p.colors.length - 4}</span>}
                              </div>
                            ) : (
                              <span style={{ fontSize: '12px', color: 'var(--muted)' }}>Standard</span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                              {p.is_new_arrival ? (
                                <span className="badge" style={{ background: '#dcfce7', color: '#15803d', fontSize: '11px', padding: '2px 7px', borderRadius: '4px', fontWeight: 600 }}>
                                  New Arrival
                                </span>
                              ) : null}
                              {p.is_best_selling ? (
                                <span className="badge" style={{ background: '#fef3c7', color: '#b45309', fontSize: '11px', padding: '2px 7px', borderRadius: '4px', fontWeight: 600 }}>
                                  Best Selling
                                </span>
                              ) : null}
                              {p.badge && !p.is_new_arrival && !p.is_best_selling && (
                                <span className="badge badge-info">{p.badge}</span>
                              )}
                              {!p.badge && !p.is_new_arrival && !p.is_best_selling && '—'}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', alignItems: 'flex-start' }}>
                              <button
                                type="button"
                                onClick={() => handleToggleProductStatus(p, 'is_active')}
                                title="Click to toggle Active / Inactive"
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: '12px',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                  border: 'none',
                                  background: (Number(p.is_active) === 1 || p.is_active === true) ? '#dcfce7' : '#fee2e2',
                                  color: (Number(p.is_active) === 1 || p.is_active === true) ? '#15803d' : '#b91c1c',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px'
                                }}
                              >
                                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: (Number(p.is_active) === 1 || p.is_active === true) ? '#16a34a' : '#dc2626' }} />
                                {(Number(p.is_active) === 1 || p.is_active === true) ? 'Active' : 'Inactive'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleProductStatus(p, 'is_online')}
                                title="Click to toggle Online Storefront visibility"
                                style={{
                                  padding: '2px 7px',
                                  borderRadius: '10px',
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  border: 'none',
                                  background: (Number(p.is_online) === 1 || p.is_online === true || p.is_online === null || p.is_online === undefined) ? '#eff6ff' : '#f1f5f9',
                                  color: (Number(p.is_online) === 1 || p.is_online === true || p.is_online === null || p.is_online === undefined) ? '#1d4ed8' : '#64748b',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px'
                                }}
                              >
                                {(Number(p.is_online) === 1 || p.is_online === true || p.is_online === null || p.is_online === undefined) ? '🌐 Online' : '🔒 In-Store'}
                              </button>
                            </div>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline"
                                style={{ padding: '6px 10px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                                onClick={() => openEditModal(p)}
                                title="Edit Product"
                              >
                                <Icon name="edit" size={14} />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline"
                                style={{ padding: '6px 10px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                                onClick={() => handleDuplicate(p.id, p.name)}
                                title="Duplicate Product"
                              >
                                <Icon name="copy" size={14} />
                                <span>Duplicate</span>
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline"
                                style={{ padding: '6px 10px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#065935', borderColor: '#86efac', background: '#f0fdf4' }}
                                onClick={() => handleOpenBarcodePopup(p)}
                                title="Show Barcode & Print Thermal Stickers"
                              >
                                <Icon name="barcode" size={14} />
                                <span>Barcode</span>
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-danger"
                                style={{ padding: '6px 10px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                                onClick={() => handleDelete(p.id, p.name)}
                                title="Delete Product"
                              >
                                <Icon name="trash" size={14} />
                                <span>Delete</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Screenshot-Style Card Table for Products */}
            <div className="mobile-only-cards">
              {filtered.length === 0 ? (
                <div style={{ padding: '32px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                  No products found matching your current filter criteria.
                </div>
              ) : (
                <div className="mobile-record-list">
                  {paginatedProducts.map(p => {
                    const img = p.primary_image || (p.gallery && p.gallery[0]) || (p.images && p.images[0]) || '/assets/brand-logo.png';
                    const totalStock = getProductStock(p);
                    const isActiveProd = Number(p.is_active) === 1 || p.is_active === true;
                    const isOnlineProd = Number(p.is_online) === 1 || p.is_online === true || p.is_online === null || p.is_online === undefined;
                    const stockTone = totalStock === 0 ? 'red' : totalStock <= 10 ? 'amber' : 'teal';
                    return (
                      <div key={p.id} className="mobile-record-card" onClick={() => openEditModal(p)}>
                        {/* Row 1: Thumb + Product Name / Category + Stock Badge & Chevron */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <img
                            src={img}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewImageModal({
                                url: img,
                                title: p.name || 'Product Image',
                                subtitle: p.category_name || p.cat || ''
                              });
                            }}
                            className="mobile-record-thumb"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = '/assets/brand-logo.png';
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="mobile-record-label">Product</div>
                            <div className="mobile-record-value" style={{ fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {p.name}
                            </div>
                          </div>
                          <div className="mobile-record-right">
                            <span className={`mobile-record-badge mobile-record-badge--${stockTone}`}>
                              {totalStock}
                            </span>
                            <span className="mobile-record-chevron"><Icon name="chevronRight" size={16} /></span>
                          </div>
                        </div>

                        {/* Row 2: Category / Price / Sale / Variants */}
                        <div className="mobile-record-row mobile-record-row--4" style={{ marginTop: '10px' }}>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Category</div>
                            <div className="mobile-record-value mobile-record-value--muted" style={{ fontSize: '11.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {p.category_name || p.cat || '—'}
                            </div>
                          </div>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Price</div>
                            <div className="mobile-record-value" style={{ fontSize: '12.5px' }}>₹{p.price}</div>
                          </div>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Sale</div>
                            <div className="mobile-record-value mobile-record-value--green" style={{ fontSize: '12.5px' }}>
                              {p.sale_price > 0 ? `₹${p.sale_price}` : '—'}
                            </div>
                          </div>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Variants</div>
                            <div className="mobile-record-value" style={{ fontSize: '11.5px' }}>
                              {p.colors && p.colors.length > 0 ? (
                                <span style={{ display: 'inline-flex', gap: '3px', alignItems: 'center' }}>
                                  {p.colors.slice(0, 3).map((c, idx) => (
                                    <span key={idx} style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: c.hex, border: '1px solid #cbd5e1', display: 'inline-block' }} />
                                  ))}
                                  {p.colors.length > 3 && <span style={{ fontSize: '10px', color: '#64748b' }}>+{p.colors.length - 3}</span>}
                                </span>
                              ) : 'Std'}
                            </div>
                          </div>
                        </div>

                        <div className="mobile-record-divider" />

                        {/* Row 3: Status / Channel / Actions */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }} onClick={(e) => e.stopPropagation()}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <button
                              type="button"
                              onClick={() => handleToggleProductStatus(p, 'is_active')}
                              style={{
                                padding: '4px 8px',
                                borderRadius: '999px',
                                border: 'none',
                                fontSize: '10.5px',
                                fontWeight: 800,
                                background: isActiveProd ? '#dcfce7' : '#fee2e2',
                                color: isActiveProd ? '#15803d' : '#b91c1c',
                                cursor: 'pointer'
                              }}
                            >
                              {isActiveProd ? '● Active' : '○ Off'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleProductStatus(p, 'is_online')}
                              style={{
                                padding: '4px 8px',
                                borderRadius: '999px',
                                border: 'none',
                                fontSize: '10.5px',
                                fontWeight: 700,
                                background: isOnlineProd ? '#eff6ff' : '#f1f5f9',
                                color: isOnlineProd ? '#1d4ed8' : '#64748b',
                                cursor: 'pointer'
                              }}
                            >
                              {isOnlineProd ? 'Online' : 'In-Store'}
                            </button>
                          </div>

                          <div className="mobile-record-actions">
                            <button type="button" className="mobile-record-action-btn" onClick={() => openEditModal(p)} aria-label="Edit product">
                              <Icon name="edit" size={13} /> Edit
                            </button>
                            <button type="button" className="mobile-record-action-btn" style={{ color: '#065935', borderColor: '#86efac', background: '#f0fdf4' }} onClick={() => handleOpenBarcodePopup(p)} aria-label="Product barcode">
                              <Icon name="barcode" size={13} />
                            </button>
                            <button type="button" className="mobile-record-action-btn" style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }} onClick={() => handleDelete(p.id, p.name)} aria-label="Delete product">
                              <Icon name="trash" size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <PaginationBar
              page={productsPagination.page}
              totalItems={productsPagination.totalItems}
              pageSize={productsPagination.pageSize}
              onPageChange={productsPagination.setPage}
              onPageSizeChange={productsPagination.setPageSize}
              itemLabel="products"
            />
          </div>
        </div>
      </div>

      {/* Hidden file input for replacing an image */}
      <input
        type="file"
        ref={replaceFileInputRef}
        style={{ display: 'none' }}
        accept="image/*"
        onChange={handleReplaceImageFileChange}
      />

      {/* Add / Edit Product Modal (Full Screen) */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingProduct ? `Edit Product: ${editingProduct.name}` : 'Add New Product'}
        fullScreen={true}
      >
        <form onSubmit={handleSubmit} style={{ paddingRight: '8px' }}>
          {vendorBillContext && (
            <div style={{ background: '#fef3c7', border: '1px solid #fde68a', borderRadius: '8px', padding: '10px 14px', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '18px' }}>📦</span>
              <div style={{ fontSize: '12.5px', color: '#92400e', fontWeight: 700 }}>
                Creating product from Vendor Management. Once saved, this product will automatically be inserted into your Purchase Bill!
              </div>
            </div>
          )}

          {/* Basic Details */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '16px' }}>
            <div className="form-group">
              <label className="form-label">Product Name *</label>
              <input
                type="text"
                required
                className="form-control"
                value={formData.name}
                onChange={(e) => {
                  const val = e.target.value;
                  const autoSlug = generateSlug(val);
                  const newFormData = { ...formData, name: val, slug: autoSlug };

                  // Auto-update SEO title if blank or currently synced with previous title
                  const prevAutoTitle = formData.name ? `${formData.name} | NP Grand Shopping` : '';
                  if (!formData.seo_title || formData.seo_title === prevAutoTitle) {
                    newFormData.seo_title = val ? `${val} | NP Grand Shopping` : '';
                  }

                  // Auto-populate keywords if empty
                  if (!formData.seo_keywords && val) {
                    const seo = autoGenerateSeo(newFormData);
                    newFormData.seo_keywords = seo.seo_keywords;
                    if (!formData.seo_description) {
                      newFormData.seo_description = seo.seo_description;
                    }
                  }

                  setFormData(newFormData);
                }}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Category</label>
              <select
                className="form-control"
                value={formData.category_id}
                onChange={(e) => {
                  const catId = e.target.value;
                  const catObj = categories.find(c => String(c.id) === String(catId));
                  setFormData(prev => ({
                    ...prev,
                    category_id: catId,
                    gender: catObj?.gender && catObj.gender !== 'all' ? catObj.gender : prev.gender
                  }));
                }}
              >
                <option value="">-- Select Category --</option>
                {categoryOptions.map(({ cat, depth }) => (
                  <option
                    key={cat.id}
                    value={cat.id}
                    style={
                      depth === 0
                        ? { fontWeight: 700, background: '#f1f5f9' }
                        : depth === 1
                        ? { fontWeight: 400, background: '#e0f2fe' }
                        : { fontWeight: 400, fontStyle: 'italic', background: '#f3e8ff' }
                    }
                  >
                    {depth > 0 ? `${'\u00A0\u00A0'.repeat(depth)}↳ ` : ''}{cat.name} ({cat.gender || 'none'})
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label className="form-label" style={{ marginBottom: 0 }}>Brand</label>
                <button
                  type="button"
                  onClick={() => openBrandModal()}
                  style={{
                    background: '#ecfdf5',
                    border: '1px solid #bbf7d0',
                    color: '#065935',
                    fontWeight: 700,
                    fontSize: '11.5px',
                    padding: '2px 8px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                  title="Add, edit, or delete brands"
                >
                  + Add / Manage Brands
                </button>
              </div>
              <select
                className="form-control"
                value={formData.brand || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__add_new__') {
                    openBrandModal();
                  } else {
                    setFormData({ ...formData, brand: val });
                  }
                }}
              >
                <option value="">-- Select Brand --</option>
                {formData.brand && !brandOptions.includes(formData.brand) && (
                  <option value={formData.brand}>{formData.brand}</option>
                )}
                {brandOptions.map(bName => (
                  <option key={bName} value={bName}>{bName}</option>
                ))}
                <option value="__add_new__" style={{ fontWeight: 800, color: '#065935', background: '#ecfdf5' }}>
                  ➕ + Add New Brand...
                </option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Department / Gender</label>
              <select
                className="form-control"
                value={formData.gender || 'none'}
                onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
              >
                <option value="women">👩 Women</option>
                <option value="men">👤 Men</option>
                <option value="boys">👦 Boys</option>
                <option value="girls">👧 Girls</option>
                <option value="kids">🧒 Kids</option>
                <option value="all">🌐 All / Unisex</option>
                <option value="none">🚫 No Department</option>
              </select>
            </div>
          </div>

          {/* Slug (URL Handle) with Auto-generation */}
          <div className="form-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
              <label className="form-label" style={{ margin: 0 }}>Product Slug (URL Handle) *</label>
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                style={{ padding: '2px 8px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                onClick={() => setFormData({ ...formData, slug: generateSlug(formData.name) })}
                title="Regenerate slug from current product title"
              >
                ⚡ Auto Slug from Title
              </button>
            </div>
            <input
              type="text"
              required
              placeholder="e.g. the-everyday-tote"
              className="form-control"
              value={formData.slug}
              onChange={(e) => setFormData({ ...formData, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, '') })}
            />
            <span style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '2px', display: 'block' }}>
              Storefront URL: <code>/product/{formData.slug || 'your-slug'}</code>
            </span>
          </div>

          {/* Pricing & Badge */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
            <div className="form-group">
              <label className="form-label">Selling / Regular Price (₹) *</label>
              <input
                type="number"
                step="0.01"
                required
                className="form-control"
                value={formData.price}
                onChange={(e) => updateCostingFields({ price: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Sale / Offer Price (₹)</label>
              <input
                type="number"
                step="0.01"
                className="form-control"
                value={formData.sale_price}
                onChange={(e) => updateCostingFields({ sale_price: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Badge</label>
              <input
                type="text"
                placeholder="Bestseller, New, Trending"
                className="form-control"
                value={formData.badge}
                onChange={(e) => setFormData({ ...formData, badge: e.target.value })}
              />
            </div>
          </div>

          {/* Internal Purchase & Costing */}
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '14px 16px', marginTop: '16px' }}>
            <div>
              <strong style={{ fontSize: '14px', color: '#92400e' }}>Internal Purchase &amp; Costing</strong>
              <p style={{ fontSize: '12px', color: '#a16207', margin: '2px 0 0' }}>
                Purchase rate is for internal use only. It appears on internal barcode labels, not on the storefront.
              </p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginTop: '12px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Purchase Rate (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  className="form-control"
                  value={formData.purchased_rate}
                  placeholder="0.00"
                  onChange={(e) => updateCostingFields({ purchased_rate: e.target.value, purchase_price: e.target.value })}
                />
                <span style={{ fontSize: '11px', color: '#a16207' }}>Internal only</span>
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">MRP (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  className="form-control"
                  value={formData.mrp}
                  placeholder="0.00"
                  onChange={(e) => updateCostingFields({ mrp: e.target.value })}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">GST Type</label>
                <select
                  className="form-control"
                  value={formData.gst_type}
                  onChange={(e) => updateCostingFields({ gst_type: e.target.value })}
                >
                  <option value="exclusive">Exclusive</option>
                  <option value="inclusive">Inclusive</option>
                </select>
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">GST Rate (%)</label>
                <select
                  className="form-control"
                  value={String(formData.gst_rate ?? '')}
                  onChange={(e) => updateCostingFields({ gst_rate: e.target.value })}
                >
                  {[0, 5, 12, 18, 28].map(rate => (
                    <option key={rate} value={String(rate)}>{rate}%</option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', marginTop: '10px', fontSize: '12px', color: '#92400e', fontWeight: 700 }}>
              <span>Landing Cost: {formData.landing_cost ? `₹${formData.landing_cost}` : '—'}</span>
              <span>Purchase Margin: {formData.purchase_margin ? `${formData.purchase_margin}%` : '—'}</span>
              <span>Landing Margin: {formData.landing_margin ? `${formData.landing_margin}%` : '—'}</span>
            </div>
          </div>

          {/* Tagline & Description */}
          <div className="form-group">
            <label className="form-label">Tagline</label>
            <input
              type="text"
              placeholder="Short catchy summary..."
              className="form-control"
              value={formData.tagline}
              onChange={(e) => setFormData({ ...formData, tagline: e.target.value })}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Full Description</label>
            <textarea
              rows={3}
              className="form-control"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            />
          </div>

          {/* Dimensions Section with separate W:, H:, L: */}
          <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', marginBottom: '18px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <label className="form-label" style={{ fontWeight: 600, color: 'var(--ink)', margin: 0 }}>
                Product Dimensions (Separate W, H, L in cm)
              </label>
              <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Auto-converts to inches below</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>W: Width (cm)</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="e.g. 30"
                  className="form-control"
                  value={formData.dimension_w}
                  onChange={(e) => handleDimensionChange('dimension_w', e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>H: Height (cm)</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="e.g. 44"
                  className="form-control"
                  value={formData.dimension_h}
                  onChange={(e) => handleDimensionChange('dimension_h', e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>L: Length / Depth (cm)</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="e.g. 14"
                  className="form-control"
                  value={formData.dimension_l}
                  onChange={(e) => handleDimensionChange('dimension_l', e.target.value)}
                />
              </div>
            </div>

            <div style={{ marginTop: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label className="form-label" style={{ fontSize: '12px', fontWeight: 600, margin: 0 }}>
                  Product Dimensions (Inches) / Summary Text
                </label>
                <span style={{ fontSize: '11px', color: '#10b981', fontWeight: 500 }}>
                  Auto-calculated from cm (Editable)
                </span>
              </div>
              <input
                type="text"
                placeholder='e.g. 15.7" H x 12.6" W x 17.7" D'
                className="form-control"
                value={formData.dimensions}
                onChange={(e) => setFormData({ ...formData, dimensions: e.target.value })}
              />
            </div>
          </div>

          {/* Showcase Visibility Checkboxes: New Arrival & Best Selling */}
          <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', marginBottom: '18px', border: '1px solid #e2e8f0' }}>
            <div style={{ marginBottom: '10px' }}>
              <label className="form-label" style={{ fontWeight: 600, color: 'var(--ink)', margin: 0 }}>
                Homepage Showcase Badges & Sections
              </label>
              <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                Check to display this product in dedicated homepage showcase sections.
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', background: '#fff', padding: '10px 14px', borderRadius: '6px', border: formData.is_new_arrival ? '1.5px solid #10b981' : '1px solid #e5e7eb', transition: 'border-color 0.2s' }}>
                <input
                  type="checkbox"
                  style={{ width: '18px', height: '18px', accentColor: '#10b981', cursor: 'pointer' }}
                  checked={Boolean(formData.is_new_arrival)}
                  onChange={(e) => setFormData({ ...formData, is_new_arrival: e.target.checked })}
                />
                <div>
                  <strong style={{ fontSize: '13px', display: 'block', color: 'var(--ink)' }}>New Arrival</strong>
                  <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Show in New Arrivals section</span>
                </div>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', background: '#fff', padding: '10px 14px', borderRadius: '6px', border: formData.is_best_selling ? '1.5px solid #f59e0b' : '1px solid #e5e7eb', transition: 'border-color 0.2s' }}>
                <input
                  type="checkbox"
                  style={{ width: '18px', height: '18px', accentColor: '#f59e0b', cursor: 'pointer' }}
                  checked={Boolean(formData.is_best_selling)}
                  onChange={(e) => setFormData({ ...formData, is_best_selling: e.target.checked })}
                />
                <div>
                  <strong style={{ fontSize: '13px', display: 'block', color: 'var(--ink)' }}>Best Selling</strong>
                  <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Show in Best Selling section</span>
                </div>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', background: '#fff', padding: '10px 14px', borderRadius: '6px', border: formData.is_featured ? '1.5px solid #3b82f6' : '1px solid #e5e7eb', transition: 'border-color 0.2s' }}>
                <input
                  type="checkbox"
                  style={{ width: '18px', height: '18px', accentColor: '#3b82f6', cursor: 'pointer' }}
                  checked={Boolean(formData.is_featured)}
                  onChange={(e) => setFormData({ ...formData, is_featured: e.target.checked })}
                />
                <div>
                  <strong style={{ fontSize: '13px', display: 'block', color: 'var(--ink)' }}>Featured Collection</strong>
                  <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Curated catalog showcase</span>
                </div>
              </label>
</div>
</div>

          {/* Active Status & Online Status */}
          <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', marginBottom: '18px', border: '1px solid #e2e8f0' }}>
            <div style={{ marginBottom: '10px' }}>
              <label className="form-label" style={{ fontWeight: 600, color: 'var(--ink)', margin: 0 }}>
                Product Status
              </label>
              <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                Control product visibility and sales channel availability.
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', background: '#fff', padding: '10px 14px', borderRadius: '6px', border: formData.is_active ? '1.5px solid #10b981' : '1px solid #e5e7eb', transition: 'border-color 0.2s' }}>
                <input
                  type="checkbox"
                  style={{ width: '18px', height: '18px', accentColor: '#10b981', cursor: 'pointer' }}
                  checked={Boolean(formData.is_active)}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                />
                <div>
                  <strong style={{ fontSize: '13px', display: 'block', color: 'var(--ink)' }}>Active</strong>
                  <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Product visible in storefront</span>
                </div>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', background: '#fff', padding: '10px 14px', borderRadius: '6px', border: formData.is_online ? '1.5px solid #3b82f6' : '1px solid #e5e7eb', transition: 'border-color 0.2s' }}>
                <input
                  type="checkbox"
                  style={{ width: '18px', height: '18px', accentColor: '#3b82f6', cursor: 'pointer' }}
                  checked={Boolean(formData.is_online)}
                  onChange={(e) => setFormData({ ...formData, is_online: e.target.checked })}
                />
                <div>
                  <strong style={{ fontSize: '13px', display: 'block', color: 'var(--ink)' }}>Show Online</strong>
                  <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Product available on online store</span>
                </div>
              </label>

              {/* Show in Branch - Super Admin Only */}
              {isSuperAdmin && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', background: '#fff', padding: '10px 14px', borderRadius: '6px', border: isBranchActive ? '1.5px solid #8b5cf6' : '1px solid #e5e7eb', transition: 'border-color 0.2s' }}>
                  <input
                    type="checkbox"
                    style={{ width: '18px', height: '18px', accentColor: '#8b5cf6', cursor: 'pointer' }}
                    checked={Boolean(isBranchActive)}
                    onChange={(e) => setIsBranchActive(e.target.checked)}
                  />
                  <div>
                    <strong style={{ fontSize: '13px', display: 'block', color: 'var(--ink)' }}>Show in Branch</strong>
                    <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Product visible in branch POS</span>
                  </div>
                </label>
              )}
            </div>

            {/* Branch Selection & Quantity Update - Super Admin Only */}
            {isSuperAdmin && (
              <div style={{ marginTop: '14px', padding: '14px 16px', background: '#ffffff', borderRadius: '8px', border: '1px solid #cbd5e1', display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1 1 280px' }}>
                  <span style={{ fontSize: '22px' }}>🏢</span>
                  <div style={{ flex: 1 }}>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Select Branch
                    </label>
                    <select
                      value={selectedBranchId}
                      onChange={(e) => handleBranchSelectChange(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        borderRadius: '6px',
                        border: '1.5px solid #0ea5e9',
                        fontSize: '13px',
                        fontWeight: 700,
                        background: '#fff',
                        color: '#0369a1',
                        cursor: 'pointer'
                      }}
                    >
                      {branches.filter(b => b.code !== 'MAIN').map(b => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Branch Stock (Qty)
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <input
                        type="number"
                        min="0"
                        value={branchStockQty}
                        onChange={(e) => {
                          const val = e.target.value;
                          setBranchStockQty(val);
                          if (variants.length === 1) {
                            setVariants(prev => prev.map((v, i) => i === 0 ? { ...v, branch_stock: parseInt(val, 10) || 0 } : v));
                          }
                        }}
                        placeholder="0"
                        style={{
                          width: '110px',
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: '1.5px solid #10b981',
                          fontSize: '14px',
                          fontWeight: 800,
                          textAlign: 'center',
                          color: '#065935',
                          background: '#f0fdf4'
                        }}
                      />
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>units</span>
                    </div>
                  </div>

                  {editingProduct && (
                    <button
                      type="button"
                      onClick={handleQuickUpdateBranchStock}
                      disabled={isUpdatingBranchStock}
                      style={{
                        marginTop: '16px',
                        padding: '8px 16px',
                        borderRadius: '6px',
                        background: '#065935',
                        color: '#ffffff',
                        border: 'none',
                        fontSize: '12.5px',
                        fontWeight: 800,
                        cursor: isUpdatingBranchStock ? 'not-allowed' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px'
                      }}
                      title="Quickly save and update this product's branch stock in the database"
                    >
                      <span>{isUpdatingBranchStock ? '⏳' : '💾'}</span>
                      <span>{isUpdatingBranchStock ? 'Updating...' : 'Update Qty'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Manufacturing & Expiry Dates */}
          <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', marginBottom: '18px', border: '1px solid #e2e8f0' }}>
            <div style={{ marginBottom: '12px' }}>
              <strong style={{ fontSize: '14px', color: 'var(--ink)' }}>Manufacturing &amp; Expiry Dates</strong>
              <p style={{ fontSize: '12px', color: 'var(--muted)', margin: '2px 0 0' }}>
                These dates are also captured from vendor purchase bills and kept in sync with the product record.
              </p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>Manufacturing Date</label>
                  {formData.manufacturing_date && (
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, manufacturing_date: '' })}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#64748b',
                        fontSize: '11px',
                        cursor: 'pointer',
                        padding: 0,
                        textDecoration: 'underline'
                      }}
                      title="Clear manufacturing date"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {(() => {
                  const mfgParts = String(formData.manufacturing_date || '').split('-');
                  const mfgYear = mfgParts[0] && mfgParts[0].length === 4 ? mfgParts[0] : '';
                  const mfgMonth = mfgParts[1] ? mfgParts[1].padStart(2, '0') : '';
                  const currentYear = new Date().getFullYear();
                  const yearList = Array.from({ length: 22 }, (_, i) => (currentYear + 2) - i);

                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px', marginTop: '6px' }}>
                      <select
                        className="form-control"
                        value={mfgMonth}
                        onChange={(e) => {
                          const newMonth = e.target.value;
                          const yr = mfgYear || String(currentYear);
                          if (newMonth) {
                            setFormData({ ...formData, manufacturing_date: `${yr}-${newMonth}-01` });
                          } else if (!mfgYear) {
                            setFormData({ ...formData, manufacturing_date: '' });
                          } else {
                            setFormData({ ...formData, manufacturing_date: '' });
                          }
                        }}
                      >
                        <option value="">Month</option>
                        <option value="01">01 - Jan</option>
                        <option value="02">02 - Feb</option>
                        <option value="03">03 - Mar</option>
                        <option value="04">04 - Apr</option>
                        <option value="05">05 - May</option>
                        <option value="06">06 - Jun</option>
                        <option value="07">07 - Jul</option>
                        <option value="08">08 - Aug</option>
                        <option value="09">09 - Sep</option>
                        <option value="10">10 - Oct</option>
                        <option value="11">11 - Nov</option>
                        <option value="12">12 - Dec</option>
                      </select>
                      <select
                        className="form-control"
                        value={mfgYear}
                        onChange={(e) => {
                          const newYear = e.target.value;
                          const mo = mfgMonth || '01';
                          if (newYear) {
                            setFormData({ ...formData, manufacturing_date: `${newYear}-${mo}-01` });
                          } else {
                            setFormData({ ...formData, manufacturing_date: '' });
                          }
                        }}
                      >
                        <option value="">Year</option>
                        {yearList.map(yr => (
                          <option key={yr} value={String(yr)}>{yr}</option>
                        ))}
                      </select>
                    </div>
                  );
                })()}
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>Expiry Date</label>
                  {formData.expiry_date && (
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, expiry_date: '' })}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#64748b',
                        fontSize: '11px',
                        cursor: 'pointer',
                        padding: 0,
                        textDecoration: 'underline'
                      }}
                      title="Clear expiry date"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {(() => {
                  const expParts = String(formData.expiry_date || '').split('-');
                  const expYear = expParts[0] && expParts[0].length === 4 ? expParts[0] : '';
                  const expMonth = expParts[1] ? expParts[1].padStart(2, '0') : '';
                  const currentYear = new Date().getFullYear();
                  // Expiry dates are typically current year or up to 15 years in the future
                  const expYearList = Array.from({ length: 18 }, (_, i) => (currentYear - 2) + i);

                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px', marginTop: '6px' }}>
                      <select
                        className="form-control"
                        value={expMonth}
                        onChange={(e) => {
                          const newMonth = e.target.value;
                          const yr = expYear || String(currentYear);
                          if (newMonth) {
                            setFormData({ ...formData, expiry_date: `${yr}-${newMonth}-01` });
                          } else {
                            setFormData({ ...formData, expiry_date: '' });
                          }
                        }}
                      >
                        <option value="">Month</option>
                        <option value="01">01 - Jan</option>
                        <option value="02">02 - Feb</option>
                        <option value="03">03 - Mar</option>
                        <option value="04">04 - Apr</option>
                        <option value="05">05 - May</option>
                        <option value="06">06 - Jun</option>
                        <option value="07">07 - Jul</option>
                        <option value="08">08 - Aug</option>
                        <option value="09">09 - Sep</option>
                        <option value="10">10 - Oct</option>
                        <option value="11">11 - Nov</option>
                        <option value="12">12 - Dec</option>
                      </select>
                      <select
                        className="form-control"
                        value={expYear}
                        onChange={(e) => {
                          const newYear = e.target.value;
                          const mo = expMonth || '01';
                          if (newYear) {
                            setFormData({ ...formData, expiry_date: `${newYear}-${mo}-01` });
                          } else {
                            setFormData({ ...formData, expiry_date: '' });
                          }
                        }}
                      >
                        <option value="">Year</option>
                        {expYearList.map(yr => (
                          <option key={yr} value={String(yr)}>{yr}</option>
                        ))}
                      </select>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* Materials & Care Instructions (Shown in PDP Materials & Care Tab) */}
          <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', marginBottom: '18px', border: '1px solid #e2e8f0' }}>
            <div style={{ marginBottom: '12px' }}>
              <strong style={{ fontSize: '14px', color: 'var(--ink)' }}>Materials & Care Instructions</strong>
              <p style={{ fontSize: '12px', color: 'var(--muted)', margin: '2px 0 0' }}>
                These details display directly under the &quot;Materials &amp; Care&quot; tab on the product detail page.
              </p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Materials &amp; Fabric</label>
                <textarea
                  rows={3}
                  placeholder="e.g. Crafted with 100% GOTS-certified heavyweight organic cotton canvas and vegetable-tanned full grain leather trims."
                  className="form-control"
                  value={formData.materials}
                  onChange={(e) => setFormData({ ...formData, materials: e.target.value })}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Care Instructions</label>
                <textarea
                  rows={3}
                  placeholder="e.g. Spot clean with warm water and mild organic detergent. Air dry in shade. Avoid machine washing."
                  className="form-control"
                  value={formData.care_instructions}
                  onChange={(e) => setFormData({ ...formData, care_instructions: e.target.value })}
                />
              </div>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: '18px' }}>
            <label className="form-label">Shipping &amp; Delivery Information</label>
            <input
              type="text"
              placeholder="e.g. Free standard insured shipping across India on all orders over ₹499. Dispatches within 24 hours."
              className="form-control"
              value={formData.shipping_info}
              onChange={(e) => setFormData({ ...formData, shipping_info: e.target.value })}
            />
          </div>

          {/* SEO Metadata & Search Preview */}
          <div style={{ background: '#f0fdf4', padding: '16px', borderRadius: '8px', marginBottom: '18px', border: '1px solid #bbf7d0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <strong style={{ fontSize: '14px', color: '#166534' }}>Search Engine Optimization (SEO)</strong>
                  <span style={{ fontSize: '11px', background: '#dcfce7', color: '#15803d', padding: '2px 8px', borderRadius: '12px', fontWeight: 600 }}>Google Ready</span>
                </div>
                <p style={{ fontSize: '12px', color: '#15803d', margin: '2px 0 0' }}>
                  Configure Google title, meta description, and search keywords for this product.
                </p>
              </div>
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                style={{ padding: '6px 12px', fontSize: '12px', background: '#ffffff', borderColor: '#86efac', color: '#166534', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                onClick={() => {
                  const seo = autoGenerateSeo();
                  setFormData({
                    ...formData,
                    seo_title: seo.seo_title,
                    seo_description: seo.seo_description,
                    seo_keywords: seo.seo_keywords
                  });
                }}
              >
                <span>⚡ Auto-Generate SEO from Details</span>
              </button>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ color: '#166534' }}>SEO Meta Title</label>
              <input
                type="text"
                placeholder="e.g. The Everyday Tote | NP Grand Shopping"
                className="form-control"
                value={formData.seo_title}
                onChange={(e) => setFormData({ ...formData, seo_title: e.target.value })}
                maxLength={70}
              />
              <div style={{ fontSize: '11px', color: '#15803d', marginTop: '2px', display: 'flex', justifyContent: 'space-between' }}>
                <span>Recommended: 50-60 characters for best Google display</span>
                <span>{(formData.seo_title || '').length}/70</span>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" style={{ color: '#166534' }}>SEO Meta Description</label>
              <textarea
                rows={2}
                placeholder="e.g. Crafted with organic cotton canvas. Shop The Everyday Tote online at NP Grand Shopping with fast delivery and easy returns."
                className="form-control"
                value={formData.seo_description}
                onChange={(e) => setFormData({ ...formData, seo_description: e.target.value })}
                maxLength={160}
              />
              <div style={{ fontSize: '11px', color: '#15803d', marginTop: '2px', display: 'flex', justifyContent: 'space-between' }}>
                <span>Recommended: 150-160 characters</span>
                <span>{(formData.seo_description || '').length}/160</span>
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ color: '#166534' }}>SEO Meta Keywords (comma separated)</label>
              <input
                type="text"
                placeholder="e.g. tote bag, organic canvas, everyday carry, shopping, accessories"
                className="form-control"
                value={formData.seo_keywords}
                onChange={(e) => setFormData({ ...formData, seo_keywords: e.target.value })}
              />
            </div>

            {/* Google Search Live Preview */}
            {(formData.name || formData.seo_title) && (
              <div style={{ marginTop: '12px', padding: '10px 14px', background: '#ffffff', borderRadius: '6px', border: '1px solid #dcfce7' }}>
                <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#65a30d', fontWeight: 700, marginBottom: '4px' }}>Google Search Preview</div>
                <div style={{ fontSize: '15px', color: '#1a0dab', fontWeight: 500, lineHeight: 1.3, textDecoration: 'underline' }}>
                  {formData.seo_title || `${formData.name || 'Product'} | NP Grand Shopping`}
                </div>
                <div style={{ fontSize: '12px', color: '#006621', lineHeight: 1.4 }}>
                  https://npgrandshopping.com/product/{formData.slug || 'product-slug'}
                </div>
                <div style={{ fontSize: '12px', color: '#545454', lineHeight: 1.4, marginTop: '2px' }}>
                  {formData.seo_description || (formData.description ? formData.description.slice(0, 150) : 'Buy authentic products online from NP Grand Shopping.')}
                </div>
              </div>
            )}
          </div>

          {/* Color Options with Image Upload & Qty per Color */}
          <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', marginBottom: '18px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <strong style={{ fontSize: '14px', color: 'var(--ink)' }}>Color Variants, Stock Quantity & Color Images</strong>
                <p style={{ fontSize: '12px', color: 'var(--muted)', margin: 0 }}>
                  Specify color name, hex code, live stock inventory (qty), and specific image for each color.
                </p>
              </div>
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                style={{ padding: '4px 10px', fontSize: '12px' }}
                onClick={handleAddVariant}
              >
                <Icon name="plus" size={14} />
                <span>Add Color</span>
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {variants.map((v, idx) => (
                <div
                  key={idx}
                  style={{
                    background: '#ffffff',
                    padding: '14px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px'
                  }}
                >
                  {/* Tier 1: Attributes & Stock */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isSuperAdmin ? '1.1fr 1fr 125px 0.85fr 75px 85px 1.4fr auto' : '1.1fr 1fr 130px 0.9fr 85px 1.5fr auto',
                      gap: '10px',
                      alignItems: 'center'
                    }}
                  >
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '3px' }}>
                        Model Name
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="e.g. Model No / Design"
                        style={{ height: '36px', fontSize: '13px' }}
                        value={v.model_name || ''}
                        onChange={(e) => handleVariantChange(idx, 'model_name', e.target.value)}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '3px' }}>
                        Color Name
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="e.g. Warm Oatmeal"
                        style={{ height: '36px', fontSize: '13px' }}
                        value={v.color_name}
                        onChange={(e) => handleVariantChange(idx, 'color_name', e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '3px' }}>
                        Color
                      </label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                        <input
                          type="color"
                          style={{ width: '28px', height: '32px', padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}
                          value={v.color_hex || '#000000'}
                          onChange={(e) => handleVariantChange(idx, 'color_hex', e.target.value)}
                        />
                        <span style={{ fontSize: '10px', color: '#64748b', fontFamily: 'monospace' }}>{v.color_hex}</span>
                        <button
                          type="button"
                          onClick={() => setColorPickerVariantIdx(idx)}
                          title="Pick color from uploaded product/variant image"
                          style={{
                            padding: '3px 7px',
                            fontSize: '10.5px',
                            fontWeight: 700,
                            borderRadius: '5px',
                            border: '1px solid #cbd5e1',
                            background: '#f8fafc',
                            color: '#0f172a',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          Pick Color
                        </button>
                      </div>
                    </div>

                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '3px' }}>
                        Size (Optional)
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="e.g. 18L, M, Free Size"
                        style={{ height: '36px', fontSize: '12.5px' }}
                        value={v.size_name || ''}
                        onChange={(e) => handleVariantChange(idx, 'size_name', e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '3px' }}>
                        Main Stock
                      </label>
                      <input
                        type="number"
                        min="0"
                        className="form-control"
                        placeholder="0"
                        style={{ height: '36px', fontSize: '13px', fontWeight: 700 }}
                        value={v.stock_quantity}
                        onChange={(e) => handleVariantChange(idx, 'stock_quantity', parseInt(e.target.value, 10) || 0)}
                        title="Main Store stock on hand"
                      />
                    </div>

                    {isSuperAdmin && (
                      <div>
                        <label style={{ fontSize: '11px', fontWeight: 700, color: '#7c3aed', display: 'block', marginBottom: '3px' }}>
                          {selectedBranchObj?.name ? `${selectedBranchObj.name.split(' ')[0]} Qty` : 'Branch Qty'}
                        </label>
                        <input
                          type="number"
                          min="0"
                          className="form-control"
                          placeholder="0"
                          style={{
                            height: '36px',
                            fontSize: '13px',
                            fontWeight: 700,
                            borderColor: '#8b5cf6',
                            background: '#f5f3ff',
                            color: '#5b21b6'
                          }}
                          value={v.branch_stock !== undefined ? v.branch_stock : 0}
                          onChange={(e) => handleVariantChange(idx, 'branch_stock', parseInt(e.target.value, 10) || 0)}
                          title={`Stock in ${selectedBranchObj?.name || 'Selected Branch'}`}
                        />
                      </div>
                    )}

                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '3px' }}>
                        Barcode (Code 128)
                      </label>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <input
                          type="text"
                          data-variant-scan="true"
                          className="form-control"
                          placeholder="Scan / type barcode"
                          style={{ height: '36px', fontSize: '12px', fontFamily: 'monospace', minWidth: 0, flex: 1 }}
                          value={v.barcode || ''}
                          onChange={(e) => handleVariantChange(idx, 'barcode', e.target.value.trim())}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.stopPropagation();
                              handleDetectVariantBarcode(idx, e.currentTarget.value);
                            }
                          }}
                          title="Focus here and scan barcode or press Enter to auto-detect"
                        />
                        <button
                          type="button"
                          className="admin-btn admin-btn-outline"
                          disabled={detectingVariantIdx === idx || !v.barcode}
                          onClick={() => handleDetectVariantBarcode(idx, v.barcode)}
                          style={{
                            height: '36px',
                            padding: '0 8px',
                            fontSize: '11px',
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            background: '#f8fafc',
                            borderColor: '#cbd5e1',
                            cursor: detectingVariantIdx === idx ? 'not-allowed' : 'pointer'
                          }}
                          title="Detect product/variant details from barcode"
                        >
                          {detectingVariantIdx === idx ? '⏳' : '🔍'}
                        </button>
                      </div>
                      {v._detectionMsg && (
                        <div
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            marginTop: '3px',
                            color: v._detectionType === 'success' ? '#15803d' : v._detectionType === 'info' ? '#1d4ed8' : '#b91c1c',
                            lineHeight: 1.2
                          }}
                        >
                          {v._detectionMsg}
                        </div>
                      )}
                    </div>

                    <div style={{ paddingTop: '16px' }}>
                      <button
                        type="button"
                        className="admin-btn admin-btn-outline"
                        style={{ color: '#ef4444', borderColor: '#fca5a5', background: '#fef2f2', padding: '6px 9px' }}
                        onClick={() => handleRemoveVariant(idx)}
                        title="Remove variant"
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Tier 2: Purchase Rate, MRP, Selling/Regular Price, Sale/Offer Price & Color Image */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '120px 120px 130px 130px 1fr',
                      gap: '10px',
                      alignItems: 'center',
                      background: '#f8fafc',
                      padding: '10px 12px',
                      borderRadius: '6px',
                      border: '1px solid #e2e8f0'
                    }}
                  >
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 800, color: '#4338ca', display: 'block', marginBottom: '3px' }}>
                        Purchase Rate (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="form-control"
                        placeholder={formData.purchased_rate || formData.purchase_price ? `e.g. ${formData.purchased_rate || formData.purchase_price}` : 'Rate'}
                        style={{ height: '34px', fontSize: '12.5px', fontWeight: 700, background: '#ffffff', color: '#3730a3' }}
                        value={v.purchase_price !== undefined && v.purchase_price !== null ? v.purchase_price : ''}
                        onChange={(e) => handleVariantChange(idx, 'purchase_price', e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '3px' }}>
                        MRP (₹) <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="form-control"
                        placeholder={formData.mrp ? `e.g. ${formData.mrp}` : 'MRP'}
                        style={{ height: '34px', fontSize: '12.5px', fontWeight: 700, background: '#ffffff' }}
                        value={v.mrp !== undefined && v.mrp !== null ? v.mrp : ''}
                        onChange={(e) => handleVariantChange(idx, 'mrp', e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 800, color: '#065935', display: 'block', marginBottom: '3px' }}>
                        Selling / Reg. Price (₹) <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="form-control"
                        placeholder={formData.price ? `e.g. ${formData.price}` : 'Price'}
                        style={{ height: '34px', fontSize: '12.5px', fontWeight: 700, background: '#ffffff', color: '#065935' }}
                        value={v.price !== undefined && v.price !== null ? v.price : ''}
                        onChange={(e) => handleVariantChange(idx, 'price', e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 800, color: '#b45309', display: 'block', marginBottom: '3px' }}>
                        Sale / Offer Price (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="form-control"
                        placeholder={formData.sale_price ? `e.g. ${formData.sale_price}` : 'Optional'}
                        style={{ height: '34px', fontSize: '12.5px', fontWeight: 700, background: '#ffffff', color: '#b45309' }}
                        value={v.sale_price !== undefined && v.sale_price !== null ? v.sale_price : ''}
                        onChange={(e) => handleVariantChange(idx, 'sale_price', e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '3px' }}>
                        Color Image URL / Upload
                      </label>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <input
                          type="text"
                          className="form-control"
                          placeholder="Image URL or upload"
                          style={{ height: '34px', fontSize: '12px', background: '#ffffff' }}
                          value={v.image_url || ''}
                          onChange={(e) => handleVariantChange(idx, 'image_url', e.target.value)}
                        />
                        <label
                          className="admin-btn admin-btn-outline"
                          style={{ height: '34px', padding: '0 10px', display: 'flex', alignItems: 'center', cursor: 'pointer', margin: 0, whiteSpace: 'nowrap', fontSize: '11px' }}
                          title="Upload Image for this Color"
                        >
                          <Icon name="upload" size={14} />
                          <span style={{ marginLeft: '4px' }}>{isUploadingVariantIndex === idx ? '...' : 'Upload'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={(e) => handleUploadVariantImage(idx, e.target.files[0])}
                          />
                        </label>
                        <CameraButton
                          onFileSelect={(file) => handleUploadVariantImage(idx, file)}
                          disabled={isUploadingVariantIndex === idx}
                          label="Photo"
                          maxDim={1600}
                          style={{ height: '34px', padding: '0 9px', fontSize: '11px', whiteSpace: 'nowrap' }}
                        />
                        <ExistingImageButton
                          label="Existing Image"
                          selectedUrl={v.image_url || ''}
                          disabled={isUploadingVariantIndex === idx}
                          onUrlSelect={(url) => handleVariantChange(idx, 'image_url', url)}
                          style={{ height: '34px', padding: '0 9px', fontSize: '11px', whiteSpace: 'nowrap' }}
                        />
                        {v.image_url && (
                          <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                            <img
                              src={v.image_url}
                              alt="Variant"
                              onClick={() => setPreviewImageModal({
                                url: v.image_url,
                                title: `${editingProduct?.name || formData.name || 'Variant'} — ${v.color_name || 'Variant Image'}`,
                                subtitle: v.model_name ? `Model: ${v.model_name}` : ''
                              })}
                              style={{ width: '32px', height: '32px', borderRadius: '4px', objectFit: 'cover', border: '1px solid #cbd5e1', cursor: 'zoom-in' }}
                              title="Click to view enlarged image"
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = '/assets/brand-logo.png';
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => handleVariantChange(idx, 'image_url', '')}
                              style={{
                                position: 'absolute',
                                top: '-6px',
                                right: '-6px',
                                background: '#ef4444',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '50%',
                                width: '16px',
                                height: '16px',
                                fontSize: '11px',
                                lineHeight: '15px',
                                textAlign: 'center',
                                cursor: 'pointer',
                                padding: 0,
                                fontWeight: 'bold',
                                boxShadow: '0 1px 3px rgba(0,0,0,0.3)'
                              }}
                              title="Remove image from this variant"
                            >
                              ×
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Product Gallery Management (Add, Replace, Make Primary, Remove from Product) */}
          {editingProduct && (
            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', marginBottom: '18px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
                <div>
                  <strong style={{ fontSize: '14px', color: 'var(--ink)' }}>Product Gallery Images</strong>
                  <p style={{ fontSize: '12px', color: 'var(--muted)', margin: 0 }}>
                    Remove images from this product, replace photos, or set primary cover image.
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <input
                    type="file"
                    ref={galleryFileInputRef}
                    style={{ display: 'none' }}
                    accept="image/*"
                    onChange={handleUploadGalleryImage}
                  />
                  <button
                    type="button"
                    className="admin-btn admin-btn-outline"
                    style={{ padding: '4px 10px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    onClick={() => galleryFileInputRef.current?.click()}
                    disabled={isUploadingGallery}
                  >
                    <Icon name="plus" size={14} />
                    <span>{isUploadingGallery ? 'Uploading...' : 'Add Image'}</span>
                  </button>
                  <CameraButton
                    onFileSelect={uploadGalleryFile}
                    disabled={isUploadingGallery}
                    label="Take Photo"
                    maxDim={1600}
                    style={{ padding: '4px 10px', fontSize: '12px' }}
                  />
                  <ExistingImageButton
                    label="Existing Image"
                    onUrlSelect={addExistingGalleryUrl}
                    disabled={isUploadingGallery}
                    style={{ padding: '4px 10px', fontSize: '12px' }}
                  />
                </div>
              </div>

              {productImages.length === 0 ? (
                <div style={{ padding: '16px', textAlign: 'center', fontSize: '12.5px', color: '#64748b', background: '#ffffff', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                  No images in this product&apos;s gallery yet. Use <strong>Add Image</strong>, <strong>Take Photo</strong>, or <strong>Existing Image</strong> above.
                </div>
              ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))', gap: '12px' }}>
                {productImages.map((img) => (
                  <div
                    key={img.id}
                    style={{
                      border: img.is_primary ? '2px solid #10b981' : '1px solid #e2e8f0',
                      borderRadius: '8px',
                      overflow: 'hidden',
                      position: 'relative',
                      background: '#fff',
                      display: 'flex',
                      flexDirection: 'column'
                    }}
                  >
                    <div style={{ height: '110px', background: '#f1f5f9', position: 'relative' }}>
                      <img
                        src={img.image_url}
                        alt=""
                        onClick={() => setPreviewImageModal({
                          url: img.image_url,
                          title: editingProduct?.name || formData.name || 'Gallery Image',
                          subtitle: img.is_primary ? 'Primary Cover Image' : 'Gallery Image'
                        })}
                        title="Click to view enlarged image"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'zoom-in' }}
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = '/assets/brand-logo.png';
                        }}
                      />
                      {img.is_primary ? (
                        <span
                          style={{
                            position: 'absolute',
                            top: '4px',
                            left: '4px',
                            background: '#10b981',
                            color: '#fff',
                            fontSize: '10px',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            fontWeight: 600,
                            pointerEvents: 'none'
                          }}
                        >
                          Primary
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSetPrimaryImage(img.id);
                          }}
                          style={{
                            position: 'absolute',
                            top: '4px',
                            left: '4px',
                            background: 'rgba(0,0,0,0.6)',
                            color: '#fff',
                            fontSize: '9px',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            border: 'none',
                            cursor: 'pointer'
                          }}
                        >
                          Make Primary
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', borderTop: '1px solid #e2e8f0' }}>
                      <button
                        type="button"
                        onClick={() => handleTriggerReplaceImage(img.id)}
                        style={{
                          flex: 1,
                          padding: '6px 4px',
                          fontSize: '11px',
                          border: 'none',
                          background: '#f8fafc',
                          color: '#2563eb',
                          cursor: 'pointer',
                          borderRight: '1px solid #e2e8f0'
                        }}
                        title="Replace this image"
                      >
                        Replace
                      </button>
                      <CameraButton
                        onFileSelect={(file) => replaceImageFile(file, img.id)}
                        title="Replace with a photo"
                        iconOnly
                        maxDim={1600}
                        style={{
                          padding: '6px 8px',
                          fontSize: '11px',
                          border: 'none',
                          background: '#f8fafc',
                          color: '#2563eb',
                          cursor: 'pointer',
                          borderRight: '1px solid #e2e8f0'
                        }}
                      />
                      <ExistingImageButton
                        label="Existing"
                        title="Replace with an existing uploaded image"
                        selectedUrl={img.image_url || ''}
                        onUrlSelect={(url) => replaceImageWithUrl(url, img.id)}
                        style={{
                          padding: '6px 8px',
                          fontSize: '11px',
                          border: 'none',
                          borderRadius: 0,
                          background: '#f8fafc',
                          color: '#065935',
                          cursor: 'pointer'
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteImage(img.id)}
                      style={{
                        width: '100%',
                        padding: '6px 8px',
                        fontSize: '11px',
                        fontWeight: 700,
                        border: 'none',
                        borderTop: '1px solid #fecaca',
                        background: '#fef2f2',
                        color: '#dc2626',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px'
                      }}
                      title="Remove this image from the product"
                    >
                      <Icon name="trash" size={12} />
                      <span>Remove</span>
                    </button>
                  </div>
                ))}
              </div>
              )}
            </div>
          )}

          {/* New Image Upload + Barcode Scanner (side by side) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 1fr) minmax(300px, 1.3fr)', gap: '16px', alignItems: 'start', marginBottom: '18px' }}>
            <ImageUploader
              label={editingProduct ? "Upload Additional Images (Saved to Cloudflare R2)" : "Upload Product Cover Image"}
              currentImage={selectedExistingCoverUrl || editingProduct?.primary_image || editingProduct?.gallery?.[0]}
              onFileSelect={(file) => {
                setSelectedExistingCoverUrl('');
                setSelectedFile(file);
              }}
              onUrlSelect={(url) => {
                setSelectedFile(null);
                setSelectedExistingCoverUrl(url);
              }}
            />

            {/* Scan Barcode to Auto-Detect & Fill Product Details */}
            <div className="form-group" style={{ background: '#eef6ff', border: '1.5px solid #bfdbfe', borderRadius: '10px', padding: '14px 16px', marginBottom: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '13.5px', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Icon name="barcode" size={16} />
                  <span>Scan Barcode to Auto-Detect Product</span>
                </strong>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#1d4ed8', background: '#dbeafe', padding: '3px 9px', borderRadius: '12px' }}>
                  {scanLoading ? 'Detecting…' : 'Ready'}
                </span>
              </div>
              <div style={{ fontSize: '11.5px', color: '#475569', marginBottom: '8px' }}>
                Scan with a 1D/2D USB/Bluetooth barcode or QR scanner, or enter code manually.
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  data-scan-capture="true"
                  className="form-control"
                  placeholder="Scan barcode / QR code here…"
                  value={scanCode}
                  disabled={scanLoading}
                  onChange={(e) => setScanCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    e.stopPropagation();
                    handleBarcodeScanned(scanCode);
                  }}
                  style={{ flex: '1 1 160px', height: '40px', fontSize: '14px', fontFamily: 'monospace', borderColor: '#93c5fd' }}
                />
                <button
                  type="button"
                  className="admin-btn admin-btn-primary"
                  disabled={scanLoading || !scanCode.trim()}
                  onClick={() => handleBarcodeScanned(scanCode)}
                  style={{ height: '40px', padding: '0 14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Icon name="search" size={14} />
                  <span>{scanLoading ? 'Detecting...' : 'Detect'}</span>
                </button>
              </div>

              {formData.barcode && (
                <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#1e3a8a', background: '#dbeafe', padding: '6px 12px', borderRadius: '6px' }}>
                  <Icon name="barcode" size={14} />
                  <span>Active / Scanned Barcode:</span>
                  <strong style={{ fontFamily: 'monospace', fontSize: '13px' }}>{formData.barcode}</strong>
                </div>
              )}

              {scanStatus && (
                <div
                  style={{
                    marginTop: '10px',
                    padding: '9px 12px',
                    borderRadius: '6px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    background: scanStatus.type === 'success' ? '#dcfce7' : scanStatus.type === 'error' ? '#fee2e2' : '#fef9c3',
                    color: scanStatus.type === 'success' ? '#166534' : scanStatus.type === 'error' ? '#991b1b' : '#854d0e',
                    border: `1px solid ${scanStatus.type === 'success' ? '#86efac' : scanStatus.type === 'error' ? '#fecaca' : '#fde68a'}`
                  }}
                >
                  {scanStatus.message}
                </div>
              )}
            </div>
          </div>

          {detectedProduct && (
            <div style={{ marginBottom: '18px', padding: '12px 14px', background: '#ffffff', border: '1.5px solid #93c5fd', borderRadius: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', borderBottom: '1px solid #e2e8f0', paddingBottom: '6px' }}>
                <strong style={{ fontSize: '12.5px', color: '#1e3a8a' }}>Detected Product Details</strong>
                <button
                  type="button"
                  onClick={() => applyAllDetectedFields(detectedProduct)}
                  style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '5px', padding: '5px 12px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                >
                  ✓ Apply All Fields
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px', fontSize: '12px' }}>
                <div style={{ background: '#f8fafc', padding: '7px 9px', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ overflow: 'hidden', marginRight: '6px' }}>
                    <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700 }}>NAME</div>
                    <div style={{ fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{detectedProduct.name || detectedProduct.product_name || '—'}</div>
                  </div>
                  <button type="button" onClick={() => applyDetectedField('name', detectedProduct.name || detectedProduct.product_name)} style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', borderRadius: '4px', padding: '3px 8px', fontSize: '10px', fontWeight: 800, cursor: 'pointer' }}>Pick</button>
                </div>
                <div style={{ background: '#f8fafc', padding: '7px 9px', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700 }}>PRICE / SALE</div>
                    <div style={{ fontWeight: 800, color: '#0f172a' }}>₹{detectedProduct.price || detectedProduct.sale_price || '—'}</div>
                  </div>
                  <button type="button" onClick={() => { if (detectedProduct.price) applyDetectedField('price', String(detectedProduct.price)); if (detectedProduct.sale_price) applyDetectedField('sale_price', String(detectedProduct.sale_price)); }} style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', borderRadius: '4px', padding: '3px 8px', fontSize: '10px', fontWeight: 800, cursor: 'pointer' }}>Pick</button>
                </div>
                <div style={{ background: '#f8fafc', padding: '7px 9px', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700 }}>MRP</div>
                    <div style={{ fontWeight: 800, color: '#0f172a' }}>₹{detectedProduct.mrp || '—'}</div>
                  </div>
                  <button type="button" onClick={() => applyDetectedField('mrp', String(detectedProduct.mrp || ''))} style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', borderRadius: '4px', padding: '3px 8px', fontSize: '10px', fontWeight: 800, cursor: 'pointer' }}>Pick</button>
                </div>
                {detectedProduct.category_id && (
                  <div style={{ background: '#f8fafc', padding: '7px 9px', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700 }}>CATEGORY</div>
                      <div style={{ fontWeight: 800, color: '#0f172a' }}>ID #{detectedProduct.category_id}</div>
                    </div>
                    <button type="button" onClick={() => applyDetectedField('category_id', String(detectedProduct.category_id))} style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', borderRadius: '4px', padding: '3px 8px', fontSize: '10px', fontWeight: 800, cursor: 'pointer' }}>Pick</button>
                  </div>
                )}
                {detectedProduct.description && (
                  <div style={{ background: '#f8fafc', padding: '7px 9px', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gridColumn: '1 / -1' }}>
                    <div style={{ overflow: 'hidden', marginRight: '6px' }}>
                      <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700 }}>DESCRIPTION</div>
                      <div style={{ fontSize: '11px', color: '#475569', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{detectedProduct.description}</div>
                    </div>
                    <button type="button" onClick={() => applyDetectedField('description', detectedProduct.description)} style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', borderRadius: '4px', padding: '3px 8px', fontSize: '10px', fontWeight: 800, cursor: 'pointer' }}>Pick</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Barcode Generation & Thermal Printing Section (On Product Edit Place) */}
          {editingProduct && (
            <div style={{ marginTop: '24px', background: '#f8fafc', borderRadius: '10px', border: '1.5px solid #cbd5e1', padding: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>
                    PRODUCT BARCODES &amp; THERMAL STICKERS
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                    Code 128 barcodes for hardware scanners and POS retail billing.
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleGenerateCurrentProductBarcodes(editingProduct.id)}
                  disabled={generatingProductBarcodes}
                  style={{
                    background: '#065935',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '8px 14px',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(6, 89, 53, 0.25)'
                  }}
                >
                  {generatingProductBarcodes ? 'Generating...' : '⚡ Generate / Sync Barcodes'}
                </button>
              </div>

              {loadingProductBarcodes ? (
                <div style={{ padding: '20px', textAlign: 'center', color: '#64748b', fontSize: '12.5px' }}>
                  Loading product barcodes...
                </div>
              ) : editingProductBarcodes.length === 0 ? (
                <div style={{ background: '#ffffff', padding: '18px', borderRadius: '8px', border: '1px dashed #cbd5e1', textAlign: 'center' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                    No Barcodes Generated Yet
                  </div>
                  <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '12px' }}>
                    Generate standard NP-XXXX primary and variant barcodes for in-store scanning.
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGenerateCurrentProductBarcodes(editingProduct.id)}
                    disabled={generatingProductBarcodes}
                    style={{
                      background: '#065935',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '8px 16px',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    Generate Barcodes Now
                  </button>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: '10px' }}>
                  {editingProductBarcodes.map((b, idx) => (
                    <div
                      key={b.id || idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        background: '#ffffff',
                        padding: '12px 14px',
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        flexWrap: 'wrap',
                        gap: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                        <div
                          style={{ width: '115px', height: '36px', background: '#f8fafc', padding: '2px 4px', borderRadius: '4px', border: '1px solid #e2e8f0' }}
                          dangerouslySetInnerHTML={{ __html: b.svg }}
                        />
                        <div>
                          <div style={{ fontFamily: 'monospace', fontWeight: 900, fontSize: '14px', color: '#065935' }}>
                            {b.barcode}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            <span style={{ fontWeight: 800, color: b.is_primary ? '#065935' : '#0369a1' }}>
                              {b.is_primary ? 'PRIMARY' : 'VARIANT'}
                            </span>
                            {b.color_name && ` · ${b.color_name}`}
                            {b.size_name && ` · ${b.size_name}`}
                            {b.sku && ` · SKU: ${b.sku}`}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={() => printProductThermalSticker(b, 3)}
                          style={{
                            background: '#065935',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '5px',
                            padding: '6px 12px',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                          title="Print 3x thermal labels"
                        >
                          Print 3x
                        </button>
                        <button
                          type="button"
                          onClick={() => printProductThermalSticker(b, 1)}
                          style={{
                            background: '#ffffff',
                            border: '1px solid #cbd5e1',
                            color: '#0f172a',
                            borderRadius: '5px',
                            padding: '6px 10px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                          title="Print 1 sticker"
                        >
                          Print 1x
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProductBarcode(b)}
                          style={{
                            background: '#fef2f2',
                            border: '1px solid #fecaca',
                            color: '#dc2626',
                            borderRadius: '5px',
                            padding: '6px 10px',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                          title="Delete this barcode"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="modal-footer admin-sticky-form-footer" style={{ padding: '16px 0 0', marginTop: '20px' }}>
            <button
              type="button"
              className="admin-btn admin-btn-outline"
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
              {saving ? 'Saving...' : editingProduct ? 'Save Changes' : 'Create Product'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Standalone Product Barcode & Details Quick View Popup */}
      <Modal
        isOpen={!!barcodePopupProduct}
        onClose={() => setBarcodePopupProduct(null)}
        title={`🏷️ Barcode & Labels: ${barcodePopupProduct?.name || ''}`}
        maxWidth="740px"
      >
        {barcodePopupProduct && (
          <div>
            {/* Header Product Card */}
            <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', background: '#f8fafc', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
              <img
                src={barcodePopupProduct.primary_image || barcodePopupProduct.image || barcodePopupProduct.gallery?.[0] || '/assets/brand-logo.png'}
                alt=""
                style={{ width: '64px', height: '64px', objectFit: 'cover', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#ffffff', flexShrink: 0 }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <h3 style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a', margin: '0 0 4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {barcodePopupProduct.name}
                  </h3>
                  <span style={{ fontSize: '11px', background: '#ecfdf5', color: '#065935', padding: '2px 8px', borderRadius: '4px', fontWeight: 700, border: '1px solid #a7f3d0' }}>
                    {categories.find(c => String(c.id) === String(barcodePopupProduct.category_id))?.name || 'General'}
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: '#64748b', display: 'flex', gap: '14px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span>MRP: <strong style={{ color: '#0f172a', fontWeight: 800 }}>₹{Number(barcodePopupProduct.mrp || barcodePopupProduct.price || 0).toLocaleString('en-IN')}</strong></span>
                  {barcodePopupProduct.purchased_rate && (
                    <span>Arrival/Cost: <strong style={{ color: '#475569' }}>₹{Number(barcodePopupProduct.purchased_rate).toLocaleString('en-IN')}</strong></span>
                  )}
                  {barcodePopupProduct.brand && (
                    <span>Brand: <strong style={{ color: '#065935' }}>{barcodePopupProduct.brand}</strong></span>
                  )}
                </div>
              </div>
            </div>

            {/* Sticker Format Selector Bar */}
            <div style={{ background: '#f1f5f9', padding: '10px 12px', borderRadius: '8px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569' }}>PRINT FORMAT:</span>
                <button
                  type="button"
                  onClick={() => setBarcodeStickerFormat('normal_35x25')}
                  style={{
                    padding: '5px 11px',
                    borderRadius: '6px',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    border: barcodeStickerFormat === 'normal_35x25' ? '1.5px solid #065935' : '1px solid #cbd5e1',
                    background: barcodeStickerFormat === 'normal_35x25' ? '#ecfdf5' : '#ffffff',
                    color: barcodeStickerFormat === 'normal_35x25' ? '#065935' : '#475569'
                  }}
                >
                  🏷️ Normal Sticker (35×25mm · 3-in-a-row)
                </button>
                <button
                  type="button"
                  onClick={() => setBarcodeStickerFormat('jewellery_80x12')}
                  style={{
                    padding: '5px 11px',
                    borderRadius: '6px',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    border: barcodeStickerFormat === 'jewellery_80x12' ? '1.5px solid #065935' : '1px solid #cbd5e1',
                    background: barcodeStickerFormat === 'jewellery_80x12' ? '#ecfdf5' : '#ffffff',
                    color: barcodeStickerFormat === 'jewellery_80x12' ? '#065935' : '#475569'
                  }}
                >
                  💍 Jewellery Tag (80×12mm)
                </button>
              </div>

              {popupBarcodes.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    printAllProductThermalStickers(
                      popupBarcodes,
                      barcodeStickerFormat === 'jewellery_80x12' ? 1 : 3,
                      barcodeStickerFormat
                    );
                  }}
                  style={{
                    background: '#065935',
                    color: '#ffffff',
                    border: 'none',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                >
                  🖨️ Print All Barcodes ({barcodeStickerFormat === 'jewellery_80x12' ? '1x each' : '3x each'})
                </button>
              )}
            </div>

            {barcodeStickerFormat === 'jewellery_80x12' ? (
              <JewelleryLabelControls
                style={{ marginBottom: '14px' }}
                previewItems={popupBarcodes.slice(0, 5).map(buildProductThermalItem)}
              />
            ) : (
              <NormalLabelControls
                style={{ marginBottom: '14px' }}
                previewItems={popupBarcodes.slice(0, 5).map(buildProductThermalItem)}
              />
            )}

            {/* Barcode Cards List */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <strong style={{ fontSize: '13px', color: '#0f172a' }}>
                REGISTERED PRODUCT BARCODES ({popupBarcodes.length})
              </strong>
              <button
                type="button"
                onClick={() => handleGenerateCurrentProductBarcodes(barcodePopupProduct.id)}
                disabled={generatingProductBarcodes}
                style={{
                  background: '#065935',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                {generatingProductBarcodes ? 'Generating...' : '⚡ Generate / Sync'}
              </button>
            </div>

            {loadingPopupBarcodes ? (
              <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                Loading barcodes...
              </div>
            ) : popupBarcodes.length === 0 ? (
              <div style={{ background: '#f8fafc', padding: '24px', borderRadius: '8px', border: '1px dashed #cbd5e1', textAlign: 'center' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                  No Barcodes Generated Yet
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '12px' }}>
                  Generate Code 128 barcodes formatted as NP-XXXX for thermal label printing and hardware scanners.
                </div>
                <button
                  type="button"
                  onClick={() => handleGenerateCurrentProductBarcodes(barcodePopupProduct.id)}
                  disabled={generatingProductBarcodes}
                  style={{
                    background: '#065935',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '8px 16px',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  Generate Barcodes Now
                </button>
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '14px', maxHeight: '380px', overflowY: 'auto', paddingRight: '4px' }}>
                {popupBarcodes.map((b, idx) => {
                  const mrpVal = b.mrp || barcodePopupProduct.mrp || barcodePopupProduct.price || 0;
                  const arrivalCode = b.purchase_rate_alias || b.rate_alias || '';
                  const catName = categories.find(c => String(c.id) === String(barcodePopupProduct?.category_id))?.name || barcodePopupProduct?.category_name || '';
                  const isFootwearProd = /footwear|shoe|chappal|sandal|slipper|boot|croc|heel|flat|loafer|sneaker/i.test(catName);
                  const bSize = b.size_name || b.size || '';

                  return (
                    <div
                      key={b.id || idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        background: '#ffffff',
                        padding: '12px 14px',
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                        flexWrap: 'wrap',
                        gap: '16px'
                      }}
                    >
                      {/* Left: Authentic Sticker Visual Preview */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
                        {barcodeStickerFormat === 'jewellery_80x12' ? (
                          <JewelleryStickerPreview
                            item={{
                              ...b,
                              mrp: mrpVal,
                              product_name: b.product_name || barcodePopupProduct?.name || b.name || '',
                              purchase_rate_alias: arrivalCode || b.purchase_rate_alias || b.rate_alias || ''
                            }}
                            style={{ flexShrink: 0 }}
                          />
                        ) : (
                          /* Normal 35x25mm Sticker Preview Matching Physical Roll */
                          <div style={{
                            width: '140px',
                            height: '100px',
                            border: '1.5px solid #0f172a',
                            borderRadius: '4px',
                            background: '#ffffff',
                            padding: '3px 5px',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'flex-start',
                            alignItems: 'center',
                            textAlign: 'center',
                            boxShadow: '0 2px 4px rgba(0,0,0,0.06)',
                            flexShrink: 0
                          }}>
                            {/* Pre-printed Logo Space Indicator (4.8mm) */}
                            <div style={{
                              height: '20px',
                              width: '100%',
                              border: '1px dashed #93c5fd',
                              background: '#eff6ff',
                              borderRadius: '2px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '6.5px',
                              fontWeight: 800,
                              color: '#1d4ed8'
                            }}>
                              PRE-PRINTED LOGO (4.8mm)
                            </div>

                            {/* Crisp Code 128 SVG */}
                            <div
                              style={{ height: '28px', width: '100%', marginTop: '3px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              dangerouslySetInnerHTML={{ __html: getCleanBarcodeSVG(b, { height: 28, quietZone: 8 }) || b.svg || '' }}
                            />

                            {/* Info Line: Barcode & Arrival Code (only if entered) */}
                            <div style={{ width: '100%', marginTop: '3px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '7.5px', fontWeight: 800, padding: '0 1px', lineHeight: 1 }}>
                              <span style={{ fontFamily: 'monospace', color: '#0f172a' }}>{b.barcode}</span>
                              {arrivalCode && (
                                <span style={{ maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'right', color: '#0f172a' }}>
                                  {arrivalCode}
                                </span>
                              )}
                            </div>

                            {/* MRP & Footwear Size Badge */}
                            <div style={{ fontSize: '11px', fontWeight: 900, lineHeight: 1, marginTop: '4px', color: '#000000', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                              <span><span style={{ fontSize: '7px', fontWeight: 900 }}>MRP </span>₹{Number(mrpVal).toLocaleString('en-IN')}</span>
                              {isFootwearProd && bSize && !/^(standard|one\s*size|free\s*size|default|none|n\/?a)$/i.test(String(bSize).trim()) && (
                                <span style={{ fontSize: '9px', fontWeight: 900, border: '1px solid #000', padding: '0 3px', borderRadius: '2px' }}>SZ: {String(bSize).trim()}</span>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Middle: Details & Meta */}
                        <div>
                          <div style={{ fontFamily: 'monospace', fontWeight: 900, fontSize: '15px', color: '#065935' }}>
                            {b.barcode}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '2px' }}>
                            <span style={{ fontWeight: 800, color: b.is_primary ? '#065935' : '#0369a1', background: b.is_primary ? '#ecfdf5' : '#f0f9ff', padding: '1px 6px', borderRadius: '4px' }}>
                              {b.is_primary ? 'PRIMARY' : 'VARIANT'}
                            </span>
                            {b.color_name && ` · ${b.color_name}`}
                            {b.size_name && ` · Size: ${b.size_name}`}
                            {b.sku && ` · SKU: ${b.sku}`}
                          </div>
                          <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px' }}>
                            Specs: {barcodeStickerFormat === 'jewellery_80x12' ? '80×12mm W/O Folding · 3mm tail' : '35×25mm 3-in-a-row · 4.8mm Top Logo Gap'}
                          </div>
                        </div>
                      </div>

                      {/* Right: Print Actions */}
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={() => printProductThermalSticker(b, barcodeStickerFormat === 'jewellery_80x12' ? 1 : 3, barcodeStickerFormat)}
                          style={{
                            background: '#065935',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '6px',
                            padding: '8px 14px',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            boxShadow: '0 2px 4px rgba(6, 89, 53, 0.2)'
                          }}
                          title={barcodeStickerFormat === 'jewellery_80x12' ? 'Print 1x Jewellery Tag' : 'Print 3x Stickers (1 Full Row)'}
                        >
                          🖨️ {barcodeStickerFormat === 'jewellery_80x12' ? 'Print 1x Tag' : 'Print 3x (1 Row)'}
                        </button>

                        {barcodeStickerFormat !== 'jewellery_80x12' && (
                          <button
                            type="button"
                            onClick={() => printProductThermalSticker(b, 1, barcodeStickerFormat)}
                            style={{
                              background: '#ffffff',
                              border: '1px solid #cbd5e1',
                              color: '#0f172a',
                              borderRadius: '6px',
                              padding: '8px 12px',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                            title="Print 1 single sticker"
                          >
                            Print 1x
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
              <Link
                href="/barcodes"
                style={{ fontSize: '12.5px', color: '#065935', fontWeight: 800, textDecoration: 'none' }}
              >
                Go to Full Barcode Registry &rarr;
              </Link>

              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setBarcodePopupProduct(null)}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Brand Manager Popup Modal */}
      <Modal
        isOpen={isBrandModalOpen}
        onClose={() => {
          setIsBrandModalOpen(false);
          setEditingBrandId(null);
          setBrandInputName('');
          setBrandSearchQuery('');
        }}
        title="🏷️ Manage Product Brands"
        maxWidth="560px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Add / Edit Brand Form */}
          <form
            onSubmit={handleSaveBrand}
            style={{
              background: editingBrandId ? '#fef3c7' : '#ecfdf5',
              border: editingBrandId ? '1.5px solid #fde68a' : '1.5px solid #a7f3d0',
              borderRadius: '10px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '13px', fontWeight: 800, color: editingBrandId ? '#92400e' : '#065935' }}>
                {editingBrandId ? '✏️ Edit Brand Name' : '➕ Add New Brand'}
              </span>
              {editingBrandId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingBrandId(null);
                    setBrandInputName('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#92400e',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                ref={brandInputRef}
                type="text"
                className="form-control"
                placeholder="Brand name (e.g. Nike, Puma, NP Grand)"
                value={brandInputName}
                onChange={(e) => setBrandInputName(e.target.value)}
                style={{ flex: 1, background: '#ffffff' }}
                autoFocus
              />
              <button
                type="submit"
                disabled={savingBrand || !brandInputName.trim()}
                style={{
                  background: editingBrandId ? '#d97706' : '#065935',
                  color: '#ffffff',
                  border: 'none',
                  padding: '9px 18px',
                  borderRadius: '6px',
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: (savingBrand || !brandInputName.trim()) ? 'not-allowed' : 'pointer',
                  opacity: (savingBrand || !brandInputName.trim()) ? 0.6 : 1,
                  whiteSpace: 'nowrap',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                }}
              >
                {savingBrand ? 'Saving...' : editingBrandId ? 'Save' : '+ Add Brand'}
              </button>
            </div>
            <div style={{ fontSize: '11px', color: editingBrandId ? '#b45309' : '#047857' }}>
              {editingBrandId
                ? 'Renaming this brand will also update any products currently tagged with it.'
                : 'Saving will automatically select this brand in the product form.'}
            </div>
          </form>

          {/* Search & Brands List Section */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#334155' }}>
                All Brands ({brandsList.length})
              </span>
              {loadingBrands && <span style={{ fontSize: '11px', color: '#64748b' }}>Refreshing...</span>}
            </div>

            <input
              type="text"
              className="form-control"
              placeholder="🔍 Search brands..."
              value={brandSearchQuery}
              onChange={(e) => setBrandSearchQuery(e.target.value)}
              style={{ marginBottom: '10px', fontSize: '12px', padding: '7px 12px' }}
            />

            <div
              style={{
                maxHeight: '260px',
                overflowY: 'auto',
                border: '1px solid #e2e8f0',
                borderRadius: '8px',
                background: '#ffffff'
              }}
            >
              {(() => {
                const q = brandSearchQuery.trim().toLowerCase();
                const filtered = brandsList.filter(b => !q || String(b.name || '').toLowerCase().includes(q));

                if (loadingBrands && brandsList.length === 0) {
                  return (
                    <div style={{ padding: '24px 16px', textAlign: 'center', color: '#64748b', fontSize: '12.5px' }}>
                      Loading brand directory...
                    </div>
                  );
                }

                if (filtered.length === 0) {
                  return (
                    <div style={{ padding: '24px 16px', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px' }}>
                      {q ? `No brands matching "${brandSearchQuery}"` : 'No brands added yet. Type a name above to add one!'}
                    </div>
                  );
                }

                return (
                  <div>
                    {filtered.map(b => {
                      const isSelected = formData.brand && formData.brand.toLowerCase() === b.name.toLowerCase();
                      const isEditing = editingBrandId === b.id;

                      return (
                        <div
                          key={b.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '10px 14px',
                            borderBottom: '1px solid #f1f5f9',
                            background: isEditing ? '#fef9c3' : isSelected ? '#f0fdf4' : '#ffffff',
                            transition: 'background 0.15s ease'
                          }}
                        >
                          <div
                            onClick={() => {
                              setFormData(prev => ({ ...prev, brand: b.name }));
                            }}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, cursor: 'pointer', flex: 1 }}
                            title={`Click to select "${b.name}"`}
                          >
                            <span style={{ fontWeight: 800, fontSize: '13px', color: isSelected ? '#15803d' : '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {b.name}
                            </span>
                            {Number(b.product_count) > 0 && (
                              <span style={{ fontSize: '10.5px', background: '#f1f5f9', color: '#475569', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                                {b.product_count} {b.product_count === 1 ? 'item' : 'items'}
                              </span>
                            )}
                            {isSelected && (
                              <span style={{ fontSize: '10px', background: '#dcfce7', color: '#15803d', border: '1px solid #86efac', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>
                                ✓ Selected
                              </span>
                            )}
                          </div>

                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <button
                              type="button"
                              onClick={() => {
                                setFormData(prev => ({ ...prev, brand: b.name }));
                                setIsBrandModalOpen(false);
                              }}
                              style={{
                                background: isSelected ? '#dcfce7' : '#ecfdf5',
                                border: isSelected ? '1px solid #86efac' : '1px solid #a7f3d0',
                                padding: '4px 8px',
                                borderRadius: '4px',
                                fontSize: '11px',
                                fontWeight: 700,
                                color: '#065935',
                                cursor: 'pointer'
                              }}
                              title={`Select "${b.name}" and close`}
                            >
                              {isSelected ? '✓ In Use' : 'Select'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBrandId(b.id);
                                setBrandInputName(b.name);
                                brandInputRef.current?.focus();
                              }}
                              style={{
                                background: '#f8fafc',
                                border: '1px solid #cbd5e1',
                                padding: '4px 8px',
                                borderRadius: '4px',
                                fontSize: '11px',
                                fontWeight: 700,
                                color: '#334155',
                                cursor: 'pointer'
                              }}
                              title="Edit brand name"
                            >
                              ✏️ Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteBrand(b)}
                              style={{
                                background: '#fef2f2',
                                border: '1px solid #fecaca',
                                padding: '4px 8px',
                                borderRadius: '4px',
                                fontSize: '11px',
                                fontWeight: 700,
                                color: '#dc2626',
                                cursor: 'pointer'
                              }}
                              title="Delete brand"
                            >
                              🗑️ Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '8px', borderTop: '1px solid #e2e8f0' }}>
            <button
              type="button"
              className="admin-btn admin-btn-outline"
              onClick={() => {
                setIsBrandModalOpen(false);
                setEditingBrandId(null);
                setBrandInputName('');
                setBrandSearchQuery('');
              }}
            >
              Done / Close
            </button>
          </div>
        </div>
      </Modal>
      {/* Pick Variant Color from Uploaded Product Images Modal */}
      {colorPickerVariantIdx !== null && (
        <VariantImageColorPickerModal
          isOpen={true}
          onClose={() => setColorPickerVariantIdx(null)}
          images={(() => {
            const list = [];
            const seen = new Set();
            const add = (url, label) => {
              if (!url || typeof url !== 'string' || seen.has(url)) return;
              seen.add(url);
              list.push({ url, label });
            };
            const targetVar = variants[colorPickerVariantIdx];
            if (targetVar?.image_url) add(targetVar.image_url, 'This Variant');
            if (selectedFilePreviewUrl) add(selectedFilePreviewUrl, 'Selected Cover');
            if (selectedExistingCoverUrl) add(selectedExistingCoverUrl, 'Selected Cover');
            if (editingProduct?.primary_image) add(editingProduct.primary_image, 'Product Cover');
            (productImages || []).forEach((img, gIdx) => {
              add(img.image_url, img.is_primary ? 'Primary Image' : `Gallery #${gIdx + 1}`);
            });
            variants.forEach((vr, vIdx) => {
              if (vr?.image_url) add(vr.image_url, vr.color_name ? `Variant: ${vr.color_name}` : `Variant #${vIdx + 1}`);
            });
            return list;
          })()}
          initialColor={variants[colorPickerVariantIdx]?.color_hex || '#000000'}
          initialColorName={variants[colorPickerVariantIdx]?.color_name || ''}
          onApply={({ color_hex, color_name }) => {
            setVariants((prev) => prev.map((vr, i) => {
              if (i !== colorPickerVariantIdx) return vr;
              return {
                ...vr,
                color_hex: color_hex || vr.color_hex,
                ...(color_name ? { color_name } : {})
              };
            }));
          }}
        />
      )}

      {/* Click-to-View Product Image Popup */}
      <Modal
        isOpen={Boolean(previewImageModal)}
        onClose={() => setPreviewImageModal(null)}
        title={previewImageModal?.title || 'Product Image'}
        fullScreen={false}
        maxWidth="580px"
      >
        {previewImageModal && (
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
                src={previewImageModal.url}
                alt={previewImageModal.title || 'Product Image'}
                style={{ width: '100%', maxHeight: '64vh', objectFit: 'contain', display: 'block' }}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = '/assets/brand-logo.png';
                }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '12.5px', color: '#64748b', fontWeight: 600 }}>
                {previewImageModal.subtitle || ''}
              </span>
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setPreviewImageModal(null)}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
