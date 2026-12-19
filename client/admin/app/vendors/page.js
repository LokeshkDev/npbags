'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Sidebar } from '../../components/Sidebar';
import { Topbar } from '../../components/Topbar';
import { Icon } from '../../components/Icons';
import { PaginationBar, usePagination } from '../../components/PaginationBar';
import { useAdminAuth } from '../../lib/auth';
import useScannerInput from '../../hooks/useScannerInput';
import { lazyPrintBarcodeLabels } from '../../lib/lazyPrint';
import { extractScanCode } from '../../lib/scanCodeUtils';

const Modal = dynamic(
  () => import('../../components/Modal').then((m) => m.Modal),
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
import {
  getAdminVendors,
  createAdminVendor,
  updateAdminVendor,
  deleteAdminVendor,
  getAdminVendorPurchaseHistory,
  getAdminPurchaseBills,
  getAdminOutstandingPurchaseBills,
  getAdminPurchaseBillById,
  getAdminPurchaseBillBarcodes,
  regeneratePurchaseBillBarcodes,
  getNextPurchaseBillNumber,
  createAdminPurchaseBill,
  updateAdminPurchaseBill,
  confirmAdminPurchaseBill,
  addAdminPurchaseBillPayment,
  recordAdminVendorPayment,
  updateAdminPurchaseBillPayment,
  deleteAdminPurchaseBillPayment,
  deleteAdminPurchaseBill,
  getAdminProducts,
  getAdminBranches,
  scanPurchaseBarcode,
  createProductFromScan,
  applyScannedStock,
  generateProductBarcodes
} from '../../lib/api';

const money = (value) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};
const today = () => new Date().toISOString().slice(0, 10);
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

const emptyVendorForm = {
  name: '',
  company_name: '',
  contact_person: '',
  phone: '',
  email: '',
  gstin: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  payment_terms: 'Net 30',
  notes: '',
  is_active: true,
  branch_id: 1
};

let billItemKey = 1;
let newVariantKey = 1;
const newBillItem = () => ({
  key: `item-${billItemKey++}`,
  product_id: '',
  product_name: '',
  variant_id: '',
  variant_info: '',
  model_name: '',
  current_stock: null,
  variant_quantities: {},
  variant_model_names: {},
  variant_rates: {},
  variant_mrps: {},
  variant_prices: {},
  variant_rate_aliases: {},
  new_variants: [],
  quantity: 1,
  purchase_rate: '',
  purchase_rate_alias: '',
  mrp: '',
  price: '',
  sale_price: '',
  gst_type: 'exclusive',
  gst_rate: '18',
  discount_type: 'flat',
  discount_value: '',
  manufacturing_date: '',
  expiry_date: ''
});

const parseAmount = (value) => {
  const num = parseFloat(String(value ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? num : 0;
};

// Combined received quantity across existing variants and yet-to-be-created ones.
const lineVariantQtyTotal = (item) => {
  const existing = Object.values(item?.variant_quantities || {}).reduce((sum, q) => sum + (Number(q) || 0), 0);
  const added = (item?.new_variants || []).reduce((sum, v) => sum + (Number(v.quantity) || 0), 0);
  return existing + added;
};

const computeBillItemCosting = (item, product) => {
  const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
  const rate = parseAmount(item.purchase_rate);
  const gstPct = Math.max(0, parseFloat(item.gst_rate) || 0);
  const gstType = item.gst_type === 'inclusive' ? 'inclusive' : 'exclusive';
  const landingUnit = gstType === 'exclusive' && gstPct > 0 && rate > 0
    ? Math.round(rate * (1 + gstPct / 100) * 100) / 100
    : rate;

  const gross = Math.round(landingUnit * qty * 100) / 100;
  const discountType = item.discount_type === 'percent' ? 'percent' : 'flat';
  const rawDiscount = Math.max(0, parseAmount(item.discount_value));
  const discountAmount = discountType === 'percent'
    ? Math.round((gross * Math.min(100, rawDiscount)) / 100 * 100) / 100
    : Math.min(gross, Math.round(rawDiscount * 100) / 100);
  const netAmount = Math.round((gross - discountAmount) * 100) / 100;

  const mrpValue = parseAmount(item.mrp);
  const sellValue = parseAmount(product?.sale_price || product?.price);
  const marginBase = mrpValue > 0 ? mrpValue : sellValue;
  const purchaseMargin = marginBase > 0 && landingUnit > 0
    ? Math.round(((marginBase - landingUnit) / marginBase) * 1000) / 10
    : 0;
  const landingMargin = sellValue > 0 && landingUnit > 0
    ? Math.round(((sellValue - landingUnit) / sellValue) * 1000) / 10
    : 0;
  const netProfitUnit = sellValue > 0 ? Math.round((sellValue - landingUnit) * 100) / 100 : 0;

  return {
    qty,
    rate,
    gross,
    discountType,
    discountAmount,
    netAmount,
    landingUnit,
    purchaseMargin,
    landingMargin,
    sellValue,
    netProfitUnit,
    mrpValue
  };
};

const emptyBillForm = {
  vendor_id: '',
  branch_id: 1,
  bill_number: '',
  purchase_date: today(),
  additional_charges: '',
  amount_paid: '',
  payment_method: 'Cash',
  notes: '',
  confirm: true,
  items: [newBillItem()]
};

function StatCard({ label, value, hint, color = '#0f172a' }) {
  return (
    <div className="admin-card" style={{ padding: '18px 20px', background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
      <div style={{ fontSize: '13px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
      <div style={{ fontSize: '28px', fontWeight: 800, color, marginTop: '6px' }}>{value}</div>
      {hint && <div style={{ fontSize: '12.5px', color: '#64748b', marginTop: '4px' }}>{hint}</div>}
    </div>
  );
}

function PaymentBadge({ status }) {
  const colors = {
    Paid: { background: '#dcfce7', color: '#15803d' },
    'Partially Paid': { background: '#fef3c7', color: '#b45309' },
    Unpaid: { background: '#fee2e2', color: '#b91c1c' }
  };
  const theme = colors[status] || { background: '#f1f5f9', color: '#475569' };
  return (
    <span style={{ ...theme, padding: '3px 9px', borderRadius: '12px', fontSize: '11px', fontWeight: 800, display: 'inline-block' }}>
      {status || 'Unpaid'}
    </span>
  );
}

export default function AdminVendorsPage() {
  const router = useRouter();
  const { adminUser } = useAdminAuth();
  const isSuperAdmin = !adminUser || adminUser.role === 'admin';
  const userBranchId = adminUser?.branch_id ? String(adminUser.branch_id) : '';

  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState(isSuperAdmin ? 'all' : (userBranchId || '1'));

  const [mainTab, setMainTab] = useState('vendors');
  const [vendors, setVendors] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [expandedVendorId, setExpandedVendorId] = useState(null);
  const [expandedVendorTab, setExpandedVendorTab] = useState('bills');
  const [vendorHistory, setVendorHistory] = useState({});
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [bills, setBills] = useState([]);
  const [billSummary, setBillSummary] = useState({});
  const [loadingBills, setLoadingBills] = useState(false);
  const [billFilters, setBillFilters] = useState({ bill_number: '', search: '', status: 'all', payment_status: 'all', from_date: '', to_date: '', vendor_id: 'all' });

  const [outstanding, setOutstanding] = useState({ bills: [], vendor_totals: [], summary: {} });
  const [loadingOutstanding, setLoadingOutstanding] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState(null);
  const [formData, setFormData] = useState(emptyVendorForm);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMessage, setToastMessage] = useState(null);

  const [isBillModalOpen, setIsBillModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState(null);
  const [billForm, setBillForm] = useState(emptyBillForm);
  const [savingBill, setSavingBill] = useState(false);
  const [billError, setBillError] = useState('');

  const [selectedBill, setSelectedBill] = useState(null);
  const [loadingBillDetail, setLoadingBillDetail] = useState(false);
  const [barcodePrintBill, setBarcodePrintBill] = useState(null);
  const [barcodePrintItems, setBarcodePrintItems] = useState([]);
  const [loadingBarcodePrint, setLoadingBarcodePrint] = useState(false);
  const [barcodePrintMode, setBarcodePrintMode] = useState('quantity');
  const [barcodePrintCopies, setBarcodePrintCopies] = useState(1);
  const [barcodeStickerFormat, setBarcodeStickerFormat] = useState('normal_35x25');
  const [generatingBarcodes, setGeneratingBarcodes] = useState(false);
  const [paymentForm, setPaymentForm] = useState({ amount: '', payment_date: today(), payment_method: 'Cash', notes: '' });
  const [recordingPayment, setRecordingPayment] = useState(false);

  const [vendorPayModal, setVendorPayModal] = useState(null);
  const [vendorPayForm, setVendorPayForm] = useState({ amount: '', payment_date: today(), payment_method: 'Cash', notes: '' });
  const [vendorPayAllocations, setVendorPayAllocations] = useState({});
  const [savingVendorPayment, setSavingVendorPayment] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [editPaymentForm, setEditPaymentForm] = useState({ amount: '', payment_date: today(), payment_method: 'Cash', notes: '' });
  const [savingEditPayment, setSavingEditPayment] = useState(false);

  const [datePaymentsVendor, setDatePaymentsVendor] = useState(null);
  const [datePaymentsFilter, setDatePaymentsFilter] = useState({ from_date: '', to_date: '', method: 'all' });

  const scanInputRef = useRef(null);
  const vendorSearchRef = useRef(null);
  const newProductNameRef = useRef(null);
  const scanStockRef = useRef([]);
  const billSavingRef = useRef(false);
  const [scanCode, setScanCode] = useState('');
  const [scanLoading, setScanLoading] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [scanError, setScanError] = useState('');
  const [pendingNewProduct, setPendingNewProduct] = useState(null);
  const [detectingItemIndex, setDetectingItemIndex] = useState(null);
  const [detectingNewVariantKey, setDetectingNewVariantKey] = useState(null);
  const [savingScannedProduct, setSavingScannedProduct] = useState(false);

  const showToast = (text, type = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3200);
  };

  // Load branches
  useEffect(() => {
    getAdminBranches()
      .then(res => {
        if (res && Array.isArray(res.branches)) {
          setBranches(res.branches);
        }
      })
      .catch(err => console.warn('Failed to load branches:', err));
  }, []);

  useEffect(() => {
    if (adminUser?.branch_id) {
      setSelectedBranchId(String(adminUser.branch_id));
    }
  }, [adminUser]);

  const loadVendors = async (branchId = selectedBranchId) => {
    try {
      setLoading(true);
      const params = {};
      if (branchId && branchId !== 'all') params.branch_id = branchId;
      const data = await getAdminVendors(params);
      setVendors(Array.isArray(data) ? data : (data && Array.isArray(data.vendors) ? data.vendors : []));
    } catch (err) {
      showToast(err.message || 'Failed to load vendors', 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadProducts = async (branchId = selectedBranchId) => {
    try {
      const mainBr = branches.find(b => String(b.code || '').toUpperCase() === 'MAIN' || Number(b.id) === 1);
      const targetBranch = !isSuperAdmin
        ? (adminUser?.branch_id || null)
        : (branchId && branchId !== 'all' ? branchId : (mainBr?.id || 1));
      const params = { limit: 1000, view: 'summary' };
      if (targetBranch) params.branch_id = targetBranch;
      const res = await getAdminProducts(params);
      const list = res?.products || (Array.isArray(res) ? res : []);
      setProducts(Array.isArray(list) ? list : []);
    } catch (_) {
      setProducts([]);
    }
  };

  const loadPurchaseBills = async (filters = billFilters, branchId = selectedBranchId) => {
    try {
      setLoadingBills(true);
      const params = {};
      Object.entries(filters).forEach(([key, value]) => {
        if (value && value !== 'all') params[key] = value;
      });
      if (branchId && branchId !== 'all') params.branch_id = branchId;
      const data = await getAdminPurchaseBills(params);
      setBills(Array.isArray(data?.bills) ? data.bills : []);
      setBillSummary(data?.summary || {});
    } catch (err) {
      showToast(err.message || 'Failed to load purchase bills', 'error');
    } finally {
      setLoadingBills(false);
    }
  };

  const resetBillFilters = () => {
    const next = { bill_number: '', search: '', status: 'all', payment_status: 'all', from_date: '', to_date: '', vendor_id: 'all' };
    setBillFilters(next);
    loadPurchaseBills(next, selectedBranchId);
  };

  const loadOutstanding = async (branchId = selectedBranchId) => {
    try {
      setLoadingOutstanding(true);
      const params = {};
      if (branchId && branchId !== 'all') params.branch_id = branchId;
      const data = await getAdminOutstandingPurchaseBills(params);
      setOutstanding({
        bills: Array.isArray(data?.bills) ? data.bills : [],
        vendor_totals: Array.isArray(data?.vendor_totals) ? data.vendor_totals : [],
        summary: data?.summary || {}
      });
    } catch (err) {
      showToast(err.message || 'Failed to load outstanding payables', 'error');
    } finally {
      setLoadingOutstanding(false);
    }
  };

  useEffect(() => {
    loadVendors(selectedBranchId);
    loadPurchaseBills(billFilters, selectedBranchId);
    loadOutstanding(selectedBranchId);
    loadProducts(selectedBranchId);
  }, [selectedBranchId]);

  useEffect(() => {
    // Check if returning from creating a product for a purchase bill
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('from_product_create') === '1') {
        try {
          const savedDraft = window.sessionStorage.getItem('vendor_purchase_bill_draft');
          const newlyCreatedRaw = window.sessionStorage.getItem('vendor_bill_new_product');
          let restoredForm = null;
          if (savedDraft) {
            restoredForm = JSON.parse(savedDraft);
          }

          const withStockApplied = (form) => ({
            ...form,
            items: (form.items || []).map(it => {
              const applied = Math.max(0, Number(it.stock_applied_qty) || 0);
              return { ...it, stock_applied_qty: applied, stock_scan_applied: applied };
            })
          });

          if (newlyCreatedRaw) {
            const newProd = JSON.parse(newlyCreatedRaw);
            const newItem = {
              key: `item-${billItemKey++}`,
              product_id: newProd.id,
              product_name: newProd.name,
              variant_id: '',
              variant_info: '',
              quantity: 1,
              purchase_rate: newProd.purchased_rate || newProd.purchase_price || '',
              mrp: newProd.mrp !== null && newProd.mrp !== undefined ? String(newProd.mrp) : '',
              gst_type: newProd.gst_type || 'exclusive',
              gst_rate: newProd.gst_rate !== null && newProd.gst_rate !== undefined ? String(newProd.gst_rate) : '18',
              discount_type: 'flat',
              discount_value: '',
              manufacturing_date: toDateInput(newProd.manufacturing_date),
              expiry_date: toDateInput(newProd.expiry_date)
            };

            if (restoredForm) {
              const cleanItems = (restoredForm.items || []).filter(it => it.product_name && it.product_name.trim());
              restoredForm.items = [...cleanItems, newItem];
              setBillForm(withStockApplied(restoredForm));
            } else {
              setBillForm(prev => ({
                ...prev,
                items: [...prev.items.filter(it => it.product_name), newItem]
              }));
            }
          } else if (restoredForm) {
            setBillForm(withStockApplied(restoredForm));
          }

          if (restoredForm) {
            const restoredBranch = Number(restoredForm.branch_id || 1);
            (restoredForm.items || []).forEach(item => {
              const applied = Number(item.stock_applied_qty) || 0;
              if (applied > 0) {
                scanStockRef.current.push({
                  key: item.key,
                  product_id: item.product_id,
                  variant_id: item.variant_id || null,
                  quantity: applied,
                  branch_id: restoredBranch,
                  scanned_code: item.barcode || '',
                  applied: true
                });
              }
            });
          }

          setIsBillModalOpen(true);
          window.sessionStorage.removeItem('vendor_purchase_bill_draft');
          window.sessionStorage.removeItem('vendor_bill_new_product');
          window.history.replaceState({}, '', '/vendors');
        } catch (err) {
          console.warn('Could not restore vendor bill draft:', err);
        }
      }
    }
  }, []);

  const handleRedirectNewProduct = (prefillName = '', prefillBarcode = '') => {
    try {
      window.sessionStorage.setItem('vendor_purchase_bill_draft', JSON.stringify(billForm));
    } catch (e) {
      console.warn('Could not save draft to sessionStorage', e);
    }
    const params = new URLSearchParams();
    params.set('from', 'vendor_bill');
    params.set('branch_id', String(billBranchId()));
    if (billForm.vendor_id) params.set('vendor_id', String(billForm.vendor_id));
    if (prefillName && typeof prefillName === 'string' && prefillName.trim()) {
      params.set('product_name', prefillName.trim());
    }
    if (prefillBarcode && typeof prefillBarcode === 'string' && prefillBarcode.trim()) {
      params.set('barcode', prefillBarcode.trim());
    }
    router.push(`/products?${params.toString()}`);
  };

  useEffect(() => {
    if (mainTab === 'purchase-bills') loadPurchaseBills();
    if (mainTab === 'outstanding') loadOutstanding();
  }, [mainTab]);

  const refreshAll = () => {
    loadVendors();
    loadPurchaseBills();
    loadOutstanding();
    loadProducts();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('np_inventory_updated'));
      window.dispatchEvent(new CustomEvent('np_product_updated'));
    }
    if (expandedVendorId) loadVendorHistory(expandedVendorId);
  };

  const loadVendorHistory = async (vendorId) => {
    setLoadingHistory(true);
    try {
      const data = await getAdminVendorPurchaseHistory(vendorId);
      setVendorHistory(prev => ({ ...prev, [vendorId]: data }));
    } catch (err) {
      showToast(err.message || 'Failed to load vendor history', 'error');
    } finally {
      setLoadingHistory(false);
    }
  };

  const toggleVendor = (vendor) => {
    if (expandedVendorId === vendor.id) {
      setExpandedVendorId(null);
      return;
    }
    setExpandedVendorId(vendor.id);
    setExpandedVendorTab('bills');
    if (!vendorHistory[vendor.id]) loadVendorHistory(vendor.id);
  };

  const openAddModal = () => {
    setEditingVendor(null);
    setErrorMsg('');
    const defaultBranch = isSuperAdmin
      ? (selectedBranchId === 'all' ? 'all' : Number(selectedBranchId))
      : (Number(userBranchId) || 1);
    setFormData({ ...emptyVendorForm, branch_id: defaultBranch });
    setIsModalOpen(true);
  };

  const openEditModal = (vendor) => {
    setEditingVendor(vendor);
    setErrorMsg('');
    setFormData({
      name: vendor.name || '',
      company_name: vendor.company_name || '',
      contact_person: vendor.contact_person || '',
      phone: vendor.phone || '',
      email: vendor.email || '',
      gstin: vendor.gstin || '',
      address: vendor.address || '',
      city: vendor.city || '',
      state: vendor.state || '',
      pincode: vendor.pincode || '',
      payment_terms: vendor.payment_terms || 'Net 30',
      notes: vendor.notes || '',
      is_active: vendor.is_active !== undefined ? Boolean(vendor.is_active) : true,
      branch_id: vendor.branch_id ? Number(vendor.branch_id) : 'all'
    });
    setIsModalOpen(true);
  };

  const handleSubmitVendor = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setErrorMsg('Vendor Name is required.');
      return;
    }
    const isAllBranches = isSuperAdmin && (formData.branch_id === 'all' || formData.branch_id === '' || formData.branch_id === null);
    const submitData = {
      ...formData,
      branch_id: isAllBranches
        ? null
        : Number(formData.branch_id || (isSuperAdmin ? (selectedBranchId !== 'all' ? selectedBranchId : 1) : userBranchId) || 1)
    };
    const branchObj = branches.find(b => Number(b.id) === Number(submitData.branch_id));

    if (editingVendor) {
      const snapshot = vendors;
      const targetId = editingVendor.id;
      setVendors(prev => prev.map(v => v.id === targetId ? {
        ...v,
        ...submitData,
        branch_name: branchObj ? branchObj.name : null,
        branch_code: branchObj ? branchObj.code : null
      } : v));
      setIsModalOpen(false);
      showToast(`Vendor "${formData.name}" updated successfully.`);
      updateAdminVendor(targetId, submitData)
        .then(() => loadVendors(selectedBranchId))
        .catch(err => {
          setVendors(snapshot);
          showToast(err.message || 'Failed to update vendor', 'error');
        });
      return;
    }

    try {
      setSaving(true);
      setErrorMsg('');
      const created = await createAdminVendor(submitData);
      if (created && created.id) {
        setVendors(prev => [{
          ...created,
          branch_name: branchObj ? branchObj.name : null,
          branch_code: branchObj ? branchObj.code : null,
          products_count: 0,
          total_stock_units: 0,
          total_purchase_value: 0,
          total_outstanding: 0,
          purchase_bills_count: 0
        }, ...prev]);
      } else {
        loadVendors(selectedBranchId);
      }
      showToast(`Vendor "${formData.name}" added successfully.`);
      setIsModalOpen(false);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save vendor details.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteVendor = async (vendor) => {
    const prompt = `Are you sure you want to delete vendor "${vendor.name}"? Linked purchase bills will also be removed.`;
    if (!window.confirm(prompt)) return;
    try {
      await deleteAdminVendor(vendor.id);
      showToast(`Vendor "${vendor.name}" deleted.`);
      refreshAll();
    } catch (err) {
      showToast(err.message || 'Failed to delete vendor', 'error');
    }
  };

  const resetBillForm = async (vendorId = '') => {
    let number = '';
    try {
      const res = await getNextPurchaseBillNumber();
      number = res?.bill_number || '';
    } catch (_) {}
    const mainBr = branches.find(b => String(b.code || '').toUpperCase() === 'MAIN' || Number(b.id) === 1);
    const defaultBranch = isSuperAdmin
      ? (selectedBranchId !== 'all' ? Number(selectedBranchId) : Number(mainBr?.id || 1))
      : (Number(userBranchId) || Number(mainBr?.id || 1));
    loadProducts(String(defaultBranch));
    setBillForm({
      ...emptyBillForm,
      vendor_id: vendorId ? String(vendorId) : '',
      branch_id: defaultBranch,
      bill_number: number,
      items: [newBillItem()]
    });
  };

  const openNewBill = async (vendorId = '') => {
    setEditingBill(null);
    setBillError('');
    reverseScanStockAdjustments();
    resetScanState();
    await resetBillForm(vendorId);
    setIsBillModalOpen(true);
  };

  const openEditBill = async (billOrId) => {
    const id = typeof billOrId === 'object' ? billOrId.id : billOrId;
    if (!id) return;
    setBillError('');
    reverseScanStockAdjustments();
    resetScanState();
    try {
      const detail = await getAdminPurchaseBillById(id);
      setEditingBill(detail);
      if (detail?.branch_id) {
        loadProducts(String(detail.branch_id));
      } else if (products.length === 0) {
        loadProducts();
      }

      // On the Edit Bill screen: combine multiple variant/model lines of the same
      // catalog product into ONE unified product card, while keeping individual
      // lines in the bill database intact.
      const groupedMap = new Map();
      for (const item of (detail.items || [])) {
        const groupKey = item.product_id ? `prod-${item.product_id}` : `item-${item.id}`;

        if (!groupedMap.has(groupKey)) {
          const vIdStr = item.variant_id ? String(item.variant_id) : '';
          const alias = item.purchase_rate_alias ? String(item.purchase_rate_alias).trim() : '';
          const modelName = item.model_name || item.variant_model_name || '';
          groupedMap.set(groupKey, {
            key: `edit-${item.id}`,
            product_id: item.product_id || '',
            product_name: item.product_name || '',
            variant_id: '',
            variant_info: item.variant_info || '',
            model_name: modelName,
            current_stock: item.current_stock !== undefined ? Number(item.current_stock) : null,
            product_stock: item.product_stock !== undefined ? Number(item.product_stock) : null,
            variant_stock_quantity: item.variant_stock_quantity !== undefined ? Number(item.variant_stock_quantity) : null,
            variant_quantities: {},
            variant_model_names: {},
            variant_rates: {},
            variant_mrps: {},
            variant_prices: {},
            variant_rate_aliases: {},
            variant_stock_applied: {},
            new_variants: [],
            quantity: 0,
            purchase_rate: item.purchase_rate || (item.purchased_rate || (item.rate_value !== null && item.rate_value !== undefined ? String(item.rate_value) : '')),
            purchase_rate_alias: alias,
            mrp: item.mrp !== null && item.mrp !== undefined ? String(item.mrp) : '',
            price: item.price !== null && item.price !== undefined ? String(item.price) : '',
            sale_price: item.sale_price !== null && item.sale_price !== undefined ? String(item.sale_price) : '',
            gst_type: item.gst_type || 'exclusive',
            gst_rate: item.gst_rate !== null && item.gst_rate !== undefined ? String(item.gst_rate) : '18',
            discount_type: item.discount_type === 'percent' ? 'percent' : 'flat',
            discount_value: item.discount_value !== null && item.discount_value !== undefined && Number(item.discount_value) !== 0 ? String(item.discount_value) : '',
            manufacturing_date: toDateInput(item.manufacturing_date),
            expiry_date: toDateInput(item.expiry_date),
            barcode: item.barcode || '',
            stock_applied_qty: 0,
            stock_scan_applied: 0
          });
        }

        const group = groupedMap.get(groupKey);
        const itemQty = Number(item.quantity) || 0;
        group.quantity += itemQty;
        const applied = Math.max(0, Number(item.stock_applied_qty) || 0);
        group.stock_applied_qty += applied;

        if (item.variant_id) {
          const vIdStr = String(item.variant_id);
          const alias = item.purchase_rate_alias ? String(item.purchase_rate_alias).trim() : '';
          const modelName = item.model_name || item.variant_model_name || '';

          group.variant_quantities[vIdStr] = (group.variant_quantities[vIdStr] || 0) + itemQty;
          group.variant_stock_applied[vIdStr] = (group.variant_stock_applied[vIdStr] || 0) + applied;
          if (modelName) {
            group.variant_model_names[vIdStr] = modelName;
          }
          const resolvedVarRate = item.purchase_rate || item.purchased_rate || item.rate_value || item.variant_purchase_price;
          if (resolvedVarRate !== null && resolvedVarRate !== undefined && String(resolvedVarRate).trim() !== '') {
            group.variant_rates[vIdStr] = String(resolvedVarRate);
          }
          const resolvedVarMrp = (item.mrp !== null && item.mrp !== undefined && String(item.mrp).trim() !== '' && Number(item.mrp) > 0)
            ? item.mrp
            : item.variant_mrp;
          if (resolvedVarMrp !== null && resolvedVarMrp !== undefined && String(resolvedVarMrp).trim() !== '') {
            group.variant_mrps[vIdStr] = String(resolvedVarMrp);
          }
          const resolvedVarPrice = item.price || item.sale_price || item.variant_price || item.variant_sale_price;
          if (resolvedVarPrice !== null && resolvedVarPrice !== undefined && String(resolvedVarPrice).trim() !== '') {
            group.variant_prices[vIdStr] = String(resolvedVarPrice);
          }
          if (alias) {
            group.variant_rate_aliases[vIdStr] = alias;
          }
        }
        if (item.purchase_rate_alias && !group.purchase_rate_alias) {
          group.purchase_rate_alias = String(item.purchase_rate_alias).trim();
        }
      }

      setBillForm({
        vendor_id: detail.vendor_id ? String(detail.vendor_id) : '',
        branch_id: detail.branch_id || 1,
        bill_number: detail.bill_number || '',
        purchase_date: detail.purchase_date ? toDateInput(detail.purchase_date) : today(),
        additional_charges: detail.additional_charges !== null && detail.additional_charges !== undefined ? String(detail.additional_charges) : '',
        amount_paid: detail.amount_paid !== null && detail.amount_paid !== undefined ? String(detail.amount_paid) : '',
        payment_method: 'Cash',
        notes: detail.notes || '',
        confirm: detail.status === 'confirmed',
        items: Array.from(groupedMap.values())
      });
      setIsBillModalOpen(true);
    } catch (err) {
      showToast(err.message || 'Failed to load purchase bill', 'error');
    }
  };

  const billBranchId = () => Number(
    billForm.branch_id
    || (isSuperAdmin ? (selectedBranchId !== 'all' ? selectedBranchId : 1) : userBranchId)
    || 1
  );

  const bumpLocalProductStock = (productId, variantId, delta) => {
    if (!productId || !delta) return;
    setProducts(prev => prev.map(product => {
      if (String(product.id) !== String(productId)) return product;
      const variants = Array.isArray(product.variants) ? product.variants : [];
      if (variants.length === 0) {
        return { ...product, stock: Math.max(0, (Number(product.stock) || 0) + delta) };
      }
      const matched = variantId
        ? variants.find(v => String(v.id) === String(variantId))
        : null;
      const targetId = String((matched || variants[0]).id);
      const nextVariants = variants.map(v => String(v.id) === targetId
        ? { ...v, stock_quantity: Math.max(0, (Number(v.stock_quantity) || 0) + delta) }
        : v);
      const stock = nextVariants.reduce((sum, v) => sum + (Number(v.stock_quantity) || 0), 0);
      return { ...product, variants: nextVariants, stock };
    }));
  };

  const revertScanStock = async (entry) => {
    if (!entry || !entry.applied) return;
    try {
      await applyScannedStock({
        product_id: entry.product_id,
        variant_id: entry.variant_id || null,
        quantity: entry.quantity,
        direction: -1,
        branch_id: entry.branch_id,
        scanned_code: entry.scanned_code || ''
      });
      bumpLocalProductStock(entry.product_id, entry.variant_id, -entry.quantity);
    } catch (err) {
      console.warn('Could not revert scanned stock:', err);
    }
  };

  const reverseScanStockAdjustments = async () => {
    const entries = scanStockRef.current;
    scanStockRef.current = [];
    for (const entry of entries) {
      await revertScanStock(entry);
    }
  };

  const trackScanStock = (item, quantity, applied, scannedCode, branchId) => {
    if (!applied) return;
    scanStockRef.current.push({
      key: item.key,
      product_id: item.product_id,
      variant_id: item.variant_id || null,
      quantity,
      branch_id: branchId || billBranchId(),
      scanned_code: scannedCode || item.barcode || '',
      applied: true
    });
  };

  const releaseScanStockForItem = (item) => {
    if (!item || !item.key || Number(item.stock_applied_qty) <= 0) return;
    const entryIdx = scanStockRef.current.findIndex(entry => entry.key === item.key);
    if (entryIdx < 0) return;
    const [entry] = scanStockRef.current.splice(entryIdx, 1);
    revertScanStock(entry);
  };

  const closeBillModal = () => {
    if (!billSavingRef.current) reverseScanStockAdjustments();
    resetScanState();
    setIsBillModalOpen(false);
  };

  const handleBillBranchChange = (value) => {
    const nextBranch = Number(value) || 1;
    if (nextBranch === Number(billForm.branch_id)) return;
    reverseScanStockAdjustments();
    loadProducts(String(nextBranch));
    setBillForm(prev => ({
      ...prev,
      branch_id: nextBranch,
      items: prev.items.map(item => ({ ...item, stock_applied_qty: 0, stock_scan_applied: 0 }))
    }));
  };

  const handleConfirmToggle = (checked) => {
    if (!checked && billForm.confirm) reverseScanStockAdjustments();
    setBillForm(prev => ({
      ...prev,
      confirm: checked,
      items: checked
        ? prev.items
        : prev.items.map(item => ({ ...item, stock_applied_qty: 0, stock_scan_applied: 0 }))
    }));
  };

  const updateBillItem = (index, updates) => {
    const current = billForm.items[index];
    const productChanged =
      (updates.product_id !== undefined && String(updates.product_id) !== String(current?.product_id || '')) ||
      (updates.variant_id !== undefined && String(updates.variant_id) !== String(current?.variant_id || ''));

    let nextUpdates = updates;
    if (productChanged && current && (Number(current.stock_applied_qty) > 0 || Number(current.stock_scan_applied) > 0)) {
      releaseScanStockForItem(current);
      nextUpdates = { ...updates, stock_applied_qty: 0, stock_scan_applied: 0 };
    }

    setBillForm(prev => {
      const items = prev.items.map((item, idx) => idx === index ? { ...item, ...nextUpdates } : item);
      return { ...prev, items };
    });
  };

  const handleItemProductName = (index, value) => {
    const val = String(value || '').trim();
    if (!val) {
      updateBillItem(index, { product_name: '', product_id: '', variant_id: '', variant_info: '', variant_quantities: {}, new_variants: [], barcode: '' });
      return;
    }
    const valLower = val.toLowerCase();

    // 1. Try matching product name
    let match = products.find(p => String(p.name || '').trim().toLowerCase() === valLower);
    let matchedVariant = null;

    // 2. Try matching product barcode or SKU
    if (!match) {
      match = products.find(p =>
        (p.barcode && String(p.barcode).trim().toLowerCase() === valLower) ||
        (p.sku && String(p.sku).trim().toLowerCase() === valLower)
      );
    }

    // 3. Try matching variant barcode or SKU
    if (!match) {
      for (const p of products) {
        if (Array.isArray(p.variants)) {
          const vFound = p.variants.find(v =>
            (v.barcode && String(v.barcode).trim().toLowerCase() === valLower) ||
            (v.sku && String(v.sku).trim().toLowerCase() === valLower)
          );
          if (vFound) {
            match = p;
            matchedVariant = vFound;
            break;
          }
        }
      }
    }

    if (match) {
      const vars = Array.isArray(match.variants) ? match.variants : [];
      const firstVar = matchedVariant || (vars.length > 0 ? vars[0] : null);
      const chosenVarId = matchedVariant ? String(matchedVariant.id) : (vars.length > 0 ? '' : (firstVar ? String(firstVar.id) : ''));
      const activeRate = (matchedVariant && (matchedVariant.price || matchedVariant.sale_price))
        ? String(matchedVariant.price || matchedVariant.sale_price)
        : (match.purchased_rate !== null && match.purchased_rate !== undefined && String(match.purchased_rate).trim() !== ''
          ? String(match.purchased_rate)
          : (match.purchase_price !== null && match.purchase_price !== undefined ? String(match.purchase_price) : ''));
      const activeMrp = (matchedVariant && matchedVariant.mrp)
        ? String(matchedVariant.mrp)
        : (match.mrp !== null && match.mrp !== undefined ? String(match.mrp) : '');

      updateBillItem(index, {
        product_name: match.name,
        product_id: match.id,
        variant_id: chosenVarId,
        variant_info: firstVar ? [firstVar.model_name, firstVar.color_name, firstVar.size_name].filter(Boolean).join(' / ') : '',
        model_name: firstVar?.model_name || match.barcode_short_name || '',
        variant_quantities: matchedVariant ? { [String(matchedVariant.id)]: 1 } : {},
        variant_model_names: matchedVariant && matchedVariant.model_name ? { [String(matchedVariant.id)]: matchedVariant.model_name } : {},
        new_variants: [],
        barcode: matchedVariant?.barcode || match.barcode || val,
        purchase_rate: activeRate,
        mrp: activeMrp,
        gst_type: match.gst_type || 'exclusive',
        gst_rate: match.gst_rate !== null && match.gst_rate !== undefined ? String(match.gst_rate) : '18',
        manufacturing_date: toDateInput(match.manufacturing_date),
        expiry_date: toDateInput(match.expiry_date)
      });
    } else {
      updateBillItem(index, { product_name: value, barcode: val, product_id: '', variant_id: '', variant_info: '', model_name: '', variant_quantities: {}, variant_model_names: {}, new_variants: [] });
    }
  };

  const handleDetectItemBarcode = async (index, codeToDetect) => {
    const item = billForm.items[index];
    const code = String(codeToDetect !== undefined ? codeToDetect : item?.product_name || item?.barcode || '').trim();
    if (!code) {
      showToast('Enter or scan a barcode/name first', 'info');
      return;
    }
    setDetectingItemIndex(index);
    try {
      const res = await scanPurchaseBarcode(code, billBranchId() || null);
      if (res && res.found) {
        updateBillItem(index, {
          product_name: res.product_name,
          product_id: res.product_id,
          variant_id: res.variant_id ? String(res.variant_id) : '',
          variant_info: res.variant ? [res.variant.model_name, res.variant.color_name, res.variant.size_name].filter(Boolean).join(' / ') : '',
          model_name: res.variant?.model_name || res.model_name || res.barcode_short_name || '',
          variant_quantities: res.variant_id ? { [String(res.variant_id)]: 1 } : {},
          variant_model_names: res.variant_id && (res.variant?.model_name || res.model_name) ? { [String(res.variant_id)]: res.variant?.model_name || res.model_name } : {},
          barcode: res.barcode || code,
          purchase_rate: res.purchased_rate !== null && res.purchased_rate !== undefined && String(res.purchased_rate).trim() !== ''
            ? String(res.purchased_rate)
            : (res.purchase_price !== null && res.purchase_price !== undefined ? String(res.purchase_price) : ''),
          mrp: res.mrp !== null && res.mrp !== undefined ? String(res.mrp) : '',
          gst_type: res.gst_type || 'exclusive',
          gst_rate: res.gst_rate !== null && res.gst_rate !== undefined ? String(res.gst_rate) : '18',
          manufacturing_date: toDateInput(res.manufacturing_date),
          expiry_date: toDateInput(res.expiry_date)
        });
        showToast(`Auto-detected: ${res.product_name}`, 'success');
      } else {
        updateBillItem(index, { barcode: code });
        showToast(`Product not found for "${code}". Click "+ Add New Product" below.`, 'info');
      }
    } catch (err) {
      updateBillItem(index, { barcode: code });
      showToast(err.message || 'Product not found', 'error');
    } finally {
      setDetectingItemIndex(null);
    }
  };

  // Set the quantity for a single variant on a bill line. The line quantity is
  // kept as the sum of all per-variant quantities so totals stay in sync.
  const setVariantQuantity = (index, variantId, rawQty) => {
    setBillForm(prev => {
      const items = prev.items.map((item, idx) => {
        if (idx !== index) return item;
        const quantities = { ...(item.variant_quantities || {}) };
        const qty = Math.max(0, parseInt(rawQty, 10) || 0);
        if (qty > 0) quantities[String(variantId)] = qty;
        else delete quantities[String(variantId)];
        const total = lineVariantQtyTotal({ ...item, variant_quantities: quantities });
        const appliedForVariant = String(item.variant_id || '') === String(variantId)
          ? Math.max(0, Number(item.stock_applied_qty) || 0)
          : 0;
        return {
          ...item,
          variant_quantities: quantities,
          quantity: total > 0 ? total : '',
          stock_applied_qty: appliedForVariant
        };
      });
      return { ...prev, items };
    });
  };

  const setVariantField = (index, fieldName, variantId, val) => {
    setBillForm(prev => {
      const items = prev.items.map((item, idx) => {
        if (idx !== index) return item;
        const currentMap = { ...(item[fieldName] || {}) };
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          currentMap[String(variantId)] = val;
        } else {
          delete currentMap[String(variantId)];
        }
        return { ...item, [fieldName]: currentMap };
      });
      return { ...prev, items };
    });
  };

  // Draft a brand-new variant (color/size/SKU) for an existing catalog product.
  // It is created on the product when the purchase bill is saved.
  const addNewVariant = (index) => {
    setBillForm(prev => {
      const items = prev.items.map((item, idx) => {
        if (idx !== index) return item;
        const newVariants = [
          ...(item.new_variants || []),
          { key: `nv-${newVariantKey++}`, model_name: '', color_name: '', size_name: '', rate_alias: '', barcode: '', quantity: '', purchase_rate: item.purchase_rate || '', mrp: item.mrp || '', price: '', _detectMsg: '', _detectType: '' }
        ];
        const next = { ...item, new_variants: newVariants };
        return { ...next, quantity: lineVariantQtyTotal(next) || item.quantity };
      });
      return { ...prev, items };
    });
  };

  const updateNewVariant = (index, key, field, value) => {
    setBillForm(prev => {
      const items = prev.items.map((item, idx) => {
        if (idx !== index) return item;
        const newVariants = (item.new_variants || []).map(v => v.key === key ? { ...v, [field]: value } : v);
        const next = { ...item, new_variants: newVariants };
        return { ...next, quantity: lineVariantQtyTotal(next) || '' };
      });
      return { ...prev, items };
    });
  };

  const removeNewVariant = (index, key) => {
    setBillForm(prev => {
      const items = prev.items.map((item, idx) => {
        if (idx !== index) return item;
        const newVariants = (item.new_variants || []).filter(v => v.key !== key);
        const next = { ...item, new_variants: newVariants };
        return { ...next, quantity: lineVariantQtyTotal(next) || '' };
      });
      return { ...prev, items };
    });
  };

  const updateNewVariantFields = (index, key, fields) => {
    setBillForm(prev => {
      const items = prev.items.map((item, idx) => {
        if (idx !== index) return item;
        const newVariants = (item.new_variants || []).map(v => v.key === key ? { ...v, ...fields } : v);
        const next = { ...item, new_variants: newVariants };
        return { ...next, quantity: lineVariantQtyTotal(next) || '' };
      });
      return { ...prev, items };
    });
  };

  const handleDetectNewVariantBarcode = async (index, key, codeToDetect) => {
    const item = billForm.items[index];
    const nv = (item?.new_variants || []).find(v => v.key === key);
    const code = String(codeToDetect !== undefined ? codeToDetect : nv?.barcode || '').trim();
    if (!code) {
      showToast('Enter or scan a barcode first', 'info');
      return;
    }
    setDetectingNewVariantKey(key);
    try {
      const res = await scanPurchaseBarcode(code, billBranchId() || null);
      if (res && res.found) {
        const v = res.variant || {};
        const fields = { barcode: code };
        const modelName = res.model_name || v.model_name || '';
        const colorName = res.color_name || v.color_name || '';
        const sizeName = res.size_name || v.size_name || '';
        if (modelName && !nv?.model_name) fields.model_name = modelName;
        if (colorName && !nv?.color_name) fields.color_name = colorName;
        if (sizeName && !nv?.size_name) fields.size_name = sizeName;
        if (res.mrp !== null && res.mrp !== undefined && !nv?.mrp) fields.mrp = String(res.mrp);
        if (res.price !== null && res.price !== undefined && !nv?.price) fields.price = String(res.price);
        fields._detectMsg = `Detected: ${res.product_name || 'Product'}${modelName ? ` · ${modelName}` : ''}`;
        fields._detectType = 'success';
        updateNewVariantFields(index, key, fields);
        showToast(`Barcode detected: ${res.product_name || code}`, 'success');
      } else {
        updateNewVariantFields(index, key, { barcode: code, _detectMsg: `Barcode "${code}" is unregistered — will be linked to this new variant.`, _detectType: 'info' });
      }
    } catch (err) {
      updateNewVariantFields(index, key, { barcode: code, _detectMsg: err.message || 'Barcode not found — will be linked to this new variant.', _detectType: 'info' });
    } finally {
      setDetectingNewVariantKey(null);
    }
  };

  const addBillItem = () => setBillForm(prev => ({ ...prev, items: [...prev.items, newBillItem()] }));
  const removeBillItem = (index) => {
    const current = billForm.items[index];
    if (current) releaseScanStockForItem(current);
    setBillForm(prev => {
      const items = prev.items.filter((_, idx) => idx !== index);
      return { ...prev, items: items.length > 0 ? items : [newBillItem()] };
    });
  };

  const resetScanState = () => {
    setScanCode('');
    setScanResult(null);
    setScanError('');
    setPendingNewProduct(null);
    setScanLoading(false);
  };

  const performScan = async (rawCode) => {
    const code = extractScanCode(rawCode);
    if (!code) {
      setScanError('Enter or scan a barcode / QR code first.');
      return;
    }
    setScanLoading(true);
    setScanError('');
    try {
      const res = await scanPurchaseBarcode(code, billBranchId() || null);
      if (res && res.found) {
        setScanResult(res);
        setPendingNewProduct(null);
        showToast(`Found: ${res.product_name}`, 'success');
        setTimeout(() => scanInputRef.current?.focus(), 0);
      } else {
        setScanResult(null);
        setPendingNewProduct({
          scanned_code: res?.scanned_code || code,
          name: res?.payload?.name || '',
          purchase_rate: '',
          mrp: '',
          sale_price: '',
          gst_type: 'exclusive',
          gst_rate: '18',
          hsn_code: '4202',
          stock: 0,
          quantity: 1,
          description: ''
        });
        showToast('New product detected. Fill in details to add it to the catalog.', 'info');
        setTimeout(() => newProductNameRef.current?.focus(), 0);
      }
    } catch (err) {
      setScanResult(null);
      setScanError(err.message || 'Could not scan the product.');
      showToast(err.message || 'Could not scan the product', 'error');
    } finally {
      setScanLoading(false);
    }
  };

  const buildItemFromScanDefaults = (defaults) => ({
    key: `item-${billItemKey++}`,
    product_id: defaults?.product_id || '',
    product_name: defaults?.product_name || '',
    variant_id: defaults?.variant_id || '',
    variant_info: defaults?.variant_info || '',
    variant_quantities: defaults?.variant_id ? { [String(defaults.variant_id)]: 1 } : {},
    variant_rates: defaults?.variant_id && defaults?.purchase_rate ? { [String(defaults.variant_id)]: String(defaults.purchase_rate) } : {},
    variant_mrps: defaults?.variant_id && defaults?.mrp ? { [String(defaults.variant_id)]: String(defaults.mrp) } : {},
    variant_prices: defaults?.variant_id && (defaults?.price || defaults?.sale_price) ? { [String(defaults.variant_id)]: String(defaults.price || defaults.sale_price) } : {},
    new_variants: [],
    quantity: 1,
    purchase_rate: defaults?.purchase_rate || '',
    mrp: defaults?.mrp || '',
    price: defaults?.price || '',
    sale_price: defaults?.sale_price || '',
    gst_type: defaults?.gst_type || 'exclusive',
    gst_rate: defaults?.gst_rate || '18',
    discount_type: 'flat',
    discount_value: '',
    manufacturing_date: defaults?.manufacturing_date || '',
    expiry_date: defaults?.expiry_date || '',
    barcode: defaults?.barcode || '',
    stock_applied_qty: Number(defaults?.stock_applied_qty) || 0,
    stock_scan_applied: Number(defaults?.stock_scan_applied) || 0
  });

  const addScannedResultToBill = async () => {
    const result = scanResult;
    if (!result || !result.found || !result.item) return false;

    const newItem = buildItemFromScanDefaults(result.item);
    const branchId = billBranchId();
    const scannedCode = newItem.barcode || result.scanned_code || result.barcode || '';
    let appliedQty = 0;

    try {
      const stockRes = await applyScannedStock({
        product_id: newItem.product_id,
        variant_id: newItem.variant_id ? Number(newItem.variant_id) : null,
        quantity: newItem.quantity,
        direction: 1,
        branch_id: branchId,
        scanned_code: scannedCode
      });
      appliedQty = newItem.quantity;
      bumpLocalProductStock(newItem.product_id, newItem.variant_id, appliedQty);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('np_inventory_updated'));
      if (stockRes && typeof stockRes.stock === 'number') {
        setScanResult(prev => prev
          ? { ...prev, stock: stockRes.stock, branch_stock: stockRes.branch_stock ?? prev.branch_stock }
          : prev);
      }
    } catch (err) {
      console.warn('Could not update stock immediately:', err);
    }

    newItem.stock_applied_qty = appliedQty;
    newItem.stock_scan_applied = appliedQty;
    trackScanStock(newItem, newItem.quantity, appliedQty, scannedCode, branchId);

    setBillForm(prev => {
      const items = [...prev.items];
      const emptyIdx = items.findIndex(it => !it.product_name && !it.product_id);
      if (emptyIdx >= 0) items[emptyIdx] = newItem;
      else items.push(newItem);
      return { ...prev, items };
    });
    showToast(
      appliedQty > 0
        ? `Added ${result.product_name} to the bill. Stock updated.`
        : `Added ${result.product_name} to the bill. Stock will update when the bill is confirmed.`,
      appliedQty > 0 ? 'success' : 'info'
    );
    setScanResult(null);
    setScanCode('');
    setTimeout(() => scanInputRef.current?.focus(), 0);
    return true;
  };

  const handleScanKeyDown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (pendingNewProduct) {
      newProductNameRef.current?.focus();
      return;
    }
    if (scanResult && scanResult.found) {
      addScannedResultToBill();
      return;
    }
    performScan(scanCode);
  };

  const addScannedProductToBill = async (product, quantity = 1) => {
    const itemDefaults = {
      product_id: product.id,
      product_name: product.name,
      purchase_rate: product.purchased_rate !== null && product.purchased_rate !== undefined && String(product.purchased_rate).trim() !== ''
        ? String(product.purchased_rate)
        : (product.purchase_price !== null && product.purchase_price !== undefined ? String(product.purchase_price) : ''),
      mrp: product.mrp !== null && product.mrp !== undefined ? String(product.mrp) : '',
      gst_type: product.gst_type || 'exclusive',
      gst_rate: product.gst_rate !== null && product.gst_rate !== undefined ? String(product.gst_rate) : '18',
      manufacturing_date: toDateInput(product.manufacturing_date),
      expiry_date: toDateInput(product.expiry_date),
      barcode: product.barcode || ''
    };
    const qty = Math.max(1, parseInt(quantity, 10) || 1);
    const newItem = { ...buildItemFromScanDefaults(itemDefaults), quantity: qty };
    if (newItem.variant_id) {
      newItem.variant_quantities = { [String(newItem.variant_id)]: qty };
    }
    const branchId = billBranchId();
    const scannedCode = product.barcode || '';
    let appliedQty = 0;

    try {
      await applyScannedStock({
        product_id: newItem.product_id,
        variant_id: newItem.variant_id ? Number(newItem.variant_id) : null,
        quantity: qty,
        direction: 1,
        branch_id: branchId,
        scanned_code: scannedCode
      });
      appliedQty = qty;
      bumpLocalProductStock(newItem.product_id, newItem.variant_id, appliedQty);
    } catch (err) {
      console.warn('Could not update stock immediately:', err);
    }

    newItem.stock_applied_qty = appliedQty;
    newItem.stock_scan_applied = appliedQty;
    trackScanStock(newItem, qty, appliedQty, scannedCode, branchId);

    setBillForm(prev => {
      const items = [...prev.items];
      const emptyIdx = items.findIndex(it => !it.product_name && !it.product_id);
      if (emptyIdx >= 0) items[emptyIdx] = newItem;
      else items.push(newItem);
      return { ...prev, items };
    });

    return appliedQty;
  };

  const handleCreateScannedProduct = async () => {
    if (!pendingNewProduct) return;
    if (!String(pendingNewProduct.name || '').trim()) {
      showToast('Product name is required.', 'error');
      return;
    }
    try {
      setSavingScannedProduct(true);
      const res = await createProductFromScan({
        ...pendingNewProduct,
        vendor_id: billForm.vendor_id || null,
        branch_id: billBranchId() || 1
      });
      const product = res?.product || res;
      if (!product || !product.id) throw new Error('Product could not be created.');
      setProducts(prev => [product, ...prev.filter(p => String(p.id) !== String(product.id))]);
      const appliedQty = await addScannedProductToBill(
        { ...product, barcode: res?.barcode || pendingNewProduct.scanned_code },
        pendingNewProduct.quantity
      );
      showToast(
        appliedQty > 0
          ? `"${product.name}" added to catalog and bill. Stock updated.`
          : `"${product.name}" added to catalog and bill.`,
        appliedQty > 0 ? 'success' : 'info'
      );
      resetScanState();
      setTimeout(() => scanInputRef.current?.focus(), 0);
    } catch (err) {
      showToast(err.message || 'Failed to add scanned product', 'error');
    } finally {
      setSavingScannedProduct(false);
    }
  };

  const handleHardwareScan = useCallback((code) => {
    if (!isBillModalOpen) return;
    if (pendingNewProduct) return;
    performScan(code);
  }, [isBillModalOpen, pendingNewProduct, performScan]);

  useScannerInput(handleHardwareScan, { enabled: isBillModalOpen, maxLength: 1024 });

  useEffect(() => {
    return () => {
      if (!billSavingRef.current) reverseScanStockAdjustments();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const billTotals = useMemo(() => {
    return billForm.items.reduce((acc, item) => {
      const product = products.find(p => String(p.id) === String(item.product_id));
      const productVariants = Array.isArray(product?.variants) ? product.variants : [];
      const variantTotal = lineVariantQtyTotal(item);
      // Skip variant lines that have no quantity entered yet
      if ((productVariants.length > 0 || (item.new_variants || []).length > 0) && variantTotal === 0 && !item.variant_id) {
        return acc;
      }
      const effectiveQty = (productVariants.length > 0 || (item.new_variants || []).length > 0)
        ? (variantTotal || Number(item.quantity) || 0)
        : item.quantity;
      const costing = computeBillItemCosting({ ...item, quantity: effectiveQty }, product);
      acc.gross += costing.gross;
      acc.discount += costing.discountAmount;
      acc.net += costing.netAmount;
      acc.landing += costing.landingUnit * costing.qty;
      acc.selling += costing.sellValue * costing.qty;
      acc.mrp += (costing.mrpValue > 0 ? costing.mrpValue : costing.sellValue) * costing.qty;
      return acc;
    }, { gross: 0, discount: 0, net: 0, landing: 0, selling: 0, mrp: 0 });
  }, [billForm.items, products]);

  const billSubtotal = useMemo(() => Math.round(billTotals.net * 100) / 100, [billTotals.net]);
  const billGrandTotal = useMemo(() => Math.round((billSubtotal + (Number(billForm.additional_charges) || 0)) * 100) / 100, [billSubtotal, billForm.additional_charges]);
  const billCostingSummary = useMemo(() => {
    const landing = Math.round(billTotals.landing * 100) / 100;
    const selling = Math.round(billTotals.selling * 100) / 100;
    const mrp = Math.round(billTotals.mrp * 100) / 100;
    return {
      landing,
      selling,
      purchaseMargin: mrp > 0 ? Math.round(((mrp - landing) / mrp) * 1000) / 10 : 0,
      landingMargin: selling > 0 ? Math.round(((selling - landing) / selling) * 1000) / 10 : 0,
      netProfit: Math.round((selling - landing) * 100) / 100
    };
  }, [billTotals]);

  const handleSaveBill = async (e) => {
    e.preventDefault();
    if (!billForm.vendor_id) {
      setBillError('Select a vendor for this purchase bill.');
      return;
    }
    const validItems = billForm.items.filter(item => item.product_name && item.product_name.trim());
    if (validItems.length === 0) {
      setBillError('Add at least one product line to the purchase bill.');
      return;
    }
    const payload = {
      vendor_id: Number(billForm.vendor_id),
      branch_id: Number(billForm.branch_id || (isSuperAdmin ? (selectedBranchId !== 'all' ? selectedBranchId : 1) : userBranchId) || 1),
      bill_number: billForm.bill_number.trim(),
      purchase_date: billForm.purchase_date,
      additional_charges: Number(billForm.additional_charges) || 0,
      amount_paid: Number(billForm.amount_paid) || 0,
      payment_method: billForm.payment_method,
      notes: billForm.notes,
      confirm: Boolean(billForm.confirm),
      items: validItems.flatMap(item => {
        const product = products.find(p => String(p.id) === String(item.product_id));
        const buildPayload = (variantId, variantInfo, qty, stockApplied, newVariant = null, extraPrices = null) => {
          const effectiveRate = extraPrices?.purchase_rate !== undefined && extraPrices?.purchase_rate !== ''
            ? extraPrices.purchase_rate
            : item.purchase_rate;
          const quantity = Math.max(1, Number(qty) || 1);
          const costing = computeBillItemCosting({ ...item, quantity, purchase_rate: effectiveRate }, product);
          const effectiveMrp = extraPrices?.mrp !== undefined && extraPrices?.mrp !== ''
            ? extraPrices.mrp
            : (costing.mrpValue || null);
          const effectivePrice = extraPrices?.price !== undefined && extraPrices?.price !== ''
            ? extraPrices.price
            : null;
          const effectiveAlias = extraPrices?.purchase_rate_alias !== undefined
            ? extraPrices.purchase_rate_alias
            : item.purchase_rate_alias;

          return {
            product_id: item.product_id || null,
            product_name: item.product_name,
            variant_id: variantId ? Number(variantId) : null,
            variant_info: variantInfo || null,
            model_name: extraPrices?.model_name !== undefined
              ? (String(extraPrices.model_name || '').trim() || null)
              : (item.model_name || (newVariant && newVariant.model_name) || null),
            new_variant: newVariant || null,
            scanned_barcode: item.barcode || null,
            stock_applied_qty: Math.max(0, Number(stockApplied) || 0),
            stock_scan_applied: 0,
            quantity,
            purchase_rate: effectiveRate !== '' && effectiveRate !== null && effectiveRate !== undefined ? String(effectiveRate) : null,
            rate_value: parseFloat(String(effectiveRate).replace(/[^0-9.-]/g, '')) || 0,
            purchase_rate_alias: effectiveAlias !== null && effectiveAlias !== undefined && String(effectiveAlias).trim() !== '' ? String(effectiveAlias).trim() : null,
            mrp: effectiveMrp,
            price: effectivePrice,
            sale_price: effectivePrice,
            gst_type: item.gst_type || 'exclusive',
            gst_rate: parseFloat(item.gst_rate) || 0,
            discount_type: costing.discountType,
            discount_value: costing.discountType === 'percent'
              ? Math.min(100, Math.max(0, parseAmount(item.discount_value)))
              : Math.max(0, parseAmount(item.discount_value)),
            discount_amount: costing.discountAmount,
            landing_cost: costing.landingUnit,
            purchase_margin: costing.purchaseMargin,
            landing_margin: costing.landingMargin,
            manufacturing_date: item.manufacturing_date || null,
            expiry_date: item.expiry_date || null
          };
        };

        const productVariants = Array.isArray(product?.variants) ? product.variants : [];
        const variantQuantities = item.variant_quantities || {};
        const variantEntries = Object.entries(variantQuantities)
          .map(([vid, q]) => [vid, Number(q) || 0])
          .filter(([, q]) => q > 0);
        // Variants typed in the bill that do not exist on the product yet.
        const newVariantEntries = (item.new_variants || [])
          .map(v => ({ ...v, quantity: Number(v.quantity) || 0 }))
          .filter(v => v.quantity > 0 && (
            String(v.model_name || '').trim() ||
            String(v.color_name || '').trim() ||
            String(v.size_name || '').trim() ||
            String(v.rate_alias || '').trim() ||
            String(v.barcode || '').trim()
          ));

        // Products with variants (or bill-introduced new variants): emit one
        // bill line per variant so each variant's stock is updated separately.
        if (productVariants.length > 0 || newVariantEntries.length > 0) {
          const lines = variantEntries.map(([vid, qty]) => {
            const v = productVariants.find(x => String(x.id) === String(vid));
            const info = v ? [v.model_name, v.color_name, v.size_name].filter(Boolean).join(' / ') : null;
            const applied = item.variant_stock_applied?.[String(vid)] !== undefined
              ? Number(item.variant_stock_applied[String(vid)]) || 0
              : (String(item.variant_id || '') === String(vid) ? Math.max(0, Number(item.stock_applied_qty) || 0) : 0);
            const varRate = item.variant_rates?.[vid] !== undefined && item.variant_rates[vid] !== ''
              ? item.variant_rates[vid]
              : (v?.purchase_price ?? item.purchase_rate);
            const varMrp = item.variant_mrps?.[vid] !== undefined && item.variant_mrps[vid] !== ''
              ? item.variant_mrps[vid]
              : (v?.mrp ?? item.mrp);
            const varPrice = item.variant_prices?.[vid] !== undefined && item.variant_prices[vid] !== ''
              ? item.variant_prices[vid]
              : (v?.price ?? v?.sale_price);
            const varAlias = item.variant_rate_aliases?.[vid] !== undefined
              ? item.variant_rate_aliases[vid]
              : (v?.purchase_rate_alias || (String(item.variant_id) === String(vid) ? item.purchase_rate_alias : '') || '');
            const varModel = item.variant_model_names?.[vid] !== undefined
              ? item.variant_model_names[vid]
              : (v?.model_name || '');
            return buildPayload(vid, info, qty, applied, null, { purchase_rate: varRate, mrp: varMrp, price: varPrice, purchase_rate_alias: varAlias, model_name: varModel });
          });
          newVariantEntries.forEach(nv => {
            const info = [nv.model_name, nv.color_name, nv.size_name].map(x => String(x || '').trim()).filter(Boolean).join(' / ') || 'New variant';
            const nvRate = nv.purchase_rate !== undefined && nv.purchase_rate !== '' ? nv.purchase_rate : item.purchase_rate;
            const nvMrp = nv.mrp !== undefined && nv.mrp !== '' ? nv.mrp : item.mrp;
            lines.push(buildPayload(null, info, nv.quantity, 0, {
              model_name: String(nv.model_name || '').trim() || null,
              color_name: String(nv.color_name || '').trim() || null,
              size_name: String(nv.size_name || '').trim() || null,
              barcode: String(nv.barcode || '').trim() || null,
              purchase_rate: nvRate !== undefined && nvRate !== '' && nvRate !== null ? parseFloat(nvRate) : null,
              mrp: nvMrp !== undefined && nvMrp !== '' && nvMrp !== null ? parseFloat(nvMrp) : null,
              price: nv.price !== undefined && nv.price !== '' && nv.price !== null ? parseFloat(nv.price) : null
            }, {
              purchase_rate: nvRate,
              mrp: nvMrp,
              price: nv.price,
              purchase_rate_alias: nv.rate_alias || item.purchase_rate_alias || '',
              model_name: String(nv.model_name || '').trim() || null
            }));
          });
          if (lines.length > 0) return lines;
          // Scanned single-variant line without an explicit per-variant map
          if (item.variant_id) {
            return [buildPayload(item.variant_id, item.variant_info, item.quantity, item.stock_applied_qty, null, {
              purchase_rate: item.variant_rates?.[String(item.variant_id)] ?? item.purchase_rate,
              mrp: item.variant_mrps?.[String(item.variant_id)] ?? item.mrp,
              price: item.variant_prices?.[String(item.variant_id)],
              purchase_rate_alias: item.variant_rate_aliases?.[String(item.variant_id)] ?? item.purchase_rate_alias ?? '',
              model_name: item.variant_model_names?.[String(item.variant_id)] ?? item.model_name
            })];
          }
          // No quantities entered for any variant — skip this line
          return [];
        }

        return [buildPayload(item.variant_id, item.variant_info, item.quantity, item.stock_applied_qty, null, {
          purchase_rate_alias: item.purchase_rate_alias || '',
          model_name: item.model_name
        })];
      })
    };
    if (payload.items.length === 0) {
      setBillError('Enter a received quantity for at least one variant.');
      return;
    }

    try {
      setSavingBill(true);
      billSavingRef.current = true;
      setBillError('');
      if (editingBill?.id) {
        await updateAdminPurchaseBill(editingBill.id, payload);
        showToast('Purchase bill updated successfully.');
      } else {
        await createAdminPurchaseBill(payload);
        showToast('Purchase bill created successfully.');
      }
      scanStockRef.current = [];
      setIsBillModalOpen(false);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('np_inventory_updated'));
      refreshAll();
    } catch (err) {
      setBillError(err.message || 'Failed to save purchase bill');
    } finally {
      setSavingBill(false);
      billSavingRef.current = false;
    }
  };

  const openBillDetail = async (billOrId) => {
    const id = typeof billOrId === 'object' ? billOrId.id : billOrId;
    if (!id) return;
    setLoadingBillDetail(true);
    try {
      const detail = await getAdminPurchaseBillById(id);
      setSelectedBill(detail);
      setPaymentForm({
        amount: detail.outstanding_amount ? String(detail.outstanding_amount) : '',
        payment_date: today(),
        payment_method: 'Cash',
        notes: ''
      });
    } catch (err) {
      showToast(err.message || 'Failed to load bill details', 'error');
    } finally {
      setLoadingBillDetail(false);
    }
  };

  const openBarcodePrint = async (bill) => {
    if (!bill?.id) return;
    setBarcodePrintBill(bill);
    setBarcodePrintItems([]);
    setBarcodePrintMode('quantity');
    setBarcodePrintCopies(1);
    setLoadingBarcodePrint(true);
    try {
      const res = await getAdminPurchaseBillBarcodes(bill.id);
      const items = Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []);
      if (res?.bill) {
        setBarcodePrintBill(prev => ({ ...(prev || {}), ...res.bill }));
      }
      setBarcodePrintItems(items);
      if (items.length === 0) {
        showToast('No items found on this purchase bill.', 'error');
      } else if (items.some(item => !item.barcode)) {
        showToast('Some items could not be linked to a barcode.', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Failed to load bill barcodes', 'error');
      setBarcodePrintBill(null);
    } finally {
      setLoadingBarcodePrint(false);
    }
  };

  const handleGenerateBarcodesForBill = async (specificProductId = null, specificVariantId = null) => {
    if (!barcodePrintBill?.id) return;
    try {
      setGeneratingBarcodes(true);
      const res = await regeneratePurchaseBillBarcodes(barcodePrintBill.id, {
        productId: specificProductId || undefined,
        variantId: specificVariantId || undefined,
        regenerate: true
      });
      const items = Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []);
      if (res?.bill) {
        setBarcodePrintBill(prev => ({ ...(prev || {}), ...res.bill }));
      }
      setBarcodePrintItems(items);
      showToast('✓ Generated unique barcodes for each variant!', 'success');
    } catch (err) {
      // Fallback: per-product regeneration
      try {
        if (specificProductId) {
          await generateProductBarcodes(specificProductId, { regenerate: true, variantId: specificVariantId || undefined });
        } else {
          const productIds = [...new Set(barcodePrintItems.map(item => item.product_id).filter(Boolean))];
          for (const pid of productIds) {
            await generateProductBarcodes(pid, { regenerate: true });
          }
        }
        const refreshed = await getAdminPurchaseBillBarcodes(barcodePrintBill.id);
        const refItems = Array.isArray(refreshed?.items) ? refreshed.items : (Array.isArray(refreshed) ? refreshed : []);
        if (refreshed?.bill) setBarcodePrintBill(prev => ({ ...(prev || {}), ...refreshed.bill }));
        setBarcodePrintItems(refItems);
        showToast('✓ Generated unique barcodes for each variant!', 'success');
      } catch (fallbackErr) {
        showToast(fallbackErr.message || err.message || 'Failed to generate barcodes', 'error');
      }
    } finally {
      setGeneratingBarcodes(false);
    }
  };

  const barcodeCopiesForItem = (item) => {
    if (item.custom_copies !== undefined && item.custom_copies !== '') {
      return Math.max(0, parseInt(item.custom_copies, 10) || 0);
    }
    if (barcodePrintMode === 'quantity') return Math.max(1, parseInt(item.quantity, 10) || 1);
    if (barcodePrintMode === 'custom') return Math.max(1, parseInt(barcodePrintCopies, 10) || 1);
    return 1;
  };

  const updateBarcodePrintItemCopies = (index, val) => {
    setBarcodePrintItems(prev => prev.map((item, i) => {
      if (i !== index) return item;
      const parsed = parseInt(val, 10);
      return { ...item, custom_copies: Number.isNaN(parsed) ? '' : Math.max(0, parsed) };
    }));
  };

  const handleBarcodePrintModeChange = (mode) => {
    setBarcodePrintMode(mode);
    setBarcodePrintItems(prev => prev.map(item => {
      const { custom_copies, ...rest } = item;
      return rest;
    }));
  };

  const barcodePrintTotal = barcodePrintItems
    .filter(item => item.barcode)
    .reduce((sum, item) => sum + barcodeCopiesForItem(item), 0);

  const handlePrintBillBarcodes = () => {
    const printable = barcodePrintItems.filter(item => item.barcode);
    if (printable.length === 0) {
      showToast('No printable barcodes found for this bill.', 'error');
      return;
    }
    if (printable.length !== barcodePrintItems.length) {
      showToast('Skipped items without a barcode.', 'error');
    }
    const items = printable
      .map(item => ({
        ...item,
        copies: barcodeCopiesForItem(item)
      }))
      .filter(item => item.copies > 0);

    if (items.length === 0) {
      showToast('All label quantities are set to 0.', 'error');
      return;
    }

    lazyPrintBarcodeLabels(items, 1, {
      title: `Purchase Bill ${barcodePrintBill?.bill_number || ''} Barcodes`,
      stickerType: barcodeStickerFormat
    });
  };

  const handleConfirmBill = async (bill) => {
    if (!bill?.id) return;
    if (!window.confirm(`Confirm purchase bill ${bill.bill_number}? Stock will be added to inventory.`)) return;
    try {
      const updated = await confirmAdminPurchaseBill(bill.id);
      showToast('Purchase bill confirmed and stock updated.');
      setSelectedBill(prev => prev && prev.id === bill.id ? { ...prev, ...updated } : prev);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('np_inventory_updated'));
      refreshAll();
    } catch (err) {
      showToast(err.message || 'Failed to confirm purchase bill', 'error');
    }
  };

  const handleDeleteBill = async (bill) => {
    if (!bill?.id) return;
    if (!window.confirm(`Delete purchase bill ${bill.bill_number}? Any applied stock will be reversed.`)) return;
    try {
      await deleteAdminPurchaseBill(bill.id);
      showToast('Purchase bill deleted.');
      if (selectedBill?.id === bill.id) setSelectedBill(null);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('np_inventory_updated'));
      refreshAll();
    } catch (err) {
      showToast(err.message || 'Failed to delete purchase bill', 'error');
    }
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!selectedBill?.id) return;
    const amount = Number(paymentForm.amount) || 0;
    if (amount <= 0) {
      showToast('Enter a payment amount greater than zero.', 'error');
      return;
    }
    try {
      setRecordingPayment(true);
      await addAdminPurchaseBillPayment(selectedBill.id, {
        amount,
        payment_date: paymentForm.payment_date,
        payment_method: paymentForm.payment_method,
        notes: paymentForm.notes
      });
      showToast('Payment recorded successfully.');
      const detail = await getAdminPurchaseBillById(selectedBill.id);
      setSelectedBill(detail);
      setPaymentForm(prev => ({ ...prev, amount: '', notes: '' }));
      refreshAll();
    } catch (err) {
      showToast(err.message || 'Failed to record payment', 'error');
    } finally {
      setRecordingPayment(false);
    }
  };

  const getVendorPayableBills = (vendorId) => {
    const history = vendorHistory[vendorId] || {};
    const list = Array.isArray(history.bills) ? history.bills : [];
    return list
      .filter(b => b.status !== 'cancelled' && Number(b.outstanding_amount) > 0.009)
      .sort((a, b) => {
        const dateA = new Date(a.purchase_date).getTime() || 0;
        const dateB = new Date(b.purchase_date).getTime() || 0;
        if (dateA !== dateB) return dateA - dateB;
        return Number(a.id) - Number(b.id);
      });
  };

  const computeAutoAllocations = (vendorId, amountValue) => {
    let remaining = parseAmount(amountValue);
    const map = {};
    if (remaining <= 0) return map;
    const payable = getVendorPayableBills(vendorId);
    for (const bill of payable) {
      if (remaining <= 0.009) break;
      const take = Math.min(remaining, Number(bill.outstanding_amount) || 0);
      if (take <= 0) continue;
      map[bill.id] = take.toFixed(2);
      remaining = Math.round((remaining - take) * 100) / 100;
    }
    if (remaining > 0 && payable.length > 0) {
      const last = payable[payable.length - 1];
      const alreadyApplied = Number(map[last.id] || 0);
      const room = Math.max(0, Number(last.outstanding_amount) - alreadyApplied);
      const topUp = Math.min(remaining, room);
      if (topUp > 0) {
        map[last.id] = (alreadyApplied + topUp).toFixed(2);
      }
    }
    return map;
  };

  const openVendorPayModal = async (vendorId, vendorName = '') => {
    if (!vendorId) return;
    await loadVendorHistory(vendorId);
    setVendorPayModal({ vendor_id: vendorId, vendor_name: vendorName });
    setVendorPayForm({ amount: '', payment_date: today(), payment_method: 'Cash', notes: '' });
    setVendorPayAllocations({});
  };

  const handleVendorPayAmountChange = (value) => {
    setVendorPayForm(prev => ({ ...prev, amount: value }));
    if (vendorPayModal) {
      setVendorPayAllocations(computeAutoAllocations(vendorPayModal.vendor_id, value));
    }
  };

  const handleAutoTally = () => {
    if (!vendorPayModal) return;
    setVendorPayAllocations(computeAutoAllocations(vendorPayModal.vendor_id, vendorPayForm.amount));
  };

  const handleSubmitVendorPayment = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!vendorPayModal) return;
    const amount = parseAmount(vendorPayForm.amount);
    if (amount <= 0) {
      showToast('Enter a payment amount greater than zero.', 'error');
      return;
    }
    const allocations = Object.entries(vendorPayAllocations)
      .map(([billId, value]) => ({ bill_id: Number(billId), amount: parseAmount(value) }))
      .filter(allocation => allocation.amount > 0);
    const allocated = allocations.reduce((sum, allocation) => sum + allocation.amount, 0);
    if (allocations.length > 0 && Math.abs(allocated - amount) > 0.01) {
      showToast(`Allocated ₹${money(allocated)} must match ₹${money(amount)}. Adjust the split or auto-tally.`, 'error');
      return;
    }
    try {
      setSavingVendorPayment(true);
      const result = await recordAdminVendorPayment(vendorPayModal.vendor_id, {
        amount,
        payment_date: vendorPayForm.payment_date,
        payment_method: vendorPayForm.payment_method,
        notes: vendorPayForm.notes,
        allocations: allocations.length ? allocations : undefined
      });
      showToast(`Payment of ₹${money(result?.amount || amount)} tallied across ${result?.applied?.length || 0} bill(s).`);
      const vendorId = vendorPayModal.vendor_id;
      setVendorPayModal(null);
      setVendorPayForm({ amount: '', payment_date: today(), payment_method: 'Cash', notes: '' });
      setVendorPayAllocations({});
      refreshAll();
      await loadVendorHistory(vendorId);
      if (selectedBill?.id) {
        try {
          const detail = await getAdminPurchaseBillById(selectedBill.id);
          setSelectedBill(detail);
        } catch (_) {}
      }
    } catch (err) {
      showToast(err.message || 'Failed to record vendor payment', 'error');
    } finally {
      setSavingVendorPayment(false);
    }
  };

  const openDatePaymentsModal = async (vendor) => {
    setDatePaymentsVendor(vendor);
    setDatePaymentsFilter({ from_date: '', to_date: '', method: 'all' });
    if (!vendorHistory[vendor.id]) {
      await loadVendorHistory(vendor.id);
    }
  };

  const dateWisePaymentsList = useMemo(() => {
    if (!datePaymentsVendor) return [];
    const raw = vendorHistory[datePaymentsVendor.id]?.payments || [];
    return raw.filter(p => {
      const pDate = p.payment_date ? toDateInput(p.payment_date) : '';
      if (datePaymentsFilter.from_date && pDate < datePaymentsFilter.from_date) return false;
      if (datePaymentsFilter.to_date && pDate > datePaymentsFilter.to_date) return false;
      if (datePaymentsFilter.method !== 'all' && p.payment_method !== datePaymentsFilter.method) return false;
      return true;
    }).sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date));
  }, [datePaymentsVendor, vendorHistory, datePaymentsFilter]);

  const totalDateWisePaid = useMemo(() => {
    return dateWisePaymentsList.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  }, [dateWisePaymentsList]);

  const openEditPayment = (payment) => {
    setEditingPayment(payment);
    setEditPaymentForm({
      amount: String(payment.amount ?? ''),
      payment_date: toDateInput(payment.payment_date) || today(),
      payment_method: payment.payment_method || 'Cash',
      notes: payment.notes || ''
    });
  };

  const handleSubmitEditPayment = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!editingPayment?.id) return;
    const amount = parseAmount(editPaymentForm.amount);
    if (amount <= 0) {
      showToast('Enter a payment amount greater than zero.', 'error');
      return;
    }
    try {
      setSavingEditPayment(true);
      await updateAdminPurchaseBillPayment(editingPayment.id, {
        amount,
        payment_date: editPaymentForm.payment_date,
        payment_method: editPaymentForm.payment_method,
        notes: editPaymentForm.notes
      });
      showToast('Payment updated successfully.');
      const vendorId = editingPayment.vendor_id;
      setEditingPayment(null);
      refreshAll();
      if (vendorId) await loadVendorHistory(vendorId);
      if (selectedBill?.id) {
        try {
          const detail = await getAdminPurchaseBillById(selectedBill.id);
          setSelectedBill(detail);
        } catch (_) {}
      }
    } catch (err) {
      showToast(err.message || 'Failed to update payment', 'error');
    } finally {
      setSavingEditPayment(false);
    }
  };

  const handleDeletePayment = async (payment) => {
    if (!payment?.id) return;
    if (!window.confirm(`Delete this ₹${money(payment.amount)} payment for bill ${payment.bill_number || ''}? The bill balance will be recalculated.`)) return;
    try {
      await deleteAdminPurchaseBillPayment(payment.id);
      showToast('Payment deleted and bill balance recalculated.');
      refreshAll();
      if (payment.vendor_id) await loadVendorHistory(payment.vendor_id);
      if (selectedBill?.id) {
        try {
          const detail = await getAdminPurchaseBillById(selectedBill.id);
          setSelectedBill(detail);
        } catch (_) {}
      }
    } catch (err) {
      showToast(err.message || 'Failed to delete payment', 'error');
    }
  };

  const safeVendors = useMemo(() => Array.isArray(vendors) ? vendors : [], [vendors]);
  const safeBills = useMemo(() => Array.isArray(bills) ? bills : [], [bills]);
  const safeOutstandingBills = useMemo(() => Array.isArray(outstanding?.bills) ? outstanding.bills : [], [outstanding?.bills]);
  const safeOutstandingVendors = useMemo(() => Array.isArray(outstanding?.vendor_totals) ? outstanding.vendor_totals : [], [outstanding?.vendor_totals]);
  const safeOutstandingSummary = useMemo(() => outstanding?.summary || {}, [outstanding?.summary]);

  const filteredVendors = useMemo(() => {
    return safeVendors.filter(v => {
      if (statusFilter === 'active' && !v.is_active) return false;
      if (statusFilter === 'inactive' && v.is_active) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        (v.name && v.name.toLowerCase().includes(q)) ||
        (v.company_name && v.company_name.toLowerCase().includes(q)) ||
        (v.contact_person && v.contact_person.toLowerCase().includes(q)) ||
        (v.phone && v.phone.toLowerCase().includes(q)) ||
        (v.gstin && v.gstin.toLowerCase().includes(q)) ||
        (v.city && v.city.toLowerCase().includes(q))
      );
    });
  }, [safeVendors, searchQuery, statusFilter]);

  const vendorsPagination = usePagination(filteredVendors, 10);
  const paginatedVendors = vendorsPagination.paginatedItems;

  const purchaseBillsPagination = usePagination(safeBills, 10);
  const paginatedPurchaseBills = purchaseBillsPagination.paginatedItems;

  const outstandingBillsPagination = usePagination(safeOutstandingBills, 10);
  const paginatedOutstandingBills = outstandingBillsPagination.paginatedItems;

  const stats = useMemo(() => {
    const totalOutstanding = safeVendors.reduce((sum, v) => sum + (Number(v.total_outstanding) || 0), 0);
    const totalPurchase = safeVendors.reduce((sum, v) => sum + (Number(v.total_purchase_value) || 0), 0);
    return {
      total: safeVendors.length,
      active: safeVendors.filter(v => v.is_active).length,
      totalProducts: safeVendors.reduce((sum, v) => sum + (Number(v.products_count) || 0), 0),
      totalProductsLabel: safeVendors.reduce((sum, v) => sum + (Number(v.products_count) || 0), 0),
      totalOutstanding,
      totalPurchase
    };
  }, [safeVendors]);

  const renderBillTable = (list, opts = {}) => {
    const safeList = Array.isArray(list) ? list : [];
    if (safeList.length === 0) {
      return <div style={{ padding: '28px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>{opts.empty || 'No purchase bills found.'}</div>;
    }
    return (
      <>
        <div className="desktop-only-table" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '11px', textAlign: 'left', textTransform: 'uppercase' }}>
                <th style={{ padding: '10px 14px' }}>Bill No.</th>
                <th style={{ padding: '10px 14px' }}>Branch</th>
                {!opts.hideVendor && <th style={{ padding: '10px 14px' }}>Vendor</th>}
                <th style={{ padding: '10px 14px' }}>Date</th>
                <th style={{ padding: '10px 14px', textAlign: 'center' }}>Items</th>
                <th style={{ padding: '10px 14px', textAlign: 'right' }}>Total</th>
                <th style={{ padding: '10px 14px', textAlign: 'right' }}>Paid</th>
                <th style={{ padding: '10px 14px', textAlign: 'right' }}>Outstanding</th>
                <th style={{ padding: '10px 14px', textAlign: 'center' }}>Status</th>
                <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map(bill => (
                <tr key={bill.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 800, color: '#0f172a' }}>
                    {bill.bill_number}
                    {bill.status === 'draft' && <span style={{ marginLeft: '6px', fontSize: '10px', color: '#b45309', background: '#fef3c7', padding: '1px 6px', borderRadius: '8px' }}>DRAFT</span>}
                  </td>
                  <td style={{ padding: '10px 14px' }}>
                    <span style={{
                      fontSize: '10.5px',
                      fontWeight: 800,
                      padding: '2px 7px',
                      borderRadius: '4px',
                      background: bill.branch_id > 1 ? '#eff6ff' : '#f8fafc',
                      color: bill.branch_id > 1 ? '#1d4ed8' : '#475569',
                      border: `1px solid ${bill.branch_id > 1 ? '#bfdbfe' : '#e2e8f0'}`
                    }}>
                      🏢 {bill.branch_name || (bill.branch_id === 3 ? 'Manali Branch' : 'Main Store')}
                    </span>
                  </td>
                  {!opts.hideVendor && <td style={{ padding: '10px 14px', color: '#334155' }}>{bill.vendor_name || '—'}</td>}
                  <td style={{ padding: '10px 14px', color: '#475569' }}>{shortDate(bill.purchase_date)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'center' }}>{bill.item_count || 0}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 800 }}>₹{money(bill.grand_total)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', color: '#15803d' }}>₹{money(bill.amount_paid)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', color: Number(bill.outstanding_amount) > 0 ? '#b91c1c' : '#64748b', fontWeight: 800 }}>₹{money(bill.outstanding_amount)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'center' }}><PaymentBadge status={bill.payment_status} /></td>
                  <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: '5px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <button type="button" onClick={() => openBillDetail(bill)} style={{ padding: '4px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>View</button>
                      <button type="button" onClick={() => openBarcodePrint(bill)} title="Print barcodes for items in this bill" style={{ padding: '4px 9px', borderRadius: '5px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>Barcode</button>
                      {bill.status === 'draft' && (
                        <button type="button" onClick={() => handleConfirmBill(bill)} style={{ padding: '4px 9px', borderRadius: '5px', border: '1px solid #86efac', background: '#f0fdf4', color: '#15803d', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>Confirm</button>
                      )}
                      <button type="button" onClick={() => openEditBill(bill)} style={{ padding: '4px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>Edit</button>
                      <button type="button" onClick={() => handleDeleteBill(bill)} style={{ padding: '4px 8px', borderRadius: '5px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>Del</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Screenshot-Style Card Table for Purchase Bills */}
        <div className="mobile-only-cards">
          <div className="mobile-record-list">
            {safeList.map(bill => {
              const payTone = bill.payment_status === 'Paid' ? 'teal' : bill.payment_status === 'Partially Paid' ? 'amber' : 'red';
              const payShort = bill.payment_status === 'Paid' ? 'P' : bill.payment_status === 'Partially Paid' ? '½' : 'U';
              const branchLabel = bill.branch_name || (bill.branch_id === 3 ? 'Manali' : 'Main');
              return (
                <div key={bill.id} className="mobile-record-card" onClick={() => openBillDetail(bill)}>
                  <div className="mobile-record-row">
                    <div className="mobile-record-cell">
                      <div className="mobile-record-label">Bill No.</div>
                      <div className="mobile-record-value" style={{ fontSize: '12.5px' }}>{bill.bill_number}</div>
                    </div>
                    <div className="mobile-record-cell">
                      <div className="mobile-record-label">{opts.hideVendor ? 'Status' : 'Vendor'}</div>
                      <div className="mobile-record-value mobile-record-value--muted" style={{ fontSize: '12px' }}>
                        {opts.hideVendor ? (bill.status === 'draft' ? 'Draft' : 'Confirmed') : (bill.vendor_name || '—')}
                      </div>
                    </div>
                    <div className="mobile-record-cell">
                      <div className="mobile-record-label">Branch</div>
                      <div className="mobile-record-value mobile-record-value--blue" style={{ fontSize: '12px' }}>{branchLabel}</div>
                    </div>
                    <div className="mobile-record-right">
                      <span className={`mobile-record-badge mobile-record-badge--${payTone}`} title={bill.payment_status || 'Unpaid'}>
                        {payShort}
                      </span>
                      <span className="mobile-record-chevron"><Icon name="chevronRight" size={16} /></span>
                    </div>
                  </div>

                  <div className="mobile-record-row mobile-record-row--4" style={{ marginTop: '10px' }}>
                    <div className="mobile-record-cell">
                      <div className="mobile-record-label">Date</div>
                      <div className="mobile-record-value mobile-record-value--muted" style={{ fontSize: '11.5px' }}>{shortDate(bill.purchase_date)}</div>
                    </div>
                    <div className="mobile-record-cell">
                      <div className="mobile-record-label">Items</div>
                      <div className="mobile-record-value" style={{ fontSize: '12px' }}>{bill.item_count || 0}</div>
                    </div>
                    <div className="mobile-record-cell">
                      <div className="mobile-record-label">Paid</div>
                      <div className="mobile-record-value mobile-record-value--green" style={{ fontSize: '12px' }}>₹{money(bill.amount_paid)}</div>
                    </div>
                    <div className="mobile-record-cell">
                      <div className="mobile-record-label">Due</div>
                      <div className={`mobile-record-value ${Number(bill.outstanding_amount) > 0 ? 'mobile-record-value--red' : 'mobile-record-value--muted'}`} style={{ fontSize: '12px' }}>
                        ₹{money(bill.outstanding_amount)}
                      </div>
                    </div>
                  </div>

                  <div className="mobile-record-divider" />

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }} onClick={(e) => e.stopPropagation()}>
                    <div>
                      <div className="mobile-record-label">Grand Total</div>
                      <div className="mobile-record-value" style={{ fontSize: '14px' }}>₹{money(bill.grand_total)}</div>
                    </div>
                    <div className="mobile-record-actions">
                      <button type="button" className="mobile-record-action-btn" onClick={() => openBillDetail(bill)}>View</button>
                      <button type="button" className="mobile-record-action-btn" style={{ color: '#1d4ed8', borderColor: '#bfdbfe', background: '#eff6ff' }} onClick={() => openBarcodePrint(bill)}>Barcode</button>
                      {bill.status === 'draft' && (
                        <button type="button" className="mobile-record-action-btn" style={{ color: '#15803d', borderColor: '#86efac', background: '#f0fdf4' }} onClick={() => handleConfirmBill(bill)}>Confirm</button>
                      )}
                      <button type="button" className="mobile-record-action-btn" onClick={() => openEditBill(bill)}>Edit</button>
                      <button type="button" className="mobile-record-action-btn" style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }} onClick={() => handleDeleteBill(bill)}>Del</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </>
    );
  };

  const renderVendorRow = (vendor) => {
    const isExpanded = expandedVendorId === vendor.id;
    const history = vendorHistory[vendor.id] || {};
    const historySummary = history.summary || {};
    const historyBills = Array.isArray(history.bills) ? history.bills : [];
    const historyPayments = Array.isArray(history.payments) ? history.payments : [];
    const outstandingBills = historyBills.filter(b => Number(b.outstanding_amount) > 0 && b.status !== 'cancelled');

    return (
      <React.Fragment key={vendor.id}>
        <tr
          style={{ borderBottom: '1px solid #f1f5f9', background: isExpanded ? '#f0fdf4' : '#ffffff', cursor: 'pointer' }}
          onClick={() => toggleVendor(vendor)}
        >
          <td style={{ padding: '14px 18px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '12px', color: '#065935', fontWeight: 900 }}>{isExpanded ? '▾' : '▸'}</span>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '13.5px' }}>{vendor.name}</span>
                  <span style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    background: !vendor.branch_id ? '#f3e8ff' : (vendor.branch_id > 1 ? '#eff6ff' : '#f8fafc'),
                    color: !vendor.branch_id ? '#6b21a8' : (vendor.branch_id > 1 ? '#1d4ed8' : '#475569'),
                    border: `1px solid ${!vendor.branch_id ? '#d8b4fe' : (vendor.branch_id > 1 ? '#bfdbfe' : '#e2e8f0')}`
                  }}>
                    {!vendor.branch_id
                      ? '🌐 All Branches'
                      : `🏢 ${vendor.branch_name || branches.find(b => Number(b.id) === Number(vendor.branch_id))?.name || 'Main Store'}`}
                  </span>
                </div>
                {vendor.company_name && <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>{vendor.company_name}</div>}
              </div>
            </div>
          </td>
          <td style={{ padding: '14px 18px' }}>
            <div style={{ color: '#0f172a', fontWeight: 600 }}>{vendor.contact_person || '—'}</div>
            <div style={{ fontSize: '12px', color: '#065935', fontWeight: 600 }}>{vendor.phone || ''}</div>
          </td>
          <td style={{ padding: '14px 18px' }}>
            <div style={{ fontFamily: 'monospace', fontWeight: 700, color: '#334155', fontSize: '12px' }}>{vendor.gstin || 'Unregistered'}</div>
            <div style={{ fontSize: '11px', color: '#64748b' }}>{vendor.payment_terms || 'Net 30'}</div>
          </td>
          <td style={{ padding: '14px 18px', color: '#334155' }}>
            {vendor.city ? `${vendor.city}${vendor.state ? `, ${vendor.state}` : ''}` : '—'}
          </td>
          <td style={{ padding: '14px 18px', textAlign: 'center', fontWeight: 700 }}>{vendor.products_count || 0}</td>
          <td style={{ padding: '14px 18px', textAlign: 'right', fontWeight: 800, color: '#0f172a' }}>₹{money(vendor.total_purchase_value)}</td>
          <td style={{ padding: '14px 18px', textAlign: 'right', fontWeight: 800, color: Number(vendor.total_outstanding) > 0 ? '#b91c1c' : '#15803d' }}>₹{money(vendor.total_outstanding)}</td>
          <td style={{ padding: '14px 18px', textAlign: 'center' }}>
            <span style={{ display: 'inline-block', padding: '3px 10px', borderRadius: '12px', fontSize: '11.5px', fontWeight: 700, background: vendor.is_active ? '#dcfce7' : '#fee2e2', color: vendor.is_active ? '#15803d' : '#b91c1c' }}>
              {vendor.is_active ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td style={{ padding: '14px 18px', textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <button type="button" onClick={() => openNewBill(vendor.id)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #86efac', background: '#f0fdf4', color: '#065935', cursor: 'pointer', fontSize: '12px', fontWeight: 800 }}>+ Bill</button>
              <button type="button" onClick={() => openEditModal(vendor)} aria-label={`Edit vendor ${vendor.name}`} title="Edit Vendor" style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', cursor: 'pointer', fontSize: '12px', fontWeight: 700 }}><Icon name="edit" size={14} /></button>
              <button type="button" onClick={() => handleDeleteVendor(vendor)} aria-label={`Delete vendor ${vendor.name}`} title="Delete Vendor" style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid #fee2e2', background: '#fef2f2', color: '#ef4444', cursor: 'pointer' }}><Icon name="trash" size={14} /></button>
            </div>
          </td>
        </tr>

        {isExpanded && (
          <tr>
            <td colSpan={9} style={{ padding: 0, background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
              <div style={{ padding: '14px 18px 18px' }}>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                  {[
                    { key: 'bills', label: `Purchase Bills (${historyBills.length})` },
                    { key: 'outstanding', label: `Outstanding (${outstandingBills.length})` },
                    { key: 'payments', label: `Payment History (${historyPayments.length})` }
                  ].map(t => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setExpandedVendorTab(t.key)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: expandedVendorTab === t.key ? '1px solid #065935' : '1px solid #cbd5e1',
                        background: expandedVendorTab === t.key ? '#065935' : '#ffffff',
                        color: expandedVendorTab === t.key ? '#ffffff' : '#334155',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer'
                      }}
                    >
                      {t.label}
                    </button>
                  ))}
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => openDatePaymentsModal(vendor)} title="View all payments made to this vendor organized date-wise with filters" style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}>📅 Payment History (Date-wise)</button>
                    <button type="button" onClick={() => openVendorPayModal(vendor.id, vendor.name)} disabled={outstandingBills.length === 0} title="Record one amount and auto-tally it across unpaid bills, oldest first [Shortcut: F4]" style={{ padding: '7px 12px', borderRadius: '6px', border: '1px solid #86efac', background: outstandingBills.length === 0 ? '#f8fafc' : '#f0fdf4', color: outstandingBills.length === 0 ? '#94a3b8' : '#065935', fontSize: '12.5px', fontWeight: 800, cursor: outstandingBills.length === 0 ? 'not-allowed' : 'pointer' }}>Record Payment / Auto-Tally</button>
                    <button type="button" onClick={() => openNewBill(vendor.id)} style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: '#065935', color: '#fff', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}>+ New Purchase Bill</button>
                  </div>
                </div>

                {loadingHistory && !historySummary.total_bills && (
                  <div style={{ padding: '18px', color: '#64748b', fontSize: '12.5px' }}>Loading vendor ledger...</div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700 }}>TOTAL PURCHASES</div>
                    <div style={{ fontSize: '16px', fontWeight: 900, color: '#0f172a' }}>₹{money(historySummary.total_purchase_value)}</div>
                  </div>
                  <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700 }}>TOTAL PAID</div>
                    <div style={{ fontSize: '16px', fontWeight: 900, color: '#15803d' }}>₹{money(historySummary.total_paid)}</div>
                  </div>
                  <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700 }}>OUTSTANDING</div>
                    <div style={{ fontSize: '16px', fontWeight: 900, color: Number(historySummary.total_outstanding) > 0 ? '#b91c1c' : '#15803d' }}>₹{money(historySummary.total_outstanding)}</div>
                  </div>
                  <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700 }}>BILLS</div>
                    <div style={{ fontSize: '16px', fontWeight: 900, color: '#0f172a' }}>{historySummary.total_bills || 0}</div>
                  </div>
                </div>

                {expandedVendorTab === 'bills' && (
                  <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden' }}>
                    {renderBillTable(historyBills, { hideVendor: true, empty: 'No purchase bills for this vendor yet.' })}
                  </div>
                )}

                {expandedVendorTab === 'outstanding' && (
                  <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden' }}>
                    {renderBillTable(outstandingBills, { hideVendor: true, empty: 'No outstanding payables for this vendor.' })}
                  </div>
                )}

                {expandedVendorTab === 'payments' && (
                  <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden' }}>
                    {historyPayments.length === 0 ? (
                      <div style={{ padding: '28px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>No payments recorded for this vendor yet.</div>
                    ) : (
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '11px', textAlign: 'left', textTransform: 'uppercase' }}>
                            <th style={{ padding: '10px 14px' }}>Date</th>
                            <th style={{ padding: '10px 14px' }}>Bill</th>
                            <th style={{ padding: '10px 14px' }}>Method</th>
                            <th style={{ padding: '10px 14px' }}>Notes</th>
                            <th style={{ padding: '10px 14px', textAlign: 'right' }}>Amount</th>
                            <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {historyPayments.map(payment => (
                            <tr key={payment.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '10px 14px' }}>{shortDate(payment.payment_date)}</td>
                              <td style={{ padding: '10px 14px', fontWeight: 700 }}>{payment.bill_number}</td>
                              <td style={{ padding: '10px 14px' }}>{payment.payment_method || 'Cash'}</td>
                              <td style={{ padding: '10px 14px', color: '#64748b' }}>{payment.notes || '—'}</td>
                              <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 800, color: '#15803d' }}>₹{money(payment.amount)}</td>
                              <td style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <button type="button" onClick={() => openEditPayment({ ...payment, vendor_id: vendor.id })} style={{ padding: '5px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', cursor: 'pointer', fontSize: '11.5px', fontWeight: 700, marginRight: '6px' }}>Edit</button>
                                <button type="button" onClick={() => handleDeletePayment({ ...payment, vendor_id: vendor.id })} style={{ padding: '5px 9px', borderRadius: '5px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', cursor: 'pointer', fontSize: '11.5px', fontWeight: 700 }}>Delete</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>
            </td>
          </tr>
        )}
      </React.Fragment>
    );
  };

  // Accessibility: keyboard shortcuts across the Vendor & Supplier workspace
  useEffect(() => {
    const isEditableTarget = (target) => {
      if (!target) return false;
      const tag = String(target.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable === true;
    };

    const focusVendorSearch = () => {
      setMainTab('vendors');
      setTimeout(() => {
        vendorSearchRef.current?.focus();
        vendorSearchRef.current?.select();
      }, 40);
    };

    const handleKeyDown = (e) => {
      const editable = isEditableTarget(e.target);

      if (e.key === 'F2') {
        e.preventDefault();
        if (!isBillModalOpen && !isModalOpen) openNewBill('');
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        if (!isModalOpen && !isBillModalOpen) openAddModal();
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        if (expandedVendorId) {
          const payable = getVendorPayableBills(expandedVendorId);
          if (payable.length > 0) {
            const vendor = safeVendors.find(v => String(v.id) === String(expandedVendorId));
            openVendorPayModal(expandedVendorId, vendor?.name || '');
            return;
          }
        }
        setMainTab('outstanding');
        showToast('Pick a vendor with outstanding bills, then press F4 to record a payment.');
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        refreshAll();
        showToast('Vendor data refreshed.');
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        focusVendorSearch();
        return;
      }
      if (e.key === 'Escape') {
        if (isModalOpen) { setIsModalOpen(false); return; }
        if (isBillModalOpen) { setIsBillModalOpen(false); return; }
        if (selectedBill) { setSelectedBill(null); return; }
        if (barcodePrintBill) { setBarcodePrintBill(null); return; }
        if (editingPayment) { setEditingPayment(null); return; }
        if (vendorPayModal) {
          setVendorPayModal(null);
          setVendorPayAllocations({});
          return;
        }
        if (expandedVendorId) { setExpandedVendorId(null); }
        return;
      }

      if (editable || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '1') { e.preventDefault(); setMainTab('vendors'); }
      else if (e.key === '2') { e.preventDefault(); setMainTab('purchase-bills'); }
      else if (e.key === '3') { e.preventDefault(); setMainTab('outstanding'); }
      else if (e.key === '/' || e.key === '?') { e.preventDefault(); focusVendorSearch(); }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, isBillModalOpen, selectedBill, barcodePrintBill, editingPayment, vendorPayModal, expandedVendorId, mainTab, selectedBranchId, safeVendors, vendorHistory]);

  return (
    <div className="admin-layout">
      <Sidebar />
      <div className="admin-main">
        <Topbar />
        <main className="admin-content vendors-a11y">
          <style>{`
            .vendors-a11y { font-size: 15px; }
            .vendors-a11y table { font-size: 14.5px !important; }
            .vendors-a11y table thead tr { font-size: 12.5px !important; letter-spacing: 0.03em; }
            .vendors-a11y table td div { font-size: 14px !important; }
            .vendors-a11y table td span { font-size: 13px !important; }
            .vendors-a11y input,
            .vendors-a11y select,
            .vendors-a11y textarea { font-size: 14.5px !important; }
            .vendors-a11y button { font-size: 14px !important; }
            .vendors-a11y label { font-size: 13px !important; }
            .vendors-a11y :focus-visible { outline: 2px solid #065935; outline-offset: 2px; }
            .vendors-a11y .shortcut-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 6px; background: #fff; border: 1px solid #cbd5e1; color: #334155; font-size: 12.5px !important; font-weight: 700; white-space: nowrap; }
            .vendors-a11y .shortcut-chip kbd { background: #0f172a; color: #fff; border-radius: 4px; padding: 1px 6px; font-size: 11px; font-weight: 900; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
          `}</style>

          {toastMessage && (
            <div style={{ position: 'fixed', top: '20px', right: '20px', zIndex: 99999, padding: '12px 20px', borderRadius: '8px', backgroundColor: toastMessage.type === 'error' ? '#ef4444' : '#065935', color: '#fff', fontSize: '13px', fontWeight: 600, boxShadow: '0 8px 24px rgba(0,0,0,0.18)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>{toastMessage.type === 'error' ? '!' : '✓'}</span>
              <span>{toastMessage.text}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h1 className="admin-page-title" style={{ margin: 0, fontSize: '28px', fontWeight: 800, color: '#0f172a' }}>Vendor Management &amp; Purchases</h1>
              <p className="admin-desktop-only" style={{ margin: '5px 0 0', color: '#64748b', fontSize: '15px' }}>Manage suppliers, purchase bills, payments and outstanding payables.</p>
            </div>
            <div className="vendor-header-actions" style={{ display: 'flex', gap: '8px' }}>
              <button type="button" onClick={() => openNewBill('')} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#b45309', color: '#fff', padding: '11px 18px', borderRadius: '8px', fontWeight: 800, fontSize: '14px', cursor: 'pointer', border: 'none' }} title="Create new vendor purchase bill [Shortcut: F2]">
                + New Purchase Bill<span className="admin-desktop-only"> [F2]</span>
              </button>
              <button type="button" onClick={openAddModal} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: '#065935', color: '#fff', padding: '11px 18px', borderRadius: '8px', fontWeight: 800, fontSize: '14px', cursor: 'pointer', border: 'none' }} title="Add a new vendor / supplier [Shortcut: F3]">
                <Icon name="plus" size={16} />
                <span>Add Vendor<span className="admin-desktop-only"> [F3]</span></span>
              </button>
            </div>
          </div>

          <div className="shortcut-bar-desktop" role="note" aria-label="Keyboard shortcuts" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '16px', padding: '9px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Shortcuts</span>
            {[
              ['F2', 'New Bill'],
              ['F3', 'Add Vendor'],
              ['F4', 'Record Payment'],
              ['F5', 'Refresh'],
              ['F6', 'Search'],
              ['1', 'Vendors'],
              ['2', 'Bills'],
              ['3', 'Outstanding'],
              ['Esc', 'Close']
            ].map(([key, label]) => (
              <span key={`${key}-${label}`} className="shortcut-chip"><kbd>{key}</kbd><span>{label}</span></span>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
            <div className="mobile-scroll-tabs" style={{ gap: '8px' }}>
              {[
                { key: 'vendors', label: `Vendors (${safeVendors.length})` },
                { key: 'purchase-bills', label: `Purchase Bills (${safeBills.length})` },
                { key: 'outstanding', label: `Outstanding (${safeOutstandingBills.length})` }
              ].map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setMainTab(tab.key)}
                  style={{
                    padding: '9px 14px',
                    borderRadius: '8px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    border: mainTab === tab.key ? '1px solid #065935' : '1px solid #cbd5e1',
                    background: mainTab === tab.key ? '#065935' : '#ffffff',
                    color: mainTab === tab.key ? '#ffffff' : '#334155',
                    fontWeight: 800,
                    fontSize: '13px',
                    cursor: 'pointer'
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Branch Selector Filter */}
            {isSuperAdmin ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#475569' }}>Filter Branch:</span>
                <select
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1.5px solid #0ea5e9',
                    fontSize: '13px',
                    fontWeight: 800,
                    background: '#fff',
                    color: '#0369a1',
                    cursor: 'pointer'
                  }}
                >
                  <option value="all">🏢 All Branches</option>
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#e0f2fe', color: '#0369a1', padding: '6px 14px', borderRadius: '8px', fontWeight: 800, fontSize: '12.5px', border: '1px solid #bae6fd' }}>
                <span>🏢</span>
                <span>{branches.find(b => String(b.id) === String(selectedBranchId))?.name || 'Regional Branch'}</span>
              </div>
            )}
          </div>

          <div className="vendor-stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginBottom: '20px' }}>
            <StatCard label="Total Vendors" value={stats.total} hint={`${stats.active} active partners`} />
            <StatCard label="Linked Products" value={stats.totalProducts} hint="Catalog items from suppliers" color="#065935" />
            <StatCard label="Total Purchases" value={`₹${money(stats.totalPurchase)}`} hint="Confirmed and draft bills" color="#0284c7" />
            <StatCard label="Outstanding Payables" value={`₹${money(stats.totalOutstanding)}`} hint="Pending vendor payments" color={stats.totalOutstanding > 0 ? '#b91c1c' : '#15803d'} />
          </div>

          {mainTab === 'vendors' && (
            <>
              <div className="admin-card" style={{ padding: '14px 18px', background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '16px', display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: '1 1 320px' }}>
                  <div style={{ position: 'relative', width: '100%', maxWidth: '420px' }}>
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}><Icon name="search" size={16} /></span>
                    <input ref={vendorSearchRef} type="text" aria-label="Search vendors" placeholder="Search vendor, company, GSTIN, phone... [F6]" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} style={{ width: '100%', padding: '10px 12px 10px 38px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14.5px', outline: 'none' }} />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>Status:</label>
                  <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff', cursor: 'pointer' }}>
                    <option value="all">All Vendors ({safeVendors.length})</option>
                    <option value="active">Active Only ({safeVendors.filter(v => v.is_active).length})</option>
                    <option value="inactive">Inactive ({safeVendors.filter(v => !v.is_active).length})</option>
                  </select>
                </div>
              </div>

              <div className="admin-card" style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                {loading ? (
                  <div style={{ padding: '60px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>Loading vendor directory...</div>
                ) : filteredVendors.length === 0 ? (
                  <div style={{ padding: '60px', textAlign: 'center' }}>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>No vendors found</h3>
                    <p style={{ margin: '6px 0 16px', fontSize: '13px', color: '#64748b' }}>{searchQuery ? 'Try adjusting your search query or filter.' : 'Add your first supplier to start recording purchase bills.'}</p>
                    <button type="button" onClick={openAddModal} style={{ padding: '8px 16px', borderRadius: '8px', background: '#065935', color: '#fff', border: 'none', fontWeight: 700, fontSize: '12.5px', cursor: 'pointer' }}>+ Add Vendor</button>
                  </div>
                ) : (
                  <>
                    <div className="desktop-only-table" style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontWeight: 700, fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            <th style={{ padding: '14px 18px' }}>Vendor &amp; Company</th>
                            <th style={{ padding: '14px 18px' }}>Contact</th>
                            <th style={{ padding: '14px 18px' }}>GSTIN &amp; Terms</th>
                            <th style={{ padding: '14px 18px' }}>Location</th>
                            <th style={{ padding: '14px 18px', textAlign: 'center' }}>Products</th>
                            <th style={{ padding: '14px 18px', textAlign: 'right' }}>Purchases</th>
                            <th style={{ padding: '14px 18px', textAlign: 'right' }}>Outstanding</th>
                            <th style={{ padding: '14px 18px', textAlign: 'center' }}>Status</th>
                            <th style={{ padding: '14px 18px', textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>{paginatedVendors.map(renderVendorRow)}</tbody>
                      </table>
                    </div>

                    {/* Mobile Screenshot-Style Card Table + Expandable Accordion for Vendors */}
                    <div className="mobile-only-cards">
                      <div className="mobile-record-list">
                        {paginatedVendors.map(vendor => {
                          const isExpanded = expandedVendorId === vendor.id;
                          const history = vendorHistory[vendor.id] || {};
                          const historySummary = history.summary || {};
                          const historyBills = Array.isArray(history.bills) ? history.bills : [];
                          const historyPayments = Array.isArray(history.payments) ? history.payments : [];
                          const outstandingBills = historyBills.filter(b => Number(b.outstanding_amount) > 0 && b.status !== 'cancelled');
                          const branchLabel = !vendor.branch_id
                            ? 'All'
                            : (vendor.branch_name || branches.find(b => Number(b.id) === Number(vendor.branch_id))?.name || 'Main');
                          return (
                            <div
                              key={vendor.id}
                              className="mobile-record-card"
                              style={{
                                background: isExpanded ? '#f0fdf4' : '#ffffff',
                                borderLeft: isExpanded ? '3px solid #065935' : '3px solid transparent',
                                cursor: 'pointer'
                              }}
                              onClick={() => toggleVendor(vendor)}
                            >
                              <div className="mobile-record-row">
                                <div className="mobile-record-cell">
                                  <div className="mobile-record-label">Vendor</div>
                                  <div className="mobile-record-value" style={{ fontSize: '13px' }}>{vendor.name}</div>
                                </div>
                                <div className="mobile-record-cell">
                                  <div className="mobile-record-label">Branch</div>
                                  <div className="mobile-record-value mobile-record-value--blue" style={{ fontSize: '12px' }}>{branchLabel}</div>
                                </div>
                                <div className="mobile-record-cell">
                                  <div className="mobile-record-label">Products</div>
                                  <div className="mobile-record-value" style={{ fontSize: '12.5px' }}>{vendor.products_count || 0}</div>
                                </div>
                                <div className="mobile-record-right">
                                  <span className={`mobile-record-badge mobile-record-badge--${vendor.is_active ? 'teal' : 'red'}`} title={vendor.is_active ? 'Active' : 'Inactive'}>
                                    {vendor.is_active ? 'A' : 'I'}
                                  </span>
                                  <span className="mobile-record-chevron" style={{ color: isExpanded ? '#065935' : '#64748b' }}>
                                    <Icon name={isExpanded ? 'chevronDown' : 'chevronRight'} size={17} />
                                  </span>
                                </div>
                              </div>

                              <div className="mobile-record-row mobile-record-row--3" style={{ marginTop: '10px' }}>
                                <div className="mobile-record-cell">
                                  <div className="mobile-record-label">Phone</div>
                                  <div className="mobile-record-value mobile-record-value--green" style={{ fontSize: '12px' }}>{vendor.phone || '—'}</div>
                                </div>
                                <div className="mobile-record-cell">
                                  <div className="mobile-record-label">Terms</div>
                                  <div className="mobile-record-value mobile-record-value--muted" style={{ fontSize: '12px' }}>{vendor.payment_terms || 'Net 30'}</div>
                                </div>
                                <div className="mobile-record-cell">
                                  <div className="mobile-record-label">City</div>
                                  <div className="mobile-record-value mobile-record-value--muted" style={{ fontSize: '12px' }}>{vendor.city || '—'}</div>
                                </div>
                              </div>

                              <div className="mobile-record-divider" />

                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }} onClick={(e) => e.stopPropagation()}>
                                <div style={{ display: 'flex', gap: '14px' }}>
                                  <div>
                                    <div className="mobile-record-label">Purchases</div>
                                    <div className="mobile-record-value" style={{ fontSize: '12.5px' }}>₹{money(vendor.total_purchase_value)}</div>
                                  </div>
                                  <div>
                                    <div className="mobile-record-label">Due</div>
                                    <div className={`mobile-record-value ${Number(vendor.total_outstanding) > 0 ? 'mobile-record-value--red' : 'mobile-record-value--green'}`} style={{ fontSize: '12.5px' }}>
                                      ₹{money(vendor.total_outstanding)}
                                    </div>
                                  </div>
                                </div>
                                <div className="mobile-record-actions">
                                  <button type="button" className="mobile-record-action-btn" style={{ color: '#065935', borderColor: '#86efac', background: '#ffffff' }} onClick={() => toggleVendor(vendor)}>
                                    {isExpanded ? 'Hide Ledger' : 'Ledger'}
                                  </button>
                                  <button type="button" className="mobile-record-action-btn" style={{ color: '#065935', borderColor: '#86efac', background: '#f0fdf4' }} onClick={() => openNewBill(vendor.id)}>+ Bill</button>
                                  <button type="button" className="mobile-record-action-btn" onClick={() => openEditModal(vendor)} aria-label="Edit vendor">
                                    <Icon name="edit" size={13} />
                                  </button>
                                  <button type="button" className="mobile-record-action-btn" style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }} onClick={() => handleDeleteVendor(vendor)} aria-label="Delete vendor">
                                    <Icon name="trash" size={13} />
                                  </button>
                                </div>
                              </div>

                              {/* EXPANDED MOBILE ACCORDION PANEL */}
                              {isExpanded && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  style={{
                                    marginTop: '12px',
                                    padding: '12px',
                                    background: '#f8fafc',
                                    borderRadius: '10px',
                                    border: '1px solid #cbd5e1',
                                    cursor: 'default'
                                  }}
                                >
                                  {loadingHistory && !historySummary.total_bills ? (
                                    <div style={{ padding: '14px', textAlign: 'center', color: '#64748b', fontSize: '12.5px' }}>
                                      Loading vendor ledger...
                                    </div>
                                  ) : (
                                    <>
                                      {/* Summary KPIs (2x2 Grid) */}
                                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', marginBottom: '10px' }}>
                                        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px' }}>
                                          <div className="mobile-record-label">Purchases</div>
                                          <div style={{ fontSize: '14px', fontWeight: 900, color: '#0f172a' }}>₹{money(historySummary.total_purchase_value)}</div>
                                        </div>
                                        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px' }}>
                                          <div className="mobile-record-label">Total Paid</div>
                                          <div style={{ fontSize: '14px', fontWeight: 900, color: '#15803d' }}>₹{money(historySummary.total_paid)}</div>
                                        </div>
                                        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px' }}>
                                          <div className="mobile-record-label">Outstanding</div>
                                          <div style={{ fontSize: '14px', fontWeight: 900, color: Number(historySummary.total_outstanding) > 0 ? '#b91c1c' : '#15803d' }}>₹{money(historySummary.total_outstanding)}</div>
                                        </div>
                                        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px' }}>
                                          <div className="mobile-record-label">Total Bills</div>
                                          <div style={{ fontSize: '14px', fontWeight: 900, color: '#0f172a' }}>{historySummary.total_bills || 0}</div>
                                        </div>
                                      </div>

                                      {/* Quick Accordion Action Buttons */}
                                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px', marginBottom: '10px' }}>
                                        <button type="button" onClick={() => openDatePaymentsModal(vendor)} style={{ padding: '7px 8px', borderRadius: '7px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}>
                                          Date-wise Payments
                                        </button>
                                        <button type="button" onClick={() => openVendorPayModal(vendor.id, vendor.name)} disabled={outstandingBills.length === 0} style={{ padding: '7px 8px', borderRadius: '7px', border: '1px solid #86efac', background: outstandingBills.length === 0 ? '#f1f5f9' : '#f0fdf4', color: outstandingBills.length === 0 ? '#94a3b8' : '#065935', fontSize: '11.5px', fontWeight: 800, cursor: outstandingBills.length === 0 ? 'not-allowed' : 'pointer' }}>
                                          Pay / Auto-Tally
                                        </button>
                                      </div>

                                      {/* Accordion Sub-Tabs */}
                                      <div className="mobile-scroll-tabs" style={{ gap: '6px', marginBottom: '10px' }}>
                                        {[
                                          { key: 'bills', label: `Bills (${historyBills.length})` },
                                          { key: 'outstanding', label: `Due (${outstandingBills.length})` },
                                          { key: 'payments', label: `Payments (${historyPayments.length})` }
                                        ].map(t => (
                                          <button
                                            key={t.key}
                                            type="button"
                                            onClick={() => setExpandedVendorTab(t.key)}
                                            style={{
                                              padding: '6px 12px',
                                              borderRadius: '999px',
                                              whiteSpace: 'nowrap',
                                              flexShrink: 0,
                                              border: expandedVendorTab === t.key ? '1px solid #065935' : '1px solid #cbd5e1',
                                              background: expandedVendorTab === t.key ? '#065935' : '#ffffff',
                                              color: expandedVendorTab === t.key ? '#ffffff' : '#334155',
                                              fontSize: '11.5px',
                                              fontWeight: 800,
                                              cursor: 'pointer'
                                            }}
                                          >
                                            {t.label}
                                          </button>
                                        ))}
                                      </div>

                                      {/* Accordion Tab Content */}
                                      {expandedVendorTab === 'bills' && (
                                        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden' }}>
                                          {renderBillTable(historyBills, { hideVendor: true, empty: 'No purchase bills for this vendor yet.' })}
                                        </div>
                                      )}

                                      {expandedVendorTab === 'outstanding' && (
                                        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden' }}>
                                          {renderBillTable(outstandingBills, { hideVendor: true, empty: 'No outstanding payables for this vendor.' })}
                                        </div>
                                      )}

                                      {expandedVendorTab === 'payments' && (
                                        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden' }}>
                                          {historyPayments.length === 0 ? (
                                            <div style={{ padding: '20px', textAlign: 'center', color: '#64748b', fontSize: '12.5px' }}>
                                              No payments recorded for this vendor yet.
                                            </div>
                                          ) : (
                                            <div className="mobile-record-list">
                                              {historyPayments.map(payment => (
                                                <div key={payment.id} className="mobile-record-card" style={{ padding: '10px 12px', borderBottom: '4px solid #f1f5f9' }}>
                                                  <div className="mobile-record-row mobile-record-row--3">
                                                    <div className="mobile-record-cell">
                                                      <div className="mobile-record-label">Date</div>
                                                      <div className="mobile-record-value" style={{ fontSize: '12px' }}>{shortDate(payment.payment_date)}</div>
                                                    </div>
                                                    <div className="mobile-record-cell">
                                                      <div className="mobile-record-label">Bill</div>
                                                      <div className="mobile-record-value mobile-record-value--blue" style={{ fontSize: '12px' }}>{payment.bill_number}</div>
                                                    </div>
                                                    <div className="mobile-record-cell" style={{ textAlign: 'right' }}>
                                                      <div className="mobile-record-label">Amount</div>
                                                      <div className="mobile-record-value mobile-record-value--green" style={{ fontSize: '12.5px' }}>₹{money(payment.amount)}</div>
                                                    </div>
                                                  </div>
                                                  <div className="mobile-record-divider" style={{ margin: '8px 0' }} />
                                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                                                    <div style={{ fontSize: '11.5px', color: '#475569', minWidth: 0 }}>
                                                      <strong>{payment.payment_method || 'Cash'}</strong>
                                                      {payment.notes ? ` · ${payment.notes}` : ''}
                                                    </div>
                                                    <div className="mobile-record-actions" style={{ flexShrink: 0 }}>
                                                      <button type="button" className="mobile-record-action-btn" onClick={() => openEditPayment({ ...payment, vendor_id: vendor.id })}>Edit</button>
                                                      <button type="button" className="mobile-record-action-btn" style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }} onClick={() => handleDeletePayment({ ...payment, vendor_id: vendor.id })}>Del</button>
                                                    </div>
                                                  </div>
                                                </div>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
                {!loading && filteredVendors.length > 0 && (
                  <PaginationBar
                    page={vendorsPagination.page}
                    totalItems={vendorsPagination.totalItems}
                    pageSize={vendorsPagination.pageSize}
                    onPageChange={vendorsPagination.setPage}
                    onPageSizeChange={vendorsPagination.setPageSize}
                    itemLabel="vendors"
                  />
                )}
              </div>
            </>
          )}

          {mainTab === 'purchase-bills' && (
            <>
              <div className="admin-card" style={{ padding: '14px 18px', background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '16px', display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'end' }}>
                <div style={{ flex: '0 1 190px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>BILL NO.</label>
                  <input type="text" placeholder="e.g. PB-0001" value={billFilters.bill_number} onChange={(e) => setBillFilters(prev => ({ ...prev, bill_number: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); loadPurchaseBills(); } }} style={{ width: '100%', padding: '8px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '12.5px', fontFamily: 'monospace' }} />
                </div>
                <div style={{ flex: '1 1 200px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>SEARCH</label>
                  <input type="text" placeholder="Vendor, product or notes..." value={billFilters.search} onChange={(e) => setBillFilters(prev => ({ ...prev, search: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); loadPurchaseBills(); } }} style={{ width: '100%', padding: '8px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '12.5px' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>VENDOR</label>
                  <select value={billFilters.vendor_id} onChange={(e) => setBillFilters(prev => ({ ...prev, vendor_id: e.target.value }))} style={{ padding: '8px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '12.5px', background: '#fff', minWidth: '170px' }}>
                    <option value="all">All Vendors</option>
                    {vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>BILL STATUS</label>
                  <select value={billFilters.status} onChange={(e) => setBillFilters(prev => ({ ...prev, status: e.target.value }))} style={{ padding: '8px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '12.5px', background: '#fff' }}>
                    <option value="all">All</option>
                    <option value="draft">Draft</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>PAYMENT</label>
                  <select value={billFilters.payment_status} onChange={(e) => setBillFilters(prev => ({ ...prev, payment_status: e.target.value }))} style={{ padding: '8px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '12.5px', background: '#fff' }}>
                    <option value="all">All</option>
                    <option value="Unpaid">Unpaid</option>
                    <option value="Partially Paid">Partially Paid</option>
                    <option value="Paid">Paid</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>FROM</label>
                  <input type="date" value={billFilters.from_date} onChange={(e) => setBillFilters(prev => ({ ...prev, from_date: e.target.value }))} style={{ padding: '8px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '12.5px' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>TO</label>
                  <input type="date" value={billFilters.to_date} onChange={(e) => setBillFilters(prev => ({ ...prev, to_date: e.target.value }))} style={{ padding: '8px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '12.5px' }} />
                </div>
                <button type="button" onClick={() => loadPurchaseBills()} style={{ padding: '8px 16px', borderRadius: '7px', border: 'none', background: '#065935', color: '#fff', fontWeight: 800, fontSize: '12.5px', cursor: 'pointer' }}>APPLY FILTERS</button>
                <button type="button" onClick={resetBillFilters} style={{ padding: '8px 14px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontWeight: 800, fontSize: '12.5px', cursor: 'pointer' }}>RESET</button>
              </div>

              <div className="vendor-stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                <StatCard label="Bills" value={billSummary.total_bills || 0} />
                <StatCard label="Purchase Value" value={`₹${money(billSummary.total_purchase_value)}`} />
                <StatCard label="Paid" value={`₹${money(billSummary.total_paid)}`} color="#15803d" />
                <StatCard label="Outstanding" value={`₹${money(billSummary.total_outstanding)}`} color="#b91c1c" />
              </div>

              <div className="admin-card" style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                {loadingBills ? (
                  <div style={{ padding: '40px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>Loading purchase bills...</div>
                ) : (
                  <>
                    {renderBillTable(paginatedPurchaseBills)}
                    {safeBills.length > 0 && (
                      <PaginationBar
                        page={purchaseBillsPagination.page}
                        totalItems={purchaseBillsPagination.totalItems}
                        pageSize={purchaseBillsPagination.pageSize}
                        onPageChange={purchaseBillsPagination.setPage}
                        onPageSizeChange={purchaseBillsPagination.setPageSize}
                        itemLabel="bills"
                      />
                    )}
                  </>
                )}
              </div>
            </>
          )}

          {mainTab === 'outstanding' && (
            <>
              <div className="vendor-stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                <StatCard label="Outstanding Bills" value={safeOutstandingSummary.bill_count || 0} />
                <StatCard label="Bill Value" value={`₹${money(safeOutstandingSummary.total_bill_amount)}`} />
                <StatCard label="Already Paid" value={`₹${money(safeOutstandingSummary.total_paid)}`} color="#15803d" />
                <StatCard label="Payable Now" value={`₹${money(safeOutstandingSummary.total_outstanding)}`} color="#b91c1c" />
              </div>

              <div className="admin-card" style={{ padding: '14px 18px', background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: '10px' }}>Outstanding by Vendor</div>
                {safeOutstandingVendors.length === 0 ? (
                  <div style={{ color: '#64748b', fontSize: '14px' }}>No outstanding vendor payables. Nice and clear.</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                    {safeOutstandingVendors.map(v => (
                      <div key={v.vendor_id} style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px' }}>
                        <button type="button" onClick={() => { setMainTab('vendors'); setExpandedVendorId(v.vendor_id); setExpandedVendorTab('outstanding'); if (!vendorHistory[v.vendor_id]) loadVendorHistory(v.vendor_id); }} style={{ textAlign: 'left', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer' }}>
                          <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '12.5px' }}>{v.vendor_name}</div>
                          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{v.bill_count} unpaid bill(s)</div>
                          <div style={{ fontSize: '16px', fontWeight: 900, color: '#b91c1c', marginTop: '4px' }}>₹{money(v.total_outstanding)}</div>
                        </button>
                        <button type="button" onClick={() => openVendorPayModal(v.vendor_id, v.vendor_name)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #86efac', background: '#f0fdf4', color: '#065935', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}>Record Payment / Auto-Tally</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="admin-card" style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                {loadingOutstanding ? (
                  <div style={{ padding: '40px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>Loading outstanding payables...</div>
                ) : (
                  <>
                    {renderBillTable(paginatedOutstandingBills, { empty: 'No outstanding payables right now.' })}
                    {safeOutstandingBills.length > 0 && (
                      <PaginationBar
                        page={outstandingBillsPagination.page}
                        totalItems={outstandingBillsPagination.totalItems}
                        pageSize={outstandingBillsPagination.pageSize}
                        onPageChange={outstandingBillsPagination.setPage}
                        onPageSizeChange={outstandingBillsPagination.setPageSize}
                        itemLabel="bills"
                      />
                    )}
                  </>
                )}
              </div>
            </>
          )}

          {/* ADD / EDIT VENDOR MODAL */}
          <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingVendor ? `Edit Vendor: ${editingVendor.name}` : 'Add New Vendor / Supplier'}>
            <form onSubmit={handleSubmitVendor} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {errorMsg && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#fee2e2', color: '#b91c1c', fontSize: '12.5px', fontWeight: 600 }}>{errorMsg}</div>}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Vendor / Brand Name *</label>
                  <input type="text" required placeholder="e.g. Madras Leather Works" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Registered Company Name</label>
                  <input type="text" placeholder="e.g. MLW Enterprises Pvt Ltd" value={formData.company_name} onChange={(e) => setFormData({ ...formData, company_name: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Contact Person</label>
                  <input type="text" placeholder="e.g. Ramesh Kumar" value={formData.contact_person} onChange={(e) => setFormData({ ...formData, contact_person: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Phone Number</label>
                  <input type="tel" placeholder="10-digit mobile" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Email Address</label>
                  <input type="email" placeholder="orders@vendor.com" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>GSTIN / Tax ID</label>
                  <input type="text" placeholder="15-character GST Number" value={formData.gstin} onChange={(e) => setFormData({ ...formData, gstin: e.target.value.toUpperCase() })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', fontFamily: 'monospace' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Payment Terms</label>
                  <select value={formData.payment_terms} onChange={(e) => setFormData({ ...formData, payment_terms: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}>
                    <option value="Immediate">Immediate / Advance</option>
                    <option value="Cash on Delivery">Cash on Delivery (COD)</option>
                    <option value="Net 7">Net 7 Days</option>
                    <option value="Net 15">Net 15 Days</option>
                    <option value="Net 30">Net 30 Days</option>
                    <option value="Net 60">Net 60 Days</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Billing Address</label>
                <textarea rows={2} placeholder="Street address, warehouse number..." value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', resize: 'vertical' }} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>City</label>
                  <input type="text" placeholder="e.g. Chennai" value={formData.city} onChange={(e) => setFormData({ ...formData, city: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>State</label>
                  <input type="text" placeholder="e.g. Tamil Nadu" value={formData.state} onChange={(e) => setFormData({ ...formData, state: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>PIN Code</label>
                  <input type="text" placeholder="e.g. 600001" value={formData.pincode} onChange={(e) => setFormData({ ...formData, pincode: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Assigned Branch *</label>
                {isSuperAdmin ? (
                  <select
                    value={formData.branch_id === null || formData.branch_id === '' ? 'all' : formData.branch_id}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData({ ...formData, branch_id: val === 'all' ? 'all' : Number(val) });
                    }}
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1.5px solid #0ea5e9', fontSize: '13px', background: '#fff', fontWeight: 700 }}
                  >
                    <option value="all">🌐 All Branches (Shared Across Main &amp; All Branches)</option>
                    {branches.map(b => (
                      <option key={b.id} value={b.id}>
                        🏢 {b.name} ({b.code})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div style={{ padding: '9px 12px', borderRadius: '8px', background: '#e0f2fe', color: '#0369a1', fontSize: '13px', fontWeight: 800 }}>
                    🏢 {branches.find(b => String(b.id) === String(userBranchId))?.name || 'Regional Branch'}
                  </div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Notes</label>
                <textarea rows={2} placeholder="Internal notes about this vendor..." value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', resize: 'vertical' }} />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input type="checkbox" id="vendor_is_active" checked={formData.is_active} onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })} style={{ width: '16px', height: '16px', accentColor: '#065935' }} />
                <label htmlFor="vendor_is_active" style={{ fontSize: '13px', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>Vendor is active for purchase bills and catalog assignments</label>
              </div>

              <div className="admin-sticky-form-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px', borderTop: '1px solid #e2e8f0', paddingTop: '16px' }}>
                <button type="button" onClick={() => setIsModalOpen(false)} style={{ padding: '9px 18px', borderRadius: '8px', background: '#f1f5f9', border: '1px solid #cbd5e1', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
                <button type="submit" disabled={saving} style={{ padding: '9px 24px', borderRadius: '8px', background: '#065935', color: '#fff', border: 'none', fontSize: '13px', fontWeight: 800, cursor: saving ? 'not-allowed' : 'pointer' }}>{saving ? 'Saving...' : (editingVendor ? 'Update Vendor' : 'Create Vendor')}</button>
              </div>
            </form>
          </Modal>

          {/* PURCHASE BILL CREATE / EDIT MODAL */}
          <Modal isOpen={isBillModalOpen} onClose={closeBillModal} title={editingBill ? `Edit Purchase Bill: ${editingBill.bill_number}` : 'New Purchase Bill'} maxWidth="95vw" maxHeight="95vh" height="95vh">
            <form onSubmit={handleSaveBill} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {billError && <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#fee2e2', color: '#b91c1c', fontSize: '12.5px', fontWeight: 700 }}>{billError}</div>}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>VENDOR *</label>
                  <select required value={billForm.vendor_id} onChange={(e) => setBillForm(prev => ({ ...prev, vendor_id: e.target.value }))} style={{ width: '100%', padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}>
                    <option value="">Select vendor...</option>
                    {vendors.map(v => <option key={v.id} value={v.id}>{v.name}{v.company_name ? ` (${v.company_name})` : ''}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>BRANCH *</label>
                  {isSuperAdmin ? (
                    <select
                      value={billForm.branch_id || 1}
                      onChange={(e) => handleBillBranchChange(e.target.value)}
                      style={{ width: '100%', padding: '9px 11px', borderRadius: '7px', border: '1.5px solid #0ea5e9', fontSize: '13px', background: '#fff', fontWeight: 700 }}
                    >
                      {branches.map(b => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div style={{ padding: '9px 11px', borderRadius: '7px', background: '#e0f2fe', color: '#0369a1', fontSize: '12.5px', fontWeight: 800 }}>
                      🏢 {branches.find(b => String(b.id) === String(userBranchId))?.name || 'Regional Branch'}
                    </div>
                  )}
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>BILL NUMBER</label>
                  <input type="text" value={billForm.bill_number} onChange={(e) => setBillForm(prev => ({ ...prev, bill_number: e.target.value }))} placeholder="Auto-generated" style={{ width: '100%', padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px', fontFamily: 'monospace' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>PURCHASE DATE</label>
                  <input type="date" value={billForm.purchase_date} onChange={(e) => setBillForm(prev => ({ ...prev, purchase_date: e.target.value }))} style={{ width: '100%', padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
              </div>

              <div style={{ border: '1px solid #fde68a', background: '#fffbeb', borderRadius: '8px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '16px' }}>📷</span>
                  <span style={{ fontSize: '11.5px', fontWeight: 900, color: '#92400e', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Scan Product Barcode / QR</span>
                  <span style={{ fontSize: '10.5px', color: '#a16207' }}>Scan or type the code, press Enter — added items update stock immediately</span>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    ref={scanInputRef}
                    id="vendor-bill-scan-input"
                    data-scan-capture="true"
                    type="text"
                    value={scanCode}
                    onChange={(e) => { setScanCode(e.target.value); if (scanResult) setScanResult(null); }}
                    onKeyDown={handleScanKeyDown}
                    placeholder="Scan or type barcode / QR code..."
                    style={{ flex: '1 1 280px', padding: '9px 11px', borderRadius: '7px', border: '1.5px solid #fbbf24', fontSize: '13px', fontFamily: 'monospace', background: '#fff' }}
                  />
                  <button type="button" onClick={() => performScan(scanCode)} disabled={scanLoading} style={{ padding: '9px 16px', borderRadius: '7px', border: 'none', background: '#b45309', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: scanLoading ? 'not-allowed' : 'pointer' }}>
                    {scanLoading ? 'Scanning...' : 'Scan / Find'}
                  </button>
                  {(scanCode || scanResult || pendingNewProduct) && (
                    <button type="button" onClick={resetScanState} style={{ padding: '9px 12px', borderRadius: '7px', border: '1px solid #fcd34d', background: '#fff', color: '#92400e', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>Clear</button>
                  )}
                </div>
                {scanError && (
                  <div style={{ padding: '7px 10px', borderRadius: '6px', background: '#fee2e2', color: '#b91c1c', fontSize: '11.5px', fontWeight: 700 }}>{scanError}</div>
                )}
                {scanResult && scanResult.found && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '7px', padding: '8px 10px' }}>
                    <div>
                      <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#14532d' }}>{scanResult.product_name}</div>
                      <div style={{ fontSize: '10.5px', color: '#475569', marginTop: '2px' }}>
                        {scanResult.barcode ? `Barcode: ${scanResult.barcode} • ` : ''}
                        {scanResult.variant && scanResult.variant.sku ? `SKU: ${scanResult.variant.sku} • ` : ''}
                        {scanResult.variant ? `${[scanResult.variant.color_name, scanResult.variant.size_name].filter(Boolean).join(' / ')} • ` : ''}
                        Current stock: {scanResult.branch_stock !== undefined && scanResult.branch_stock !== null ? scanResult.branch_stock : scanResult.stock}
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '2px' }}>
                        MRP: {scanResult.mrp !== null && scanResult.mrp !== undefined && Number(scanResult.mrp) > 0 ? `₹${money(scanResult.mrp)}` : '—'}
                        {' • '}Purchase: {scanResult.purchased_rate !== null && scanResult.purchased_rate !== undefined && String(scanResult.purchased_rate).trim() !== '' ? `₹${scanResult.purchased_rate}` : (scanResult.purchase_price !== null && scanResult.purchase_price !== undefined ? `₹${money(scanResult.purchase_price)}` : '—')}
                        {' • '}Selling: {scanResult.sale_price !== null && scanResult.sale_price !== undefined && Number(scanResult.sale_price) > 0 ? `₹${money(scanResult.sale_price)}` : (scanResult.price !== null && scanResult.price !== undefined ? `₹${money(scanResult.price)}` : '—')}
                        {' • '}GST: {Number(scanResult.gst_rate || 0)}% ({scanResult.gst_type || 'exclusive'})
                      </div>
                    </div>
                    <button type="button" onClick={addScannedResultToBill} style={{ padding: '8px 14px', borderRadius: '6px', border: 'none', background: '#065935', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>
                      Add to Bill (Enter)
                    </button>
                  </div>
                )}
                {pendingNewProduct && (
                  <div
                    style={{ border: '1px solid #fcd34d', background: '#fff', borderRadius: '7px', padding: '10px' }}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '11.5px', fontWeight: 900, color: '#92400e' }}>Product not found in catalog:</span>
                        <span style={{ fontFamily: 'monospace', fontSize: '11.5px', fontWeight: 800, color: '#b45309', background: '#fef3c7', borderRadius: '4px', padding: '2px 8px', border: '1px solid #fde68a' }}>{pendingNewProduct.scanned_code}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRedirectNewProduct(pendingNewProduct.name || '', pendingNewProduct.scanned_code)}
                        style={{
                          background: '#065935',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '5px 12px',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px'
                        }}
                        title="Open full Add Product page with barcode auto-detection and variants"
                      >
                        <span>➕ Add New Product for &quot;{pendingNewProduct.scanned_code}&quot;</span>
                      </button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: '8px', marginBottom: '8px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Product Name *</label>
                        <input type="text" value={pendingNewProduct.name} onChange={(e) => setPendingNewProduct(prev => ({ ...prev, name: e.target.value }))} placeholder="e.g. Leather Tote Bag" ref={newProductNameRef} style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Purchase Rate</label>
                        <input type="number" min="0" step="0.01" value={pendingNewProduct.purchase_rate} onChange={(e) => setPendingNewProduct(prev => ({ ...prev, purchase_rate: e.target.value }))} placeholder="0.00" style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>MRP (₹)</label>
                        <input type="number" min="0" step="0.01" value={pendingNewProduct.mrp} onChange={(e) => setPendingNewProduct(prev => ({ ...prev, mrp: e.target.value }))} placeholder="0.00" style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Selling Price</label>
                        <input type="number" min="0" step="0.01" value={pendingNewProduct.sale_price} onChange={(e) => setPendingNewProduct(prev => ({ ...prev, sale_price: e.target.value }))} placeholder="0.00" style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '0.9fr 0.8fr 1fr 0.7fr 0.8fr', gap: '8px', marginBottom: '8px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>GST Mode</label>
                        <select value={pendingNewProduct.gst_type} onChange={(e) => setPendingNewProduct(prev => ({ ...prev, gst_type: e.target.value }))} style={{ width: '100%', padding: '7px 7px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11.5px', background: '#fff' }}>
                          <option value="exclusive">Exclusive</option>
                          <option value="inclusive">Inclusive</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>GST %</label>
                        <select value={String(pendingNewProduct.gst_rate)} onChange={(e) => setPendingNewProduct(prev => ({ ...prev, gst_rate: e.target.value }))} style={{ width: '100%', padding: '7px 7px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11.5px', background: '#fff' }}>
                          <option value="0">0%</option>
                          <option value="3">3%</option>
                          <option value="5">5%</option>
                          <option value="12">12%</option>
                          <option value="18">18%</option>
                          <option value="28">28%</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>HSN Code</label>
                        <input type="text" value={pendingNewProduct.hsn_code} onChange={(e) => setPendingNewProduct(prev => ({ ...prev, hsn_code: e.target.value }))} placeholder="4202" style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', fontFamily: 'monospace' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Qty</label>
                        <input type="number" min="1" value={pendingNewProduct.quantity} onChange={(e) => setPendingNewProduct(prev => ({ ...prev, quantity: e.target.value }))} style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', textAlign: 'center', fontWeight: 800 }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Opening Stock</label>
                        <input type="number" min="0" value={pendingNewProduct.stock} onChange={(e) => setPendingNewProduct(prev => ({ ...prev, stock: e.target.value }))} style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', textAlign: 'center' }} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                      <button type="button" onClick={resetScanState} style={{ padding: '7px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}>Cancel</button>
                      <button type="button" onClick={handleCreateScannedProduct} disabled={savingScannedProduct} style={{ padding: '7px 14px', borderRadius: '6px', border: 'none', background: '#065935', color: '#fff', fontSize: '11.5px', fontWeight: 800, cursor: savingScannedProduct ? 'not-allowed' : 'pointer' }}>
                        {savingScannedProduct ? 'Adding...' : 'Add Product & Bill'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden' }}>
                <div style={{ padding: '9px 12px', background: '#0f172a', color: '#fff', fontSize: '11px', fontWeight: 800, letterSpacing: '0.04em', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>PRODUCT LINE ITEMS</span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button type="button" onClick={() => handleRedirectNewProduct('')} style={{ background: '#b45309', color: '#fff', border: 'none', borderRadius: '5px', padding: '4px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>
                      + NEW PRODUCT
                    </button>
                    <button type="button" onClick={addBillItem} style={{ background: '#065935', color: '#fff', border: 'none', borderRadius: '5px', padding: '4px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>
                      + ADD ITEM
                    </button>
                  </div>
                </div>
                <div style={{ padding: '8px', background: '#f8fafc' }}>
                  <datalist id="purchase-product-options">
                    {products.map(p => <option key={p.id} value={p.name} />)}
                  </datalist>
                  {billForm.items.map((item, index) => {
                    const variantSource = products.find(p => String(p.id) === String(item.product_id));
                    const variants = Array.isArray(variantSource?.variants) ? variantSource.variants : [];

                    // Stock calculation for this item ("how much we have")
                    let currentStock = (item.current_stock !== undefined && item.current_stock !== null) ? Number(item.current_stock) : 0;
                    if (item.variant_id) {
                      const vObj = variants.find(v => String(v.id) === String(item.variant_id));
                      if (vObj && vObj.stock_quantity !== undefined) {
                        currentStock = Number(vObj.stock_quantity) || 0;
                      } else if (item.variant_stock_quantity !== undefined && item.variant_stock_quantity !== null) {
                        currentStock = Number(item.variant_stock_quantity) || 0;
                      }
                    } else if (variantSource) {
                      currentStock = variants.length > 0
                        ? variants.reduce((sum, v) => sum + (Number(v.stock_quantity) || 0), 0)
                        : (Number(variantSource.stock) || 0);
                    } else if (item.product_stock !== undefined && item.product_stock !== null) {
                      currentStock = Number(item.product_stock) || 0;
                    }
                    const addQty = parseInt(item.quantity, 10) || 0;
                    const appliedQty = Math.min(addQty, Math.max(0, Number(item.stock_applied_qty) || 0));
                    const pendingAddQty = Math.max(0, addQty - appliedQty);
                    const newTotalStock = currentStock + pendingAddQty;
                    const itemCosting = computeBillItemCosting(item, variantSource);

                    return (
                      <div key={item.key} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '7px', padding: '10px 10px', marginBottom: '8px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '2.1fr 1.2fr 0.7fr 0.9fr 1.3fr 0.9fr 0.32fr', gap: '8px', alignItems: 'center' }}>
                          <div>
                            <div style={{ display: 'flex', gap: '4px' }}>
                              <input
                                list="purchase-product-options"
                                value={item.product_name}
                                onChange={(e) => handleItemProductName(index, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleDetectItemBarcode(index, e.currentTarget.value);
                                  }
                                }}
                                placeholder="Scan/type barcode or product name"
                                style={{
                                  width: '100%',
                                  padding: '7px 9px',
                                  borderRadius: '5px',
                                  border: item.product_id ? '1px solid #86efac' : '1px solid #cbd5e1',
                                  fontSize: '12px'
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handleDetectItemBarcode(index, item.product_name)}
                                disabled={detectingItemIndex === index || !item.product_name}
                                style={{
                                  padding: '0 8px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  background: '#f8fafc',
                                  color: '#334155',
                                  fontSize: '11px',
                                  cursor: detectingItemIndex === index ? 'not-allowed' : 'pointer'
                                }}
                                title="Auto-detect product by barcode or name"
                              >
                                {detectingItemIndex === index ? '⏳' : '🔍'}
                              </button>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', flexWrap: 'wrap' }}>
                              {item.product_id ? (
                                <span style={{ fontSize: '9.5px', color: '#15803d', fontWeight: 700 }}>✓ Linked</span>
                              ) : null}
                              {item.barcode && (
                                <span style={{ fontFamily: 'monospace', color: '#64748b', fontSize: '9.5px' }}>({item.barcode})</span>
                              )}
                              <span
                                style={{
                                  background: currentStock > 0 ? '#ecfdf5' : '#fef2f2',
                                  color: currentStock > 0 ? '#15803d' : '#b91c1c',
                                  border: currentStock > 0 ? '1px solid #bbf7d0' : '1px solid #fecaca',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  fontSize: '10.5px',
                                  fontWeight: 800
                                }}
                                title="Current available stock on hand"
                              >
                                📦 Stock: {currentStock} on hand
                              </span>
                              {item.model_name && variants.length === 0 && (
                                <span style={{ background: '#e0e7ff', color: '#3730a3', border: '1px solid #c7d2fe', padding: '1px 6px', borderRadius: '4px', fontSize: '10.5px', fontWeight: 800 }}>
                                  Model: {item.model_name}
                                </span>
                              )}
                            </div>
                            {!item.product_id && item.product_name && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '10px', color: '#b45309', fontWeight: 700 }}>Not in catalog:</span>
                                <button
                                  type="button"
                                  onClick={() => handleRedirectNewProduct(item.product_name, item.barcode || item.product_name)}
                                  style={{
                                    background: '#fef3c7',
                                    border: '1px solid #fde68a',
                                    color: '#92400e',
                                    borderRadius: '4px',
                                    padding: '1px 8px',
                                    fontSize: '10px',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px'
                                  }}
                                >
                                  <span>➕ Add New Product</span>
                                  <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>({item.barcode || item.product_name})</span>
                                </button>
                              </div>
                            )}
                          </div>
                          <div>
                            {variants.length > 0 || (item.new_variants || []).length > 0 ? (
                              <div style={{ padding: '7px 9px', borderRadius: '5px', border: '1px dashed #93c5fd', background: '#eff6ff', fontSize: '11px', color: '#1e3a8a', fontWeight: 700 }}>
                                {variants.length + (item.new_variants || []).length} variant{(variants.length + (item.new_variants || []).length) > 1 ? 's' : ''} · enter qty below
                              </div>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <input
                                  type="text"
                                  value={item.model_name || ''}
                                  onChange={(e) => updateBillItem(index, { model_name: e.target.value })}
                                  placeholder="Model Name (e.g. A 1262)"
                                  style={{
                                    width: '100%',
                                    padding: '5px 7px',
                                    borderRadius: '5px',
                                    border: '1.5px solid #6366f1',
                                    fontSize: '11.5px',
                                    fontWeight: 700,
                                    background: '#f5f3ff',
                                    color: '#312e81'
                                  }}
                                  title="Model / Variant Name (saves in original product)"
                                />
                                <input
                                  type="text"
                                  value={item.variant_info || ''}
                                  onChange={(e) => updateBillItem(index, { variant_info: e.target.value })}
                                  placeholder="Variant/size info"
                                  style={{ width: '100%', padding: '4px 7px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11px' }}
                                />
                              </div>
                            )}
                          </div>
                          <div>
                            {variants.length > 0 || (item.new_variants || []).length > 0 ? (
                              <div style={{ padding: '7px 6px', borderRadius: '5px', border: '1px solid #e2e8f0', background: '#f8fafc', fontSize: '12px', textAlign: 'center', fontWeight: 800, color: '#0f172a' }} title="Total quantity across all variants">
                                {lineVariantQtyTotal(item)}
                              </div>
                            ) : (
                              <input
                                type="number"
                                min="1"
                                value={item.quantity}
                                onChange={(e) => updateBillItem(index, { quantity: e.target.value })}
                                style={{ width: '100%', padding: '7px 6px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', textAlign: 'center', fontWeight: 800 }}
                                title={`Current stock is ${currentStock}. Adding ${addQty} will make new stock ${newTotalStock}.`}
                              />
                            )}
                          </div>
                          <input type="text" value={item.purchase_rate} onChange={(e) => updateBillItem(index, { purchase_rate: e.target.value })} placeholder="Rate" style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }} title="Purchased rate" />
                          <div>
                            <div style={{ display: 'flex', gap: '4px' }}>
                              <select
                                value={item.discount_type}
                                onChange={(e) => updateBillItem(index, { discount_type: e.target.value })}
                                style={{ width: '58px', padding: '7px 4px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11px', background: '#fff', fontWeight: 700 }}
                                title="Discount type"
                              >
                                <option value="flat">₹ Flat</option>
                                <option value="percent">% Off</option>
                              </select>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={item.discount_value}
                                onChange={(e) => updateBillItem(index, { discount_value: e.target.value })}
                                placeholder={item.discount_type === 'percent' ? '%' : 'Disc'}
                                style={{ width: '100%', minWidth: 0, padding: '7px 6px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', textAlign: 'right' }}
                                title="Discount value"
                              />
                            </div>
                            {itemCosting.discountAmount > 0 && (
                              <div style={{ fontSize: '9.5px', color: '#b91c1c', fontWeight: 700, marginTop: '2px', textAlign: 'right' }}>
                                −₹{money(itemCosting.discountAmount)}
                              </div>
                            )}
                          </div>
                          <div style={{ textAlign: 'right', fontWeight: 800, color: '#0f172a', fontSize: '12px' }}>
                            ₹{money(itemCosting.netAmount)}
                            {itemCosting.discountAmount > 0 && (
                              <div style={{ fontSize: '9.5px', color: '#94a3b8', fontWeight: 600, textDecoration: 'line-through' }}>₹{money(itemCosting.gross)}</div>
                            )}
                          </div>
                          <button type="button" onClick={() => removeBillItem(index)} style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '5px', padding: '5px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>X</button>
                        </div>

                        {/* Per-variant stock entry — each variant is updated separately */}
                        {(item.product_id || variants.length > 0 || (item.new_variants || []).length > 0) && (
                          <div style={{ marginTop: '8px', padding: '8px 10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px' }}>
                              <span style={{ fontSize: '11px', fontWeight: 900, color: '#0f172a' }}>Variant Stock Update (each variant separately)</span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{ fontSize: '10px', color: '#64748b' }}>Set received qty, purchase rate, MRP, selling price &amp; rate alias (arrival code) per variant</span>
                                <button type="button" onClick={() => addNewVariant(index)} style={{ background: '#eff6ff', border: '1px solid #93c5fd', color: '#1d4ed8', borderRadius: '5px', padding: '3px 8px', fontSize: '10px', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                                  + NEW VARIANT
                                </button>
                              </div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(430px, 1fr))', gap: '8px' }}>
                              {variants.map(v => {
                                const vId = String(v.id);
                                const qty = Number(item.variant_quantities?.[vId]) || 0;
                                const current = Number(v.stock_quantity) || 0;
                                const projected = current + qty;
                                const label = [v.model_name, v.color_name, v.size_name].filter(Boolean).join(' / ') || v.sku || `Variant ${v.id}`;
                                const vRate = item.variant_rates?.[vId] !== undefined ? item.variant_rates[vId] : (v.purchase_price ?? item.purchase_rate ?? '');
                                const vMrp = item.variant_mrps?.[vId] !== undefined ? item.variant_mrps[vId] : (v.mrp ?? item.mrp ?? '');
                                const vPrice = item.variant_prices?.[vId] !== undefined ? item.variant_prices[vId] : (v.price ?? v.sale_price ?? '');
                                const vModel = item.variant_model_names?.[vId] !== undefined ? item.variant_model_names[vId] : (v.model_name || '');
                                return (
                                  <div key={v.id} style={{ display: 'grid', gridTemplateColumns: '1.2fr 55px 75px 75px 75px', gap: '6px', alignItems: 'center', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '6px 8px' }}>
                                    <div style={{ overflow: 'hidden' }}>
                                      <div style={{ fontSize: '11px', fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={label}>
                                        {label}
                                      </div>
                                      <div style={{ fontSize: '9.5px', color: current > 0 ? '#15803d' : '#b91c1c', fontWeight: 800 }}>
                                        📦 Stock: {current} on hand{qty > 0 ? ` → ${projected}` : ''}
                                      </div>
                                      <div style={{ marginTop: '3px' }}>
                                        <input
                                          type="text"
                                          value={vModel}
                                          placeholder="Model Name"
                                          onChange={(e) => setVariantField(index, 'variant_model_names', vId, e.target.value)}
                                          style={{
                                            width: '100%',
                                            padding: '3px 6px',
                                            borderRadius: '4px',
                                            border: '1px solid #c7d2fe',
                                            fontSize: '10.5px',
                                            fontWeight: 700,
                                            color: '#312e81',
                                            background: '#f5f3ff'
                                          }}
                                          title="Model Name for this variant (saves in original product)"
                                        />
                                      </div>
                                      {v.barcode && <div style={{ fontSize: '9px', color: '#94a3b8', fontFamily: 'monospace' }}>{v.barcode}</div>}
                                    </div>
                                    <div>
                                      <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#64748b', marginBottom: '2px', textTransform: 'uppercase' }}>Qty</label>
                                      <input
                                        type="number"
                                        min="0"
                                        value={qty || ''}
                                        placeholder="0"
                                        onChange={(e) => setVariantQuantity(index, vId, e.target.value)}
                                        style={{ width: '100%', padding: '5px 4px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '12px', textAlign: 'center', fontWeight: 800 }}
                                        title={`Add stock for ${label}`}
                                      />
                                    </div>
                                    <div>
                                      <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#4338ca', marginBottom: '2px', textTransform: 'uppercase' }}>P. Rate (₹)</label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={vRate}
                                        placeholder={item.purchase_rate || '0.00'}
                                        onChange={(e) => setVariantField(index, 'variant_rates', vId, e.target.value)}
                                        style={{ width: '100%', padding: '5px 4px', borderRadius: '4px', border: '1px solid #c7d2fe', fontSize: '11.5px', textAlign: 'right', fontWeight: 700, color: '#3730a3' }}
                                        title={`Purchase Rate / Cost for ${label}`}
                                      />
                                    </div>
                                    <div>
                                      <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#64748b', marginBottom: '2px', textTransform: 'uppercase' }}>MRP (₹)</label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={vMrp}
                                        placeholder={item.mrp || '0.00'}
                                        onChange={(e) => setVariantField(index, 'variant_mrps', vId, e.target.value)}
                                        style={{ width: '100%', padding: '5px 4px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11.5px', textAlign: 'right', fontWeight: 700 }}
                                        title={`MRP for ${label} (printed on barcode)`}
                                      />
                                    </div>
                                    <div>
                                      <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#065935', marginBottom: '2px', textTransform: 'uppercase' }}>Selling (₹)</label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={vPrice}
                                        placeholder="0.00"
                                        onChange={(e) => setVariantField(index, 'variant_prices', vId, e.target.value)}
                                        style={{ width: '100%', padding: '5px 4px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11.5px', textAlign: 'right', fontWeight: 700, color: '#065935' }}
                                        title={`Selling price for ${label}`}
                                      />
                                    </div>
                                    <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                      <label style={{ fontSize: '9px', fontWeight: 800, color: '#4338ca', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Rate Alias (Arrival Code)</label>
                                      <input
                                        type="text"
                                        value={item.variant_rate_aliases?.[vId] !== undefined ? item.variant_rate_aliases[vId] : (v.purchase_rate_alias || (String(item.variant_id) === vId ? item.purchase_rate_alias : '') || '')}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          setVariantField(index, 'variant_rate_aliases', vId, val);
                                          if (String(item.variant_id) === vId || !item.variant_id) {
                                            updateBillItem(index, { purchase_rate_alias: val });
                                          }
                                        }}
                                        placeholder="e.g. ARR-01 / NA-25"
                                        style={{ flex: 1, minWidth: 0, padding: '4px 6px', borderRadius: '4px', border: '1px solid #c7d2fe', fontSize: '11px', fontWeight: 700, color: '#3730a3' }}
                                        title={`Rate alias printed on barcode stickers for ${label}`}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            {(item.new_variants || []).length > 0 && (
                              <div style={{ marginTop: '8px', display: 'grid', gap: '6px' }}>
                                {(item.new_variants || []).map(nv => (
                                  <div key={nv.key} style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '6px', padding: '8px' }}>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr 1fr', gap: '6px', alignItems: 'end' }}>
                                      <div>
                                        <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#92400e', marginBottom: '2px', textTransform: 'uppercase' }}>Model Name</label>
                                        <input value={nv.model_name || ''} onChange={(e) => updateNewVariant(index, nv.key, 'model_name', e.target.value)} placeholder="e.g. Model No" style={{ width: '100%', padding: '5px 6px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11.5px' }} />
                                      </div>
                                      <div>
                                        <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#92400e', marginBottom: '2px', textTransform: 'uppercase' }}>Colour</label>
                                        <input value={nv.color_name} onChange={(e) => updateNewVariant(index, nv.key, 'color_name', e.target.value)} placeholder="e.g. Red" style={{ width: '100%', padding: '5px 6px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11.5px' }} />
                                      </div>
                                      <div>
                                        <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#92400e', marginBottom: '2px', textTransform: 'uppercase' }}>Size</label>
                                        <input value={nv.size_name} onChange={(e) => updateNewVariant(index, nv.key, 'size_name', e.target.value)} placeholder="e.g. M" style={{ width: '100%', padding: '5px 6px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11.5px' }} />
                                      </div>
                                      <div>
                                        <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#4338ca', marginBottom: '2px', textTransform: 'uppercase' }}>Rate Alias (Arrival Code)</label>
                                        <input value={nv.rate_alias || ''} onChange={(e) => updateNewVariant(index, nv.key, 'rate_alias', e.target.value)} placeholder="e.g. ARR-01" title="Printed on barcode stickers instead of the purchase rate" style={{ width: '100%', padding: '5px 6px', borderRadius: '4px', border: '1px solid #c7d2fe', fontSize: '11px', fontWeight: 700, color: '#3730a3' }} />
                                      </div>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 55px 78px 78px 78px 26px', gap: '6px', alignItems: 'end', marginTop: '6px' }}>
                                      <div>
                                        <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#065935', marginBottom: '2px', textTransform: 'uppercase' }}>Barcode (scan / type)</label>
                                        <div style={{ display: 'flex', gap: '4px' }}>
                                          <input value={nv.barcode || ''} onChange={(e) => updateNewVariantFields(index, nv.key, { barcode: e.target.value, _detectMsg: '', _detectType: '' })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleDetectNewVariantBarcode(index, nv.key, nv.barcode); } }} placeholder="Scan or type barcode" style={{ flex: 1, minWidth: 0, padding: '5px 6px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11px', fontFamily: 'monospace' }} />
                                          <button type="button" onClick={() => handleDetectNewVariantBarcode(index, nv.key, nv.barcode)} disabled={detectingNewVariantKey === nv.key || !String(nv.barcode || '').trim()} title="Detect product / variant from barcode" style={{ background: detectingNewVariantKey === nv.key ? '#e2e8f0' : '#eef2ff', border: '1px solid #c7d2fe', color: '#3730a3', borderRadius: '4px', padding: '0 8px', fontSize: '12px', fontWeight: 800, cursor: detectingNewVariantKey === nv.key ? 'wait' : 'pointer' }}>{detectingNewVariantKey === nv.key ? '⏳' : '🔍'}</button>
                                        </div>
                                        {nv._detectMsg ? <div style={{ marginTop: '2px', fontSize: '9px', fontWeight: 700, color: nv._detectType === 'success' ? '#15803d' : '#1d4ed8' }}>{nv._detectMsg}</div> : null}
                                      </div>
                                      <div>
                                        <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#92400e', marginBottom: '2px', textTransform: 'uppercase' }}>Qty</label>
                                        <input type="number" min="0" value={nv.quantity || ''} onChange={(e) => updateNewVariant(index, nv.key, 'quantity', e.target.value)} placeholder="0" style={{ width: '100%', padding: '5px 4px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '12px', textAlign: 'center', fontWeight: 800 }} />
                                      </div>
                                      <div>
                                        <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#4338ca', marginBottom: '2px', textTransform: 'uppercase' }}>P. Rate (₹)</label>
                                        <input type="number" min="0" step="0.01" value={nv.purchase_rate || ''} onChange={(e) => updateNewVariant(index, nv.key, 'purchase_rate', e.target.value)} placeholder={item.purchase_rate || '0.00'} style={{ width: '100%', padding: '5px 4px', borderRadius: '4px', border: '1px solid #c7d2fe', fontSize: '11.5px', textAlign: 'right', fontWeight: 700, color: '#3730a3' }} />
                                      </div>
                                      <div>
                                        <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#92400e', marginBottom: '2px', textTransform: 'uppercase' }}>MRP (₹)</label>
                                        <input type="number" min="0" step="0.01" value={nv.mrp || ''} onChange={(e) => updateNewVariant(index, nv.key, 'mrp', e.target.value)} placeholder={item.mrp || '0.00'} style={{ width: '100%', padding: '5px 4px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11.5px', textAlign: 'right', fontWeight: 700 }} />
                                      </div>
                                      <div>
                                        <label style={{ display: 'block', fontSize: '9px', fontWeight: 800, color: '#065935', marginBottom: '2px', textTransform: 'uppercase' }}>Selling (₹)</label>
                                        <input type="number" min="0" step="0.01" value={nv.price || ''} onChange={(e) => updateNewVariant(index, nv.key, 'price', e.target.value)} placeholder="0.00" style={{ width: '100%', padding: '5px 4px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11.5px', textAlign: 'right', fontWeight: 700, color: '#065935' }} />
                                      </div>
                                      <div style={{ paddingTop: '14px' }}>
                                        <button type="button" onClick={() => removeNewVariant(index, nv.key)} style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '4px', padding: '5px 0', width: '100%', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>X</button>
                                      </div>
                                    </div>
                                  </div>
                                ))}
                                <div style={{ fontSize: '9.5px', color: '#92400e', fontWeight: 700 }}>New variants are created on the product with Purchase Rate, MRP &amp; Selling Price when you save this bill.</div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Purchase Order Costing & Margins */}
                        <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px dashed #e2e8f0' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 900, color: '#0f172a' }}>📦 Purchase Order Costing &amp; Margins</span>
                            <span style={{ fontSize: '10px', color: '#64748b' }}>Auto-calculated from rate, MRP and GST</span>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '8px', alignItems: 'end' }}>
                            <div>
                              <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>MRP (₹)</label>
                              <input type="number" min="0" step="0.01" value={item.mrp} onChange={(e) => updateBillItem(index, { mrp: e.target.value })} placeholder="0.00" style={{ width: '100%', padding: '6px 7px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11.5px' }} />
                            </div>
                            <div>
                              <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>GST Mode</label>
                              <select value={item.gst_type} onChange={(e) => updateBillItem(index, { gst_type: e.target.value })} style={{ width: '100%', padding: '6px 5px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11px', background: '#fff' }}>
                                <option value="exclusive">Exclusive</option>
                                <option value="inclusive">Inclusive</option>
                              </select>
                            </div>
                            <div>
                              <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>GST Slab</label>
                              <select value={String(item.gst_rate)} onChange={(e) => updateBillItem(index, { gst_rate: e.target.value })} style={{ width: '100%', padding: '6px 5px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11px', background: '#fff' }}>
                                <option value="0">0%</option>
                                <option value="3">3%</option>
                                <option value="5">5%</option>
                                <option value="12">12%</option>
                                <option value="18">18%</option>
                                <option value="28">28%</option>
                              </select>
                            </div>
                            <div>
                              <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Landing Cost (₹)</label>
                              <div style={{ padding: '6px 7px', borderRadius: '5px', background: '#f1f5f9', border: '1px solid #e2e8f0', fontSize: '11.5px', fontWeight: 800, color: '#0f172a' }}>₹{money(itemCosting.landingUnit)}</div>
                            </div>
                            <div>
                              <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Purchase Margin</label>
                              <div style={{ padding: '6px 7px', borderRadius: '5px', background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: '11.5px', fontWeight: 800, color: itemCosting.purchaseMargin > 0 ? '#15803d' : '#0f172a' }}>{itemCosting.purchaseMargin.toFixed(1)}%</div>
                            </div>
                            <div>
                              <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Landing Margin</label>
                              <div style={{ padding: '6px 7px', borderRadius: '5px', background: itemCosting.landingMargin < 0 ? '#fef2f2' : '#f0fdf4', border: `1px solid ${itemCosting.landingMargin < 0 ? '#fecaca' : '#bbf7d0'}`, fontSize: '11.5px', fontWeight: 800, color: itemCosting.landingMargin < 0 ? '#b91c1c' : '#15803d' }}>{itemCosting.landingMargin.toFixed(1)}%</div>
                            </div>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1.1fr 1.1fr 1.7fr', gap: '8px', alignItems: 'end', marginTop: '8px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Manufacturing</label>
                                {item.manufacturing_date && (
                                  <button type="button" onClick={() => updateBillItem(index, { manufacturing_date: '' })} style={{ background: 'none', border: 'none', color: '#64748b', fontSize: '9px', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>Clear</button>
                                )}
                              </div>
                              {(() => {
                                const mfgParts = String(item.manufacturing_date || '').split('-');
                                const mfgYear = mfgParts[0] && mfgParts[0].length === 4 ? mfgParts[0] : '';
                                const mfgMonth = mfgParts[1] ? mfgParts[1].padStart(2, '0') : '';
                                const currentYear = new Date().getFullYear();
                                const yearList = Array.from({ length: 22 }, (_, i) => (currentYear + 2) - i);

                                return (
                                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '4px' }}>
                                    <select
                                      value={mfgMonth}
                                      onChange={(e) => {
                                        const newMonth = e.target.value;
                                        const yr = mfgYear || String(currentYear);
                                        if (newMonth) {
                                          updateBillItem(index, { manufacturing_date: `${yr}-${newMonth}-01` });
                                        } else {
                                          updateBillItem(index, { manufacturing_date: '' });
                                        }
                                      }}
                                      style={{ width: '100%', padding: '5px 3px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11px', background: '#fff' }}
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
                                      value={mfgYear}
                                      onChange={(e) => {
                                        const newYear = e.target.value;
                                        const mo = mfgMonth || '01';
                                        if (newYear) {
                                          updateBillItem(index, { manufacturing_date: `${newYear}-${mo}-01` });
                                        } else {
                                          updateBillItem(index, { manufacturing_date: '' });
                                        }
                                      }}
                                      style={{ width: '100%', padding: '5px 3px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11px', background: '#fff' }}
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
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Expiry</label>
                                {item.expiry_date && (
                                  <button type="button" onClick={() => updateBillItem(index, { expiry_date: '' })} style={{ background: 'none', border: 'none', color: '#64748b', fontSize: '9px', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>Clear</button>
                                )}
                              </div>
                              {(() => {
                                const expParts = String(item.expiry_date || '').split('-');
                                const expYear = expParts[0] && expParts[0].length === 4 ? expParts[0] : '';
                                const expMonth = expParts[1] ? expParts[1].padStart(2, '0') : '';
                                const currentYear = new Date().getFullYear();
                                const expYearList = Array.from({ length: 18 }, (_, i) => (currentYear - 2) + i);

                                return (
                                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '4px' }}>
                                    <select
                                      value={expMonth}
                                      onChange={(e) => {
                                        const newMonth = e.target.value;
                                        const yr = expYear || String(currentYear);
                                        if (newMonth) {
                                          updateBillItem(index, { expiry_date: `${yr}-${newMonth}-01` });
                                        } else {
                                          updateBillItem(index, { expiry_date: '' });
                                        }
                                      }}
                                      style={{ width: '100%', padding: '5px 3px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11px', background: '#fff' }}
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
                                      value={expYear}
                                      onChange={(e) => {
                                        const newYear = e.target.value;
                                        const mo = expMonth || '01';
                                        if (newYear) {
                                          updateBillItem(index, { expiry_date: `${newYear}-${mo}-01` });
                                        } else {
                                          updateBillItem(index, { expiry_date: '' });
                                        }
                                      }}
                                      style={{ width: '100%', padding: '5px 3px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '11px', background: '#fff' }}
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
                            <div>
                              <label style={{ display: 'block', fontSize: '9.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>
                                Rate Alias (Arrival Code)
                              </label>
                              <input
                                type="text"
                                value={item.purchase_rate_alias || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  updateBillItem(index, { purchase_rate_alias: val });
                                  if (item.variant_id) {
                                    setVariantField(index, 'variant_rate_aliases', String(item.variant_id), val);
                                  }
                                }}
                                placeholder="e.g. ARR-01 / NA-25"
                                title="Printed on barcode stickers instead of revealing purchase rate"
                                style={{ width: '100%', padding: '6px 7px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '11.5px', fontWeight: 700 }}
                              />
                            </div>
                            <div style={{ fontSize: '10px', color: '#64748b', paddingBottom: '7px' }}>
                              Rate alias is printed on barcode stickers instead of actual purchase price.
                            </div>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', marginTop: '5px', fontSize: '10.5px', color: '#475569' }}>
                            <span>Selling Price: <strong style={{ color: '#0f172a' }}>{itemCosting.sellValue > 0 ? `₹${money(itemCosting.sellValue)}` : '—'}</strong></span>
                            <span>Net Profit / Unit: <strong style={{ color: itemCosting.netProfitUnit < 0 ? '#b91c1c' : '#0284c7' }}>₹{money(itemCosting.netProfitUnit)}</strong></span>
                            <span>Total Net Profit: <strong style={{ color: itemCosting.netProfitUnit < 0 ? '#b91c1c' : '#0284c7' }}>₹{money(itemCosting.netProfitUnit * itemCosting.qty)}</strong></span>
                          </div>
                        </div>

                        {/* Stock Value & Quantity to Add Display */}
                        {item.product_id && (
                          <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px dashed #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', fontSize: '11px' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ color: '#475569', fontWeight: 600 }}>
                                Current Stock: <strong style={{ color: '#0f172a', fontSize: '12px' }}>{currentStock}</strong>
                              </span>
                              <span style={{ color: '#b45309', fontWeight: 700 }}>
                                {appliedQty > 0 ? 'Applied on scan: ' : '+ Adding: '}
                                <strong style={{ fontSize: '12px' }}>{appliedQty > 0 ? appliedQty : addQty}</strong>
                              </span>
                              {appliedQty > 0 && pendingAddQty > 0 && (
                                <span style={{ color: '#0369a1', fontWeight: 700 }}>
                                  + On confirm: <strong style={{ fontSize: '12px' }}>{pendingAddQty}</strong>
                                </span>
                              )}
                              <span style={{ padding: '2px 8px', borderRadius: '10px', background: '#dcfce7', color: '#15803d', fontWeight: 800 }}>
                                ➔ New Total Stock: {newTotalStock} units
                              </span>
                            </div>
                            <span style={{ color: '#64748b', fontSize: '10.5px' }}>
                              {appliedQty > 0
                                ? `Stock already updated for ${appliedQty} scanned unit(s)${pendingAddQty > 0 ? `; the remaining ${pendingAddQty} will be applied on confirmation` : ''}.`
                                : `(Stock will increase from ${currentStock} to ${newTotalStock} upon bill confirmation)`}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginTop: '10px', marginBottom: '6px' }}>
                    <button
                      type="button"
                      onClick={addBillItem}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        background: '#065935',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '8px 20px',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        boxShadow: '0 2px 4px rgba(6, 89, 53, 0.2)'
                      }}
                    >
                      + Add Product Item
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>ADDITIONAL CHARGES (₹)</label>
                  <input type="number" min="0" step="0.01" value={billForm.additional_charges} onChange={(e) => setBillForm(prev => ({ ...prev, additional_charges: e.target.value }))} placeholder="0.00" style={{ width: '100%', padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>AMOUNT PAID (₹)</label>
                  <input type="number" min="0" step="0.01" value={billForm.amount_paid} onChange={(e) => setBillForm(prev => ({ ...prev, amount_paid: e.target.value }))} placeholder="0.00" style={{ width: '100%', padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>PAYMENT METHOD</label>
                  <select value={billForm.payment_method} onChange={(e) => setBillForm(prev => ({ ...prev, payment_method: e.target.value }))} style={{ width: '100%', padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}>
                    <option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option><option>Card</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>NOTES</label>
                <textarea rows={2} value={billForm.notes} onChange={(e) => setBillForm(prev => ({ ...prev, notes: e.target.value }))} placeholder="Invoice notes, transport details..." style={{ width: '100%', padding: '9px 11px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px', resize: 'vertical' }} />
              </div>

              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', borderBottom: '1px solid #e2e8f0', paddingBottom: '6px' }}>
                  <span style={{ fontSize: '11.5px', fontWeight: 900, color: '#0f172a' }}>📦 Purchase Order Costing &amp; Margins</span>
                  <span style={{ fontSize: '10.5px', color: '#64748b' }}>Aggregated across all bill items</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Total Landing Cost</div>
                    <div style={{ fontSize: '15px', fontWeight: 900, color: '#0f172a', marginTop: '2px' }}>₹{money(billCostingSummary.landing)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Purchase Margin (Incl. GST)</div>
                    <div style={{ fontSize: '15px', fontWeight: 900, color: billCostingSummary.purchaseMargin > 0 ? '#15803d' : '#0f172a', marginTop: '2px' }}>{billCostingSummary.purchaseMargin.toFixed(1)}%</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Landing Margin (Net Profit %)</div>
                    <div style={{ fontSize: '15px', fontWeight: 900, color: billCostingSummary.landingMargin < 0 ? '#b91c1c' : '#065935', marginTop: '2px' }}>{billCostingSummary.landingMargin.toFixed(1)}%</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Projected Net Profit</div>
                    <div style={{ fontSize: '15px', fontWeight: 900, color: billCostingSummary.netProfit < 0 ? '#b91c1c' : '#0284c7', marginTop: '2px' }}>₹{money(billCostingSummary.netProfit)}</div>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 14px', flexWrap: 'wrap', gap: '10px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '12px', fontWeight: 700, color: '#334155', cursor: 'pointer' }}>
                  <input type="checkbox" checked={billForm.confirm} onChange={(e) => setBillForm(prev => ({ ...prev, confirm: e.target.checked }))} style={{ width: '16px', height: '16px', accentColor: '#065935' }} />
                  Confirm bill and add stock to inventory
                </label>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                    Gross ₹{money(billTotals.gross)} − Discount ₹{money(billTotals.discount)} + Charges ₹{money(billForm.additional_charges)}
                  </div>
                  <div style={{ fontSize: '18px', fontWeight: 900, color: '#0f172a' }}>Total ₹{money(billGrandTotal)}</div>
                </div>
              </div>

              <div className="admin-sticky-form-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
                <button type="button" onClick={closeBillModal} style={{ padding: '9px 18px', borderRadius: '8px', background: '#f1f5f9', border: '1px solid #cbd5e1', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
                <button type="submit" disabled={savingBill} style={{ padding: '9px 24px', borderRadius: '8px', background: '#b45309', color: '#fff', border: 'none', fontSize: '13px', fontWeight: 800, cursor: savingBill ? 'not-allowed' : 'pointer' }}>{savingBill ? 'Saving Bill...' : (editingBill ? 'Update Purchase Bill' : 'Create Purchase Bill')}</button>
              </div>
            </form>
          </Modal>

          {/* PURCHASE BILL DETAIL / PAYMENT MODAL */}
          <Modal isOpen={Boolean(selectedBill) || loadingBillDetail} onClose={() => setSelectedBill(null)} title={selectedBill ? `Purchase Bill ${selectedBill.bill_number}` : 'Loading Purchase Bill...'} maxWidth="920px">
            {loadingBillDetail || !selectedBill ? (
              <div style={{ padding: '30px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>Loading bill...</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 14px' }}>
                  <div>
                    <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>VENDOR</div>
                    <div style={{ fontSize: '14px', fontWeight: 900, color: '#0f172a' }}>{selectedBill.vendor_name}</div>
                    <div style={{ fontSize: '11.5px', color: '#64748b' }}>{selectedBill.vendor_company || ''} {selectedBill.vendor_phone ? `• ${selectedBill.vendor_phone}` : ''}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>BILL DATE</div>
                    <div style={{ fontSize: '13px', fontWeight: 800 }}>{shortDate(selectedBill.purchase_date)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>PAYMENT STATUS</div>
                    <PaymentBadge status={selectedBill.payment_status} />
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>TOTAL / OUTSTANDING</div>
                    <div style={{ fontSize: '16px', fontWeight: 900, color: '#0f172a' }}>₹{money(selectedBill.grand_total)}</div>
                    <div style={{ fontSize: '12px', color: Number(selectedBill.outstanding_amount) > 0 ? '#b91c1c' : '#15803d', fontWeight: 800 }}>Due ₹{money(selectedBill.outstanding_amount)}</div>
                  </div>
                </div>

                <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: '11px', color: '#475569', textAlign: 'left', textTransform: 'uppercase' }}>
                        <th style={{ padding: '9px 12px' }}>Product</th>
                        <th style={{ padding: '9px 12px' }}>Variant</th>
                        <th style={{ padding: '9px 12px', textAlign: 'center' }}>Qty</th>
                        <th style={{ padding: '9px 12px', textAlign: 'right' }}>Rate</th>
                        <th style={{ padding: '9px 12px', textAlign: 'right' }}>Discount</th>
                        <th style={{ padding: '9px 12px', textAlign: 'right' }}>Landing / Unit</th>
                        <th style={{ padding: '9px 12px', textAlign: 'right' }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedBill.items || []).map(item => (
                        <tr key={item.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '9px 12px', fontWeight: 700 }}>
                            {item.product_name}
                            {(Number(item.purchase_margin) || Number(item.landing_margin)) ? (
                              <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 600, marginTop: '2px' }}>
                                Purchase Margin {Number(item.purchase_margin || 0).toFixed(1)}% • Landing Margin {Number(item.landing_margin || 0).toFixed(1)}%
                              </div>
                            ) : null}
                            {(item.manufacturing_date || item.expiry_date) ? (
                              <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 600, marginTop: '2px' }}>
                                {item.manufacturing_date ? `Mfg: ${shortDate(item.manufacturing_date)}` : ''}
                                {item.manufacturing_date && item.expiry_date ? ' • ' : ''}
                                {item.expiry_date ? `Exp: ${shortDate(item.expiry_date)}` : ''}
                              </div>
                            ) : null}
                          </td>
                          <td style={{ padding: '9px 12px', color: '#64748b' }}>
                            <div>{item.variant_info || 'Standard'}</div>
                            {item.model_name && (
                              <div style={{ fontSize: '10.5px', color: '#1e40af', fontWeight: 800, marginTop: '2px' }}>
                                Model: {item.model_name}
                              </div>
                            )}
                            {(item.current_stock !== undefined && item.current_stock !== null) ? (
                              <div style={{ fontSize: '10.5px', color: '#047857', fontWeight: 800, marginTop: '2px' }}>
                                📦 Stock: {item.current_stock} on hand
                              </div>
                            ) : null}
                          </td>
                          <td style={{ padding: '9px 12px', textAlign: 'center' }}>{item.quantity}</td>
                          <td style={{ padding: '9px 12px', textAlign: 'right' }}>{item.purchase_rate || `₹${money(item.rate_value)}`}</td>
                          <td style={{ padding: '9px 12px', textAlign: 'right', color: Number(item.discount_amount) > 0 ? '#b91c1c' : '#64748b' }}>
                            {Number(item.discount_amount) > 0
                              ? `−₹${money(item.discount_amount)}${item.discount_type === 'percent' ? ` (${Number(item.discount_value)}%)` : ''}`
                              : '—'}
                          </td>
                          <td style={{ padding: '9px 12px', textAlign: 'right' }}>₹{money(item.landing_cost)}</td>
                          <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800 }}>₹{money(item.total_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <div style={{ minWidth: '240px', fontSize: '12.5px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}><span style={{ color: '#64748b' }}>Subtotal (after discount)</span><span>₹{money(selectedBill.subtotal)}</span></div>
                    {Number(selectedBill.discount_total) > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', color: '#b91c1c' }}><span>Discount applied</span><span>−₹{money(selectedBill.discount_total)}</span></div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}><span style={{ color: '#64748b' }}>Additional charges</span><span>₹{money(selectedBill.additional_charges)}</span></div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderTop: '1px solid #e2e8f0', fontWeight: 900 }}><span>Grand total</span><span>₹{money(selectedBill.grand_total)}</span></div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', color: '#15803d' }}><span>Paid</span><span>₹{money(selectedBill.amount_paid)}</span></div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', color: '#b91c1c', fontWeight: 800 }}><span>Outstanding</span><span>₹{money(selectedBill.outstanding_amount)}</span></div>
                  </div>
                </div>

                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 900, color: '#475569', textTransform: 'uppercase', marginBottom: '8px' }}>Payments</div>
                  {(!selectedBill.payments || selectedBill.payments.length === 0) ? (
                    <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '10px' }}>No payments recorded yet.</div>
                  ) : (
                    <div style={{ marginBottom: '10px' }}>
                      {selectedBill.payments.map(payment => (
                        <div key={payment.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '5px 0', borderBottom: '1px solid #f1f5f9', fontSize: '12px' }}>
                          <span>{shortDate(payment.payment_date)} • {payment.payment_method || 'Cash'} {payment.notes ? `• ${payment.notes}` : ''}</span>
                          <span style={{ fontWeight: 800, color: Number(payment.amount) < 0 ? '#b91c1c' : '#15803d' }}>₹{money(payment.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {Number(selectedBill.outstanding_amount) > 0 && selectedBill.status !== 'cancelled' && (
                    <form onSubmit={handleRecordPayment} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1.4fr auto', gap: '8px', alignItems: 'end', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px' }}>AMOUNT</label>
                        <input type="number" min="0" step="0.01" required value={paymentForm.amount} onChange={(e) => setPaymentForm(prev => ({ ...prev, amount: e.target.value }))} style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px' }}>DATE</label>
                        <input type="date" value={paymentForm.payment_date} onChange={(e) => setPaymentForm(prev => ({ ...prev, payment_date: e.target.value }))} style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px' }}>METHOD</label>
                        <select value={paymentForm.payment_method} onChange={(e) => setPaymentForm(prev => ({ ...prev, payment_method: e.target.value }))} style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', background: '#fff' }}>
                          <option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option><option>Card</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '3px' }}>NOTES</label>
                        <input type="text" value={paymentForm.notes} onChange={(e) => setPaymentForm(prev => ({ ...prev, notes: e.target.value }))} placeholder="Reference / remarks" style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
                      </div>
                      <button type="submit" disabled={recordingPayment} style={{ padding: '8px 12px', borderRadius: '5px', border: 'none', background: '#065935', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: recordingPayment ? 'not-allowed' : 'pointer' }}>{recordingPayment ? 'Saving...' : 'RECORD PAYMENT'}</button>
                    </form>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid #e2e8f0', paddingTop: '12px', flexWrap: 'wrap' }}>
                  {selectedBill.status === 'draft' && (
                    <button type="button" onClick={() => handleConfirmBill(selectedBill)} style={{ padding: '8px 14px', borderRadius: '7px', border: '1px solid #86efac', background: '#f0fdf4', color: '#15803d', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>CONFIRM &amp; ADD STOCK</button>
                  )}
                  <button type="button" onClick={() => openBarcodePrint(selectedBill)} style={{ padding: '8px 14px', borderRadius: '7px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>PRINT BARCODES</button>
                  <button type="button" onClick={() => { setSelectedBill(null); openEditBill(selectedBill); }} style={{ padding: '8px 14px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>EDIT BILL</button>
                  <button type="button" onClick={() => handleDeleteBill(selectedBill)} style={{ padding: '8px 14px', borderRadius: '7px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>DELETE</button>
                  <button type="button" onClick={() => setSelectedBill(null)} style={{ padding: '8px 18px', borderRadius: '7px', border: 'none', background: '#0f172a', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>CLOSE</button>
                </div>
              </div>
            )}
          </Modal>

          {/* PURCHASE BILL BARCODE PRINT MODAL */}
          <Modal
            isOpen={Boolean(barcodePrintBill)}
            onClose={() => setBarcodePrintBill(null)}
            title={barcodePrintBill ? `Print Barcodes - ${barcodePrintBill.bill_number}` : 'Print Barcodes'}
            maxWidth="860px"
          >
            {loadingBarcodePrint ? (
              <div style={{ padding: '30px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                Preparing barcodes for this bill...
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '12px 14px', fontSize: '12.5px', color: '#1e3a8a' }}>
                  <strong>{barcodePrintBill?.vendor_name || 'Vendor'}</strong>
                  {' '}· {barcodePrintItems.length} item line(s) · Purchase rate is printed for internal use only.
                </div>

                {/* STICKER FORMAT SELECTOR */}
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '6px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                      STICKER ROLL FORMAT:
                    </span>
                    <span style={{
                      background: barcodeStickerFormat === 'jewellery_80x12' ? '#fffbeb' : '#ecfdf5',
                      color: barcodeStickerFormat === 'jewellery_80x12' ? '#92400e' : '#065935',
                      border: barcodeStickerFormat === 'jewellery_80x12' ? '1px solid #fde68a' : '1px solid #a7f3d0',
                      padding: '2px 8px',
                      borderRadius: '5px',
                      fontSize: '11px',
                      fontWeight: 800
                    }}>
                      {barcodeStickerFormat === 'jewellery_80x12' ? '💍 Jewellery 80×12mm (1-Up · W/O folding · 3mm tail)' : '🏷️ Normal 35×25mm (3-in-a-row roll)'}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setBarcodeStickerFormat('normal_35x25')}
                      style={{
                        padding: '9px 12px',
                        borderRadius: '7px',
                        border: barcodeStickerFormat === 'normal_35x25' ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                        background: barcodeStickerFormat === 'normal_35x25' ? '#eff6ff' : '#ffffff',
                        color: barcodeStickerFormat === 'normal_35x25' ? '#1d4ed8' : '#334155',
                        textAlign: 'left',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '12px' }}>🏷️ Normal Sticker (35×25mm · 3-Up)</div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                        Standard 3 stickers per row on 105mm thermal roll.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setBarcodeStickerFormat('jewellery_80x12')}
                      style={{
                        padding: '9px 12px',
                        borderRadius: '7px',
                        border: barcodeStickerFormat === 'jewellery_80x12' ? '2px solid #b45309' : '1px solid #cbd5e1',
                        background: barcodeStickerFormat === 'jewellery_80x12' ? '#fffbeb' : '#ffffff',
                        color: barcodeStickerFormat === 'jewellery_80x12' ? '#92400e' : '#334155',
                        textAlign: 'left',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '12px' }}>💍 Jewellery Tag (80×12mm · 1-Up)</div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                        NT W/O Folding tag with 3mm tail. 1D Barcode, MRP, Barcode & Arrival Code.
                      </div>
                    </button>
                  </div>

                  {barcodeStickerFormat === 'jewellery_80x12' && (
                    <JewelleryLabelControls
                      style={{ marginTop: '10px' }}
                      previewItems={barcodePrintItems.filter(item => item.barcode).slice(0, 5)}
                    />
                  )}
                  {barcodeStickerFormat === 'normal_35x25' && (
                    <NormalLabelControls
                      style={{ marginTop: '10px' }}
                      previewItems={barcodePrintItems.filter(item => item.barcode).slice(0, 5)}
                    />
                  )}
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  {[
                    { key: 'quantity', label: 'One per unit (bill qty)' },
                    { key: 'one', label: 'One per item' },
                    { key: 'custom', label: 'Custom copies' }
                  ].map(option => (
                    <button
                      key={option.key}
                      type="button"
                      onClick={() => handleBarcodePrintModeChange(option.key)}
                      style={{
                        padding: '7px 12px',
                        borderRadius: '6px',
                        border: barcodePrintMode === option.key ? '1.5px solid #1d4ed8' : '1px solid #cbd5e1',
                        background: barcodePrintMode === option.key ? '#dbeafe' : '#ffffff',
                        color: barcodePrintMode === option.key ? '#1d4ed8' : '#334155',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer'
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                  {barcodePrintMode === 'custom' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '12px', color: '#475569', fontWeight: 700 }}>Copies per item</span>
                      <input
                        type="number"
                        min="1"
                        value={barcodePrintCopies}
                        onChange={(e) => {
                          const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                          setBarcodePrintCopies(val);
                          setBarcodePrintItems(prev => prev.map(item => {
                            const { custom_copies, ...rest } = item;
                            return rest;
                          }));
                        }}
                        style={{ width: '80px', padding: '7px 9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                      />
                    </div>
                  )}
                  <span style={{ marginLeft: 'auto', fontSize: '12px', fontWeight: 800, color: '#0f172a' }}>
                    Total labels: {barcodePrintTotal}
                  </span>
                </div>

                <div style={{ maxHeight: '320px', overflow: 'auto', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                    <thead style={{ position: 'sticky', top: 0, background: '#f8fafc' }}>
                      <tr>
                        <th style={{ padding: '8px 10px', textAlign: 'left' }}>Product</th>
                        <th style={{ padding: '8px 10px', textAlign: 'left' }}>Variant</th>
                        <th style={{ padding: '8px 10px', textAlign: 'left' }}>Barcode</th>
                        <th style={{ padding: '8px 10px', textAlign: 'left' }}>Rate Alias (Arrival Code)</th>
                        <th style={{ padding: '8px 10px', textAlign: 'center' }}>Qty</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>P. Rate</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>MRP</th>
                        <th style={{ padding: '8px 10px', textAlign: 'center' }}>Labels</th>
                      </tr>
                    </thead>
                    <tbody>
                      {barcodePrintItems.map((item, index) => (
                        <tr key={`${item.bill_item_id || item.product_id}-${index}`} style={{ borderTop: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '7px 10px', fontWeight: 700 }}>{item.product_name}</td>
                          <td style={{ padding: '7px 10px', color: '#64748b' }}>{item.variant_info || '—'}</td>
                          <td style={{ padding: '7px 10px', fontFamily: 'monospace', fontWeight: 700 }}>
                            {item.barcode ? (
                              <span style={{ color: '#065935' }}>{item.barcode}</span>
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{ color: '#b91c1c' }}>NOT GENERATED</span>
                                {item.product_id && (
                                  <button
                                    type="button"
                                    disabled={generatingBarcodes}
                                    onClick={() => handleGenerateBarcodesForBill(item.product_id, item.variant_id)}
                                    style={{
                                      padding: '2px 7px',
                                      borderRadius: '4px',
                                      border: '1px solid #16a34a',
                                      background: '#dcfce7',
                                      color: '#15803d',
                                      fontWeight: 800,
                                      fontSize: '10px',
                                      cursor: generatingBarcodes ? 'not-allowed' : 'pointer'
                                    }}
                                    title="Generate unique barcode for this item's variants"
                                  >
                                    Generate
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '7px 10px', fontFamily: 'monospace', fontWeight: 800 }}>
                            {item.purchase_rate_alias || item.rate_alias ? (
                              <span style={{ background: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe', padding: '2px 7px', borderRadius: '4px', fontSize: '11px' }}>
                                {item.purchase_rate_alias || item.rate_alias}
                              </span>
                            ) : (
                              <span style={{ color: '#94a3b8', fontStyle: 'italic', fontWeight: 400 }}>—</span>
                            )}
                          </td>
                          <td style={{ padding: '7px 10px', textAlign: 'center' }}>{item.quantity || 1}</td>
                          <td style={{ padding: '7px 10px', textAlign: 'right' }}>{item.purchase_rate ? `₹${money(item.purchase_rate)}` : '—'}</td>
                          <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800 }}>
                            {item.mrp ? `₹${money(item.mrp)}` : '—'}
                          </td>
                          <td style={{ padding: '7px 10px', textAlign: 'center' }}>
                            {item.barcode ? (
                              <input
                                type="number"
                                min="0"
                                value={item.custom_copies !== undefined ? item.custom_copies : barcodeCopiesForItem(item)}
                                onChange={(e) => updateBarcodePrintItemCopies(index, e.target.value)}
                                style={{
                                  width: '56px',
                                  padding: '3px 6px',
                                  textAlign: 'center',
                                  fontWeight: 800,
                                  fontSize: '12px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1'
                                }}
                                title="Adjust label quantity for this line item"
                              />
                            ) : (
                              <span style={{ color: '#94a3b8' }}>0</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
                  <button type="button" onClick={() => setBarcodePrintBill(null)} style={{ padding: '8px 16px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>CANCEL</button>
                  <button
                    type="button"
                    onClick={handlePrintBillBarcodes}
                    style={{
                      padding: '8px 18px',
                      borderRadius: '7px',
                      border: 'none',
                      background: barcodeStickerFormat === 'jewellery_80x12' ? '#b45309' : '#1d4ed8',
                      color: '#fff',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    PRINT {barcodePrintTotal} {barcodeStickerFormat === 'jewellery_80x12' ? 'JEWELLERY' : 'NORMAL'} LABELS
                  </button>
                </div>
              </div>
            )}
          </Modal>

          {/* VENDOR PAYMENT / AUTO-TALLY MODAL */}
          <Modal
            isOpen={Boolean(vendorPayModal)}
            onClose={() => { setVendorPayModal(null); setVendorPayAllocations({}); setVendorPayForm({ amount: '', payment_date: today(), payment_method: 'Cash', notes: '' }); }}
            title={vendorPayModal ? `Record Vendor Payment — ${vendorPayModal.vendor_name || ''}` : 'Record Vendor Payment'}
            maxWidth="880px"
          >
            {vendorPayModal && (() => {
              const payable = getVendorPayableBills(vendorPayModal.vendor_id);
              const amount = parseAmount(vendorPayForm.amount);
              const allocated = Object.values(vendorPayAllocations).reduce((sum, value) => sum + parseAmount(value), 0);
              const unallocated = Math.round((amount - allocated) * 100) / 100;
              const totalOutstanding = payable.reduce((sum, bill) => sum + (Number(bill.outstanding_amount) || 0), 0);

              return (
                <form onSubmit={handleSubmitVendorPayment} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '12px 14px', fontSize: '12.5px', color: '#1e3a8a' }}>
                    Enter one amount and it will be tallied across unpaid bills <strong>oldest first</strong>. Bills that get fully covered are marked <strong>Paid</strong> automatically. You can adjust the split before saving.
                    <div style={{ marginTop: '6px', fontWeight: 800 }}>Total payable: ₹{money(totalOutstanding)} across {payable.length} bill(s)</div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1.4fr', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '4px' }}>AMOUNT PAID (₹) *</label>
                      <input type="number" min="0" max={totalOutstanding.toFixed(2)} step="0.01" required value={vendorPayForm.amount} onChange={(e) => handleVendorPayAmountChange(e.target.value)} placeholder="e.g. 1000" style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '4px' }}>DATE</label>
                      <input type="date" value={vendorPayForm.payment_date} onChange={(e) => setVendorPayForm(prev => ({ ...prev, payment_date: e.target.value }))} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '4px' }}>METHOD</label>
                      <select value={vendorPayForm.payment_method} onChange={(e) => setVendorPayForm(prev => ({ ...prev, payment_method: e.target.value }))} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}>
                        <option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option><option>Card</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '4px' }}>NOTES / REFERENCE</label>
                      <input type="text" value={vendorPayForm.notes} onChange={(e) => setVendorPayForm(prev => ({ ...prev, notes: e.target.value }))} placeholder="UTR / cheque no. / remarks" style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <button type="button" onClick={handleAutoTally} style={{ padding: '7px 12px', borderRadius: '6px', border: '1px solid #86efac', background: '#f0fdf4', color: '#065935', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>Auto-Tally ₹{money(amount)}</button>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: allocated > amount + 0.01 ? '#b91c1c' : '#15803d' }}>Allocated: ₹{money(allocated)}</span>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: unallocated > 0.01 ? '#b45309' : '#64748b' }}>Unallocated: ₹{money(Math.max(0, unallocated))}</span>
                  </div>

                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'auto', maxHeight: '320px' }}>
                    {payable.length === 0 ? (
                      <div style={{ padding: '22px', textAlign: 'center', color: '#64748b', fontSize: '12.5px' }}>No unpaid bills for this vendor.</div>
                    ) : (
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                        <thead style={{ position: 'sticky', top: 0, background: '#f8fafc' }}>
                          <tr style={{ color: '#475569', fontSize: '10.5px', textTransform: 'uppercase', textAlign: 'left' }}>
                            <th style={{ padding: '9px 12px' }}>Bill No.</th>
                            <th style={{ padding: '9px 12px' }}>Date</th>
                            <th style={{ padding: '9px 12px', textAlign: 'right' }}>Total</th>
                            <th style={{ padding: '9px 12px', textAlign: 'right' }}>Already Paid</th>
                            <th style={{ padding: '9px 12px', textAlign: 'right' }}>Outstanding</th>
                            <th style={{ padding: '9px 12px', textAlign: 'right' }}>Apply Now (₹)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {payable.map(bill => (
                            <tr key={bill.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '8px 12px', fontWeight: 800, color: '#0f172a' }}>{bill.bill_number}</td>
                              <td style={{ padding: '8px 12px', color: '#475569' }}>{shortDate(bill.purchase_date)}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'right' }}>₹{money(bill.grand_total)}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', color: '#15803d' }}>₹{money(bill.amount_paid)}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', color: '#b91c1c', fontWeight: 800 }}>₹{money(bill.outstanding_amount)}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                                <input
                                  type="number"
                                  min="0"
                                  max={Number(bill.outstanding_amount).toFixed(2)}
                                  step="0.01"
                                  value={vendorPayAllocations[bill.id] ?? ''}
                                  onChange={(e) => setVendorPayAllocations(prev => ({ ...prev, [bill.id]: e.target.value }))}
                                  placeholder="0.00"
                                  style={{ width: '110px', padding: '6px 8px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', textAlign: 'right' }}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
                    <button type="button" onClick={() => { setVendorPayModal(null); setVendorPayAllocations({}); setVendorPayForm({ amount: '', payment_date: today(), payment_method: 'Cash', notes: '' }); }} style={{ padding: '8px 16px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>CANCEL</button>
                    <button type="submit" disabled={savingVendorPayment || amount <= 0 || payable.length === 0} style={{ padding: '8px 18px', borderRadius: '7px', border: 'none', background: (savingVendorPayment || amount <= 0 || payable.length === 0) ? '#94a3b8' : '#065935', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: (savingVendorPayment || amount <= 0 || payable.length === 0) ? 'not-allowed' : 'pointer' }}>{savingVendorPayment ? 'SAVING...' : 'RECORD & AUTO-TALLY'}</button>
                  </div>
                </form>
              );
            })()}
          </Modal>

          {/* EDIT PAYMENT MODAL */}
          <Modal
            isOpen={Boolean(editingPayment)}
            onClose={() => setEditingPayment(null)}
            title={editingPayment ? `Edit Payment — ${editingPayment.bill_number || ''}` : 'Edit Payment'}
            maxWidth="520px"
          >
            {editingPayment && (
              <form onSubmit={handleSubmitEditPayment} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ fontSize: '12.5px', color: '#475569' }}>
                  Adjust this payment. The linked bill's paid amount, outstanding balance and payment status will be recalculated automatically.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '4px' }}>AMOUNT (₹) *</label>
                    <input type="number" min="0" step="0.01" required value={editPaymentForm.amount} onChange={(e) => setEditPaymentForm(prev => ({ ...prev, amount: e.target.value }))} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '4px' }}>DATE</label>
                    <input type="date" value={editPaymentForm.payment_date} onChange={(e) => setEditPaymentForm(prev => ({ ...prev, payment_date: e.target.value }))} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                  </div>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '4px' }}>METHOD</label>
                  <select value={editPaymentForm.payment_method} onChange={(e) => setEditPaymentForm(prev => ({ ...prev, payment_method: e.target.value }))} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}>
                    <option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option><option>Card</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#64748b', marginBottom: '4px' }}>NOTES / REFERENCE</label>
                  <input type="text" value={editPaymentForm.notes} onChange={(e) => setEditPaymentForm(prev => ({ ...prev, notes: e.target.value }))} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
                  <button type="button" onClick={() => setEditingPayment(null)} style={{ padding: '8px 16px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>CANCEL</button>
                  <button type="submit" disabled={savingEditPayment} style={{ padding: '8px 18px', borderRadius: '7px', border: 'none', background: savingEditPayment ? '#94a3b8' : '#065935', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: savingEditPayment ? 'not-allowed' : 'pointer' }}>{savingEditPayment ? 'SAVING...' : 'SAVE CHANGES'}</button>
                </div>
              </form>
            )}
          </Modal>

          {/* VENDOR DATE-WISE PAYMENT HISTORY MODAL */}
          <Modal
            isOpen={Boolean(datePaymentsVendor)}
            onClose={() => setDatePaymentsVendor(null)}
            title={datePaymentsVendor ? `Payment History — ${datePaymentsVendor.name}` : 'Payment History'}
            maxWidth="880px"
          >
            {datePaymentsVendor && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 14px', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>VENDOR</div>
                    <div style={{ fontSize: '14px', fontWeight: 900, color: '#0f172a' }}>{datePaymentsVendor.name}</div>
                    <div style={{ fontSize: '11.5px', color: '#64748b' }}>{datePaymentsVendor.company_name || ''} {datePaymentsVendor.phone ? `• ${datePaymentsVendor.phone}` : ''}</div>
                  </div>
                  <div style={{ display: 'flex', gap: '16px' }}>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Total in Range</div>
                      <div style={{ fontSize: '16px', fontWeight: 900, color: '#15803d' }}>₹{money(totalDateWisePaid)}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Transactions</div>
                      <div style={{ fontSize: '16px', fontWeight: 900, color: '#0f172a' }}>{dateWisePaymentsList.length}</div>
                    </div>
                  </div>
                </div>

                {/* Date and Method Filters */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.2fr auto', gap: '10px', alignItems: 'end', background: '#f1f5f9', padding: '10px 12px', borderRadius: '8px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>FROM DATE</label>
                    <input
                      type="date"
                      value={datePaymentsFilter.from_date}
                      onChange={(e) => setDatePaymentsFilter(prev => ({ ...prev, from_date: e.target.value }))}
                      style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', background: '#fff' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>TO DATE</label>
                    <input
                      type="date"
                      value={datePaymentsFilter.to_date}
                      onChange={(e) => setDatePaymentsFilter(prev => ({ ...prev, to_date: e.target.value }))}
                      style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', background: '#fff' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>METHOD</label>
                    <select
                      value={datePaymentsFilter.method}
                      onChange={(e) => setDatePaymentsFilter(prev => ({ ...prev, method: e.target.value }))}
                      style={{ width: '100%', padding: '7px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', background: '#fff' }}
                    >
                      <option value="all">All Payment Methods</option>
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Cheque">Cheque</option>
                      <option value="Card">Card</option>
                    </select>
                  </div>
                  {(datePaymentsFilter.from_date || datePaymentsFilter.to_date || datePaymentsFilter.method !== 'all') && (
                    <button
                      type="button"
                      onClick={() => setDatePaymentsFilter({ from_date: '', to_date: '', method: 'all' })}
                      style={{ padding: '7px 12px', borderRadius: '5px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '11px', fontWeight: 800, cursor: 'pointer', height: '33px' }}
                    >
                      Reset
                    </button>
                  )}
                </div>

                {/* Ledger Table */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden', maxHeight: '420px', overflowY: 'auto' }}>
                  {dateWisePaymentsList.length === 0 ? (
                    <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                      No payments found matching the selected dates.
                    </div>
                  ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                      <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 1 }}>
                        <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '11px', textAlign: 'left', textTransform: 'uppercase' }}>
                          <th style={{ padding: '10px 14px' }}>Date</th>
                          <th style={{ padding: '10px 14px' }}>Bill No.</th>
                          <th style={{ padding: '10px 14px' }}>Method</th>
                          <th style={{ padding: '10px 14px' }}>Notes / Reference</th>
                          <th style={{ padding: '10px 14px', textAlign: 'right' }}>Amount Paid</th>
                          <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dateWisePaymentsList.map(payment => (
                          <tr key={payment.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 14px', fontWeight: 700 }}>{shortDate(payment.payment_date)}</td>
                            <td style={{ padding: '10px 14px', fontWeight: 800, color: '#0f172a' }}>{payment.bill_number}</td>
                            <td style={{ padding: '10px 14px' }}>
                              <span style={{ padding: '2px 8px', borderRadius: '4px', background: '#f1f5f9', border: '1px solid #e2e8f0', fontSize: '11px', fontWeight: 700 }}>
                                {payment.payment_method || 'Cash'}
                              </span>
                            </td>
                            <td style={{ padding: '10px 14px', color: '#64748b' }}>{payment.notes || '—'}</td>
                            <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 900, color: '#15803d', fontSize: '13px' }}>₹{money(payment.amount)}</td>
                            <td style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                onClick={() => openEditPayment({ ...payment, vendor_id: datePaymentsVendor.id })}
                                style={{ padding: '5px 9px', borderRadius: '5px', border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', cursor: 'pointer', fontSize: '11px', fontWeight: 700, marginRight: '6px' }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePayment({ ...payment, vendor_id: datePaymentsVendor.id })}
                                style={{ padding: '5px 9px', borderRadius: '5px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', cursor: 'pointer', fontSize: '11px', fontWeight: 700 }}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
                  <button
                    type="button"
                    onClick={() => setDatePaymentsVendor(null)}
                    style={{ padding: '8px 20px', borderRadius: '7px', border: 'none', background: '#0f172a', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    CLOSE
                  </button>
                </div>
              </div>
            )}
          </Modal>
        </main>
      </div>
    </div>
  );
}
